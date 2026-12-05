// Demo sign-in: fixed accounts, in-memory sessions and the session cookie. Owner: B.
// See ARCHITECTURE.md → "Authentication". Only Node's built-in crypto is used.
import crypto from 'crypto';

export const SESSION_COOKIE = 'fp_session';
export const SESSION_HOURS = 8;
const SESSION_MS = SESSION_HOURS * 60 * 60 * 1000;

// The five shared demo identities from the README ("Demo sign-in"). Only a salt and a scrypt hash
// of each password are kept here; the plain passwords are published for judges in the README.
const DEMO_ACCOUNTS = [
  { id: 'student.demo', role: 'STUDENT', salt: 'b8616079b44769752991a94bd6d26d06', hash: '412410fb13fa215e889ab2266f95d06052d45912f673cd33353447f7fe43b141' },
  { id: 'faculty.demo', role: 'FACULTY', salt: '2cb62ff6eed3e16a7a176239497173d6', hash: '84d682ae20ec7d4e120169f18757df40120da57eaeba380a719a39cfae7edaa8' },
  { id: 'hod.demo', role: 'HOD', salt: 'b321e0d786a8dd6d35bb9cabb5960497', hash: '9ac78465f22bdfe48eb6405a36a95fc493a45faab88d3ae989fa0160ceb844a3' },
  { id: 'principal.demo', role: 'PRINCIPAL', salt: 'd0dfdce1c80194f1a853b2c4e9b3c53c', hash: 'c29ebf0b3224f833ff683257cb91ec01aedd87bc5ca1ec3e223dc0d6727e9ec7' },
  { id: 'admin.demo', role: 'ADMIN', salt: 'db0115e1dc260b86ee41bc4df5edf9ee', hash: '26dc2922f56c7c76260adc3b9b569e133d2987b82b37c28827228db8e6570398' },
];

// Used for unknown usernames, so a wrong username takes as long as a wrong password
const DUMMY = { salt: '00000000000000000000000000000000', hash: '0'.repeat(64) };

// token → { user: { id, role }, expiresAt }. Cleared by a server restart.
const sessions = new Map();

// The demo accounts exist only when DEMO_ACCOUNTS_ENABLED=true (read on every call, like USE_MOCK_AI)
export function demoAccountsEnabled() {
  return process.env.DEMO_ACCOUNTS_ENABLED === 'true';
}

function passwordMatches(account, password) {
  const actual = crypto.scryptSync(password, account.salt, 32);
  return crypto.timingSafeEqual(actual, Buffer.from(account.hash, 'hex'));
}

// Returns { id, role } for a correct username + password, otherwise null
export function checkLogin(username, password) {
  const account = demoAccountsEnabled() ? DEMO_ACCOUNTS.find((a) => a.id === username) : undefined;
  const ok = passwordMatches(account || DUMMY, password);
  return account && ok ? { id: account.id, role: account.role } : null;
}

// Starts a session and returns its random token
export function createSession(user) {
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(token, { user: { id: user.id, role: user.role }, expiresAt: Date.now() + SESSION_MS });
  return token;
}

// The signed-in user for a token, or null when it is unknown or expired
export function getSessionUser(token) {
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { ...session.user };
}

export function endSession(token) {
  if (token) sessions.delete(token);
}

// Tests only: make a session look expired
export function expireSessionForTest(token) {
  const session = sessions.get(token);
  if (session) session.expiresAt = 0;
}

// Reads one cookie from the Cookie header (no cookie-parser dependency)
export function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return null;
}

// HTTP-only, same-site cookie; Secure when the request came over HTTPS (Render, via trust proxy)
function cookieAttributes(req, maxAgeSeconds) {
  const parts = ['Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSeconds}`];
  if (req.secure) parts.push('Secure');
  return parts.join('; ');
}

export function setSessionCookie(req, res, token) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${cookieAttributes(req, SESSION_MS / 1000)}`);
}

export function clearSessionCookie(req, res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; ${cookieAttributes(req, 0)}`);
}
