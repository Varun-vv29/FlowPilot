import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { editWorkflow } from '../src/agent/builder.js';
import { editWorkflow as publicEdit } from '../src/agent/index.js';

const read = name => JSON.parse(readFileSync(new URL(`../../mocks/${name}.json`, import.meta.url)));
const workflow = read('build_event_permission').workflow;
const before = structuredClone(workflow);
const fixture = read('edit_event_permission');
const calls = fixture.response.trace.filter(item => item.kind === 'tool_call');
const response = items => ({ candidates: [{ content: { role: 'model', parts: items.map(item => ({
  functionCall: { name: item.title, args: item.detail },
})) } }] });
process.env.USE_MOCK_AI = 'false';
process.env.AGENT_MAX_TURNS = '8';
let turn = 0;
const result = await editWorkflow(workflow, fixture.request.instruction, async () => response([calls[turn++]]));
assert.equal(result.source, 'ai');
assert.deepEqual(result.workflow.steps, fixture.response.workflow.steps);
assert.deepEqual(result.workflow.fields, workflow.fields);
assert.equal(result.workflow.name, workflow.name);
assert.equal(result.workflow.description, fixture.response.workflow.description);
assert.equal('id' in result.workflow, false);
assert.equal('createdAt' in result.workflow, false);
assert.deepEqual(workflow, before);

let firstTurn = 0;
const retry = await editWorkflow(workflow, fixture.request.instruction, [
  async () => {
    if (firstTurn++ === 0) return response([calls[0]]);
    throw new Error('Primary failed after mutation');
  },
  async request => {
    assert.equal(request.contents.length, 1);
    return response(calls);
  },
]);
assert.deepEqual(retry.workflow.steps, fixture.response.workflow.steps);
assert.deepEqual(workflow, before);
const fail = async () => { throw new Error('Model unavailable'); };
const fallback = await editWorkflow(workflow, fixture.request.instruction, [fail, fail]);
assert.equal(fallback.source, 'mock');
assert.deepEqual(fallback.workflow.steps, workflow.steps);
assert.equal(fallback.trace.at(-1).kind, 'error');
assert.equal(fallback.workflow.description, fixture.response.workflow.description);
fallback.workflow.steps[0].label = 'Changed copy';
assert.deepEqual(workflow, before);
process.env.USE_MOCK_AI = 'true';
assert.equal((await publicEdit(workflow, fixture.request.instruction)).source, 'mock');
process.env.USE_MOCK_AI = 'false';
delete process.env.GEMINI_API_KEY;
assert.equal((await publicEdit(workflow, fixture.request.instruction)).source, 'mock');
console.log('Editor checks passed: fixture edit, preserved inputs/name/fields, new-workflow shape, isolated retry, model failure, mock mode, missing key.');
