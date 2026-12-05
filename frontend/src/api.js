// One function per API endpoint (ARCHITECTURE.md → API contracts).
// Each function returns the response body exactly as the contract shows it,
// e.g. getSamples() → { samples: [...] }, getWorkflow(id) → { workflow }.
// All requests use same-origin /api calls so the HTTP-only session cookie flows automatically.

let unauthorizedHandler = null;

// Register a callback run when a workspace request returns 401 (session expired or server restarted).
export function onUnauthorized(callback) {
  unauthorizedHandler = callback;
}

// Calls the real API. On an error status it throws an Error with the
// server's message, plus err.status and err.fields (keys to highlight).
async function request(path, options = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      credentials: 'same-origin',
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
    // /auth/login 401 means bad credentials; /auth/me 401 on boot just means signed out
    if (res.status === 401 && path !== '/auth/login' && path !== '/auth/me' && unauthorizedHandler) {
      unauthorizedHandler(err);
    }
    throw err;
  }
  return body;
}

function post(path, body) {
  return request(path, { method: 'POST', body: JSON.stringify(body) });
}

// 1. GET /api/health → { ok, mockAi }
export function getHealth() {
  return request('/health');
}

// Auth: POST /api/auth/login → { user }
export function login(username, password) {
  return post('/auth/login', { username, password });
}

// Auth: GET /api/auth/me → { user }
export function getMe() {
  return request('/auth/me');
}

// Auth: POST /api/auth/logout → { ok: true }
export function logout() {
  return post('/auth/logout', {});
}

// 2. GET /api/samples → { samples: [{ id, label, description }] }
export function getSamples() {
  return request('/samples');
}

// 3. POST /api/workflows/build → { workflow, trace, source }
export function buildWorkflow(description) {
  return post('/workflows/build', { description });
}

// 4. GET /api/workflows → { workflows: [WorkflowSummary] }
export function listWorkflows() {
  return request('/workflows');
}

// 5. GET /api/workflows/:id → { workflow }
export function getWorkflow(id) {
  return request('/workflows/' + encodeURIComponent(id));
}

// 6. POST /api/workflows/:id/submissions → { submission }
export function createSubmission(workflowId, data) {
  return post('/workflows/' + encodeURIComponent(workflowId) + '/submissions', { data });
}

// 7. GET /api/submissions?workflowId=&workspaceId=&mine=true → { submissions }
export function listSubmissions({ workflowId, workspaceId, mine } = {}) {
  const params = new URLSearchParams();
  if (workflowId) params.set('workflowId', workflowId);
  if (workspaceId) params.set('workspaceId', workspaceId);
  if (mine) params.set('mine', 'true');
  const query = params.toString();
  return request('/submissions' + (query ? `?${query}` : ''));
}

// 8. GET /api/submissions/:id → { submission }
export function getSubmission(id) {
  return request('/submissions/' + encodeURIComponent(id));
}

// 9. GET /api/approvals?workspaceId= → { submissions } (role comes from the session)
export function listApprovals({ workspaceId } = {}) {
  const params = new URLSearchParams();
  if (workspaceId) params.set('workspaceId', workspaceId);
  const query = params.toString();
  return request('/approvals' + (query ? `?${query}` : ''));
}

// 10. POST /api/submissions/:id/decision → { submission } (bound to stepId; role comes from session)
export function decide(id, { decision, comment, stepId }) {
  return post('/submissions/' + encodeURIComponent(id) + '/decision', { decision, comment, stepId });
}

// 12. POST /api/submissions/:id/veto → { submission } (ADMIN only)
export function vetoSubmission(id, { comment } = {}) {
  return post('/submissions/' + encodeURIComponent(id) + '/veto', { comment });
}

// 11. POST /api/workflows/:id/edit (stretch S1) → { workflow, trace, source }
export function editWorkflow(id, instruction) {
  return post('/workflows/' + encodeURIComponent(id) + '/edit', { instruction });
}

// 13. GET /api/workspaces/samples → { samples }
export function getWorkspaceSamples() {
  return request('/workspaces/samples');
}

// 14. POST /api/workspaces/generate → { draft }
export function generateWorkspace({ prompt, mode }) {
  return post('/workspaces/generate', { prompt, mode });
}

// 15. POST /api/workspaces/drafts/:draftId/workflows/:tempId/regenerate → { draft }
export function regenerateDraftWorkflow(draftId, tempId, payload = {}) {
  return post(
    `/workspaces/drafts/${encodeURIComponent(draftId)}/workflows/${encodeURIComponent(tempId)}/regenerate`,
    payload,
  );
}

// 16. POST /api/workspaces/publish → { workspace }
export function publishWorkspace(payload) {
  return post('/workspaces/publish', payload);
}

// 17. GET /api/workspaces → { workspaces, standalone }
export function listWorkspaces() {
  return request('/workspaces');
}

// 18. GET /api/workspaces/:id → { workspace }
export function getWorkspace(id) {
  return request('/workspaces/' + encodeURIComponent(id));
}

// 19. POST /api/workspaces/:id/workflows/generate → { draft }
export function generateWorkspaceWorkflow(workspaceId, prompt) {
  return post(`/workspaces/${encodeURIComponent(workspaceId)}/workflows/generate`, { prompt });
}

// 20. POST /api/workspaces/:id/workflows/publish → { workflow, workspace }
export function publishWorkspaceWorkflow(workspaceId, payload) {
  return post(`/workspaces/${encodeURIComponent(workspaceId)}/workflows/publish`, payload);
}

// Admin-only audit history; details are fetched on expansion.
export function listAuditEvents(filters = {}) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== '' && value != null));
  return request('/audit-events?' + query.toString());
}
export function getAuditEvent(id) {
  return request('/audit-events/' + encodeURIComponent(id));
}
