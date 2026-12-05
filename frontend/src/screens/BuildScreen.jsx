import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { buildWorkflow, getSamples } from '../api.js';
import { FrameTopbar } from '../components/AppFrame.jsx';
import { FlowIcon } from '../components/Icons.jsx';
import StepCard from '../components/StepCard.jsx';
import TracePanel from '../components/TracePanel.jsx';
import './BuildScreen.css';

// Build screen (DESIGN.md → Screen 1), laid out like interfere's issue view:
// left 440px detail panel (prompt, samples, Build, workflow facts), right panel with
// segmented tabs: Activity (the agent trace), Steps and Form fields.
// Props:
//   active     – true while the Build tab is the one showing
//   onOpenForm – "Open form": jump to this workflow's form on the Workflows tab
const BuildScreen = forwardRef(function BuildScreen({ active, onOpenForm }, textareaRef) {
  const [description, setDescription] = useState('');
  const [samples, setSamples] = useState([]);
  const [samplesError, setSamplesError] = useState('');
  const [building, setBuilding] = useState(false);
  const [result, setResult] = useState(null); // { workflow, trace, source }
  const [traceDone, setTraceDone] = useState(false); // all trace items revealed
  const [shown, setShown] = useState(0); // trace items revealed so far
  const [view, setView] = useState('activity'); // activity | steps | fields
  const [error, setError] = useState('');
  const [factsSettled, setFactsSettled] = useState(false); // field rows finished their blur-in
  const bodyRef = useRef(null);
  const activityScroll = useRef(0); // where the trace was scrolled to
  const workflowShown = useRef(false); // the facts rows have been rendered

  // Hiding a panel (display:none) loses its scroll position. Remember where the Activity
  // trace was and put it back whenever Activity is visible again.
  useLayoutEffect(() => {
    if (active && view === 'activity' && bodyRef.current) bodyRef.current.scrollTop = activityScroll.current;
  }, [active, view]);

  // If Build is hidden before the field rows finish their blur-in, treat them as done
  // (a hidden element never fires animationend), so they don't replay on return.
  useEffect(() => {
    if (!active && workflowShown.current) setFactsSettled(true);
  }, [active]);

  function handleBodyScroll(e) {
    if (view === 'activity') activityScroll.current = e.currentTarget.scrollTop;
  }

  // Load the sample chips once when the screen opens
  useEffect(() => {
    getSamples()
      .then((body) => setSamples(body.samples))
      .catch((err) => setSamplesError(err.message));
  }, []);

  async function handleBuild() {
    setBuilding(true);
    setError('');
    setResult(null);
    setTraceDone(false);
    setFactsSettled(false);
    activityScroll.current = 0;
    setView('activity');
    try {
      const body = await buildWorkflow(description.trim());
      setResult(body);
    } catch (err) {
      setError(err.message);
    } finally {
      setBuilding(false);
    }
  }

  const canBuild = description.trim().length > 0 && !building;
  // The workflow counts as "built" once its trace has finished playing
  const workflow = result && traceDone ? result.workflow : null;
  workflowShown.current = Boolean(workflow);

  return (
    <>
      <FrameTopbar
        section="Build"
        current={workflow ? workflow.name : 'New workflow'}
        actions={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!workflow}
            title={workflow ? undefined : 'Build a workflow first'}
            onClick={() => onOpenForm(workflow)}
          >
            Open form
          </button>
        }
      />

      <div className="build">
        {/* ---------- Left: detail panel ---------- */}
        <aside className="build-detail" aria-label="Prompt">
          <div className="build-head">
            <span className="build-tile" aria-hidden="true">
              <FlowIcon size={24} />
            </span>
            <div className="build-head-text">
              {/* id sits directly on top of the title (no gap), like interfere's "#120" */}
              <div>
                <p className="build-id">{workflow ? `#${workflow.id}` : '#draft'}</p>
                <h2 className="build-title">{workflow ? workflow.name : 'New workflow'}</h2>
              </div>
              <p className="build-desc">
                Describe a college process in plain English. The agent turns it into a form with approval steps.
              </p>
            </div>
          </div>

          <div className="build-form">
            <label htmlFor="build-description" className="label">
              Process
            </label>
            <textarea
              id="build-description"
              ref={textareaRef}
              className="input build-textarea"
              placeholder="Describe your process..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={5}
            />

            <div className="build-samples">
              <p className="label">Samples</p>
              {samplesError && <p className="build-inline-error">{samplesError}</p>}
              <div className="build-chips">
                {samples.map((sample) => (
                  <button key={sample.id} type="button" className="seg" onClick={() => setDescription(sample.description)}>
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="build-actions">
              <button type="button" className="btn btn-primary" onClick={handleBuild} disabled={!canBuild}>
                {building ? 'Agent is building...' : 'Build workflow'}
              </button>
            </div>

            {error && (
              <div className="banner-error" role="alert">
                <p className="banner-error-text">{error}</p>
                <p className="banner-error-hint">Try a sample above.</p>
              </div>
            )}
          </div>

          {/* Workflow facts, as interfere-style field rows */}
          {workflow && (
            <dl
              className={`build-facts ${factsSettled ? 'build-facts--settled' : ''}`}
              onAnimationEnd={() => setFactsSettled(true)}
            >
              <Fact label="Name" value={workflow.name} />
              <Fact label="Fields" value={`${workflow.fields.length} fields`} />
              <Fact label="Steps" value={`${workflow.steps.length} steps`} />
              <Fact label="Approvers" value={approvers(workflow).join(', ') || '–'} />
              <Fact label="Source" value={result.source === 'mock' ? 'Cached' : 'Gemini'} />
            </dl>
          )}
        </aside>

        {/* ---------- Right: tabs + content ---------- */}
        <section className="build-main" aria-label="Workflow">
          <div className="build-tabs">
            <div className="build-tab-list" role="tablist" aria-label="Workflow views">
              <Tab id="activity" view={view} onSelect={setView} label="Activity" />
              <Tab id="steps" view={view} onSelect={setView} label="Steps" count={workflow && workflow.steps.length} disabled={!workflow} />
              <Tab id="fields" view={view} onSelect={setView} label="Form fields" count={workflow && workflow.fields.length} disabled={!workflow} />
            </div>
            <div className="build-tab-meta">
              {result && (
                <span className="build-count">
                  {shown} / {result.trace.length}
                </span>
              )}
              {result && result.source === 'mock' && <span className="label build-cached">Cached</span>}
            </div>
          </div>

          <div className="build-main-body" data-scroll ref={bodyRef} onScroll={handleBodyScroll}>
            {/* Activity stays mounted (hidden) so the trace keeps its place when you switch tabs */}
            <div hidden={view !== 'activity'}>
              <TracePanel
                trace={result ? result.trace : null}
                loading={building}
                onDone={() => setTraceDone(true)}
                onProgress={setShown}
              />
            </div>

            {view === 'steps' && workflow && (
              <ol className="build-steps">
                {workflow.steps.map((step) => (
                  <li key={step.id}>
                    <StepCard step={step} />
                  </li>
                ))}
              </ol>
            )}

            {view === 'fields' && workflow && (
              <ul className="build-fields">
                {workflow.fields.map((field) => (
                  <li key={field.key} className="build-field">
                    <span className="build-field-label">
                      {field.label}
                      {field.required && (
                        <span className="build-required" aria-label="required">
                          *
                        </span>
                      )}
                    </span>
                    <span className="build-field-key mono">{field.key}</span>
                    <span className="build-field-type mono">{field.type}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </>
  );
});

export default BuildScreen;

// One segmented tab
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
      {count ? <span className="build-tab-count">{count}</span> : null}
    </button>
  );
}

// One "label → value" row (interfere's Title / Priority / Assignee rows)
function Fact({ label, value }) {
  return (
    <div className="build-fact">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

// Unique approver roles, in step order
function approvers(workflow) {
  const roles = workflow.steps.filter((s) => s.type === 'approval').map((s) => s.approverRole);
  return [...new Set(roles)];
}
