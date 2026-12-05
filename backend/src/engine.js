// Runs a submission through its workflow's steps. Owner: B.
// Follows ARCHITECTURE.md → "Engine rules" and their "Locked details".
// Steps run top to bottom until an approval is needed (stop and wait) or the steps end (completed).
import { auditContext } from './audit.js';
import { draftMessage } from './agent/index.js';
import * as store from './store.js';

// Buffer metadata until the submission save commits; failed saves emit no draft events.
async function draftAuditedMessage(input) {
  const message = await draftMessage(input);
  const context = auditContext.getStore();
  if (context) {
    context.messageDrafts ||= [];
    context.messageDrafts.push({ stepId: input.step.id, source: message.source });
  }
  return message;
}

const NUMBER_OPS = ['>', '<', '>=', '<='];

function now() {
  return new Date().toISOString();
}

// One timeline row. Key order matches the mocks.
function timelineEntry(step, result, comment = null) {
  return { stepId: step.id, type: step.type, label: step.label, result, by: null, comment, at: now() };
}

// True if the step should run. A step with no condition always runs.
// An empty field value (optional field left blank) makes any condition false.
function conditionHolds(when, data) {
  if (when === null || when === undefined) return true;

  const actual = data[when.field];
  if (actual === undefined || actual === null || actual === '') return false;

  // > < >= <= compare as numbers, == and != compare as strings
  if (NUMBER_OPS.includes(when.op)) {
    const a = Number(actual);
    const b = Number(when.value);
    if (when.op === '>') return a > b;
    if (when.op === '<') return a < b;
    if (when.op === '>=') return a >= b;
    return a <= b;
  }
  if (when.op === '==') return String(actual) === String(when.value);
  if (when.op === '!=') return String(actual) !== String(when.value);
  return false;
}

// The final label of a completed submission: the last status that was set, or "Completed"
function completedLabel(submission, workflow) {
  let label = 'Completed';
  for (const entry of submission.timeline) {
    if (entry.type === 'status_update' && entry.result === 'done') {
      const step = workflow.steps.find((s) => s.id === entry.stepId);
      if (step) label = step.status;
    }
  }
  return label;
}

// Runs steps starting at position `startIndex`, then saves and returns the saved submission.
// `expected`: the stored submission this run started from (null for a new one). The save fails
// with a conflict if the stored copy changed meanwhile, e.g. an Admin veto during a slow message.
async function runSteps(submission, workflow, startIndex, expected = null) {
  // Nothing is waiting while steps run, so drop any old "Waiting for ..." (or the empty start label):
  // a notify step's message must see the last status set so far, or "Completed"
  submission.statusLabel = completedLabel(submission, workflow);

  for (let i = startIndex; i < workflow.steps.length; i++) {
    const step = workflow.steps[i];

    if (!conditionHolds(step.when, submission.data)) {
      const { field, op, value } = step.when;
      submission.timeline.push(timelineEntry(step, 'skipped', `Condition ${field} ${op} ${value} was false`));
      continue;
    }

    if (step.type === 'approval') {
      // Wait here until someone with this role decides
      submission.timeline.push(timelineEntry(step, 'waiting'));
      submission.status = 'pending_approval';
      submission.statusLabel = `Waiting for ${step.approverRole}`;
      submission.currentStepId = step.id;
      submission.waitingForRole = step.approverRole;
      return store.saveSubmission(submission, expected);
    }

    if (step.type === 'status_update') {
      // Set right away, so a later notify message can use it
      submission.statusLabel = step.status;
      submission.timeline.push(timelineEntry(step, 'done'));
      continue;
    }

    if (step.type === 'notify') {
      if (step.to === 'SUBMITTER') {
        // The last notify to the submitter wins if there are several
        submission.message = await draftAuditedMessage({ workflow, submission, step, outcome: 'completed' });
        submission.timeline.push(timelineEntry(step, 'done'));
      } else {
        // Notifying a role is only recorded: no AI call
        submission.timeline.push(timelineEntry(step, 'done', `Notified ${step.to}`));
      }
    }
  }

  // No steps left
  submission.status = 'completed';
  submission.statusLabel = completedLabel(submission, workflow);
  submission.currentStepId = null;
  submission.waitingForRole = null;
  return store.saveSubmission(submission, expected);
}

// Creates a submission for this workflow and runs it until it waits or ends. Returns the saved submission.
// `data` must already be cleaned by the route (ARCHITECTURE.md → Route 6).
// `submittedBy` is the signed-in account's id, taken from the session by the route.
export async function startSubmission(workflow, data, submittedBy) {
  // id, createdAt and updatedAt are filled in by the store; listing them here keeps the key order of the mocks
  const submission = {
    id: null,
    workflowId: workflow.id,
    ...(workflow.workspaceId ? { workspaceId: workflow.workspaceId } : {}),
    workflowName: workflow.name,
    submittedBy,
    data: structuredClone(data),
    status: 'pending_approval',
    statusLabel: '',
    currentStepId: null,
    waitingForRole: null,
    timeline: [],
    message: null,
    createdAt: null,
    updatedAt: null,
  };
  return runSteps(submission, workflow, 0);
}

// Applies an approve/reject decision to the step the submission is waiting on, then continues.
// The route has already checked: the submission is pending_approval, role === waitingForRole,
// and the decision is for the step it is waiting on. The save rechecks that nothing changed meanwhile.
export async function decide(submission, workflow, { role, decision, comment }) {
  const sub = structuredClone(submission); // never change the caller's object
  const stepIndex = workflow.steps.findIndex((step) => step.id === sub.currentStepId);
  const step = workflow.steps[stepIndex];

  // Update the "waiting" row in place (no new row)
  const entry = sub.timeline.findLast((row) => row.stepId === sub.currentStepId && row.result === 'waiting');
  entry.result = decision === 'approve' ? 'approved' : 'rejected';
  entry.by = role;
  entry.comment = comment ?? null;
  entry.at = now();

  if (decision === 'approve') {
    return runSteps(sub, workflow, stepIndex + 1, submission);
  }

  // Rejected: stop here; the later steps are not added to the timeline
  sub.status = 'rejected';
  sub.statusLabel = `Rejected by ${role}`;
  sub.currentStepId = null;
  sub.waitingForRole = null;
  sub.message = await draftAuditedMessage({ workflow, submission: sub, step, outcome: 'rejected' });
  return store.saveSubmission(sub, submission);
}

// The pseudo-step passed to draftMessage when Admin overturns a completed request
const OVERRIDE_STEP = { id: null, type: 'override', label: 'Admin override' };

// Admin veto: rejects a pending or completed submission (the route checks it isn't already rejected).
// Pending: the waiting entry becomes "rejected by ADMIN". Completed: a dated "Admin override" entry is
// appended and every earlier entry is kept. Either way the requester's message becomes the rejection.
export async function veto(submission, workflow, { comment }) {
  const sub = structuredClone(submission);
  let step;

  if (sub.status === 'pending_approval') {
    step = workflow.steps.find((s) => s.id === sub.currentStepId);
    const entry = sub.timeline.findLast((row) => row.stepId === sub.currentStepId && row.result === 'waiting');
    entry.result = 'rejected';
    entry.by = 'ADMIN';
    entry.comment = comment ?? null;
    entry.at = now();
  } else {
    step = OVERRIDE_STEP;
    sub.timeline.push({
      stepId: null,
      type: 'override',
      label: OVERRIDE_STEP.label,
      result: 'rejected',
      by: 'ADMIN',
      comment: comment ?? null,
      at: now(),
    });
  }

  sub.status = 'rejected';
  sub.statusLabel = 'Rejected by ADMIN';
  sub.currentStepId = null;
  sub.waitingForRole = null;
  sub.message = await draftAuditedMessage({ workflow, submission: sub, step, outcome: 'rejected' });
  return store.saveSubmission(sub, submission);
}
