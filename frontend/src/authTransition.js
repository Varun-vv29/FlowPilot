// Sign in / sign out hand-off between the landing page and the signed-in workspace.
// Plain Web Animations API (no library). Three beats:
//   1. exit (180ms, accelerating): the login card / workspace contents and the hero copy
//      fade out, lifting 6px into a 4px blur. Exits run faster than entrances.
//   2. settle (480ms, ease-out-expo): the hero headline appears or disappears, which moves the
//      product window; instead of jumping, the window (with its glow) glides to its new place (FLIP).
//   3. arrive (CSS, AppFrame.css): sidebar then panel come in while the window settles.
// Under reduced motion there is no movement: a short cross-fade only.

const EXIT_MS = 180;
const SETTLE_MS = 480;
const EASE_IN = 'cubic-bezier(0.7, 0, 0.84, 0)';
const EASE_OUT_EXPO = 'cubic-bezier(0.16, 1, 0.3, 1)';

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Beat 1: fade out what is leaving, then resolve. Returns the window's top before the swap.
export async function exitBeforeAuthChange() {
  const frame = document.getElementById('app');
  if (!frame) return null;
  const leaving = [frame.querySelector('.frame-panel'), frame.querySelector('.frame-side'), document.querySelector('.hero-inner')]
    .filter(Boolean);
  const reduce = reducedMotion();
  const keyframes = reduce
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [
        { opacity: 1, transform: 'none', filter: 'blur(0px)' },
        { opacity: 0, transform: 'translateY(-6px)', filter: 'blur(4px)' },
      ];
  const runs = leaving.map((el) => el.animate(keyframes, { duration: reduce ? 120 : EXIT_MS, easing: EASE_IN, fill: 'forwards' }));
  await Promise.all(runs.map((run) => run.finished)).catch(() => {});
  return frame.getBoundingClientRect().top;
}

// Beat 2: after React has rendered the new state, glide the window from where it was.
// scrollToTop: signing in lands at the top of the (now short) page.
export function settleAfterAuthChange(fromTop, { scrollToTop = false } = {}) {
  if (scrollToTop) window.scrollTo(0, 0);
  const frame = document.getElementById('app');
  const stage = frame?.closest('.hero-stage');
  if (fromTop == null || !stage || reducedMotion()) return;
  const delta = fromTop - frame.getBoundingClientRect().top;
  if (Math.abs(delta) < 1) return;
  stage.animate(
    [{ transform: `translateY(${delta}px)` }, { transform: 'none' }],
    { duration: SETTLE_MS, easing: EASE_OUT_EXPO },
  );
}
