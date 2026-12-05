// Offline regression checks: node backend/scripts/test-builder.js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildWorkflow } from '../src/agent/builder.js';
import { getGeminiModels, withTimeout } from '../src/agent/gemini.js';
import { createDraft, runTool } from '../src/agent/tools.js';

const cleanDraft = createDraft();
runTool(cleanDraft, 'set_form_fields', { fields: [{ key: 'lab', label: 'Lab', type: 'text', required: true, options: ['A'] }] });
assert.equal('options' in cleanDraft.fields[0], false);
runTool(cleanDraft, 'add_step', { type: 'approval', label: 'HOD', approverRole: 'HOD', to: 'HOD', purpose: 'stray' });
assert.deepEqual(cleanDraft.steps[0], { id: 's1', type: 'approval', label: 'HOD', approverRole: 'HOD', when: null });
runTool(cleanDraft, 'add_step', { type: 'status_update', label: 'Done', status: 'Booked', purpose: 'stray' });
assert.deepEqual(cleanDraft.steps[1], { id: 's2', type: 'status_update', label: 'Done', status: 'Booked', when: null });

process.env.USE_MOCK_AI = 'false';
process.env.AGENT_MAX_TURNS = '8';
process.env.GEMINI_MODEL = 'gemini-3.6-flash';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
process.env.GEMINI_FALLBACK_MODEL = FALLBACK_MODEL;
assert.deepEqual(getGeminiModels(), ['gemini-3.6-flash', FALLBACK_MODEL]);
delete process.env.GEMINI_FALLBACK_MODEL;
assert.deepEqual(getGeminiModels(), ['gemini-3.6-flash']);
process.env.GEMINI_FALLBACK_MODEL = FALLBACK_MODEL;
process.env.GEMINI_MODEL = FALLBACK_MODEL;
assert.deepEqual(getGeminiModels(), [FALLBACK_MODEL]);
delete process.env.GEMINI_MODEL;
assert.deepEqual(getGeminiModels(), []);
const fixture = JSON.parse(readFileSync(new URL('../../mocks/build_lab_booking.json', import.meta.url)));
const calls = fixture.trace.filter(item => item.kind === 'tool_call');
const response = parts => ({ candidates: [{ content: { role: 'model', parts } }] });
const callParts = items => items.map((item, index) => ({ functionCall: { name: item.title, args: item.detail, id: `call_${index}` } }));
const batches = [calls.slice(0, 5), calls.slice(5, 6), calls.slice(6, 8), calls.slice(8)];
let turn = 0;
let lastContent;
const result = await buildWorkflow(fixture.workflow.description, async request => {
  if (lastContent) {
    assert.equal(request.contents.at(-2), lastContent, 'Model content must be unchanged');
    assert.ok(request.contents.at(-1).parts.every(part => part.functionResponse.id));
  }
  const next = response(callParts(batches[turn++]));
  next.candidates[0].content.parts[0].thoughtSignature = 'opaque-signature';
  lastContent = next.candidates[0].content;
  return next;
});
assert.equal(result.source, 'ai');
assert.equal(turn, 4);
assert.deepEqual(result.workflow, { name: fixture.workflow.name, description: fixture.workflow.description, fields: fixture.workflow.fields, steps: fixture.workflow.steps });
assert.ok(result.trace.some(item => item.title === 'validate_workflow' && item.ok === false));
result.trace.forEach((item, i) => {
  assert.equal(item.i, i + 1);
  assert.ok(item.ms >= (result.trace[i - 1]?.ms || 0));
});
let textTurns = 0;
process.env.AGENT_MAX_TURNS = '2';
const textOnly = await buildWorkflow('lab request', async request => {
  if (textTurns++) assert.match(request.contents.at(-1).parts[0].text, /Continue/);
  return response([{ text: 'Planning the request.' }]);
});
assert.equal(textTurns, 2);
assert.equal(textOnly.source, 'mock');
assert.deepEqual(textOnly.trace.map(item => item.kind), ['plan', 'plan', 'error']);
process.env.GEMINI_API_KEY = 'test-secret';
const failed = await buildWorkflow('lab request', async () => { throw new Error('failure test-secret'); });
assert.equal(failed.source, 'mock');
assert.ok(!JSON.stringify(failed).includes('test-secret'));
assert.equal((await buildWorkflow('lab request', async () => ({}))).source, 'mock');
assert.equal(await withTimeout(Promise.resolve('ok'), 20), 'ok');
await assert.rejects(withTimeout(new Promise(() => {}), 5), /timed out/);
const timedOut = await buildWorkflow('lab request', () => withTimeout(new Promise(() => {}), 5));
assert.equal(timedOut.source, 'mock');
assert.match(timedOut.trace.at(-1).detail, /timed out/);
process.env.AGENT_MAX_TURNS = '8';
let fallbackTurn = 0;
const recovered = await buildWorkflow(fixture.workflow.description, [
  async () => {
    if (fallbackTurn++ === 0) return response(callParts(batches[0]));
    throw new Error('primary overloaded');
  },
  async request => {
    assert.equal(request.contents.length, 1, 'Fallback conversation starts fresh');
    return response(callParts(calls));
  },
]);
assert.equal(recovered.source, 'ai');
assert.deepEqual(recovered.workflow, { name: fixture.workflow.name, description: fixture.workflow.description, fields: fixture.workflow.fields, steps: fixture.workflow.steps });
assert.ok(recovered.trace.every(item => item.kind !== 'error'));
assert.equal(recovered.trace.at(-1).kind, 'final');
assert.equal(recovered.trace.filter(item => item.title === 'set_form_fields' && item.kind === 'tool_call').length, 2);
recovered.trace.forEach((item, i) => {
  assert.equal(item.i, i + 1);
  assert.ok(item.ms >= (recovered.trace[i - 1]?.ms || 0));
});
process.env.AGENT_MAX_TURNS = '1';
let secondaryCalls = 0;
const doubleFail = await buildWorkflow('lab request', [
  async () => response([{ text: 'Partial primary plan.' }]),
  async () => { secondaryCalls++; throw new Error('fallback model unavailable'); },
]);
process.env.AGENT_MAX_TURNS = '8';
assert.equal(doubleFail.source, 'mock');
assert.deepEqual(doubleFail.trace.map(item => item.kind), ['plan', 'error']);
assert.equal(secondaryCalls, 0, 'Shared budget must stop fallback calls');
let primaryCalls = 0;
process.env.AGENT_MAX_TURNS = '4';
const bothPartial = await buildWorkflow('lab request', [
  async () => {
    if (primaryCalls++ === 0) return response([{ text: 'Primary evidence' }]);
    throw new Error('Primary failed');
  },
  async () => response([{ text: 'Secondary evidence' }]),
]);
assert.equal(bothPartial.source, 'mock');
assert.ok(bothPartial.trace.some(item => item.detail === 'Primary evidence'));
assert.ok(bothPartial.trace.some(item => item.detail === 'Secondary evidence'));
assert.equal(bothPartial.trace.filter(item => item.kind === 'error').length, 1);
process.env.AGENT_MAX_TURNS = '8';
assert.equal((await buildWorkflow('lab request')).source, 'mock');
process.env.USE_MOCK_AI = 'true';
assert.equal((await buildWorkflow('lab request', () => { throw new Error('Must not call'); })).source, 'mock');
process.env.USE_MOCK_AI = 'false';
delete process.env.GEMINI_API_KEY;
assert.equal((await buildWorkflow('lab request')).source, 'mock');
console.log('Builder checks passed: batched calls, signatures/IDs, repair, publication, trace ordering, text-only continuation, max turns, fallback chain, errors/redaction, timeout, mock mode, and missing key.');
