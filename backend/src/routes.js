// All API routes, mounted at /api by server.js. Owner: B.
// Behaviour follows ARCHITECTURE.md → "API contracts" and "Exact route behaviour".
import fs from 'fs';
import { auditContext, auditMiddleware, recordEvent, generationStarted, listAuditEvents, getAuditEvent } from './audit.js';
import { fileURLToPath } from 'url';
import express from 'express';
import { STAFF_ROLES } from './constants.js';
import * as store from './store.js';
import { startSubmission, decide, veto } from './engine.js';
import { validateWorkflow, validateWorkspaceDraft, normalizeWorkspaceWorkflowName } from './validate.js';
import * as agent from './agent/index.js';
import {
  SESSION_COOKIE, checkLogin, createSession, getSessionUser, endSession,
  readCookie, setSessionCookie, clearSessionCookie,
} from './auth.js';

const router = express.Router();

let workspaceAgentOverride = null;
export function setWorkspaceAgentForTest(customAgent) {
  workspaceAgentOverride = customAgent;
}
function getWorkspaceAgent() {
  return workspaceAgentOverride || agent;
}

// The router parses JSON itself, so a malformed body reaches the error handler at the bottom of this file
router.use(auditMiddleware);
router.use(express.json());

// Express 4 doesn't catch errors from async routes: pass them on to the error handler
function handle(asyncRoute) {
  return (req, res, next) => asyncRoute(req, res, next).catch(next);
}

// Route 2 serves this file as-is, so read it once at startup
const samplesFile = fileURLToPath(new URL('../../mocks/samples.json', import.meta.url));
const samples = JSON.parse(fs.readFileSync(samplesFile, 'utf8'));

const workspaceSamplesFile = fileURLToPath(new URL('../../mocks/workspace_samples.json', import.meta.url));
function readWorkspaceSamples() {
  if (!fs.existsSync(workspaceSamplesFile)) return { samples: [] };
  return JSON.parse(fs.readFileSync(workspaceSamplesFile, 'utf8'));
}

// Sends the locked 404 body
function notFound(res) {
  res.status(404).json({ error: 'Not found' });
}

// The short form of a workflow used by the list view (WorkflowSummary).
// Keeps exact legacy keys for standalone/seed workflows so existing mock equality holds.
function toSummary(workflow) {
  const summary = {
    id: workflow.id,
    name: workflow.name,
    description: workflow.description,
    fieldCount: workflow.fields.length,
    stepCount: workflow.steps.length,
    createdAt: workflow.createdAt,
  };
  if (workflow.workspaceId) {
    summary.workspaceId = workflow.workspaceId;
    summary.workspaceName = store.getWorkspace(workflow.workspaceId)?.name || null;
  }
  return summary;
}

function toWorkflowResponse(workflow) {
  if (!workflow.workspaceId) return workflow;
  return {
    ...workflow,
    workspaceName: store.getWorkspace(workflow.workspaceId)?.name || null,
  };
}

function toSubmissionResponse(submission) {
  const wf = store.getWorkflow(submission.workflowId);
  const workspaceId = submission.workspaceId || wf?.workspaceId;
  if (!workspaceId) return submission;
  return {
    ...submission,
    workspaceId,
    workspaceName: store.getWorkspace(workspaceId)?.name || null,
  };
}

function countVisibleStats(submissions) {
  let pending = 0;
  let completed = 0;
  let rejected = 0;
  for (const sub of submissions) {
    if (sub.status === 'pending_approval') pending += 1;
    else if (sub.status === 'completed') completed += 1;
    else if (sub.status === 'rejected') rejected += 1;
  }
  return {
    total: submissions.length,
    pending,
    completed,
    rejected,
  };
}

function buildWorkflowOverviewCard(workflow, user) {
  const visible = store.listSubmissions(workflow.id).filter((sub) => canSee(user, sub));
  const stats = countVisibleStats(visible);
  return {
    ...toSummary(workflow),
    approvalCount: workflow.steps.filter((s) => s.type === 'approval').length,
    stats,
  };
}

function buildWorkspaceDetail(workspace, user) {
  const wfs = store.listWorkflows(workspace.id);
  const workflowCards = wfs.map((wf) => buildWorkflowOverviewCard(wf, user));
  const stats = workflowCards.reduce(
    (acc, card) => ({
      total: acc.total + card.stats.total,
      pending: acc.pending + card.stats.pending,
      completed: acc.completed + card.stats.completed,
      rejected: acc.rejected + card.stats.rejected,
    }),
    { total: 0, pending: 0, completed: 0, rejected: 0 },
  );
  return {
    ...workspace,
    isStandalone: false,
    workflowCount: workflowCards.length,
    workflows: workflowCards,
    stats,
  };
}

function buildStandaloneDetail(user) {
  const wfs = store.listWorkflows('standalone');
  const workflowCards = wfs.map((wf) => buildWorkflowOverviewCard(wf, user));
  const stats = workflowCards.reduce(
    (acc, card) => ({
      total: acc.total + card.stats.total,
      pending: acc.pending + card.stats.pending,
      completed: acc.completed + card.stats.completed,
      rejected: acc.rejected + card.stats.rejected,
    }),
    { total: 0, pending: 0, completed: 0, rejected: 0 },
  );
  return {
    id: 'standalone',
    name: 'Standalone Workflows',
    description: 'Workflows created individually outside a workspace.',
    mode: 'single',
    isStandalone: true,
    workflowCount: workflowCards.length,
    workflows: workflowCards,
    stats,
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
  auditContext.getStore().actor = user;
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
  auditContext.getStore().actor = user;
  setSessionCookie(req, res, createSession(user));
  recordEvent({ type: 'auth.login', category: 'access', summary: 'Signed in' });
  res.json({ user });
});

// Who is signed in (restores the session after a page refresh)
router.get('/auth/me', requireUser, (req, res) => {
  res.json({ user: req.user });
});

// Ends the session (always succeeds, even without one)
router.post('/auth/logout', (req, res) => {
  const user = getSessionUser(readCookie(req, SESSION_COOKIE));
  if (user) {
    auditContext.getStore().actor = user;
    recordEvent({ type: 'auth.logout', category: 'access', summary: 'Signed out' });
  }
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

  generationStarted('workflow.build');
  const result = await agent.buildWorkflow(text);
  auditContext.getStore().source = result.source;
  // The saved description is always the user's own text, even when a mock was used
  const workflow = store.saveWorkflow({ ...result.workflow, description: text });
  res.json({ workflow, trace: result.trace, source: result.source });
}));

// Route 11 (stretch S1): edit an existing workflow as a new version, preserving workspace association
router.post('/workflows/:id/edit', requireUser, handle(async (req, res) => {
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Only ADMIN can edit workflows' });
  }
  const existing = store.getWorkflow(req.params.id);
  if (!existing) return notFound(res);

  const instruction = req.body?.instruction;
  if (typeof instruction !== 'string') {
    return res.status(400).json({ error: 'instruction must be 5 to 500 characters' });
  }
  const text = instruction.trim();
  if (text.length < 5 || text.length > 500) {
    return res.status(400).json({ error: 'instruction must be 5 to 500 characters' });
  }

  generationStarted('workflow.edit');
  const result = await agent.editWorkflow(existing, text);
  Object.assign(auditContext.getStore(), { source: result.source, action: 'edit', originalWorkflowId: existing.id });
  const workflow = store.saveWorkflow({
    ...result.workflow,
    description: `${existing.description}\n\nEdit: ${text}`,
    ...(existing.workspaceId ? { workspaceId: existing.workspaceId } : {}),
  });
  res.json({ workflow: toWorkflowResponse(workflow), trace: result.trace, source: result.source });
}));

// Route 4: all workflows as summaries, newest first
router.get('/workflows', requireUser, (req, res) => {
  res.json({ workflows: store.listWorkflows().map(toSummary) });
});

// Route 5: one full workflow
router.get('/workflows/:id', requireUser, (req, res) => {
  const workflow = store.getWorkflow(req.params.id);
  if (!workflow) return notFound(res);
  res.json({ workflow: toWorkflowResponse(workflow) });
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
  res.status(201).json({ submission: toSubmissionResponse(submission) });
}));

// Route 7: the submissions this account may see, optionally one workflow's or workspace's
router.get('/submissions', requireUser, (req, res) => {
  const mine = req.query.mine === 'true';
  const workspaceFilter = req.query.workspaceId;
  const submissions = store.listSubmissions(req.query.workflowId)
    .filter((sub) => (mine ? sub.submittedBy === req.user.id : canSee(req.user, sub)))
    .filter((sub) => {
      if (!workspaceFilter) return true;
      const wf = store.getWorkflow(sub.workflowId);
      const wsId = sub.workspaceId || wf?.workspaceId || null;
      return workspaceFilter === 'standalone' ? !wsId : wsId === workspaceFilter;
    })
    .map(toSubmissionResponse);
  res.json({ submissions });
});

// Route 8: one submission (404 when it doesn't exist or this account may not see it)
router.get('/submissions/:id', requireUser, (req, res) => {
  const submission = findVisibleSubmission(req.user, req.params.id);
  if (!submission) return notFound(res);
  res.json({ submission: toSubmissionResponse(submission) });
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
    return [200, { submission: toSubmissionResponse(updated) }];
  });
  res.status(result[0]).json(result[1]);
}));

// Admin veto: reject any pending or completed submission. An already rejected one stays rejected.
router.post('/submissions/:id/veto', requireUser, handle(async (req, res) => {
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Only ADMIN can reject this request' });
  }
  auditContext.getStore().action = 'veto';
  const comment = cleanComment(req.body?.comment);

  const result = await store.withSubmissionLock(req.params.id, async () => {
    const submission = store.getSubmission(req.params.id);
    if (!submission) return [404, { error: 'Not found' }];
    if (submission.status === 'rejected') {
      return [409, { error: 'Submission is already rejected' }];
    }
    const workflow = store.getWorkflow(submission.workflowId);
    const updated = await veto(submission, workflow, { comment });
    return [200, { submission: toSubmissionResponse(updated) }];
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
  const workspaceFilter = req.query.workspaceId;
  const list = role === 'ADMIN' ? store.listAllPending() : store.listPendingFor(role);
  const submissions = list
    .filter((sub) => {
      if (!workspaceFilter) return true;
      const wf = store.getWorkflow(sub.workflowId);
      const wsId = sub.workspaceId || wf?.workspaceId || null;
      return workspaceFilter === 'standalone' ? !wsId : wsId === workspaceFilter;
    })
    .map(toSubmissionResponse);
  res.json({ submissions });
});

// ---------- AI Workspace Generation & Organization (Routes 13-20) ----------

// Route 13: multi-workflow workspace sample prompts
router.get('/workspaces/samples', requireUser, (req, res) => {
  res.json(readWorkspaceSamples());
});

// Route 14: plan and generate an unpublished workspace draft (single or multi)
router.post('/workspaces/generate', requireUser, handle(async (req, res) => {
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Only ADMIN can manage workspaces' });
  }
  const prompt = req.body?.prompt;
  if (typeof prompt !== 'string') {
    return res.status(400).json({ error: 'prompt is required' });
  }
  const text = prompt.trim();
  if (text.length < 10 || text.length > 10000) {
    return res.status(400).json({ error: 'prompt must be 10 to 10000 characters' });
  }
  const mode = req.body?.mode === undefined ? 'multi' : req.body.mode;
  if (mode !== 'single' && mode !== 'multi') {
    return res.status(400).json({ error: 'mode must be single or multi' });
  }

  const wsAgent = getWorkspaceAgent();
  generationStarted('workspace.generation');
  const result = await wsAgent.generateWorkspace({ prompt: text, mode });
  if (!result?.ok) {
    return res.status(422).json({
      error: result?.error || 'Could not generate workspace',
      ...(result?.unsupported ? { code: 'MOCK_UNSUPPORTED_PROMPT' } : {}),
      ...(result?.trace ? { trace: result.trace } : {}),
    });
  }

  const draft = store.createWorkspaceDraft({
    createdBy: req.user.id,
    ...result.draft,
  });
  res.json({ draft });
}));

// Route 15: retry a failed workflow or regenerate an individual workflow in a draft
router.post('/workspaces/drafts/:draftId/workflows/:tempId/regenerate', requireUser, handle(async (req, res) => {
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Only ADMIN can manage workspaces' });
  }
  const { draftId, tempId } = req.params;
  const result = await store.withDraftLock(draftId, async () => {
    const draft = store.getWorkspaceDraft(draftId, req.user.id);
    if (!draft) return [404, { error: 'Not found' }];
    if (draft.status !== 'draft') {
      return [409, { error: 'Workspace draft has already been published', workspaceId: draft.publishedWorkspaceId }];
    }
    const index = draft.workflows.findIndex((item) => item.tempId === tempId);
    if (index === -1) return [404, { error: 'Not found' }];

    const currentItem = draft.workflows[index];
    const nextName = typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim().slice(0, 120)
      : currentItem.name;
    let nextDesc = currentItem.description;
    if (req.body?.description !== undefined) {
      if (typeof req.body.description !== 'string') {
        return [400, { error: 'description must be 10 to 10000 characters' }];
      }
      const trimmedDesc = req.body.description.trim();
      if (trimmedDesc.length < 10 || trimmedDesc.length > 10000) {
        return [400, { error: 'description must be 10 to 10000 characters' }];
      }
      nextDesc = trimmedDesc;
    }

    const existingNames = draft.workflows
      .filter((item) => item.tempId !== tempId)
      .map((item) => item.name);

    const wsAgent = getWorkspaceAgent();
    generationStarted('workflow.regeneration');
    const regen = await wsAgent.regenerateDraftWorkflow({
      name: nextName,
      description: nextDesc,
      existingNames,
    });
    if (regen?.ok === false) {
      return [422, {
        error: regen.error || 'Could not regenerate workflow',
        ...(regen.unsupported ? { code: 'MOCK_UNSUPPORTED_PROMPT' } : {}),
      }];
    }

    draft.workflows[index] = {
      ...currentItem,
      name: regen.workflow?.name || nextName,
      description: nextDesc,
      status: regen.status,
      source: regen.source,
      error: regen.error || null,
      warnings: regen.warnings || [],
      validation: regen.validation,
      workflow: regen.workflow,
      trace: regen.trace || [],
    };
    draft.hasFailures = draft.workflows.some((item) => item.status !== 'ready');
    const saved = store.saveWorkspaceDraft(draft);
    return [200, { draft: saved }];
  });
  res.status(result[0]).json(result[1]);
}));

// Route 16: validate and atomically publish an unpublished workspace draft
router.post('/workspaces/publish', requireUser, handle(async (req, res) => {
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Only ADMIN can manage workspaces' });
  }
  const draftId = req.body?.draftId;
  if (typeof draftId !== 'string' || !draftId.trim()) {
    return res.status(400).json({ error: 'draftId is required' });
  }

  const result = await store.withDraftLock(draftId.trim(), async () => {
    const draft = store.getWorkspaceDraft(draftId.trim(), req.user.id);
    if (!draft) return [404, { error: 'Not found' }];
    if (draft.status === 'published') {
      return [409, { error: 'Workspace draft has already been published', workspaceId: draft.publishedWorkspaceId }];
    }
    if (draft.status === 'publishing') {
      return [409, { error: 'Workspace publish is already in progress' }];
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : draft.name?.trim();
    if (!name || name.length > 120) {
      return [400, { error: 'Workspace name must be 1 to 120 characters' }];
    }
    const description = typeof req.body?.description === 'string'
      ? req.body.description.trim()
      : (draft.description || '');

    let selectedItems;
    if (Array.isArray(req.body?.workflows)) {
      selectedItems = [];
      const seenTempIds = new Set();
      for (const spec of req.body.workflows) {
        if (!spec || typeof spec.tempId !== 'string' || seenTempIds.has(spec.tempId)) {
          return [400, { error: 'Invalid workflow selection in publish request' }];
        }
        seenTempIds.add(spec.tempId);
        const match = draft.workflows.find((item) => item.tempId === spec.tempId);
        if (!match) return [400, { error: `Unknown draft workflow '${spec.tempId}'` }];
        const editedName = typeof spec.name === 'string' && spec.name.trim() ? spec.name.trim() : match.name;
        selectedItems.push({ ...match, name: editedName });
      }
    } else {
      selectedItems = draft.workflows;
    }

    if (selectedItems.length === 0) {
      return [400, { error: 'At least one workflow is required to publish' }];
    }
    if (selectedItems.some((item) => item.status !== 'ready' || !item.workflow)) {
      return [400, { error: 'Resolve or remove failed workflows before publishing' }];
    }

    const workflowsToPublish = selectedItems.map((item) => ({
      ...item.workflow,
      name: item.name,
      description: item.workflow.description || item.description,
    }));
    const validation = validateWorkspaceDraft({ name, description, workflows: workflowsToPublish });
    if (!validation.ok) {
      return [400, { error: validation.errors[0].message, errors: validation.errors }];
    }

    Object.assign(auditContext.getStore(), { draftId: draft.id, publication: {
      excludedWorkflows: draft.workflows.filter((item) => !selectedItems.some((selected) => selected.tempId === item.tempId)).map((item) => ({ tempId: item.tempId, name: item.name })),
      selections: selectedItems.map((item) => ({ tempId: item.tempId, name: item.name, source: item.source })),
    } });
    draft.status = 'publishing';
    store.saveWorkspaceDraft(draft);
    try {
      const published = store.publishWorkspaceAtomically({
        name,
        description,
        prompt: draft.prompt,
        mode: draft.mode,
        createdBy: req.user.id,
        workflows: workflowsToPublish,
      });
      draft.status = 'published';
      draft.publishedWorkspaceId = published.workspace.id;
      store.saveWorkspaceDraft(draft);
      return [201, { workspace: buildWorkspaceDetail(published.workspace, req.user) }];
    } catch (error) {
      draft.status = 'draft';
      store.saveWorkspaceDraft(draft);
      throw error;
    }
  });
  res.status(result[0]).json(result[1]);
}));

// Route 17: list published workspaces plus standalone workflows grouping
router.get('/workspaces', requireUser, (req, res) => {
  const workspaces = store.listWorkspaces().map((ws) => buildWorkspaceDetail(ws, req.user));
  const standalone = buildStandaloneDetail(req.user);
  res.json({ workspaces, standalone });
});

// Route 18: workspace overview with workflows and visible submission stats
router.get('/workspaces/:id', requireUser, (req, res) => {
  if (req.params.id === 'standalone') {
    return res.json({ workspace: buildStandaloneDetail(req.user) });
  }
  const workspace = store.getWorkspace(req.params.id);
  if (!workspace) return notFound(res);
  res.json({ workspace: buildWorkspaceDetail(workspace, req.user) });
});

// Route 19: generate an unpublished workflow draft to add into an existing workspace
router.post('/workspaces/:id/workflows/generate', requireUser, handle(async (req, res) => {
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Only ADMIN can manage workspaces' });
  }
  if (req.params.id === 'standalone') {
    return res.status(400).json({ error: 'Select a published workspace to add a workflow' });
  }
  const workspace = store.getWorkspace(req.params.id);
  if (!workspace) return notFound(res);

  const prompt = req.body?.prompt;
  if (typeof prompt !== 'string') {
    return res.status(400).json({ error: 'prompt is required' });
  }
  const text = prompt.trim();
  if (text.length < 10 || text.length > 10000) {
    return res.status(400).json({ error: 'prompt must be 10 to 10000 characters' });
  }

  const existingWorkflows = store.listWorkflows(workspace.id);
  const wsAgent = getWorkspaceAgent();
  generationStarted('workflow.addition');
  const result = await wsAgent.generateWorkspaceAddition({ workspace, existingWorkflows, prompt: text });
  if (!result?.ok) {
    return res.status(422).json({
      error: result?.error || 'Could not generate workflow',
      ...(result?.unsupported ? { code: 'MOCK_UNSUPPORTED_PROMPT' } : {}),
      ...(result?.trace ? { trace: result.trace } : {}),
    });
  }

  const draft = store.createAdditionDraft({
    workspaceId: workspace.id,
    createdBy: req.user.id,
    workflow: result.workflow,
    validation: result.validation,
    warnings: result.warnings || [],
    trace: result.trace || [],
    workflowTrace: result.workflowTrace || [],
    source: result.source,
  });
  res.json({ draft });
}));

// Route 20: validate and atomically add a generated draft workflow into an existing workspace
router.post('/workspaces/:id/workflows/publish', requireUser, handle(async (req, res) => {
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Only ADMIN can manage workspaces' });
  }
  const workspace = store.getWorkspace(req.params.id);
  if (!workspace) return notFound(res);

  const draftId = req.body?.draftId;
  if (typeof draftId !== 'string' || !draftId.trim()) {
    return res.status(400).json({ error: 'draftId is required' });
  }

  const result = await store.withDraftLock(draftId.trim(), async () => {
    const draft = store.getAdditionDraft(draftId.trim(), workspace.id, req.user.id);
    if (!draft) return [404, { error: 'Not found' }];
    if (draft.status === 'published') {
      return [409, { error: 'Workflow draft has already been published', workflowId: draft.publishedWorkflowId }];
    }

    const name = typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim()
      : draft.workflow?.name?.trim();
    if (!name || name.length > 120) {
      return [400, { error: 'Workflow name must be 1 to 120 characters' }];
    }

    const wfToSave = { ...draft.workflow, name, workspaceId: workspace.id };
    const validation = validateWorkflow(wfToSave);
    if (!validation.ok) {
      return [400, { error: validation.errors[0].message, errors: validation.errors }];
    }

    const norm = normalizeWorkspaceWorkflowName(name);
    const existing = store.listWorkflows(workspace.id);
    if (existing.some((wf) => normalizeWorkspaceWorkflowName(wf.name) === norm)) {
      return [400, { error: `Workspace already has a workflow named "${name}". Choose a distinct name.` }];
    }

    Object.assign(auditContext.getStore(), { draftId: draft.id, source: draft.source });
    const saved = store.saveWorkflow(wfToSave);
    draft.status = 'published';
    draft.publishedWorkflowId = saved.id;
    store.saveAdditionDraft(draft);
    return [201, { workflow: toWorkflowResponse(saved), workspace: buildWorkspaceDetail(workspace, req.user) }];
  });
  res.status(result[0]).json(result[1]);
}));

// Audit history is visible only to ADMIN; role claims in queries never grant access.
router.get(['/audit-events', '/audit-events/:id'], requireUser, (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Only ADMIN can view audit history' });
  if (req.params.id) {
    const event = getAuditEvent(req.params.id);
    return event ? res.json({ event }) : notFound(res);
  }
  try { res.json(listAuditEvents(req.query)); }
  catch (error) { res.status(400).json({ error: error.message }); }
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
