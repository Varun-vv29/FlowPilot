import { useRef, useState } from 'react';
import AppFrame, { FrameTopbar } from './components/AppFrame.jsx';
import Hero from './components/Hero.jsx';
import LandingSections from './components/LandingSections.jsx';
import TopBar from './components/TopBar.jsx';
import BuildScreen from './screens/BuildScreen.jsx';
import SubmissionDetail from './screens/SubmissionDetail.jsx';
import WorkflowsScreen from './screens/WorkflowsScreen.jsx';
import './App.css';

// The whole app is one page: a fixed header, the hero, and the product frame that holds
// the current screen. Plain useState decides the tab, the role and the selections.
export default function App() {
  const [tab, setTab] = useState('build');
  const [role, setRole] = useState('STUDENT');
  const [selectedWorkflowId, setSelectedWorkflowId] = useState(null); // Workflows: list or detail
  const [selectedSubmission, setSelectedSubmission] = useState(null); // opened submission (A6 detail)
  const textareaRef = useRef(null);

  // Bring the product frame into view (header tabs and hero buttons use this)
  function showFrame() {
    const frame = document.getElementById('app');
    if (frame) {
      const top = frame.getBoundingClientRect().top + window.scrollY - 64 - 24;
      window.scrollTo({ top, behavior: 'smooth' });
    }
  }

  // Header / hero navigation: opening Workflows this way starts at the list
  function openTab(newTab) {
    if (newTab === 'workflows') {
      setSelectedWorkflowId(null);
      setSelectedSubmission(null);
    }
    setTab(newTab);
    showFrame();
  }

  function handleRoleChange(newRole) {
    setRole(newRole);
    // A STUDENT can't use the Inbox, so send them back to Build
    if (newRole === 'STUDENT' && tab === 'inbox') {
      setTab('build');
    }
  }

  // "Build a workflow": open Build, scroll to it and put the cursor in the prompt
  function startBuilding() {
    setTab('build');
    showFrame();
    setTimeout(() => textareaRef.current && textareaRef.current.focus({ preventScroll: true }), 400);
  }

  // Build → "Open form": the Workflows tab with that workflow selected
  function openForm(workflow) {
    setSelectedWorkflowId(workflow.id);
    setSelectedSubmission(null);
    setTab('workflows');
  }

  function selectWorkflow(id) {
    setSelectedWorkflowId(id);
    setSelectedSubmission(null);
  }

  return (
    <>
      <TopBar tab={tab} role={role} onTabChange={openTab} onRoleChange={handleRoleChange} onStart={startBuilding} />

      <main>
        <Hero onStart={startBuilding} onBrowse={() => openTab('workflows')}>
          <AppFrame tab={tab} role={role} onTabChange={openTab}>
            {/* Build stays mounted (just hidden) so a finished trace survives a tab switch */}
            <div className="frame-screen" hidden={tab !== 'build'}>
              <BuildScreen ref={textareaRef} active={tab === 'build'} onOpenForm={openForm} />
            </div>

            {/* Workflows stays mounted (hidden) while a submission is open, so Back is instant */}
            {tab === 'workflows' && (
              <div className="frame-screen" hidden={!!selectedSubmission}>
                <WorkflowsScreen
                  workflowId={selectedWorkflowId}
                  onSelect={selectWorkflow}
                  onOpenSubmission={setSelectedSubmission}
                />
              </div>
            )}
            {tab === 'workflows' && selectedSubmission && (
              <SubmissionDetail
                key={selectedSubmission.id}
                submission={selectedSubmission}
                section="Workflows"
                onBack={() => setSelectedSubmission(null)}
              />
            )}

            {/* Placeholder until the Inbox is built (A7) */}
            {tab === 'inbox' && <Placeholder section="Inbox" title="Inbox" note={`The Inbox for ${role} arrives in A7.`} />}
          </AppFrame>
        </Hero>
        <LandingSections onStart={startBuilding} onBrowse={() => openTab('workflows')} />
      </main>
    </>
  );
}

// Temporary content for a tab that isn't built yet.
function Placeholder({ section, title, note }) {
  return (
    <>
      <FrameTopbar section={section} current={title} />
      <section className="placeholder">
        <h1>{title}</h1>
        <p className="text-secondary">{note}</p>
      </section>
    </>
  );
}
