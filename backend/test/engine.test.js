// Tests for the workflow engine (ARCHITECTURE.md → Engine rules + Locked details).
// Run from the repo root: node --test backend/test/engine.test.js
// Uses the real store and the agent stub, so messages come back with source 'fallback'.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { startSubmission, decide, veto } from '../src/engine.js';
import * as store from '../src/store.js';

function readMock(name) {
  const file = fileURLToPath(new URL(`../../mocks/${name}`, import.meta.url));
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const labBooking = () => store.getWorkflow('wf_lab_booking');

function labData(hours) {
  return {
    student_name: 'Varun Vaval',
    usn: '1BM24CS150',
    email: 'varun.cs24@bmsce.ac.in',
    lab: 'AI/ML Lab',
    date: '2026-12-09',
    hours,
    purpose: 'Train the CNN model for our mini project',
  };
}

// A small workflow built in a test, to try one engine rule at a time
function makeWorkflow(fields, steps) {
  return {
    id: 'wf_test',
    name: 'Test Flow',
    description: 'test',
    fields,
    steps: steps.map((step, i) => ({ id: `s${i + 1}`, when: null, ...step })),
    createdAt: '2026-12-05T00:00:00.000Z',
  };
}

const results = (sub) => sub.timeline.map((entry) => `${entry.stepId}:${entry.result}`);

// ---------- startSubmission ----------

test('start: lab booking stops at the first approval, shaped like submission_create.json', async () => {
  const sub = await startSubmission(labBooking(), labData(3), 'student.demo');
  const mock = readMock('submission_create.json').submission;

  assert.deepEqual(Object.keys(sub), Object.keys(mock), 'same keys in the same order as the mock');
  assert.match(sub.id, /^sub_2\d{3}$/);
  assert.equal(sub.workflowId, 'wf_lab_booking');
  assert.equal(sub.workflowName, 'Lab Booking Request');
  assert.deepEqual(sub.data, labData(3));
  assert.equal(sub.status, 'pending_approval');
  assert.equal(sub.statusLabel, 'Waiting for FACULTY');
  assert.equal(sub.currentStepId, 's1');
  assert.equal(sub.waitingForRole, 'FACULTY');
  assert.deepEqual(Object.keys(sub.timeline[0]), Object.keys(mock.timeline[0]), 'timeline entry keys match the mock');
  assert.deepEqual(results(sub), ['s1:waiting']);
  assert.deepEqual(
    { by: sub.timeline[0].by, comment: sub.timeline[0].comment, label: sub.timeline[0].label, type: sub.timeline[0].type },
    { by: null, comment: null, label: 'Lab in-charge approval', type: 'approval' },
  );
  assert.equal(sub.message, null);
  assert.ok(sub.createdAt && sub.updatedAt);
});

test('start: the submission is saved in the store', async () => {
  const sub = await startSubmission(labBooking(), labData(3), 'student.demo');
  assert.deepEqual(store.getSubmission(sub.id), sub);
});

test('start: a workflow with no approval runs to the end straight away', async () => {
  const workflow = makeWorkflow(
    [{ key: 'name', label: 'Name', type: 'text', required: true }],
    [
      { type: 'status_update', label: 'Mark done', status: 'Done' },
      { type: 'notify', label: 'Tell them', to: 'SUBMITTER', purpose: 'Say it is done' },
    ],
  );
  const sub = await startSubmission(workflow, { name: 'Asha Kumar' }, 'student.demo');
  assert.equal(sub.status, 'completed');
  assert.equal(sub.statusLabel, 'Done');
  assert.deepEqual(results(sub), ['s1:done', 's2:done']);
  assert.ok(sub.message);
});

// ---------- The "Done when" flows from roles/B_BACKEND.md ----------

test('done-when: hours 3 → FACULTY approves → waits for HOD → HOD approves → completed "Booked" with a message', async () => {
  const workflow = labBooking();
  let sub = await startSubmission(workflow, labData(3), 'student.demo');

  sub = await decide(sub, workflow, { role: 'FACULTY', decision: 'approve', comment: 'Slot is free' });
  assert.equal(sub.status, 'pending_approval');
  assert.equal(sub.statusLabel, 'Waiting for HOD');
  assert.equal(sub.currentStepId, 's2');
  assert.equal(sub.waitingForRole, 'HOD');
  assert.deepEqual(results(sub), ['s1:approved', 's2:waiting']);
  assert.equal(sub.timeline[0].by, 'FACULTY');
  assert.equal(sub.timeline[0].comment, 'Slot is free');

  sub = await decide(sub, workflow, { role: 'HOD', decision: 'approve', comment: 'OK for project' });
  assert.equal(sub.status, 'completed');
  assert.equal(sub.statusLabel, 'Booked');
  assert.equal(sub.currentStepId, null);
  assert.equal(sub.waitingForRole, null);
  assert.deepEqual(results(sub), ['s1:approved', 's2:approved', 's3:done', 's4:done']);
  assert.equal(sub.timeline[1].by, 'HOD');
  assert.deepEqual(Object.keys(sub.message), ['text', 'source']);
  assert.equal(sub.message.source, 'fallback');
  assert.equal(store.getSubmission(sub.id).status, 'completed');
});

test('done-when: hours 1 → after FACULTY approves, the HOD step is skipped and it completes', async () => {
  const workflow = labBooking();
  let sub = await startSubmission(workflow, labData(1), 'student.demo');
  sub = await decide(sub, workflow, { role: 'FACULTY', decision: 'approve', comment: null });

  assert.equal(sub.status, 'completed');
  assert.equal(sub.statusLabel, 'Booked');
  assert.deepEqual(results(sub), ['s1:approved', 's2:skipped', 's3:done', 's4:done']);
  assert.equal(sub.timeline[1].comment, 'Condition hours > 2 was false');
  assert.equal(sub.timeline[1].by, null);
});

// ---------- Rejection ----------

test('reject: stops at once, labels "Rejected by <ROLE>", drafts a rejection message, adds no later steps', async () => {
  const workflow = labBooking();
  let sub = await startSubmission(workflow, labData(3), 'student.demo');
  sub = await decide(sub, workflow, { role: 'FACULTY', decision: 'reject', comment: 'Lab is under maintenance' });

  assert.equal(sub.status, 'rejected');
  assert.equal(sub.statusLabel, 'Rejected by FACULTY');
  assert.equal(sub.currentStepId, null);
  assert.equal(sub.waitingForRole, null);
  assert.deepEqual(results(sub), ['s1:rejected']);
  assert.equal(sub.timeline[0].by, 'FACULTY');
  assert.equal(sub.timeline[0].comment, 'Lab is under maintenance');
  assert.match(sub.message.text, /rejected/);
  assert.match(sub.message.text, /Rejected by FACULTY/, 'statusLabel is updated before the message is drafted');
});

test('reject: a HOD rejection after a FACULTY approval keeps the approval in the timeline', async () => {
  const workflow = labBooking();
  let sub = await startSubmission(workflow, labData(5), 'student.demo');
  sub = await decide(sub, workflow, { role: 'FACULTY', decision: 'approve', comment: null });
  sub = await decide(sub, workflow, { role: 'HOD', decision: 'reject', comment: 'Too long' });

  assert.equal(sub.statusLabel, 'Rejected by HOD');
  assert.deepEqual(results(sub), ['s1:approved', 's2:rejected']);
});

// ---------- Locked details ----------

test('a decision updates the waiting entry in place instead of adding a new one', async () => {
  const workflow = labBooking();
  let sub = await startSubmission(workflow, labData(3), 'student.demo');
  const waitingAt = sub.timeline[0].at;
  sub = await decide(sub, workflow, { role: 'FACULTY', decision: 'approve', comment: 'Fine' });

  assert.equal(sub.timeline.filter((entry) => entry.stepId === 's1').length, 1);
  assert.ok(sub.timeline[0].at >= waitingAt);
});

test('decide does not change the submission object it is given', async () => {
  const workflow = labBooking();
  const sub = await startSubmission(workflow, labData(3), 'student.demo');
  const before = JSON.stringify(sub);
  await decide(sub, workflow, { role: 'FACULTY', decision: 'approve', comment: null });
  assert.equal(JSON.stringify(sub), before);
});

test('a condition on an empty optional field is false, so the step is skipped', async () => {
  const workflow = makeWorkflow(
    [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'attendees', label: 'Attendees', type: 'number', required: false },
    ],
    [
      { type: 'approval', label: 'HOD (big events)', approverRole: 'HOD', when: { field: 'attendees', op: '!=', value: 0 } },
      { type: 'notify', label: 'Tell them', to: 'SUBMITTER', purpose: 'Confirm' },
    ],
  );
  const sub = await startSubmission(workflow, { name: 'Asha Kumar' }, 'student.demo');
  assert.deepEqual(results(sub), ['s1:skipped', 's2:done']);
  assert.equal(sub.timeline[0].comment, 'Condition attendees != 0 was false');
  assert.equal(sub.status, 'completed');
});

test('== and != compare as strings, > < >= <= compare as numbers', async () => {
  const workflow = makeWorkflow(
    [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'lab', label: 'Lab', type: 'select', required: true, options: ['AI/ML Lab', 'CSE Lab 1'] },
      { key: 'hours', label: 'Hours', type: 'number', required: true },
    ],
    [
      { type: 'status_update', label: 'AI lab', status: 'AI', when: { field: 'lab', op: '==', value: 'AI/ML Lab' } },
      { type: 'status_update', label: 'Not CSE', status: 'NotCSE', when: { field: 'lab', op: '!=', value: 'CSE Lab 1' } },
      { type: 'status_update', label: 'Ten or more', status: 'Big', when: { field: 'hours', op: '>=', value: 10 } },
      { type: 'status_update', label: 'Under ten', status: 'Small', when: { field: 'hours', op: '<', value: 10 } },
      { type: 'notify', label: 'Tell them', to: 'SUBMITTER', purpose: 'Confirm' },
    ],
  );
  // 9 < 10 as numbers (as strings "9" > "10", which would be wrong)
  const sub = await startSubmission(workflow, { name: 'Asha Kumar', lab: 'AI/ML Lab', hours: 9 }, 'student.demo');
  assert.deepEqual(results(sub), ['s1:done', 's2:done', 's3:skipped', 's4:done', 's5:done']);
  assert.equal(sub.statusLabel, 'Small');
});

test('status_update sets statusLabel before a later notify drafts its message', async () => {
  const sub = await startSubmission(
    makeWorkflow(
      [{ key: 'name', label: 'Name', type: 'text', required: true }],
      [
        { type: 'status_update', label: 'Mark booked', status: 'Booked' },
        { type: 'notify', label: 'Tell them', to: 'SUBMITTER', purpose: 'Confirm' },
      ],
    ),
    { name: 'Asha Kumar' },
  );
  // The agent stub's template ends with "Status: <statusLabel>."
  assert.match(sub.message.text, /Status: Booked\./);
});

test('a status set before an approval is still the final label after the approval', async () => {
  const workflow = makeWorkflow(
    [{ key: 'name', label: 'Name', type: 'text', required: true }],
    [
      { type: 'status_update', label: 'Mark received', status: 'Received' },
      { type: 'approval', label: 'HOD approval', approverRole: 'HOD' },
      { type: 'notify', label: 'Tell them', to: 'SUBMITTER', purpose: 'Confirm' },
    ],
  );
  let sub = await startSubmission(workflow, { name: 'Asha Kumar' }, 'student.demo');
  assert.equal(sub.statusLabel, 'Waiting for HOD');
  sub = await decide(sub, workflow, { role: 'HOD', decision: 'approve', comment: null });
  assert.equal(sub.statusLabel, 'Received');
});

test('with no status_update, a completed submission is labelled "Completed"', async () => {
  const workflow = makeWorkflow(
    [{ key: 'name', label: 'Name', type: 'text', required: true }],
    [
      { type: 'approval', label: 'FACULTY approval', approverRole: 'FACULTY' },
      { type: 'notify', label: 'Tell them', to: 'SUBMITTER', purpose: 'Confirm' },
    ],
  );
  let sub = await startSubmission(workflow, { name: 'Asha Kumar' }, 'student.demo');
  sub = await decide(sub, workflow, { role: 'FACULTY', decision: 'approve', comment: null });
  assert.equal(sub.statusLabel, 'Completed');
});

// Bug report: the message said "Status: Waiting for FACULTY" on a completed submission
test('after an approval, a notify with no status_update before it sees "Completed", not "Waiting for ..."', async () => {
  const workflow = makeWorkflow(
    [{ key: 'name', label: 'Name', type: 'text', required: true }],
    [
      { type: 'approval', label: 'FACULTY approval', approverRole: 'FACULTY' },
      { type: 'notify', label: 'Tell them', to: 'SUBMITTER', purpose: 'Confirm' },
    ],
  );
  let sub = await startSubmission(workflow, { name: 'Asha Kumar' }, 'student.demo');
  sub = await decide(sub, workflow, { role: 'FACULTY', decision: 'approve', comment: null });
  assert.equal(sub.statusLabel, 'Completed');
  assert.match(sub.message.text, /Status: Completed\./);
});

test('a notify with no approval and no status_update before it sees "Completed", not an empty label', async () => {
  const workflow = makeWorkflow(
    [{ key: 'name', label: 'Name', type: 'text', required: true }],
    [{ type: 'notify', label: 'Tell them', to: 'SUBMITTER', purpose: 'Confirm' }],
  );
  const sub = await startSubmission(workflow, { name: 'Asha Kumar' }, 'student.demo');
  assert.match(sub.message.text, /Status: Completed\./);
});

test('notify to a role makes no AI call: done with comment "Notified <ROLE>", message stays null', async () => {
  const workflow = makeWorkflow(
    [{ key: 'name', label: 'Name', type: 'text', required: true }],
    [{ type: 'notify', label: 'Tell the HOD', to: 'HOD', purpose: 'FYI' }],
  );
  const sub = await startSubmission(workflow, { name: 'Asha Kumar' }, 'student.demo');
  assert.deepEqual(results(sub), ['s1:done']);
  assert.equal(sub.timeline[0].comment, 'Notified HOD');
  assert.equal(sub.message, null);
});

// ---------- Admin veto and save-time rechecks ----------

test('veto on a pending submission rejects the waiting step as ADMIN and drafts a rejection message', async () => {
  const sub = await startSubmission(labBooking(), labData(3), 'student.demo');
  const vetoed = await veto(sub, labBooking(), { comment: 'Closed' });
  assert.deepEqual(results(vetoed), ['s1:rejected']);
  assert.equal(vetoed.timeline[0].by, 'ADMIN');
  assert.equal(vetoed.statusLabel, 'Rejected by ADMIN');
  assert.equal(vetoed.currentStepId, null);
  assert.match(vetoed.message.text, /rejected/);
});

test('veto on a completed submission appends an Admin override entry and keeps the history', async () => {
  let sub = await startSubmission(labBooking(), labData(1), 'student.demo');
  sub = await decide(sub, labBooking(), { role: 'FACULTY', decision: 'approve', comment: null });
  assert.equal(sub.status, 'completed');
  const vetoed = await veto(sub, labBooking(), { comment: null });
  assert.deepEqual(results(vetoed), [...results(sub), 'null:rejected']);
  assert.equal(vetoed.timeline.at(-1).type, 'override');
  assert.equal(vetoed.status, 'rejected');
});

test('a decision based on a stale copy is not saved (SubmissionConflictError), so it cannot overwrite a veto', async () => {
  const sub = await startSubmission(labBooking(), labData(1), 'student.demo');
  await veto(sub, labBooking(), { comment: null }); // the store now holds the vetoed version
  await assert.rejects(
    decide(sub, labBooking(), { role: 'FACULTY', decision: 'approve', comment: null }),
    store.SubmissionConflictError,
  );
  assert.equal(store.getSubmission(sub.id).statusLabel, 'Rejected by ADMIN');
});
