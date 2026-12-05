import { validateWorkflow } from '../validate.js';
import { buildWorkflow } from './builder.js';
import { mockSingleWorkflowStrict, mockWorkspaceDraft } from './mockFallback.js';
import { detectUnsupportedRoleWarnings, normalizeWorkflowName, planWorkspace } from './planner.js';

function isMockMode(deps) {
  if (typeof deps?.useMock === 'boolean') return deps.useMock;
  return process.env.USE_MOCK_AI === 'true' || (!deps?.generatePlan && !deps?.generateBuild && !process.env.GEMINI_API_KEY);
}

function getConcurrencyLimit() {
  const parsed = Number(process.env.WORKSPACE_BUILD_CONCURRENCY || 2);
  if (!Number.isInteger(parsed) || parsed < 1) return 2;
  return Math.min(3, parsed);
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

function makeRecorder(start, trace) {
  return (kind, title, detail, ok = null, extra = {}) => {
    trace.push({
      i: trace.length + 1,
      kind,
      title,
      detail,
      ok,
      ms: Date.now() - start,
      ...extra,
    });
  };
}

function checkDuplicateNames(items) {
  const counts = new Map();
  for (const item of items) {
    const key = normalizeWorkflowName(item.name) || item.name.toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const duplicates = [];
  for (const item of items) {
    const key = normalizeWorkflowName(item.name) || item.name.toLowerCase();
    if (counts.get(key) > 1 && !duplicates.includes(item.name)) {
      duplicates.push(item.name);
    }
  }
  return duplicates;
}

async function buildDraftItem({ tempId, name, description }, generateBuild, record) {
  record('workflow_start', `Generating ${name}`, 'Invoking workflow builder agent...', null, {
    workflowTempId: tempId,
    workflowName: name,
  });

  const built = await buildWorkflow(description, generateBuild, { allowMockFallback: false });
  if (!built?.workflow) {
    const errorMsg = built?.error || 'Workflow generation failed';
    record('error', `Failed ${name}`, errorMsg, false, { workflowTempId: tempId, workflowName: name });
    return {
      tempId,
      name,
      description,
      status: 'failed',
      source: 'error',
      error: errorMsg,
      warnings: [],
      validation: { ok: false, errors: [{ path: 'workflow', message: errorMsg }] },
      workflow: null,
      trace: built?.trace || [],
    };
  }

  const finalName = built.workflow.name?.trim() || name;
  const workflow = { ...built.workflow, name: finalName, description };
  const validation = validateWorkflow(workflow);
  record(
    'validate',
    `Validating ${finalName}`,
    validation.ok
      ? `Valid (${workflow.fields.length} fields, ${workflow.steps.length} steps)`
      : `${validation.errors.length} validation error(s)`,
    validation.ok,
    { workflowTempId: tempId, workflowName: finalName },
  );

  return {
    tempId,
    name: finalName,
    description,
    status: validation.ok ? 'ready' : 'failed',
    source: built.source,
    error: validation.ok ? null : validation.errors.map(e => e.message).join('; '),
    warnings: [],
    validation,
    workflow,
    trace: built.trace || [],
  };
}

export async function generateWorkspace({ prompt, mode = 'multi' }, deps = {}) {
  if (isMockMode(deps)) {
    return mockWorkspaceDraft({ prompt, mode });
  }

  const start = Date.now();
  const trace = [];
  const record = makeRecorder(start, trace);

  if (mode === 'single') {
    record('plan', 'Analysing workspace requirements', 'Preparing single-workflow workspace.');
    const item = await buildDraftItem({ tempId: 'd_1', name: 'Workflow', description: prompt }, deps.generateBuild, record);
    if (item.status !== 'ready') {
      record('error', 'Workspace generation failed', item.error || 'Could not generate workflow', false);
      return { ok: false, error: item.error || 'Could not generate workflow', trace };
    }
    const warnings = detectUnsupportedRoleWarnings(prompt);
    record('validate', 'Validating workspace', `${item.name}: valid (1 workflow)`, true);
    record('final', 'Workspace ready for review', `1 workflow ready (${item.workflow.fields.length} fields, ${item.workflow.steps.length} steps)`, true);
    return {
      ok: true,
      source: item.source,
      draft: {
        name: item.name,
        description: prompt.length > 180 ? `${prompt.slice(0, 177)}...` : prompt,
        prompt,
        mode: 'single',
        source: item.source,
        singleProcessDetected: false,
        limitExceeded: false,
        omittedProcesses: [],
        warnings,
        hasFailures: false,
        workflows: [item],
        trace,
      },
    };
  }

  record('plan', 'Analysing workspace requirements', 'Identifying workspace purpose, independent processes, and constraints.');
  const planFn = deps.planWorkspace || planWorkspace;
  const planned = await planFn(prompt, deps.generatePlan);
  if (!planned.ok) {
    record('error', 'Planning failed', planned.error, false);
    return { ok: false, error: planned.error, trace };
  }

  const plan = planned.plan;
  record(
    'plan',
    `Identified ${plan.workflows.length} independent process${plan.workflows.length === 1 ? '' : 'es'}`,
    plan.workflows.map(w => w.name).join(', '),
  );

  for (const warning of plan.warnings) {
    record('warning', 'Planning note', warning, null);
  }

  const items = await runWithConcurrency(
    plan.workflows,
    getConcurrencyLimit(),
    (wf, idx) => buildDraftItem({ tempId: `d_${idx + 1}`, name: wf.name, description: wf.description }, deps.generateBuild, record),
  );

  const warnings = [...plan.warnings];
  const duplicates = checkDuplicateNames(items);
  for (const dup of duplicates) {
    const msg = `Duplicate workflow name "${dup}" detected. Rename or remove one before publishing.`;
    if (!warnings.includes(msg)) warnings.push(msg);
  }

  const readyCount = items.filter(w => w.status === 'ready').length;
  const failedCount = items.length - readyCount;
  const hasFailures = failedCount > 0;
  const totalFields = items.reduce((sum, w) => sum + (w.workflow?.fields?.length || 0), 0);
  const totalSteps = items.reduce((sum, w) => sum + (w.workflow?.steps?.length || 0), 0);

  record(
    'validate',
    'Validating workspace',
    hasFailures
      ? `${readyCount} valid, ${failedCount} failed — retry or remove failed workflow before publishing`
      : `${plan.name}: ${readyCount} valid workflow${readyCount === 1 ? '' : 's'}`,
    !hasFailures,
  );
  record(
    'final',
    'Workspace ready for review',
    hasFailures
      ? `${readyCount} of ${items.length} workflows ready, ${failedCount} failed`
      : `${items.length} workflow${items.length === 1 ? '' : 's'} ready (${totalFields} fields, ${totalSteps} steps)`,
    !hasFailures,
  );

  return {
    ok: true,
    source: readyCount > 0 ? 'ai' : 'error',
    draft: {
      name: plan.name,
      description: plan.description,
      prompt,
      mode: 'multi',
      source: readyCount > 0 ? 'ai' : 'error',
      singleProcessDetected: plan.singleProcessDetected,
      limitExceeded: plan.limitExceeded,
      omittedProcesses: plan.omittedProcesses,
      warnings: [...new Set(warnings)],
      hasFailures,
      workflows: items,
      trace,
    },
  };
}

export async function regenerateDraftWorkflow({ name, description, existingNames = [] }, deps = {}) {
  if (isMockMode(deps)) {
    const result = mockSingleWorkflowStrict(description || name);
    if (!result.ok) return result;
    const wf = { ...result.workflow, name: name?.trim() || result.workflow.name };
    const validation = validateWorkflow(wf);
    const warnings = [...result.warnings];
    const norm = normalizeWorkflowName(wf.name);
    if (existingNames.some(other => (normalizeWorkflowName(other) || other.toLowerCase()) === norm)) {
      warnings.push(`A workflow named "${wf.name}" already exists in this workspace. Rename before publishing.`);
    }
    return {
      ok: true,
      status: validation.ok ? 'ready' : 'failed',
      workflow: wf,
      trace: result.trace,
      source: 'mock',
      error: validation.ok ? null : validation.errors.map(e => e.message).join('; '),
      validation,
      warnings,
    };
  }

  const built = await buildWorkflow(description, deps.generateBuild, { allowMockFallback: false });
  if (!built?.workflow) {
    return {
      ok: true,
      status: 'failed',
      workflow: null,
      trace: built?.trace || [],
      source: 'error',
      error: built?.error || 'Workflow regeneration failed',
      validation: { ok: false, errors: [{ path: 'workflow', message: built?.error || 'Workflow regeneration failed' }] },
      warnings: [],
    };
  }
  const wf = { ...built.workflow, name: name?.trim() || built.workflow.name, description };
  const validation = validateWorkflow(wf);
  const warnings = detectUnsupportedRoleWarnings(description);
  const norm = normalizeWorkflowName(wf.name);
  if (existingNames.some(other => (normalizeWorkflowName(other) || other.toLowerCase()) === norm)) {
    warnings.push(`A workflow named "${wf.name}" already exists in this workspace. Rename before publishing.`);
  }
  return {
    ok: true,
    status: validation.ok ? 'ready' : 'failed',
    workflow: wf,
    trace: built.trace || [],
    source: built.source,
    error: validation.ok ? null : validation.errors.map(e => e.message).join('; '),
    validation,
    warnings,
  };
}

export async function generateWorkspaceAddition({ workspace, existingWorkflows = [], prompt }, deps = {}) {
  const existingNames = existingWorkflows.map(w => w.name);
  const start = Date.now();
  const trace = [];
  const record = makeRecorder(start, trace);

  if (isMockMode(deps)) {
    const result = mockSingleWorkflowStrict(prompt);
    if (!result.ok) return result;
    const validation = validateWorkflow(result.workflow);
    const warnings = [...result.warnings];
    const norm = normalizeWorkflowName(result.workflow.name);
    if (existingNames.some(other => (normalizeWorkflowName(other) || other.toLowerCase()) === norm)) {
      warnings.push(`Workspace "${workspace.name}" already has a workflow named "${result.workflow.name}". Rename before adding.`);
    }
    record('plan', 'Analysing new workflow request', `Preparing addition for workspace "${workspace.name}".`);
    record('validate', `Validating ${result.workflow.name}`, `Valid (${result.workflow.fields.length} fields, ${result.workflow.steps.length} steps)`, validation.ok);
    record('final', 'Workflow ready to add', `${result.workflow.name} ready for review`, validation.ok);
    return {
      ok: true,
      workflow: result.workflow,
      validation,
      warnings,
      trace,
      workflowTrace: result.trace,
      source: 'mock',
    };
  }

  record('plan', 'Analysing new workflow request', `Generating workflow for workspace "${workspace.name}".`);
  const built = await buildWorkflow(prompt, deps.generateBuild, { allowMockFallback: false });
  if (!built?.workflow) {
    record('error', 'Workflow generation failed', built?.error || 'Could not generate workflow', false);
    return {
      ok: false,
      error: built?.error || 'Could not generate workflow',
      trace,
      workflowTrace: built?.trace || [],
    };
  }

  const workflow = { ...built.workflow, description: prompt };
  const validation = validateWorkflow(workflow);
  const warnings = detectUnsupportedRoleWarnings(prompt);
  const norm = normalizeWorkflowName(workflow.name);
  if (existingNames.some(other => (normalizeWorkflowName(other) || other.toLowerCase()) === norm)) {
    warnings.push(`Workspace "${workspace.name}" already has a workflow named "${workflow.name}". Rename before adding.`);
  }
  record(
    'validate',
    `Validating ${workflow.name}`,
    validation.ok
      ? `Valid (${workflow.fields.length} fields, ${workflow.steps.length} steps)`
      : `${validation.errors.length} validation error(s)`,
    validation.ok,
  );
  record('final', 'Workflow ready to add', `${workflow.name} (${workflow.fields.length} fields, ${workflow.steps.length} steps)`, validation.ok);

  return {
    ok: true,
    workflow,
    validation,
    warnings,
    trace,
    workflowTrace: built.trace || [],
    source: built.source,
  };
}
