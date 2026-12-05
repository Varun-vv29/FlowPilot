// STARTER STUB. Owner: C. C replaces this whole file in task C5 with the real Gemini agent.
// Until then it returns the recorded mocks, so B's routes and engine work from the start.
// Keep the three export names and return shapes exactly as they are (ARCHITECTURE.md → Function contracts).
import fs from 'fs';
import { fileURLToPath } from 'url';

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

// Removes the store-owned keys so the route can save it as a new workflow
function toDraftWorkflow(workflow, description) {
  const { name, fields, steps } = workflow;
  return { name, description, fields, steps };
}

export async function buildWorkflow(description) {
  const mock = readMock(pickMockName(description));
  return { workflow: toDraftWorkflow(mock.workflow, description), trace: mock.trace, source: 'mock' };
}

export async function editWorkflow(workflow, instruction) {
  const description = `${workflow.description}\n\nEdit: ${instruction}`;
  const trace = [{ i: 1, kind: 'error', title: 'Live agent failed', detail: 'Live agent failed: stub, showing the workflow unchanged', ok: false, ms: 0 }];
  return { workflow: toDraftWorkflow(workflow, description), trace, source: 'mock' };
}

export async function draftMessage({ workflow, submission, step, outcome }) {
  const firstTextField = workflow.fields.find((field) => field.type === 'text');
  const fullName = String(submission.data[firstTextField?.key] || 'there');
  const firstName = fullName.split(' ')[0];
  const verb = outcome === 'rejected' ? 'rejected' : 'approved';
  return {
    text: `Hi ${firstName}, your ${workflow.name} has been ${verb}. Status: ${submission.statusLabel}.`,
    source: 'fallback',
  };
}
