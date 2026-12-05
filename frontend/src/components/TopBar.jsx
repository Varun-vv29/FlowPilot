import { ROLES, TABS } from '../constants.js';
import { LogoMark } from './Icons.jsx';
import './TopBar.css';

// Fixed site header, laid out like interfere's: logo left, nav centred, actions right.
// The nav items are the app's tabs; Inbox is disabled while the role is STUDENT.
export default function TopBar({ tab, role, onTabChange, onRoleChange, onStart }) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <span className="topbar-brand">
          <LogoMark size={18} />
          <span className="topbar-logo">FlowPilot</span>
        </span>

        <nav className="topbar-tabs" aria-label="Main">
          {TABS.map((item) => {
            const disabled = item.id === 'inbox' && role === 'STUDENT';
            return (
              <button
                key={item.id}
                type="button"
                className="topbar-tab"
                aria-current={item.id === tab ? 'page' : undefined}
                disabled={disabled}
                title={disabled ? 'Pick a role other than STUDENT to see the Inbox' : undefined}
                onClick={() => onTabChange(item.id)}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="topbar-actions">
          <label className="topbar-role">
            <span className="topbar-role-label">Role</span>
            <select id="role-picker" value={role} onChange={(e) => onRoleChange(e.target.value)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <svg className="topbar-role-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </label>
          <button type="button" className="btn btn-secondary btn-sm topbar-cta" onClick={onStart}>
            Build a workflow
          </button>
        </div>
      </div>
    </header>
  );
}
