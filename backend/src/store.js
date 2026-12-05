// In-memory store for workflows and submissions, seeded from mocks/seed.json. Owner: B.
// Everything resets when the server restarts. Every function hands out copies,
// so callers can change what they get without touching the store until they save.
import fs from 'fs';
import { fileURLToPath } from 'url';

const seedFile = fileURLToPath(new URL('../../mocks/seed.json', import.meta.url));
const seed = JSON.parse(fs.readFileSync(seedFile, 'utf8'));

const workflows = seed.workflows;
const submissions = seed.submissions;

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
function newWorkflowId() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id;
  do {
    id = 'wf_';
    for (let i = 0; i < 4; i++) {
      id += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (workflows.some((wf) => wf.id === id));
  return id;
}

// ---------- Workflows ----------

export function listWorkflows() {
  return copy(newestFirst(workflows));
}

export function getWorkflow(id) {
  const found = workflows.find((wf) => wf.id === id);
  return found ? copy(found) : null;
}

// Always saves as a NEW workflow: assigns a new id and createdAt, returns the saved copy
export function saveWorkflow(wf) {
  const saved = {
    id: newWorkflowId(),
    name: wf.name,
    description: wf.description,
    fields: copy(wf.fields),
    steps: copy(wf.steps),
    createdAt: new Date().toISOString(),
  };
  workflows.push(saved);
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

// Inserts a new submission (no id yet → gets the next sub_2xxx id and createdAt)
// or replaces the one with the same id. Always sets updatedAt. Returns the saved copy.
export function saveSubmission(sub) {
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

  const index = submissions.findIndex((existing) => existing.id === saved.id);
  if (index === -1) {
    submissions.push(saved);
  } else {
    submissions[index] = saved;
  }
  return copy(saved);
}

// Submissions waiting for this role's decision, newest first
export function listPendingFor(role) {
  const pending = submissions.filter((sub) => sub.status === 'pending_approval' && sub.waitingForRole === role);
  return copy(newestFirst(pending));
}
