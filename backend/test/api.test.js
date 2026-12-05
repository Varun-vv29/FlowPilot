import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { app } from '../src/server.js';
import { validateWorkflow } from '../src/validate.js';
import { listWorkflows } from '../src/store.js';
import { pickMock } from '../src/agent/mockFallback.js';

let server;
let base;
before(async () => {
  process.env.USE_MOCK_AI = 'true';
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => new Promise(resolve => server.close(resolve)));
async function request(path, body, expected = 200) {
  const response = await fetch(base + path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  assert.equal(response.status, expected, JSON.stringify(result));
  return result;
}
const data = hours => ({ student_name: 'Test Student', usn: 'TEST01', email: 'test@example.com',
  lab: 'AI/ML Lab', date: '2026-12-09', hours, purpose: 'Project' });
const submit = async hours => (await request('/workflows/wf_lab_booking/submissions', { data: data(hours) }, 201)).submission;
const decide = async (id, role, decision = 'approve', expected = 200) => request(`/submissions/${id}/decision`, { role, decision, comment: 'Checked' }, expected);

test('all GET endpoints expose contract shapes and seeded data', async () => {
  assert.deepEqual(await request('/health'), { ok: true, mockAi: true });
  assert.equal((await request('/samples')).samples.length, 3);
  const { workflows } = await request('/workflows');
  assert.equal(workflows.length, 3);
  assert.equal(workflows[0].fieldCount > 0, true);
  assert.equal('fields' in workflows[0], false);
  assert.equal((await request('/workflows/wf_lab_booking')).workflow.fields.length, 7);
  assert.equal((await request('/submissions')).submissions.length, 3);
  assert.equal((await request('/submissions/sub_1001')).submission.id, 'sub_1001');
  const inbox = (await request('/approvals?role=HOD')).submissions;
  assert.ok(inbox.length > 0 && inbox.every(item => item.waitingForRole === 'HOD'));
  assert.ok((await request('/submissions?workflowId=wf_lab_booking')).submissions.every(item => item.workflowId === 'wf_lab_booking'));
});

test('build saves fresh ids and mock results are independent copies', async () => {
  const first = await request('/workflows/build', { description: 'Book a lab for a project' });
  const second = await request('/workflows/build', { description: 'Book a lab for a project' });
  assert.equal(first.source, 'mock');
  assert.match(first.workflow.id, /^wf_[a-z0-9]{4}$/);
  assert.notEqual(first.workflow.id, second.workflow.id);
  assert.equal(first.trace.length, 20);
  assert.deepEqual((await request(`/workflows/${first.workflow.id}`)).workflow, first.workflow);
  const mock = pickMock('lab');
  mock.workflow.fields.length = 0;
  assert.equal(pickMock('lab').workflow.fields.length, 7);
  assert.equal(pickMock('leave').workflow.id, 'wf_od_request');
  assert.equal(pickMock('club event').workflow.id, 'wf_event_permission');
});

test('approval chain converts numbers, updates waiting entries, completes and drafts message', async () => {
  const sub = await submit('3');
  assert.equal(sub.data.hours, 3);
  assert.equal(sub.waitingForRole, 'FACULTY');
  await decide(sub.id, 'HOD', 'approve', 403);
  const faculty = (await decide(sub.id, 'FACULTY')).submission;
  assert.equal(faculty.waitingForRole, 'HOD');
  assert.equal(faculty.timeline.length, 2);
  assert.equal(faculty.timeline[0].result, 'approved');
  const completed = (await decide(sub.id, 'HOD')).submission;
  assert.equal(completed.status, 'completed');
  assert.equal(completed.statusLabel, 'Booked');
  assert.equal(completed.currentStepId, null);
  assert.equal(completed.waitingForRole, null);
  assert.equal(completed.timeline.length, 4);
  assert.equal(completed.message.source, 'fallback');
  assert.match(completed.message.text, /Status: Booked/);
  await decide(sub.id, 'HOD', 'approve', 409);
});

test('short booking skips HOD and rejection stops execution', async () => {
  const short = await submit(1);
  const completed = (await decide(short.id, 'FACULTY')).submission;
  assert.equal(completed.status, 'completed');
  assert.equal(completed.timeline[1].result, 'skipped');
  assert.equal(completed.timeline[1].comment, 'Condition hours > 2 was false');
  const rejected = (await decide((await submit(3)).id, 'FACULTY', 'reject')).submission;
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.timeline.length, 1);
  assert.equal(rejected.timeline[0].result, 'rejected');
  assert.match(rejected.message.text, /rejected/);
});

test('bad input and unknown API paths return JSON errors', async () => {
  for (const path of ['/unknown', '/workflows/missing', '/submissions/missing']) {
    assert.equal((await request(path, undefined, 404)).error, 'Not found');
  }
  await request('/approvals?role=STUDENT', undefined, 400);
  await request('/workflows/build', {}, 400);
  await request('/workflows/build', { description: 'short' }, 400);
  await request('/workflows/build', { description: 'a'.repeat(1001) }, 400);
  await request('/workflows/missing/submissions', { data: {} }, 404);
  const missing = await request('/workflows/wf_lab_booking/submissions', { data: {} }, 400);
  assert.ok(missing.fields.includes('hours'));
  await request('/workflows/wf_lab_booking/submissions', { data: data('abc') }, 400);
  await request('/workflows/wf_lab_booking/submissions', { data: [] }, 400);
  await decide('missing', 'FACULTY', 'approve', 404);
  await decide('sub_1001', 'FACULTY', 'invalid', 400);
  const response = await fetch(base + '/workflows/build', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'Invalid JSON');
});

test('validator accepts seeds and reports the contract repair errors', () => {
  for (const workflow of listWorkflows()) assert.deepEqual(validateWorkflow(workflow), { ok: true, errors: [] });
  const workflow = pickMock('lab').workflow;
  delete workflow.steps[1].approverRole;
  assert.deepEqual(validateWorkflow(workflow).errors, [{ path: 'steps[1].approverRole', message: "Approval step 's2' has no approverRole. Use one of FACULTY, HOD, PRINCIPAL, ADMIN." }]);
  workflow.steps = workflow.steps.filter(step => step.type !== 'notify');
  assert.ok(validateWorkflow(workflow).errors.some(error => error.message === 'Workflow has no notify step to SUBMITTER. Add one so the requester gets a confirmation.'));
  assert.equal(validateWorkflow(null).ok, false);
});
