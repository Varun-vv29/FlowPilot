import { saveSubmission } from './store.js';
import { draftMessage } from './agent/index.js';

function matches(when, data) {
  if (when == null) return true;
  const a = data[when.field];
  const b = when.value;
  switch (when.op) {
    case '>': return Number(a) > Number(b);
    case '<': return Number(a) < Number(b);
    case '>=': return Number(a) >= Number(b);
    case '<=': return Number(a) <= Number(b);
    case '==': return String(a) === String(b);
    case '!=': return String(a) !== String(b);
    default: return false;
  }
}

function persist(submission) {
  submission.updatedAt = new Date().toISOString();
  return saveSubmission(submission);
}

async function run(submission, workflow, start) {
  // Recover the last executed status even when an approval interrupted the run.
  let status = 'Completed';
  for (const entry of submission.timeline) {
    if (entry.type === 'status_update' && entry.result === 'done') {
      status = workflow.steps.find(step => step.id === entry.stepId).status;
    }
  }
  for (const step of workflow.steps.slice(start)) {
    const entry = { stepId: step.id, type: step.type, label: step.label,
      result: 'done', by: null, comment: null, at: new Date().toISOString() };
    submission.timeline.push(entry);
    if (!matches(step.when, submission.data)) {
      entry.result = 'skipped';
      entry.comment = `Condition ${step.when.field} ${step.when.op} ${step.when.value} was false`;
      continue;
    }
    if (step.type === 'approval') {
      entry.result = 'waiting';
      Object.assign(submission, { status: 'pending_approval', currentStepId: step.id,
        waitingForRole: step.approverRole, statusLabel: `Waiting for ${step.approverRole}` });
      return persist(submission);
    }
    if (step.type === 'status_update') status = step.status;
    if (step.type === 'notify') {
      submission.statusLabel = status;
      submission.message = await draftMessage({ workflow, submission, step, outcome: 'completed' });
    }
  }
  Object.assign(submission, { status: 'completed', statusLabel: status, currentStepId: null, waitingForRole: null });
  return persist(submission);
}

export async function startSubmission(workflow, data) {
  const now = new Date().toISOString();
  return run({ workflowId: workflow.id, workflowName: workflow.name, data: structuredClone(data),
    status: 'pending_approval', statusLabel: '', currentStepId: null, waitingForRole: null,
    timeline: [], message: null, createdAt: now, updatedAt: now }, workflow, 0);
}

export async function decide(submission, workflow, { role, decision, comment }) {
  const index = workflow.steps.findIndex(step => step.id === submission.currentStepId);
  const entry = submission.timeline.find(item => item.stepId === submission.currentStepId && item.result === 'waiting');
  if (!entry || index < 0) throw new Error('Waiting step is missing');
  Object.assign(entry, { result: decision === 'approve' ? 'approved' : 'rejected', by: role,
    comment: comment ?? null, at: new Date().toISOString() });
  if (decision === 'reject') {
    Object.assign(submission, { status: 'rejected', statusLabel: `Rejected by ${role}`, currentStepId: null, waitingForRole: null });
    submission.message = await draftMessage({ workflow, submission, step: workflow.steps[index], outcome: 'rejected' });
    return persist(submission);
  }
  return run(submission, workflow, index + 1);
}
