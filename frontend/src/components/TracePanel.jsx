import { useEffect, useRef, useState } from 'react';
import { CrossIcon, FileIcon, TickIcon } from './Icons.jsx';
import './TracePanel.css';

const REVEAL_EVERY_MS = 350; // DESIGN.md: one item every 350 ms

// The agent's steps, drawn like interfere's Activity timeline: a dot and a hairline rail on the
// left, a small "title · time" header, and the body. Each entry's dot fades in first, then its
// content sharpens in out of a 4px blur.
// Props:
//   trace     – array of TraceItem, or null before any build
//   loading   – true while the build request is running
//   onDone    – called once every item has been revealed
//   onProgress – called with the number of items shown so far
export default function TracePanel({ trace, loading, onDone, onProgress, immediate = false }) {
  const [visibleCount, setVisibleCount] = useState(() => (immediate && trace ? trace.length : 0));
  // Once the last entry has finished animating, the list is "settled": its animations are
  // switched off so hiding and showing the panel (tab switches) never replays them.
  const [settled, setSettled] = useState(immediate);
  const endRef = useRef(null);

  // Each new trace starts from zero and reveals one item at a time (unless immediate=true)
  useEffect(() => {
    if (!trace || trace.length === 0) {
      setVisibleCount(0);
      setSettled(false);
      return undefined;
    }
    if (immediate) {
      setVisibleCount(trace.length);
      setSettled(true);
      if (onDone) onDone();
      return undefined;
    }
    setVisibleCount(0);
    setSettled(false);

    let count = 0;
    let settleTimer = 0;
    const timer = setInterval(() => {
      count += 1;
      setVisibleCount(count);
      if (count >= trace.length) {
        clearInterval(timer);
        if (onDone) onDone();
        // The last entry's content finishes 400ms + 500ms after it appears
        settleTimer = setTimeout(() => setSettled(true), 950);
      }
    }, REVEAL_EVERY_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(settleTimer);
    };
    // Only a new trace restarts the reveal (the callbacks are new functions every render)
  }, [trace, immediate]);

  useEffect(() => {
    if (onProgress) onProgress(visibleCount);
    // Keep the newest entry in view while the trace plays: scroll the panel, not the page
    const box = endRef.current && endRef.current.closest('[data-scroll]');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (visibleCount > 0 && box) box.scrollTo({ top: box.scrollHeight, behavior: reduce ? 'auto' : 'smooth' });
  }, [visibleCount]);

  if (loading) return <TraceLoading />;

  if (!trace) {
    return (
      <div className="trace-empty">
        <p>The agent&apos;s steps will appear here.</p>
      </div>
    );
  }

  const items = trace.slice(0, visibleCount);
  return (
    <ol className={`trace-list ${settled ? 'trace-list--settled' : ''}`} aria-live="polite" aria-busy={visibleCount < trace.length}>
      {items.map((item, index) => (
        <TraceEntry key={item.i} item={item} last={index === trace.length - 1} />
      ))}
      <li ref={endRef} className="trace-end" aria-hidden="true" />
    </ol>
  );
}

// "Agent is building..." with interfere's shimmer sweep and spinning orbit
function TraceLoading() {
  return (
    <div className="trace-loading" role="status">
      <div className="trace-entry trace-entry--static">
        <div className="trace-rail">
          <span className="trace-orbit" aria-hidden="true" />
        </div>
        <div className="trace-content">
          <p className="trace-shimmer">Agent is building...</p>
          <span className="trace-skeleton" style={{ width: '64%' }} />
          <span className="trace-skeleton" style={{ width: '42%' }} />
        </div>
      </div>
    </div>
  );
}

// One timeline entry, rendered by kind: plan / tool_call / tool_result / final / error
function TraceEntry({ item, last }) {
  const view = describe(item);
  return (
    <li className={`trace-entry trace-entry--${view.tone}`}>
      <div className="trace-rail" aria-hidden="true">
        <span className="trace-dot" />
        {!last && <span className="trace-line" />}
      </div>
      <div className="trace-content">
        <p className="trace-head">
          {view.icon}
          <span className="trace-title">{view.title}</span>
          <span className="trace-sep">·</span>
          <span className="trace-time">{formatMs(item.ms)}</span>
        </p>
        {view.body}
      </div>
    </li>
  );
}

// Decide the header text, body and colour for each kind of trace item
function describe(item) {
  if (item.kind === 'plan') {
    return { tone: 'plan', title: 'Plan', body: <p className="trace-body">{String(item.detail)}</p> };
  }
  if (item.kind === 'tool_call') {
    return { tone: 'call', title: 'Tool call', body: <ToolCall item={item} /> };
  }
  if (item.kind === 'tool_result' && item.ok === false) {
    // ok:false is the wow moment: a red block listing every error
    return {
      tone: 'failed',
      icon: <CrossIcon size={12} />,
      title: `${item.title} failed`,
      body: (
        <div className="trace-failed">
          {errorMessages(item.detail).map((message) => (
            <p key={message} className="trace-failed-line">
              <span className="trace-failed-mark" aria-hidden="true" />
              {message}
            </p>
          ))}
        </div>
      ),
    };
  }
  if (item.kind === 'tool_result') {
    return { tone: 'ok', icon: <TickIcon size={12} />, title: resultSummary(item) };
  }
  if (item.kind === 'final') {
    return {
      tone: 'final',
      icon: <TickIcon size={12} />,
      title: item.title,
      body: (
        <p className="trace-final">
          {item.title}: {String(item.detail)}
        </p>
      ),
    };
  }
  // kind "error": the agent fell back to a cached workflow
  return {
    tone: 'error',
    title: item.title || 'Fallback',
    body: <p className="trace-body trace-body--warning">{typeof item.detail === 'string' ? item.detail : 'Used a cached workflow'}</p>,
  };
}

// A tool call: mono row with the tool name and a short args summary.
// Click it to open the full JSON, shown like interfere's code block.
function ToolCall({ item }) {
  const [open, setOpen] = useState(false);
  const summary = argsSummary(item.title, item.detail);
  const lines = JSON.stringify(item.detail, null, 2).split('\n');
  return (
    <div className="trace-call">
      <button type="button" className="trace-call-pill" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="trace-call-name">{item.title}</span>
        {summary && <span className="trace-call-args">{summary}</span>}
        <svg className="trace-call-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M4.5 3l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="trace-code">
          <div className="trace-code-head">
            <FileIcon size={14} />
            <span>{item.title}.json</span>
          </div>
          <pre className="trace-json">
            {lines.map((line, i) => (
              <span key={i} className="trace-json-line">
                <span className="trace-json-num">{i + 1}</span>
                {highlight(line)}
              </span>
            ))}
          </pre>
        </div>
      )}
    </div>
  );
}

// Colour one line of pretty-printed JSON: keys, strings, numbers and true/false/null.
// Matches a quoted string (and whether a ":" follows it, making it a key), a number, or a literal.
const TOKEN = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?)|\b(true|false|null)\b/g;
function highlight(line) {
  const parts = [];
  let last = 0;
  for (const match of line.matchAll(TOKEN)) {
    if (match.index > last) parts.push(line.slice(last, match.index));
    const [text, str, colon, num, lit] = match;
    let cls = 'tok-lit';
    if (str) cls = colon ? 'tok-key' : 'tok-str';
    else if (num) cls = 'tok-num';
    parts.push(
      <span key={match.index} className={cls}>
        {str || num || lit}
      </span>
    );
    if (colon) parts.push(colon);
    last = match.index + text.length;
  }
  parts.push(line.slice(last));
  return parts;
}

// 1950 → "1.9s" (time since the run started, like interfere's "4 min ago")
function formatMs(ms) {
  return typeof ms === 'number' ? `${(ms / 1000).toFixed(1)}s` : '';
}

// Short, readable summary of a tool call's arguments
function argsSummary(tool, args) {
  if (!args || typeof args !== 'object') return '';
  if (tool === 'set_form_fields' && Array.isArray(args.fields)) return `${args.fields.length} fields`;
  if (tool === 'add_step') return [args.type, args.label].filter(Boolean).join(' · ');
  if (tool === 'update_step') {
    const changes = Object.entries(args)
      .filter(([key]) => key !== 'stepId')
      .map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`);
    return [args.stepId, ...changes].join(' · ');
  }
  if (tool === 'remove_step') return args.stepId || '';
  if (tool === 'publish_workflow') return args.name || '';
  const text = JSON.stringify(args);
  return text === '{}' ? '' : text.slice(0, 60);
}

// Short summary of a successful tool result
function resultSummary(item) {
  const d = item.detail || {};
  if (typeof d.count === 'number') return `${d.count} fields set`;
  if (d.stepId) return `${d.stepId} saved`;
  if (Array.isArray(d.errors)) return 'Valid';
  if (d.removed) return `${d.removed} removed`;
  if (item.title === 'publish_workflow') return 'Published';
  return 'OK';
}

// Error messages from { errors: [{ path, message }] } or { error: "..." }
function errorMessages(detail) {
  if (!detail) return ['Unknown error'];
  if (Array.isArray(detail.errors) && detail.errors.length) return detail.errors.map((e) => e.message);
  if (detail.error) return [detail.error];
  return ['Unknown error'];
}
