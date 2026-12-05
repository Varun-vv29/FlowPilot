import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers.js';
import { recordEvent, listAuditEvents, getAuditEvent, RETENTION_LIMIT } from '../src/audit.js';
import { setWorkspaceAgentForTest } from '../src/routes.js';
import * as store from '../src/store.js';

let api;
before(async () => { api = await startApi(); });
after(() => { setWorkspaceAgentForTest(null); api.close(); });

const workflow = { name: 'Audit test', description: 'Audit test workflow', fields: [{ key: 'name', label: 'Name', type: 'text', required: true }], steps: [
  { id: 's1', type: 'approval', label: 'Faculty review', approverRole: 'FACULTY', when: null },
  { id: 's2', type: 'notify', label: 'Draft confirmation', to: 'SUBMITTER', purpose: 'Confirm outcome', when: null },
] };

async function events(query = '') {
  return (await api.get('/api/audit-events?limit=100' + query, 'ADMIN')).body.events;
}

test('audit is ADMIN-only, validates filters, and omits details from lists', async () => {
  assert.equal((await api.get('/api/audit-events')).status, 401);
  assert.equal((await api.get('/api/audit-events', 'STUDENT')).status, 403);
  for (const query of ['limit=101', 'cursor=nope', 'category=invalid', 'from=nope', 'role=ADMIN']) {
    assert.equal((await api.get('/api/audit-events?' + query, 'ADMIN')).status, 400);
  }
  const rows = await events();
  assert.ok(rows.some((row) => row.type === 'auth.login'));
  assert.ok(rows.every((row) => !Object.hasOwn(row, 'details')));
  assert.equal((await api.get('/api/audit-events/' + rows[0].id, 'STUDENT')).status, 403);
  assert.equal((await api.get('/api/audit-events/missing', 'ADMIN')).status, 404);
});

test('failed authentication and malformed writes never capture credentials or bodies', async () => {
  await api.post('/api/auth/login', { username: 'PRIVATE_USERNAME', password: 'PRIVATE_PASSWORD' });
  await fetch(api.baseUrl + '/api/workspaces/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{PRIVATE_BODY' });
  const failed = await events('&outcome=failed');
  assert.ok(failed.length >= 2);
  const snapshots = JSON.stringify(failed.map((row) => getAuditEvent(row.id)));
  assert.ok(!snapshots.includes('PRIVATE_'));
  assert.ok(failed.some((row) => row.category === 'access' && row.actor.id === null));
});

test('generation snapshots survive retry, selective publication, and draft expiry', async () => {
  setWorkspaceAgentForTest({
    async generateWorkspace() { return { ok: true, draft: { name: 'Generated workspace', prompt: 'private prompt', mode: 'multi', hasFailures: true, workflows: [
      { tempId: 'd_1', name: 'First', status: 'ready', workflow, source: 'mock', validation: { ok: true, errors: [] } },
      { tempId: 'd_2', name: 'Second', status: 'failed', error: 'Build unavailable' },
    ] } }; },
    async regenerateDraftWorkflow() { return { status: 'ready', workflow: { ...workflow, name: 'Second' }, source: 'ai', validation: { ok: true, errors: [] } }; },
  });
  const generated = await api.post('/api/workspaces/generate', { prompt: 'Generate a workspace for audit tests', mode: 'multi' }, 'ADMIN');
  assert.equal(generated.status, 200);
  const draftId = generated.body.draft.id;
  const initial = (await events()).find((row) => row.type === 'workspace.generated' && row.draftId === draftId);
  assert.equal(initial.outcome, 'partial');
  const initialDetail = getAuditEvent(initial.id);
  assert.equal(initialDetail.details.workflows[1].status, 'failed');
  await api.post(`/api/workspaces/drafts/${draftId}/workflows/d_2/regenerate`, {}, 'ADMIN');
  assert.deepEqual(getAuditEvent(initial.id), initialDetail);
  const body = { draftId, name: 'Renamed workspace', workflows: [{ tempId: 'd_1', name: 'Final name' }] };
  const published = await api.post('/api/workspaces/publish', body, 'ADMIN');
  assert.equal(published.status, 201);
  assert.equal((await api.post('/api/workspaces/publish', body, 'ADMIN')).status, 409);
  const publishedEvents = (await events()).filter((row) => row.type === 'workspace.published' && row.draftId === draftId);
  assert.equal(publishedEvents.length, 1);
  const detail = getAuditEvent(publishedEvents[0].id).details;
  assert.equal(detail.workflows[0].tempId, 'd_1');
  assert.equal(detail.workflows[0].id, published.body.workspace.workflows[0].id);
  assert.equal(detail.workflows[0].name, 'Final name');
  assert.equal(detail.excludedWorkflows[0].tempId, 'd_2');
  const workspaceHistory = await events('&workspaceId=' + published.body.workspace.id);
  assert.ok(workspaceHistory.some((row) => row.id === initial.id));
  assert.ok(workspaceHistory.some((row) => row.type === 'workspace.generation.started'));
  store.expireDraftForTest(draftId);
  store.getWorkspaceDraft(draftId);
  assert.deepEqual(getAuditEvent(initial.id), initialDetail);
  setWorkspaceAgentForTest({ async generateWorkspace() { return { ok: false, unsupported: true, error: 'Unsupported' }; } });
  assert.equal((await api.post('/api/workspaces/generate', { prompt: 'Unsupported custom prompt' }, 'ADMIN')).status, 422);
  const failed = (await events()).find((row) => row.type === 'workspace.generation.failed');
  assert.ok(failed);
  assert.ok((await events()).some((row) => row.type === 'workspace.generation.started' && row.operationId === failed.operationId));
});

test('concurrent decisions yield one committed approval; veto preserves original audit history', async () => {
  const savedWorkflow = store.saveWorkflow(workflow);
  const created = await api.post(`/api/workflows/${savedWorkflow.id}/submissions`, { data: { name: 'PRIVATE_FORM_VALUE' } }, 'STUDENT');
  const id = created.body.submission.id;
  // Cache the faculty session before racing the writes.
  await api.get('/api/auth/me', 'FACULTY');
  const replies = await Promise.all([1, 2].map(() => api.post(`/api/submissions/${id}/decision`, { decision: 'approve', stepId: 's1' }, 'FACULTY')));
  assert.equal(replies.filter((reply) => reply.status === 200).length, 1);
  const before = (await events()).filter((row) => row.submissionId === id);
  assert.equal(before.filter((row) => row.type === 'step.approved').length, 1);
  assert.ok(before.some((row) => row.type === 'message.drafted'));
  assert.ok(before.some((row) => row.type === 'submission.completed'));
  assert.ok(before.some((row) => row.type === 'step.waiting'));
  const approved = before.find((row) => row.type === 'step.approved');
  assert.equal(approved.actor.id, 'faculty.demo');
  assert.equal((await api.post(`/api/submissions/${id}/veto`, {}, 'ADMIN')).status, 200);
  assert.deepEqual(getAuditEvent(approved.id).summary, approved.summary);
  const after = (await events()).filter((row) => row.submissionId === id);
  assert.ok(after.some((row) => row.type === 'submission.vetoed'));
  assert.ok(!JSON.stringify(after.map((row) => getAuditEvent(row.id))).includes('PRIVATE_FORM_VALUE'));
});

test('workflow additions and edits identify saved artifacts and source', async () => {
  const workspace = store.publishWorkspaceAtomically({ name: 'Addition audit', description: '', prompt: '', mode: 'single', createdBy: 'admin.demo', workflows: [workflow] }).workspace;
  setWorkspaceAgentForTest({ async generateWorkspaceAddition() {
    return { ok: true, workflow: { ...workflow, name: 'New addition' }, source: 'mock', validation: { ok: true, errors: [] } };
  } });
  const generated = await api.post(`/api/workspaces/${workspace.id}/workflows/generate`, { prompt: 'Add a workflow for audit testing' }, 'ADMIN');
  assert.equal(generated.status, 200);
  const draftId = generated.body.draft.id;
  const published = await api.post(`/api/workspaces/${workspace.id}/workflows/publish`, { draftId }, 'ADMIN');
  assert.equal(published.status, 201);
  const rows = await events('&workspaceId=' + workspace.id);
  assert.ok(rows.some((row) => row.type === 'workflow.generated' && row.draftId === draftId));
  const saved = rows.find((row) => row.type === 'workflow.published');
  assert.equal(getAuditEvent(saved.id).details.source, 'mock');
  const edited = await api.post(`/api/workflows/${published.body.workflow.id}/edit`, { instruction: 'Keep this workflow unchanged' }, 'ADMIN');
  assert.equal(edited.status, 200);
  const edit = (await events('&workspaceId=' + workspace.id)).find((row) => row.type === 'workflow.edited');
  assert.equal(getAuditEvent(edit.id).details.originalWorkflowId, published.body.workflow.id);
  assert.notEqual(edit.workflowId, published.body.workflow.id);
});

test('skipped steps and multiple message drafts are recorded without message contents', async () => {
  const wf = store.saveWorkflow({ ...workflow, name: 'Two notifications', steps: [
    { ...workflow.steps[0], when: { field: 'name', op: '==', value: 'skip approval' } },
    workflow.steps[1], { ...workflow.steps[1], id: 's3' },
  ] });
  const result = await api.post(`/api/workflows/${wf.id}/submissions`, { data: { name: 'PRIVATE_VALUE' } }, 'STUDENT');
  assert.equal(result.status, 201);
  const rows = (await events()).filter((row) => row.submissionId === result.body.submission.id);
  assert.equal(rows.filter((row) => row.type === 'message.drafted').length, 2);
  assert.equal(rows.filter((row) => row.type === 'step.skipped').length, 1);
  for (const row of rows.filter((row) => row.type === 'message.drafted')) {
    assert.equal(getAuditEvent(row.id).details.source, 'fallback');
    assert.ok(!Object.hasOwn(getAuditEvent(row.id).details, 'text'));
  }
});

test('store snapshots are immutable and pagination remains stable as new events arrive', () => {
  const input = { type: 'test.snapshot', summary: 'Snapshot', details: { values: ['original'] } };
  const saved = recordEvent(input);
  input.details.values.push('mutated');
  saved.details.values.push('returned copy mutated');
  assert.deepEqual(getAuditEvent(saved.id).details.values, ['original']);
  const first = listAuditEvents({ limit: '2' });
  recordEvent({ type: 'test.new', summary: 'New arrival' });
  const second = listAuditEvents({ limit: '2', cursor: first.nextCursor });
  assert.ok(second.events.every((row) => row.sequence < first.events.at(-1).sequence));
  for (let i = 0; i < RETENTION_LIMIT; i++) recordEvent({ type: 'test.retention', summary: 'Retention test' });
  assert.equal(getAuditEvent(saved.id), null);
  assert.equal(listAuditEvents().retention.discarded, true);
});
