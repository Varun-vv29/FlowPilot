// In-memory, append-only audit history. Never pass request bodies or submission data here.
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

export const auditContext = new AsyncLocalStorage();
export const RETENTION_LIMIT = 10000;
const startedAt = new Date().toISOString();
const events = [];
let sequence = 0;

export function recordEvent(event) {
  const context = auditContext.getStore() || {};
  const saved = structuredClone({
    id: `evt_${++sequence}`, sequence, at: new Date().toISOString(),
    actor: context.actor || { id: null, role: null },
    operationId: context.operationId || randomUUID(),
    category: 'business', outcome: 'success',
    ...event,
  });
  events.push(saved);
  if (events.length > RETENTION_LIMIT) events.shift();
  return structuredClone(saved);
}

// Select only generated schema information, never runtime form values or raw model traces.
export function summarizeWorkflow(workflow) {
  return {
    id: workflow.id || null, name: workflow.name,
    fields: workflow.fields?.map(({ key, label, type, required, options }) => ({ key, label, type, required, ...(options ? { options } : {}) })) || [],
    steps: workflow.steps?.map(({ id, type, label, approverRole, when, status, to }) => ({
      id, type, label, ...(approverRole ? { approverRole } : {}),
      ...(when ? { when } : {}), ...(status ? { status } : {}), ...(to ? { to } : {}),
    })) || [],
  };
}

export function summarizeDraft(draft) {
  const items = draft.workflows || [{ workflow: draft.workflow, source: draft.source, validation: draft.validation, warnings: draft.warnings, status: 'ready' }];
  return {
    name: draft.name || draft.workflow?.name, mode: draft.mode,
    warnings: draft.warnings || [], omittedProcesses: draft.omittedProcesses || [],
    workflows: items.map((item) => ({
      tempId: item.tempId, name: item.name || item.workflow?.name,
      status: item.status, source: item.source, error: item.error || null,
      warnings: item.warnings || [], validation: item.validation,
      ...(item.workflow ? summarizeWorkflow(item.workflow) : {}),
    })),
  };
}

export function generationStarted(type) {
  const context = auditContext.getStore();
  if (context) context.generationType = type;
  recordEvent({ type: `${type}.started`, category: 'build', outcome: 'started', summary: 'Generation started' });
}

export function getAuditEvent(id) {
  return structuredClone(events.find((event) => event.id === id) || null);
}

export function listAuditEvents(query = {}) {
  const allowed = ['category', 'outcome', 'actor', 'workspaceId', 'from', 'to', 'q', 'cursor', 'limit'];
  if (Object.keys(query).some((key) => !allowed.includes(key)) || Object.values(query).some((v) => typeof v !== 'string')) throw new Error('Invalid audit filters');
  if (query.category && !['business', 'build', 'access'].includes(query.category)) throw new Error('Invalid category');
  if (query.outcome && !['success', 'failed', 'partial', 'started'].includes(query.outcome)) throw new Error('Invalid outcome');
  for (const key of ['from', 'to']) {
    if (query[key] && !Number.isFinite(Date.parse(query[key]))) throw new Error('Invalid date filter');
  }
  if (query.from && query.to && Date.parse(query.from) > Date.parse(query.to)) throw new Error('Invalid date range');
  const limit = query.limit === undefined ? 50 : Number(query.limit);
  const cursor = query.cursor === undefined ? sequence + 1 : Number(query.cursor);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid limit');
  if (!Number.isSafeInteger(cursor) || cursor < 1 || cursor > sequence + 1) throw new Error('Invalid cursor');
  // Link old immutable draft snapshots to their eventual workspace through publication.
  const relatedDrafts = new Set(events.filter((event) => event.workspaceId === query.workspaceId && event.draftId).map((event) => event.draftId));
  const relatedOperations = new Set(events.filter((event) => event.workspaceId === query.workspaceId || (event.draftId && relatedDrafts.has(event.draftId))).map((event) => event.operationId));
  const matches = events.filter((event) => event.sequence < cursor
    && (!query.category || event.category === query.category)
    && (!query.outcome || event.outcome === query.outcome)
    && (!query.actor || event.actor.id === query.actor)
    && (!query.workspaceId || event.workspaceId === query.workspaceId || relatedOperations.has(event.operationId))
    && (!query.from || Date.parse(event.at) >= Date.parse(query.from))
    && (!query.to || Date.parse(event.at) <= Date.parse(query.to))
    && (!query.q || [event.summary, event.type, event.workspaceId, event.workflowId, event.submissionId, event.draftId].filter(Boolean).join(' ').toLowerCase().includes(query.q.toLowerCase()))
  ).reverse();
  const page = matches.slice(0, limit);
  return {
    events: page.map(({ details, ...event }) => structuredClone(event)),
    nextCursor: matches.length > limit ? String(page.at(-1).sequence) : null,
    retention: { startedAt, limit: RETENTION_LIMIT, discarded: sequence > RETENTION_LIMIT },
  };
}

// Installed before JSON parsing so malformed writes are recorded too. Only allowlisted
// metadata is captured; error bodies may echo user input, so reasons are status-based.
export function auditMiddleware(req, res, next) {
  const context = { operationId: randomUUID(), actor: { id: null, role: null } };
  auditContext.run(context, () => {
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (req.method !== 'GET' && res.statusCode >= 400) {
        recordEvent({
          type: context.generationType ? `${context.generationType}.failed` : 'write.failed',
          category: req.path.startsWith('/auth/') ? 'access' : context.generationType ? 'build' : 'business',
          outcome: 'failed', summary: `Request failed (${res.statusCode})`,
          ...(req.params?.draftId ? { draftId: req.params.draftId.slice(0, 80) } : {}),
          ...(req.params?.id && req.route?.path?.startsWith('/submissions/') ? { submissionId: req.params.id.slice(0, 80) } : {}),
          details: { status: res.statusCode, route: req.route?.path || 'unmatched', reason: ({ 400: 'Invalid request', 401: 'Authentication failed or required', 403: 'Permission denied', 404: 'Not found', 409: 'Conflict', 422: 'Generation unavailable', 500: 'Server error' })[res.statusCode] || 'Request failed' },
        });
      }
      return originalJson(body);
    };
    next();
  });
}

export function recordSubmission(saved, previous) {
  const context = auditContext.getStore();
  const refs = { submissionId: saved.id, workflowId: saved.workflowId, workspaceId: saved.workspaceId || null };
  const changed = saved.timeline.filter((entry, index) => JSON.stringify(entry) !== JSON.stringify(previous?.timeline[index]));
  const action = !previous ? 'created' : context?.action === 'veto' ? 'vetoed' : 'decided';
  recordEvent({ ...refs, type: `submission.${action}`, summary: `${saved.workflowName}: request ${action}`, details: { status: saved.status, previousStatus: previous?.status || null } });
  for (const entry of changed) {
    recordEvent({ ...refs, type: `step.${entry.result}`, summary: `${entry.label}: ${entry.result}`, details: { stepId: entry.stepId, type: entry.type, result: entry.result, by: entry.by } });
  }
  const messageDrafts = context?.messageDrafts || (saved.message && (!previous || JSON.stringify(saved.message) !== JSON.stringify(previous.message)) ? [{ source: saved.message.source }] : []);
  for (const details of messageDrafts) {
    recordEvent({ ...refs, type: 'message.drafted', summary: 'Requester message drafted', details });
  }
  if (context) context.messageDrafts = [];
  if (saved.status === 'completed' && previous?.status !== 'completed') {
    recordEvent({ ...refs, type: 'submission.completed', summary: `${saved.workflowName}: request completed` });
  }
}
