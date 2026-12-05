import { useEffect, useRef, useState } from 'react';
import { tabsForRole } from '../constants.js';
import { RoleButtons } from './Hero.jsx';
import { LogoMark } from './Icons.jsx';
import './LandingSections.css';

// Sections under the product frame, built like interfere's (our own words):
// 1. a strip of campus offices that scrolls sideways (marquee)
// 2. a statement whose highlighted words take turns, with three matching columns
// 3. a card whose words sharpen in as you scroll
// 4. the footer with a closing call to action

const OFFICES = ['Computer labs', 'Departments', 'Student clubs', 'Library', 'Exam cell', 'Hostel office', 'Placement cell', 'Sports office'];

// The three highlighted words and the column each one lights up
const STEPS = [
  {
    word: 'builds',
    title: 'Describe it once',
    body: 'Write the process the way you would explain it. The agent plans the form, the approvals and the conditions, and checks its own work.',
  },
  {
    word: 'routes',
    title: 'Run every request',
    body: 'Each submission moves step by step: approvals wait for the right role, conditions skip what does not apply, and statuses update on their own.',
  },
  {
    word: 'confirms',
    title: 'Close the loop',
    body: 'When a request is approved or rejected, FlowPilot drafts the message for the student, so nobody is left wondering where things stand.',
  },
];

const CYCLE_MS = 3000; // how long each highlighted word stays active (measured on interfere)

const SCROLL_TEXT =
  'Every request that waits on a lost email or a missing signature is time a student does not get back. FlowPilot keeps it moving, from the first message to the last approval.';

export default function LandingSections({ user, onStart, onOpenTab, onSignIn }) {
  return (
    <>
      <OfficeStrip />
      <Statement />
      <ScrollStatement />
      <Footer user={user} onStart={onStart} onOpenTab={onOpenTab} onSignIn={onSignIn} />
    </>
  );
}

// 1. "Made for" label + a slow sideways marquee of campus offices (30 s per loop)
function OfficeStrip() {
  return (
    <section className="strip" aria-label="Who it is for">
      <div className="strip-inner anim-rise" style={{ animationDelay: '1000ms' }}>
        <span className="strip-label">Made for every office on campus</span>
        <div className="strip-track">
          {/* Two copies so the loop is seamless */}
          {[0, 1].map((copy) => (
            <ul key={copy} className="strip-row" aria-hidden={copy === 1}>
              {OFFICES.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </section>
  );
}

// 2. Statement with words that take turns being highlighted, and three columns
function Statement() {
  const [active, setActive] = useState(0);

  useEffect(() => {
    // With reduced motion the first word just stays highlighted, as on interfere
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const timer = setInterval(() => setActive((n) => (n + 1) % STEPS.length), CYCLE_MS);
    return () => clearInterval(timer);
  }, []);

  // Like interfere, one clause at a time is bright with a blue word pill; the others are dim
  // with a grey pill.
  // (Plain helper calls, not components, so React keeps the same spans and the
  // colour transitions can play.)
  const lit = (index) => index === active;
  const word = (index) => (
    <span className={`stmt-word ${lit(index) ? 'is-active' : ''}`}>
      <span className="stmt-word-bg" aria-hidden="true" />
      {STEPS[index].word}
    </span>
  );
  const clause = (index) => `stmt-clause ${lit(index) ? 'is-lit' : ''}`;

  return (
    <section className="stmt" id="how-it-works" aria-labelledby="stmt-title">
      <div className="section-inner">
        <h2 id="stmt-title" className="stmt-title">
          <span className={clause(0)}>FlowPilot {word(0)} the workflow from your words,</span>{' '}
          <span className={clause(1)}>{word(1)} each request through its approvals,</span>{' '}
          <span className={clause(2)}>and {word(2)} the result with the student.</span>
        </h2>

        <div className="stmt-cols">
          {STEPS.map((step, i) => (
            <article key={step.word} className={`stmt-col ${i === active ? 'is-active' : ''}`}>
              <div className="stmt-art" aria-hidden="true">
                {i === 0 && <ArtPrompt />}
                {i === 1 && <ArtTimeline />}
                {i === 2 && <ArtMessage />}
              </div>
              <h3 className="stmt-col-title">{step.title}</h3>
              <p className="stmt-col-body">{step.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

// Small UI sketches for the three columns (decorative)
function ArtPrompt() {
  return (
    <div className="art art-prompt">
      <span className="art-bar" style={{ width: '82%' }} />
      <span className="art-bar" style={{ width: '64%' }} />
      <span className="art-bar" style={{ width: '40%' }} />
      <div className="art-chips">
        <span>Lab booking</span>
        <span>OD request</span>
      </div>
      <span className="art-button">Build workflow</span>
    </div>
  );
}

function ArtTimeline() {
  const rows = [
    ['Lab in-charge approval', 'Approved'],
    ['HOD approval', 'Waiting'],
    ['Mark as booked', ''],
  ];
  return (
    <div className="art art-timeline">
      {rows.map(([label, state], i) => (
        <div key={label} className="art-row">
          <span className={`art-dot ${i === 0 ? 'is-done' : i === 1 ? 'is-wait' : ''}`} />
          <span className="art-row-label">{label}</span>
          {state && <span className={`art-pill ${i === 0 ? 'is-done' : 'is-wait'}`}>{state}</span>}
        </div>
      ))}
    </div>
  );
}

function ArtMessage() {
  return (
    <div className="art art-message">
      <span className="art-meta">Drafted by Gemini</span>
      <span className="art-bar" style={{ width: '90%' }} />
      <span className="art-bar" style={{ width: '76%' }} />
      <span className="art-bar" style={{ width: '58%' }} />
      <span className="art-status">Booked</span>
    </div>
  );
}

// 3. A card whose words go from blurred grey to sharp white as it scrolls up the screen.
// Same maths as interfere's quote: progress 0 → 1 while the card's top moves from 57% to 12%
// of the window height; word i reveals over a window of 3 words.
function ScrollStatement() {
  const cardRef = useRef(null);
  const words = SCROLL_TEXT.split(' ');

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return undefined;
    let frame = 0;
    const update = () => {
      frame = 0;
      const top = card.getBoundingClientRect().top;
      const vh = window.innerHeight;
      const progress = Math.min(1, Math.max(0, (0.5667 * vh - top) / (0.45 * vh)));
      card.style.setProperty('--progress', progress.toFixed(4));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <section className="scroll-stmt" aria-label="Why FlowPilot">
      <div className="section-inner">
        <div className="scroll-card" ref={cardRef} style={{ '--total': words.length }}>
          <p className="scroll-text">
            {words.map((word, i) => (
              <span key={i} className="scroll-word" style={{ '--i': i }}>
                {word}{' '}
              </span>
            ))}
          </p>
          <div className="scroll-byline">
            <LogoMark size={40} />
            <div>
              <p className="scroll-byline-name">FlowPilot</p>
              <p className="scroll-byline-role">Neural Nexus · Track 1</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// 4. Footer: closing headline + role-aware buttons, then the project's links and disclosures
function Footer({ user, onStart, onOpenTab, onSignIn }) {
  const productLinks = user
    ? tabsForRole(user.role).map((t) => t.label)
    : ['Workflows', 'Approvals', 'Request tracking'];

  return (
    <footer className="footer">
      <div className="section-inner">
        <div className="footer-cta">
          <h2 className="footer-title">Turn plain English into workflows</h2>
          <div className="footer-buttons">
            <RoleButtons user={user} onStart={onStart} onOpenTab={onOpenTab} onSignIn={onSignIn} />
          </div>
        </div>

        <div className="footer-cols">
          <div className="footer-col">
            <p className="footer-col-title">Workspace</p>
            {productLinks.map((label) => (
              <p key={label}>{label}</p>
            ))}
          </div>
          <div className="footer-col">
            <p className="footer-col-title">Built with</p>
            <p>Gemini API</p>
            <p>React and Vite</p>
            <p>Express</p>
          </div>
          <div className="footer-col">
            <p className="footer-col-title">Made for</p>
            <p>Neural Nexus, BMSCE ACM</p>
            <p>Track 1 · PS 03</p>
          </div>
          <span className="footer-mark">
            <LogoMark size={20} />
          </span>
        </div>

        <p className="footer-legal">© 2026 FlowPilot. Demo data is made up.</p>
      </div>
    </footer>
  );
}
