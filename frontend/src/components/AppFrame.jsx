import { createContext, useContext, useState } from 'react';
import { tabsForRole } from '../constants.js';
import {
  ChevronRight, FlowIcon, FolderIcon, HistoryIcon, InboxIcon,
  LogoMark, PanelIcon, RequestsIcon, SparkIcon, StackIcon, UserIcon,
} from './Icons.jsx';
import './AppFrame.css';

const TAB_ICONS = {
  build: SparkIcon,
  workflows: StackIcon,
  inbox: InboxIcon,
  mine: UserIcon,
  all: RequestsIcon,
  audit: HistoryIcon,
};

const FrameNavContext = createContext(null);

// The product window under the hero: a translucent frame with a collapsible workspace sidebar
// (or compact icon rail when collapsed) and a dark inner panel that holds the active screen.
export default function AppFrame({
  user,
  tab,
  onTabChange,
  workspaces = [],
  standalone = null,
  selectedWorkspaceId = null,
  selectedWorkflowId = null,
  onSelectWorkspace,
  onSelectWorkflow,
  children,
}) {
  const tabs = user ? tabsForRole(user.role) : [];
  const [sidebarOpen, setSidebarOpen] = useState(false); // icon rail by default (original look); the top-bar panel icon opens the workspace tree
  const [expandedGroups, setExpandedGroups] = useState({});

  function isGroupExpanded(id) {
    if (Object.hasOwn(expandedGroups, id)) return expandedGroups[id];
    // Expand workspace groups by default (and keep active group open); collapse standalone unless active or few groups
    if (id === 'standalone') return selectedWorkspaceId === 'standalone' || workspaces.length === 0;
    return true;
  }

  function toggleGroup(id) {
    setExpandedGroups((prev) => ({ ...prev, [id]: !isGroupExpanded(id) }));
  }

  const groups = [
    ...workspaces,
    ...(standalone && standalone.workflows?.length > 0 ? [standalone] : []),
  ];

  return (
    <FrameNavContext.Provider value={user ? { sidebarOpen, toggleSidebar: () => setSidebarOpen((v) => !v) } : null}>
      <div className={`frame anim-fade-in${user && sidebarOpen ? ' frame--sidebar-open' : ''}`} id="app">
        {user && !sidebarOpen && (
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

        {user && sidebarOpen && (
          <aside className="frame-sidebar anim-blur-in" aria-label="Workspace navigation">
            <div className="frame-sidebar-head">
              <span className="frame-sidebar-brand">
                <LogoMark size={18} />
                <span>FlowPilot</span>
              </span>
              <button
                type="button"
                className="frame-sidebar-toggle"
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                onClick={() => setSidebarOpen(false)}
              >
                <PanelIcon size={15} />
              </button>
            </div>

            <nav className="frame-sidebar-nav">
              {tabs.map((item) => {
                const Icon = TAB_ICONS[item.id] || StackIcon;
                if (item.id !== 'workflows') {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="sb-item"
                      aria-current={item.id === tab ? 'page' : undefined}
                      onClick={() => onTabChange(item.id)}
                    >
                      <Icon size={15} />
                      <span>{item.label}</span>
                    </button>
                  );
                }

                return (
                  <div key={item.id} className="sb-section">
                    <button
                      type="button"
                      className="sb-item"
                      aria-current={tab === 'workflows' && !selectedWorkspaceId && !selectedWorkflowId ? 'page' : undefined}
                      onClick={() => {
                        if (onSelectWorkspace) onSelectWorkspace(null);
                        else onTabChange('workflows');
                      }}
                    >
                      <Icon size={15} />
                      <span>Workflows</span>
                    </button>

                    {groups.length > 0 && (
                      <ul className="sb-tree">
                        {groups.map((ws) => {
                          const open = isGroupExpanded(ws.id);
                          const isWsActive = tab === 'workflows' && selectedWorkspaceId === ws.id && !selectedWorkflowId;
                          return (
                            <li key={ws.id} className="sb-ws-group">
                              <div className="sb-ws-row">
                                <button
                                  type="button"
                                  className="sb-ws-chev"
                                  aria-label={`${open ? 'Collapse' : 'Expand'} ${ws.name}`}
                                  aria-expanded={open}
                                  onClick={() => toggleGroup(ws.id)}
                                >
                                  <ChevronRight size={11} className={open ? 'is-open' : ''} />
                                </button>
                                <button
                                  type="button"
                                  className={`sb-ws-btn${isWsActive ? ' is-active' : ''}`}
                                  onClick={() => onSelectWorkspace?.(ws.id)}
                                  title={ws.name}
                                >
                                  <FolderIcon size={13} />
                                  <span className="sb-ws-name">{ws.name}</span>
                                  <span className="sb-ws-count">{ws.workflows?.length ?? ws.workflowCount ?? 0}</span>
                                </button>
                              </div>

                              {open && ws.workflows && ws.workflows.length > 0 && (
                                <ul className="sb-wf-list">
                                  {ws.workflows.map((wf) => {
                                    const isWfActive = tab === 'workflows' && selectedWorkflowId === wf.id;
                                    return (
                                      <li key={wf.id}>
                                        <button
                                          type="button"
                                          className={`sb-wf-btn${isWfActive ? ' is-active' : ''}`}
                                          onClick={() => onSelectWorkflow?.(wf.id, ws.id)}
                                          title={wf.name}
                                        >
                                          <FlowIcon size={12} />
                                          <span className="sb-wf-name">{wf.name}</span>
                                        </button>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </nav>

            <div className="frame-sidebar-foot">
              <span className={`frame-rail-role frame-rail-role--${user.role.toLowerCase()}`}>
                {user.role.slice(0, 1)}
              </span>
              <span className="frame-sidebar-user mono">{user.id}</span>
            </div>
          </aside>
        )}

        <div className="frame-panel anim-blur-in">{children}</div>
      </div>
    </FrameNavContext.Provider>
  );
}

// Top bar inside the panel: breadcrumb on the left, the screen's actions on the right.
// Supports either `breadcrumbs: [{ label, onClick }]` or legacy `section` + `current` + `onSection`.
export function FrameTopbar({ section, current, actions, onSection, breadcrumbs }) {
  const nav = useContext(FrameNavContext);
  const crumbs = breadcrumbs && breadcrumbs.length > 0
    ? breadcrumbs
    : [
        { label: section, onClick: onSection || null },
        ...(current ? [{ label: current, onClick: null }] : []),
      ];

  return (
    <div className="frame-topbar">
      <div className="frame-crumbs">
        {nav ? (
          <button
            type="button"
            className="frame-crumb-icon frame-crumb-toggle"
            aria-label={nav.sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            title={nav.sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            onClick={nav.toggleSidebar}
          >
            <PanelIcon />
          </button>
        ) : (
          <span className="frame-crumb-icon" aria-hidden="true">
            <PanelIcon />
          </span>
        )}

        {crumbs.map((crumb, index) => {
          const isLast = index === crumbs.length - 1;
          return (
            <span key={`${crumb.label}-${index}`} className="frame-crumb-item">
              {index > 0 && (
                <span className="frame-crumb-sep" aria-hidden="true">
                  <ChevronRight size={12} />
                </span>
              )}
              {isLast ? (
                <span className="frame-crumb-current">{crumb.label}</span>
              ) : crumb.onClick ? (
                <button type="button" className="frame-crumb-section frame-crumb-link" onClick={crumb.onClick}>
                  {crumb.label}
                </button>
              ) : (
                <span className="frame-crumb-section">{crumb.label}</span>
              )}
            </span>
          );
        })}
      </div>
      {actions && <div className="frame-actions">{actions}</div>}
    </div>
  );
}
