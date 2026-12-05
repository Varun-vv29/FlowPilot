import { useCallback, useEffect, useState } from 'react';
import { decide, getWorkflow, listApprovals, vetoSubmission } from '../api.js';
import { FrameTopbar } from '../components/AppFrame.jsx';
import { formatTime, formatValue } from '../format.js';
import './InboxScreen.css';

// Inbox: requests waiting for the signed-in role (FACULTY/HOD/PRINCIPAL), or every pending
// request for ADMIN (with the assigned role shown on each row).
// Decisions bind to the displayed stepId; after a decision or veto, show a receipt and refresh.
export default function InboxScreen({ role, workspaces = [], standalone = null }) {
  const [submissions, setSubmissions] = useState(null); // null = loading
  const [workflows, setWorkflows] = useState({}); // workflowId → workflow (for field labels)
  const [workspaceFilter, setWorkspaceFilter] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null); // { kind: 'receipt' | 'stale', text: string }
  const [openId, setOpenId] = useState(null); // the expanded row

  const isAdmin = role === 'ADMIN';
  const heading = isAdmin ? 'All pending requests' : `Waiting for ${role}`;

  // GET /api/approvals (role comes from the session cookie), then workflows for field labels
  const load = useCallback(async () => {
    try {
      const body = await listApprovals({ workspaceId: workspaceFilter || undefined });
      const ids = [...new Set(body.submissions.map((s) => s.workflowId))];
      const found = await Promise.all(ids.map((id) => getWorkflow(id).then((b) => b.workflow).catch(() => null)));
      setWorkflows(Object.fromEntries(ids.map((id, i) => [id, found[i]])));
      setSubmissions(body.submissions);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [workspaceFilter]);

  // Refresh every time the Inbox opens (no polling)
  useEffect(() => {
    setSubmissions(null);
    setOpenId(null);
    setNotice(null);
    load();
  }, [load]);

  function retry() {
    setError('');
    setSubmissions(null);
    load();
  }

  function handleDecided(action, sub) {
    setOpenId(null);
    let text;
    if (action === 'veto') {
      text = `Rejected by ADMIN · ${sub.workflowName} (${sub.id}).`;
    } else if (action === 'approve') {
      text = sub.status === 'completed'
        ? `Approved · ${sub.workflowName} (${sub.id}). Status: ${sub.statusLabel}.`
        : `Approved · ${sub.workflowName} (${sub.id}). ${sub.statusLabel}.`;
    } else {
      text = `Rejected · ${sub.workflowName} (${sub.id}). ${sub.statusLabel}.`;
    }
    setNotice({ kind: 'receipt', text });
    load();
  }

  function handleAlreadyHandled() {
    setOpenId(null);
    setNotice({
      kind: 'stale',
      text: 'This request was already handled by someone else. The inbox has been refreshed.',
    });
    load();
  }

  return (
    <>
      <FrameTopbar
        section="Inbox"
        current={heading}
        actions={
          <div className="ib-topbar-actions">
            {(workspaces.length > 0 || standalone?.workflows?.length > 0) && (
              <select
                aria-label="Filter by workspace"
                className="input ib-ws-filter"
                value={workspaceFilter}
                onChange={(e) => setWorkspaceFilter(e.target.value)}
              >
                <option value="">All workspaces</option>
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))}
                {standalone?.workflows?.length > 0 && (
                  <option value="standalone">Standalone Workflows</option>
                )}
              </select>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
              Refresh
            </button>
          </div>
        }
      />
      <div className="pane-body ib-body">
        <div className="group-head">
          <p className="label">{heading}</p>
          {submissions && <span className="group-count">{submissions.length}</span>}
        </div>

        {notice && (
          <div className={`ib-notice ib-notice--${notice.kind}`} role="status">
            <p className="ib-notice-text">{notice.text}</p>
          </div>
        )}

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

        {submissions && submissions.length === 0 && (
          <p className="empty-note">{isAdmin ? 'No pending requests.' : `Nothing waiting for ${role}.`}</p>
        )}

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
                onAlreadyHandled={handleAlreadyHandled}
              />
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

// One request: summary line with assigned role tag, expanding into submitted data and actions
function InboxRow({ submission, workflow, role, open, onToggle, onDecided, onAlreadyHandled }) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(''); // 'approve' | 'reject' | 'veto'
  const [error, setError] = useState('');

  const rows = dataRows(submission, workflow);
  const waiting = submission.timeline.find((entry) => entry.result === 'waiting');
  const assignedRole = submission.waitingForRole || waiting?.by || 'ADMIN';
  const assignedToMe = submission.waitingForRole === role;
  const canVetoPending = role === 'ADMIN' && !assignedToMe;
  const panelId = `ib-panel-${submission.id}`;

  async function decideNow(decision) {
    setBusy(decision);
    setError('');
    try {
      const body = await decide(submission.id, {
        decision,
        comment: comment.trim(),
        stepId: submission.currentStepId,
      });
      onDecided(decision, body.submission);
    } catch (err) {
      if (err.status === 404 || err.status === 409) {
        onAlreadyHandled();
      } else {
        setError(err.message);
      }
    } finally {
      setBusy('');
    }
  }

  async function vetoNow() {
    setBusy('veto');
    setError('');
    try {
      const body = await vetoSubmission(submission.id, { comment: comment.trim() });
      onDecided('veto', body.submission);
    } catch (err) {
      if (err.status === 404 || err.status === 409) {
        onAlreadyHandled();
      } else {
        setError(err.message);
      }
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
        <span className="ib-name-wrap">
          <span className="ib-name">{submission.workflowName}</span>
          {submission.workspaceName && <span className="ws-badge">{submission.workspaceName}</span>}
        </span>
        <span className="ib-values">{rows.slice(0, 3).map((row) => row.value).join(' · ')}</span>
        <span className="ib-step">{waiting ? waiting.label : submission.statusLabel}</span>
        <span className={`ib-role ib-role--${assignedRole.toLowerCase()}`}>{assignedRole}</span>
        <span className="ib-time">{formatTime(waiting ? waiting.at : submission.updatedAt)}</span>
      </button>

      {open && (
        <div className="ib-panel" id={panelId}>
          <dl className="facts">
            {submission.workspaceName && (
              <div className="fact">
                <dt>Workspace</dt>
                <dd>{submission.workspaceName}</dd>
              </div>
            )}
            {submission.submittedBy && (
              <div className="fact">
                <dt>Submitted by</dt>
                <dd className="mono">{submission.submittedBy}</dd>
              </div>
            )}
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
              placeholder={canVetoPending ? 'Reason for rejection (optional)...' : 'Add a note for the requester...'}
              onChange={(e) => setComment(e.target.value)}
              disabled={!!busy}
            />

            {error && (
              <div className="banner-error" role="alert">
                <p className="banner-error-text">{error}</p>
              </div>
            )}

            <div className="ib-actions">
              {assignedToMe && (
                <>
                  <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => decideNow('approve')}>
                    {busy === 'approve' ? 'Approving...' : 'Approve'}
                  </button>
                  <button type="button" className="btn btn-danger" disabled={!!busy} onClick={() => decideNow('reject')}>
                    {busy === 'reject' ? 'Rejecting...' : 'Reject'}
                  </button>
                </>
              )}
              {canVetoPending && (
                <button type="button" className="btn btn-danger" disabled={!!busy} onClick={vetoNow}>
                  {busy === 'veto' ? 'Rejecting...' : 'Reject request'}
                </button>
              )}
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
