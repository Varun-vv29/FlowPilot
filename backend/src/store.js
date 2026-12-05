import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const seed = JSON.parse(readFileSync(new URL('../../mocks/seed.json', import.meta.url), 'utf8'));
const workflows = structuredClone(seed.workflows);
const submissions = structuredClone(seed.submissions);
let nextSubmission = 2001;
const copy = value => value == null ? null : structuredClone(value);
const newest = values => copy(values).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export const listWorkflows = () => newest(workflows);
export const getWorkflow = id => copy(workflows.find(item => item.id === id));
export const getSubmission = id => copy(submissions.find(item => item.id === id));
export const listSubmissions = workflowId => newest(submissions.filter(item => !workflowId || item.workflowId === workflowId));
export const listPendingFor = role => newest(submissions.filter(item => item.status === 'pending_approval' && item.waitingForRole === role));

export function saveWorkflow(workflow) {
  let id;
  do { id = `wf_${randomBytes(2).toString('hex')}`; } while (workflows.some(item => item.id === id));
  const saved = { ...copy(workflow), id, createdAt: new Date().toISOString() };
  workflows.push(saved);
  return copy(saved);
}

export function saveSubmission(submission) {
  const saved = copy(submission);
  if (!saved.id) saved.id = `sub_${nextSubmission++}`;
  const index = submissions.findIndex(item => item.id === saved.id);
  if (index === -1) submissions.push(saved);
  else submissions[index] = saved;
  return copy(saved);
}
