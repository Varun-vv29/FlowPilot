// Offline regression checks for workspace planning and generation: node backend/scripts/test-workspace-agent.js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizePlan, planWorkspace } from '../src/agent/planner.js';
import {
  generateWorkspace,
  regenerateDraftWorkflow,
  generateWorkspaceAddition,
} from '../src/agent/workspace.js';

const festSample = JSON.parse(readFileSync(new URL('../../mocks/workspace_samples.json', import.meta.url))).samples[0].description;
const labFixture = JSON.parse(readFileSync(new URL('../../mocks/build_lab_booking.json', import.meta.url)));
const labCalls = labFixture.trace.filter(item => item.kind === 'tool_call');
const toResponse = items => ({
  candidates: [{
    content: {
      role: 'model',
      parts: items.map(item => ({ functionCall: { name: item.title, args: item.detail } })),
    },
  }],
});

// 1. Planner normalization: dedup, 6-workflow cap, limit warning, single process, unsupported role
const dupPlan = normalizePlan({
  name: 'Operations',
  description: 'Department ops',
  singleProcessDetected: false,
  requestedWorkflowCount: 2,
  warnings: [],
  workflows: [
    { name: 'Budget Approval', description: 'Approve club budgets' },
    { name: 'Budget Approval Workflow', description: 'Approve club budgets again' },
  ],
}, 'Approve club budgets');
assert.equal(dupPlan.workflows.length, 1);
assert.equal(dupPlan.singleProcessDetected, true);
assert.ok(dupPlan.warnings.some(w => /duplicate/i.test(w)));
assert.ok(dupPlan.warnings.some(w => /single workflow/i.test(w)));

const cappedPlan = normalizePlan({
  name: 'Campus Ops',
  description: 'Many workflows',
  singleProcessDetected: false,
  requestedWorkflowCount: 8,
  omittedProcesses: ['Parking Permit'],
  warnings: [],
  unsupportedRoles: ['Warden'],
  workflows: Array.from({ length: 7 }, (_, i) => ({ name: `Process ${i + 1}`, description: `Desc ${i + 1}` })),
}, 'Need warden approval for hostel');
assert.equal(cappedPlan.workflows.length, 6);
assert.equal(cappedPlan.limitExceeded, true);
assert.ok(cappedPlan.omittedProcesses.includes('Process 7'));
assert.ok(cappedPlan.warnings.some(w => /6 workflows/i.test(w)));
assert.ok(cappedPlan.warnings.some(w => /warden/i.test(w)));

// 2. Planner fallback across models
const planned = await planWorkspace('Test prompt', [
  async () => { throw new Error('primary 503'); },
  async () => ({
    text: JSON.stringify({
      name: 'College Fest Management',
      description: 'Annual college festival workflows',
      singleProcessDetected: false,
      requestedWorkflowCount: 2,
      warnings: [],
      workflows: [
        { name: 'Event Registration', description: 'Register festival events with FACULTY approval.' },
        { name: 'Venue Booking', description: 'Book venues with FACULTY and HOD approval over 4 hours.' },
      ],
    }),
  }),
]);
assert.equal(planned.ok, true);
assert.equal(planned.plan.workflows.length, 2);

// 3. Live workspace build: bounded concurrency + partial failure isolation + retry
process.env.USE_MOCK_AI = 'false';
process.env.GEMINI_API_KEY = 'test-key';
process.env.WORKSPACE_BUILD_CONCURRENCY = '2';

let activeBuilds = 0;
let maxConcurrent = 0;
let buildCount = 0;
const liveResult = await generateWorkspace({ prompt: 'Two processes: A and B', mode: 'multi' }, {
  useMock: false,
  planWorkspace: async () => ({
    ok: true,
    source: 'ai',
    plan: {
      name: 'Campus Workspace',
      description: 'Two processes',
      singleProcessDetected: false,
      requestedWorkflowCount: 3,
      limitExceeded: false,
      omittedProcesses: [],
      warnings: [],
      workflows: [
        { name: 'Lab Booking', description: 'Book a lab' },
        { name: 'Failing Process', description: 'This one times out' },
        { name: 'Second Booking', description: 'Book a room' },
      ],
    },
  }),
  generateBuild: async request => {
    const promptText = request.contents[0]?.parts?.[0]?.text || '';
    activeBuilds++;
    maxConcurrent = Math.max(maxConcurrent, activeBuilds);
    await new Promise(r => setTimeout(r, 15));
    try {
      if (promptText.includes('times out')) throw new Error('Gemini timed out');
      buildCount++;
      return toResponse(labCalls);
    } finally {
      activeBuilds--;
    }
  },
});
assert.equal(liveResult.ok, true);
assert.ok(maxConcurrent <= 2, `Expected bounded concurrency <= 2, got ${maxConcurrent}`);
assert.equal(liveResult.draft.hasFailures, true);
assert.equal(liveResult.draft.workflows.filter(w => w.status === 'ready').length, 2);
const failedItem = liveResult.draft.workflows.find(w => w.status === 'failed');
assert.ok(failedItem);
assert.equal(failedItem.workflow, null, 'Failed workflow must not fall back to an unrelated cached workflow');
assert.match(failedItem.error, /timed out/i);

// Retry the failed workflow
const retried = await regenerateDraftWorkflow({
  name: 'Recovered Process',
  description: 'Students book a lab slot',
  existingNames: ['Lab Booking Request'],
}, {
  useMock: false,
  generateBuild: async () => toResponse(labCalls),
});
assert.equal(retried.status, 'ready');
assert.equal(retried.workflow.name, 'Recovered Process');

// Add workflow duplicate name warning
const addition = await generateWorkspaceAddition({
  workspace: { id: 'ws_1', name: 'Campus Workspace' },
  existingWorkflows: [{ name: 'Lab Booking Request' }],
  prompt: 'Students book a lab slot',
}, {
  useMock: false,
  generateBuild: async () => toResponse(labCalls),
});
assert.equal(addition.ok, true);
assert.ok(addition.warnings.some(w => /already has a workflow named/i.test(w)));

// 4. Mock mode checks
process.env.USE_MOCK_AI = 'true';
const mockFest = await generateWorkspace({ prompt: festSample, mode: 'multi' });
assert.equal(mockFest.ok, true);
assert.equal(mockFest.draft.source, 'mock');
assert.equal(mockFest.draft.name, 'College Fest Management');
assert.deepEqual(
  mockFest.draft.workflows.map(w => w.name),
  ['Event Registration', 'Budget Approval', 'Venue Booking', 'On-duty Request'],
);
assert.ok(mockFest.draft.workflows.every(w => w.status === 'ready' && w.validation.ok));

const mockSingleInMulti = await generateWorkspace({
  prompt: 'Students book a lab slot with faculty approval and HOD over 2 hours.',
  mode: 'multi',
});
assert.equal(mockSingleInMulti.ok, true);
assert.equal(mockSingleInMulti.draft.singleProcessDetected, true);
assert.equal(mockSingleInMulti.draft.workflows.length, 1);

const mockUnsupportedMulti = await generateWorkspace({
  prompt: 'Manage hospital pharmacy inventory and ambulance dispatch approvals.',
  mode: 'multi',
});
assert.equal(mockUnsupportedMulti.ok, false);
assert.equal(mockUnsupportedMulti.unsupported, true);

const mockUnsupportedSingle = await generateWorkspace({
  prompt: 'Cafeteria vendor sanitation inspection workflow.',
  mode: 'single',
});
assert.equal(mockUnsupportedSingle.ok, false);
assert.equal(mockUnsupportedSingle.unsupported, true);

console.log('Workspace agent checks passed: planner normalization, fallback, bounded concurrency, failure isolation, retry, addition warning, mock fest/academic/single-detect/unsupported.');
