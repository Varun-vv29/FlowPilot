// Tests for sign-in, sessions and per-account visibility (ARCHITECTURE.md → Authentication).
// Run from the repo root: node --test backend/test/auth.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { ACCOUNTS, startApi } from './helpers.js';
import { expireSessionForTest } from '../src/auth.js';

let api;

before(async () => {
  api = await startApi();
});

after(() => {
  api.close();
});

function login(body) {
  return api.post('/api/auth/login', body, null);
}

async function getWith(cookie, path) {
  const res = await fetch(api.baseUrl + path, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: res.status, body: await res.json() };
}

const LAB = {
  student_name: 'Meera Iyer', usn: '1BM24CS101', email: 'meera@bmsce.ac.in', lab: 'AI/ML Lab',
  date: '2026-12-09', hours: '3', purpose: 'Project',
};

test('every README account signs in and gets its role; the cookie is HttpOnly, SameSite and 8 hours long', async () => {
  const roles = { STUDENT: 'student.demo', FACULTY: 'faculty.demo', HOD: 'hod.demo', PRINCIPAL: 'principal.demo', ADMIN: 'admin.demo' };
  for (const [role, id] of Object.entries(roles)) {
    const res = await login(ACCOUNTS[role]);
    assert.equal(res.status, 200, role);
    assert.deepEqual(res.body, { user: { id, role } });
    const cookie = res.headers.get('set-cookie');
    assert.match(cookie, /^fp_session=[A-Za-z0-9_-]{43};/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    assert.match(cookie, /Max-Age=28800/);
    assert.doesNotMatch(cookie, /Secure/, 'plain HTTP locally: no Secure flag');
  }
});

test('the cookie is Secure behind HTTPS (Render sends X-Forwarded-Proto: https)', async () => {
  const { default: routes } = await import('../src/routes.js');
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api', routes);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  try {
    const res = await fetch(`http://localhost:${server.address().port}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' },
      body: JSON.stringify(ACCOUNTS.ADMIN),
    });
    assert.match(res.headers.get('set-cookie'), /; Secure/);
  } finally {
    server.close();
  }
});

test('a wrong password or unknown user is 401; a missing field is 400', async () => {
  for (const body of [{ username: 'admin.demo', password: 'wrong' }, { username: 'nobody', password: 'Office-Birch-94' }]) {
    const res = await login(body);
    assert.equal(res.status, 401);
    assert.deepEqual(res.body, { error: 'Invalid username or password' });
    assert.equal(res.headers.get('set-cookie'), null);
  }
  for (const body of [{}, { username: 'admin.demo' }, { username: 5, password: 'x' }, { username: '', password: '' }]) {
    const res = await login(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.deepEqual(res.body, { error: 'username and password are required' });
  }
});

test('with DEMO_ACCOUNTS_ENABLED off, no account can sign in', async () => {
  process.env.DEMO_ACCOUNTS_ENABLED = 'false';
  try {
    assert.equal((await login(ACCOUNTS.ADMIN)).status, 401);
  } finally {
    process.env.DEMO_ACCOUNTS_ENABLED = 'true';
  }
});

test('/auth/me restores the session; logout ends it; an expired session is 401', async () => {
  const cookie = await api.login('STUDENT');
  assert.deepEqual(await getWith(cookie, '/api/auth/me'), { status: 200, body: { user: { id: 'student.demo', role: 'STUDENT' } } });

  const out = await fetch(api.baseUrl + '/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } });
  assert.equal(out.status, 200);
  assert.match(out.headers.get('set-cookie'), /^fp_session=; .*Max-Age=0/);
  assert.equal((await getWith(cookie, '/api/auth/me')).status, 401, 'the old token no longer works');

  const second = await api.login('STUDENT');
  expireSessionForTest(decodeURIComponent(second.split('=')[1]));
  assert.deepEqual(await getWith(second, '/api/workflows'), { status: 401, body: { error: 'Sign in required' } });
});

test('health is public; every workspace route is 401 without a session', async () => {
  assert.equal((await api.get('/api/health', null)).status, 200);
  const gets = ['/api/auth/me', '/api/samples', '/api/workflows', '/api/workflows/wf_lab_booking', '/api/submissions',
    '/api/submissions/sub_1001', '/api/approvals'];
  for (const path of gets) {
    const res = await api.get(path, null);
    assert.equal(res.status, 401, path);
    assert.deepEqual(res.body, { error: 'Sign in required' }, path);
  }
  const posts = ['/api/workflows/build', '/api/workflows/wf_lab_booking/submissions', '/api/submissions/sub_1001/decision',
    '/api/submissions/sub_1001/veto'];
  for (const path of posts) {
    assert.equal((await api.post(path, {}, null)).status, 401, path);
  }
  // A forged cookie is not a session
  assert.equal((await getWith('fp_session=forged', '/api/workflows')).status, 401);
});

test('another account\'s private submission is hidden from list, per-workflow count and guessed id', async () => {
  // FACULTY submits a request of their own; STUDENT must not see it in any way
  const mine = (await api.post('/api/workflows/wf_lab_booking/submissions', { data: LAB }, 'FACULTY')).body.submission;
  assert.equal(mine.submittedBy, 'faculty.demo');

  const all = (await api.get('/api/submissions', 'STUDENT')).body.submissions;
  assert.equal(all.some((s) => s.id === mine.id), false, 'not in the list');
  assert.ok(all.every((s) => s.submittedBy === 'student.demo'), 'a student sees only their own');
  const perWorkflow = (await api.get('/api/submissions?workflowId=wf_lab_booking', 'STUDENT')).body.submissions;
  assert.equal(perWorkflow.some((s) => s.id === mine.id), false, 'not in the per-workflow list / count');
  assert.deepEqual(await api.get(`/api/submissions/${mine.id}`, 'STUDENT').then((r) => [r.status, r.body]), [404, { error: 'Not found' }]);

  // HOD cannot see it either (it waits for FACULTY), PRINCIPAL neither; ADMIN sees it
  assert.equal((await api.get(`/api/submissions/${mine.id}`, 'HOD')).status, 404);
  assert.equal((await api.get(`/api/submissions/${mine.id}`, 'PRINCIPAL')).status, 404);
  assert.equal((await api.get(`/api/submissions/${mine.id}`, 'ADMIN')).status, 200);
});

test('staff see what waits for their role, but only until they decide; mine=true is the account\'s own requests', async () => {
  const sub = (await api.post('/api/workflows/wf_lab_booking/submissions', { data: LAB }, 'STUDENT')).body.submission;
  assert.equal((await api.get(`/api/submissions/${sub.id}`, 'FACULTY')).status, 200, 'waiting for FACULTY');
  const listed = (await api.get('/api/submissions', 'FACULTY')).body.submissions.map((s) => s.id);
  assert.ok(listed.includes(sub.id), 'the list uses the same rule as the detail route');
  assert.equal((await api.get('/api/submissions?mine=true', 'FACULTY')).body.submissions.some((s) => s.id === sub.id), false);

  await api.post(`/api/submissions/${sub.id}/decision`, { decision: 'approve', stepId: 's1' }, 'FACULTY');
  assert.equal((await api.get(`/api/submissions/${sub.id}`, 'FACULTY')).status, 404, 'HOD owns review access now');
  assert.equal((await api.get(`/api/submissions/${sub.id}`, 'HOD')).status, 200);

  const own = (await api.get('/api/submissions?mine=true', 'STUDENT')).body.submissions;
  assert.ok(own.some((s) => s.id === sub.id));
  assert.ok(own.every((s) => s.submittedBy === 'student.demo'));
});
