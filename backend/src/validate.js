import { ROLES, NOTIFY_TARGETS, FIELD_TYPES, STEP_TYPES, OPS } from './constants.js';

export function validateWorkflow(workflow) {
  const errors = [];
  const add = (path, message) => errors.push({ path, message });
  const nonempty = value => typeof value === 'string' && value.trim().length > 0;
  if (!nonempty(workflow?.name)) add('name', 'Workflow needs a non-empty name.');
  const fields = Array.isArray(workflow?.fields) ? workflow.fields : [];
  const steps = Array.isArray(workflow?.steps) ? workflow.steps : [];
  if (fields.length < 1 || fields.length > 12) add('fields', 'Use 1–12 fields.');
  if (steps.length < 1 || steps.length > 10) add('steps', 'Use 1–10 steps.');
  const keys = new Set();
  fields.forEach((field, i) => {
    const path = `fields[${i}]`;
    if (typeof field?.key !== 'string' || !/^[a-z][a-z0-9_]*$/.test(field.key) || keys.has(field.key)) add(`${path}.key`, 'Field keys must be unique snake_case strings.');
    keys.add(field?.key);
    if (!FIELD_TYPES.includes(field?.type)) add(`${path}.type`, 'Use a supported field type.');
    if (field?.type === 'select' && (!Array.isArray(field.options) || !field.options.length)) add(`${path}.options`, 'Select fields need options.');
  });
  const ids = new Set();
  steps.forEach((step, i) => {
    const path = `steps[${i}]`;
    if (!nonempty(step?.id) || ids.has(step.id)) add(`${path}.id`, 'Step ids must be non-empty and unique.');
    ids.add(step?.id);
    if (!STEP_TYPES.includes(step?.type)) add(`${path}.type`, 'Use a supported step type.');
    if (step?.type === 'approval' && !ROLES.includes(step.approverRole)) add(`${path}.approverRole`, `Approval step '${step.id}' has ${step.approverRole ? 'an invalid' : 'no'} approverRole. Use one of FACULTY, HOD, PRINCIPAL, ADMIN.`);
    if (step?.type === 'status_update' && !nonempty(step.status)) add(`${path}.status`, 'Status update needs a non-empty status.');
    if (step?.type === 'notify') {
      if (!NOTIFY_TARGETS.includes(step.to)) add(`${path}.to`, 'Use a supported notification target.');
      if (!nonempty(step.purpose)) add(`${path}.purpose`, 'Notification needs a non-empty purpose.');
    }
    if (step?.when != null) {
      const field = fields.find(item => item?.key === step.when.field);
      if (!field) add(`${path}.when.field`, 'Condition must reference an existing field.');
      if (!OPS.includes(step.when.op)) add(`${path}.when.op`, 'Use a supported comparison operator.');
      if (['>', '<', '>=', '<='].includes(step.when.op) && field?.type !== 'number') add(`${path}.when.field`, 'Numeric comparisons require a number field.');
    }
  });
  if (!steps.some(step => step?.type === 'notify' && step.to === 'SUBMITTER')) add('steps', 'Workflow has no notify step to SUBMITTER. Add one so the requester gets a confirmation.');
  return { ok: errors.length === 0, errors };
}
