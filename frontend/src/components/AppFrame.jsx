import { TABS } from '../constants.js';
import { ChevronRight, InboxIcon, LogoMark, PanelIcon, SparkIcon, StackIcon } from './Icons.jsx';
import './AppFrame.css';

const TAB_ICONS = { build: SparkIcon, workflows: StackIcon, inbox: InboxIcon };

// The product window under the hero, built like interfere's: a translucent frame with a
// left icon rail, and a dark inner panel that holds the current screen.
export default function AppFrame({ tab, role, onTabChange, children }) {
  return (
    <div className="frame anim-fade-in" id="app">
      <nav className="frame-rail anim-blur-in" aria-label="App sections">
        <span className="frame-rail-logo">
          <LogoMark size={20} />
        </span>
        {TABS.map((item) => {
          const Icon = TAB_ICONS[item.id];
          const disabled = item.id === 'inbox' && role === 'STUDENT';
          return (
            <button
              key={item.id}
              type="button"
              className="frame-rail-item"
              aria-label={item.label}
              title={disabled ? 'Pick a role other than STUDENT to see the Inbox' : item.label}
              aria-current={item.id === tab ? 'page' : undefined}
              disabled={disabled}
              onClick={() => onTabChange(item.id)}
            >
              <Icon />
            </button>
          );
        })}
        <span className="frame-rail-sep" aria-hidden="true" />
        {/* The acting role, as a small coloured tile */}
        <span className={`frame-rail-role frame-rail-role--${role.toLowerCase()}`} title={`Acting as ${role}`}>
          {role.slice(0, 1)}
        </span>
      </nav>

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
