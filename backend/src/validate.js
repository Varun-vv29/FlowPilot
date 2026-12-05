// STARTER STUB. Owner: B. B replaces this whole file in task B5 with all 8 rules from ARCHITECTURE.md.
// It only checks two rules for now, so C's agent tools can run (and reproduce both mock failures)
// before B's real version is merged. Keep the export name and return shape exactly as they are.
import { ROLES } from './constants.js';

export function validateWorkflow(workflow) {
  const errors = [];
  const steps = workflow.steps || [];

  // Rule 4: every approval step needs an approverRole
  steps.forEach((step, i) => {
    if (step.type === 'approval' && !ROLES.includes(step.approverRole)) {
      errors.push({
        path: `steps[${i}].approverRole`,
        message: `Approval step '${step.id}' has no approverRole. Use one of ${ROLES.join(', ')}.`,
      });
    }
  });

  // Rule 8: at least one notify step to the submitter
  if (!steps.some((step) => step.type === 'notify' && step.to === 'SUBMITTER')) {
    errors.push({
      path: 'steps',
      message: 'Workflow has no notify step to SUBMITTER. Add one so the requester gets a confirmation.',
    });
  }

  return { ok: errors.length === 0, errors };
}
