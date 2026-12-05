import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  generateWorkspace, getSamples, getWorkspaceSamples,
  publishWorkspace, regenerateDraftWorkflow,
} from '../api.js';
import { FrameTopbar } from '../components/AppFrame.jsx';
import { AlertIcon, ChevronRight, FlowIcon, FolderIcon, RefreshIcon, TickIcon, TrashIcon } from '../components/Icons.jsx';
import StepCard from '../components/StepCard.jsx';
import TracePanel from '../components/TracePanel.jsx';
import WorkspaceTracePanel from '../components/WorkspaceTracePanel.jsx';
import './BuildScreen.css';

const MAX_PROMPT_CHARS = 10000;
const MIN_PROMPT_CHARS = 10;

// Admin Build screen: supports Single Workflow and Multiple Workflows workspace generation,
// honest post-completion trace playback, interactive draft review/editing, and atomic publication.
const BuildScreen = forwardRef(function BuildScreen({ active, onWorkspacePublished }, textareaRef) {
  const [mode, setMode] = useState('single'); // 'single' | 'multi' (opens on the one-workflow builder, as before)
  const [prompt, setPrompt] = useState('');
  const [singleSamples, setSingleSamples] = useState([]);
  const [multiSamples, setMultiSamples] = useState([]);
  const [samplesError, setSamplesError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [draft, setDraft] = useState(null); // server WorkspaceDraft
  const [workspaceName, setWorkspaceName] = useState('');
  const [workspaceDesc, setWorkspaceDesc] = useState('');
  const [draftWorkflows, setDraftWorkflows] = useState([]);
  const [expandedCards, setExpandedCards] = useState({});
  const [regeneratingId, setRegeneratingId] = useState(null);
  const [publishing, setPublishing] = useState(false);
  const [traceDone, setTraceDone] = useState(false);
  const [shown, setShown] = useState(0);
  const [view, setView] = useState('activity'); // 'activity' | 'review'
  const [error, setError] = useState('');
  const [publishError, setPublishError] = useState('');
  const [publishedNote, setPublishedNote] = useState(null);
  const bodyRef = useRef(null);
  const activityScroll = useRef(0);
  const publishingRef = useRef(false);

  useLayoutEffect(() => {
    if (active && view === 'activity' && bodyRef.current) {
      bodyRef.current.scrollTop = activityScroll.current;
    }
  }, [active, view]);

  useEffect(() => {
    Promise.all([
      getSamples().then((b) => setSingleSamples(b.samples || [])),
      getWorkspaceSamples().then((b) => setMultiSamples(b.samples || [])),
    ]).catch((err) => setSamplesError(err.message));
  }, []);

  function syncDraftState(nextDraft) {
    setDraft(nextDraft);
    setWorkspaceName(nextDraft?.name || '');
    setWorkspaceDesc(nextDraft?.description || '');
    setDraftWorkflows(nextDraft?.workflows || []);
    const initialExpanded = {};
    if (nextDraft?.workflows?.length === 1) {
      initialExpanded[nextDraft.workflows[0].tempId] = true;
    } else if (nextDraft?.workflows) {
      for (const wf of nextDraft.workflows) {
        if (wf.status === 'failed') initialExpanded[wf.tempId] = true;
      }
    }
    setExpandedCards(initialExpanded);
  }

  function handleBodyScroll(e) {
    if (view === 'activity') activityScroll.current = e.currentTarget.scrollTop;
  }

  function switchMode(nextMode) {
    if (generating || publishing) return;
    setMode(nextMode);
    setError('');
    setPublishError('');
  }

  function continueInSingleMode() {
    setMode('single');
    if (draft) {
      setDraft((prev) => (prev ? { ...prev, mode: 'single', singleProcessDetected: false } : prev));
    }
    setView('review');
  }

  const trimmedLength = prompt.trim().length;
  const overLimit = prompt.length > MAX_PROMPT_CHARS;
  const tooShort = trimmedLength > 0 && trimmedLength < MIN_PROMPT_CHARS;
  const canGenerate = trimmedLength >= MIN_PROMPT_CHARS && prompt.length <= MAX_PROMPT_CHARS && !generating && !publishing;

  async function handleGenerate() {
    if (!canGenerate) return;
    setGenerating(true);
    setError('');
    setPublishError('');
    setPublishedNote(null);
    setDraft(null);
    setDraftWorkflows([]);
    setTraceDone(false);
    setShown(0);
    activityScroll.current = 0;
    setView('activity');

    try {
      const body = await generateWorkspace({ prompt: prompt.trim(), mode });
      syncDraftState(body.draft);
    } catch (err) {
      setError(err.message);
    } finally {
      setGenerating(false);
    }
  }

  async function handleRegenerateWorkflow(tempId, customDescription) {
    if (!draft || regeneratingId || publishing) return;
    const item = draftWorkflows.find((w) => w.tempId === tempId);
    if (!item) return;

    setRegeneratingId(tempId);
    setPublishError('');
    try {
      const body = await regenerateDraftWorkflow(draft.id, tempId, {
        name: item.name,
        ...(customDescription !== undefined ? { description: customDescription } : {}),
      });
      // Preserve admin's local edits to other workflows while replacing the regenerated one
      const updatedRemote = body.draft.workflows.find((w) => w.tempId === tempId);
      setDraft(body.draft);
      setDraftWorkflows((prev) =>
        prev.map((w) => (w.tempId === tempId && updatedRemote ? updatedRemote : w)),
      );
      setExpandedCards((prev) => ({ ...prev, [tempId]: true }));
    } catch (err) {
      setPublishError(err.message);
    } finally {
      setRegeneratingId(null);
    }
  }

  function handleRemoveWorkflow(tempId) {
    setPublishError('');
    setDraftWorkflows((prev) => prev.filter((w) => w.tempId !== tempId));
  }

  function handleWorkflowNameChange(tempId, nextName) {
    setPublishError('');
    setDraftWorkflows((prev) => prev.map((w) => (w.tempId === tempId ? { ...w, name: nextName } : w)));
  }

  function handleWorkflowDescChange(tempId, nextDesc) {
    setDraftWorkflows((prev) => prev.map((w) => (w.tempId === tempId ? { ...w, description: nextDesc } : w)));
  }

  const duplicateNames = findDuplicateNames(draftWorkflows);
  const hasFailedWorkflows = draftWorkflows.some((w) => w.status !== 'ready');
  const hasEmptyNames = !workspaceName.trim() || draftWorkflows.some((w) => !w.name.trim());
  const canPublish = Boolean(
    draft
    && draftWorkflows.length > 0
    && !hasFailedWorkflows
    && duplicateNames.length === 0
    && !hasEmptyNames
    && !generating
    && !regeneratingId
    && !publishing,
  );

  async function handlePublish() {
    if (!canPublish || publishingRef.current) return;
    publishingRef.current = true;
    setPublishing(true);
    setPublishError('');
    try {
      const body = await publishWorkspace({
        draftId: draft.id,
        name: workspaceName.trim(),
        description: workspaceDesc.trim(),
        workflows: draftWorkflows.map((w) => ({ tempId: w.tempId, name: w.name.trim() })),
      });
      setPublishedNote(body.workspace);
      setDraft(null);
      setDraftWorkflows([]);
      onWorkspacePublished?.(body.workspace);
    } catch (err) {
      setPublishError(err.message);
    } finally {
      publishingRef.current = false;
      setPublishing(false);
    }
  }

  const samples = mode === 'multi' ? multiSamples : singleSamples;
  const readyCount = draftWorkflows.filter((w) => w.status === 'ready').length;

  return (
    <>
      <FrameTopbar
        section="Build"
        current={draft ? workspaceName || draft.name : mode === 'multi' ? 'New workspace' : 'New workflow'}
        actions={
          draft && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!canPublish}
              onClick={handlePublish}
            >
              {publishing ? 'Publishing...' : draft.mode === 'multi' ? 'Publish workspace' : 'Publish workflow'}
            </button>
          )
        }
      />

      <div className="build">
        {/* ---------- Left: mode switcher, prompt, samples, facts ---------- */}
        <aside className="build-detail" aria-label="Workspace builder">
          <div className="build-head">
            <span className="build-tile" aria-hidden="true">
              {mode === 'multi' ? <FolderIcon size={24} /> : <FlowIcon size={24} />}
            </span>
            <div className="build-head-text">
              <div>
                <p className="build-id">{draft ? `#${draft.id}` : '#draft'}</p>
                <h2 className="build-title">
                  {draft ? workspaceName || draft.name : mode === 'multi' ? 'New workspace' : 'New workflow'}
                </h2>
              </div>
              <p className="build-desc">
                {mode === 'multi'
                  ? 'Describe a whole department or operation. The agent splits it into workflows and builds each one.'
                  : 'Describe a college process in plain English. The agent turns it into a form with approval steps.'}
              </p>
            </div>
          </div>

          <div className="build-form">
            <div className="build-prompt-head">
              <label htmlFor="build-description" className="label">
                {mode === 'multi' ? 'Department or operation' : 'Process'}
              </label>
              <span className={`build-char-count mono${overLimit ? ' is-over' : ''}`}>
                {prompt.length.toLocaleString()} / {MAX_PROMPT_CHARS.toLocaleString()}
              </span>
            </div>
            {/* Chat-style composer: the textarea with a toolbar underneath holding the mode picker */}
            <div className={`build-composer${overLimit ? ' is-invalid' : ''}`}>
              <textarea
                id="build-description"
                ref={textareaRef}
                className={`build-textarea${mode === 'multi' ? ' build-textarea--multi' : ''}`}
                placeholder={
                  mode === 'multi'
                    ? 'Describe all processes, requester fields, approval roles, conditional thresholds, and notification rules...'
                    : 'Describe your process...'
                }
                value={prompt}
                onChange={(e) => {
                  setPrompt(e.target.value);
                  if (error) setError('');
                }}
                rows={mode === 'multi' ? 7 : 5}
              />
              <div className="build-composer-bar">
                <ModePicker mode={mode} onChange={switchMode} disabled={generating || publishing} />
              </div>
            </div>
            {overLimit && (
              <p className="build-inline-error">Prompt exceeds the 10,000-character limit.</p>
            )}
            {tooShort && !overLimit && (
              <p className="build-inline-hint">Enter at least 10 characters.</p>
            )}

            <div className="build-samples">
              <p className="label">{mode === 'multi' ? 'Workspace samples' : 'Samples'}</p>
              {samplesError && <p className="build-inline-error">{samplesError}</p>}
              <div className="build-chips">
                {samples.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    className="seg"
                    onClick={() => {
                      setPrompt(sample.description);
                      setError('');
                    }}
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="build-actions">
              <button type="button" className="btn btn-primary" onClick={handleGenerate} disabled={!canGenerate}>
                {generating
                  ? mode === 'multi'
                    ? 'Generating workspace...'
                    : 'Agent is building...'
                  : mode === 'multi'
                    ? 'Build workspace'
                    : 'Build workflow'}
              </button>
            </div>

            {error && (
              <div className="banner-error" role="alert">
                <p className="banner-error-text">{error}</p>
                <p className="banner-error-hint">Try one of the sample prompts above or adjust your prompt.</p>
              </div>
            )}

            {publishedNote && (
              <div className="banner-info" role="status">
                <p className="banner-info-text">
                  Published <strong>{publishedNote.name}</strong> with {publishedNote.workflowCount} workflow
                  {publishedNote.workflowCount === 1 ? '' : 's'}.
                </p>
              </div>
            )}
          </div>

          {draft && (
            <dl className="build-facts build-facts--settled">
              <Fact label="Mode" value={draft.mode === 'multi' ? 'Multiple workflows' : 'Single workflow'} />
              <Fact label="Workflows" value={`${readyCount} ready / ${draftWorkflows.length} total`} />
              <Fact label="Status" value="Unpublished preview" />
              <Fact label="Source" value={draft.source === 'mock' ? 'Cached (Mock)' : 'Gemini'} />
            </dl>
          )}
        </aside>

        {/* ---------- Right: Activity trace & Workspace Review/Publish ---------- */}
        <section className="build-main" aria-label="Workspace preview and trace">
          <div className="build-tabs">
            <div className="build-tab-list" role="tablist" aria-label="Builder views">
              <Tab id="activity" view={view} onSelect={setView} label="Activity" />
              <Tab
                id="review"
                view={view}
                onSelect={setView}
                label="Review & Publish"
                count={draft ? draftWorkflows.length : undefined}
                disabled={!draft}
              />
            </div>
            <div className="build-tab-meta">
              {draft && (
                <span className="build-count">
                  {shown} / {draft.trace?.length || 0}
                </span>
              )}
              {draft?.source === 'mock' && <span className="label build-cached">Cached</span>}
              {draft && view === 'activity' && traceDone && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setView('review')}>
                  Review workspace
                </button>
              )}
            </div>
          </div>

          <div className="build-main-body" data-scroll ref={bodyRef} onScroll={handleBodyScroll}>
            <div hidden={view !== 'activity'}>
              <WorkspaceTracePanel
                draft={draft}
                loading={generating}
                mode={mode}
                onDone={() => setTraceDone(true)}
                onProgress={setShown}
              />
            </div>

            {view === 'review' && draft && (
              <div className="ws-review">
                {/* Workspace metadata editor */}
                <div className="ws-review-head">
                  <div className="ws-review-meta-fields">
                    <div className="wf-field">
                      <label htmlFor="ws-draft-name" className="label">
                        Workspace name
                      </label>
                      <input
                        id="ws-draft-name"
                        type="text"
                        className="input wf-input"
                        value={workspaceName}
                        maxLength={120}
                        onChange={(e) => setWorkspaceName(e.target.value)}
                      />
                    </div>
                    <div className="wf-field">
                      <label htmlFor="ws-draft-desc" className="label">
                        Workspace description
                      </label>
                      <input
                        id="ws-draft-desc"
                        type="text"
                        className="input wf-input"
                        value={workspaceDesc}
                        onChange={(e) => setWorkspaceDesc(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* Single process detected notice */}
                {draft.mode === 'multi' && draft.singleProcessDetected && (
                  <div className="banner-info" role="status">
                    <p className="banner-info-text">
                      Only one independent process was detected in this prompt. You can continue in Single Workflow mode
                      or publish it as a single-workflow workspace.
                    </p>
                    <div>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={continueInSingleMode}>
                        Continue in Single Workflow mode
                      </button>
                    </div>
                  </div>
                )}

                {/* Planning & validation warnings */}
                {(draft.limitExceeded || (draft.warnings && draft.warnings.length > 0)) && (
                  <div className="banner-warning" role="status">
                    <p className="banner-warning-title">Review notes &amp; warnings</p>
                    {draft.warnings?.map((warning) => (
                      <p key={warning} className="banner-warning-text">
                        • {warning}
                      </p>
                    ))}
                  </div>
                )}

                {duplicateNames.length > 0 && (
                  <div className="banner-error" role="alert">
                    <p className="banner-error-text">
                      Duplicate workflow name: {duplicateNames.join(', ')}. Rename or remove duplicates before publishing.
                    </p>
                  </div>
                )}

                {publishError && (
                  <div className="banner-error" role="alert">
                    <p className="banner-error-text">{publishError}</p>
                  </div>
                )}

                {/* Workflow draft cards */}
                <div className="group-head">
                  <p className="label">Generated workflows</p>
                  <span className="group-count">{draftWorkflows.length}</span>
                </div>

                {draftWorkflows.length === 0 && (
                  <p className="empty-note">All workflows were removed. Generate again to build workflows.</p>
                )}

                <ul className="ws-draft-list">
                  {draftWorkflows.map((item) => {
                    const expanded = Boolean(expandedCards[item.tempId]);
                    const isFailed = item.status !== 'ready' || !item.workflow;
                    const isRegenerating = regeneratingId === item.tempId;
                    const wf = item.workflow;
                    const approvalCount = wf ? wf.steps.filter((s) => s.type === 'approval').length : 0;

                    return (
                      <li key={item.tempId} className={`ws-draft-card${isFailed ? ' is-failed' : ''}`}>
                        <div className="ws-draft-card-top">
                          <button
                            type="button"
                            className="ws-draft-expand"
                            aria-expanded={expanded}
                            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${item.name}`}
                            onClick={() =>
                              setExpandedCards((prev) => ({ ...prev, [item.tempId]: !expanded }))
                            }
                          >
                            <ChevronRight size={13} className={expanded ? 'is-open' : ''} />
                          </button>

                          <FlowIcon size={15} className="ws-draft-icon" />

                          <input
                            type="text"
                            aria-label="Workflow name"
                            className="input ws-draft-name-input"
                            value={item.name}
                            onChange={(e) => handleWorkflowNameChange(item.tempId, e.target.value)}
                          />

                          <span className={`ws-draft-status ${isFailed ? 'is-failed' : 'is-ready'}`}>
                            {isFailed ? (
                              <>
                                <AlertIcon size={11} /> Failed
                              </>
                            ) : (
                              <>
                                <TickIcon size={11} /> Valid
                              </>
                            )}
                          </span>

                          {item.source === 'mock' && <span className="label build-cached">Cached</span>}

                          <span className="ws-draft-counts">
                            {wf ? `${wf.fields.length} fields · ${approvalCount} approval${approvalCount === 1 ? "" : "s"} · ${wf.steps.length} steps` : 'Needs retry'}
                          </span>

                          <div className="ws-draft-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={isRegenerating || publishing}
                              onClick={() => handleRegenerateWorkflow(item.tempId)}
                              title="Regenerate this workflow"
                            >
                              <RefreshIcon size={12} />
                              {isRegenerating ? 'Retrying...' : isFailed ? 'Retry' : 'Regenerate'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={isRegenerating || publishing}
                              onClick={() => handleRemoveWorkflow(item.tempId)}
                              title="Remove workflow from workspace"
                              aria-label={`Remove ${item.name}`}
                            >
                              <TrashIcon size={13} />
                            </button>
                          </div>
                        </div>

                        {isFailed && item.error && (
                          <p className="ws-draft-fail-msg">{item.error}</p>
                        )}

                        {expanded && (
                          <div className="ws-draft-body">
                            <div className="ws-draft-desc-edit">
                              <label htmlFor={`desc-${item.tempId}`} className="label">
                                Process description (editable for regeneration)
                              </label>
                              <div className="ws-draft-desc-row">
                                <textarea
                                  id={`desc-${item.tempId}`}
                                  rows={2}
                                  className="input"
                                  value={item.description}
                                  onChange={(e) => handleWorkflowDescChange(item.tempId, e.target.value)}
                                />
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  disabled={isRegenerating || item.description.trim().length < 10}
                                  onClick={() => handleRegenerateWorkflow(item.tempId, item.description.trim())}
                                >
                                  Apply &amp; Regenerate
                                </button>
                              </div>
                            </div>

                            {item.warnings?.length > 0 && (
                              <div className="banner-warning">
                                {item.warnings.map((w) => (
                                  <p key={w} className="banner-warning-text">
                                    • {w}
                                  </p>
                                ))}
                              </div>
                            )}

                            {wf && (
                              <div className="ws-draft-preview-grid">
                                <div>
                                  <p className="label ws-preview-heading">Approval chain &amp; rules ({wf.steps.length})</p>
                                  <ol className="wf-step-list">
                                    {wf.steps.map((step) => (
                                      <li key={step.id}>
                                        <StepCard step={step} />
                                      </li>
                                    ))}
                                  </ol>
                                </div>

                                <div>
                                  <p className="label ws-preview-heading">Form preview ({wf.fields.length} fields)</p>
                                  <div className="ws-form-preview">
                                    {wf.fields.map((field) => (
                                      <div key={field.key} className="ws-preview-field">
                                        <span className="ws-preview-label">
                                          {field.label}
                                          {field.required && <span className="build-required">*</span>}
                                          <span className="ws-preview-type mono">{field.type}</span>
                                        </span>
                                        {field.type === 'select' ? (
                                          <select className="input wf-input" disabled value="">
                                            <option value="">
                                              Options: {(field.options || []).join(', ')}
                                            </option>
                                          </select>
                                        ) : field.type === 'textarea' ? (
                                          <textarea
                                            className="input wf-input"
                                            rows={2}
                                            disabled
                                            placeholder={`${field.key} (${field.type})`}
                                          />
                                        ) : (
                                          <input
                                            className="input wf-input"
                                            type={field.type === 'date' ? 'text' : field.type}
                                            disabled
                                            placeholder={`${field.key} (${field.type})`}
                                          />
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}

                            {item.trace?.length > 0 && (
                              <details className="ws-draft-trace-details">
                                <summary className="label">Workflow agent trace ({item.trace.length} events)</summary>
                                <div className="ws-draft-trace-inner">
                                  <TracePanel trace={item.trace} immediate />
                                </div>
                              </details>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>

                <div className="ws-publish-bar">
                  <div className="ws-publish-summary">
                    {hasFailedWorkflows
                      ? 'Retry or remove failed workflows before publishing.'
                      : 'Unpublished preview — hidden from other users until you publish.'}
                  </div>
                  <button type="button" className="btn btn-primary" disabled={!canPublish} onClick={handlePublish}>
                    {publishing ? 'Publishing workspace...' : 'Publish Workspace'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </>
  );
});

export default BuildScreen;

const MODE_OPTIONS = [
  { id: 'single', label: 'One workflow', hint: 'One form for one specific process' },
  { id: 'multi', label: 'Whole workspace', hint: 'A department or operation, split into workflows' },
];

// Pill button in the composer toolbar that opens a small menu to pick what to build
// (like a model picker in a chat box). Closes on pick, outside click or Escape.
function ModePicker({ mode, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const current = MODE_OPTIONS.find((o) => o.id === mode) || MODE_OPTIONS[0];

  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    }
    function onKeyDown(e) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="build-picker" ref={rootRef}>
      <button
        type="button"
        className="build-picker-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`What to build: ${current.label}`}
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
      >
        {current.label}
        <ChevronRight size={12} className="build-picker-chev" />
      </button>
      {open && (
        <ul className="build-picker-menu" role="listbox" aria-label="What to build">
          {MODE_OPTIONS.map((option) => (
            <li key={option.id}>
              <button
                type="button"
                role="option"
                aria-selected={option.id === mode}
                className="build-picker-option"
                onClick={() => {
                  onChange(option.id);
                  setOpen(false);
                }}
              >
                <span className="build-picker-text">
                  <span className="build-picker-label">{option.label}</span>
                  <span className="build-picker-hint">{option.hint}</span>
                </span>
                {option.id === mode && <TickIcon size={14} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Tab({ id, view, onSelect, label, count, disabled }) {
  return (
    <button
      type="button"
      role="tab"
      className="seg"
      aria-selected={view === id}
      disabled={disabled}
      onClick={() => onSelect(id)}
    >
      {label}
      {count !== undefined && count !== null ? <span className="build-tab-count">{count}</span> : null}
    </button>
  );
}

function Fact({ label, value }) {
  return (
    <div className="build-fact">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function findDuplicateNames(items) {
  const seen = new Map();
  const dups = [];
  for (const item of items) {
    const norm = String(item.name || '')
      .toLowerCase()
      .replace(/\b(workflow|process|form)\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    if (!norm) continue;
    if (seen.has(norm)) {
      if (!dups.includes(item.name)) dups.push(item.name);
    } else {
      seen.set(norm, item.name);
    }
  }
  return dups;
}
