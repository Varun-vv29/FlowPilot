import { useEffect, useRef, useState } from 'react';
import { AlertIcon, ChevronRight, CrossIcon, TickIcon } from './Icons.jsx';
import TracePanel from './TracePanel.jsx';
import './TracePanel.css';
import './WorkspaceTracePanel.css';

const REVEAL_EVERY_MS = 220;

// Workspace-level agent trace timeline:
// - While waiting on the network, shows an honest waiting indicator (never fabricated steps).
// - Once the completed response arrives, plays back the real chronological workspace trace
//   (Analysing -> Identified processes -> per-workflow collapsible traces -> Validating -> Ready).
export default function WorkspaceTracePanel({ draft, loading, mode, onDone, onProgress }) {
  const trace = draft?.trace || null;
  const workflows = draft?.workflows || [];
  const [visibleCount, setVisibleCount] = useState(0);
  const [settled, setSettled] = useState(false);
  const [expandedWorkflows, setExpandedWorkflows] = useState({});
  const endRef = useRef(null);

  useEffect(() => {
    setVisibleCount(0);
    setSettled(false);
    if (!trace || trace.length === 0) {
      if (trace && onDone) onDone();
      return undefined;
    }

    let count = 0;
    let settleTimer = 0;
    const timer = setInterval(() => {
      count += 1;
      setVisibleCount(count);
      if (count >= trace.length) {
        clearInterval(timer);
        if (onDone) onDone();
        settleTimer = setTimeout(() => setSettled(true), 800);
      }
    }, REVEAL_EVERY_MS);

    return () => {
      clearInterval(timer);
      clearTimeout(settleTimer);
    };
  }, [trace]);

  useEffect(() => {
    if (onProgress) onProgress(visibleCount);
    const box = endRef.current && endRef.current.closest('[data-scroll]');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (visibleCount > 0 && box) box.scrollTo({ top: box.scrollHeight, behavior: reduce ? 'auto' : 'smooth' });
  }, [visibleCount]);

  if (loading) {
    return (
      <div className="trace-loading" role="status">
        <div className="trace-entry trace-entry--static">
          <div className="trace-rail">
            <span className="trace-orbit" aria-hidden="true" />
          </div>
          <div className="trace-content">
            <p className="trace-shimmer">
              {mode === 'multi'
                ? 'Agent is analysing requirements and building workspace workflows...'
                : 'Agent is building workspace workflow...'}
            </p>
            <span className="trace-skeleton" style={{ width: '70%' }} />
            <span className="trace-skeleton" style={{ width: '48%' }} />
          </div>
        </div>
      </div>
    );
  }

  if (!trace) {
    return (
      <div className="trace-empty">
        <p>Workspace planning and generation trace will appear here after running.</p>
      </div>
    );
  }

  const workflowByTempId = Object.fromEntries(workflows.map((w) => [w.tempId, w]));
  const items = trace.slice(0, visibleCount);

  return (
    <div className="ws-trace-wrap">
      <div className="ws-trace-note">
        <span>{visibleCount < trace.length ? 'Playing back completed agent trace' : 'Completed agent trace'}</span>
        {draft?.source === 'mock' && <span className="label build-cached">Cached</span>}
      </div>

      <ol className={`trace-list ${settled ? 'trace-list--settled' : ''}`} aria-live="polite" aria-busy={visibleCount < trace.length}>
        {items.map((item, index) => {
          const linkedWorkflow = item.workflowTempId ? workflowByTempId[item.workflowTempId] : null;
          const showGroup = item.kind === 'workflow_start' && linkedWorkflow && (linkedWorkflow.trace?.length > 0);
          const isOpen = Boolean(expandedWorkflows[item.workflowTempId] ?? linkedWorkflow?.status === 'failed');

          return (
            <li key={item.i} className={`trace-entry trace-entry--${toneFor(item)}`}>
              <div className="trace-rail" aria-hidden="true">
                <span className="trace-dot" />
                {index < trace.length - 1 && <span className="trace-line" />}
              </div>
              <div className="trace-content">
                <p className="trace-head">
                  {iconFor(item)}
                  <span className="trace-title">{item.title}</span>
                  <span className="trace-sep">·</span>
                  <span className="trace-time">{formatMs(item.ms)}</span>
                </p>

                {item.kind === 'final' ? (
                  <p className="trace-final">
                    {item.title}: {String(item.detail)}
                  </p>
                ) : (
                  <p className={`trace-body${item.kind === 'error' || item.ok === false ? ' trace-body--warning' : ''}`}>
                    {typeof item.detail === 'string' ? item.detail : JSON.stringify(item.detail)}
                  </p>
                )}

                {showGroup && (
                  <div className="ws-trace-group">
                    <button
                      type="button"
                      className="ws-trace-group-toggle"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setExpandedWorkflows((prev) => ({ ...prev, [item.workflowTempId]: !isOpen }))
                      }
                    >
                      <ChevronRight size={12} className={isOpen ? 'is-open' : ''} />
                      <span>
                        {isOpen ? 'Hide' : 'Inspect'} {linkedWorkflow.name} trace ({linkedWorkflow.trace.length} steps)
                      </span>
                      {linkedWorkflow.trace.some((t) => t.kind === 'tool_result' && t.ok === false) && (
                        <span className="ws-trace-repair">repaired</span>
                      )}
                    </button>
                    {isOpen && (
                      <div className="ws-trace-group-body">
                        <TracePanel trace={linkedWorkflow.trace} immediate />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
        <li ref={endRef} className="trace-end" aria-hidden="true" />
      </ol>
    </div>
  );
}

function toneFor(item) {
  if (item.kind === 'final') return item.ok === false ? 'error' : 'final';
  if (item.kind === 'error' || item.ok === false) return 'error';
  if (item.kind === 'validate' && item.ok === true) return 'ok';
  return 'plan';
}

function iconFor(item) {
  if (item.kind === 'warning') return <AlertIcon size={12} />;
  if (item.kind === 'error' || item.ok === false) return <CrossIcon size={12} />;
  if (item.ok === true) return <TickIcon size={12} />;
  return null;
}

function formatMs(ms) {
  return typeof ms === 'number' ? `${(ms / 1000).toFixed(1)}s` : '';
}
