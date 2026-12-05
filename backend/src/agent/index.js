// C1: offline exports; C5 will wire in the live Gemini implementations.
import { pickMock, unchangedEdit, templateMessage } from './mockFallback.js';

export async function buildWorkflow(description) {
  return pickMock(description);
}

export async function editWorkflow(workflow, instruction) {
  return unchangedEdit(workflow, instruction);
}

export async function draftMessage(input) {
  return templateMessage(input);
}
