# Architecture

## Components

```
Browser (React, frontend/)
   |  fetch /api/*  (same origin, no CORS)
   v
Express server (backend/src/server.js)  ---- serves frontend/dist in production
   |-- routes.js      HTTP layer, sessions + permissions, input checks, status codes
   |-- auth.js        demo accounts, in-memory sessions, session cookie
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
| `backend/src/server.js`, `routes.js`, `store.js`, `engine.js`, `validate.js`, `constants.js`, `auth.js` | B |
| `backend/test/**` | B |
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
export const USER_ROLES = ['STUDENT', ...ROLES];                       // signed-in account roles
export const STAFF_ROLES = ['FACULTY', 'HOD', 'PRINCIPAL'];             // inbox for their own steps only
```
There is no role picker: the role comes from the signed-in account (see Authentication). `STUDENT` only submits and has no inbox.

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

### Workspace
```json
{ "id": "ws_f8a2", "name": "College Fest Management", "description": "...", "prompt": "original generation prompt", "mode": "single|multi", "createdBy": "admin.demo", "createdAt": "ISO" }
```
`workspaceId` on `Workflow` is the authoritative link (`ws_...`); workspaces do not store mutable workflow ID arrays. Workflows without a `workspaceId` belong to the virtual `Standalone Workflows` grouping (`id: "standalone"`).

### Workflow
```json
{ "id": "wf_x7k2", "workspaceId": "ws_f8a2", "workspaceName": "College Fest Management", "name": "...", "description": "original user text", "fields": [Field], "steps": [Step], "createdAt": "ISO" }
```
`workspaceId` and `workspaceName` are included on workspace workflows and omitted on standalone/seed workflows so legacy mock equality holds. Example: `mocks/workflow_get.json`.

### WorkflowSummary (list view)
```json
{ "id": "...", "workspaceId": "ws_f8a2", "workspaceName": "College Fest Management", "name": "...", "description": "...", "fieldCount": 7, "stepCount": 4, "approvalCount": 2, "createdAt": "ISO" }
```
(`workspaceId`, `workspaceName`, and `approvalCount`/`stats` in workspace overviews: legacy `GET /api/workflows` preserves the minimal `WorkflowSummary` keys for standalone workflows so `workflows_list.json` matches.)

### TimelineEntry
```json
{ "stepId": "s2", "type": "approval", "label": "...", "result": "waiting|approved|rejected|skipped|done", "by": "HOD|null", "comment": "string|null", "at": "ISO" }
{ "stepId": null, "type": "override", "label": "Admin override", "result": "rejected", "by": "ADMIN", "comment": "string|null", "at": "ISO" }
```
When an approval is decided, its `waiting` entry is **updated in place** (result, by, comment, at).
The `override` entry is appended only when ADMIN rejects a **completed** request (see Admin veto); every earlier entry is kept.

### Submission
```json
{
  "id": "sub_2001", "workflowId": "wf_lab_booking", "workflowName": "Lab Booking Request",
  "submittedBy": "student.demo",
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
`submittedBy` is the account id from the session at creation (never from the body). Seed submissions are owned by `student.demo`.
`statusLabel` rules: `Waiting for <ROLE>` while pending; the last `status_update.status` when completed (or `Completed` if there was none); `Rejected by <ROLE>` when rejected (`Rejected by ADMIN` after a veto).

### TraceItem (agent steps shown in the UI)
```json
{ "i": 6, "kind": "plan|tool_call|tool_result|final|error", "title": "add_step", "detail": "object or string", "ok": true, "ms": 4200 }
```
`ok` is `null` for plan and tool_call. `ms` is milliseconds since the run started. Example: `mocks/build_lab_booking.json`.

## Authentication

Five shared demo accounts (README → Demo sign-in), enabled only when `DEMO_ACCOUNTS_ENABLED=true`:
`student.demo` STUDENT, `faculty.demo` FACULTY, `hod.demo` HOD, `principal.demo` PRINCIPAL, `admin.demo` ADMIN.
`auth.js` keeps only a salt + scrypt hash per password (Node `crypto`), compared with `timingSafeEqual`.

| Method + path | Request | Response | Errors |
| --- | --- | --- | --- |
| `POST /api/auth/login` | `{ username, password }` | `{ user: { id, role } }` + `Set-Cookie` | 400 `username and password are required`; 401 `Invalid username or password` |
| `GET /api/auth/me` | – | `{ user: { id, role } }` | 401 `Sign in required` |
| `POST /api/auth/logout` | – | `{ ok: true }` (clears the cookie; works without a session) | – |

- Session: random 32-byte token (`crypto.randomBytes`, base64url) → `{ user, expiresAt }` in a Map, **8 hours** from login. A server restart clears every session.
- Cookie `fp_session`: `HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`, plus `Secure` when the request came over HTTPS (`app.set('trust proxy', 1)`, so on Render).
- Public: `/api/health` and the three auth routes. **Every other route needs a session → 401 `Sign in required`.** Unknown `/api/*` paths stay 404.
- The role always comes from the session. A `role` in a body or query is ignored and grants nothing.
- Mock: `mocks/auth_login.json`.

### Permissions

| Role | Build (route 3) | Submit (route 6) | Inbox (route 9) | Decide (route 10) | Veto |
| --- | --- | --- | --- | --- | --- |
| STUDENT | 403 | yes | 403 `Students have no inbox` | no step is ever theirs (403) | 403 |
| FACULTY / HOD / PRINCIPAL | 403 | yes | pending requests waiting for their role | the step waiting for their role | 403 |
| ADMIN | yes | yes | **every** pending request (row shows `waitingForRole`) | steps assigned to ADMIN | any pending or completed request |

Visibility rule (`canSee` in routes.js), used by route 7 (list, `workflowId` lists and so the per-workflow counts), route 8 (detail) and route 10:
ADMIN sees everything; any account sees what it submitted (`submittedBy`); FACULTY/HOD/PRINCIPAL also see requests that are **currently** `pending_approval` and waiting for their role. After they decide, the next role owns review access. Anything else is **404** `Not found`, exactly like a missing id.

Route 3 checks ADMIN (403 `Only ADMIN can create workflows`) before the body, the builder and the save. Route 11 (edit, not exposed yet) also saves a workflow, so it must use the same ADMIN guard when it is built.

### Admin veto: `POST /api/submissions/:id/veto`

Request `{ comment?: string }` (trimmed, 300 chars, empty → null). Response `{ submission }`. Mock: `mocks/veto_response.json`.
Checks: 401 → 403 `Only ADMIN can reject this request` (non-ADMIN) → 404 → 409 `Submission is already rejected`.
- Pending: the `waiting` entry becomes `rejected`, `by: "ADMIN"`; the steps after it are not added.
- Completed: an `override` entry (`Admin override`) is appended; earlier approvals and completion events are kept.
- Both: `status=rejected`, `statusLabel="Rejected by ADMIN"`, `currentStepId`/`waitingForRole` = null, `message` replaced by `draftMessage({ ..., outcome: 'rejected' })` (step = the rejected approval step, or `{ id: null, type: 'override', label: 'Admin override' }`).

### Concurrency

Decisions and vetoes on one submission run one at a time (`store.withSubmissionLock`), and every check runs on the latest stored state inside the lock. The engine saves with `store.saveSubmission(sub, expected)`: if the stored copy is no longer identical to the one it read, nothing is saved and the route answers 409 `Submission changed; refresh and try again`. So a slow approval or message draft can never overwrite a veto, two reviewers can't both decide one step, and a stale click can't decide a later step.

## API contracts

All JSON. Errors are always `{ "error": "message" }` (plus extra keys where shown). Examples: `mocks/errors.json`. Every route except 1 needs a session (see Authentication).

| # | Method + path | Request | 200/201 response | Errors | Mock |
| --- | --- | --- | --- | --- | --- |
| 1 | `GET /api/health` | – | `{ ok: true, mockAi: boolean }` (`true` if `USE_MOCK_AI=true` or there is no `GEMINI_API_KEY`) | – | `health.json` |
| 2 | `GET /api/samples` | – | `{ samples: [{ id, label, description }] }` | – | `samples.json` |
| 3 | `POST /api/workflows/build` | `{ description: string }` (10–1000 chars) | `{ workflow: Workflow, trace: [TraceItem], source: "ai"|"mock" }` (workflow is already saved, new id) | 400 `{error}` bad description | `build_lab_booking.json`, `build_od_request.json`, `build_event_permission.json` |
| 4 | `GET /api/workflows` | – | `{ workflows: [WorkflowSummary] }` newest first | – | `workflows_list.json` |
| 5 | `GET /api/workflows/:id` | – | `{ workflow: Workflow }` | 404 | `workflow_get.json` |
| 6 | `POST /api/workflows/:id/submissions` | `{ data: { <fieldKey>: value } }` | **201** `{ submission: Submission }` | 400 `{ error, fields: [missing keys] }`; 404 | `submission_create.json` |
| 7 | `GET /api/submissions` | query `workflowId` (optional), `mine=true` (optional: only the account's own, "My Requests") | `{ submissions: [Submission] }` the account may see, newest first | 401 | `submissions_list.json` (as ADMIN) |
| 8 | `GET /api/submissions/:id` | – | `{ submission: Submission }` | 401; 404 missing or not visible | `submission_get.json` |
| 9 | `GET /api/approvals` | – (role from the session; `?role=` is ignored) | `{ submissions: [Submission] }` pending for the session's role (ADMIN: all pending) | 401; 403 STUDENT | `approvals_list.json` (as HOD) |
| 10 | `POST /api/submissions/:id/decision` | `{ decision: "approve"|"reject", stepId: "s2", comment?: string }` | `{ submission: Submission }` after the engine continued | 400 bad body; 403 wrong role; 404 missing or not visible; 409 not pending / stale step / conflict | `decision_response.json` |
| 12 | `POST /api/submissions/:id/veto` | `{ comment?: string }` (ADMIN only) | `{ submission: Submission }` rejected by ADMIN | 401; 403; 404; 409 already rejected | `veto_response.json` |
| 11 | `POST /api/workflows/:id/edit` (stretch S1) | `{ instruction: string }` (5–500 chars) | `{ workflow: Workflow, trace: [TraceItem], source: "ai"|"mock" }` (saved as a **new** workflow with a new id, preserving `workspaceId`; original and its submissions are untouched) | 400 bad instruction; 404 | `edit_event_permission.json` (`response`) |
| 13 | `GET /api/workspaces/samples` | – | `{ samples: [{ id, label, mode, description }] }` | 401 | `workspace_samples.json` |
| 14 | `POST /api/workspaces/generate` | `{ prompt: string (10–10000 chars), mode?: "single"|"multi" }` (ADMIN only) | `{ draft: WorkspaceDraft }` (unpublished draft stored per admin session with 30 min TTL) | 400, 403, 422 | `workspace_college_fest.json` |
| 15 | `POST /api/workspaces/drafts/:draftId/workflows/:tempId/regenerate` | `{ name?: string, description?: string }` (ADMIN draft owner) | `{ draft: WorkspaceDraft }` (retries/regenerates one draft workflow without touching siblings) | 400, 403, 404, 409, 422 | – |
| 16 | `POST /api/workspaces/publish` | `{ draftId: string, name?: string, description?: string, workflows?: [{ tempId, name }] }` (ADMIN draft owner) | **201** `{ workspace: WorkspaceDetail }` (re-validates & saves workspace + all workflows atomically; 409 on repeat) | 400, 403, 404, 409 | – |
| 17 | `GET /api/workspaces` | – | `{ workspaces: [WorkspaceDetail], standalone: WorkspaceDetail }` (newest first; stats filtered by `canSee`) | 401 | – |
| 18 | `GET /api/workspaces/:id` | – | `{ workspace: WorkspaceDetail }` (`id="standalone"` returns standalone grouping; stats filtered by `canSee`) | 401, 404 | – |
| 19 | `POST /api/workspaces/:id/workflows/generate` | `{ prompt: string (10–10000 chars) }` (ADMIN only) | `{ draft: WorkflowAdditionDraft }` (unpublished draft validated against workspace) | 400, 403, 404, 422 | – |
| 20 | `POST /api/workspaces/:id/workflows/publish` | `{ draftId: string, name?: string }` (ADMIN only) | **201** `{ workflow: Workflow, workspace: WorkspaceDetail }` (409 on repeat) | 400, 403, 404, 409 | – |

Notes:
- Route 3 can take 5–20 s with live Gemini. The frontend shows a loader, then animates the returned trace (DESIGN.md).
- Routes 6 and 10 may take ~2–5 s when a notify step calls Gemini.

## Exact route behaviour (locked: build to this without asking anyone)

Every error string below is final and listed in `mocks/errors.json`. The frontend only ever displays `error`, and highlights `fields` when present.

**All routes**
- Not-found resources: 404 `{ "error": "Not found" }`. Unknown `/api/*` path: same 404.
- Malformed JSON body: 400 `{ "error": "Invalid JSON body" }`. Any uncaught error: 500 `{ "error": "Something went wrong" }` (log the real error on the server).
- Lists are sorted newest first by `createdAt`. All timestamps are `new Date().toISOString()` (UTC). The frontend shows them in the browser's local time.
- Sessions as in Authentication; no CORS (same origin; Vite proxies `/api` in dev, cookies included). A `role` in a body or query is never trusted.

**Ids**
- Workflow: `wf_` + 4 random chars from `a-z0-9`; pick again if it is taken.
- Submission: a counter starting at `sub_2001` (`sub_2001`, `sub_2002`, ...). Seed ids (`sub_1001` to `sub_1003`) are never reused.
- Step: `s1..sN`, always in order. Renumber after any insert or remove.

**Route 3: build**
- `description` missing or not a string → 400 `description is required`. After `trim()`, length under 10 or over 1000 → 400 `description must be 10 to 1000 characters`.
- Call `buildWorkflow(trimmed)`, then `saveWorkflow(result.workflow)`. The saved `description` is always the user's trimmed text, even when a mock was used.
- A mock build saves a new copy every time. Duplicates in the list are fine.

**Route 6: submit**
- 404 if the workflow doesn't exist (checked first).
- `data` is not a plain object → 400 `{ error: "data must be an object", fields: [] }`.
- Only keys that are in `workflow.fields` are kept; anything else is dropped silently. String values are trimmed.
- A value is **empty** if it is `undefined`, `null` or `""` after trimming. Required and empty → 400 `{ error: "Missing required fields", fields: [keys] }` (all missing keys, in field order).
- Optional and empty → the key is **left out** of `data` (it is never stored as `0` or `""`).
- `number` fields: `Number(value)`; `NaN` → invalid. `select` fields: the value must be one of `options`, otherwise invalid. Any invalid field → 400 `{ error: "Some fields have invalid values", fields: [keys] }`. Missing fields are checked before invalid ones.
- Other types (`text`, `textarea`, `date`, `email`) are stored as trimmed strings. The browser's input types handle date and email format.

**Route 7:** an unknown `workflowId` returns `{ submissions: [] }` with status 200.

**Route 6:** `submittedBy` = the session's account id.

**Route 7:** filtered by the visibility rule; `mine=true` keeps only `submittedBy === <session id>`.

**Route 9:** STUDENT → 403 `Students have no inbox`. ADMIN → every pending submission. Others → pending for their role.

**Route 10: decision.** `role` = the session's role. Inside the submission lock, checks run in this order:
1. 404 if the submission doesn't exist **or the account may not see it**.
2. 400 `decision must be approve or reject` if `decision` is bad; 400 `stepId is required` if `stepId` isn't a non-empty string.
3. `comment`: optional. Trimmed and cut to 300 characters; empty or missing → `null`.
4. 409 `Submission is not pending approval` if `status !== "pending_approval"`.
5. 409 `This step has already been decided` if `stepId !== currentStepId` (a stale click).
6. 403 `This submission is waiting for <waitingForRole>, not <role>` if the roles differ (e.g. ADMIN on a HOD step: use the veto instead).
7. `decide()` and return `{ submission }`. A save conflict → 409 `Submission changed; refresh and try again`.

**Route 11: edit (stretch S1)**
- 404 if the workflow doesn't exist. `instruction` missing, not a string, or under 5 / over 500 characters after trim → 400 `instruction must be 5 to 500 characters`.
- Call `editWorkflow(workflow, trimmed)`, then `saveWorkflow(result.workflow)`. The saved description is `<old description>\n\nEdit: <instruction>`. The name stays the same.
- The frontend shows the trace like a build, then opens the new workflow.

## Function contracts between B and C (backend, same process)

C exports from `backend/src/agent/index.js`:
```js
// Builds a workflow from plain English. Never throws: on any Gemini error, it returns a mock with source "mock".
export async function buildWorkflow(description) // -> { workflow, trace, source: 'ai'|'mock' }
// Stretch S1. Edits an existing workflow from an instruction. Never throws: on any error it returns the workflow unchanged with source "mock".
export async function editWorkflow(workflow, instruction) // -> { workflow, trace, source: 'ai'|'mock' }
// Drafts the message for a notify step or a rejection. Never throws: on error it returns a template with source 'fallback'.
export async function draftMessage({ workflow, submission, step, outcome }) // outcome: 'completed'|'rejected' -> { text, source: 'ai'|'fallback' }
// Plans & generates an unpublished single- or multi-workflow workspace draft.
export async function generateWorkspace({ prompt, mode }) // -> { ok, draft?, error?, unsupported?, trace, source }
// Regenerates a single workflow inside an existing workspace draft (e.g. retry failure or refine).
export async function regenerateDraftWorkflow({ name, description, existingNames }) // -> { status: 'ready'|'failed', workflow?, trace, source, error?, validation, warnings }
// Generates an unpublished single workflow draft to add into an existing published workspace.
export async function generateWorkspaceAddition({ workspace, existingWorkflows, prompt }) // -> { ok, workflow?, validation?, warnings?, trace, source, error?, unsupported? }
```
Workspace generation rules:
- `mode: 'multi'` runs a structured Gemini planner (`GEMINI_MODEL` → `GEMINI_FALLBACK_MODEL`), limits initial generation to 6 workflows (explaining omitted processes in `warnings` and `omittedProcesses`), flags single-process prompts (`singleProcessDetected: true`), detects ambiguous requirements / unsupported roles as `warnings`, deduplicates overlapping workflows, and passes each process description to `buildWorkflow` with bounded concurrency (`WORKSPACE_BUILD_CONCURRENCY`, default `2`) and `allowMockFallback: false` in live mode so individual failures stay `failed` for retry rather than substituting unrelated cached workflows.
- In mock mode (`USE_MOCK_AI=true` or missing `GEMINI_API_KEY`), supported sample prompts match `mocks/workspace_college_fest.json` / `mocks/workspace_academic_ops.json` (or single-mode known keywords), while unsupported custom prompts return `{ ok: false, unsupported: true, error }` instead of fabricating an unrelated cached workflow.
Locked details:
- The `workflow` that `buildWorkflow` / `editWorkflow` return is `{ name, description, fields, steps }` with **no** `id` or `createdAt` (the store adds those). `description` is the text passed in (for edit: `<old description>\n\nEdit: <instruction>`).
- `draftMessage` arguments: `workflow` is the full saved Workflow. `submission` is the in-progress Submission: its `timeline` so far, with `statusLabel` already updated. `step` is the notify step for `completed`, and the approval step being rejected for `rejected`.
- `draftMessage` is only called for notify steps with `to: "SUBMITTER"` and for rejections (including an Admin veto). Notify steps to a role never call it (see Engine rules).
- For a veto of a completed request, `step` is `{ id: null, type: 'override', label: 'Admin override' }`, and the timeline's `override` entry counts as a decision in the message facts.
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
export async function startSubmission(workflow, data, submittedBy) // -> Submission (saved)
export async function decide(submission, workflow, { role, decision, comment }) // -> Submission (saved)
export async function veto(submission, workflow, { comment })      // -> Submission (saved), see Admin veto
```
- Run steps from the current position. For each step: if `when` is false, push `skipped` (comment `Condition <field> <op> <value> was false`) and continue.
- `approval`: push `waiting`, set `status=pending_approval`, `waitingForRole`, `currentStepId`, `statusLabel="Waiting for <ROLE>"`, then **stop**.
- `status_update`: push `done`, remember the status for statusLabel.
- `notify`: `message = await draftMessage({ workflow, submission, step, outcome: 'completed' })`, push `done`.
- End of steps: `status=completed`, `currentStepId=null`, `waitingForRole=null`.
- `decide` approve: update the waiting entry to `approved`, then continue from the next step. Reject: update it to `rejected`, set `status=rejected`, `statusLabel="Rejected by <ROLE>"`, `message = await draftMessage({ ..., outcome: 'rejected' })`, then stop.

Locked details:
- **Condition on an empty field:** if the submission has no value for `when.field` (an optional field left blank), the condition is **false** and the step is skipped.
- `status_update` sets `statusLabel` to its `status` **immediately**, so a later notify step's message can use it. At the end, `statusLabel` is the last status, or `Completed` if there was none.
- `notify` with `to: "SUBMITTER"`: `message = await draftMessage(...)` (the last one wins if there are several), then push `done`. `notify` to a role (`FACULTY`, ...): no AI call; push `done` with comment `Notified <ROLE>`.
- On reject, the steps after the rejected one are **not** added to the timeline.
- Every timeline entry's `at` is the time that step was processed. `updatedAt` is set on every save.
- `startSubmission` and `decide` save through `store.saveSubmission` and return the saved copy.

## Agent (`backend/src/agent/`, C)

Loop with `@google/genai` native function calling. A system prompt plus the user's description go in; the model calls tools that change an in-memory **draft** `{ name, fields, steps }`. `AGENT_MAX_TURNS` is the total model-call budget across both model attempts, including failed or timed-out calls. Each model text part becomes a `plan` trace item; each call becomes `tool_call` plus `tool_result`. The run ends when `publish_workflow` returns ok.

Model retry policy: use `GEMINI_MODEL` first, then optional `GEMINI_FALLBACK_MODEL` on failure if build turns remain. Blank secondary model disables retry; identical model IDs are attempted only once. Every retry starts a fresh draft and conversation, isolating model thought signatures. Preserve all attempts in one chronological trace with continuous `i` and `ms`; add a `plan` item identifying the fallback restart. If neither attempt succeeds, keep that trace and append one final `error` item before returning the mock workflow. If the primary exhausts the shared budget, go directly to the mock. `GEMINI_TIMEOUT_MS` limits each call, not the entire build.

Messages use `GEMINI_MESSAGE_MODEL` first (falling back to `GEMINI_MODEL` when blank), then optional `GEMINI_FALLBACK_MODEL` on failure/long output, with at most one call per unique model, then the template. `USE_MOCK_AI=true` or a missing key bypasses live models. Model retry precedes the cached fallback below; no API response shape changes.

Tools (inputs and outputs in `mocks/tools/*.json`):

| Tool | Input | Output |
| --- | --- | --- |
| `set_form_fields` | `{ fields: [Field] }` (replaces all) | `{ ok, count }` |
| `add_step` | Step without `id` (`type`, `label`, + type fields, optional `when`, optional `beforeStepId`) | `{ ok, stepId }` (appends as the next `sN`; with `beforeStepId` it inserts before that step, renumbers s1..sN and returns the new step's id; unknown `beforeStepId` → `{ ok:false, error }`). Mock: `add_step.json`, `add_step_before.json` |
| `update_step` | `{ stepId, ...fieldsToChange }` | `{ ok, stepId }` or `{ ok:false, error }` |
| `remove_step` | `{ stepId }` | `{ ok, removed }` (renumbers ids s1..sN) |
| `validate_workflow` | `{}` | `{ ok, errors }` (calls B's `validateWorkflow`) |
| `publish_workflow` | `{ name }` | `{ ok:true }` only if validation passes, else `{ ok:false, errors }` |

Fallback (`mockFallback.js`): if `USE_MOCK_AI=true`, there is no key, Gemini errors or times out, or there are too many turns, pick a mock by keyword, matching **whole words only** on the lowercased description (e.g. `/\b(leave|od|on duty)\b/`, so "food" or "method" don't match OD), checked in this order: `lab` → lab booking; `leave`/`od`/`on duty` → OD; `event`/`club`/`fest`/`budget` → event; otherwise lab, deep-copy it and return it with `source: "mock"`. Any real trace items recorded before the failure are kept, followed by one `error` item. `editWorkflow` runs the same loop but starts from a draft copied from the existing workflow; its fallback returns the workflow unchanged plus one `error` item. Message fallback template: `Hi <first text field value>, your <workflowName> has been <approved/rejected>. Status: <statusLabel>.`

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
| `mocks/approvals_list.json` | route 9 (signed in as HOD) |
| `mocks/decision_response.json` | route 10 (HOD approves sub_1001) |
| `mocks/veto_response.json` | veto route (ADMIN overturns completed sub_1002): `request` + `response` |
| `mocks/auth_login.json` | `POST /api/auth/login`: `request` + `response` |
| `mocks/errors.json` | error shapes |
| `mocks/message_draft.json` | `draftMessage` input/output |
| `mocks/tools/*.json` | each agent tool's input/output |
| `mocks/seed.json` | store seed at server start: 3 workflows + 3 submissions |
| `mocks/edit_event_permission.json` | route 11 (stretch S1): `request` body + `response` |

## Starter files on `main` (so nobody waits for anybody)

These files are already on `main`, so every branch can run from the first minute. Only the owner edits them; each owner **replaces** them in their own task. Because only one branch ever changes each file, merges never conflict.

| File | State on `main` | Owner replaces it in |
| --- | --- | --- |
| `package.json` (root) | Final (scripts above) | – |
| `backend/package.json` | Final: `type: module`, deps `express`, `dotenv`, `@google/genai` | B may add nothing else without the team |
| `backend/src/constants.js` | Final | – |
| `backend/src/validate.js` | Stub: rules 4 and 8 only (enough to reproduce both mock failures) | B5 |
| `backend/src/agent/index.js` | Stub: `buildWorkflow` / `editWorkflow` / `draftMessage` that return mocks/templates | C5 |

C never needs B's branch: C's tools import `../validate.js` and `../constants.js`, which already exist. B never needs C's branch: the engine and routes import `./agent/index.js`, which already exists.
Browser fixture mode (`VITE_USE_MOCKS`) is retired: it would be a way around sign-in. The frontend always talks to the Express API; use `USE_MOCK_AI=true` on the server for offline AI responses.

## Stretch decisions

- **S1, edit by chat:** route 11 + `editWorkflow` + `add_step.beforeStepId` (all above). UI: under the workflow preview (Build) and on the workflow detail (Workflows), a one-line input "Change this workflow..." + **Apply** button. It plays the returned trace in the trace panel, then shows the new workflow.
- **S2, clarifying question:** not built (it would change the build contract for all three people).
- **S3, timeline export:** frontend only, no API. A **Copy timeline** button in Submission detail copies plain text, one line per entry: `HH:MM  <label>  <result>[ by <by>][: "<comment>"]`, followed by the message text if there is one.

## Admin audit history

`audit.js` (B) maintains a separate append-only in-memory history, retaining the newest 10,000 events. It starts empty, resets on restart, and does not reconstruct seed history. Snapshots are copied on write/read and outlive unpublished draft expiration. IDs are `evt_<sequence>`; sequence, rather than timestamp, determines order. `AsyncLocalStorage` carries the authenticated actor and a UUID operation ID through each request, including concurrent builds/decisions.

- `GET /api/audit-events` → `{ events, nextCursor, retention: { startedAt, limit, discarded } }`. List events omit `details`.
- `GET /api/audit-events/:id` → `{ event }`, including details. Missing/evicted IDs return 404 `Not found`.
- Both require a session (401 `Sign in required`) and ADMIN (403 `Only ADMIN can view audit history`). Filters: `category` (`business|build|access`), `outcome` (`success|partial|failed|started`), exact `actor` account ID, exact `workspaceId`, inclusive `from`/`to` dates, case-insensitive `q` over summary/type/entity IDs, `cursor`, and `limit` (default 50, max 100). Invalid filters return 400 `{ error }`. Cursor is an exclusive upper sequence bound; new arrivals do not shift later pages.
- Event envelope: `{ id, sequence, at, actor: { id, role }, operationId, category, type, outcome, summary }`, with applicable `workspaceId`, `workflowId`, `submissionId`, `draftId`, and `details`. An unauthenticated/system actor has null ID/role. Existing business API shapes remain unchanged.
- Access events cover successful/failed sign-in and authenticated logout. Failed non-GET requests record status-based safe reasons, without body data. Reads are not recorded.
- Build events cover generation start/failure, workspace draft creation, regeneration, workflow addition, standalone build/edit, and publication. Saved schema summaries include fields, steps/conditions, validation, warnings, source, and omitted processes where supplied. Publication snapshots map draft selections to saved IDs and list excluded workflows. No extra AI call or raw trace archive is used.
- Submission saves record creation/decisions/vetoes, changed/new timeline entries, completion, and each successfully committed message draft's source/step. No submitted form values, credentials, tokens, raw request bodies, or message text are retained. A role notification is a recorded engine step, not proof of external delivery.
- Successful save events occur within existing locks after commit; conflicts/repeated publishes create failed-attempt events rather than duplicate success events. Retention evicts oldest records; the UI exposes this limit.
