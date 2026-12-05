import { tabsForRole } from '../constants.js';
import { LogoMark } from './Icons.jsx';
import './TopBar.css';

// Fixed site header: logo left, role-filtered tabs centred, signed-in account + Log out (or Sign in) right.
export default function TopBar({ user, tab, onTabChange, onSignIn, onLogout }) {
  const tabs = user ? tabsForRole(user.role) : [];

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <span className="topbar-brand">
          <LogoMark size={18} />
          <span className="topbar-logo">FlowPilot</span>
        </span>

        <nav className="topbar-tabs" aria-label="Main">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              className="topbar-tab"
              aria-current={item.id === tab ? 'page' : undefined}
              onClick={() => onTabChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="topbar-actions">
          {user && (
            <>
              <div className="topbar-account" title={`${user.id} (${user.role})`}>
                <span className="topbar-account-id mono">{user.id}</span>
                <span className={`topbar-role-badge topbar-role-badge--${user.role.toLowerCase()}`}>{user.role}</span>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onLogout}>
                Log out
              </button>
            </>
          )}
          {user === null && (
            <button type="button" className="btn btn-primary btn-sm topbar-cta" onClick={onSignIn}>
              Sign in
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
