import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getMe, getSubmission, listWorkspaces, logout, onUnauthorized } from './api.js';
import AppFrame from './components/AppFrame.jsx';
import Hero from './components/Hero.jsx';
import LandingSections from './components/LandingSections.jsx';
import TopBar from './components/TopBar.jsx';
import { exitBeforeAuthChange, settleAfterAuthChange } from './authTransition.js';
import { defaultTabForRole, tabsForRole } from './constants.js';
import AuditScreen from './screens/AuditScreen.jsx';
import BuildScreen from './screens/BuildScreen.jsx';
import InboxScreen from './screens/InboxScreen.jsx';
import LoginScreen from './screens/LoginScreen.jsx';
import RequestsScreen from './screens/RequestsScreen.jsx';
import SubmissionDetail from './screens/SubmissionDetail.jsx';
import WorkspacesScreen from './screens/WorkspacesScreen.jsx';
import './App.css';

// Root app: restores the session on load, routes 401 expiry back to LoginScreen,
// and mounts SignedInWorkspace keyed by user + session counter so logout/expiry wipes all state.
export default function App() {
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out, { id, role }
  const [authNotice, setAuthNotice] = useState('');
  const [sessionKey, setSessionKey] = useState(0);
  const [tab, setTab] = useState('workflows');
  const [navSignal, setNavSignal] = useState(0);
  const [focusBuildSeq, setFocusBuildSeq] = useState(0);
  const loginRef = useRef(null);
  const pendingSettle = useRef(null); // { fromTop, scrollToTop } set by sign in / sign out

  // After a sign in / sign out has rendered, glide the window from its old place (authTransition.js)
  useLayoutEffect(() => {
    if (!pendingSettle.current) return;
    const { fromTop, scrollToTop } = pendingSettle.current;
    pendingSettle.current = null;
    settleAfterAuthChange(fromTop, { scrollToTop });
  }, [user]);

  function showFrame() {
    const frame = document.getElementById('app');
    if (frame) {
      const top = frame.getBoundingClientRect().top + window.scrollY - 64 - 24;
      window.scrollTo({ top, behavior: 'smooth' });
    }
  }

  // Restore session after a refresh
  useEffect(() => {
    let active = true;
    getMe()
      .then((body) => {
        if (!active) return;
        setUser(body.user);
        setTab(defaultTabForRole(body.user.role));
      })
      .catch((err) => {
        if (!active) return;
        setUser(null);
        if (err.status !== 401) setAuthNotice(err.message);
      });
    return () => {
      active = false;
    };
  }, []);

  // Any 401 from a workspace call returns the user to login and wipes workspace state
  useEffect(() => {
    onUnauthorized(() => {
      setUser((current) => {
        if (!current) return null;
        setAuthNotice('Your session ended. Sign in again.');
        setSessionKey((k) => k + 1);
        return null;
      });
    });
    return () => onUnauthorized(null);
  }, []);

  async function handleLogin(signedInUser) {
    const fromTop = await exitBeforeAuthChange();
    pendingSettle.current = { fromTop, scrollToTop: true };
    setAuthNotice('');
    setSessionKey((k) => k + 1);
    setTab(defaultTabForRole(signedInUser.role));
    setNavSignal(0);
    setUser(signedInUser);
  }

  async function handleLogout() {
    try {
      await logout();
    } catch {
      // Clear local session state even if the server already restarted or is unreachable
    } finally {
      const fromTop = await exitBeforeAuthChange();
      pendingSettle.current = { fromTop, scrollToTop: false };
      setUser(null);
      setAuthNotice('');
      setSessionKey((k) => k + 1);
    }
  }

  function scrollToLogin() {
    showFrame();
    setTimeout(() => loginRef.current?.focus({ preventScroll: true }), 350);
  }

  // Top-level navigation (TopBar, rail, Hero, Footer): resets sub-selections to list view
  function openTopTab(nextTab) {
    if (!user) {
      scrollToLogin();
      return;
    }
    const allowed = tabsForRole(user.role).some((item) => item.id === nextTab);
    if (!allowed) return;
    setTab(nextTab);
    setNavSignal((n) => n + 1);
    showFrame();
  }

  function startBuilding() {
    if (!user || user.role !== 'ADMIN') return;
    setTab('build');
    setNavSignal((n) => n + 1);
    setFocusBuildSeq((n) => n + 1);
    showFrame();
  }

  return (
    <>
      <TopBar
        user={user}
        tab={tab}
        onTabChange={openTopTab}
        onSignIn={scrollToLogin}
        onLogout={handleLogout}
      />

      <main>
        <Hero user={user} onStart={startBuilding} onOpenTab={openTopTab} onSignIn={scrollToLogin}>
          {!user ? (
            <AppFrame user={user} tab={tab} onTabChange={openTopTab}>
              {user === undefined && (
                <div className="auth-loading" aria-busy="true">
                  <span className="skeleton auth-loading-card" />
                  <p className="auth-loading-text">Checking session...</p>
                </div>
              )}

              {user === null && <LoginScreen ref={loginRef} notice={authNotice} onLogin={handleLogin} />}
            </AppFrame>
          ) : (
            <SignedInWorkspace
              key={`${user.id}:${sessionKey}`}
              user={user}
              tab={tab}
              navSignal={navSignal}
              focusBuildSeq={focusBuildSeq}
              onTabChange={openTopTab}
              onSelectTab={setTab}
            />
          )}
        </Hero>
        {/* The landing sections (features, footer) are only for the signed-out landing page */}
        {user === null && <LandingSections user={user} onStart={startBuilding} onOpenTab={openTopTab} onSignIn={scrollToLogin} />}
      </main>
    </>
  );
}

// Signed-in workspace + sidebar navigation state: unmounts completely on logout, expiry, or user switch.
function SignedInWorkspace({ user, tab, navSignal, focusBuildSeq, onTabChange, onSelectTab }) {
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState(null);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState(null);
  const [selectedSubmission, setSelectedSubmission] = useState(null);
  const [workflowSubsRevision, setWorkflowSubsRevision] = useState(0);
  const [requestsSubmission, setRequestsSubmission] = useState(null);
  const [requestsRevision, setRequestsRevision] = useState(0);
  const [workspacesData, setWorkspacesData] = useState({ workspaces: [], standalone: null });
  const [workspacesRevision, setWorkspacesRevision] = useState(0);
  const textareaRef = useRef(null);

  const loadWorkspaces = useCallback(() => {
    listWorkspaces()
      .then((body) => setWorkspacesData({ workspaces: body.workspaces || [], standalone: body.standalone || null }))
      .catch(() => {
        // Screen-level banners show explicit load errors if user opens Workspaces
      });
  }, []);

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces, workspacesRevision, workflowSubsRevision]);

  // Header/hero/rail tab clicks clear nested detail views so tabs open cleanly at their directory/list
  useEffect(() => {
    if (navSignal === 0) return;
    setSelectedWorkspaceId(null);
    setSelectedWorkflowId(null);
    setSelectedSubmission(null);
    setRequestsSubmission(null);
    setRequestsRevision((n) => n + 1);
  }, [navSignal]);

  useEffect(() => {
    if (focusBuildSeq === 0 || user.role !== 'ADMIN') return;
    const timer = setTimeout(() => textareaRef.current?.focus({ preventScroll: true }), 400);
    return () => clearTimeout(timer);
  }, [focusBuildSeq, user.role]);

  function selectWorkspace(wsId) {
    setSelectedWorkspaceId(wsId);
    setSelectedWorkflowId(null);
    setSelectedSubmission(null);
    onSelectTab('workflows');
  }

  function selectWorkflow(wfId, wsId = null) {
    setSelectedWorkspaceId(wsId);
    setSelectedWorkflowId(wfId);
    setSelectedSubmission(null);
    onSelectTab('workflows');
  }

  function handleWorkspacePublished(workspace) {
    setWorkspacesRevision((n) => n + 1);
    setSelectedWorkspaceId(workspace.id);
    setSelectedWorkflowId(null);
    setSelectedSubmission(null);
    onSelectTab('workflows');
  }

  function handleBackFromWorkflowSub() {
    setSelectedSubmission(null);
    setWorkflowSubsRevision((n) => n + 1);
  }

  function handleBackFromRequestSub() {
    setRequestsSubmission(null);
    setRequestsRevision((n) => n + 1);
  }

  return (
    <AppFrame
      user={user}
      tab={tab}
      onTabChange={onTabChange}
      workspaces={workspacesData.workspaces}
      standalone={workspacesData.standalone}
      selectedWorkspaceId={selectedWorkspaceId}
      selectedWorkflowId={selectedWorkflowId}
      onSelectWorkspace={selectWorkspace}
      onSelectWorkflow={selectWorkflow}
    >
      {/* Build is mounted ONLY for ADMIN (non-admins never mount it or fetch /samples) */}
      {user.role === 'ADMIN' && (
        <div className="frame-screen" hidden={tab !== 'build'}>
          <BuildScreen
            ref={textareaRef}
            active={tab === 'build'}
            onWorkspacePublished={handleWorkspacePublished}
          />
        </div>
      )}

      {/* Workspaces stays mounted (hidden) while a submission detail is open, so Back is instant */}
      {tab === 'workflows' && (
        <div className="frame-screen" hidden={!!selectedSubmission}>
          <WorkspacesScreen
            user={user}
            workspaceId={selectedWorkspaceId}
            workflowId={selectedWorkflowId}
            workspaces={workspacesData.workspaces}
            standalone={workspacesData.standalone}
            submissionsRefreshKey={workflowSubsRevision}
            workspacesRefreshKey={workspacesRevision}
            onSelectWorkspace={selectWorkspace}
            onSelectWorkflow={selectWorkflow}
            onOpenSubmission={setSelectedSubmission}
            onWorkspacesChanged={() => setWorkspacesRevision((n) => n + 1)}
          />
        </div>
      )}
      {tab === 'workflows' && selectedSubmission && (
        <SubmissionDetail
          key={selectedSubmission.id}
          submission={selectedSubmission}
          section="Workflows"
          user={user}
          onBack={handleBackFromWorkflowSub}
          onUpdated={() => setWorkflowSubsRevision((n) => n + 1)}
        />
      )}

      {tab === 'audit' && user.role === 'ADMIN' && <AuditScreen
        workspaces={workspacesData.workspaces}
        onOpenWorkspace={selectWorkspace}
        onOpenWorkflow={selectWorkflow}
        onOpenSubmission={async (id) => {
          const body = await getSubmission(id);
          setRequestsSubmission(body.submission);
          onSelectTab('all');
        }}
      />}

      {/* Inbox for staff and ADMIN (STUDENT has no Inbox) */}
      {tab === 'inbox' && user.role !== 'STUDENT' && (
        <InboxScreen
          role={user.role}
          workspaces={workspacesData.workspaces}
          standalone={workspacesData.standalone}
        />
      )}

      {/* My Requests (non-ADMIN) / All Requests (ADMIN) */}
      {((tab === 'mine' && user.role !== 'ADMIN') || (tab === 'all' && user.role === 'ADMIN')) && (
        <>
          <div className="frame-screen" hidden={!!requestsSubmission}>
            <RequestsScreen
              mode={tab === 'all' ? 'all' : 'mine'}
              refreshKey={requestsRevision}
              workspaces={workspacesData.workspaces}
              standalone={workspacesData.standalone}
              onOpenSubmission={setRequestsSubmission}
            />
          </div>
          {requestsSubmission && (
            <SubmissionDetail
              key={requestsSubmission.id}
              submission={requestsSubmission}
              section={tab === 'all' ? 'All Requests' : 'My Requests'}
              user={user}
              onBack={handleBackFromRequestSub}
              onUpdated={() => setRequestsRevision((n) => n + 1)}
            />
          )}
        </>
      )}
    </AppFrame>
  );
}
