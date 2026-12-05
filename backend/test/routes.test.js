// Tests for the API routes. Run from the repo root: node --test backend/test/routes.test.js
// Each route's output is compared with its mock file: the store is seeded from the same data,
// so the real response must equal the mock exactly (that is what the frontend is built against).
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

async function get(path) {
  const res = await fetch(baseUrl + path);
  return { status: res.status, body: await res.json() };
}

// Route 1
test('GET /api/health returns ok and a boolean mockAi', async () => {
  const { status, body } = await get('/api/health');
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), ['mockAi', 'ok']);
  assert.equal(body.ok, true);
  assert.equal(typeof body.mockAi, 'boolean');
});

// Route 2
test('GET /api/samples returns samples.json as-is', async () => {
  const { status, body } = await get('/api/samples');
  assert.equal(status, 200);
  assert.deepEqual(body, readMock('samples.json'));
});

// Route 4
test('GET /api/workflows returns summaries newest first, equal to workflows_list.json', async () => {
  const { status, body } = await get('/api/workflows');
  assert.equal(status, 200);
  assert.deepEqual(body, readMock('workflows_list.json'));
});

// Route 5
test('GET /api/workflows/:id returns the full workflow, equal to workflow_get.json', async () => {
  const { status, body } = await get('/api/workflows/wf_lab_booking');
  assert.equal(status, 200);
  assert.deepEqual(body, readMock('workflow_get.json'));
});

test('GET /api/workflows/:id with an unknown id returns 404 Not found', async () => {
  const { status, body } = await get('/api/workflows/wf_nope');
  assert.equal(status, 404);
  assert.deepEqual(body, readMock('errors.json')['404']);
});

// Route 7
test('GET /api/submissions returns all submissions newest first, equal to submissions_list.json', async () => {
  const { status, body } = await get('/api/submissions');
  assert.equal(status, 200);
  assert.deepEqual(body, readMock('submissions_list.json'));
});

test('GET /api/submissions?workflowId= returns only that workflow\'s submissions', async () => {
  const { status, body } = await get('/api/submissions?workflowId=wf_od_request');
  assert.equal(status, 200);
  assert.deepEqual(body.submissions.map((sub) => sub.id), ['sub_1002']);
});

test('GET /api/submissions with an unknown workflowId returns an empty list with 200', async () => {
  const { status, body } = await get('/api/submissions?workflowId=wf_nope');
  assert.equal(status, 200);
  assert.deepEqual(body, { submissions: [] });
});

// Route 8
test('GET /api/submissions/:id returns the submission, equal to submission_get.json', async () => {
  const { status, body } = await get('/api/submissions/sub_1002');
  assert.equal(status, 200);
  assert.deepEqual(body, readMock('submission_get.json'));
});

test('GET /api/submissions/:id with an unknown id returns 404 Not found', async () => {
  const { status, body } = await get('/api/submissions/sub_9999');
  assert.equal(status, 404);
  assert.deepEqual(body, readMock('errors.json')['404']);
});

// Route 9
test('GET /api/approvals?role=HOD returns what HOD must decide, equal to approvals_list.json', async () => {
  const { status, body } = await get('/api/approvals?role=HOD');
  assert.equal(status, 200);
  assert.deepEqual(body, readMock('approvals_list.json'));
});

test('GET /api/approvals?role=FACULTY returns only submissions waiting for FACULTY', async () => {
  const { status, body } = await get('/api/approvals?role=FACULTY');
  assert.equal(status, 200);
  assert.deepEqual(body.submissions.map((sub) => sub.id), ['sub_1003']);
});

test('GET /api/approvals with a role outside ROLES returns 400 with the locked message', async () => {
  for (const query of ['?role=STUDENT', '?role=hod', '']) {
    const { status, body } = await get('/api/approvals' + query);
    assert.equal(status, 400, `query "${query}"`);
    assert.deepEqual(body, readMock('errors.json')['400_approvals_role'], `query "${query}"`);
  }
});
