import { useEffect, useState } from 'react';
import { createSubmission, getWorkflow, listSubmissions, listWorkflows } from '../api.js';
import { FrameTopbar } from '../components/AppFrame.jsx';
import { FlowIcon, StackIcon } from '../components/Icons.jsx';
import StatusPill from '../components/StatusPill.jsx';
import StepCard from '../components/StepCard.jsx';
import { formatDate, formatTime, formatValue } from '../format.js';
import './WorkflowsScreen.css';

// Workflows screen (DESIGN.md → Screen 2).
// No workflow selected → list of cards. Selected → detail: steps on the left,
// the generated form (and this workflow's submissions) on the right.
// Props:
//   workflowId        – the selected workflow, or null for the list
//   onSelect(id)      – open a workflow (null goes back to the list)
//   onOpenSubmission(submission) – show a submission's detail (A6)
export default function WorkflowsScreen({ user, workflowId, submissionsRefreshKey, onSelect, onOpenSubmission }) {
  if (!workflowId) return <WorkflowList canBuild={user?.role === 'ADMIN'} onSelect={onSelect} />;
  return (
    <WorkflowDetail
      key={workflowId}
      workflowId={workflowId}
      submissionsRefreshKey={submissionsRefreshKey}
      onBack={() => onSelect(null)}
      onOpenSubmission={onOpenSubmission}
    />
  );
}

// ---------------------------------------------------------------- list
function WorkflowList({ canBuild, onSelect }) {
  const [workflows, setWorkflows] = useState(null);
  const [error, setError] = useState('');

  function load() {
    setError('');
    listWorkflows()
      .then((body) => setWorkflows(body.workflows))
      .catch((err) => setError(err.message));
  }

  // Data refreshes every time the tab opens (no polling)
  useEffect(load, []);

  return (
    <>
      <FrameTopbar section="Workflows" current="All workflows" />
      <div className="pane-body wf-list-body">
        <div className="group-head">
          <p className="label">Published</p>
          {workflows && <span className="group-count">{workflows.length}</span>}
        </div>

        {error && (
          <div className="banner-error" role="alert">
            <p className="banner-error-text">{error}</p>
            <button type="button" className="btn btn-secondary btn-sm banner-retry" onClick={load}>
              Try again
            </button>
          </div>
        )}

        {!error && !workflows && (
          <div className="wf-grid" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <span key={i} className="skeleton" style={{ height: 140 }} />
            ))}
          </div>
        )}

        {workflows && workflows.length === 0 && (
          <p className="empty-note">{canBuild ? 'No workflows yet. Build one first.' : 'No workflows available yet.'}</p>
        )}

        {workflows && workflows.length > 0 && (
          <ul className="wf-grid">
            {workflows.map((wf) => (
              <li key={wf.id}>
                <button type="button" className="wf-card" onClick={() => onSelect(wf.id)}>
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
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- detail
export function WorkflowDetail({ workflowId, submissionsRefreshKey, breadcrumbs, onBack, onOpenSubmission }) {
  const [workflow, setWorkflow] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = useState('form'); // form | submissions
  const [submissions, setSubmissions] = useState(null);
  const [subsError, setSubsError] = useState('');

  useEffect(() => {
    getWorkflow(workflowId)
      .then((body) => setWorkflow(body.workflow))
      .catch((err) => setError(err.message));
  }, [workflowId]);

  useEffect(() => {
    loadSubmissions();
  }, [workflowId, submissionsRefreshKey]);

  function loadSubmissions() {
    listSubmissions({ workflowId })
      .then((body) => {
        setSubmissions(body.submissions);
        setSubsError('');
      })
      .catch((err) => setSubsError(err.message));
  }

  function handleSubmitted(submission) {
    loadSubmissions();
    onOpenSubmission(submission);
  }

  const name = workflow ? workflow.name : 'Loading...';
  const topbarBreadcrumbs = breadcrumbs && breadcrumbs.length > 0
    ? [...breadcrumbs, { label: name }]
    : undefined;

  return (
    <>
      <FrameTopbar
        section="Workflows"
        current={name}
        onSection={onBack}
        breadcrumbs={topbarBreadcrumbs}
      />
      <div className="pane-row">
        {/* Left: workflow facts and its steps */}
        <aside className="pane-detail" aria-label="Workflow">
          {error && (
            <div className="banner-error" role="alert">
              <p className="banner-error-text">{error}</p>
            </div>
          )}
          {!workflow && !error && <span className="skeleton" style={{ height: 160 }} />}
          {workflow && (
            <>
              <div className="pane-head">
                <span className="pane-tile" aria-hidden="true">
                  <StackIcon size={24} />
                </span>
                <div>
                  <p className="pane-id">#{workflow.id}</p>
                  <h2 className="pane-title">{workflow.name}</h2>
                  <p className="pane-desc wf-desc">{workflow.description}</p>
                </div>
              </div>

              <dl className="facts">
                <div className="fact">
                  <dt>Fields</dt>
                  <dd>{workflow.fields.length} fields</dd>
                </div>
                <div className="fact">
                  <dt>Steps</dt>
                  <dd>{workflow.steps.length} steps</dd>
                </div>
                <div className="fact">
                  <dt>Created</dt>
                  <dd>
                    {formatDate(workflow.createdAt)}, {formatTime(workflow.createdAt)}
                  </dd>
                </div>
              </dl>

              <div className="wf-steps">
                <p className="label">Steps</p>
                <ol className="wf-step-list">
                  {workflow.steps.map((step) => (
                    <li key={step.id}>
                      <StepCard step={step} />
                    </li>
                  ))}
                </ol>
              </div>
            </>
          )}
        </aside>

        {/* Right: the generated form, or this workflow's submissions */}
        <section className="pane-main" aria-label="Form and submissions">
          <div className="pane-tabs" role="tablist" aria-label="Workflow views">
            <button type="button" role="tab" className="seg" aria-selected={view === 'form'} onClick={() => setView('form')}>
              Form
            </button>
            <button
              type="button"
              role="tab"
              className="seg"
              aria-selected={view === 'submissions'}
              onClick={() => setView('submissions')}
            >
              Submissions
              <span className="wf-tab-count">{submissions ? submissions.length : "–"}</span>
            </button>
          </div>

          <div className="pane-body">
            {/* Both panels stay mounted, so typed form values survive a tab switch */}
            <div hidden={view !== 'form'}>
              {workflow && <GeneratedForm workflow={workflow} onSubmitted={handleSubmitted} />}
              {!workflow && !error && <span className="skeleton" style={{ height: 320, maxWidth: 560 }} />}
            </div>
            <div hidden={view !== 'submissions'}>
              <SubmissionRows workflow={workflow} submissions={submissions} error={subsError} onOpen={onOpenSubmission} />
            </div>
          </div>
        </section>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- generated form
// One input per field, by type (DESIGN.md): text/email → input, number → number input,
// date → date input, select → dropdown, textarea → textarea. Required fields get a star.
function GeneratedForm({ workflow, onSubmitted }) {
  const [values, setValues] = useState(() => Object.fromEntries(workflow.fields.map((f) => [f.key, ''])));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [badFields, setBadFields] = useState([]); // keys the server rejected (400)

  function setValue(key, value) {
    setValues({ ...values, [key]: value });
    // Typing in a highlighted field clears its highlight
    if (badFields.includes(key)) setBadFields(badFields.filter((k) => k !== key));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setBadFields([]);
    try {
      // Numbers are sent as the raw string; the backend converts and validates them
      const body = await createSubmission(workflow.id, values);
      onSubmitted(body.submission);
    } catch (err) {
      setError(err.message);
      setBadFields(err.fields || []);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="wf-form" onSubmit={handleSubmit} noValidate>
      <div className="wf-form-head">
        <p className="label">Generated form</p>
        <p className="wf-form-note">{workflow.fields.length} fields · fields with * are required</p>
      </div>

      {workflow.fields.map((field) => {
        const id = `field-${field.key}`;
        const invalid = badFields.includes(field.key);
        const common = {
          id,
          name: field.key,
          value: values[field.key],
          onChange: (e) => setValue(field.key, e.target.value),
          'aria-invalid': invalid || undefined,
          // lets CSS dim an empty select / date like a placeholder
          'data-empty': values[field.key] === '',
          className: `input wf-input${invalid ? ' is-invalid' : ''}`,
        };
        return (
          <div key={field.key} className="wf-field">
            <label htmlFor={id} className="wf-label">
              {field.label}
              {field.required && (
                <span className="wf-required" aria-hidden="true">
                  *
                </span>
              )}
              {field.required && <span className="sr-only"> (required)</span>}
            </label>
            {field.type === 'textarea' && <textarea {...common} rows={3} />}
            {field.type === 'select' && (
              <div className="wf-select">
                <select {...common}>
                  <option value="">Choose...</option>
                  {(field.options || []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
            )}
            {['text', 'email', 'number', 'date'].includes(field.type) && <input {...common} type={field.type} />}
          </div>
        );
      })}

      {error && (
        <div className="banner-error" role="alert">
          <p className="banner-error-text">{error}</p>
          {badFields.length > 0 && <p className="banner-error-hint">Check the highlighted fields.</p>}
        </div>
      )}

      <div className="wf-form-actions">
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? 'Submitting...' : 'Submit'}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- submissions
// "Submissions for this workflow": status pill, first field value, time. Click → detail.
function SubmissionRows({ workflow, submissions, error, onOpen }) {
  if (error) {
    return (
      <div className="banner-error" role="alert">
        <p className="banner-error-text">{error}</p>
      </div>
    );
  }
  if (!submissions) return <span className="skeleton" style={{ height: 120 }} />;
  if (submissions.length === 0) return <p className="empty-note">No submissions for this workflow yet.</p>;

  const firstField = workflow && workflow.fields[0];
  return (
    <div>
      <div className="group-head">
        <p className="label">Submissions for this workflow</p>
        <span className="group-count">{submissions.length}</span>
      </div>
      <ul className="wf-subs">
        {submissions.map((sub) => (
          <li key={sub.id}>
            <button type="button" className="wf-sub" onClick={() => onOpen(sub)}>
              <StatusPill status={sub.status} label={sub.statusLabel} />
              <span className="wf-sub-value">
                {firstField ? formatValue(sub.data[firstField.key], firstField) : formatValue(Object.values(sub.data)[0])}
              </span>
              <span className="wf-sub-id">{sub.id}</span>
              <span className="wf-sub-time">
                {formatDate(sub.createdAt)} · {formatTime(sub.createdAt)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
