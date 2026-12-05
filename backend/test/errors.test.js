// Tests for B8: error handling and hardening (ARCHITECTURE.md → "Exact route behaviour" → All routes).
// Run from the repo root: node --test backend/test/errors.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import express from 'express';
import { ACCOUNTS } from './helpers.js';
import routes from '../src/routes.js';
import * as store from '../src/store.js';

let server;
let baseUrl;

// Mounted exactly like server.js does: the router itself parses JSON and handles errors
before(async () => {
  const app = express();
  app.use('/api', routes);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://localhost:${server.address().port}`;
});

after(() => {
  server.close();
});

async function send(method, path, rawBody, cookie) {
  const headers = rawBody === undefined ? {} : { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(baseUrl + path, { method, headers, body: rawBody });
  return { status: res.status, type: res.headers.get('content-type'), body: await res.text(), headers: res.headers };
}

test('an unknown /api path is 404 JSON "Not found", for GET and POST', async () => {
  for (const [method, path] of [['GET', '/api/nope'], ['POST', '/api/nope'], ['GET', '/api/workflows/wf_lab_booking/extra']]) {
    const res = await send(method, path);
    assert.equal(res.status, 404, `${method} ${path}`);
    assert.match(res.type, /application\/json/);
    assert.deepEqual(JSON.parse(res.body), { error: 'Not found' });
  }
});

test('a malformed JSON body is 400 "Invalid JSON body"', async () => {
  const res = await send('POST', '/api/workflows/build', '{"description": "Lab booking needs HOD approval",');
  assert.equal(res.status, 400);
  assert.deepEqual(JSON.parse(res.body), { error: 'Invalid JSON body' });
});

test('an error inside a route is 500 "Something went wrong", is logged, and the server keeps working', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});

  // A pending submission whose waiting step is not in its workflow makes decide() throw
  const broken = store.saveSubmission({
    workflowId: 'wf_lab_booking', workflowName: 'Lab Booking Request', submittedBy: 'student.demo', data: {},
    status: 'pending_approval', statusLabel: 'Waiting for HOD', currentStepId: 's99', waitingForRole: 'HOD',
    timeline: [], message: null,
  });
  const login = await send('POST', '/api/auth/login', JSON.stringify(ACCOUNTS.HOD));
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const res = await send('POST', `/api/submissions/${broken.id}/decision`, JSON.stringify({ decision: 'approve', stepId: 's99' }), cookie);

  assert.equal(res.status, 500);
  assert.deepEqual(JSON.parse(res.body), { error: 'Something went wrong' });
  assert.ok(logged.mock.callCount() >= 1, 'the real error is logged on the server');
  assert.equal((await send('GET', '/api/health')).status, 200, 'the server is still up');
});

test('in production, an unknown /api path through server.js is 404 JSON (not the frontend fallback)', async () => {
  const serverFile = fileURLToPath(new URL('../src/server.js', import.meta.url));
  const port = 3900 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, [serverFile], { env: { ...process.env, NODE_ENV: 'production', PORT: String(port) } });
  try {
    await new Promise((resolve, reject) => {
      child.stdout.on('data', (chunk) => String(chunk).includes('FlowPilot server') && resolve());
      child.on('exit', (code) => reject(new Error(`server exited with ${code}`)));
    });
    const api = await fetch(`http://localhost:${port}/api/nope`);
    assert.equal(api.status, 404);
    assert.deepEqual(await api.json(), { error: 'Not found' });

    const page = await fetch(`http://localhost:${port}/some/page`);
    assert.equal(page.status, 200, 'non-API paths still get the frontend fallback');
  } finally {
    child.kill();
  }
});
