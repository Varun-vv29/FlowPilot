import { forwardRef, useRef, useState } from 'react';
import { login } from '../api.js';
import { DEMO_ACCOUNTS } from '../constants.js';
import { LogoMark } from '../components/Icons.jsx';
import './LoginScreen.css';

// Login page shown inside the product frame whenever there is no active session.
// Props:
//   notice   – optional session-ended / network notice shown above the button
//   onLogin  – called with the signed-in user ({ id, role })
const LoginScreen = forwardRef(function LoginScreen({ notice, onLogin }, usernameRef) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitRef = useRef(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = await login(username, password);
      onLogin(body.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function fillDemoAccount(acct) {
    setUsername(acct.id);
    setPassword(acct.password);
    setError('');
    submitRef.current?.focus();
  }

  const bannerMessage = error || notice;

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="login-head">
          <span className="login-mark" aria-hidden="true">
            <LogoMark size={28} />
          </span>
          <div>
            <h2 className="login-title">Sign in to FlowPilot</h2>
            <p className="login-sub">Enter your campus account ID and password to open your workspace.</p>
          </div>
        </div>

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          <div className="wf-field">
            <label htmlFor="login-username" className="wf-label">
              Login ID
            </label>
            <input
              id="login-username"
              ref={usernameRef}
              name="username"
              type="text"
              autoComplete="username"
              className="input wf-input"
              placeholder="e.g. student.demo"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (error) setError('');
              }}
              disabled={busy}
            />
          </div>

          <div className="wf-field">
            <label htmlFor="login-password" className="wf-label">
              Password
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              className="input wf-input"
              placeholder="Enter password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError('');
              }}
              disabled={busy}
            />
          </div>

          {bannerMessage && (
            <div className="banner-error" role="alert">
              <p className="banner-error-text">{bannerMessage}</p>
            </div>
          )}

          <button ref={submitRef} type="submit" className="btn btn-primary login-submit" disabled={busy}>
            {busy ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <div className="login-hint">
          <p className="login-hint-title">Demo accounts (click to fill)</p>
          <ul className="login-demo-list" aria-label="Demo accounts">
            {DEMO_ACCOUNTS.map((acct) => (
              <li key={acct.id}>
                <button
                  type="button"
                  className="login-demo-row"
                  onClick={() => fillDemoAccount(acct)}
                  title={`Fill credentials for ${acct.id}`}
                >
                  <span className="login-demo-role">{acct.role}</span>
                  <span className="login-demo-id mono">{acct.id}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
});

export default LoginScreen;
