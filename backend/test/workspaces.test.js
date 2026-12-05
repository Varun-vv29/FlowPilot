// Tests for AI Workspace Generation backend routes, store atomicity, draft isolation,
// visibility-scoped stats, and duplicate publication guards.
// Run from repo root: node --test backend/test/workspaces.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { startApi } from './helpers.js';
import * as agent from '../src/agent/index.js';
import { setWorkspaceAgentForTest } from '../src/routes.js';
import { expireDraftForTest } from '../src/store.js';

let api;
let usingTestShim = false;

function readMock(name) {
  const file = fileURLToPath(new URL(`../../mocks/${name}`, import.meta.url));
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function makeShimAgent() {
  const lab = readMock('build_lab_booking.json');
  const od = readMock('build_od_request.json');
  const event = readMock('build_event_permission.json');
  const readyItem = (tempId, name, mock) => ({
    tempId,
    name,
    description: mock.workflow.description,
    status: 'ready',
    source: 'mock',
    error: null,
    warnings: [],
    validation: { ok: true, errors: [] },
    workflow: { name, description: mock.workflow.description, fields: mock.workflow.fields, steps: mock.workflow.steps },
    trace: mock.trace,
  });
  return {
    async generateWorkspace({ prompt, mode }) {
      if (/unsupported hospital/i.test(prompt)) {
        return { ok: false, unsupported: true, error: 'Mock mode unsupported prompt' };
      }
      if (mode === 'single') {
        return {
          ok: true,
          source: 'mock',
          draft: {
            name: 'Lab Booking Request',
            description: prompt,
            prompt,
            mode: 'single',
            source: 'mock',
            singleProcessDetected: false,
            limitExceeded: false,
            omittedProcesses: [],
            warnings: [],
            hasFailures: false,
            workflows: [readyItem('d_1', 'Lab Booking Request', lab)],
            trace: [{ i: 1, kind: 'final', title: 'Workspace ready for review', detail: '1 workflow ready', ok: true, ms: 100 }],
          },
        };
      }
      return {
        ok: true,
        source: 'mock',
        draft: {
          name: 'College Fest Management',
          description: 'Annual festival workflows',
          prompt,
          mode: 'multi',
          source: 'mock',
          singleProcessDetected: false,
          limitExceeded: false,
          omittedProcesses: [],
          warnings: [],
          hasFailures: false,
          workflows: [
            readyItem('d_1', 'Event Registration', event),
            readyItem('d_2', 'Budget Approval', event),
            readyItem('d_3', 'Venue Booking', lab),
            readyItem('d_4', 'On-duty Request', od),
          ],
          trace: [{ i: 1, kind: 'final', title: 'Workspace ready for review', detail: '4 workflows ready', ok: true, ms: 200 }],
        },
      };
    },
    async regenerateDraftWorkflow({ name, description }) {
      return {
        ok: true,
        status: 'ready',
        workflow: { name: name || 'Venue Booking', description, fields: lab.workflow.fields, steps: lab.workflow.steps },
        trace: lab.trace,
        source: 'mock',
        error: null,
        validation: { ok: true, errors: [] },
        warnings: [],
      };
    },
    async generateWorkspaceAddition({ prompt }) {
      return {
        ok: true,
        workflow: { name: 'Lab Booking Addition', description: prompt, fields: lab.workflow.fields, steps: lab.workflow.steps },
        validation: { ok: true, errors: [] },
        warnings: [],
        trace: [],
        workflowTrace: lab.trace,
        source: 'mock',
      };
    },
  };
}

const FEST_PROMPT =
  'Create a workspace for managing our annual college festival. Students should be able to register events, which require faculty approval. Clubs should be able to request budgets with faculty approval, with additional principal approval if the amount exceeds ₹10,000. Venue bookings require faculty approval and additional HOD approval if the booking exceeds four hours. Volunteers should be able to submit on-duty requests requiring faculty approval. Every process should update its final status and notify the requester.';

before(async () => {
  if (typeof agent.generateWorkspace !== 'function') {
    usingTestShim = true;
    setWorkspaceAgentForTest(makeShimAgent());
  }
  api = await startApi();
});

after(() => {
  if (usingTestShim) setWorkspaceAgentForTest(null);
  api.close();
});

test('workspace routes require authentication and ADMIN role for mutations', async () => {
  for (const path of ['/api/workspaces', '/api/workspaces/samples', '/api/workspaces/standalone']) {
    assert.equal((await api.get(path, null)).status, 401, path);
  }
  for (const path of ['/api/workspaces/generate', '/api/workspaces/publish', '/api/workspaces/ws_nope/workflows/generate']) {
    assert.equal((await api.post(path, {}, null)).status, 401, path);
  }

  for (const role of ['STUDENT', 'FACULTY', 'HOD', 'PRINCIPAL']) {
    const gen = await api.post('/api/workspaces/generate', { prompt: FEST_PROMPT, mode: 'multi' }, role);
    assert.equal(gen.status, 403, role);
    const pub = await api.post('/api/workspaces/publish', { draftId: 'wsd_none' }, role);
    assert.equal(pub.status, 403, role);
    const addGen = await api.post('/api/workspaces/ws_none/workflows/generate', { prompt: FEST_PROMPT }, role);
    assert.equal(addGen.status, 403, role);
  }
});

test('workspace generate validates prompt length (10-10000) and mode', async () => {
  assert.equal((await api.post('/api/workspaces/generate', {}, 'ADMIN')).status, 400);
  assert.equal((await api.post('/api/workspaces/generate', { prompt: 'short', mode: 'multi' }, 'ADMIN')).status, 400);
  const tooLong = await api.post('/api/workspaces/generate', { prompt: 'a'.repeat(10001), mode: 'multi' }, 'ADMIN');
  assert.equal(tooLong.status, 400);
  assert.match(tooLong.body.error, /10000/);

  const badMode = await api.post('/api/workspaces/generate', { prompt: FEST_PROMPT, mode: 'batch' }, 'ADMIN');
  assert.equal(badMode.status, 400);
  assert.match(badMode.body.error, /single or multi/);

  const unsupported = await api.post('/api/workspaces/generate', {
    prompt: 'Unsupported hospital pharmacy dispatch and medical inventory workspace.',
    mode: 'multi',
  }, 'ADMIN');
  assert.equal(unsupported.status, 422);
  assert.equal(unsupported.body.code, 'MOCK_UNSUPPORTED_PROMPT');
});

test('unpublished drafts stay hidden, support rename/remove/regenerate, and publish atomically once', async () => {
  const beforeWorkflowCount = (await api.get('/api/workflows', 'STUDENT')).body.workflows.length;
  const gen = await api.post('/api/workspaces/generate', { prompt: FEST_PROMPT, mode: 'multi' }, 'ADMIN');
  assert.equal(gen.status, 200);
  const draft = gen.body.draft;
  assert.ok(draft.id.startsWith('wsd_'));
  assert.equal(draft.workflows.length, 4);

  // Draft workflows must NOT be visible before publishing
  assert.equal((await api.get('/api/workflows', 'STUDENT')).body.workflows.length, beforeWorkflowCount);
  assert.equal((await api.get('/api/workspaces', 'STUDENT')).body.workspaces.length, 0);

  // Regenerate one workflow with updated name
  const regen = await api.post(`/api/workspaces/drafts/${draft.id}/workflows/${draft.workflows[2].tempId}/regenerate`, {
    name: 'Festival Venue Booking',
    description: 'Students book a venue lab with faculty approval and HOD approval over 4 hours.',
  }, 'ADMIN');
  assert.equal(regen.status, 200);
  assert.equal(regen.body.draft.workflows[2].name, 'Festival Venue Booking');

  // Duplicate workflow names are rejected at publish time
  const dupPub = await api.post('/api/workspaces/publish', {
    draftId: draft.id,
    name: 'College Fest 2026',
    workflows: [
      { tempId: draft.workflows[0].tempId, name: 'Same Name' },
      { tempId: draft.workflows[1].tempId, name: 'Same Name' },
    ],
  }, 'ADMIN');
  assert.equal(dupPub.status, 400);
  assert.match(dupPub.body.error, /Duplicate workflow name/i);

  // Publish concurrently twice — exactly one 201 and one 409 (no duplicate workspaces)
  const payload = {
    draftId: draft.id,
    name: 'College Fest 2026',
    description: 'Annual college festival workspace',
    workflows: [
      { tempId: draft.workflows[0].tempId, name: 'Event Registration' },
      { tempId: draft.workflows[1].tempId, name: 'Budget Approval' },
      { tempId: draft.workflows[2].tempId, name: 'Venue Booking' },
      // Omit workflows[3] to verify removal works
    ],
  };
  const [p1, p2] = await Promise.all([
    api.post('/api/workspaces/publish', payload, 'ADMIN'),
    api.post('/api/workspaces/publish', payload, 'ADMIN'),
  ]);
  assert.deepEqual([p1.status, p2.status].sort(), [201, 409]);
  const createdWs = p1.status === 201 ? p1.body.workspace : p2.body.workspace;
  assert.equal(createdWs.name, 'College Fest 2026');
  assert.equal(createdWs.workflowCount, 3);
  assert.equal((await api.get('/api/workspaces', 'STUDENT')).body.workspaces.length, 1);

  // Verify published workflows exist and carry workspaceId
  const venueWf = createdWs.workflows.find((w) => w.name === 'Venue Booking');
  assert.equal(venueWf.workspaceId, createdWs.id);
  const fullVenue = (await api.get(`/api/workflows/${venueWf.id}`, 'STUDENT')).body.workflow;
  assert.equal(fullVenue.workspaceId, createdWs.id);
  assert.equal(fullVenue.workspaceName, 'College Fest 2026');
});

test('partial failures block publish until retried or removed, and expired drafts return 404', async () => {
  const lab = readMock('build_lab_booking.json');
  setWorkspaceAgentForTest({
    async generateWorkspace({ prompt }) {
      return {
        ok: true,
        source: 'ai',
        draft: {
          name: 'Partial Workspace',
          description: prompt,
          prompt,
          mode: 'multi',
          source: 'ai',
          singleProcessDetected: false,
          limitExceeded: false,
          omittedProcesses: [],
          warnings: [],
          hasFailures: true,
          workflows: [
            {
              tempId: 'd_1',
              name: 'Lab Booking',
              description: lab.workflow.description,
              status: 'ready',
              source: 'ai',
              error: null,
              warnings: [],
              validation: { ok: true, errors: [] },
              workflow: { name: 'Lab Booking', description: lab.workflow.description, fields: lab.workflow.fields, steps: lab.workflow.steps },
              trace: [],
            },
            {
              tempId: 'd_2',
              name: 'Broken Flow',
              description: 'Fails on first try',
              status: 'failed',
              source: 'error',
              error: 'Gemini timed out after 20000 ms',
              warnings: [],
              validation: { ok: false, errors: [{ path: 'workflow', message: 'Gemini timed out' }] },
              workflow: null,
              trace: [],
            },
          ],
          trace: [],
        },
      };
    },
    async regenerateDraftWorkflow({ name, description }) {
      return {
        ok: true,
        status: 'ready',
        workflow: { name, description, fields: lab.workflow.fields, steps: lab.workflow.steps },
        trace: [],
        source: 'ai',
        error: null,
        validation: { ok: true, errors: [] },
        warnings: [],
      };
    },
  });

  try {
    const gen = await api.post('/api/workspaces/generate', { prompt: 'Test partial failure recovery flow', mode: 'multi' }, 'ADMIN');
    assert.equal(gen.status, 200);
    assert.equal(gen.body.draft.hasFailures, true);

    const blockedPub = await api.post('/api/workspaces/publish', { draftId: gen.body.draft.id }, 'ADMIN');
    assert.equal(blockedPub.status, 400);
    assert.match(blockedPub.body.error, /failed workflows/i);

    const retry = await api.post(`/api/workspaces/drafts/${gen.body.draft.id}/workflows/d_2/regenerate`, {}, 'ADMIN');
    assert.equal(retry.status, 200);
    assert.equal(retry.body.draft.hasFailures, false);

    // Expiring a draft makes it inaccessible
    expireDraftForTest(gen.body.draft.id);
    const expiredPub = await api.post('/api/workspaces/publish', { draftId: gen.body.draft.id }, 'ADMIN');
    assert.equal(expiredPub.status, 404);
  } finally {
    setWorkspaceAgentForTest(usingTestShim ? makeShimAgent() : null);
  }
});

test('workspace stats enforce submission visibility rules and Add Workflow + Edit preserve workspaceId', async () => {
  const gen = await api.post('/api/workspaces/generate', {
    prompt: 'Students book a lab slot with faculty approval and HOD approval over 2 hours.',
    mode: 'single',
  }, 'ADMIN');
  assert.equal(gen.status, 200);
  const pub = await api.post('/api/workspaces/publish', {
    draftId: gen.body.draft.id,
    name: 'Lab Workspace',
  }, 'ADMIN');
  assert.equal(pub.status, 201);
  const ws = pub.body.workspace;
  const wf = ws.workflows[0];

  // FACULTY submits a private request; STUDENT submits a request
  await api.post(`/api/workflows/${wf.id}/submissions`, {
    data: {
      student_name: 'Prof. Sharma', usn: 'FAC01', email: 'sharma@bmsce.ac.in',
      lab: 'AI/ML Lab', date: '2026-12-09', hours: '3',
    },
  }, 'FACULTY');
  const studentSub = (await api.post(`/api/workflows/${wf.id}/submissions`, {
    data: {
      student_name: 'Ananya', usn: '1BM24CS001', email: 'ananya@bmsce.ac.in',
      lab: 'AI/ML Lab', date: '2026-12-09', hours: '1',
    },
  }, 'STUDENT')).body.submission;
  assert.equal(studentSub.workspaceId, ws.id);
  assert.equal(studentSub.workspaceName, 'Lab Workspace');

  // STUDENT stats see ONLY 1 submission (never FACULTY's submission)
  const studentView = (await api.get(`/api/workspaces/${ws.id}`, 'STUDENT')).body.workspace;
  assert.equal(studentView.stats.total, 1);
  assert.equal(studentView.workflows[0].stats.total, 1);

  // ADMIN sees all 2 submissions
  const adminView = (await api.get(`/api/workspaces/${ws.id}`, 'ADMIN')).body.workspace;
  assert.equal(adminView.stats.total, 2);

  // Standalone grouping remains intact
  const list = (await api.get('/api/workspaces', 'STUDENT')).body;
  assert.ok(list.standalone.workflows.some((w) => w.id === 'wf_lab_booking'));

  // Add Workflow to existing workspace
  const addGen = await api.post(`/api/workspaces/${ws.id}/workflows/generate`, {
    prompt: 'Students request on-duty leave with class advisor faculty approval.',
  }, 'ADMIN');
  assert.equal(addGen.status, 200);
  const addPub = await api.post(`/api/workspaces/${ws.id}/workflows/publish`, {
    draftId: addGen.body.draft.id,
    name: 'Extra OD Flow',
  }, 'ADMIN');
  assert.equal(addPub.status, 201);
  assert.equal(addPub.body.workflow.workspaceId, ws.id);
  assert.equal(addPub.body.workspace.workflowCount, 2);
  // Repeat publish on addition draft -> 409
  assert.equal((await api.post(`/api/workspaces/${ws.id}/workflows/publish`, { draftId: addGen.body.draft.id }, 'ADMIN')).status, 409);

  // Editing a workspace workflow preserves workspaceId on the new version
  const edited = await api.post(`/api/workflows/${wf.id}/edit`, {
    instruction: 'Also require ADMIN check after HOD.',
  }, 'ADMIN');
  assert.equal(edited.status, 200);
  assert.equal(edited.body.workflow.workspaceId, ws.id);
  assert.notEqual(edited.body.workflow.id, wf.id);
});
