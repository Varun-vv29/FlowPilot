// Deterministic workflow checks: the 8 rules in ARCHITECTURE.md → Validation rules. Owner: B.
// Used by C's validate_workflow / publish_workflow tools, so every message says how to fix the problem.
// Returns { ok, errors: [{ path, message }] } with every problem at once, in rule order. Never changes its input.
import { ROLES, NOTIFY_TARGETS, FIELD_TYPES, STEP_TYPES, OPS } from './constants.js';

const SNAKE_CASE = /^[a-z][a-z0-9_]*$/;
const NUMBER_OPS = ['>', '<', '>=', '<='];

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

// Turns "Student Name" or "studentName" into "student_name", for the fix suggestion
function toSnakeCase(text) {
  return String(text)
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+|_+$/g, '');
}

// Rule 1
function checkName(workflow, errors) {
  if (!isNonEmptyString(workflow.name)) {
    errors.push({ path: 'name', message: 'Workflow has no name. Give it a short title-case name, e.g. "Lab Booking Request".' });
  }
}

// Rule 2
function checkFields(fields, errors) {
  if (fields.length < 1 || fields.length > 12) {
    errors.push({ path: 'fields', message: `Workflow has ${fields.length} fields. It needs 1 to 12 fields; set them with set_form_fields.` });
  }

  const seenKeys = new Set();
  fields.forEach((field, i) => {
    const key = field?.key;
    if (typeof key !== 'string' || !SNAKE_CASE.test(key)) {
      const suggestion = toSnakeCase(key ?? '') || 'field_name';
      errors.push({
        path: `fields[${i}].key`,
        message: `Field key '${key ?? ''}' is not snake_case. Use lowercase letters, digits and _, starting with a letter, e.g. '${suggestion}'.`,
      });
    } else if (seenKeys.has(key)) {
      errors.push({ path: `fields[${i}].key`, message: `Field key '${key}' is used more than once. Each field key must be unique.` });
    }
    seenKeys.add(key);

    if (!FIELD_TYPES.includes(field?.type)) {
      errors.push({ path: `fields[${i}].type`, message: `Field '${key}' has type '${field?.type}'. Use one of ${FIELD_TYPES.join(', ')}.` });
    } else if (field.type === 'select' && !(Array.isArray(field.options) && field.options.length > 0)) {
      errors.push({ path: `fields[${i}].options`, message: `Select field '${key}' needs a non-empty options list, e.g. ["Option A", "Option B"].` });
    }
  });
}

// Rules 4, 5 and 6: the extra properties each step type needs
function checkStepDetails(step, i, errors) {
  if (step.type === 'approval' && !ROLES.includes(step.approverRole)) {
    // Missing role: this exact message is in mocks/tools/validate_workflow.json, keep it word for word
    const message = step.approverRole === undefined || step.approverRole === null || step.approverRole === ''
      ? `Approval step '${step.id}' has no approverRole. Use one of ${ROLES.join(', ')}.`
      : `Approval step '${step.id}' has approverRole '${step.approverRole}'. Use one of ${ROLES.join(', ')}.`;
    errors.push({ path: `steps[${i}].approverRole`, message });
  }

  if (step.type === 'status_update' && !isNonEmptyString(step.status)) {
    errors.push({ path: `steps[${i}].status`, message: `Status step '${step.id}' has no status. Give it the status text to set, e.g. "Booked".` });
  }

  if (step.type === 'notify') {
    if (!NOTIFY_TARGETS.includes(step.to)) {
      errors.push({ path: `steps[${i}].to`, message: `Notify step '${step.id}' has to '${step.to}'. Use one of ${NOTIFY_TARGETS.join(', ')}.` });
    }
    if (!isNonEmptyString(step.purpose)) {
      errors.push({ path: `steps[${i}].purpose`, message: `Notify step '${step.id}' has no purpose. Say what the message should tell them.` });
    }
  }
}

// Rule 7: the condition must point at a real field, with a valid op for that field's type
function checkCondition(step, i, fields, errors) {
  const when = step.when;
  if (when === null || when === undefined) return; // no condition: the step always runs

  const field = fields.find((f) => f?.key === when.field);
  if (!field) {
    const keys = fields.map((f) => f?.key).join(', ');
    errors.push({ path: `steps[${i}].when.field`, message: `Step '${step.id}' has a condition on '${when.field}', which is not a field. Use one of: ${keys}.` });
    return;
  }
  if (!OPS.includes(when.op)) {
    errors.push({ path: `steps[${i}].when.op`, message: `Step '${step.id}' has op '${when.op}'. Use one of ${OPS.join(' ')}.` });
    return;
  }
  if (NUMBER_OPS.includes(when.op) && field.type !== 'number') {
    errors.push({
      path: `steps[${i}].when.op`,
      message: `Step '${step.id}' compares '${field.key}' with '${when.op}', but '${field.key}' is type ${field.type}. Make that field type number, or use == or !=.`,
    });
  }
}

// Rule 3 (count, unique ids, types), then rules 4–7 for each step
function checkSteps(steps, fields, errors) {
  if (steps.length < 1 || steps.length > 10) {
    errors.push({ path: 'steps', message: `Workflow has ${steps.length} steps. It needs 1 to 10 steps; add them with add_step.` });
  }

  const seenIds = new Set();
  steps.forEach((step, i) => {
    if (!isNonEmptyString(step.id)) {
      errors.push({ path: `steps[${i}].id`, message: `Step ${i + 1} has no id. Step ids are s1, s2, ... in order; add_step assigns them.` });
    } else if (seenIds.has(step.id)) {
      errors.push({ path: `steps[${i}].id`, message: `Step id '${step.id}' is used more than once. Each step id must be unique.` });
    }
    seenIds.add(step.id);

    if (!STEP_TYPES.includes(step.type)) {
      errors.push({ path: `steps[${i}].type`, message: `Step '${step.id}' has type '${step.type}'. Use one of ${STEP_TYPES.join(', ')}.` });
      return; // the type-specific checks don't apply to an unknown type
    }
    checkStepDetails(step, i, errors);
    checkCondition(step, i, fields, errors);
  });
}

// Rule 8: this exact message is in mocks/tools/publish_workflow.json, keep it word for word
function checkNotifiesSubmitter(steps, errors) {
  if (!steps.some((step) => step.type === 'notify' && step.to === 'SUBMITTER')) {
    errors.push({ path: 'steps', message: 'Workflow has no notify step to SUBMITTER. Add one so the requester gets a confirmation.' });
  }
}

export function validateWorkflow(workflow) {
  const errors = [];
  // A missing or broken list counts as empty, so a half-built draft gets errors, never a crash
  const fields = Array.isArray(workflow?.fields) ? workflow.fields : [];
  // A broken step (null, a string...) becomes {} so it gets a type error and the other paths keep their index
  const steps = Array.isArray(workflow?.steps) ? workflow.steps.map((step) => (step && typeof step === 'object' ? step : {})) : [];

  checkName(workflow ?? {}, errors);
  checkFields(fields, errors);
  checkSteps(steps, fields, errors);
  checkNotifiesSubmitter(steps, errors);

  return { ok: errors.length === 0, errors };
}

// Normalizes a workflow name within a workspace so duplicates like "Budget" vs "Budget Workflow" are flagged.
export function normalizeWorkspaceWorkflowName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\b(workflow|process|form)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function validateWorkspaceDraft({ name, workflows }) {
  const errors = [];
  if (!isNonEmptyString(name) || name.trim().length > 120) {
    errors.push({ path: 'name', message: 'Workspace name must be 1 to 120 characters.' });
  }
  if (!Array.isArray(workflows) || workflows.length < 1) {
    errors.push({ path: 'workflows', message: 'Workspace needs at least 1 workflow.' });
    return { ok: false, errors };
  }
  if (workflows.length > 6) {
    errors.push({ path: 'workflows', message: 'Workspace can publish at most 6 workflows at creation.' });
  }

  const seenNames = new Set();
  workflows.forEach((wf, index) => {
    const wfResult = validateWorkflow(wf);
    for (const err of wfResult.errors) {
      errors.push({ path: `workflows[${index}].${err.path}`, message: `${wf?.name || `Workflow ${index + 1}`}: ${err.message}` });
    }
    const norm = normalizeWorkspaceWorkflowName(wf?.name);
    if (norm && seenNames.has(norm)) {
      errors.push({ path: `workflows[${index}].name`, message: `Duplicate workflow name '${wf.name}'. Each workflow in a workspace must have a distinct name.` });
    }
    if (norm) seenNames.add(norm);
  });

  return { ok: errors.length === 0, errors };
}
