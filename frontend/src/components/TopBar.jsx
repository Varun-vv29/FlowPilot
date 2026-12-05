import { ROLES, TABS } from '../constants.js';
import './TopBar.css';

// Top bar: logo on the left, tabs in the middle, role picker on the right.
// Inbox is disabled while the role is STUDENT (DESIGN.md → Layout).
export default function TopBar({ tab, role, onTabChange, onRoleChange }) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <span className="topbar-logo">FlowPilot</span>

        <nav className="topbar-tabs" aria-label="Main">
          {TABS.map((item) => {
            const disabled = item.id === 'inbox' && role === 'STUDENT';
            const active = item.id === tab;
            return (
              <button
                key={item.id}
                type="button"
                className="topbar-tab"
                aria-current={active ? 'page' : undefined}
                disabled={disabled}
                title={disabled ? 'Pick a role other than STUDENT to see the Inbox' : undefined}
                onClick={() => onTabChange(item.id)}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="topbar-role">
          <label htmlFor="role-picker" className="topbar-role-label">
            Role
          </label>
          <div className="topbar-select">
            <select id="role-picker" value={role} onChange={(e) => onRoleChange(e.target.value)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            {/* Chevron drawn on top of the select; clicks pass through it */}
            <svg className="topbar-select-icon" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>
      </div>
    </header>
  );
}
