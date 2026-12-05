import { useEffect, useState } from 'react';
import { getSubmission, getWorkflow, vetoSubmission } from '../api.js';
import { FrameTopbar } from '../components/AppFrame.jsx';
import { CrossIcon, SparkIcon, TickIcon } from '../components/Icons.jsx';
import StatusPill from '../components/StatusPill.jsx';
import { formatDate, formatTime, formatValue } from '../format.js';
import './SubmissionDetail.css';

// Submission detail: left pane = header, status pill, submitted data;
// right pane = optional Admin veto confirmation panel, timeline (incl. Admin override), and message card.
export default function SubmissionDetail({ submission: initial, section, user, onBack, onUpdated }) {
  const [submission, setSubmission] = useState(initial);
  const [workflow, setWorkflow] = useState(null); // for the field labels
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Admin veto state (available for pending or completed requests when signed in as ADMIN)
  const [vetoOpen, setVetoOpen] = useState(false);
  const [vetoComment, setVetoComment] = useState('');
  const [vetoing, setVetoing] = useState(false);
  const [vetoError, setVetoError] = useState('');

  const canVeto = user?.role === 'ADMIN' && submission.status !== 'rejected';
  const isCompleted = submission.status === 'completed';

  // The workflow gives us the field labels for the data table
  useEffect(() => {
    getWorkflow(submission.workflowId)
      .then((body) => setWorkflow(body.workflow))
      .catch(() => setWorkflow(false)); // no labels: fall back to the keys
  }, [submission.workflowId]);

  // Refresh button: re-fetch GET /api/submissions/:id
  async function handleRefresh() {
    setRefreshing(true);
    setError('');
    try {
      const body = await getSubmission(submission.id);
      setSubmission(body.submission);
      onUpdated?.(body.submission);
    } catch (err) {
      setError(err.message);
    } finally {
      setRefreshing(false);
    }
  }

  async function handleConfirmVeto(e) {
    e.preventDefault();
    setVetoing(true);
    setVetoError('');
    try {
      const body = await vetoSubmission(submission.id, { comment: vetoComment.trim() });
      setSubmission(body.submission);
      setVetoOpen(false);
      setVetoComment('');
      onUpdated?.(body.submission);
    } catch (err) {
      setVetoError(err.message);
      if (err.status === 409) handleRefresh();
    } finally {
      setVetoing(false);
    }
  }

  const rows = dataRows(submission, workflow);

  return (
    <>
      <FrameTopbar
        section={section}
        current={submission.id}
        onSection={onBack}
        actions={
          <>
            {canVeto && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  setVetoOpen((v) => !v);
                  setVetoError('');
                }}
                disabled={vetoing}
              >
                Reject request
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleRefresh}
              disabled={refreshing || vetoing}
            >
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </>
        }
      />

      <div className="pane-row">
        {/* Left: header + submitted data */}
        <aside className="pane-detail" aria-label="Submission">
          <div className="pane-head">
            <span className="pane-tile sub-tile" aria-hidden="true">
              <SparkIcon size={24} />
            </span>
            <div>
              <p className="pane-id">
                #{submission.id}
                {submission.workspaceName ? ` · ${submission.workspaceName}` : ''}
                {submission.submittedBy ? ` · ${submission.submittedBy}` : ''}
              </p>
              <h2 className="pane-title">{submission.workflowName}</h2>
              <div className="sub-status">
                <StatusPill status={submission.status} label={submission.statusLabel} />
                <span className="sub-when">
                  {formatDate(submission.createdAt)} · {formatTime(submission.createdAt)}
                </span>
              </div>
            </div>
          </div>

          {error && (
            <div className="banner-error" role="alert">
              <p className="banner-error-text">{error}</p>
            </div>
          )}

          <div className="sub-data">
            <p className="label">Submitted data</p>
            {workflow === null ? (
              <span className="skeleton" style={{ height: Math.max(1, Object.keys(submission.data || {}).length) * 32 }} />
            ) : (
              <dl className="facts">
                {rows.map((row) => (
                  <div key={row.key} className="fact">
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </aside>

        {/* Right: veto confirmation (if open), timeline + message */}
        <section className="pane-main" aria-label="Progress">
          <div className="pane-tabs">
            <span className="seg" aria-selected="true">
              Activity
            </span>
          </div>
          <div className="pane-body sub-body" data-scroll>
            {vetoOpen && canVeto && (
              <form className="sub-veto-panel" onSubmit={handleConfirmVeto}>
                <p className="sub-veto-title">
                  {isCompleted ? 'Confirm overturn of completed request' : 'Reject pending request'}
                </p>
                <p className="sub-veto-warn">
                  {isCompleted
                    ? 'This request is completed. Rejecting it overturns the approvals; the history is kept and the requester gets a rejection notice.'
                    : 'Reject this request as ADMIN. The current step will be marked rejected by ADMIN and the requester gets a rejection notice.'}
                </p>

                <label className="wf-label" htmlFor="sub-veto-comment">
                  Comment <span className="sub-optional">(optional)</span>
                </label>
                <textarea
                  id="sub-veto-comment"
                  className="input sub-veto-comment"
                  rows={2}
                  value={vetoComment}
                  placeholder="Reason for rejection (optional)..."
                  onChange={(e) => setVetoComment(e.target.value)}
                  disabled={vetoing}
                />

                {vetoError && (
                  <div className="banner-error" role="alert">
                    <p className="banner-error-text">{vetoError}</p>
                  </div>
                )}

                <div className="sub-veto-actions">
                  <button type="submit" className="btn btn-danger btn-sm" disabled={vetoing}>
                    {vetoing ? 'Rejecting...' : 'Confirm rejection'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={vetoing}
                    onClick={() => {
                      setVetoOpen(false);
                      setVetoError('');
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <ol className="sub-timeline">
              {submission.timeline.map((entry, index) => (
                <TimelineEntry
                  key={`${entry.stepId ?? 'override'}-${entry.result}-${index}`}
                  entry={entry}
                  last={index === submission.timeline.length - 1}
                />
              ))}
            </ol>

            {/* keyed by its text: an unchanged message doesn't replay its entrance on Refresh */}
            {submission.message && <MessageCard key={submission.message.text} message={submission.message} />}
          </div>
        </section>
      </div>
    </>
  );
}

// One timeline row: result icon on the rail, "label · [date · ]HH:MM" header, "by" + comment below
function TimelineEntry({ entry, last }) {
  const who = [entry.by && `by ${entry.by}`, entry.comment].filter(Boolean);
  const when = entry.type === 'override'
    ? `${formatDate(entry.at)} · ${formatTime(entry.at)}`
    : formatTime(entry.at);

  return (
    <li className={`sub-entry sub-entry--${entry.result}`}>
      <div className="sub-rail" aria-hidden="true">
        <span className="sub-mark">
          <ResultIcon result={entry.result} />
        </span>
        {!last && <span className="sub-line" />}
      </div>
      <div className="sub-content">
        <p className="sub-head">
          <span className="sub-label">{entry.label}</span>
          <span className="sub-sep">·</span>
          <span className="sub-time">{when}</span>
          <span className={`sub-result sub-result--${entry.result}`}>{RESULT_TEXT[entry.result] || entry.result}</span>
        </p>
        {who.length > 0 && (
          <p className="sub-by">
            {entry.by && <span className="sub-by-role">{entry.by}</span>}
            {entry.comment && <span className="sub-comment">{entry.by ? `“${entry.comment}”` : entry.comment}</span>}
          </p>
        )}
      </div>
    </li>
  );
}

const RESULT_TEXT = {
  waiting: 'Waiting',
  approved: 'Approved',
  rejected: 'Rejected',
  skipped: 'Skipped',
  done: 'Done',
};

// waiting = clock, approved = tick, rejected = cross, skipped = grey dash, done = dot (DESIGN.md)
function ResultIcon({ result }) {
  if (result === 'waiting') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16">
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 4.5V8l2.5 1.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (result === 'approved') return <TickIcon size={14} />;
  if (result === 'rejected') return <CrossIcon size={14} />;
  if (result === 'skipped') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16">
        <path d="M4 8h8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  // done: a dot
  return (
    <svg width="14" height="14" viewBox="0 0 16 16">
      <circle cx="8" cy="8" r="2.3" fill="currentColor" />
    </svg>
  );
}

// The drafted confirmation message: "Drafted by Gemini" if source = ai, else "Template"
function MessageCard({ message }) {
  const ai = message.source === 'ai';
  return (
    <article className="sub-message">
      <p className="label sub-message-label">
        <SparkIcon size={12} />
        {ai ? 'Drafted by Gemini' : 'Template'}
      </p>
      <p className="sub-message-text">{message.text}</p>
    </article>
  );
}

// Rows for the data table: the workflow's fields in order (missing values as "–"), then any
// extra keys. Without the workflow, the keys are shown prettified.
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
    rows.push({ key, label: prettify(key), value: formatValue(data[key]) });
  }
  return rows;
}

// "student_name" → "Student name"
function prettify(key) {
  const text = key.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
