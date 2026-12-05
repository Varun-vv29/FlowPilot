// All API routes, mounted at /api by server.js. Owner: B.
// Behaviour follows ARCHITECTURE.md → "API contracts" and "Exact route behaviour".
import fs from 'fs';
import { fileURLToPath } from 'url';
import express from 'express';
import { ROLES } from './constants.js';
import * as store from './store.js';
import { startSubmission, decide } from './engine.js';
import { buildWorkflow } from './agent/index.js';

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

const ROLE_ERROR = `role must be one of ${ROLES.join(', ')}`;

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

// Route 2: sample descriptions for the Build screen chips
router.get('/samples', (req, res) => {
  res.json(samples);
});

// Route 3: the agent builds a workflow from plain English; it is saved under a new id
router.post('/workflows/build', handle(async (req, res) => {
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
router.get('/workflows', (req, res) => {
  res.json({ workflows: store.listWorkflows().map(toSummary) });
});

// Route 5: one full workflow
router.get('/workflows/:id', (req, res) => {
  const workflow = store.getWorkflow(req.params.id);
  if (!workflow) return notFound(res);
  res.json({ workflow });
});

// Route 6: submit the generated form; the engine runs it until an approval is needed or it ends
router.post('/workflows/:id/submissions', handle(async (req, res) => {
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

  const submission = await startSubmission(workflow, cleaned.data);
  res.status(201).json({ submission });
}));

// Route 7: all submissions, or one workflow's (an unknown workflowId just gives an empty list)
router.get('/submissions', (req, res) => {
  res.json({ submissions: store.listSubmissions(req.query.workflowId) });
});

// Route 8: one submission
router.get('/submissions/:id', (req, res) => {
  const submission = store.getSubmission(req.params.id);
  if (!submission) return notFound(res);
  res.json({ submission });
});

// Route 10: approve or reject. Checks run in the locked order: 404, 400, 409, 403.
router.post('/submissions/:id/decision', handle(async (req, res) => {
  const submission = store.getSubmission(req.params.id);
  if (!submission) return notFound(res);

  const { role, decision, comment } = req.body ?? {};
  if (!ROLES.includes(role)) {
    return res.status(400).json({ error: ROLE_ERROR });
  }
  if (decision !== 'approve' && decision !== 'reject') {
    return res.status(400).json({ error: 'decision must be approve or reject' });
  }
  if (submission.status !== 'pending_approval') {
    return res.status(409).json({ error: 'Submission is not pending approval' });
  }
  if (submission.waitingForRole !== role) {
    return res.status(403).json({ error: `This submission is waiting for ${submission.waitingForRole}, not ${role}` });
  }

  const workflow = store.getWorkflow(submission.workflowId);
  const updated = await decide(submission, workflow, { role, decision, comment: cleanComment(comment) });
  res.json({ submission: updated });
}));

// Route 9: the inbox, submissions waiting for this role's decision
router.get('/approvals', (req, res) => {
  const { role } = req.query;
  if (!ROLES.includes(role)) {
    return res.status(400).json({ error: `role must be one of ${ROLES.join(', ')}` });
  }
  res.json({ submissions: store.listPendingFor(role) });
});

// Any other /api path
router.use((req, res) => notFound(res));

// Errors from any route above (4 arguments tell Express this is the error handler)
router.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  console.error(err); // the real error stays in the server log
  res.status(500).json({ error: 'Something went wrong' });
});

export default router;
