import { buildWorkflow as buildLiveWorkflow, editWorkflow as editLiveWorkflow } from './builder.js';
import { draftMessage as draftLiveMessage } from './messages.js';
import { pickMock, unchangedEdit, templateMessage } from './mockFallback.js';

function useMocks() {
  return process.env.USE_MOCK_AI === 'true' || !process.env.GEMINI_API_KEY;
}

export async function buildWorkflow(description) {
  return useMocks() ? pickMock(description) : buildLiveWorkflow(description);
}

export async function editWorkflow(workflow, instruction) {
  return useMocks() ? unchangedEdit(workflow, instruction) : editLiveWorkflow(workflow, instruction);
}

export async function draftMessage(input) {
  return useMocks() ? templateMessage(input) : draftLiveMessage(input);
}
