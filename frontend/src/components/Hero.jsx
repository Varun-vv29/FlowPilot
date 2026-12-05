import { useEffect, useState } from 'react';
import './Hero.css';

// Hero headline: two set lines, split into words so each one can rise in on its own delay
// (interfere: 400ms, then +40ms per word). Lines are explicit, so the break never depends on width.
const TITLE_LINES = [['Turn', 'plain', 'English'], ['into', 'workflows']];

// Landing hero: headline left; subtitle and role-aware actions right;
// the live product frame (children) underneath, on a soft brand glow.
// Only the signed-out landing page shows the headline, subtitle and buttons; signed-in users
// (and the brief session check on load) see just the product window.
// First page load: the staged rise (words from 400ms, 40ms apart). Coming back after sign out,
// the copy returns on the hand-off's timing instead (from 120ms, 25ms apart, quicker rise).
let heroCopyShown = false;

export default function Hero({ user, onStart, onOpenTab, onSignIn, children }) {
  const windowOnly = user !== null;
  return (
    <section
      className={`hero${windowOnly ? ' hero--window-only' : ''}`}
      aria-labelledby={windowOnly ? undefined : 'hero-title'}
      aria-label={windowOnly ? 'FlowPilot workspace' : undefined}
    >
      {!windowOnly && <HeroCopy user={user} onStart={onStart} onOpenTab={onOpenTab} onSignIn={onSignIn} />}

      <div className="hero-stage">
        <div className="hero-glow anim-fade-in" aria-hidden="true" />
        {children}
      </div>
    </section>
  );
}

function HeroCopy({ user, onStart, onOpenTab, onSignIn }) {
  const [returning] = useState(() => heroCopyShown);
  useEffect(() => {
    heroCopyShown = true;
  }, []);
  const wordDelay = (i) => (returning ? 120 + 25 * i : 400 + 40 * i);
  const rise = returning ? 'anim-rise anim-rise--quick' : 'anim-rise';

  return (
      <div className="hero-inner">
        <div className="hero-top">
          <h1 id="hero-title" className="hero-title">
            {TITLE_LINES.map((line, lineIndex) => (
              <span key={line.join(' ')} className="hero-line">
                {line.map((word, i) => {
                  const order = TITLE_LINES.slice(0, lineIndex).flat().length + i;
                  return (
                    <span key={word} className={`hero-word ${rise}`} style={{ animationDelay: `${wordDelay(order)}ms` }}>
                      {word}
                    </span>
                  );
                })}
              </span>
            ))}
          </h1>

          <div className="hero-side">
            <p className={`hero-sub ${rise}`} style={{ animationDelay: returning ? '200ms' : '640ms' }}>
              Describe a college process and FlowPilot&apos;s agent builds the form, the approvals and the
              messages, then runs every request through them.
            </p>
            <div className={`hero-buttons ${rise}`} style={{ animationDelay: returning ? '260ms' : '800ms' }}>
              {/* Signed out, the login card sits right below, so the hero offers a quiet way down instead */}
              {user ? (
                <RoleButtons user={user} onStart={onStart} onOpenTab={onOpenTab} onSignIn={onSignIn} />
              ) : (
                <LearnMoreButton />
              )}
            </div>
          </div>
        </div>
      </div>
  );
}

// Scrolls to the "How it works" statement further down the landing page
function LearnMoreButton() {
  function scrollToHowItWorks() {
    // Aim at the heading, not the section: the section's top padding would leave a gap
    const target = document.getElementById('stmt-title') || document.getElementById('how-it-works');
    if (!target) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  return (
    <button type="button" className="btn btn-secondary hero-learn" onClick={scrollToHowItWorks}>
      Learn more
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

// Shared role-based CTA pair for Hero and Footer (only ADMIN sees creation controls).
export function RoleButtons({ user, onStart, onOpenTab, onSignIn }) {
  if (!user) {
    return (
      <button type="button" className="btn btn-primary" onClick={onSignIn}>
        Sign in
      </button>
    );
  }
  if (user.role === 'ADMIN') {
    return (
      <>
        <button type="button" className="btn btn-secondary" onClick={() => onOpenTab('workflows')}>
          See workflows
        </button>
        <button type="button" className="btn btn-primary" onClick={onStart}>
          Build a workflow
        </button>
      </>
    );
  }
  if (user.role === 'STUDENT') {
    return (
      <>
        <button type="button" className="btn btn-secondary" onClick={() => onOpenTab('mine')}>
          My requests
        </button>
        <button type="button" className="btn btn-primary" onClick={() => onOpenTab('workflows')}>
          See workflows
        </button>
      </>
    );
  }
  return (
    <>
      <button type="button" className="btn btn-secondary" onClick={() => onOpenTab('workflows')}>
        See workflows
      </button>
      <button type="button" className="btn btn-primary" onClick={() => onOpenTab('inbox')}>
        Open inbox
      </button>
    </>
  );
}
