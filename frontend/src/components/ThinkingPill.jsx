import { ThinkingOrb } from 'thinking-orbs';
import './ThinkingPill.css';

// Status pill for agent work in progress: the animated "composing" orb (thinking-orbs, MIT,
// https://orbs.jakubantalik.com) beside a short status line. Pinned to the dark palette, since
// it only appears on FlowPilot's dark panels. The orb is decorative; the text carries the status.
export default function ThinkingPill({ children }) {
  return (
    <div className="thinking-pill">
      <span className="thinking-pill-orb" aria-hidden="true">
        <ThinkingOrb state="composing" size={64} theme="dark" />
      </span>
      <span className="thinking-pill-text trace-shimmer">{children}</span>
    </div>
  );
}
