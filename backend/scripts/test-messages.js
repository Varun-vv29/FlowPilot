// Offline message checks: node backend/scripts/test-messages.js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { draftMessage } from '../src/agent/messages.js';
import { templateMessage } from '../src/agent/mockFallback.js';
import { getMessageModels, withTimeout } from '../src/agent/gemini.js';

const read = name => JSON.parse(readFileSync(new URL(`../../mocks/${name}.json`, import.meta.url)));
const workflow = read('workflow_get').workflow;
const submission = read('decision_response').submission;
const input = { workflow, submission, step: workflow.steps.find(step => step.type === 'notify'), outcome: 'completed' };
const before = structuredClone(input);
process.env.USE_MOCK_AI = 'false';
let calls = 0;
const expected = read('message_draft').output;
assert.deepEqual(await draftMessage(input, async request => {
  calls++;
  assert.equal(request.config.tools, undefined);
  const facts = JSON.parse(request.contents);
  assert.equal(facts.requester, 'Ananya Rao');
  assert.equal(facts.statusLabel, 'Booked');
  assert.equal(facts.decisions.length, 2);
  assert.equal(facts.purpose, input.step.purpose);
  assert.equal(facts.message, undefined);
  return { text: expected.text };
}), expected);
assert.equal(calls, 1);
assert.deepEqual(input, before);
for (const generate of [
  async () => { throw new Error('API unavailable'); },
  async () => ({ text: '   ' }),
  async () => ({}),
  async () => ({ text: 'word '.repeat(60) }),
  () => withTimeout(new Promise(() => {}), 5),
]) assert.deepEqual(await draftMessage(input, generate), templateMessage(input));

const rejected = structuredClone(input);
rejected.outcome = 'rejected';
rejected.step = { ...workflow.steps[0], purpose: 'Approve event for budget over 10000' };
rejected.submission.statusLabel = 'Rejected by FACULTY';
rejected.submission.timeline = [{ type: 'approval', label: 'Lab in-charge approval', result: 'rejected', by: 'FACULTY', comment: 'Lab unavailable' }];
assert.equal((await draftMessage(rejected, async request => {
  const facts = JSON.parse(request.contents);
  assert.equal(facts.outcome, 'rejected');
  assert.equal(facts.purpose, null);
  assert.equal(facts.decisions[0].comment, 'Lab unavailable');
  return { text: 'Hi Ananya, your lab booking was rejected because the lab is unavailable.' };
})).source, 'ai');
const noPersonWf = {
  ...workflow,
  fields: [{ key: 'company_name', label: 'Company', type: 'text', required: true }],
};
await draftMessage({ workflow: noPersonWf, submission: { ...submission, data: { company_name: 'Acme Corp' } }, step: input.step, outcome: 'completed' }, async request => {
  assert.equal(JSON.parse(request.contents).requester, 'there');
  return { text: 'Hi there, your request has been approved.' };
});
assert.match((await draftMessage(rejected, async () => { throw new Error(); })).text, /rejected/);
assert.deepEqual(await draftMessage(input, [
  async () => { throw new Error('primary unavailable'); },
  async () => expected,
]), expected);
assert.deepEqual(await draftMessage(input, [
  async () => ({ text: 'word '.repeat(60) }),
  async () => expected,
]), expected);
assert.deepEqual(await draftMessage(input, [
  async () => { throw new Error('primary failed'); },
  async () => { throw new Error('fallback failed'); },
]), templateMessage(input));
process.env.GEMINI_API_KEY = 'test-key';
process.env.GEMINI_MODEL = 'gemini-3.6-flash';
process.env.GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
process.env.GEMINI_MESSAGE_MODEL = 'gemini-3.1-flash-lite';
assert.deepEqual(getMessageModels(), ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite']);
process.env.GEMINI_MESSAGE_MODEL = 'gemini-3.5-flash-lite';
assert.deepEqual(getMessageModels(), ['gemini-3.5-flash-lite']);
delete process.env.GEMINI_MESSAGE_MODEL;
assert.deepEqual(getMessageModels(), ['gemini-3.6-flash', 'gemini-3.5-flash-lite']);
delete process.env.GEMINI_MODEL;
assert.deepEqual(getMessageModels(), []);
assert.deepEqual(await draftMessage(input), templateMessage(input));
process.env.USE_MOCK_AI = 'true';
assert.deepEqual(await draftMessage(input, () => { throw new Error('Must not call'); }), templateMessage(input));
process.env.USE_MOCK_AI = 'false';
delete process.env.GEMINI_API_KEY;
assert.deepEqual(await draftMessage(input), templateMessage(input));
console.log('Message checks passed: completed/rejected facts, one call without tools, no mutation, fallback chain, errors, timeout, empty/long output, mock mode, and missing key.');
