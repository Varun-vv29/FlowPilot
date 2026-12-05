import { pickMock, templateMessage } from './mockFallback.js';

// C1 integration stub: live Gemini is added after the C0 SDK smoke test.
export async function buildWorkflow(description) {
  return pickMock(description);
}

export async function draftMessage(input) {
  return templateMessage(input);
}
