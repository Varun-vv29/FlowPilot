// Tests for the POST routes 3, 6 and 10 (ARCHITECTURE.md → "Exact route behaviour").
// Run from the repo root: node --test backend/test/routes-post.test.js
// Kept apart from routes.test.js: these tests change the store, and each test file gets its own process (and store).

// Always use the cached agent run: the route 3 test compares against mocks/build_lab_booking.json,
// and tests must not spend Gemini quota. The agent reads this on every call, so setting it here is enough.
process.env.USE_MOCK_AI = 'true';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { fileURLToPath } from 'url';
import express from 'express';
import routes from '../src/routes.js';

let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', routes);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://localhost:${server.address().port}`;
});

after(() => {
  server.close();
});

function readMock(name) {
  const file = fileURLToPath(new URL(`../../mocks/${name}`, import.meta.url));
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const errors = readMock('errors.json');

async function post(path, body) {
  const res = await fetch(baseUrl + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function get(path) {
  const res = await fetch(baseUrl + path);
  return { status: res.status, body: await res.json() };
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
  const { status, body } = await post('/api/workflows/wf_lab_booking/submissions', { data: labData() });
  const mock = readMock('submission_create.json').submission;

  assert.equal(status, 201);
  assert.deepEqual(Object.keys(body), ['submission']);
  assert.deepEqual(Object.keys(body.submission), Object.keys(mock));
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
  const created = (await post('/api/workflows/wf_lab_booking/submissions', { data: labData() })).body.submission;
  const url = `/api/submissions/${created.id}/decision`;

  const first = await post(url, { role: 'FACULTY', decision: 'approve', comment: '  Slot is free  ' });
  assert.equal(first.status, 200);
  assert.deepEqual(Object.keys(first.body), ['submission']);
  assert.equal(first.body.submission.statusLabel, 'Waiting for HOD');
  assert.equal(first.body.submission.timeline[0].comment, 'Slot is free', 'comment is trimmed');

  const second = await post(url, { role: 'HOD', decision: 'approve', comment: 'OK for project' });
  assert.equal(second.status, 200);
  assert.equal(second.body.submission.status, 'completed');
  assert.equal(second.body.submission.statusLabel, 'Booked');
  assert.ok(second.body.submission.message);

  // It left the HOD inbox
  const inbox = await get('/api/approvals?role=HOD');
  assert.equal(inbox.body.submissions.some((sub) => sub.id === created.id), false);
});

test('route 10: an unknown submission is 404, checked first', async () => {
  const res = await post('/api/submissions/sub_9999/decision', { role: 'nobody', decision: 'maybe' });
  assert.equal(res.status, 404);
  assert.deepEqual(res.body, errors['404']);
});

test('route 10: a bad role or bad decision is 400 with the locked message', async () => {
  const badRole = await post('/api/submissions/sub_1003/decision', { role: 'STUDENT', decision: 'approve' });
  assert.equal(badRole.status, 400);
  assert.deepEqual(badRole.body, errors['400_approvals_role']);

  const badDecision = await post('/api/submissions/sub_1003/decision', { role: 'FACULTY', decision: 'maybe' });
  assert.equal(badDecision.status, 400);
  assert.deepEqual(badDecision.body, errors['400_decision']);
});

test('route 10: a submission that is not pending is 409', async () => {
  const res = await post('/api/submissions/sub_1002/decision', { role: 'FACULTY', decision: 'approve' });
  assert.equal(res.status, 409);
  assert.deepEqual(res.body, errors['409_decision']);
});

test('route 10: the wrong role is 403 with the exact message from errors.json', async () => {
  const res = await post('/api/submissions/sub_1001/decision', { role: 'FACULTY', decision: 'approve' });
  assert.equal(res.status, 403);
  assert.deepEqual(res.body, errors['403_decision']);
});

test('route 10: a reject with a blank comment stores comment null and labels it "Rejected by FACULTY"', async () => {
  const res = await post('/api/submissions/sub_1003/decision', { role: 'FACULTY', decision: 'reject', comment: '   ' });
  assert.equal(res.status, 200);
  assert.equal(res.body.submission.status, 'rejected');
  assert.equal(res.body.submission.statusLabel, 'Rejected by FACULTY');
  assert.equal(res.body.submission.timeline[0].comment, null);
});

test('route 10: a comment longer than 300 characters is cut to 300', async () => {
  const created = (await post('/api/workflows/wf_lab_booking/submissions', { data: labData() })).body.submission;
  const res = await post(`/api/submissions/${created.id}/decision`, { role: 'FACULTY', decision: 'approve', comment: 'a'.repeat(400) });
  assert.equal(res.body.submission.timeline[0].comment.length, 300);
});
