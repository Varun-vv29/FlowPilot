// Tests for the POST routes 3, 6 and 10 (ARCHITECTURE.md → "Exact route behaviour").
// Run from the repo root: node --test backend/test/routes-post.test.js
// Kept apart from routes.test.js: these tests change the store, and each test file gets its own process (and store).

// helpers.js always uses the cached agent run (USE_MOCK_AI=true): the route 3 test compares against
// mocks/build_lab_booking.json, and tests must not spend Gemini quota.
// Requests are made as a signed-in demo account: ADMIN builds, STUDENT submits, reviewers decide.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { startApi } from './helpers.js';

let api;

before(async () => {
  api = await startApi();
});

after(() => {
  api.close();
});

function readMock(name) {
  const file = fileURLToPath(new URL(`../../mocks/${name}`, import.meta.url));
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const errors = readMock('errors.json');

// Builds are made as ADMIN; everything else defaults to STUDENT (the requester)
function post(path, body, as = path === '/api/workflows/build' ? 'ADMIN' : 'STUDENT') {
  return api.post(path, body, as);
}

function get(path, as = 'ADMIN') {
  return api.get(path, as);
}

// A reviewer's decision on the step the submission is waiting on (or `stepId` to override it)
async function decideAs(role, id, body) {
  const current = (await get(`/api/submissions/${id}`, 'ADMIN')).body.submission;
  return post(`/api/submissions/${id}/decision`, { stepId: current?.currentStepId ?? 's1', ...body }, role);
}

// A new lab booking from the student, waiting for FACULTY
async function newLabBooking(overrides) {
  return (await post('/api/workflows/wf_lab_booking/submissions', { data: labData(overrides) })).body.submission;
}

// A complete, valid lab booking form
function labData(overrides = {}) {
  return {
    student_name: 'Varun Vaval',
    usn: '1BM24CS150',
    email: 'varun.cs24@bmsce.ac.in',
    lab: 'AI/ML Lab',
    date: '2026-12-09',
    hours: '3',
    purpose: 'Train the CNN model for our mini project',
    ...overrides,
  };
}

// ---------- Route 3: build ----------

test('route 3: every role except ADMIN is 403, checked before the body and before the builder runs', async () => {
  const count = (await get('/api/workflows')).body.workflows.length;
  for (const role of ['STUDENT', 'FACULTY', 'HOD', 'PRINCIPAL']) {
    const res = await post('/api/workflows/build', {}, role);
    assert.equal(res.status, 403, role);
    assert.deepEqual(res.body, errors['403_build']);
  }
  assert.equal((await get('/api/workflows')).body.workflows.length, count, 'nothing was saved');
});

test('route 3: builds, saves under a new id with the user\'s trimmed text, returns trace and source', async () => {
  const description = '  Students book a lab for some hours; the HOD approves long bookings.  ';
  const { status, body } = await post('/api/workflows/build', { description });
  const mock = readMock('build_lab_booking.json');

  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body), ['workflow', 'trace', 'source']);
  assert.match(body.workflow.id, /^wf_[a-z0-9]{4}$/);
  assert.equal(body.workflow.description, description.trim());
  assert.equal(body.workflow.name, mock.workflow.name);
  assert.deepEqual(body.workflow.steps, mock.workflow.steps);
  assert.deepEqual(body.trace, mock.trace);
  assert.equal(body.source, 'mock');

  // It is saved: it shows up first in the list and can be fetched
  const list = await get('/api/workflows');
  assert.equal(list.body.workflows[0].id, body.workflow.id);
  assert.deepEqual((await get(`/api/workflows/${body.workflow.id}`)).body.workflow, body.workflow);
});

test('route 3: a missing or non-string description is 400 "description is required"', async () => {
  for (const body of [{}, { description: 42 }, { description: null }]) {
    const res = await post('/api/workflows/build', body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.deepEqual(res.body, errors['400_build'], JSON.stringify(body));
  }
});

test('route 3: under 10 or over 1000 characters after trimming is 400 with the length message', async () => {
  for (const description of ['short', '   too short   ', 'x'.repeat(1001)]) {
    const res = await post('/api/workflows/build', { description });
    assert.equal(res.status, 400, `length ${description.length}`);
    assert.deepEqual(res.body, errors['400_build_length']);
  }
});

// ---------- Route 6: submit ----------

test('route 6: a valid form returns 201 and a submission waiting for FACULTY, like submission_create.json', async () => {
  const { status, body } = await post('/api/workflows/wf_lab_booking/submissions', { data: labData(), submittedBy: 'admin.demo' });
  const mock = readMock('submission_create.json').submission;

  assert.equal(status, 201);
  assert.deepEqual(Object.keys(body), ['submission']);
  assert.deepEqual(Object.keys(body.submission), Object.keys(mock));
  assert.equal(body.submission.submittedBy, 'student.demo', 'the owner comes from the session, not the body');
  assert.deepEqual(body.submission.data, mock.data, 'hours "3" is stored as the number 3');
  assert.equal(body.submission.statusLabel, 'Waiting for FACULTY');
  assert.equal((await get(`/api/submissions/${body.submission.id}`)).status, 200);
});

test('route 6: an unknown workflow is 404, checked before the body', async () => {
  const res = await post('/api/workflows/wf_nope/submissions', { data: 'not even an object' });
  assert.equal(res.status, 404);
  assert.deepEqual(res.body, errors['404']);
});

test('route 6: data that is not a plain object is 400 "data must be an object"', async () => {
  for (const body of [{}, { data: null }, { data: 'x' }, { data: [1, 2] }]) {
    const res = await post('/api/workflows/wf_lab_booking/submissions', body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.deepEqual(res.body, errors['400_submission_body'], JSON.stringify(body));
  }
});

test('route 6: required fields that are missing, null or blank are listed in field order', async () => {
  const data = labData({ usn: '   ', hours: null });
  delete data.student_name;
  const res = await post('/api/workflows/wf_lab_booking/submissions', { data });
  assert.equal(res.status, 400);
  assert.deepEqual(res.body, { error: 'Missing required fields', fields: ['student_name', 'usn', 'hours'] });
});

test('route 6: a number field that is not a number, or a select value outside options, is invalid', async () => {
  const res = await post('/api/workflows/wf_lab_booking/submissions', { data: labData({ hours: 'three', lab: 'Chemistry Lab' }) });
  assert.equal(res.status, 400);
  assert.deepEqual(res.body, { error: 'Some fields have invalid values', fields: ['lab', 'hours'] });
});

test('route 6: missing fields are reported before invalid ones', async () => {
  const res = await post('/api/workflows/wf_lab_booking/submissions', { data: labData({ usn: '', hours: 'three' }) });
  assert.equal(res.status, 400);
  assert.deepEqual(res.body, { error: 'Missing required fields', fields: ['usn'] });
});

test('route 6: strings are trimmed, unknown keys dropped, and a blank optional field left out', async () => {
  const data = labData({ student_name: '  Varun Vaval  ', purpose: '   ', hacker: 'drop me' });
  const { status, body } = await post('/api/workflows/wf_lab_booking/submissions', { data });
  assert.equal(status, 201);
  assert.equal(body.submission.data.student_name, 'Varun Vaval');
  assert.equal('purpose' in body.submission.data, false, 'blank optional field is left out');
  assert.equal('hacker' in body.submission.data, false, 'unknown key is dropped');
});

test('route 6: hours 1 skips nothing yet (still waits for FACULTY); the number is converted', async () => {
  const { body } = await post('/api/workflows/wf_lab_booking/submissions', { data: labData({ hours: ' 1 ' }) });
  assert.equal(body.submission.data.hours, 1);
  assert.equal(body.submission.waitingForRole, 'FACULTY');
});

// ---------- Route 10: decision ----------

test('route 10: the demo flow, FACULTY approves → HOD approves → completed "Booked" with a message', async () => {
  const created = await newLabBooking();

  const first = await decideAs('FACULTY', created.id, { decision: 'approve', comment: '  Slot is free  ' });
  assert.equal(first.status, 200);
  assert.deepEqual(Object.keys(first.body), ['submission']);
  assert.equal(first.body.submission.statusLabel, 'Waiting for HOD');
  assert.equal(first.body.submission.timeline[0].by, 'FACULTY', 'the role comes from the session');
  assert.equal(first.body.submission.timeline[0].comment, 'Slot is free', 'comment is trimmed');

  const second = await decideAs('HOD', created.id, { decision: 'approve', comment: 'OK for project' });
  assert.equal(second.status, 200);
  assert.equal(second.body.submission.status, 'completed');
  assert.equal(second.body.submission.statusLabel, 'Booked');
  assert.ok(second.body.submission.message);

  // It left the HOD inbox
  const inbox = await get('/api/approvals', 'HOD');
  assert.equal(inbox.body.submissions.some((sub) => sub.id === created.id), false);
});

test('route 10: an unknown submission is 404, checked first', async () => {
  const res = await post('/api/submissions/sub_9999/decision', { decision: 'maybe' }, 'FACULTY');
  assert.equal(res.status, 404);
  assert.deepEqual(res.body, errors['404']);
});

test('route 10: a bad decision or a missing stepId is 400 with the locked message', async () => {
  const badDecision = await post('/api/submissions/sub_1003/decision', { decision: 'maybe', stepId: 's1' }, 'FACULTY');
  assert.equal(badDecision.status, 400);
  assert.deepEqual(badDecision.body, errors['400_decision']);

  for (const stepId of [undefined, '', 42]) {
    const res = await post('/api/submissions/sub_1003/decision', { decision: 'approve', stepId }, 'FACULTY');
    assert.equal(res.status, 400, `stepId ${stepId}`);
    assert.deepEqual(res.body, errors['400_decision_step']);
  }
});

test('route 10: a submission that is not pending is 409 (ADMIN can see it, so it is not a 404)', async () => {
  const res = await post('/api/submissions/sub_1002/decision', { decision: 'approve', stepId: 's1' }, 'ADMIN');
  assert.equal(res.status, 409);
  assert.deepEqual(res.body, errors['409_decision']);
});

test('route 10: a reviewer who may not see the submission gets 404, and a body role grants nothing', async () => {
  // sub_1001 waits for HOD: FACULTY can't see it, even when claiming to be HOD in the body
  const res = await post('/api/submissions/sub_1001/decision', { role: 'HOD', decision: 'approve', stepId: 's2' }, 'FACULTY');
  assert.equal(res.status, 404);
  // The student owns it but has no approval role
  const own = await post('/api/submissions/sub_1001/decision', { decision: 'approve', stepId: 's2' }, 'STUDENT');
  assert.equal(own.status, 403);
  assert.deepEqual(own.body, { error: 'This submission is waiting for HOD, not STUDENT' });
});

test('route 10: ADMIN deciding a step assigned to another role is 403 with the locked message format', async () => {
  const res = await post('/api/submissions/sub_1001/decision', { decision: 'approve', stepId: 's2' }, 'ADMIN');
  assert.equal(res.status, 403);
  assert.deepEqual(res.body, { error: 'This submission is waiting for HOD, not ADMIN' });
});

test('route 10: a stale stepId (the run has moved on) is 409 and changes nothing', async () => {
  const created = await newLabBooking();
  await decideAs('FACULTY', created.id, { decision: 'approve' });
  // HOD now owns step s2; a stale click for s1 must not approve it
  const stale = await post(`/api/submissions/${created.id}/decision`, { decision: 'approve', stepId: 's1' }, 'HOD');
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body, errors['409_decision_stale']);
  assert.equal((await get(`/api/submissions/${created.id}`)).body.submission.statusLabel, 'Waiting for HOD');
});

test('route 10: two reviewers deciding the same step at once: one wins, the other is rejected, one final state', async () => {
  const created = await newLabBooking();
  const url = `/api/submissions/${created.id}/decision`;
  const [a, b] = await Promise.all([
    post(url, { decision: 'approve', stepId: 's1' }, 'FACULTY'),
    post(url, { decision: 'reject', stepId: 's1' }, 'FACULTY'),
  ]);
  // Whichever runs second finds the request no longer waiting for FACULTY, so FACULTY can't see it: 404
  assert.deepEqual([a.status, b.status].sort(), [200, 404]);
  const final = (await get(`/api/submissions/${created.id}`)).body.submission;
  const s1 = final.timeline.filter((entry) => entry.stepId === 's1');
  assert.equal(s1.length, 1, 'step s1 was decided exactly once');
  assert.equal(s1[0].result, a.status === 200 ? 'approved' : 'rejected');
});

test('route 10: a reject with a blank comment stores comment null and labels it "Rejected by FACULTY"', async () => {
  const res = await decideAs('FACULTY', 'sub_1003', { decision: 'reject', comment: '   ' });
  assert.equal(res.status, 200);
  assert.equal(res.body.submission.status, 'rejected');
  assert.equal(res.body.submission.statusLabel, 'Rejected by FACULTY');
  assert.equal(res.body.submission.timeline[0].comment, null);
});

test('route 10: a comment longer than 300 characters is cut to 300', async () => {
  const created = await newLabBooking();
  const res = await decideAs('FACULTY', created.id, { decision: 'approve', comment: 'a'.repeat(400) });
  assert.equal(res.body.submission.timeline[0].comment.length, 300);
});

// ---------- Admin veto ----------

test('veto: only ADMIN may veto (403 for every other role, even for their own request)', async () => {
  const created = await newLabBooking();
  for (const role of ['STUDENT', 'FACULTY', 'HOD', 'PRINCIPAL']) {
    const res = await post(`/api/submissions/${created.id}/veto`, { role: 'ADMIN' }, role);
    assert.equal(res.status, 403, role);
    assert.deepEqual(res.body, errors['403_veto']);
  }
  assert.equal((await post('/api/submissions/sub_9999/veto', {}, 'ADMIN')).status, 404);
});

test('veto while pending: the waiting entry becomes "rejected by ADMIN", the reviewer loses it', async () => {
  const created = await newLabBooking();
  const res = await post(`/api/submissions/${created.id}/veto`, { comment: '  Lab closed for audit  ' }, 'ADMIN');
  assert.equal(res.status, 200);
  const sub = res.body.submission;
  assert.equal(sub.status, 'rejected');
  assert.equal(sub.statusLabel, 'Rejected by ADMIN');
  assert.equal(sub.waitingForRole, null);
  assert.deepEqual(sub.timeline.map((e) => [e.stepId, e.result, e.by, e.comment]), [['s1', 'rejected', 'ADMIN', 'Lab closed for audit']]);
  assert.match(sub.message.text, /rejected/);
  assert.equal((await get('/api/approvals', 'FACULTY')).body.submissions.some((s) => s.id === created.id), false);
  // The student sees the final state
  assert.equal((await get(`/api/submissions/${created.id}`, 'STUDENT')).body.submission.statusLabel, 'Rejected by ADMIN');
});

test('veto after completion: an "Admin override" entry is appended and every earlier event is kept', async () => {
  const created = await newLabBooking({ hours: '1' });
  const done = (await decideAs('FACULTY', created.id, { decision: 'approve' })).body.submission;
  assert.equal(done.status, 'completed');

  const res = await post(`/api/submissions/${created.id}/veto`, {}, 'ADMIN');
  assert.equal(res.status, 200);
  const sub = res.body.submission;
  assert.equal(sub.status, 'rejected');
  assert.equal(sub.statusLabel, 'Rejected by ADMIN');
  assert.deepEqual(sub.timeline.slice(0, -1), done.timeline, 'earlier approvals and completion are untouched');
  const last = sub.timeline.at(-1);
  assert.deepEqual({ ...last, at: 'x' }, { stepId: null, type: 'override', label: 'Admin override', result: 'rejected', by: 'ADMIN', comment: null, at: 'x' });
  assert.notEqual(sub.message.text, done.message.text, 'the message is replaced by the rejection notice');
  assert.match(sub.message.text, /rejected/);
});

test('veto: an already rejected request stays rejected (409, nothing changes)', async () => {
  const created = await newLabBooking();
  await post(`/api/submissions/${created.id}/veto`, {}, 'ADMIN');
  const before = (await get(`/api/submissions/${created.id}`)).body.submission;
  const again = await post(`/api/submissions/${created.id}/veto`, { comment: 'again' }, 'ADMIN');
  assert.equal(again.status, 409);
  assert.deepEqual(again.body, errors['409_veto']);
  assert.deepEqual((await get(`/api/submissions/${created.id}`)).body.submission, before);
});

test('veto racing an approval: the result is one consistent final state, rejected by ADMIN', async () => {
  const created = await newLabBooking({ hours: '1' });
  const [approve, vetoed] = await Promise.all([
    decideAs('FACULTY', created.id, { decision: 'approve' }),
    post(`/api/submissions/${created.id}/veto`, {}, 'ADMIN'),
  ]);
  assert.equal(vetoed.status, 200);
  assert.ok([200, 404, 409].includes(approve.status));
  const final = (await get(`/api/submissions/${created.id}`)).body.submission;
  assert.equal(final.status, 'rejected');
  assert.equal(final.statusLabel, 'Rejected by ADMIN');
  assert.deepEqual(final, vetoed.body.submission, 'nothing overwrote the veto');
});
