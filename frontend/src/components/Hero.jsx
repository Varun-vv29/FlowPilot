import './Hero.css';

// Hero headline, split into words so each one can rise in on its own delay
// (interfere: 400ms, then +40ms per word).
const TITLE_WORDS = ['Turn', 'plain', 'English', 'into', 'workflows'];

// Landing hero: headline left; subtitle and role-aware actions right;
// the live product frame (children) underneath, on a soft brand glow.
export default function Hero({ user, onStart, onOpenTab, onSignIn, children }) {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-inner">
        <div className="hero-top">
          <h1 id="hero-title" className="hero-title">
            {TITLE_WORDS.map((word, i) => (
              <span key={word} className="hero-word anim-rise" style={{ animationDelay: `${400 + 40 * i}ms` }}>
                {word}
              </span>
            ))}
          </h1>

          <div className="hero-side">
            <p className="hero-sub anim-rise" style={{ animationDelay: '640ms' }}>
              Describe a college process and FlowPilot&apos;s agent builds the form, the approvals and the
              messages, then runs every request through them.
            </p>
            <div className="hero-buttons anim-rise" style={{ animationDelay: '800ms' }}>
              <RoleButtons user={user} onStart={onStart} onOpenTab={onOpenTab} onSignIn={onSignIn} />
            </div>
          </div>
        </div>

        <div className="hero-stage">
          <div className="hero-glow anim-fade-in" aria-hidden="true" />
          {children}
        </div>
      </div>
    </section>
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
