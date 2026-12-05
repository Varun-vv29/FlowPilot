import { readFileSync } from 'node:fs';

const readMock = name => JSON.parse(readFileSync(new URL(`../../../mocks/${name}.json`, import.meta.url), 'utf8'));
const mocks = {
  lab: readMock('build_lab_booking'),
  od: readMock('build_od_request'),
  event: readMock('build_event_permission'),
};

export function pickMock(description = '') {
  const text = typeof description === 'string' ? description.toLowerCase() : '';
  const key = text.includes('lab') ? 'lab'
    : /\b(leave|od|on duty)\b/.test(text) ? 'od'
    : /\b(event|club|fest|budget)\b/.test(text) ? 'event' : 'lab';
  return { ...structuredClone(mocks[key]), source: 'mock' };
}

export function templateMessage({ workflow, submission, outcome } = {}) {
  const field = workflow?.fields?.find(item => item.type === 'text');
  const name = submission?.data?.[field?.key] || 'there';
  const action = outcome === 'rejected' ? 'rejected' : 'approved';
  return {
    text: `Hi ${name}, your ${workflow?.name || submission?.workflowName || 'request'} has been ${action}. Status: ${submission?.statusLabel || 'Completed'}.`,
    source: 'fallback',
  };
}
