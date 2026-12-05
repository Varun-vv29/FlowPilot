import { useEffect, useState } from 'react';
import { getSamples, USE_MOCKS } from './api.js';
import './App.css';

// A1 scaffold check: proves the tokens, fonts and api.js work.
// A2 replaces this with the real layout (top bar + tabs).
export default function App() {
  const [samples, setSamples] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getSamples()
      .then((body) => setSamples(body.samples))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <main className="scaffold">
      <p className="label">Scaffold check · {USE_MOCKS ? 'mock mode' : 'live API'}</p>
      <h1>FlowPilot</h1>

      {error && <p className="scaffold-error">{error}</p>}
      {!error && !samples && <p className="text-secondary">Loading samples...</p>}
      {samples && (
        <ul className="scaffold-list">
          {samples.map((sample) => (
            <li key={sample.id} className="scaffold-pill">
              {sample.label}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
