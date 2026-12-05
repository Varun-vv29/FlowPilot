// Tests for validateWorkflow (the 8 rules in ARCHITECTURE.md → Validation rules).
// Run from the repo root: node --test backend/test/validate.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { validateWorkflow } from '../src/validate.js';

function readMock(name) {
  const file = fileURLToPath(new URL(`../../mocks/${name}`, import.meta.url));
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// A fresh, valid lab booking workflow for each test to break in one place
function labBooking() {
  return readMock('seed.json').workflows.find((wf) => wf.id === 'wf_lab_booking');
}

// Runs validation and returns just the error paths, for short assertions
function errorPaths(workflow) {
  return validateWorkflow(workflow).errors.map((error) => error.path);
}

// ---------- The "Done when" checks from roles/B_BACKEND.md ----------

test('all 3 seed workflows are valid', () => {
  for (const workflow of readMock('seed.json').workflows) {
    assert.deepEqual(validateWorkflow(workflow), { ok: true, errors: [] }, workflow.id);
  }
});

test('an approval step without approverRole gives exactly the error in validate_workflow.json', () => {
  const workflow = labBooking();
  delete workflow.steps[1].approverRole;
  assert.deepEqual(validateWorkflow(workflow), readMock('tools/validate_workflow.json').outputErrors);
});

test('no notify step to SUBMITTER gives exactly the error in publish_workflow.json', () => {
  const workflow = labBooking();
  workflow.steps = workflow.steps.filter((step) => step.type !== 'notify');
  assert.deepEqual(validateWorkflow(workflow), readMock('tools/publish_workflow.json').outputBlocked);
});

// ---------- Rule 1: name ----------

test('rule 1: an empty or missing name is an error', () => {
  for (const name of ['', '   ', undefined, 42]) {
    const workflow = labBooking();
    workflow.name = name;
    assert.deepEqual(errorPaths(workflow), ['name'], `name ${JSON.stringify(name)}`);
  }
});

// ---------- Rule 2: fields ----------

test('rule 2: zero fields or more than 12 fields is an error', () => {
  const none = labBooking();
  none.fields = [];
  none.steps = none.steps.map((step) => ({ ...step, when: null })); // no condition may point at a missing field
  assert.deepEqual(errorPaths(none), ['fields']);

  const tooMany = labBooking();
  for (let i = 0; i < 6; i++) {
    tooMany.fields.push({ key: `extra_${i}`, label: `Extra ${i}`, type: 'text', required: false });
  }
  assert.equal(tooMany.fields.length, 13);
  assert.deepEqual(errorPaths(tooMany), ['fields']);
});

test('rule 2: a missing fields list is an error, not a crash', () => {
  const workflow = labBooking();
  delete workflow.fields;
  workflow.steps = workflow.steps.map((step) => ({ ...step, when: null }));
  assert.deepEqual(errorPaths(workflow), ['fields']);
});

test('rule 2: a key that is not snake_case is an error that suggests the fix', () => {
  for (const key of ['Student Name', 'studentName', '1st_name', '_name', '']) {
    const workflow = labBooking();
    workflow.fields[0].key = key;
    assert.deepEqual(errorPaths(workflow), ['fields[0].key'], `key "${key}"`);
  }
  const workflow = labBooking();
  workflow.fields[0].key = 'Student Name';
  assert.match(validateWorkflow(workflow).errors[0].message, /student_name/);
});

test('rule 2: a duplicate key is an error on the second one', () => {
  const workflow = labBooking();
  workflow.fields[1].key = 'student_name';
  assert.deepEqual(errorPaths(workflow), ['fields[1].key']);
});

test('rule 2: a type outside FIELD_TYPES is an error', () => {
  const workflow = labBooking();
  workflow.fields[2].type = 'phone';
  assert.deepEqual(errorPaths(workflow), ['fields[2].type']);
});

test('rule 2: a select field needs a non-empty options list', () => {
  for (const options of [undefined, [], 'CSE Lab 1']) {
    const workflow = labBooking();
    workflow.fields[3].options = options; // fields[3] is the "lab" select
    assert.deepEqual(errorPaths(workflow), ['fields[3].options'], `options ${JSON.stringify(options)}`);
  }
});

// ---------- Rule 3: steps ----------

test('rule 3: zero steps or more than 10 steps is an error', () => {
  const none = labBooking();
  none.steps = [];
  // With no steps there is also no notify to SUBMITTER (rule 8)
  assert.deepEqual(errorPaths(none), ['steps', 'steps']);

  const tooMany = labBooking();
  for (let i = 5; i <= 11; i++) {
    tooMany.steps.push({ id: `s${i}`, type: 'status_update', label: 'Extra', status: 'Extra', when: null });
  }
  assert.equal(tooMany.steps.length, 11);
  assert.deepEqual(errorPaths(tooMany), ['steps']);
});

test('rule 3: duplicate step ids are an error on the second one', () => {
  const workflow = labBooking();
  workflow.steps[2].id = 's1';
  assert.deepEqual(errorPaths(workflow), ['steps[2].id']);
});

test('rule 3: broken steps are reported as missing ids, not as duplicate ids', () => {
  const workflow = labBooking();
  workflow.steps.push(null, 'oops');
  const { errors } = validateWorkflow(workflow);
  assert.deepEqual(errors.map((error) => error.path), ['steps[4].id', 'steps[4].type', 'steps[5].id', 'steps[5].type']);
  assert.doesNotMatch(errors[0].message, /more than once/);
});

// Bug report: removing every step id still returned { ok: true }
test('rule 3: a step with no id (missing, empty or not a string) is an error', () => {
  const workflow = labBooking();
  delete workflow.steps[0].id;
  workflow.steps[1].id = '';
  workflow.steps[2].id = 3;
  assert.deepEqual(errorPaths(workflow), ['steps[0].id', 'steps[1].id', 'steps[2].id']);

  const allRemoved = labBooking();
  allRemoved.steps.forEach((step) => delete step.id);
  assert.equal(validateWorkflow(allRemoved).ok, false);
});

test('rule 3: a type outside STEP_TYPES is an error', () => {
  const workflow = labBooking();
  workflow.steps[2].type = 'email';
  assert.deepEqual(errorPaths(workflow), ['steps[2].type']);
});

// ---------- Rule 4: approval ----------

test('rule 4: an approverRole outside ROLES is an error that lists the roles', () => {
  const workflow = labBooking();
  workflow.steps[0].approverRole = 'Lab in-charge';
  const { errors } = validateWorkflow(workflow);
  assert.deepEqual(errors.map((error) => error.path), ['steps[0].approverRole']);
  assert.match(errors[0].message, /FACULTY, HOD, PRINCIPAL, ADMIN/);
  // A wrong role is reported as wrong (naming it), not as missing
  assert.match(errors[0].message, /'Lab in-charge'/);
});

// ---------- Rule 5: status_update ----------

test('rule 5: a status_update step needs a non-empty status', () => {
  for (const status of [undefined, '', '  ']) {
    const workflow = labBooking();
    workflow.steps[2].status = status; // steps[2] is "Mark as booked"
    assert.deepEqual(errorPaths(workflow), ['steps[2].status'], `status ${JSON.stringify(status)}`);
  }
});

// ---------- Rule 6: notify ----------

test('rule 6: a notify step needs a "to" in NOTIFY_TARGETS', () => {
  const workflow = labBooking();
  workflow.steps.push({ id: 's5', type: 'notify', label: 'Tell the lab', to: 'LAB', purpose: 'Tell the lab', when: null });
  assert.deepEqual(errorPaths(workflow), ['steps[4].to']);
});

test('rule 6: a notify step needs a non-empty purpose', () => {
  const workflow = labBooking();
  workflow.steps[3].purpose = '';
  assert.deepEqual(errorPaths(workflow), ['steps[3].purpose']);
});

// ---------- Rule 7: conditions ----------

test('rule 7: a condition on a field that does not exist is an error', () => {
  const workflow = labBooking();
  workflow.steps[1].when.field = 'hrs';
  assert.deepEqual(errorPaths(workflow), ['steps[1].when.field']);
});

test('rule 7: an op outside OPS is an error', () => {
  const workflow = labBooking();
  workflow.steps[1].when.op = 'gt';
  assert.deepEqual(errorPaths(workflow), ['steps[1].when.op']);
});

test('rule 7: > < >= <= need a number field, but == and != work on any field', () => {
  const workflow = labBooking();
  workflow.steps[1].when = { field: 'lab', op: '>', value: 2 };
  assert.deepEqual(errorPaths(workflow), ['steps[1].when.op']);

  const equals = labBooking();
  equals.steps[1].when = { field: 'lab', op: '==', value: 'AI/ML Lab' };
  assert.deepEqual(validateWorkflow(equals), { ok: true, errors: [] });
});

test('rule 7: a missing when (undefined) is treated like null', () => {
  const workflow = labBooking();
  delete workflow.steps[0].when;
  assert.deepEqual(validateWorkflow(workflow), { ok: true, errors: [] });
});

// ---------- Rule 8 + reporting ----------

test('rule 8: a notify step to a role does not count as notifying the submitter', () => {
  const workflow = labBooking();
  workflow.steps[3].to = 'HOD';
  assert.deepEqual(errorPaths(workflow), ['steps']);
});

test('every problem is reported at once, in rule order', () => {
  const workflow = labBooking();
  workflow.name = '';
  workflow.fields[2].type = 'phone';
  delete workflow.steps[1].approverRole;
  assert.deepEqual(errorPaths(workflow), ['name', 'fields[2].type', 'steps[1].approverRole']);
});

test('validation never changes the workflow it is given', () => {
  const workflow = labBooking();
  delete workflow.steps[1].approverRole;
  const before = JSON.stringify(workflow);
  validateWorkflow(workflow);
  assert.equal(JSON.stringify(workflow), before);
});
