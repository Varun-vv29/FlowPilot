import { useEffect, useRef, useState } from 'react';
import { getAuditEvent, listAuditEvents } from '../api.js';
import { FrameTopbar } from '../components/AppFrame.jsx';
import './AuditScreen.css';

const EMPTY_FILTERS = { q: '', category: '', outcome: '', actor: '', workspaceId: '', from: '', to: '' };

export default function AuditScreen({ workspaces, onOpenWorkflow, onOpenWorkspace, onOpenSubmission }) {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(EMPTY_FILTERS);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  async function load(more = false) {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const query = { ...applied };
      if (query.from) query.from = new Date(query.from).toISOString();
      if (query.to) query.to = new Date(query.to).toISOString();
      if (more) query.cursor = data.nextCursor;
      const result = await listAuditEvents(query);
      if (id !== requestId.current) return;
      setData((old) => ({ ...result, events: more ? [...old.events, ...result.events] : result.events }));
    } catch (err) {
      if (id === requestId.current) setError(err.status === 404 ? 'Audit history is unavailable on this server. Restart or deploy the backend with the audit API.' : err.message);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    setData(null);
    load();
    return () => { requestId.current += 1; };
  }, [applied, revision]);

  function field(key, label, input) {
    return <label className="audit-filter"><span>{label}</span>{input || <input value={filters[key]} onChange={(event) => setFilters({ ...filters, [key]: event.target.value })} />}</label>;
  }

  function select(key, options) {
    return <select value={filters[key]} onChange={(event) => setFilters({ ...filters, [key]: event.target.value })}>
      <option value="">All</option>{options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>;
  }

  return <>
    <FrameTopbar section="Audit Log" current="Activity" actions={<button className="btn btn-ghost btn-sm" disabled={loading} onClick={() => setRevision((n) => n + 1)}>Refresh</button>} />
    <div className="pane-body audit-body">
      <h2>Audit log</h2>
      <p className="audit-note">History since server start; clears on restart. The latest 10,000 events are retained.</p>
      {data?.retention && <p className="audit-note">Server started {new Date(data.retention.startedAt).toLocaleString()}.{data.retention.discarded && ' Older events have been discarded.'}</p>}
      <form className="audit-filters" onSubmit={(event) => { event.preventDefault(); setApplied({ ...filters }); }}>
        {field('q', 'Search activity')}
        {field('category', 'Category', select('category', [['build', 'AI builds'], ['business', 'Requests and decisions'], ['access', 'Access']]))}
        {field('outcome', 'Outcome', select('outcome', ['success', 'partial', 'failed', 'started'].map((value) => [value, value])))}
        {field('actor', 'Account ID')}
        {field('workspaceId', 'Workspace', select('workspaceId', workspaces.map((ws) => [ws.id, ws.name])))}
        {['from', 'to'].map((key) => <label className="audit-filter" key={key}><span>{key === 'from' ? 'From' : 'Until'}</span><input type="datetime-local" value={filters[key]} onChange={(event) => setFilters({ ...filters, [key]: event.target.value })} /></label>)}
        <button className="btn btn-primary btn-sm" type="submit">Apply filters</button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => { setFilters(EMPTY_FILTERS); setApplied({ ...EMPTY_FILTERS }); }}>Clear</button>
      </form>
      {error && <div className="banner-error" role="alert">{error} <button className="btn btn-ghost btn-sm" onClick={() => load()}>Try again</button></div>}
      {loading && <p role="status">Loading activity…</p>}
      {data?.events.length === 0 && <p>No events match these filters.</p>}
      <ul className="audit-list">{data?.events.map((event) => <AuditRow key={event.id} event={event} onOpenWorkflow={onOpenWorkflow} onOpenWorkspace={onOpenWorkspace} onOpenSubmission={onOpenSubmission} />)}</ul>
      {data?.nextCursor && <button className="btn btn-ghost" disabled={loading} onClick={() => load(true)}>Load more</button>}
    </div>
  </>;
}

function AuditRow({ event, onOpenWorkflow, onOpenWorkspace, onOpenSubmission }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  async function expand(open) {
    if (!open || detail || loading) return;
    setLoading(true);
    setError('');
    try { setDetail((await getAuditEvent(event.id)).event); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }
  const details = detail?.details;
  return <li><details className="audit-event" onToggle={(e) => expand(e.currentTarget.open)}>
    <summary>
      <span className="audit-event-main"><strong>{event.summary}</strong><span>{event.actor.id || 'Unauthenticated / system'} · {event.type}</span></span>
      <span className={`audit-outcome audit-outcome--${event.outcome}`}>{event.outcome}</span>
      <time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time>
    </summary>
    <div className="audit-detail">
      {loading && <p role="status">Loading details…</p>}
      {error && <p role="alert">{error} <button onClick={() => expand(true)}>Retry</button></p>}
      <p className="audit-note">Operation {event.operationId}{event.draftId ? ` · Draft ${event.draftId}` : ''}</p>
      <div className="audit-links">
        {event.workspaceId && <button className="btn btn-ghost btn-sm" onClick={() => onOpenWorkspace(event.workspaceId)}>Open workspace</button>}
        {event.workflowId && <button className="btn btn-ghost btn-sm" onClick={() => onOpenWorkflow(event.workflowId, event.workspaceId)}>Open workflow</button>}
        {event.submissionId && <button className="btn btn-ghost btn-sm" onClick={() => onOpenSubmission(event.submissionId).catch((err) => setError(err.message))}>Open request</button>}
      </div>
      {details?.workflows && <><h3>{event.type.includes('publish') || event.type === 'workflow.edited' ? 'What was saved' : 'What was generated'}</h3>
        {details.workflows.map((wf, index) => <details className="audit-workflow" key={wf.tempId || wf.id || index}>
          <summary>{wf.name} · {wf.fields?.length || 0} fields · {wf.steps?.length || 0} steps{wf.source ? ` · ${wf.source === 'mock' ? 'Cached / mock' : 'AI'}` : ''}{wf.status ? ` · ${wf.status}` : ''}</summary>
          {wf.error && <p>{wf.error}</p>}
          {wf.warnings?.map((warning, i) => <p key={i}>{typeof warning === 'string' ? warning : JSON.stringify(warning)}</p>)}
          {wf.validation && <p>Validation: {wf.validation.ok ? 'Passed' : JSON.stringify(wf.validation.errors)}</p>}
          <ul>{wf.fields?.map((field) => <li key={field.key}>{field.label} — {field.type}{field.required ? ', required' : ''}{field.options ? ` (${field.options.join(', ')})` : ''}</li>)}</ul>
          <ol>{wf.steps?.map((step) => <li key={step.id}>{step.label} · {step.type}{step.approverRole ? `: ${step.approverRole}` : ''}{step.status ? `: ${step.status}` : ''}{step.to ? `: ${step.to}` : ''}{step.when ? ` · only if ${step.when.field} ${step.when.op} ${step.when.value}` : ''}</li>)}</ol>
          {wf.id && <button className="btn btn-ghost btn-sm" onClick={() => onOpenWorkflow(wf.id, event.workspaceId)}>Open saved workflow</button>}
        </details>)}
      </>}
      {details && <dl className="audit-metadata">{Object.entries(details).filter(([key, value]) => key !== 'workflows' && value !== undefined && value !== null && (!Array.isArray(value) || value.length > 0)).map(([key, value]) => <div key={key}><dt>{key.replace(/([A-Z])/g, ' $1')}</dt><dd>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd></div>)}</dl>}
    </div>
  </details></li>;
}
