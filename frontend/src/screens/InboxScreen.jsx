import { useCallback, useEffect, useState } from 'react';
import { decide, getWorkflow, listApprovals } from '../api.js';
import { FrameTopbar } from '../components/AppFrame.jsx';
import { formatTime, formatValue } from '../format.js';
import './InboxScreen.css';

// Inbox (DESIGN.md → Screen 3): what is waiting for the current role.
// Each row expands into the full data, a comment box and Approve / Reject.
// Props:
//   role                – FACULTY, HOD, PRINCIPAL or ADMIN
//   onDecided(submission) – called with the submission returned by the decision (shows its detail)
export default function InboxScreen({ role, onDecided }) {
  const [submissions, setSubmissions] = useState(null); // null = loading
  const [workflows, setWorkflows] = useState({}); // workflowId → workflow (for field labels)
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null); // the expanded row

  // GET /api/approvals?role=..., then the workflows those submissions belong to
  const load = useCallback(async () => {
    try {
      const body = await listApprovals(role);
      const ids = [...new Set(body.submissions.map((s) => s.workflowId))];
      const found = await Promise.all(ids.map((id) => getWorkflow(id).then((b) => b.workflow).catch(() => null)));
      setWorkflows(Object.fromEntries(ids.map((id, i) => [id, found[i]])));
      setSubmissions(body.submissions);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [role]);

  // Refresh every time the Inbox opens or the role changes (no polling)
  useEffect(() => {
    setSubmissions(null);
    setOpenId(null);
    load();
  }, [load]);

  // "Try again" under a failed load
  function retry() {
    setError('');
    setSubmissions(null);
    load();
  }

  // A decision was made: show the returned submission's detail, then re-fetch the list
  function handleDecided(submission) {
    setOpenId(null);
    onDecided(submission);
    load();
  }

  return (
    <>
      <FrameTopbar section="Inbox" current={`Waiting for ${role}`} />
      <div className="pane-body ib-body">
        <div className="group-head">
          <p className="label">Waiting for {role}</p>
          {submissions && <span className="group-count">{submissions.length}</span>}
        </div>

        {error && (
          <div className="banner-error ib-banner" role="alert">
            <p className="banner-error-text">{error}</p>
            <button type="button" className="btn btn-secondary btn-sm banner-retry" onClick={retry}>
              Try again
            </button>
          </div>
        )}

        {!error && !submissions && (
          <div className="ib-list" aria-busy="true">
            {[0, 1].map((i) => (
              <span key={i} className="skeleton" style={{ height: 56 }} />
            ))}
          </div>
        )}

        {submissions && submissions.length === 0 && <p className="empty-note">Nothing waiting for {role}.</p>}

        {submissions && submissions.length > 0 && (
          <ul className="ib-list">
            {submissions.map((sub) => (
              <InboxRow
                key={sub.id}
                submission={sub}
                workflow={workflows[sub.workflowId]}
                role={role}
                open={openId === sub.id}
                onToggle={() => setOpenId(openId === sub.id ? null : sub.id)}
                onDecided={handleDecided}
                onStale={load}
              />
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

// One request: a summary line that expands into the data table and the decision controls
function InboxRow({ submission, workflow, role, open, onToggle, onDecided, onStale }) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(''); // 'approve' | 'reject' while the request runs
  const [error, setError] = useState('');

  const rows = dataRows(submission, workflow);
  const waiting = submission.timeline.find((entry) => entry.result === 'waiting');
  const panelId = `ib-panel-${submission.id}`;

  async function decideNow(decision) {
    setBusy(decision);
    setError('');
    try {
      const body = await decide(submission.id, { role, decision, comment: comment.trim() });
      onDecided(body.submission);
    } catch (err) {
      setError(err.message);
      // 409 = someone already decided it: refresh the list so the stale row goes away
      if (err.status === 409) onStale();
    } finally {
      setBusy('');
    }
  }

  return (
    <li className={`ib-item${open ? ' is-open' : ''}`}>
      <button type="button" className="ib-head" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
        <svg className="ib-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M4.5 3l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="ib-name">{submission.workflowName}</span>
        <span className="ib-values">{rows.slice(0, 3).map((row) => row.value).join(' · ')}</span>
        <span className="ib-step">{waiting ? waiting.label : submission.statusLabel}</span>
        <span className="ib-time">{formatTime(waiting ? waiting.at : submission.updatedAt)}</span>
      </button>

      {open && (
        <div className="ib-panel" id={panelId}>
          <dl className="facts">
            {rows.map((row) => (
              <div key={row.key} className="fact">
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>

          <div className="ib-decision">
            <label className="wf-label" htmlFor={`ib-comment-${submission.id}`}>
              Comment <span className="ib-optional">(optional)</span>
            </label>
            <textarea
              id={`ib-comment-${submission.id}`}
              className="input ib-comment"
              rows={2}
              value={comment}
              placeholder="Add a note for the student..."
              onChange={(e) => setComment(e.target.value)}
              disabled={!!busy}
            />

            {error && (
              <div className="banner-error" role="alert">
                <p className="banner-error-text">{error}</p>
              </div>
            )}

            <div className="ib-actions">
              <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => decideNow('approve')}>
                {busy === 'approve' ? 'Approving...' : 'Approve'}
              </button>
              <button type="button" className="btn btn-danger" disabled={!!busy} onClick={() => decideNow('reject')}>
                {busy === 'reject' ? 'Rejecting...' : 'Reject'}
              </button>
            </div>
          </div>
        </div>
      )}
    </li>
  );
}

// The workflow's fields in order with their labels (missing values as "–"), then any extra
// keys. Without the workflow the keys are shown prettified.
function dataRows(submission, workflow) {
  const data = submission.data || {};
  const rows = [];
  const seen = new Set();
  if (workflow) {
    for (const field of workflow.fields) {
      seen.add(field.key);
      rows.push({ key: field.key, label: field.label, value: formatValue(data[field.key], field) });
    }
  }
  for (const key of Object.keys(data)) {
    if (seen.has(key)) continue;
    const text = key.replace(/_/g, ' ');
    rows.push({ key, label: text.charAt(0).toUpperCase() + text.slice(1), value: formatValue(data[key]) });
  }
  return rows;
}
