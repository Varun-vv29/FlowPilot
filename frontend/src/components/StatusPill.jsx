import './StatusPill.css';

// Status pill: pending_approval = amber, completed = green, rejected = red (DESIGN.md).
// Shows the submission's statusLabel, e.g. "Waiting for HOD" or "Booked".
// The colour change animates (transition), so a status update is visible.
export default function StatusPill({ status, label }) {
  return (
    <span className={`status-pill status-pill--${status}`}>
      <span className="status-pill-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
