// Shared test helpers: an API server on a free port, and requests made as a signed-in demo account.
// Tests always use the cached agent run and template messages (no Gemini quota), and the demo accounts.
import express from 'express';

process.env.USE_MOCK_AI = 'true';
process.env.DEMO_ACCOUNTS_ENABLED = 'true';

// The demo accounts from the README (ARCHITECTURE.md → Authentication)
export const ACCOUNTS = {
  STUDENT: { username: 'student.demo', password: 'Campus-Fern-27' },
  FACULTY: { username: 'faculty.demo', password: 'Lecture-Maple-48' },
  HOD: { username: 'hod.demo', password: 'Dept-Cedar-63' },
  PRINCIPAL: { username: 'principal.demo', password: 'Hall-Aster-85' },
  ADMIN: { username: 'admin.demo', password: 'Office-Birch-94' },
};

// Starts the router like server.js mounts it. Returns { get, post, login, close, baseUrl }.
// get/post take `as`: a role from ACCOUNTS (signs in once and reuses the cookie), or null for no session.
export async function startApi() {
  const { default: routes } = await import('../src/routes.js');
  const app = express();
  app.use('/api', routes);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://localhost:${server.address().port}`;
  const cookies = {};

  async function login(role) {
    const res = await fetch(baseUrl + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ACCOUNTS[role]),
    });
    if (res.status !== 200) throw new Error(`login as ${role} failed: ${res.status}`);
    // "fp_session=<token>; Path=/; ..." → "fp_session=<token>"
    return res.headers.get('set-cookie').split(';')[0];
  }

  async function headersFor(as, json) {
    const headers = json ? { 'Content-Type': 'application/json' } : {};
    if (as) {
      cookies[as] = cookies[as] || (await login(as));
      headers.Cookie = cookies[as];
    }
    return headers;
  }

  async function get(path, as = null) {
    const res = await fetch(baseUrl + path, { headers: await headersFor(as, false) });
    return { status: res.status, body: await res.json(), headers: res.headers };
  }

  async function post(path, body, as = null) {
    const res = await fetch(baseUrl + path, {
      method: 'POST',
      headers: await headersFor(as, true),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json(), headers: res.headers };
  }

  return { get, post, login, baseUrl, close: () => server.close() };
}
