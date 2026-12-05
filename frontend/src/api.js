// One function per API endpoint (ARCHITECTURE.md → API contracts).
// Each function returns the response body exactly as the contract shows it,
// e.g. getSamples() → { samples: [...] }, getWorkflow(id) → { workflow }.
//
// Mock mode: when VITE_USE_MOCKS=true (root .env), every function returns the
// matching file from ../mocks/ after a short fake delay, so loaders still show.

import healthMock from '../../mocks/health.json';
import samplesMock from '../../mocks/samples.json';
import buildLabMock from '../../mocks/build_lab_booking.json';
import buildOdMock from '../../mocks/build_od_request.json';
import buildEventMock from '../../mocks/build_event_permission.json';
import workflowsListMock from '../../mocks/workflows_list.json';
import workflowGetMock from '../../mocks/workflow_get.json';
import submissionCreateMock from '../../mocks/submission_create.json';
import submissionsListMock from '../../mocks/submissions_list.json';
import submissionGetMock from '../../mocks/submission_get.json';
import approvalsListMock from '../../mocks/approvals_list.json';
import decisionMock from '../../mocks/decision_response.json';
import seedMock from '../../mocks/seed.json';
import editMock from '../../mocks/edit_event_permission.json';

export const USE_MOCKS = import.meta.env.VITE_USE_MOCKS === 'true';

const MOCK_DELAY_MS = 1500;

// Mock lookups by id, so every screen shows data that matches what was opened
function mockWorkflowById(id) {
  const found = seedMock.workflows.find((w) => w.id === id);
  return { workflow: found || workflowGetMock.workflow };
}

function mockSubmissionById(id) {
  // The approved version of sub_1001 comes first, so Refresh on it shows the status moving
  // on (amber → green), like after an approval.
  const pool = [
    decisionMock.submission,
    submissionGetMock.submission,
    submissionCreateMock.submission,
    ...submissionsListMock.submissions,
    ...seedMock.submissions,
  ];
  return { submission: pool.find((s) => s.id === id) || submissionGetMock.submission };
}

// Wait, then return a fresh copy of the mock, so screens can't change the original.
function mockResponse(data) {
  return new Promise((resolve) => {
    setTimeout(() => resolve(structuredClone(data)), MOCK_DELAY_MS);
  });
}

// Same keyword rule as the backend fallback (ARCHITECTURE.md → Fallback).
// \b matches whole words only, so "food" does not match "od".
function pickBuildMock(description) {
  const text = String(description).toLowerCase();
  if (/\blab\b/.test(text)) return buildLabMock;
  if (/\b(leave|od|on duty)\b/.test(text)) return buildOdMock;
  if (/\b(event|club|fest|budget)\b/.test(text)) return buildEventMock;
  return buildLabMock;
}

// Calls the real API. On an error status it throws an Error with the
// server's message, plus err.status and err.fields (keys to highlight).
async function request(path, options = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers },
    });
  } catch {
    // The server is down or unreachable
    const err = new Error('Could not reach the server');
    err.status = 0;
    err.fields = [];
    throw err;
  }

  // Some error pages may not be JSON; fall back to an empty object
  const body = await res.json().catch(() => ({}));

  if (!res.ok) {
    const err = new Error(body.error || 'Something went wrong');
    err.status = res.status;
    err.fields = body.fields || [];
    throw err;
  }
  return body;
}

function post(path, body) {
  return request(path, { method: 'POST', body: JSON.stringify(body) });
}

// 1. GET /api/health → { ok, mockAi }
export function getHealth() {
  if (USE_MOCKS) return mockResponse(healthMock);
  return request('/health');
}

// 2. GET /api/samples → { samples: [{ id, label, description }] }
export function getSamples() {
  if (USE_MOCKS) return mockResponse(samplesMock);
  return request('/samples');
}

// 3. POST /api/workflows/build → { workflow, trace, source }
export function buildWorkflow(description) {
  if (USE_MOCKS) return mockResponse(pickBuildMock(description));
  return post('/workflows/build', { description });
}

// 4. GET /api/workflows → { workflows: [WorkflowSummary] }
export function listWorkflows() {
  if (USE_MOCKS) return mockResponse(workflowsListMock);
  return request('/workflows');
}

// 5. GET /api/workflows/:id → { workflow }
export function getWorkflow(id) {
  if (USE_MOCKS) return mockResponse(mockWorkflowById(id));
  return request('/workflows/' + encodeURIComponent(id));
}

// 6. POST /api/workflows/:id/submissions → { submission }
export function createSubmission(workflowId, data) {
  if (USE_MOCKS) return mockResponse(submissionCreateMock);
  return post('/workflows/' + encodeURIComponent(workflowId) + '/submissions', { data });
}

// 7. GET /api/submissions?workflowId= → { submissions }
export function listSubmissions(workflowId) {
  if (USE_MOCKS) {
    // Filter like the real route does (unknown workflowId → empty list)
    const all = submissionsListMock.submissions;
    const submissions = workflowId ? all.filter((s) => s.workflowId === workflowId) : all;
    return mockResponse({ submissions });
  }
  const query = workflowId ? '?workflowId=' + encodeURIComponent(workflowId) : '';
  return request('/submissions' + query);
}

// 8. GET /api/submissions/:id → { submission }
export function getSubmission(id) {
  if (USE_MOCKS) return mockResponse(mockSubmissionById(id));
  return request('/submissions/' + encodeURIComponent(id));
}

// 9. GET /api/approvals?role= → { submissions }
export function listApprovals(role) {
  if (USE_MOCKS) return mockResponse(approvalsListMock);
  return request('/approvals?role=' + encodeURIComponent(role));
}

// 10. POST /api/submissions/:id/decision → { submission }
export function decide(id, { role, decision, comment }) {
  if (USE_MOCKS) return mockResponse(decisionMock);
  return post('/submissions/' + encodeURIComponent(id) + '/decision', { role, decision, comment });
}

// 11. POST /api/workflows/:id/edit (stretch S1) → { workflow, trace, source }
export function editWorkflow(id, instruction) {
  if (USE_MOCKS) return mockResponse(editMock.response);
  return post('/workflows/' + encodeURIComponent(id) + '/edit', { instruction });
}
