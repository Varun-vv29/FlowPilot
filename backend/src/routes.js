import { Router } from 'express';
import { readFileSync } from 'node:fs';
import * as store from './store.js';
import { ROLES } from './constants.js';
import { buildWorkflow } from './agent/index.js';
import { validateWorkflow } from './validate.js';
import { startSubmission, decide } from './engine.js';

const router = Router();
const samples = JSON.parse(readFileSync(new URL('../../mocks/samples.json', import.meta.url), 'utf8'));
const activeDecisions = new Set();
const handle = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res)).catch(next);
const fail = (res, status, error, extra = {}) => res.status(status).json({ error, ...extra });
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

router.get('/health', handle((req, res) => res.json({ ok: true, mockAi: process.env.USE_MOCK_AI === 'true' })));
router.get('/samples', handle((req, res) => res.json(samples)));
router.get('/workflows', handle((req, res) => res.json({ workflows: store.listWorkflows().map(wf => ({
  id: wf.id, name: wf.name, description: wf.description, fieldCount: wf.fields.length,
  stepCount: wf.steps.length, createdAt: wf.createdAt,
})) })));
router.get('/workflows/:id', handle((req, res) => {
  const workflow = store.getWorkflow(req.params.id);
  return workflow ? res.json({ workflow }) : fail(res, 404, 'Not found');
}));
router.post('/workflows/build', handle(async (req, res) => {
  const description = req.body?.description;
  if (typeof description !== 'string' || !description.trim()) return fail(res, 400, 'description is required');
  if (description.length < 10 || description.length > 1000) return fail(res, 400, 'description must be 10–1000 characters');
  const result = await buildWorkflow(description);
  if (!validateWorkflow(result.workflow).ok) throw new Error('Agent returned an invalid workflow');
  res.json({ ...result, workflow: store.saveWorkflow(result.workflow) });
}));
router.post('/workflows/:id/submissions', handle(async (req, res) => {
  const workflow = store.getWorkflow(req.params.id);
  if (!workflow) return fail(res, 404, 'Not found');
  if (!isObject(req.body?.data)) return fail(res, 400, 'data must be an object');
  const data = { ...req.body.data };
  const missing = value => value == null || (typeof value === 'string' && !value.trim());
  const fields = workflow.fields.filter(field => field.required && missing(data[field.key])).map(field => field.key);
  if (fields.length) return fail(res, 400, 'Missing required fields', { fields });
  for (const field of workflow.fields) {
    if (field.type !== 'number' || missing(data[field.key])) continue;
    const value = data[field.key];
    if (!['string', 'number'].includes(typeof value) || !Number.isFinite(Number(value))) {
      return fail(res, 400, 'Invalid number', { fields: [field.key] });
    }
    data[field.key] = Number(value);
  }
  res.status(201).json({ submission: await startSubmission(workflow, data) });
}));
router.get('/submissions', handle((req, res) => {
  if (req.query.workflowId !== undefined && typeof req.query.workflowId !== 'string') return fail(res, 400, 'Invalid workflowId');
  res.json({ submissions: store.listSubmissions(req.query.workflowId) });
}));
router.get('/submissions/:id', handle((req, res) => {
  const submission = store.getSubmission(req.params.id);
  return submission ? res.json({ submission }) : fail(res, 404, 'Not found');
}));
router.get('/approvals', handle((req, res) => {
  if (!ROLES.includes(req.query.role)) return fail(res, 400, 'Invalid role');
  res.json({ submissions: store.listPendingFor(req.query.role) });
}));
router.post('/submissions/:id/decision', handle(async (req, res) => {
  const { role, decision, comment } = req.body || {};
  if (!ROLES.includes(role) || !['approve', 'reject'].includes(decision) || (comment !== undefined && typeof comment !== 'string')) return fail(res, 400, 'Invalid decision body');
  const submission = store.getSubmission(req.params.id);
  if (!submission) return fail(res, 404, 'Not found');
  if (submission.status !== 'pending_approval') return fail(res, 409, 'Submission is not pending approval');
  if (submission.waitingForRole !== role) return fail(res, 403, `This submission is waiting for ${submission.waitingForRole}, not ${role}`);
  // Prevent two concurrent decisions from advancing the same saved submission twice.
  if (activeDecisions.has(submission.id)) return fail(res, 409, 'A decision is already in progress');
  activeDecisions.add(submission.id);
  try {
    const workflow = store.getWorkflow(submission.workflowId);
    if (!workflow) return fail(res, 404, 'Not found');
    res.json({ submission: await decide(submission, workflow, { role, decision, comment }) });
  } finally {
    activeDecisions.delete(submission.id);
  }
}));
export default router;
