// All API routes, mounted at /api by server.js. Owner: B.
// Behaviour follows ARCHITECTURE.md → "API contracts" and "Exact route behaviour".
import fs from 'fs';
import { fileURLToPath } from 'url';
import express from 'express';
import { ROLES } from './constants.js';
import * as store from './store.js';

const router = express.Router();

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

// Route 1: health check
router.get('/health', (req, res) => {
  res.json({ ok: true, mockAi: isMockAi() });
});

// Route 2: sample descriptions for the Build screen chips
router.get('/samples', (req, res) => {
  res.json(samples);
});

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

// Route 9: the inbox, submissions waiting for this role's decision
router.get('/approvals', (req, res) => {
  const { role } = req.query;
  if (!ROLES.includes(role)) {
    return res.status(400).json({ error: `role must be one of ${ROLES.join(', ')}` });
  }
  res.json({ submissions: store.listPendingFor(role) });
});

export default router;
