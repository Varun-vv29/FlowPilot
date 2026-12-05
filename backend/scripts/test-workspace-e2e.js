// End-to-end acceptance test for AI Workspace Generation (Section 13).
// Runs against a fresh spawned server.js in --mock or --live mode.
// Usage: node backend/scripts/test-workspace-e2e.js [--mock | --live]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const mode = process.argv.includes('--live') ? 'live' : 'mock';
const rootDir = fileURLToPath(new URL('../..', import.meta.url));
const serverFile = fileURLToPath(new URL('../src/server.js', import.meta.url));
const festPrompt = JSON.parse(
  fs.readFileSync(fileURLToPath(new URL('../../mocks/workspace_samples.json', import.meta.url)), 'utf8'),
).samples[0].description;

const ACCOUNTS = {
  STUDENT: { username: 'student.demo', password: 'Campus-Fern-27' },
  FACULTY: { username: 'faculty.demo', password: 'Lecture-Maple-48' },
  HOD: { username: 'hod.demo', password: 'Dept-Cedar-63' },
  PRINCIPAL: { username: 'principal.demo', password: 'Hall-Aster-85' },
  ADMIN: { username: 'admin.demo', password: 'Office-Birch-94' },
};

function startServer(port) {
  const child = spawn(process.execPath, [serverFile], {
    cwd: rootDir,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      DEMO_ACCOUNTS_ENABLED: 'true',
      USE_MOCK_AI: mode === 'mock' ? 'true' : 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', c => { logs += c; });
  child.stderr.on('data', c => { logs += c; });

  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server start timeout:\n${logs}`)), 10000);
    child.stdout.on('data', chunk => {
      if (String(chunk).includes('FlowPilot server')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on('exit', code => {
      clearTimeout(timer);
      reject(new Error(`Server exited early (${code}):\n${logs}`));
    });
  });

  return { child, ready };
}

function makeClient(baseUrl) {
  const cookies = {};
  async function login(role) {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ACCOUNTS[role]),
    });
    assert.equal(res.status, 200, `Login failed for ${role}`);
    cookies[role] = res.headers.get('set-cookie').split(';')[0];
  }
  return async function api(method, path, body, as = 'ADMIN', timeoutMs = 90000) {
    if (as && !cookies[as]) await login(as);
    const headers = body !== undefined ? { 'Content-Type': 'application/json' } : {};
    if (as) headers.Cookie = cookies[as];
    const res = await fetch(`${baseUrl}/api${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = { raw: text }; }
    return { status: res.status, ok: res.ok, body: parsed };
  };
}

function buildDataForWorkflow(wf, numberOverride) {
  const data = {};
  for (const field of wf.fields) {
    if (field.type === 'number') {
      data[field.key] = numberOverride !== undefined ? numberOverride : 5;
    } else if (field.type === 'select') {
      data[field.key] = field.options[0];
    } else if (field.type === 'email') {
      data[field.key] = 'student@bmsce.ac.in';
    } else if (field.type === 'date') {
      data[field.key] = field.key.includes('to') ? '2026-12-20' : '2026-12-18';
    } else if (field.type === 'textarea') {
      data[field.key] = 'College festival submission test';
    } else {
      const k = field.key.toLowerCase();
      if (k.includes('club')) data[field.key] = 'Coding Club';
      else if (k.includes('event')) data[field.key] = 'Tech Fest Hackathon';
      else if (k.includes('venue')) data[field.key] = 'Main Auditorium';
      else if (k.includes('usn')) data[field.key] = '1BM24CS010';
      else data[field.key] = 'Ananya Rao';
    }
  }
  return data;
}

async function approveChain(api, sub, expectedRoles) {
  const seenRoles = [];
  let current = sub;
  while (current.status === 'pending_approval') {
    const role = current.waitingForRole;
    seenRoles.push(role);
    const inbox = await api('GET', '/approvals', undefined, role);
    assert.equal(inbox.status, 200);
    assert.ok(inbox.body.submissions.some(s => s.id === current.id), `Expected ${current.id} in ${role} inbox`);
    const dec = await api('POST', `/submissions/${current.id}/decision`, {
      decision: 'approve',
      stepId: current.currentStepId,
      comment: `Approved by ${role}`,
    }, role);
    assert.equal(dec.status, 200, `Decision by ${role} failed: ${JSON.stringify(dec.body)}`);
    current = dec.body.submission;
  }
  assert.deepEqual(seenRoles, expectedRoles);
  assert.equal(current.status, 'completed');
  assert.ok(current.message?.text?.trim(), 'Expected confirmation message');
  if (mode === 'live') {
    assert.equal(current.message.source, 'ai', 'Expected AI-drafted confirmation message in live mode');
  }
  return current;
}

const port = 3700 + Math.floor(Math.random() * 200);
const baseUrl = `http://localhost:${port}`;
const { child, ready } = startServer(port);

try {
  await ready;
  const api = makeClient(baseUrl);

  const health = await api('GET', '/health', undefined, null);
  assert.equal(health.status, 200);
  assert.equal(health.body.mockAi, mode === 'mock');

  // 1. Unauthorized role checks
  for (const role of ['STUDENT', 'FACULTY', 'HOD', 'PRINCIPAL']) {
    assert.equal((await api('POST', '/workspaces/generate', { prompt: festPrompt, mode: 'multi' }, role)).status, 403);
    assert.equal((await api('POST', '/workspaces/publish', { draftId: 'wsd_none' }, role)).status, 403);
  }

  // 2. Mock unsupported prompt check
  if (mode === 'mock') {
    const unsupported = await api('POST', '/workspaces/generate', {
      prompt: 'Hospital pharmacy cold-storage auditing and dispatch workflow.',
      mode: 'multi',
    }, 'ADMIN');
    assert.equal(unsupported.status, 422);
    assert.equal(unsupported.body.code, 'MOCK_UNSUPPORTED_PROMPT');
  }

  // 3. Generate College Fest Management workspace
  console.log(`[${mode}] Generating College Fest workspace...`);
  const gen = await api('POST', '/workspaces/generate', { prompt: festPrompt, mode: 'multi' }, 'ADMIN', 120000);
  assert.equal(gen.status, 200, JSON.stringify(gen.body));
  const draft = gen.body.draft;
  assert.equal(draft.hasFailures, false, JSON.stringify(draft.workflows.map(w => ({ n: w.name, err: w.error }))));
  assert.equal(draft.workflows.length, 4, `Expected 4 workflows, got ${draft.workflows.map(w => w.name).join(', ')}`);
  if (mode === 'live') assert.equal(draft.source, 'ai');
  else assert.equal(draft.source, 'mock');

  // Verify draft isolation before publish
  assert.equal((await api('GET', '/workspaces', undefined, 'STUDENT')).body.workspaces.length, 0);

  // 4. Publish workspace & check duplicate publish guard
  const pub = await api('POST', '/workspaces/publish', { draftId: draft.id }, 'ADMIN');
  assert.equal(pub.status, 201, JSON.stringify(pub.body));
  const ws = pub.body.workspace;
  assert.equal(ws.workflowCount, 4);
  const dupPub = await api('POST', '/workspaces/publish', { draftId: draft.id }, 'ADMIN');
  assert.equal(dupPub.status, 409);

  // Locate each of the 4 workflows by semantic keyword
  const findWf = (re) => ws.workflows.find(w => re.test(w.name));
  const wfEvent = findWf(/event/i);
  const wfBudget = findWf(/budget/i);
  const wfVenue = findWf(/venue/i);
  const wfOd = findWf(/on[- ]?duty|\bod\b/i);
  assert.ok(wfEvent && wfBudget && wfVenue && wfOd, `Missing one of 4 expected workflows: ${ws.workflows.map(w => w.name).join(', ')}`);

  // Fetch full definitions
  const fullEvent = (await api('GET', `/workflows/${wfEvent.id}`, undefined, 'STUDENT')).body.workflow;
  const fullBudget = (await api('GET', `/workflows/${wfBudget.id}`, undefined, 'STUDENT')).body.workflow;
  const fullVenue = (await api('GET', `/workflows/${wfVenue.id}`, undefined, 'STUDENT')).body.workflow;
  const fullOd = (await api('GET', `/workflows/${wfOd.id}`, undefined, 'STUDENT')).body.workflow;

  // Verify conditional approval rules exist on Budget (>10000 PRINCIPAL) and Venue (>4 HOD)
  assert.ok(fullBudget.steps.some(s => s.type === 'approval' && s.approverRole === 'PRINCIPAL' && s.when?.op === '>' && Number(s.when?.value) === 10000));
  assert.ok(fullVenue.steps.some(s => s.type === 'approval' && s.approverRole === 'HOD' && s.when?.op === '>' && Number(s.when?.value) === 4));

  // 5. Student submits forms & approvals execute with conditional triggers/skips
  const sEvent = (await api('POST', `/workflows/${fullEvent.id}/submissions`, { data: buildDataForWorkflow(fullEvent) }, 'STUDENT')).body.submission;
  assert.equal(sEvent.workspaceName, ws.name);
  await approveChain(api, sEvent, ['FACULTY']);

  const sBudgetHigh = (await api('POST', `/workflows/${fullBudget.id}/submissions`, { data: buildDataForWorkflow(fullBudget, 15000) }, 'STUDENT')).body.submission;
  await approveChain(api, sBudgetHigh, ['FACULTY', 'PRINCIPAL']);

  const sBudgetLow = (await api('POST', `/workflows/${fullBudget.id}/submissions`, { data: buildDataForWorkflow(fullBudget, 5000) }, 'STUDENT')).body.submission;
  const completedLowBudget = await approveChain(api, sBudgetLow, ['FACULTY']);
  assert.ok(completedLowBudget.timeline.some(e => e.result === 'skipped'), 'Low budget should skip PRINCIPAL step');

  const sVenueLong = (await api('POST', `/workflows/${fullVenue.id}/submissions`, { data: buildDataForWorkflow(fullVenue, 6) }, 'STUDENT')).body.submission;
  await approveChain(api, sVenueLong, ['FACULTY', 'HOD']);

  const sVenueShort = (await api('POST', `/workflows/${fullVenue.id}/submissions`, { data: buildDataForWorkflow(fullVenue, 2) }, 'STUDENT')).body.submission;
  const completedShortVenue = await approveChain(api, sVenueShort, ['FACULTY']);
  assert.ok(completedShortVenue.timeline.some(e => e.result === 'skipped'), 'Short venue booking should skip HOD step');

  const sOd = (await api('POST', `/workflows/${fullOd.id}/submissions`, { data: buildDataForWorkflow(fullOd) }, 'STUDENT')).body.submission;
  await approveChain(api, sOd, ['FACULTY']);

  // 6. Privacy-scoped workspace statistics
  await api('POST', `/workflows/${fullEvent.id}/submissions`, { data: buildDataForWorkflow(fullEvent) }, 'FACULTY');
  const studentWs = (await api('GET', `/workspaces/${ws.id}`, undefined, 'STUDENT')).body.workspace;
  const adminWs = (await api('GET', `/workspaces/${ws.id}`, undefined, 'ADMIN')).body.workspace;
  assert.equal(studentWs.stats.total, 6);
  assert.equal(studentWs.stats.completed, 6);
  assert.equal(adminWs.stats.total, 7, 'ADMIN sees all 7 submissions including FACULTY submission');

  // 7. Add Workflow without altering existing workflows or submissions
  const addGen = await api('POST', `/workspaces/${ws.id}/workflows/generate`, {
    prompt: 'Students book a lab slot by giving name, USN, email, lab, date, hours and purpose. Lab in-charge faculty approves. If over 2 hours HOD approves. Mark Booked and notify student.',
  }, 'ADMIN', 60000);
  assert.equal(addGen.status, 200, JSON.stringify(addGen.body));
  const addPub = await api('POST', `/workspaces/${ws.id}/workflows/publish`, { draftId: addGen.body.draft.id }, 'ADMIN');
  assert.equal(addPub.status, 201);
  assert.equal(addPub.body.workspace.workflowCount, 5);
  assert.equal(addPub.body.workspace.stats.completed, 6, 'Existing submissions unchanged');

  // 8. Single-workflow workspace & legacy workflow remain functional
  const singleGen = await api('POST', '/workspaces/generate', {
    prompt: 'Students request on-duty leave with name, USN, email, event name, days and reason. Class advisor approves, HOD approves if days > 2. Mark OD Granted and notify student.',
    mode: 'single',
  }, 'ADMIN', 60000);
  assert.equal(singleGen.status, 200);
  const singlePub = await api('POST', '/workspaces/publish', { draftId: singleGen.body.draft.id }, 'ADMIN');
  assert.equal(singlePub.status, 201);
  const seedSub = await api('GET', '/submissions/sub_1001', undefined, 'ADMIN');
  assert.equal(seedSub.status, 200);

  console.log(`[${mode}] ALL ACCEPTANCE CHECKS PASSED! Workspace="${ws.name}", workflows=${ws.workflows.map(w => w.name).join(', ')}`);
} finally {
  child.kill();
}
