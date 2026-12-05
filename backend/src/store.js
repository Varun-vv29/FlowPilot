// In-memory store for workspaces, workflows, submissions, and unpublished drafts. Owner: B.
// Seeded from mocks/seed.json. Everything resets when the server restarts. Every function
// hands out copies, so callers can change what they get without touching the store until they save.
import fs from 'fs';
import { auditContext, recordEvent, recordSubmission, summarizeDraft, summarizeWorkflow } from './audit.js';
import { fileURLToPath } from 'url';

const seedFile = fileURLToPath(new URL('../../mocks/seed.json', import.meta.url));
const seed = JSON.parse(fs.readFileSync(seedFile, 'utf8'));

const workspaces = [];
const workflows = seed.workflows;
const submissions = seed.submissions;
const workspaceDrafts = new Map();
const additionDrafts = new Map();

const DRAFT_TTL_MS = 30 * 60 * 1000; // 30 minutes for unpublished review drafts

// New submission ids count up from sub_2001 (seed ids are sub_1001..sub_1003)
let nextSubmissionNumber = 2001;

// Sorts a list so the newest createdAt comes first (ISO strings sort correctly as text)
function newestFirst(list) {
  return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function copy(value) {
  return structuredClone(value);
}

// "wf_" + 4 random characters from a-z0-9, picked again if already taken
function newWorkflowId(extraTaken = new Set()) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id;
  do {
    id = 'wf_';
    for (let i = 0; i < 4; i++) {
      id += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (workflows.some((wf) => wf.id === id) || extraTaken.has(id));
  return id;
}

function newWorkspaceId() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id;
  do {
    id = 'ws_';
    for (let i = 0; i < 4; i++) {
      id += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (workspaces.some((ws) => ws.id === id));
  return id;
}

function newDraftId(prefix, map) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id;
  do {
    id = prefix;
    for (let i = 0; i < 6; i++) {
      id += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (map.has(id));
  return id;
}

function pruneExpiredDrafts(now = Date.now()) {
  for (const [id, draft] of workspaceDrafts) {
    if (draft.expiresAt <= now) workspaceDrafts.delete(id);
  }
  for (const [id, draft] of additionDrafts) {
    if (draft.expiresAt <= now) additionDrafts.delete(id);
  }
}

// ---------- Workspaces & unpublished drafts ----------

export function listWorkspaces() {
  return copy(newestFirst(workspaces));
}

export function getWorkspace(id) {
  const found = workspaces.find((ws) => ws.id === id);
  return found ? copy(found) : null;
}

// Atomically persists a workspace and all its workflows in one synchronous commit.
export function publishWorkspaceAtomically({ name, description, prompt, mode, createdBy, workflows: wfInputs }) {
  const createdAt = new Date().toISOString();
  const wsId = newWorkspaceId();
  const takenIds = new Set();
  const savedWorkspace = {
    id: wsId,
    name,
    description,
    prompt,
    mode,
    createdBy,
    createdAt,
  };
  const savedWorkflows = wfInputs.map((wf) => {
    const wfId = newWorkflowId(takenIds);
    takenIds.add(wfId);
    return {
      id: wfId,
      workspaceId: wsId,
      name: wf.name,
      description: wf.description,
      fields: copy(wf.fields),
      steps: copy(wf.steps),
      createdAt,
    };
  });

  const wsRollbackLen = workspaces.length;
  const wfRollbackLen = workflows.length;
  try {
    workspaces.push(savedWorkspace);
    workflows.push(...savedWorkflows);
  } catch (error) {
    workspaces.length = wsRollbackLen;
    workflows.length = wfRollbackLen;
    throw error;
  }

  recordEvent({ type: 'workspace.published', category: 'build', workspaceId: wsId,
    draftId: auditContext.getStore()?.draftId,
    summary: `${name}: published ${savedWorkflows.length} workflows`,
    details: { name, ...auditContext.getStore()?.publication,
      workflows: savedWorkflows.map((wf, index) => ({ ...summarizeWorkflow(wf), ...auditContext.getStore()?.publication?.selections[index] })) } });
  return {
    workspace: copy(savedWorkspace),
    workflows: copy(savedWorkflows),
  };
}

export function createWorkspaceDraft(draftInput) {
  pruneExpiredDrafts();
  const id = newDraftId('wsd_', workspaceDrafts);
  const now = Date.now();
  const draft = {
    ...copy(draftInput),
    id,
    status: 'draft',
    publishedWorkspaceId: null,
    createdAt: new Date(now).toISOString(),
    expiresAt: now + DRAFT_TTL_MS,
  };
  workspaceDrafts.set(id, draft);
  recordEvent({ type: 'workspace.generated', category: 'build', draftId: id,
    outcome: draft.hasFailures ? 'partial' : 'success', summary: `${draft.name}: generated unpublished draft`, details: summarizeDraft(draft) });
  return copy(draft);
}

export function getWorkspaceDraft(id, ownerId) {
  pruneExpiredDrafts();
  const draft = workspaceDrafts.get(id);
  if (!draft) return null;
  if (ownerId && draft.createdBy !== ownerId) return null;
  return copy(draft);
}

export function saveWorkspaceDraft(draft) {
  pruneExpiredDrafts();
  const updated = copy(draft);
  updated.expiresAt = Date.now() + DRAFT_TTL_MS;
  workspaceDrafts.set(updated.id, updated);
  if (auditContext.getStore()?.generationType === 'workflow.regeneration' && updated.status === 'draft') {
    recordEvent({ type: 'workflow.regenerated', category: 'build', draftId: updated.id,
      outcome: updated.hasFailures ? 'partial' : 'success', summary: `${updated.name}: draft regeneration finished`, details: summarizeDraft(updated) });
  }
  return copy(updated);
}

export function createAdditionDraft(draftInput) {
  pruneExpiredDrafts();
  const id = newDraftId('wsa_', additionDrafts);
  const now = Date.now();
  const draft = {
    ...copy(draftInput),
    id,
    status: 'draft',
    publishedWorkflowId: null,
    createdAt: new Date(now).toISOString(),
    expiresAt: now + DRAFT_TTL_MS,
  };
  additionDrafts.set(id, draft);
  recordEvent({ type: 'workflow.generated', category: 'build', workspaceId: draft.workspaceId, draftId: id,
    summary: `${draft.workflow.name}: generated unpublished addition`, details: summarizeDraft(draft) });
  return copy(draft);
}

export function getAdditionDraft(id, workspaceId, ownerId) {
  pruneExpiredDrafts();
  const draft = additionDrafts.get(id);
  if (!draft) return null;
  if (workspaceId && draft.workspaceId !== workspaceId) return null;
  if (ownerId && draft.createdBy !== ownerId) return null;
  return copy(draft);
}

export function saveAdditionDraft(draft) {
  pruneExpiredDrafts();
  const updated = copy(draft);
  updated.expiresAt = Date.now() + DRAFT_TTL_MS;
  additionDrafts.set(updated.id, updated);
  return copy(updated);
}

// Tests only: expire an unpublished draft immediately
export function expireDraftForTest(id) {
  const wsDraft = workspaceDrafts.get(id);
  if (wsDraft) wsDraft.expiresAt = 0;
  const addDraft = additionDrafts.get(id);
  if (addDraft) addDraft.expiresAt = 0;
}

// ---------- Workflows ----------

export function listWorkflows(workspaceId) {
  let list = workflows;
  if (workspaceId === null || workspaceId === 'standalone') {
    list = workflows.filter((wf) => !wf.workspaceId);
  } else if (workspaceId !== undefined) {
    list = workflows.filter((wf) => wf.workspaceId === workspaceId);
  }
  return copy(newestFirst(list));
}

export function getWorkflow(id) {
  const found = workflows.find((wf) => wf.id === id);
  return found ? copy(found) : null;
}

// Always saves as a NEW workflow: assigns a new id and createdAt, returns the saved copy
export function saveWorkflow(wf) {
  const saved = {
    id: newWorkflowId(),
    ...(wf.workspaceId ? { workspaceId: wf.workspaceId } : {}),
    name: wf.name,
    description: wf.description,
    fields: copy(wf.fields),
    steps: copy(wf.steps),
    createdAt: new Date().toISOString(),
  };
  workflows.push(saved);
  const context = auditContext.getStore();
  recordEvent({ type: context?.action === 'edit' ? 'workflow.edited' : 'workflow.published', category: 'build',
    workflowId: saved.id, workspaceId: saved.workspaceId || null, draftId: context?.draftId,
    summary: `${saved.name}: saved workflow`, details: { workflows: [summarizeWorkflow(saved)], source: context?.source, originalWorkflowId: context?.originalWorkflowId } });
  return copy(saved);
}

// ---------- Submissions ----------

// All submissions, or only those of one workflow when workflowId is given
export function listSubmissions(workflowId) {
  const list = workflowId ? submissions.filter((sub) => sub.workflowId === workflowId) : submissions;
  return copy(newestFirst(list));
}

export function getSubmission(id) {
  const found = submissions.find((sub) => sub.id === id);
  return found ? copy(found) : null;
}

// Thrown by saveSubmission when the stored submission changed after the caller read it
export class SubmissionConflictError extends Error {
  constructor() {
    super('Submission changed while it was being saved');
    this.name = 'SubmissionConflictError';
  }
}

// Inserts a new submission (no id yet → gets the next sub_2xxx id and createdAt)
// or replaces the one with the same id. Always sets updatedAt. Returns the saved copy.
// `expected` (optional): the submission as the caller read it. If the stored one is no longer
// identical (someone else saved in between), nothing is saved and SubmissionConflictError is thrown.
export function saveSubmission(sub, expected) {
  if (expected) {
    const current = submissions.find((existing) => existing.id === expected.id);
    if (!current || JSON.stringify(current) !== JSON.stringify(expected)) throw new SubmissionConflictError();
  }
  const now = new Date().toISOString();
  const saved = copy(sub);
  saved.updatedAt = now;

  if (!saved.id) {
    saved.id = `sub_${nextSubmissionNumber}`;
    nextSubmissionNumber += 1;
  }
  if (!saved.createdAt) {
    saved.createdAt = now;
  }

  const previous = submissions.find((existing) => existing.id === saved.id);
  const index = submissions.findIndex((existing) => existing.id === saved.id);
  if (index === -1) {
    submissions.push(saved);
  } else {
    submissions[index] = saved;
  }
  recordSubmission(saved, previous);
  return copy(saved);
}

// Submissions waiting for this role's decision, newest first
export function listPendingFor(role) {
  const pending = submissions.filter((sub) => sub.status === 'pending_approval' && sub.waitingForRole === role);
  return copy(newestFirst(pending));
}

// Every submission waiting for any decision, newest first (the Admin inbox)
export function listAllPending() {
  return copy(newestFirst(submissions.filter((sub) => sub.status === 'pending_approval')));
}

// ---------- One change at a time per submission or draft ----------

// key → the promise of the last queued change
const locks = new Map();

// Runs fn() after every earlier change to the same submission has finished, so two decisions
// (or a decision and an Admin veto) on one submission never interleave. Returns fn()'s result.
export function withSubmissionLock(id, fn) {
  const lockKey = `sub:${id}`;
  const previous = locks.get(lockKey) || Promise.resolve();
  const run = previous.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  locks.set(lockKey, tail);
  tail.then(() => {
    if (locks.get(lockKey) === tail) locks.delete(lockKey);
  });
  return run;
}

export function withDraftLock(id, fn) {
  const lockKey = `draft:${id}`;
  const previous = locks.get(lockKey) || Promise.resolve();
  const run = previous.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  locks.set(lockKey, tail);
  tail.then(() => {
    if (locks.get(lockKey) === tail) locks.delete(lockKey);
  });
  return run;
}
