// End-to-end automated & interactive CLI test runner for Campus FlowPilot.
// Zero external dependencies (Node 20+ built-ins only). Owner: C.
import fs from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const RENDER_URL = 'https://flowpilot-eyfg.onrender.com';
const DEFAULT_SUITE = fileURLToPath(new URL('./flow-scenarios.json', import.meta.url));

function printHelp() {
  console.log(`Usage: node backend/scripts/test-flow.js [options]

Modes:
  (no flags, TTY)          Interactive walkthrough (build -> submit -> approve/reject)
  --suite [path]           Run multi-scenario JSON suite (default: backend/scripts/flow-scenarios.json)
  --auto                   Run one non-interactive E2E flow (builds sample or --prompt, submits, approves all)

Target & Selection:
  --url <baseUrl>          Target server URL (default: FLOWPILOT_URL or http://localhost:3001)
  --render                 Target deployed Render URL (${RENDER_URL})
  --only <text>            Filter --suite scenarios by name substring
  --prompt <text>          Build a workflow from a custom description
  --sample <id>            Build a workflow from /api/samples (lab_booking, od_request, event_permission)
  --workflow-id <id>       Use an existing workflow ID (e.g. wf_lab_booking) instead of building
  --edit <instruction>     Call POST /api/workflows/:id/edit before submitting (skips cleanly on 404)
  --require-edit           Fail if POST /api/workflows/:id/edit returns 404

Submission & Decisions:
  --data <json>            JSON form data object for POST /api/workflows/:id/submissions
  --auto-mode <mode>       trigger (default, satisfies numeric >/>= conditions) or skip
  --decisions <list>       Comma-separated decisions: e.g. approve,reject (or approve-all)
  --approve-all            Approve every pending approval step until completion

Assertions & Output:
  --expect-source <src>    Assert build source is "ai" or "mock"
  --expect-status <status> Assert final submission status (completed, rejected, pending_approval)
  --expect-label <text>    Assert final statusLabel
  --expect-skipped <ids>   Comma-separated step IDs expected to be skipped (e.g. s2)
  --timeout-ms <ms>        Override per-request HTTP timeout (default: 45000 build/edit, 15000 other)
  --json                   Emit compact JSON test report (recommended for coding agents)
  --help, -h               Show this help`);
}

function parseArgs(argv) {
  const opts = {
    url: process.env.FLOWPILOT_URL || 'http://localhost:3001',
    suite: null,
    only: null,
    prompt: null,
    sample: null,
    workflowId: null,
    edit: null,
    requireEdit: false,
    data: null,
    auto: false,
    autoMode: 'trigger',
    decisions: null,
    approveAll: false,
    expectSource: null,
    expectStatus: null,
    expectLabel: null,
    expectSkipped: [],
    timeoutMs: null,
    json: false,
    help: false,
  };

  const nextVal = (i, flag) => {
    if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
      throw Object.assign(new Error(`Missing value for ${flag}`), { exitCode: 2 });
    }
    return argv[i + 1];
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--render') opts.url = RENDER_URL;
    else if (arg === '--auto') opts.auto = true;
    else if (arg === '--approve-all') opts.approveAll = true;
    else if (arg === '--require-edit') opts.requireEdit = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--suite') {
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) { opts.suite = next; i++; }
      else opts.suite = DEFAULT_SUITE;
    } else if (arg.startsWith('--suite=')) opts.suite = arg.slice(8) || DEFAULT_SUITE;
    else if (arg === '--url') { opts.url = nextVal(i, arg); i++; }
    else if (arg.startsWith('--url=')) opts.url = arg.slice(6);
    else if (arg === '--only') { opts.only = nextVal(i, arg); i++; }
    else if (arg === '--prompt') { opts.prompt = nextVal(i, arg); i++; }
    else if (arg === '--sample') { opts.sample = nextVal(i, arg); i++; }
    else if (arg === '--workflow-id') { opts.workflowId = nextVal(i, arg); i++; }
    else if (arg === '--edit') { opts.edit = nextVal(i, arg); i++; }
    else if (arg === '--data') { opts.data = JSON.parse(nextVal(i, arg)); i++; }
    else if (arg === '--auto-mode') { opts.autoMode = nextVal(i, arg); i++; }
    else if (arg === '--decisions') {
      const raw = nextVal(i, arg);
      if (raw === 'approve-all') opts.approveAll = true;
      else opts.decisions = raw.split(',').map(s => s.trim()).filter(Boolean);
      i++;
    } else if (arg === '--expect-source') { opts.expectSource = nextVal(i, arg); i++; }
    else if (arg === '--expect-status') { opts.expectStatus = nextVal(i, arg); i++; }
    else if (arg === '--expect-label') { opts.expectLabel = nextVal(i, arg); i++; }
    else if (arg === '--expect-skipped') {
      opts.expectSkipped = nextVal(i, arg).split(',').map(s => s.trim()).filter(Boolean);
      i++;
    } else if (arg === '--timeout-ms') {
      opts.timeoutMs = Number(nextVal(i, arg));
      if (!Number.isFinite(opts.timeoutMs) || opts.timeoutMs <= 0) {
        throw Object.assign(new Error('--timeout-ms must be a positive number'), { exitCode: 2 });
      }
      i++;
    } else {
      throw Object.assign(new Error(`Unknown option: ${arg}`), { exitCode: 2 });
    }
  }
  return opts;
}

// The README demo accounts (server needs DEMO_ACCOUNTS_ENABLED=true). Override a password with
// FLOWPILOT_<ROLE>_PASSWORD if a deployment uses different ones.
const DEMO_ACCOUNTS = {
  STUDENT: ['student.demo', 'Campus-Fern-27'],
  FACULTY: ['faculty.demo', 'Lecture-Maple-48'],
  HOD: ['hod.demo', 'Dept-Cedar-63'],
  PRINCIPAL: ['principal.demo', 'Hall-Aster-85'],
  ADMIN: ['admin.demo', 'Office-Birch-94'],
};

// api(method, path, body, timeout, as): `as` is the demo role whose session is used (default ADMIN,
// who may build and see every request); null sends no cookie. Each role signs in once.
function createClient(baseUrl, overrideTimeoutMs) {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cookies = {};

  async function signIn(role) {
    const [username, defaultPassword] = DEMO_ACCOUNTS[role];
    const password = process.env[`FLOWPILOT_${role}_PASSWORD`] || defaultPassword;
    const res = await fetch(`${cleanBase}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) {
      const err = new Error(`Sign-in as ${username} failed (${res.status}). Is DEMO_ACCOUNTS_ENABLED=true on the server?`);
      err.exitCode = 2;
      throw err;
    }
    return res.headers.get('set-cookie').split(';')[0];
  }

  return async function api(method, apiPath, body, defaultTimeout = 15000, as = 'ADMIN') {
    const msTimeout = overrideTimeoutMs || defaultTimeout;
    if (as && !cookies[as]) cookies[as] = await signIn(as);
    const start = Date.now();
    const headers = body !== undefined ? { 'Content-Type': 'application/json' } : {};
    if (as) headers.Cookie = cookies[as];
    const init = {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(msTimeout),
    };
    let response;
    try {
      response = await fetch(`${cleanBase}/api${apiPath}`, init);
    } catch (error) {
      const err = new Error(`${method} ${cleanBase}/api${apiPath} failed: ${error.message}`);
      err.exitCode = 2;
      throw err;
    }
    const text = await response.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = { raw: text }; }
    return { ok: response.ok, status: response.status, body: parsed, ms: Date.now() - start };
  };
}

// Builds valid sample values from workflow.fields while respecting numeric step conditions.
function generateFormData(workflow, mode = 'trigger', overrides = {}) {
  const conditionsByField = new Map();
  for (const step of workflow.steps || []) {
    if (!step.when?.field) continue;
    const list = conditionsByField.get(step.when.field) || [];
    list.push(step.when);
    conditionsByField.set(step.when.field, list);
  }

  const data = {};
  for (const field of workflow.fields || []) {
    if (Object.hasOwn(overrides, field.key)) {
      if (overrides[field.key] !== undefined && overrides[field.key] !== null) {
        data[field.key] = overrides[field.key];
      }
      continue;
    }
    const conds = conditionsByField.get(field.key) || [];
    if (field.type === 'number') {
      const c = conds[0];
      if (c) {
        const val = Number(c.value) || 0;
        const stepDelta = val >= 100 ? Math.max(100, Math.round(val * 0.2)) : 1;
        if (mode === 'skip') {
          if (c.op === '>' || c.op === '>=') data[field.key] = c.op === '>' ? Math.max(0, val) : Math.max(0, val - stepDelta);
          else if (c.op === '<' || c.op === '<=') data[field.key] = val + stepDelta;
          else data[field.key] = val + 1;
        } else {
          if (c.op === '>' || c.op === '>=') data[field.key] = val + stepDelta;
          else if (c.op === '<' || c.op === '<=') data[field.key] = Math.max(0, val - stepDelta);
          else data[field.key] = val;
        }
      } else {
        data[field.key] = 2;
      }
    } else if (field.type === 'select') {
      const eq = conds.find(c => c.op === '==' && field.options?.includes(String(c.value)));
      data[field.key] = mode !== 'skip' && eq ? String(eq.value) : (field.options?.[0] ?? 'Option 1');
    } else if (field.type === 'email') {
      data[field.key] = 'ananya@rvce.edu.in';
    } else if (field.type === 'date') {
      data[field.key] = field.key.includes('to') ? '2026-12-11' : '2026-12-09';
    } else if (field.type === 'textarea') {
      data[field.key] = 'Automated end-to-end verification run';
    } else {
      const k = field.key.toLowerCase();
      if (k.includes('name') && k.includes('club')) data[field.key] = 'Coding Club';
      else if (k.includes('name') && k.includes('event')) data[field.key] = 'Hackathon 2026';
      else if (k.includes('title')) data[field.key] = 'Tech Symposium';
      else if (k.includes('name') || k.includes('organiser') || k.includes('requester')) data[field.key] = 'Ananya Rao';
      else if (k.includes('usn') || k.includes('roll')) data[field.key] = '1RV22CS001';
      else if (k.includes('lab') || k.includes('venue') || k.includes('room')) data[field.key] = 'AI/ML Lab';
      else data[field.key] = 'Test entry';
    }
  }
  return data;
}

function logPretty(enabled, ...args) {
  if (enabled) console.log(...args);
}

function printTrace(trace, source, ms, verbose) {
  if (!verbose) return;
  console.log(`\nTrace (${source}, ${ms} ms):`);
  for (const item of trace || []) {
    const tag = item.kind === 'tool_result' ? (item.ok ? '[OK]' : '[ERR]') : `[${item.kind}]`;
    const detail = typeof item.detail === 'string' ? item.detail : JSON.stringify(item.detail);
    const shortDetail = detail.length > 120 ? `${detail.slice(0, 117)}...` : detail;
    console.log(`  ${item.i}. ${tag} ${item.title}: ${shortDetail} (${item.ms}ms)`);
  }
}

function printWorkflow(wf, verbose) {
  if (!verbose) return;
  console.log(`\nWorkflow ${wf.id}: ${wf.name}`);
  console.log(`  Fields (${wf.fields.length}): ${wf.fields.map(f => `${f.key}:${f.type}${f.required ? '*' : ''}`).join(', ')}`);
  console.log('  Steps:');
  for (const s of wf.steps) {
    const target = s.approverRole ? `approver=${s.approverRole}` : s.status ? `status=${s.status}` : `to=${s.to}`;
    const cond = s.when ? ` when(${s.when.field} ${s.when.op} ${s.when.value})` : '';
    console.log(`    ${s.id} [${s.type}] ${s.label} (${target})${cond}`);
  }
}

function printSubmission(sub, verbose) {
  if (!verbose) return;
  console.log(`\n  Submission ${sub.id}: status=${sub.status} (${sub.statusLabel})`);
  for (const row of sub.timeline || []) {
    const by = row.by ? ` by ${row.by}` : '';
    const comment = row.comment ? ` — "${row.comment}"` : '';
    console.log(`    - ${row.stepId} ${row.label}: ${row.result}${by}${comment}`);
  }
  if (sub.message) {
    console.log(`  Message (${sub.message.source}): "${sub.message.text}"`);
  }
}

async function resolveWorkflow(api, spec, rl, verbose) {
  if (spec.workflowId) {
    const res = await api('GET', `/workflows/${encodeURIComponent(spec.workflowId)}`);
    if (!res.ok) throw new Error(`GET /workflows/${spec.workflowId} failed (${res.status}): ${JSON.stringify(res.body)}`);
    printWorkflow(res.body.workflow, verbose);
    return { workflow: res.body.workflow, source: 'seed', buildMs: res.ms, trace: [] };
  }

  let description = spec.prompt;
  if (!description && spec.sample) {
    const res = await api('GET', '/samples');
    if (!res.ok) throw new Error(`GET /samples failed (${res.status})`);
    const match = (res.body.samples || []).find(s => s.id === spec.sample);
    if (!match) throw new Error(`Sample "${spec.sample}" not found in /api/samples`);
    description = match.description;
  }

  if (!description && rl) {
    const res = await api('GET', '/samples');
    const samples = res.ok ? (res.body.samples || []) : [];
    console.log('\nChoose a sample or enter your own process description:');
    samples.forEach((s, idx) => console.log(`  [${idx + 1}] ${s.label}: ${s.description}`));
    const answer = (await rl.question('\nPrompt (or 1-' + samples.length + '): ')).trim();
    const num = Number(answer);
    if (Number.isInteger(num) && num >= 1 && num <= samples.length) {
      description = samples[num - 1].description;
    } else {
      description = answer;
    }
  }

  if (!description) throw new Error('A workflow prompt, sample, or workflowId is required');
  logPretty(verbose, `\nBuilding workflow: "${description.slice(0, 90)}${description.length > 90 ? '...' : ''}"`);
  const res = await api('POST', '/workflows/build', { description }, 45000);
  if (!res.ok) throw new Error(`POST /workflows/build failed (${res.status}): ${JSON.stringify(res.body)}`);
  if (spec.expectSource && res.body.source !== spec.expectSource) {
    throw new Error(`Expected build source "${spec.expectSource}", got "${res.body.source}"`);
  }
  printTrace(res.body.trace, res.body.source, res.ms, verbose);
  printWorkflow(res.body.workflow, verbose);
  return { workflow: res.body.workflow, source: res.body.source, buildMs: res.ms, trace: res.body.trace };
}

async function tryEditWorkflow(api, workflow, instruction, requireEdit, verbose) {
  if (!instruction) return { workflow, editStatus: 'none' };
  logPretty(verbose, `\nEditing workflow ${workflow.id}: "${instruction}"`);
  const res = await api('POST', `/workflows/${encodeURIComponent(workflow.id)}/edit`, { instruction }, 45000);
  if (res.status === 404) {
    const note = 'Route 11 (POST /api/workflows/:id/edit) is not present on this server yet';
    if (requireEdit) throw new Error(note);
    logPretty(verbose, `  [SKIP] ${note}`);
    return { workflow, editStatus: 'skipped_404', note };
  }
  if (!res.ok) throw new Error(`POST /workflows/${workflow.id}/edit failed (${res.status}): ${JSON.stringify(res.body)}`);
  if (res.body.workflow.id === workflow.id) throw new Error('Edited workflow must be saved with a new ID');
  printTrace(res.body.trace, res.body.source, res.ms, verbose);
  printWorkflow(res.body.workflow, verbose);
  return { workflow: res.body.workflow, editStatus: 'ok', editSource: res.body.source, editMs: res.ms };
}

async function promptFormData(rl, workflow) {
  console.log('\nFill submission form (press Enter to omit optional fields):');
  const data = {};
  for (const field of workflow.fields) {
    const reqTag = field.required ? '*' : 'optional';
    if (field.type === 'select' && field.options?.length) {
      const choices = field.options.map((o, idx) => `${idx + 1}=${o}`).join(', ');
      const raw = (await rl.question(`  ${field.label} [${field.key}, select (${reqTag}): ${choices}]: `)).trim();
      if (!raw) continue;
      const idx = Number(raw);
      data[field.key] = Number.isInteger(idx) && idx >= 1 && idx <= field.options.length ? field.options[idx - 1] : raw;
    } else {
      const raw = (await rl.question(`  ${field.label} [${field.key}, ${field.type}, ${reqTag}]: `)).trim();
      if (!raw) continue;
      data[field.key] = field.type === 'number' ? Number(raw) : raw;
    }
  }
  return data;
}

function assertSubmissionExpectations(sub, expect = {}) {
  if (expect.status && sub.status !== expect.status) {
    throw new Error(`Expected submission status "${expect.status}", got "${sub.status}" (${sub.statusLabel})`);
  }
  if (expect.statusLabel && sub.statusLabel !== expect.statusLabel) {
    throw new Error(`Expected statusLabel "${expect.statusLabel}", got "${sub.statusLabel}"`);
  }
  for (const stepId of expect.skippedSteps || []) {
    const entry = (sub.timeline || []).find(row => row.stepId === stepId);
    if (!entry || entry.result !== 'skipped') {
      throw new Error(`Expected step "${stepId}" to be skipped, got ${entry ? entry.result : 'missing'}`);
    }
  }
  if (expect.messageNonEmpty && !sub.message?.text?.trim()) {
    throw new Error('Expected non-empty final notification message');
  }
  if (expect.messageSource && sub.message?.source !== expect.messageSource) {
    throw new Error(`Expected message.source "${expect.messageSource}", got "${sub.message?.source}"`);
  }
}

async function runSubmissionCase(api, workflow, subCase, rl, verbose) {
  const expect = subCase.expect || {};
  let data = subCase.data;
  if (!data || subCase.autoData) {
    data = generateFormData(workflow, subCase.autoData || 'trigger', subCase.data || {});
  }

  // Requests are filed by the student account; reviewers then act with their own sessions
  let res = await api('POST', `/workflows/${encodeURIComponent(workflow.id)}/submissions`, { data }, undefined, 'STUDENT');
  if (rl && !res.ok && res.status === 400 && !expect.httpStatus) {
    console.log(`  Validation rejected (${res.status}): ${res.body?.error} [${(res.body?.fields || []).join(', ')}]`);
    data = await promptFormData(rl, workflow);
    res = await api('POST', `/workflows/${encodeURIComponent(workflow.id)}/submissions`, { data }, undefined, 'STUDENT');
  }

  const expectedHttp = expect.httpStatus ?? 201;
  if (res.status !== expectedHttp) {
    throw new Error(`Submission "${subCase.name || 'run'}": expected HTTP ${expectedHttp}, got ${res.status} (${JSON.stringify(res.body)})`);
  }

  if (expectedHttp >= 400) {
    if (expect.errorIncludes && !String(res.body?.error || '').includes(expect.errorIncludes)) {
      throw new Error(`Expected error including "${expect.errorIncludes}", got "${res.body?.error}"`);
    }
    for (const f of expect.errorFieldsIncludes || []) {
      if (!(res.body?.fields || []).includes(f)) {
        throw new Error(`Expected error.fields to include "${f}", got ${JSON.stringify(res.body?.fields)}`);
      }
    }
    logPretty(verbose, `\n  [PASS] Negative check "${subCase.name}": HTTP ${res.status} (${res.body?.error})`);
    return { name: subCase.name, ok: true, httpStatus: res.status, error: res.body?.error };
  }

  let sub = res.body.submission;
  logPretty(verbose, `\n  Created submission ${sub.id}: ${sub.status} (${sub.statusLabel})`);

  const scriptedDecisions = Array.isArray(subCase.decisions) ? [...subCase.decisions] : null;
  let stepGuard = 0;

  while (stepGuard++ < 15) {
    if (scriptedDecisions) {
      if (scriptedDecisions.length === 0) break;
      const next = scriptedDecisions.shift();
      const role = next.role || sub.waitingForRole;
      if (!next.expectHttpStatus && !next.veto) {
        const inbox = await api('GET', '/approvals', undefined, undefined, role);
        if (!inbox.ok) throw new Error(`GET /approvals as ${role} failed (${inbox.status})`);
        if (!inbox.body.submissions?.some(item => item.id === sub.id)) {
          throw new Error(`Submission ${sub.id} missing from ${role} inbox`);
        }
      }
      // { "veto": true } = Admin rejects the request (pending or completed) via /veto
      const decRes = next.veto
        ? await api('POST', `/submissions/${encodeURIComponent(sub.id)}/veto`, {
          ...(next.comment !== undefined ? { comment: next.comment } : {}),
        }, undefined, role)
        : await api('POST', `/submissions/${encodeURIComponent(sub.id)}/decision`, {
          decision: next.decision,
          stepId: next.stepId || sub.currentStepId || 's1',
          ...(next.comment !== undefined ? { comment: next.comment } : {}),
        }, undefined, role);
      const expectedDecStatus = next.expectHttpStatus ?? 200;
      if (decRes.status !== expectedDecStatus) {
        throw new Error(`Decision by ${role} expected HTTP ${expectedDecStatus}, got ${decRes.status}: ${JSON.stringify(decRes.body)}`);
      }
      if (decRes.ok) sub = decRes.body.submission;
      continue;
    }

    if (sub.status !== 'pending_approval') break;

    const role = sub.waitingForRole;
    const inbox = await api('GET', '/approvals', undefined, undefined, role);
    if (!inbox.ok) throw new Error(`GET /approvals as ${role} failed (${inbox.status})`);
    if (!inbox.body.submissions?.some(item => item.id === sub.id)) {
      throw new Error(`Submission ${sub.id} missing from ${role} inbox`);
    }

    let decision = 'approve';
    let comment = 'Approved via FlowPilot CLI';
    if (rl && !subCase.approveAll) {
      const ans = (await rl.question(`\n  Waiting for ${role} (${sub.currentStepId}). Decision [approve/reject] (default approve): `)).trim().toLowerCase();
      decision = ans === 'reject' || ans === 'r' ? 'reject' : 'approve';
      const rawComment = (await rl.question('  Comment (optional, Enter to skip): ')).trim();
      comment = rawComment || undefined;
    }

    const decRes = await api('POST', `/submissions/${encodeURIComponent(sub.id)}/decision`, {
      decision,
      stepId: sub.currentStepId,
      ...(comment !== undefined ? { comment } : {}),
    }, undefined, role);
    if (!decRes.ok) throw new Error(`Decision failed (${decRes.status}): ${JSON.stringify(decRes.body)}`);
    sub = decRes.body.submission;
  }

  const fetched = await api('GET', `/submissions/${encodeURIComponent(sub.id)}`);
  if (!fetched.ok) throw new Error(`GET /submissions/${sub.id} failed (${fetched.status})`);
  sub = fetched.body.submission;

  printSubmission(sub, verbose);
  assertSubmissionExpectations(sub, expect);
  logPretty(verbose, `  [PASS] ${subCase.name || sub.id}`);

  return {
    name: subCase.name || sub.id,
    ok: true,
    submissionId: sub.id,
    status: sub.status,
    statusLabel: sub.statusLabel,
    message: sub.message,
  };
}

async function runSuite(api, opts) {
  const raw = fs.readFileSync(opts.suite, 'utf8');
  const parsed = JSON.parse(raw);
  let scenarios = parsed.scenarios || [];
  if (opts.only) {
    const q = opts.only.toLowerCase();
    scenarios = scenarios.filter(s => s.name.toLowerCase().includes(q));
  }
  if (!scenarios.length) throw Object.assign(new Error('No matching scenarios found in suite'), { exitCode: 2 });

  const verbose = !opts.json;
  const health = await api('GET', '/health', undefined, undefined, null);
  if (!health.ok) throw Object.assign(new Error(`Health check failed (${health.status})`), { exitCode: 2 });
  logPretty(verbose, `Connected to ${opts.url} (mockAi=${health.body.mockAi})`);

  const results = [];
  let passed = 0;
  let failed = 0;

  for (const scenario of scenarios) {
    logPretty(verbose, `\n=== Scenario: ${scenario.name} ===`);
    const entry = { name: scenario.name, ok: false, workflowId: null, editStatus: 'none', runs: [] };
    try {
      const built = await resolveWorkflow(api, { ...scenario, expectSource: opts.expectSource || scenario.expectSource }, null, verbose);
      let workflow = built.workflow;
      entry.source = built.source;
      entry.buildMs = built.buildMs;
      if (scenario.edit) {
        const edited = await tryEditWorkflow(api, workflow, scenario.edit, opts.requireEdit, verbose);
        workflow = edited.workflow;
        entry.editStatus = edited.editStatus;
      }
      entry.workflowId = workflow.id;

      for (const subCase of scenario.submissions || []) {
        try {
          const runRes = await runSubmissionCase(api, workflow, subCase, null, verbose);
          entry.runs.push(runRes);
          passed++;
        } catch (err) {
          failed++;
          entry.runs.push({ name: subCase.name, ok: false, error: err.message });
          logPretty(verbose, `  [FAIL] ${subCase.name}: ${err.message}`);
        }
      }
      entry.ok = entry.runs.every(r => r.ok);
    } catch (err) {
      failed++;
      entry.error = err.message;
      logPretty(verbose, `  [FAIL] Scenario setup failed: ${err.message}`);
    }
    results.push(entry);
  }

  const report = { ok: failed === 0, url: opts.url, mockAi: health.body.mockAi, passed, failed, scenarios: results };
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`\nSuite summary: ${passed} passed, ${failed} failed across ${results.length} scenario(s).`);
  }
  process.exitCode = report.ok ? 0 : 1;
}

async function runSingle(api, opts) {
  const verbose = !opts.json;
  const isInteractive = !opts.auto && !opts.prompt && !opts.sample && !opts.workflowId && !opts.data && !opts.decisions && !opts.approveAll;
  if (isInteractive && !process.stdin.isTTY) {
    throw Object.assign(
      new Error('Non-TTY stdin without flags: pass --suite, --auto, --prompt, --sample, or --workflow-id (or --help).'),
      { exitCode: 2 },
    );
  }

  const health = await api('GET', '/health', undefined, undefined, null);
  if (!health.ok) throw Object.assign(new Error(`Health check failed (${health.status})`), { exitCode: 2 });
  logPretty(verbose, `Connected to ${opts.url} (mockAi=${health.body.mockAi})`);

  const rl = isInteractive || (!opts.auto && !opts.data && process.stdin.isTTY && !opts.decisions && !opts.approveAll)
    ? createInterface({ input: process.stdin, output: process.stdout })
    : null;

  try {
    const spec = {
      prompt: opts.prompt,
      sample: opts.sample || (opts.auto && !opts.prompt && !opts.workflowId ? 'lab_booking' : null),
      workflowId: opts.workflowId,
      expectSource: opts.expectSource,
    };
    const built = await resolveWorkflow(api, spec, rl, verbose);
    let workflow = built.workflow;

    let editStatus = 'none';
    if (opts.edit) {
      const edited = await tryEditWorkflow(api, workflow, opts.edit, opts.requireEdit, verbose);
      workflow = edited.workflow;
      editStatus = edited.editStatus;
    } else if (rl && isInteractive) {
      const editInstr = (await rl.question('\nOptional edit instruction before submitting (Enter to skip): ')).trim();
      if (editInstr) {
        const edited = await tryEditWorkflow(api, workflow, editInstr, opts.requireEdit, verbose);
        workflow = edited.workflow;
        editStatus = edited.editStatus;
      }
    }

    const runs = [];
    let keepGoing = true;
    while (keepGoing) {
      const data = opts.data || (rl ? await promptFormData(rl, workflow) : null);
      const decisions = opts.decisions
        ? opts.decisions.map(d => ({ decision: d }))
        : null;
      const subCase = {
        name: 'CLI run',
        data,
        autoData: !data ? opts.autoMode : null,
        decisions,
        approveAll: opts.approveAll || opts.auto,
        expect: {
          status: opts.expectStatus,
          statusLabel: opts.expectLabel,
          skippedSteps: opts.expectSkipped,
        },
      };
      const runResult = await runSubmissionCase(api, workflow, subCase, rl, verbose);
      runs.push(runResult);

      if (rl && isInteractive) {
        const again = (await rl.question('\nRun another submission on this workflow? [y/N]: ')).trim().toLowerCase();
        keepGoing = again === 'y' || again === 'yes';
      } else {
        keepGoing = false;
      }
    }

    const report = {
      ok: true,
      url: opts.url,
      mockAi: health.body.mockAi,
      workflowId: workflow.id,
      source: built.source,
      editStatus,
      runs,
    };
    if (opts.json) console.log(JSON.stringify(report, null, 2));
  } finally {
    rl?.close();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { printHelp(); return; }
  const api = createClient(opts.url, opts.timeoutMs);
  if (opts.suite) await runSuite(api, opts);
  else await runSingle(api, opts);
}

main().catch(error => {
  const code = error.exitCode || 1;
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ ok: false, error: error.message }));
  } else {
    console.error(`CLI failed: ${error.message}`);
  }
  process.exitCode = code;
});
