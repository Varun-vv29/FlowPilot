// Offline fallbacks shared by the builder, editor, message writer, and workspace planner.
import fs from 'fs';
import { fileURLToPath } from 'url';
import { validateWorkflow } from '../validate.js';
import { detectUnsupportedRoleWarnings } from './planner.js';

// Reads a JSON file from the repo's mocks/ folder (fresh copy every time)
function readMock(name) {
  const file = fileURLToPath(new URL(`../../../mocks/${name}`, import.meta.url));
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Picks a recorded build by whole-word keyword (ARCHITECTURE.md → Fallback)
function pickMockName(description) {
  const text = description.toLowerCase();
  if (/\blab\b/.test(text)) return 'build_lab_booking.json';
  if (/\b(leave|od|on duty)\b/.test(text)) return 'build_od_request.json';
  if (/\b(event|club|fest|budget)\b/.test(text)) return 'build_event_permission.json';
  return 'build_lab_booking.json';
}

// Strict keyword matcher for workspace generation & additions in mock mode:
// Never silently substitutes an unrelated cached workflow for a custom prompt.
function pickStrictSingleMockEntry(description) {
  const text = description.toLowerCase();
  if (/\bvenues?\b/.test(text)) {
    const fest = readMock('workspace_college_fest.json');
    const venue = fest.workflows.find(item => item.workflow.name === 'Venue Booking');
    return { workflow: toDraftWorkflow(venue.workflow, description), trace: venue.trace, source: 'mock' };
  }
  if (/\bbudgets?\b/.test(text) && !/\bclub event permission\b/.test(text)) {
    const fest = readMock('workspace_college_fest.json');
    const budget = fest.workflows.find(item => item.workflow.name === 'Budget Approval');
    return { workflow: toDraftWorkflow(budget.workflow, description), trace: budget.trace, source: 'mock' };
  }
  if (/\bevent registration\b/.test(text)) {
    const fest = readMock('workspace_college_fest.json');
    const reg = fest.workflows.find(item => item.workflow.name === 'Event Registration');
    return { workflow: toDraftWorkflow(reg.workflow, description), trace: reg.trace, source: 'mock' };
  }
  if (/\blabs?\b/.test(text)) {
    const mock = readMock('build_lab_booking.json');
    return { workflow: toDraftWorkflow(mock.workflow, description), trace: mock.trace, source: 'mock' };
  }
  if (/\b(leaves?|od|on[- ]?duty)\b/.test(text)) {
    const mock = readMock('build_od_request.json');
    return { workflow: toDraftWorkflow(mock.workflow, description), trace: mock.trace, source: 'mock' };
  }
  if (/\b(events?|clubs?|fest(ival)?|budgets?)\b/.test(text)) {
    const mock = readMock('build_event_permission.json');
    return { workflow: toDraftWorkflow(mock.workflow, description), trace: mock.trace, source: 'mock' };
  }
  return null;
}

// Removes the store-owned keys so the route can save it as a new workflow
function toDraftWorkflow(workflow, description) {
  const { name, fields, steps } = structuredClone(workflow);
  return { name, description, fields, steps };
}

export function pickMock(description) {
  const mock = readMock(pickMockName(description));
  return { workflow: toDraftWorkflow(mock.workflow, description), trace: mock.trace, source: 'mock' };
}

export function unchangedEdit(workflow, instruction) {
  const description = `${workflow.description}\n\nEdit: ${instruction}`;
  const trace = [{ i: 1, kind: 'error', title: 'Live agent failed', detail: 'Live agent failed: stub, showing the workflow unchanged', ok: false, ms: 0 }];
  return { workflow: toDraftWorkflow(workflow, description), trace, source: 'mock' };
}

export function templateMessage({ workflow, submission, step, outcome }) {
  const firstTextField = workflow.fields.find((field) => field.type === 'text');
  const fullName = String(submission.data[firstTextField?.key] || 'there');
  const firstName = fullName.trim().split(/\s+/)[0] || 'there';
  const verb = outcome === 'rejected' ? 'rejected' : 'approved';
  return {
    text: `Hi ${firstName}, your ${workflow.name} has been ${verb}. Status: ${submission.statusLabel}.`,
    source: 'fallback',
  };
}

const UNSUPPORTED_MOCK_ERROR =
  'Mock mode only supports built-in sample prompts (College Fest Management, Academic Operations, Lab Booking, OD Request, Club Event Permission). Select a sample or configure GEMINI_API_KEY with USE_MOCK_AI=false for custom prompts.';

function buildMockTrace(workspaceName, items) {
  const trace = [];
  let ms = 120;
  const push = (kind, title, detail, ok = null, extra = {}) => {
    trace.push({ i: trace.length + 1, kind, title, detail, ok, ms, ...extra });
    ms += 180;
  };
  push('plan', 'Analysing workspace requirements', 'Evaluating prompt against built-in workspace sample scenarios (mock mode).');
  push('plan', `Identified ${items.length} independent process${items.length === 1 ? '' : 'es'}`, items.map(item => item.name).join(', '));
  for (const item of items) {
    push('workflow_start', `Generating ${item.name}`, `Loaded cached mock workflow for ${item.name}`, null, { workflowTempId: item.tempId, workflowName: item.name });
    push('validate', `Validating ${item.name}`, `Valid (${item.workflow.fields.length} fields, ${item.workflow.steps.length} steps)`, true, { workflowTempId: item.tempId, workflowName: item.name });
  }
  push('validate', 'Validating workspace', `${workspaceName}: ${items.length} valid workflow${items.length === 1 ? '' : 's'}`, true);
  push('final', 'Workspace ready for review', `${items.length} workflow${items.length === 1 ? '' : 's'} ready (mock mode)`, true);
  return trace;
}

export function mockSingleWorkflowStrict(prompt) {
  const matched = pickStrictSingleMockEntry(prompt);
  if (!matched) {
    return { ok: false, unsupported: true, error: UNSUPPORTED_MOCK_ERROR };
  }
  const validation = validateWorkflow(matched.workflow);
  const warnings = detectUnsupportedRoleWarnings(prompt);
  return {
    ok: true,
    workflow: matched.workflow,
    trace: matched.trace,
    source: 'mock',
    validation,
    warnings,
  };
}

export function mockWorkspaceDraft({ prompt, mode = 'multi' }) {
  const text = prompt.toLowerCase();
  const warnings = detectUnsupportedRoleWarnings(prompt);

  if (mode === 'single') {
    const matched = pickStrictSingleMockEntry(prompt);
    if (!matched) return { ok: false, unsupported: true, error: UNSUPPORTED_MOCK_ERROR };
    const validation = validateWorkflow(matched.workflow);
    const item = {
      tempId: 'd_1',
      name: matched.workflow.name,
      description: prompt,
      status: validation.ok ? 'ready' : 'failed',
      source: 'mock',
      error: null,
      warnings: [],
      validation,
      workflow: matched.workflow,
      trace: matched.trace,
    };
    return {
      ok: true,
      source: 'mock',
      draft: {
        name: matched.workflow.name,
        description: prompt,
        prompt,
        mode: 'single',
        source: 'mock',
        singleProcessDetected: false,
        limitExceeded: false,
        omittedProcesses: [],
        warnings,
        hasFailures: !validation.ok,
        workflows: [item],
        trace: buildMockTrace(matched.workflow.name, [item]),
      },
    };
  }

  const isFest = /\bfest(ival)?\b/.test(text)
    && (/\bevents?\b/.test(text) || /\bbudgets?\b/.test(text))
    && (/\bvenues?\b/.test(text) || /\bon[- ]?duty\b/.test(text) || /\bvolunteers?\b/.test(text));
  if (isFest) {
    const fest = readMock('workspace_college_fest.json');
    const items = fest.workflows.map((entry, idx) => {
      const wf = structuredClone(entry.workflow);
      return {
        tempId: `d_${idx + 1}`,
        name: wf.name,
        description: wf.description,
        status: 'ready',
        source: 'mock',
        error: null,
        warnings: [],
        validation: validateWorkflow(wf),
        workflow: wf,
        trace: structuredClone(entry.trace),
      };
    });
    return {
      ok: true,
      source: 'mock',
      draft: {
        name: fest.name,
        description: fest.description,
        prompt,
        mode: 'multi',
        source: 'mock',
        singleProcessDetected: false,
        limitExceeded: false,
        omittedProcesses: [],
        warnings,
        hasFailures: false,
        workflows: items,
        trace: buildMockTrace(fest.name, items),
      },
    };
  }

  const isAcademic = (/\bacademic\b/.test(text) || /\bdepartment\b/.test(text))
    && /\blabs?\b/.test(text)
    && /\b(leaves?|od|on[- ]?duty)\b/.test(text);
  if (isAcademic) {
    const acad = readMock('workspace_academic_ops.json');
    const items = acad.workflows.map((entry, idx) => {
      const mock = readMock(entry.mockFile);
      const wf = { ...toDraftWorkflow(mock.workflow, entry.description), name: entry.name };
      return {
        tempId: `d_${idx + 1}`,
        name: wf.name,
        description: wf.description,
        status: 'ready',
        source: 'mock',
        error: null,
        warnings: [],
        validation: validateWorkflow(wf),
        workflow: wf,
        trace: structuredClone(mock.trace),
      };
    });
    return {
      ok: true,
      source: 'mock',
      draft: {
        name: acad.name,
        description: acad.description,
        prompt,
        mode: 'multi',
        source: 'mock',
        singleProcessDetected: false,
        limitExceeded: false,
        omittedProcesses: [],
        warnings,
        hasFailures: false,
        workflows: items,
        trace: buildMockTrace(acad.name, items),
      },
    };
  }

  // Single-process prompt submitted in multi-workflow mode -> detect and suggest Single Workflow mode.
  const singleMatch = pickStrictSingleMockEntry(prompt);
  if (singleMatch) {
    const validation = validateWorkflow(singleMatch.workflow);
    const item = {
      tempId: 'd_1',
      name: singleMatch.workflow.name,
      description: prompt,
      status: validation.ok ? 'ready' : 'failed',
      source: 'mock',
      error: null,
      warnings: [],
      validation,
      workflow: singleMatch.workflow,
      trace: singleMatch.trace,
    };
    return {
      ok: true,
      source: 'mock',
      draft: {
        name: singleMatch.workflow.name,
        description: prompt,
        prompt,
        mode: 'multi',
        source: 'mock',
        singleProcessDetected: true,
        limitExceeded: false,
        omittedProcesses: [],
        warnings: [
          ...warnings,
          `Only one independent process ("${singleMatch.workflow.name}") was detected. You can continue in Single Workflow mode or publish this single-workflow workspace.`,
        ],
        hasFailures: !validation.ok,
        workflows: [item],
        trace: buildMockTrace(singleMatch.workflow.name, [item]),
      },
    };
  }

  return { ok: false, unsupported: true, error: UNSUPPORTED_MOCK_ERROR };
}
