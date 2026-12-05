import { useCallback, useEffect, useState } from 'react';
import { listSubmissions } from '../api.js';
import { FrameTopbar } from '../components/AppFrame.jsx';
import StatusPill from '../components/StatusPill.jsx';
import { formatDate, formatTime, formatValue } from '../format.js';
import './RequestsScreen.css';

// Lists submissions across workflows:
// - mode="mine": My Requests (the signed-in account's own submissions)
// - mode="all":  All Requests (ADMIN view of every submission across every status)
export default function RequestsScreen({ mode, refreshKey, workspaces = [], standalone = null, onOpenSubmission }) {
  const [submissions, setSubmissions] = useState(null);
  const [workspaceFilter, setWorkspaceFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isAll = mode === 'all';
  const section = isAll ? 'All Requests' : 'My Requests';
  const current = isAll ? 'All submissions' : 'Your submissions';

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const body = await listSubmissions({
        ...(isAll ? {} : { mine: true }),
        ...(workspaceFilter ? { workspaceId: workspaceFilter } : {}),
      });
      setSubmissions(body.submissions);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [isAll, workspaceFilter]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  return (
    <>
      <FrameTopbar
        section={section}
        current={current}
        actions={
          <div className="req-topbar-actions">
            {(workspaces.length > 0 || standalone?.workflows?.length > 0) && (
              <select
                aria-label="Filter by workspace"
                className="input req-ws-filter"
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
            <button type="button" className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        }
      />

      <div className="pane-body req-body">
        <div className="group-head">
          <p className="label">{isAll ? 'All requests' : 'My requests'}</p>
          {submissions && <span className="group-count">{submissions.length}</span>}
        </div>

        {error && (
          <div className="banner-error req-banner" role="alert">
            <p className="banner-error-text">{error}</p>
            <button type="button" className="btn btn-secondary btn-sm banner-retry" onClick={load}>
              Try again
            </button>
          </div>
        )}

        {!error && !submissions && (
          <div className="req-skeleton" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <span key={i} className="skeleton" style={{ height: 48 }} />
            ))}
          </div>
        )}

        {submissions && submissions.length === 0 && (
          <p className="empty-note">
            {isAll ? 'No requests yet.' : "You haven't submitted any requests yet."}
          </p>
        )}

        {submissions && submissions.length > 0 && (
          <ul className="req-list">
            {submissions.map((sub) => {
              const firstValue = formatValue(Object.values(sub.data || {})[0]);
              return (
                <li key={sub.id}>
                  <button type="button" className="req-row" onClick={() => onOpenSubmission(sub)}>
                    <StatusPill status={sub.status} label={sub.statusLabel} />
                    <span className="req-workflow-wrap">
                      <span className="req-workflow">{sub.workflowName}</span>
                      {sub.workspaceName && <span className="ws-badge">{sub.workspaceName}</span>}
                    </span>
                    <span className="req-summary">
                      {isAll && sub.submittedBy ? `${firstValue} · ${sub.submittedBy}` : firstValue}
                    </span>
                    <span className="req-meta">
                      {isAll && sub.status === 'pending_approval' && sub.waitingForRole && (
                        <span className={`req-role req-role--${sub.waitingForRole.toLowerCase()}`}>
                          {sub.waitingForRole}
                        </span>
                      )}
                      <span className="req-id mono">{sub.id}</span>
                    </span>
                    <span className="req-time">
                      {formatDate(sub.createdAt)} · {formatTime(sub.createdAt)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
