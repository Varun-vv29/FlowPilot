// All API routes, mounted at /api by server.js. Owner: B.
// Behaviour follows ARCHITECTURE.md → "API contracts" and "Exact route behaviour".
import fs from 'fs';
import { fileURLToPath } from 'url';
import express from 'express';
import { STAFF_ROLES } from './constants.js';
import * as store from './store.js';
import { startSubmission, decide, veto } from './engine.js';
import { buildWorkflow } from './agent/index.js';
import {
  SESSION_COOKIE, checkLogin, createSession, getSessionUser, endSession,
  readCookie, setSessionCookie, clearSessionCookie,
} from './auth.js';

const router = express.Router();

// The router parses JSON itself, so a malformed body reaches the error handler at the bottom of this file
router.use(express.json());

// Express 4 doesn't catch errors from async routes: pass them on to the error handler
function handle(asyncRoute) {
  return (req, res, next) => asyncRoute(req, res, next).catch(next);
}

// Route 2 serves this file as-is, so read it once at startup
const samplesFile = fileURLToPath(new URL('../../mocks/samples.json', import.meta.url));
const samples = JSON.parse(fs.readFileSync(samplesFile, 'utf8'));

// Sends the locked 404 body
function notFound(res) {
  res.status(404).json({ error: 'Not found' });
}

// The short form of a workflow used by the list view (WorkflowSummary)
function toSummary(workflow) {
  return {
    id: workflow.id,
    name: workflow.name,
    description: workflow.description,
    fieldCount: workflow.fields.length,
    stepCount: workflow.steps.length,
    createdAt: workflow.createdAt,
  };
}

// True when the agent will use mocks instead of Gemini (no key, or mock mode switched on)
function isMockAi() {
  return process.env.USE_MOCK_AI === 'true' || !process.env.GEMINI_API_KEY;
}

// ---------- Sessions and permissions (ARCHITECTURE.md → Authentication) ----------

// Every workspace route needs a session: sets req.user = { id, role }, or answers 401
function requireUser(req, res, next) {
  const user = getSessionUser(readCookie(req, SESSION_COOKIE));
  if (!user) return res.status(401).json({ error: 'Sign in required' });
  req.user = user;
  next();
}

// Who may see a submission. The same rule serves lists, per-workflow counts and the detail route:
// ADMIN sees everything; everyone sees what they submitted; FACULTY/HOD/PRINCIPAL also see what is
// waiting for their own role right now (once they decide, the next role owns review access).
function canSee(user, submission) {
  if (user.role === 'ADMIN') return true;
  if (submission.submittedBy === user.id) return true;
  return STAFF_ROLES.includes(user.role)
    && submission.status === 'pending_approval'
    && submission.waitingForRole === user.role;
}

// The submission with this id if the user may see it, else null (the route answers 404 either way)
function findVisibleSubmission(user, id) {
  const submission = store.getSubmission(id);
  return submission && canSee(user, submission) ? submission : null;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isEmpty(value) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

// Cleans a submitted form against the workflow's fields (ARCHITECTURE.md → Route 6).
// Returns { data } when it is fine, or { error, fields } for a 400. Missing fields are reported before invalid ones.
function cleanFormData(workflow, raw) {
  const data = {};
  const missing = [];
  const invalid = [];

  // Only the workflow's own field keys are read, so unknown keys are dropped
  for (const field of workflow.fields) {
    const value = raw[field.key];

    if (isEmpty(value)) {
      if (field.required) missing.push(field.key);
      continue; // an empty optional field is left out of data
    }

    if (field.type === 'number') {
      const number = typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN;
      if (Number.isFinite(number)) data[field.key] = number;
      else invalid.push(field.key);
    } else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      const text = String(value).trim();
      if (field.type === 'select' && !field.options.includes(text)) invalid.push(field.key);
      else data[field.key] = text;
    } else {
      invalid.push(field.key); // an object or array is never a valid form value
    }
  }

  if (missing.length > 0) return { error: 'Missing required fields', fields: missing };
  if (invalid.length > 0) return { error: 'Some fields have invalid values', fields: invalid };
  return { data };
}

// An approver's comment: trimmed and cut to 300 characters; empty or not text → null
function cleanComment(comment) {
  if (typeof comment !== 'string') return null;
  const text = comment.trim().slice(0, 300);
  return text === '' ? null : text;
}

// Route 1: health check
router.get('/health', (req, res) => {
  res.json({ ok: true, mockAi: isMockAi() });
});

// Sign in with a demo account: sets the HTTP-only session cookie
router.post('/auth/login', (req, res) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    return res.status(400).json({ error: 'username and password are required' });
  }
  const user = checkLogin(username.trim(), password);
  if (!user) return res.status(401).json({ error: 'Invalid username or password' });
  setSessionCookie(req, res, createSession(user));
  res.json({ user });
});

// Who is signed in (restores the session after a page refresh)
router.get('/auth/me', requireUser, (req, res) => {
  res.json({ user: req.user });
});

// Ends the session (always succeeds, even without one)
router.post('/auth/logout', (req, res) => {
  endSession(readCookie(req, SESSION_COOKIE));
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// Route 2: sample descriptions for the Build screen chips
router.get('/samples', requireUser, (req, res) => {
  res.json(samples);
});

// Route 3: the agent builds a workflow from plain English; it is saved under a new id.
// Only ADMIN creates workflows: checked before the body, the builder and the save.
router.post('/workflows/build', requireUser, handle(async (req, res) => {
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Only ADMIN can create workflows' });
  }
  const description = req.body?.description;
  if (typeof description !== 'string') {
    return res.status(400).json({ error: 'description is required' });
  }
  const text = description.trim();
  if (text.length < 10 || text.length > 1000) {
    return res.status(400).json({ error: 'description must be 10 to 1000 characters' });
  }

  const result = await buildWorkflow(text);
  // The saved description is always the user's own text, even when a mock was used
  const workflow = store.saveWorkflow({ ...result.workflow, description: text });
  res.json({ workflow, trace: result.trace, source: result.source });
}));

// Route 4: all workflows as summaries, newest first
router.get('/workflows', requireUser, (req, res) => {
  res.json({ workflows: store.listWorkflows().map(toSummary) });
});

// Route 5: one full workflow
router.get('/workflows/:id', requireUser, (req, res) => {
  const workflow = store.getWorkflow(req.params.id);
  if (!workflow) return notFound(res);
  res.json({ workflow });
});

// Route 6: submit the generated form; the engine runs it until an approval is needed or it ends
router.post('/workflows/:id/submissions', requireUser, handle(async (req, res) => {
  const workflow = store.getWorkflow(req.params.id);
  if (!workflow) return notFound(res);

  const raw = req.body?.data;
  if (!isPlainObject(raw)) {
    return res.status(400).json({ error: 'data must be an object', fields: [] });
  }

  const cleaned = cleanFormData(workflow, raw);
  if (cleaned.error) {
    return res.status(400).json({ error: cleaned.error, fields: cleaned.fields });
  }

  // The owner always comes from the session, never from the body
  const submission = await startSubmission(workflow, cleaned.data, req.user.id);
  res.status(201).json({ submission });
}));

// Route 7: the submissions this account may see, optionally one workflow's (an unknown
// workflowId gives an empty list). mine=true narrows it to the account's own ("My Requests").
router.get('/submissions', requireUser, (req, res) => {
  const mine = req.query.mine === 'true';
  const submissions = store.listSubmissions(req.query.workflowId)
    .filter((sub) => (mine ? sub.submittedBy === req.user.id : canSee(req.user, sub)));
  res.json({ submissions });
});

// Route 8: one submission (404 when it doesn't exist or this account may not see it)
router.get('/submissions/:id', requireUser, (req, res) => {
  const submission = findVisibleSubmission(req.user, req.params.id);
  if (!submission) return notFound(res);
  res.json({ submission });
});

// Route 10: approve or reject the step shown to the reviewer. The role comes from the session.
// Decisions on one submission run one at a time, and every check is made on the latest state.
// Checks in order: 404 (missing or not visible), 400 decision, 400 stepId, 409 not pending,
// 409 stale step, 403 wrong role.
router.post('/submissions/:id/decision', requireUser, handle(async (req, res) => {
  const { decision, comment, stepId } = req.body ?? {};
  const role = req.user.role;

  const result = await store.withSubmissionLock(req.params.id, async () => {
    const submission = findVisibleSubmission(req.user, req.params.id);
    if (!submission) return [404, { error: 'Not found' }];
    if (decision !== 'approve' && decision !== 'reject') {
      return [400, { error: 'decision must be approve or reject' }];
    }
    if (typeof stepId !== 'string' || stepId === '') {
      return [400, { error: 'stepId is required' }];
    }
    if (submission.status !== 'pending_approval') {
      return [409, { error: 'Submission is not pending approval' }];
    }
    if (submission.currentStepId !== stepId) {
      return [409, { error: 'This step has already been decided' }];
    }
    if (submission.waitingForRole !== role) {
      return [403, { error: `This submission is waiting for ${submission.waitingForRole}, not ${role}` }];
    }
    const workflow = store.getWorkflow(submission.workflowId);
    const updated = await decide(submission, workflow, { role, decision, comment: cleanComment(comment) });
    return [200, { submission: updated }];
  });
  res.status(result[0]).json(result[1]);
}));

// Admin veto: reject any pending or completed submission. An already rejected one stays rejected.
router.post('/submissions/:id/veto', requireUser, handle(async (req, res) => {
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Only ADMIN can reject this request' });
  }
  const comment = cleanComment(req.body?.comment);

  const result = await store.withSubmissionLock(req.params.id, async () => {
    const submission = store.getSubmission(req.params.id);
    if (!submission) return [404, { error: 'Not found' }];
    if (submission.status === 'rejected') {
      return [409, { error: 'Submission is already rejected' }];
    }
    const workflow = store.getWorkflow(submission.workflowId);
    const updated = await veto(submission, workflow, { comment });
    return [200, { submission: updated }];
  });
  res.status(result[0]).json(result[1]);
}));

// Route 9: the signed-in reviewer's inbox. The role comes from the session (a ?role= is ignored).
// FACULTY/HOD/PRINCIPAL: what waits for their role. ADMIN: every pending request. STUDENT: none.
router.get('/approvals', requireUser, (req, res) => {
  const { role } = req.user;
  if (role === 'STUDENT') {
    return res.status(403).json({ error: 'Students have no inbox' });
  }
  const submissions = role === 'ADMIN' ? store.listAllPending() : store.listPendingFor(role);
  res.json({ submissions });
});

// Any other /api path
router.use((req, res) => notFound(res));

// Errors from any route above (4 arguments tell Express this is the error handler)
router.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  // Someone else changed the submission while this request was saving it
  if (err instanceof store.SubmissionConflictError) {
    return res.status(409).json({ error: 'Submission changed; refresh and try again' });
  }
  console.error(err); // the real error stays in the server log
  res.status(500).json({ error: 'Something went wrong' });
});

export default router;
