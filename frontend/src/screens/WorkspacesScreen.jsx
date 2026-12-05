import { useCallback, useEffect, useState } from 'react';
import {
  generateWorkspaceWorkflow, getWorkspace, listWorkspaces, publishWorkspaceWorkflow,
} from '../api.js';
import { FrameTopbar } from '../components/AppFrame.jsx';
import { FlowIcon, FolderIcon, PlusIcon, TickIcon } from '../components/Icons.jsx';
import StepCard from '../components/StepCard.jsx';
import TracePanel from '../components/TracePanel.jsx';
import { formatDate, formatTime } from '../format.js';
import { WorkflowDetail } from './WorkflowsScreen.jsx';
import './WorkflowsScreen.css';
import './WorkspacesScreen.css';

// Workspaces screen:
// - Neither workspaceId nor workflowId → Workspaces directory (published workspaces + Standalone Workflows)
// - workspaceId only → Workspace Overview (stats, workflow cards, ADMIN "Add Workflow")
// - workflowId → WorkflowDetail with breadcrumbs (Workspaces / <Workspace> / <Workflow>)
export default function WorkspacesScreen({
  user,
  workspaceId,
  workflowId,
  workspaces = [],
  standalone = null,
  submissionsRefreshKey,
  workspacesRefreshKey,
  onSelectWorkspace,
  onSelectWorkflow,
  onOpenSubmission,
  onWorkspacesChanged,
}) {
  if (workflowId) {
    const activeGroup = workspaceId === 'standalone'
      ? (standalone || { id: 'standalone', name: 'Standalone Workflows' })
      : workspaces.find((w) => w.id === workspaceId)
        || workspaces.find((w) => w.workflows?.some((wf) => wf.id === workflowId))
        || (standalone?.workflows?.some((wf) => wf.id === workflowId)
          ? { id: 'standalone', name: 'Standalone Workflows' }
          : null);

    const breadcrumbs = [{ label: 'Workflows', onClick: () => onSelectWorkspace(null) }];
    if (activeGroup) {
      breadcrumbs.push({
        label: activeGroup.name,
        onClick: () => onSelectWorkspace(activeGroup.id),
      });
    }

    return (
      <WorkflowDetail
        key={workflowId}
        workflowId={workflowId}
        submissionsRefreshKey={submissionsRefreshKey}
        breadcrumbs={breadcrumbs}
        onBack={() => (activeGroup ? onSelectWorkspace(activeGroup.id) : onSelectWorkspace(null))}
        onOpenSubmission={onOpenSubmission}
      />
    );
  }

  if (workspaceId) {
    return (
      <WorkspaceOverview
        key={workspaceId}
        user={user}
        workspaceId={workspaceId}
        submissionsRefreshKey={submissionsRefreshKey}
        workspacesRefreshKey={workspacesRefreshKey}
        onBack={() => onSelectWorkspace(null)}
        onSelectWorkflow={(wfId) => onSelectWorkflow(wfId, workspaceId)}
        onWorkspacesChanged={onWorkspacesChanged}
      />
    );
  }

  return (
    <WorkspacesDirectory
      canBuild={user?.role === 'ADMIN'}
      workspacesRefreshKey={workspacesRefreshKey}
      submissionsRefreshKey={submissionsRefreshKey}
      onSelectWorkspace={onSelectWorkspace}
      onSelectWorkflow={onSelectWorkflow}
    />
  );
}

// ---------------------------------------------------------------- Directory
function WorkspacesDirectory({
  canBuild,
  workspacesRefreshKey,
  submissionsRefreshKey,
  onSelectWorkspace,
  onSelectWorkflow,
}) {
  const [data, setData] = useState(null); // { workspaces, standalone }
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    listWorkspaces()
      .then((body) => setData(body))
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    load();
  }, [load, workspacesRefreshKey, submissionsRefreshKey]);

  const workspaces = data?.workspaces || [];
  const standalone = data?.standalone || null;

  return (
    <>
      <FrameTopbar section="Workflows" current="All workflows" />
      <div className="pane-body wf-list-body">
        {error && (
          <div className="banner-error" role="alert">
            <p className="banner-error-text">{error}</p>
            <button type="button" className="btn btn-secondary btn-sm banner-retry" onClick={load}>
              Try again
            </button>
          </div>
        )}

        {!error && !data && (
          <div className="wf-grid" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <span key={i} className="skeleton" style={{ height: 148 }} />
            ))}
          </div>
        )}

        {data && (
          <div className="ws-dir-sections">
            {workspaces.length > 0 && (
            <section aria-label="Published workspaces">
              <div className="group-head">
                <p className="label">Workspaces</p>
                <span className="group-count">{workspaces.length}</span>
              </div>

              {(
                <ul className="wf-grid">
                  {workspaces.map((ws) => (
                    <li key={ws.id}>
                      <button type="button" className="wf-card ws-dir-card" onClick={() => onSelectWorkspace(ws.id)}>
                        <span className="ws-dir-card-top">
                          <span className="wf-card-id">#{ws.id}</span>
                          <span className="ws-mode-tag">{ws.mode === 'multi' ? 'Multi' : 'Single'}</span>
                        </span>
                        <span className="wf-card-title">
                          <span className="wf-card-icon" aria-hidden="true">
                            <FolderIcon />
                          </span>
                          {ws.name}
                        </span>
                        <span className="wf-card-desc">{ws.description}</span>
                        <span className="wf-card-meta">
                          {ws.workflowCount} workflow{ws.workflowCount === 1 ? '' : 's'} · {ws.stats?.total ?? 0} visible request{ws.stats?.total === 1 ? '' : 's'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            )}

            {workspaces.length === 0 && !(standalone?.workflows?.length > 0) && (
              <p className="empty-note ws-dir-empty">
                {canBuild ? 'No workflows yet. Use Build to create one.' : 'No workflows published yet.'}
              </p>
            )}

            {standalone && standalone.workflows?.length > 0 && (
              <section aria-label="Standalone workflows">
                <div className="group-head">
                  <p className="label">{workspaces.length > 0 ? 'Standalone workflows' : 'Published'}</p>
                  <span className="group-count">{standalone.workflows.length}</span>
                  {workspaces.length > 0 && <button
                    type="button"
                    className="btn btn-ghost btn-sm ws-dir-overview-link"
                    onClick={() => onSelectWorkspace('standalone')}
                  >
                    Open overview
                  </button>}
                </div>

                <ul className="wf-grid">
                  {standalone.workflows.map((wf) => (
                    <li key={wf.id}>
                      <button
                        type="button"
                        className="wf-card"
                        onClick={() => onSelectWorkflow(wf.id, 'standalone')}
                      >
                        <span className="wf-card-id">#{wf.id}</span>
                        <span className="wf-card-title">
                          <span className="wf-card-icon" aria-hidden="true">
                            <FlowIcon />
                          </span>
                          {wf.name}
                        </span>
                        <span className="wf-card-desc">{wf.description}</span>
                        <span className="wf-card-meta">
                          {wf.fieldCount} fields · {wf.stepCount} steps
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Workspace Overview
function WorkspaceOverview({
  user,
  workspaceId,
  submissionsRefreshKey,
  workspacesRefreshKey,
  onBack,
  onSelectWorkflow,
  onWorkspacesChanged,
}) {
  const [workspace, setWorkspace] = useState(null);
  const [error, setError] = useState('');
  const [addOpen, setAddOpen] = useState(false);

  const load = useCallback(() => {
    setError('');
    getWorkspace(workspaceId)
      .then((body) => setWorkspace(body.workspace))
      .catch((err) => setError(err.message));
  }, [workspaceId]);

  useEffect(() => {
    load();
  }, [load, submissionsRefreshKey, workspacesRefreshKey]);

  const isAdmin = user?.role === 'ADMIN';
  const canAdd = isAdmin && workspace && !workspace.isStandalone;

  return (
    <>
      <FrameTopbar
        breadcrumbs={[
          { label: 'Workflows', onClick: onBack },
          { label: workspace ? workspace.name : 'Loading...' },
        ]}
        actions={
          <div className="ws-overview-actions">
            {canAdd && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setAddOpen((v) => !v)}
              >
                <PlusIcon size={13} />
                {addOpen ? 'Close Add Workflow' : 'Add Workflow'}
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
              Refresh
            </button>
          </div>
        }
      />

      <div className="pane-body ws-ov-body">
        {error && (
          <div className="banner-error" role="alert">
            <p className="banner-error-text">{error}</p>
            <button type="button" className="btn btn-secondary btn-sm banner-retry" onClick={load}>
              Try again
            </button>
          </div>
        )}

        {!error && !workspace && (
          <div className="ws-ov-skeleton" aria-busy="true">
            <span className="skeleton" style={{ height: 108 }} />
            <div className="wf-grid">
              {[0, 1, 2].map((i) => (
                <span key={i} className="skeleton" style={{ height: 150 }} />
              ))}
            </div>
          </div>
        )}

        {workspace && (
          <div className="ws-ov-content">
            {/* Header card */}
            <header className="ws-ov-header">
              <div className="ws-ov-header-main">
                <span className="pane-tile" aria-hidden="true">
                  <FolderIcon size={22} />
                </span>
                <div className="ws-ov-header-text">
                  <div className="ws-ov-badges">
                    <span className="pane-id">#{workspace.id}</span>
                    <span className="ws-mode-tag">
                      {workspace.isStandalone
                        ? 'Standalone'
                        : workspace.mode === 'multi'
                          ? 'Multi-workflow'
                          : 'Single-workflow'}
                    </span>
                    {workspace.createdBy && (
                      <span className="ws-ov-meta-item mono">by {workspace.createdBy}</span>
                    )}
                    {workspace.createdAt && (
                      <span className="ws-ov-meta-item">
                        {formatDate(workspace.createdAt)} · {formatTime(workspace.createdAt)}
                      </span>
                    )}
                  </div>
                  <h2 className="pane-title">{workspace.name}</h2>
                  <p className="pane-desc">{workspace.description}</p>
                </div>
              </div>

              <div className="ws-stats-grid" aria-label="Workspace statistics">
                <StatBox label="Workflows" value={workspace.workflowCount} />
                <StatBox label="Visible requests" value={workspace.stats?.total ?? 0} />
                <StatBox label="Pending approvals" value={workspace.stats?.pending ?? 0} tone="warning" />
                <StatBox label="Completed" value={workspace.stats?.completed ?? 0} tone="success" />
                <StatBox label="Rejected" value={workspace.stats?.rejected ?? 0} tone="danger" />
              </div>
            </header>

            {/* Admin Add Workflow inline drawer */}
            {canAdd && addOpen && (
              <AddWorkflowPanel
                workspace={workspace}
                onClose={() => setAddOpen(false)}
                onAdded={() => {
                  setAddOpen(false);
                  load();
                  onWorkspacesChanged?.();
                }}
              />
            )}

            {/* Workflow cards */}
            <section aria-label="Workspace workflows">
              <div className="group-head">
                <p className="label">Workflows</p>
                <span className="group-count">{workspace.workflows?.length || 0}</span>
              </div>

              {(!workspace.workflows || workspace.workflows.length === 0) ? (
                <p className="empty-note">No workflows in this workspace yet.</p>
              ) : (
                <ul className="wf-grid">
                  {workspace.workflows.map((wf) => (
                    <li key={wf.id}>
                      <button type="button" className="wf-card ws-wf-card" onClick={() => onSelectWorkflow(wf.id)}>
                        <span className="wf-card-id">#{wf.id}</span>
                        <span className="wf-card-title">
                          <span className="wf-card-icon" aria-hidden="true">
                            <FlowIcon />
                          </span>
                          {wf.name}
                        </span>
                        <span className="wf-card-desc">{wf.description}</span>
                        <span className="wf-card-meta">
                          {wf.fieldCount} fields · {wf.approvalCount ?? 0} approval{(wf.approvalCount ?? 0) === 1 ? '' : 's'} · {wf.stepCount} steps
                        </span>
                        <span className="ws-wf-stats">
                          <span>{wf.stats?.total ?? 0} total</span>
                          <span>·</span>
                          <span>{wf.stats?.pending ?? 0} pending</span>
                          <span>·</span>
                          <span>{wf.stats?.completed ?? 0} done</span>
                          <span>·</span>
                          <span>{wf.stats?.rejected ?? 0} rejected</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </>
  );
}

function StatBox({ label, value, tone }) {
  return (
    <div className={`ws-stat-box${tone ? ` ws-stat-box--${tone}` : ''}`}>
      <span className="ws-stat-label">{label}</span>
      <strong className="ws-stat-value">{value}</strong>
    </div>
  );
}

// ---------------------------------------------------------------- Add Workflow Drawer
function AddWorkflowPanel({ workspace, onClose, onAdded }) {
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [draft, setDraft] = useState(null);
  const [name, setName] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');

  const trimmedLen = prompt.trim().length;
  const overLimit = prompt.length > 10000;
  const canGenerate = trimmedLen >= 10 && !overLimit && !generating && !publishing;

  async function handleGenerate(e) {
    e.preventDefault();
    if (!canGenerate) return;
    setGenerating(true);
    setError('');
    setDraft(null);
    try {
      const body = await generateWorkspaceWorkflow(workspace.id, prompt.trim());
      setDraft(body.draft);
      setName(body.draft.workflow?.name || '');
    } catch (err) {
      setError(err.message);
    } finally {
      setGenerating(false);
    }
  }

  async function handlePublish() {
    if (!draft || !name.trim() || publishing) return;
    setPublishing(true);
    setError('');
    try {
      await publishWorkspaceWorkflow(workspace.id, { draftId: draft.id, name: name.trim() });
      onAdded();
    } catch (err) {
      setError(err.message);
    } finally {
      setPublishing(false);
    }
  }

  return (
    <section className="ws-add-panel" aria-label="Add workflow to workspace">
      <div className="ws-add-head">
        <div>
          <p className="label">Add workflow to {workspace.name}</p>
          <p className="ws-add-sub">
            Describe an additional process in plain English. Existing workflows and submissions remain untouched.
          </p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={generating || publishing}>
          Cancel
        </button>
      </div>

      <form className="ws-add-form" onSubmit={handleGenerate}>
        <textarea
          className={`input${overLimit ? ' is-invalid' : ''}`}
          rows={3}
          placeholder="e.g. Sponsors submit sponsorship proposals with company name, tier, and budget amount requiring faculty and principal approval..."
          value={prompt}
          onChange={(e) => {
            setPrompt(e.target.value);
            if (error) setError('');
          }}
          disabled={generating || publishing}
        />
        <div className="ws-add-actions">
          <span className={`build-char-count mono${overLimit ? ' is-over' : ''}`}>
            {prompt.length.toLocaleString()} / 10,000
          </span>
          <button type="submit" className="btn btn-secondary btn-sm" disabled={!canGenerate}>
            {generating ? 'Generating workflow...' : 'Generate Workflow'}
          </button>
        </div>
      </form>

      {error && (
        <div className="banner-error" role="alert">
          <p className="banner-error-text">{error}</p>
        </div>
      )}

      {draft && draft.workflow && (
        <div className="ws-add-preview">
          <div className="ws-add-preview-top">
            <div className="wf-field" style={{ flex: 1 }}>
              <label htmlFor="ws-add-name" className="label">
                Workflow name
              </label>
              <input
                id="ws-add-name"
                type="text"
                className="input wf-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={publishing}
              />
            </div>
            <span className="ws-draft-status is-ready">
              <TickIcon size={11} /> Valid ({draft.workflow.fields.length} fields · {draft.workflow.steps.length} steps)
            </span>
            {draft.source === 'mock' && <span className="label build-cached">Cached</span>}
          </div>

          {draft.warnings?.length > 0 && (
            <div className="banner-warning">
              {draft.warnings.map((w) => (
                <p key={w} className="banner-warning-text">
                  • {w}
                </p>
              ))}
            </div>
          )}

          <div className="ws-draft-preview-grid">
            <div>
              <p className="label ws-preview-heading">Steps</p>
              <ol className="wf-step-list">
                {draft.workflow.steps.map((step) => (
                  <li key={step.id}>
                    <StepCard step={step} />
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <p className="label ws-preview-heading">Fields ({draft.workflow.fields.length})</p>
              <ul className="build-fields">
                {draft.workflow.fields.map((field) => (
                  <li key={field.key} className="build-field">
                    <span className="build-field-label">
                      {field.label}
                      {field.required && <span className="build-required">*</span>}
                    </span>
                    <span className="build-field-key mono">{field.key}</span>
                    <span className="build-field-type mono">{field.type}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {draft.workflowTrace?.length > 0 && (
            <details className="ws-draft-trace-details">
              <summary className="label">Agent trace ({draft.workflowTrace.length} events)</summary>
              <div className="ws-draft-trace-inner">
                <TracePanel trace={draft.workflowTrace} immediate />
              </div>
            </details>
          )}

          <div className="ws-add-publish-row">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!name.trim() || publishing}
              onClick={handlePublish}
            >
              {publishing ? 'Adding...' : 'Add to Workspace'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
