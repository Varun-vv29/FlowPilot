import { createContext, useContext, useEffect, useRef, useState } from 'react';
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

// The slow staged entrance (frame fades in, contents blur in after 800ms) belongs to the first
// page load only. Every later mount (sign in, sign out, session restore) keeps the frame on screen
// and brings its contents in on the hand-off's arrive beat (authTransition.js, base.css).
let frameHasMounted = false;

// Collapse / expand timing, shared with AppFrame.css (--fp-sidebar-duration / --fp-sidebar-ease)
const SIDEBAR_MS = 280;

// The product window under the hero: a translucent frame with one sidebar that animates between
// an icon rail (collapsed) and the labelled workspace tree (expanded), and a dark inner panel.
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
  const [quickEntrance] = useState(() => frameHasMounted);
  useEffect(() => {
    frameHasMounted = true;
  }, []);
  const frameAnim = quickEntrance ? '' : ' anim-fade-in';
  const sideAnim = quickEntrance ? 'anim-side-in' : 'anim-blur-in';
  const panelAnim = quickEntrance ? 'anim-panel-in' : 'anim-blur-in';
  const [sidebarOpen, setSidebarOpen] = useState(false); // icon rail by default (original look); the top-bar panel icon opens the workspace tree
  const [expandedGroups, setExpandedGroups] = useState({});
  const [enteringGroup, setEnteringGroup] = useState(null);
  const [animating, setAnimating] = useState(false);
  const animTimer = useRef(0);
  const navRef = useRef(null);
  const glideRef = useRef(null);

  function isGroupExpanded(id) {
    if (Object.hasOwn(expandedGroups, id)) return expandedGroups[id];
    // Expand workspace groups by default (and keep active group open); collapse standalone unless active or few groups
    if (id === 'standalone') return selectedWorkspaceId === 'standalone' || workspaces.length === 0;
    return true;
  }

  function toggleGroup(id) {
    const opening = !isGroupExpanded(id);
    setEnteringGroup(opening ? id : null); // only a group the user unfolds staggers its rows in
    setExpandedGroups((prev) => ({ ...prev, [id]: opening }));
  }

  // While the width animates, labels hold off their ellipsis (no "Mo…" flicker)
  function toggleSidebar() {
    setSidebarOpen((v) => !v);
    setAnimating(true);
    clearTimeout(animTimer.current);
    animTimer.current = setTimeout(() => setAnimating(false), SIDEBAR_MS);
  }

  useEffect(() => () => clearTimeout(animTimer.current), []);
  useGlideHighlight(navRef, glideRef, sidebarOpen);

  const groups = [
    ...workspaces,
    ...(standalone && standalone.workflows?.length > 0 ? [standalone] : []),
  ];

  return (
    <FrameNavContext.Provider value={user ? { sidebarOpen, toggleSidebar } : null}>
      <div className={`frame${frameAnim}${user && sidebarOpen ? ' frame--sidebar-open' : ''}`} id="app">
        {user && (
          <aside
            className={`frame-side ${sideAnim}`}
            data-state={sidebarOpen ? 'open' : 'closed'}
            data-animating={animating ? '' : undefined}
            aria-label="App sections"
          >
            <div className="frame-sidebar-head">
              <span className="frame-sidebar-brand">
                <span className="frame-side-logo">
                  <LogoMark size={20} />
                </span>
                <span className="sb-label">FlowPilot</span>
              </span>
            </div>

            <nav className="frame-sidebar-nav" ref={navRef}>
              {/* One shared hover surface that glides between the buttons (see useGlideHighlight) */}
              <span className="sb-glide" ref={glideRef} aria-hidden="true" />
              {tabs.map((item) => {
                const Icon = TAB_ICONS[item.id] || StackIcon;
                if (item.id !== 'workflows') {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="sb-item"
                      title={sidebarOpen ? undefined : item.label}
                      aria-label={sidebarOpen ? undefined : item.label}
                      aria-current={item.id === tab ? 'page' : undefined}
                      onClick={() => onTabChange(item.id)}
                    >
                      <Icon />
                      <span className="sb-label">{item.label}</span>
                    </button>
                  );
                }

                return (
                  <div key={item.id} className="sb-section">
                    <button
                      type="button"
                      className="sb-item"
                      title={sidebarOpen ? undefined : item.label}
                      aria-label={sidebarOpen ? undefined : item.label}
                      aria-current={
                        tab === 'workflows' && (!sidebarOpen || (!selectedWorkspaceId && !selectedWorkflowId))
                          ? 'page'
                          : undefined
                      }
                      onClick={() => {
                        if (onSelectWorkspace) onSelectWorkspace(null);
                        else onTabChange('workflows');
                      }}
                    >
                      <Icon />
                      <span className="sb-label">{item.label}</span>
                    </button>

                    {groups.length > 0 && (
                      // Folds away (height + fade) when the sidebar collapses to icons
                      <div className="sb-fold" inert={sidebarOpen ? undefined : ''}>
                        <ul className="sb-tree">
                          {groups.map((ws) => {
                            const open = isGroupExpanded(ws.id);
                            const isWsActive = tab === 'workflows' && selectedWorkspaceId === ws.id && !selectedWorkflowId;
                            const rows = ws.workflows?.length || 0;
                            // 33ms apart, closer past 10 rows so a long list doesn't wait
                            const stagger = 33 * Math.sqrt(Math.min(1, 10 / Math.max(rows, 1)));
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
                                    <span className={`sb-chev-icon${open ? ' is-open' : ''}`}>
                                      <ChevronRight size={11} />
                                    </span>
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

                                {open && rows > 0 && (
                                  <ul className={`sb-wf-list${enteringGroup === ws.id ? ' is-entering' : ''}`}>
                                    {ws.workflows.map((wf, index) => {
                                      const isWfActive = tab === 'workflows' && selectedWorkflowId === wf.id;
                                      return (
                                        <li key={wf.id} style={{ '--sb-stagger': `${Math.round(index * stagger)}ms` }}>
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
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>

            <div className="frame-sidebar-foot" title={sidebarOpen ? undefined : `${user.id} (${user.role})`}>
              <span className={`frame-rail-role frame-rail-role--${user.role.toLowerCase()}`}>
                {user.role.slice(0, 1)}
              </span>
              <span className="frame-sidebar-user mono sb-label">{user.id}</span>
            </div>
          </aside>
        )}

        <div className={`frame-panel ${panelAnim}`}>{children}</div>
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
            aria-expanded={nav.sidebarOpen}
            title={nav.sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            onClick={nav.toggleSidebar}
          >
            <AnimatedPanelIcon closed={!nav.sidebarOpen} />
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

// The top-bar trigger's icon: its panel divider slides 2px left while the sidebar is closed,
// so the icon shows the sidebar's state. CSS transitions don't run on mount, so it starts at rest.
function AnimatedPanelIcon({ closed }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className={`fp-panel-icon${closed ? ' is-closed' : ''}`}>
      <rect fill="none" stroke="currentColor" strokeWidth="1.5" x="2" y="3" width="12" height="10" rx="2" />
      <path className="fp-panel-icon-line" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" d="M6 3v10" />
    </svg>
  );
}

// One hover surface shared by every sidebar button: it glides from the button lit before to the
// one under the pointer (or keyboard focus) on a spring (stiffness 500, damping 40), fades in from
// nothing when none was lit and fades out where it is when the pointer leaves (200ms, CSS ease).
const BUTTONS = '.sb-item, .sb-ws-chev, .sb-ws-btn, .sb-wf-btn';

function useGlideHighlight(navRef, glideRef, sidebarOpen) {
  const state = useRef({ shown: false, pos: null, vel: null, target: null, frame: 0 });

  // Toggling the sidebar resizes every button: let the surface fade out instead of chasing them
  useEffect(() => {
    const s = state.current;
    if (glideRef.current) glideRef.current.style.opacity = '0';
    s.shown = false;
    cancelAnimationFrame(s.frame);
  }, [sidebarOpen, glideRef]);

  useEffect(() => {
    const nav = navRef.current;
    const glide = glideRef.current;
    if (!nav || !glide) return undefined;
    const s = state.current;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

    function paint(p) {
      glide.style.transform = `translate(${p.x}px, ${p.y}px)`;
      glide.style.width = `${p.w}px`;
      glide.style.height = `${p.h}px`;
    }

    function step() {
      const keys = ['x', 'y', 'w', 'h'];
      const dt = 1 / 60;
      let moving = false;
      for (const k of keys) {
        const force = -500 * (s.pos[k] - s.target[k]) - 40 * s.vel[k];
        s.vel[k] += force * dt;
        s.pos[k] += s.vel[k] * dt;
        if (Math.abs(s.vel[k]) > 0.05 || Math.abs(s.pos[k] - s.target[k]) > 0.05) moving = true;
      }
      paint(s.pos);
      s.frame = moving ? requestAnimationFrame(step) : 0;
      if (!moving) paint((s.pos = { ...s.target }));
    }

    function moveTo(button) {
      const navBox = nav.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      s.target = {
        x: box.left - navBox.left + nav.scrollLeft,
        y: box.top - navBox.top + nav.scrollTop,
        w: box.width,
        h: box.height,
      };
      glide.style.borderRadius = getComputedStyle(button).borderRadius;
      if (!s.shown || !s.pos || reduce.matches) {
        // Nothing lit before (or reduced motion): appear in place, then fade in
        cancelAnimationFrame(s.frame);
        s.pos = { ...s.target };
        s.vel = { x: 0, y: 0, w: 0, h: 0 };
        paint(s.pos);
      } else if (!s.frame) {
        s.frame = requestAnimationFrame(step);
      }
      s.shown = true;
      glide.style.opacity = '1';
    }

    function hide() {
      s.shown = false;
      glide.style.opacity = '0';
    }

    function onOver(e) {
      const button = e.target.closest(BUTTONS);
      if (button && nav.contains(button) && !button.disabled) moveTo(button);
    }

    function onFocusIn(e) {
      const button = e.target.closest(BUTTONS);
      if (button && button.matches(':focus-visible')) moveTo(button);
    }

    function onFocusOut(e) {
      if (!nav.contains(e.relatedTarget) && !nav.matches(':hover')) hide();
    }

    nav.addEventListener('pointerover', onOver);
    nav.addEventListener('pointerleave', hide);
    nav.addEventListener('focusin', onFocusIn);
    nav.addEventListener('focusout', onFocusOut);
    return () => {
      cancelAnimationFrame(s.frame);
      nav.removeEventListener('pointerover', onOver);
      nav.removeEventListener('pointerleave', hide);
      nav.removeEventListener('focusin', onFocusIn);
      nav.removeEventListener('focusout', onFocusOut);
    };
  }, [navRef, glideRef]);
}
