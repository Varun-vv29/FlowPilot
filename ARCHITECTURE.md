# Architecture

## Components

```
Browser (React, frontend/)
   |  fetch /api/*  (same origin, no CORS)
   v
Express server (backend/src/server.js)  ---- serves frontend/dist in production
   |-- routes.js      HTTP layer, input checks, status codes
   |-- store.js       in-memory workflows + submissions, seeded from mocks/seed.json
   |-- engine.js      runs a submission through steps (conditions, approvals, status, notify)
   |-- validate.js    deterministic workflow checks (used by agent tool AND routes)
   |-- constants.js   ROLES, FIELD_TYPES, STEP_TYPES, OPS
   |-- agent/         Gemini builder agent + confirmation messages + mock fallback
            |-- calls Gemini API (@google/genai, function calling)
```

Flow:
1. `POST /api/workflows/build` → `agent.buildWorkflow(description)` → the agent loop calls tools on a draft → `validate` → publish → the route saves the workflow and returns `{workflow, trace, source}`.
2. `POST /api/workflows/:id/submissions` → `engine.startSubmission()` → runs steps until an approval is needed or the steps end.
3. `POST /api/submissions/:id/decision` → `engine.decide()` → continues the run. A `notify` step calls `agent.draftMessage()`.

## Folder tree and owners

| Path | Owner |
| --- | --- |
| `package.json` (root scripts), `.gitignore` | B |
| `frontend/**` (incl. `frontend/package.json`, `vite.config.js`) | A |
| `backend/package.json` | B |
| `backend/src/server.js`, `routes.js`, `store.js`, `engine.js`, `validate.js`, `constants.js` | B |
| `backend/src/agent/index.js`, `gemini.js`, `builder.js`, `tools.js`, `prompts.js`, `messages.js`, `mockFallback.js` | C |
| `backend/scripts/try-gemini.js`, `backend/scripts/try-build.js` | C |
| `mocks/**` | C (changes agreed by the team) |
| `README.md`, `ARCHITECTURE.md`, `DESIGN.md`, `IMPLEMENTATION_PLAN.md`, `AGENTS.md`, `.env.example` | C edits after a team agreement |
| `roles/A_FRONTEND.md` / `B_BACKEND.md` / `C_AGENT.md` | A / B / C |

Root `package.json` scripts (B):
```json
{
  "scripts": {
    "build": "npm --prefix backend install && npm --prefix frontend install --include=dev && npm --prefix frontend run build",
    "start": "node backend/src/server.js",
    "dev:backend": "node --watch backend/src/server.js",
    "dev:frontend": "npm --prefix frontend run dev"
  },
  "engines": { "node": ">=20" }
}
```
`--include=dev` matters: Render sets `NODE_ENV=production` during the build too, and without it npm skips devDependencies, so `vite` is missing and the frontend build fails.

The server loads `.env` from the repo root (`dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) })`, with `import { fileURLToPath } from 'url'`). Don't use `.pathname`: on Windows it gives `/C:/...`, which doesn't exist, so the key silently never loads.

## Constants (`backend/src/constants.js`)

```js
export const ROLES = ['FACULTY', 'HOD', 'PRINCIPAL', 'ADMIN'];          // approver roles
export const NOTIFY_TARGETS = ['SUBMITTER', ...ROLES];
export const FIELD_TYPES = ['text', 'number', 'date', 'select', 'textarea', 'email'];
export const STEP_TYPES = ['approval', 'status_update', 'notify'];
export const OPS = ['>', '<', '>=', '<=', '==', '!='];
```
The frontend role picker uses `STUDENT` plus the four ROLES. `STUDENT` only submits and has no inbox.

## Data models

### Field
```json
{ "key": "hours", "label": "Hours needed", "type": "number", "required": true, "options": ["only for select"] }
```
`key` is snake_case and unique. `options` exists only when `type` is `select`.

### Condition (`when`)
```json
{ "field": "hours", "op": ">", "value": 2 }
```
`null` means the step always runs. `>` `<` `>=` `<=` compare as numbers. `==` `!=` compare as strings.

### Step
```json
{ "id": "s2", "type": "approval", "label": "HOD approval (over 2 hours)", "approverRole": "HOD", "when": { "field": "hours", "op": ">", "value": 2 } }
{ "id": "s3", "type": "status_update", "label": "Mark as booked", "status": "Booked", "when": null }
{ "id": "s4", "type": "notify", "label": "Confirm to student", "to": "SUBMITTER", "purpose": "Confirm the lab booking with lab, date and hours", "when": null }
```
Step ids are `s1`, `s2`, ... in order. Steps run top to bottom; a step whose `when` is false is skipped.

### Workflow
```json
{ "id": "wf_x7k2", "name": "...", "description": "original user text", "fields": [Field], "steps": [Step], "createdAt": "ISO" }
```
Example: `mocks/workflow_get.json`.

### WorkflowSummary (list view)
```json
{ "id": "...", "name": "...", "description": "...", "fieldCount": 7, "stepCount": 4, "createdAt": "ISO" }
```

### TimelineEntry
```json
{ "stepId": "s2", "type": "approval", "label": "...", "result": "waiting|approved|rejected|skipped|done", "by": "HOD|null", "comment": "string|null", "at": "ISO" }
```
When an approval is decided, its `waiting` entry is **updated in place** (result, by, comment, at).

### Submission
```json
{
  "id": "sub_1004", "workflowId": "wf_lab_booking", "workflowName": "Lab Booking Request",
  "data": { "student_name": "...", "hours": 3 },
  "status": "pending_approval|completed|rejected",
  "statusLabel": "Waiting for FACULTY",
  "currentStepId": "s1|null", "waitingForRole": "FACULTY|null",
  "timeline": [TimelineEntry],
  "message": { "text": "...", "source": "ai|fallback" } ,
  "createdAt": "ISO", "updatedAt": "ISO"
}
```
`message` is `null` until a notify step runs (or the submission is rejected).
`statusLabel` rules: `Waiting for <ROLE>` while pending; the last `status_update.status` when completed (or `Completed` if there was none); `Rejected by <ROLE>` when rejected.

### TraceItem (agent steps shown in the UI)
```json
{ "i": 6, "kind": "plan|tool_call|tool_result|final|error", "title": "add_step", "detail": "object or string", "ok": true, "ms": 4200 }
```
`ok` is `null` for plan and tool_call. `ms` is milliseconds since the run started. Example: `mocks/build_lab_booking.json`.

## API contracts

All JSON. Errors are always `{ "error": "message" }` (plus extra keys where shown). Examples: `mocks/errors.json`.

| # | Method + path | Request | 200/201 response | Errors | Mock |
| --- | --- | --- | --- | --- | --- |
| 1 | `GET /api/health` | – | `{ ok: true, mockAi: boolean }` | – | `health.json` |
| 2 | `GET /api/samples` | – | `{ samples: [{ id, label, description }] }` | – | `samples.json` |
| 3 | `POST /api/workflows/build` | `{ description: string }` (10–1000 chars) | `{ workflow: Workflow, trace: [TraceItem], source: "ai"|"mock" }` (workflow is already saved, new id) | 400 `{error}` bad description | `build_lab_booking.json`, `build_od_request.json`, `build_event_permission.json` |
| 4 | `GET /api/workflows` | – | `{ workflows: [WorkflowSummary] }` newest first | – | `workflows_list.json` |
| 5 | `GET /api/workflows/:id` | – | `{ workflow: Workflow }` | 404 | `workflow_get.json` |
| 6 | `POST /api/workflows/:id/submissions` | `{ data: { <fieldKey>: value } }` | **201** `{ submission: Submission }` | 400 `{ error, fields: [missing keys] }`; 404 | `submission_create.json` |
| 7 | `GET /api/submissions` | query `workflowId` (optional) | `{ submissions: [Submission] }` newest first | – | `submissions_list.json` |
| 8 | `GET /api/submissions/:id` | – | `{ submission: Submission }` | 404 | `submission_get.json` |
| 9 | `GET /api/approvals?role=HOD` | query `role` (one of ROLES) | `{ submissions: [Submission] }` where `status = pending_approval` and `waitingForRole = role` | 400 bad role | `approvals_list.json` |
| 10 | `POST /api/submissions/:id/decision` | `{ role, decision: "approve"|"reject", comment?: string }` | `{ submission: Submission }` after the engine continued | 400 bad body; 403 wrong role; 404; 409 not pending | `decision_response.json` |

Notes:
- Route 3 can take 5–20 s with live Gemini. The frontend shows a loader, then animates the returned trace (DESIGN.md).
- Route 6: number fields are converted with `Number()` before saving. Missing required fields → 400.
- Routes 6 and 10 may take ~2–5 s when a notify step calls Gemini.

## Function contracts between B and C (backend, same process)

C exports from `backend/src/agent/index.js`:
```js
// Builds a workflow from plain English. Never throws: on any Gemini error, it returns a mock with source "mock".
export async function buildWorkflow(description) // -> { workflow, trace, source: 'ai'|'mock' }
// Drafts the message for a notify step or a rejection. Never throws: on error it returns a template with source 'fallback'.
export async function draftMessage({ workflow, submission, step, outcome }) // outcome: 'completed'|'rejected' -> { text, source: 'ai'|'fallback' }
```
B exports from `backend/src/validate.js` (C's `validate_workflow` tool calls it):
```js
export function validateWorkflow(workflow) // -> { ok: boolean, errors: [{ path, message }] }
```
B's store (`backend/src/store.js`): `saveWorkflow(wf)` assigns a new `id` (`wf_` + 4 random chars) and `createdAt`, then returns the saved workflow. The route always saves the agent's output through this.

## Validation rules (`validateWorkflow`)

1. `name` is a non-empty string.
2. 1–12 fields; `key` is unique and snake_case (`/^[a-z][a-z0-9_]*$/`); `type` is in FIELD_TYPES; `select` has a non-empty `options` array.
3. 1–10 steps; ids are unique; `type` is in STEP_TYPES.
4. `approval` needs an `approverRole` in ROLES.
5. `status_update` needs a non-empty `status`.
6. `notify` needs `to` in NOTIFY_TARGETS and a non-empty `purpose`.
7. `when` (if not null): `field` exists in fields; `op` is in OPS; for `> < >= <=`, the field type must be `number`.
8. At least one `notify` step with `to: "SUBMITTER"`.

Error message format (the agent reads these, so make them clear): `"Approval step 's2' has no approverRole. Use one of FACULTY, HOD, PRINCIPAL, ADMIN."`

## Engine rules (`backend/src/engine.js`, B)

```js
export async function startSubmission(workflow, data)        // -> Submission (saved)
export async function decide(submission, workflow, { role, decision, comment }) // -> Submission (saved)
```
- Run steps from the current position. For each step: if `when` is false, push `skipped` (comment `Condition <field> <op> <value> was false`) and continue.
- `approval`: push `waiting`, set `status=pending_approval`, `waitingForRole`, `currentStepId`, `statusLabel="Waiting for <ROLE>"`, then **stop**.
- `status_update`: push `done`, remember the status for statusLabel.
- `notify`: `message = await draftMessage({ workflow, submission, step, outcome: 'completed' })`, push `done`.
- End of steps: `status=completed`, `currentStepId=null`, `waitingForRole=null`.
- `decide` approve: update the waiting entry to `approved`, then continue from the next step. Reject: update it to `rejected`, set `status=rejected`, `statusLabel="Rejected by <ROLE>"`, `message = await draftMessage({ ..., outcome: 'rejected' })`, then stop.

## Agent (`backend/src/agent/`, C)

Loop with `@google/genai` native function calling. A system prompt plus the user's description go in; the model calls tools that change an in-memory **draft** `{ name, fields, steps }`. Max `AGENT_MAX_TURNS` turns. Each model text part becomes a `plan` trace item; each call becomes `tool_call` plus `tool_result`. The run ends when `publish_workflow` returns ok.

Tools (inputs and outputs in `mocks/tools/*.json`):

| Tool | Input | Output |
| --- | --- | --- |
| `set_form_fields` | `{ fields: [Field] }` (replaces all) | `{ ok, count }` |
| `add_step` | Step without `id` (`type`, `label`, + type fields, optional `when`) | `{ ok, stepId }` (assigns next `sN`) |
| `update_step` | `{ stepId, ...fieldsToChange }` | `{ ok, stepId }` or `{ ok:false, error }` |
| `remove_step` | `{ stepId }` | `{ ok, removed }` (renumbers ids s1..sN) |
| `validate_workflow` | `{}` | `{ ok, errors }` (calls B's `validateWorkflow`) |
| `publish_workflow` | `{ name }` | `{ ok:true }` only if validation passes, else `{ ok:false, errors }` |

Fallback (`mockFallback.js`): if `USE_MOCK_AI=true`, there is no key, Gemini errors or times out, or there are too many turns, pick a mock by keyword, matching **whole words only** on the lowercased description (e.g. `/\b(leave|od|on duty)\b/`, so "food" or "method" don't match OD), checked in this order: `lab` → lab booking; `leave`/`od`/`on duty` → OD; `event`/`club`/`fest`/`budget` → event; otherwise lab, deep-copy it and return it with `source: "mock"`. Message fallback template: `Hi <first text field value>, your <workflowName> has been <approved/rejected>. Status: <statusLabel>.`

## Mock files

| Mock | Used for |
| --- | --- |
| `mocks/health.json` | route 1 |
| `mocks/samples.json` | route 2 (B serves it as-is) |
| `mocks/build_*.json` (3) | route 3 + agent fallback |
| `mocks/workflows_list.json` | route 4 |
| `mocks/workflow_get.json` | route 5 |
| `mocks/submission_create.json` | route 6 |
| `mocks/submissions_list.json` | route 7 |
| `mocks/submission_get.json` | route 8 |
| `mocks/approvals_list.json` | route 9 (role=HOD) |
| `mocks/decision_response.json` | route 10 (HOD approves sub_1001) |
| `mocks/errors.json` | error shapes |
| `mocks/message_draft.json` | `draftMessage` input/output |
| `mocks/tools/*.json` | each agent tool's input/output |
| `mocks/seed.json` | store seed at server start: 3 workflows + 3 submissions |
