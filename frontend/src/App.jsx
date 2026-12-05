import { useState } from 'react';
import TopBar from './components/TopBar.jsx';
import './App.css';

// The whole app is one page. Plain useState decides which tab is open,
// which role is acting, and which workflow / submission is selected.
export default function App() {
  const [tab, setTab] = useState('build');
  const [role, setRole] = useState('STUDENT');
  // Used from A5/A6 on (Open form → workflow, Submit → submission detail)
  const [selectedWorkflowId, setSelectedWorkflowId] = useState(null);
  const [selectedSubmissionId, setSelectedSubmissionId] = useState(null);

  function handleRoleChange(newRole) {
    setRole(newRole);
    // A STUDENT can't use the Inbox, so send them back to Build
    if (newRole === 'STUDENT' && tab === 'inbox') {
      setTab('build');
    }
  }

  return (
    <>
      <TopBar tab={tab} role={role} onTabChange={setTab} onRoleChange={handleRoleChange} />

      <main className="page">
        {/* Placeholders until each screen is built (A3, A5, A7) */}
        {tab === 'build' && <Placeholder title="Build" note="The Build screen arrives in A3." />}
        {tab === 'workflows' && <Placeholder title="Workflows" note="The Workflows screen arrives in A5." />}
        {tab === 'inbox' && <Placeholder title="Inbox" note={`The Inbox for ${role} arrives in A7.`} />}
      </main>
    </>
  );
}

// Temporary empty area for a tab that isn't built yet.
function Placeholder({ title, note }) {
  return (
    <section className="placeholder">
      <h1>{title}</h1>
      <p className="text-secondary">{note}</p>
    </section>
  );
}
