import { tabsForRole } from '../constants.js';
import { ChevronRight, FileIcon, InboxIcon, LogoMark, PanelIcon, SparkIcon, StackIcon, UserIcon } from './Icons.jsx';
import './AppFrame.css';

const TAB_ICONS = {
  build: SparkIcon,
  workflows: StackIcon,
  inbox: InboxIcon,
  mine: UserIcon,
  all: FileIcon,
};

// The product window under the hero: a translucent frame with a left icon rail (when signed in)
// and a dark inner panel that holds the current screen or login page.
export default function AppFrame({ user, tab, onTabChange, children }) {
  const tabs = user ? tabsForRole(user.role) : [];

  return (
    <div className="frame anim-fade-in" id="app">
      {user && (
        <nav className="frame-rail anim-blur-in" aria-label="App sections">
          <span className="frame-rail-logo">
            <LogoMark size={20} />
          </span>
          {tabs.map((item) => {
            const Icon = TAB_ICONS[item.id] || StackIcon;
            return (
              <button
                key={item.id}
                type="button"
                className="frame-rail-item"
                aria-label={item.label}
                title={item.label}
                aria-current={item.id === tab ? 'page' : undefined}
                onClick={() => onTabChange(item.id)}
              >
                <Icon />
              </button>
            );
          })}
          <span className="frame-rail-sep" aria-hidden="true" />
          <span
            className={`frame-rail-role frame-rail-role--${user.role.toLowerCase()}`}
            title={`${user.id} (${user.role})`}
          >
            {user.role.slice(0, 1)}
          </span>
        </nav>
      )}

      <div className="frame-panel anim-blur-in">{children}</div>
    </div>
  );
}

// Top bar inside the panel: breadcrumb on the left, the screen's actions on the right.
// onSection (optional): makes the section name a link back, e.g. "Workflows" → the list.
export function FrameTopbar({ section, current, actions, onSection }) {
  return (
    <div className="frame-topbar">
      <div className="frame-crumbs">
        <span className="frame-crumb-icon" aria-hidden="true">
          <PanelIcon />
        </span>
        {onSection ? (
          <button type="button" className="frame-crumb-section frame-crumb-link" onClick={onSection}>
            {section}
          </button>
        ) : (
          <span className="frame-crumb-section">{section}</span>
        )}
        <span className="frame-crumb-sep" aria-hidden="true">
          <ChevronRight size={12} />
        </span>
        <span className="frame-crumb-current">{current}</span>
      </div>
      {actions && <div className="frame-actions">{actions}</div>}
    </div>
  );
}
