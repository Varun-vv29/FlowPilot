import './StepCard.css';

// One step of a workflow, styled like interfere's inbox cards: a small id, an icon + title,
// then a meta row with the detail and, if the step has a condition, a badge
// like "only if hours > 2". Used on the Build screen and the workflow detail (A5).
export default function StepCard({ step }) {
  return (
    <article className={`step-card step-card--${step.type}`}>
      <p className="step-card-id">#{step.id}</p>
      <div className="step-card-title">
        <span className="step-card-icon" aria-hidden="true">
          <StepIcon type={step.type} />
        </span>
        <h4>{step.label}</h4>
      </div>
      <div className="step-card-meta">
        <span className="step-card-detail">{stepDetail(step)}</span>
        {step.when && <span className="step-card-condition">{conditionText(step.when)}</span>}
      </div>
    </article>
  );
}

// "Approver: HOD" / "Status: Booked" / "Notify: SUBMITTER" (DESIGN.md → Step card)
function stepDetail(step) {
  if (step.type === 'approval') return `Approver: ${step.approverRole}`;
  if (step.type === 'status_update') return `Status: ${step.status}`;
  if (step.type === 'notify') return `Notify: ${step.to}`;
  return '';
}

// { field: "hours", op: ">", value: 2 } → "only if hours > 2"
export function conditionText(when) {
  return `only if ${when.field} ${when.op} ${when.value}`;
}

// Small coloured icons, one per step type
function StepIcon({ type }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  };
  if (type === 'approval') {
    return (
      <svg {...common}>
        <circle cx="6" cy="5" r="2.5" />
        <path d="M1.5 13.5c.6-2.4 2.3-3.5 4.5-3.5 1 0 1.9.2 2.6.7M10 12l1.5 1.5L14.5 10" />
      </svg>
    );
  }
  if (type === 'status_update') {
    return (
      <svg {...common}>
        <path d="M3.5 14V2.5M3.5 3h8l-1.5 3 1.5 3h-8" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M4 11.5V7a4 4 0 0 1 8 0v4.5l1 1H3l1-1zM6.5 14a1.5 1.5 0 0 0 3 0" />
    </svg>
  );
}
