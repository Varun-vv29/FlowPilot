import { Type } from '@google/genai';
import { ROLES, NOTIFY_TARGETS, FIELD_TYPES, STEP_TYPES, OPS } from '../constants.js';
import { validateWorkflow } from '../validate.js';

const string = { type: Type.STRING };
const when = {
  type: Type.OBJECT,
  nullable: true,
  properties: {
    field: string,
    op: { type: Type.STRING, enum: OPS },
    value: { anyOf: [{ type: Type.STRING }, { type: Type.NUMBER }] },
  },
  required: ['field', 'op', 'value'],
};
const stepProperties = {
  type: { type: Type.STRING, enum: STEP_TYPES },
  label: string,
  approverRole: { type: Type.STRING, enum: ROLES },
  status: string,
  to: { type: Type.STRING, enum: NOTIFY_TARGETS },
  purpose: string,
  when,
};
const parameters = (properties, required = []) => ({ type: Type.OBJECT, properties, required });

export const toolDeclarations = [
  {
    name: 'set_form_fields', description: 'Replace all requester form fields.',
    parameters: parameters({ fields: { type: Type.ARRAY, items: {
      type: Type.OBJECT,
      properties: {
        key: string, label: string,
        type: { type: Type.STRING, enum: FIELD_TYPES },
        required: { type: Type.BOOLEAN },
        options: { type: Type.ARRAY, items: string },
      },
      required: ['key', 'label', 'type', 'required'],
    } } }, ['fields']),
  },
  {
    name: 'add_step', description: 'Append a step, or insert before beforeStepId. IDs are assigned automatically.',
    parameters: parameters({ ...stepProperties, beforeStepId: string }, ['type', 'label']),
  },
  {
    name: 'update_step', description: 'Change the supplied fields of an existing step. Use when null to clear a condition.',
    parameters: parameters({ stepId: string, ...stepProperties }, ['stepId']),
  },
  {
    name: 'remove_step', description: 'Remove a step and renumber remaining IDs.',
    parameters: parameters({ stepId: string }, ['stepId']),
  },
  {
    name: 'validate_workflow', description: 'Check the draft and return errors to repair.',
    parameters: parameters({}),
  },
  {
    name: 'publish_workflow', description: 'Set the workflow name and publish only if validation passes.',
    parameters: parameters({ name: string }, ['name']),
  },
];

export function createDraft() {
  return { name: '', fields: [], steps: [] };
}

function renumber(draft) {
  draft.steps.forEach((step, index) => { step.id = `s${index + 1}`; });
}

// Copy only step fields: tool-control arguments and caller-owned IDs must not enter the draft.
function stepChanges(args) {
  const changes = {};
  for (const key of Object.keys(stepProperties)) {
    if (Object.hasOwn(args, key)) changes[key] = structuredClone(args[key]);
  }
  return changes;
}

export function runTool(draft, name, args = {}) {
  if (!toolDeclarations.some(tool => tool.name === name)) return { ok: false, error: 'Unknown tool' };
  if (!args || typeof args !== 'object' || Array.isArray(args)) return { ok: false, error: 'Tool arguments must be an object' };
  switch (name) {
    case 'set_form_fields': {
      if (!Array.isArray(args.fields)) return { ok: false, error: 'fields must be an array' };
      draft.fields = structuredClone(args.fields);
      return { ok: true, count: draft.fields.length };
    }
    case 'add_step': {
      const index = args.beforeStepId === undefined ? draft.steps.length
        : draft.steps.findIndex(step => step.id === args.beforeStepId);
      if (index === -1) return { ok: false, error: `No step with id ${args.beforeStepId}` };
      const step = { ...stepChanges(args), when: args.when == null ? null : structuredClone(args.when) };
      draft.steps.splice(index, 0, step);
      renumber(draft);
      return { ok: true, stepId: step.id };
    }
    case 'update_step': {
      const step = draft.steps.find(item => item.id === args.stepId);
      if (!step) return { ok: false, error: `No step with id ${args.stepId}` };
      Object.assign(step, stepChanges(args));
      return { ok: true, stepId: step.id };
    }
    case 'remove_step': {
      const index = draft.steps.findIndex(step => step.id === args.stepId);
      if (index === -1) return { ok: false, error: `No step with id ${args.stepId}` };
      draft.steps.splice(index, 1);
      renumber(draft);
      return { ok: true, removed: args.stepId };
    }
    case 'validate_workflow':
      return validateWorkflow({ ...draft, name: draft.name || 'Untitled' });
    case 'publish_workflow': {
      if (typeof args.name !== 'string' || !args.name.trim()) {
        return { ok: false, errors: [{ path: 'name', message: 'Workflow needs a non-empty name.' }] };
      }
      draft.name = args.name;
      const result = validateWorkflow({ ...draft, name: draft.name || 'Untitled' });
      return result.ok ? { ok: true } : result;
    }
  }
}
