# Role B: Backend / API + Deploy (Person B)

## Goal

A single Express server that serves every API route in ARCHITECTURE.md, runs submissions through the workflow engine, and also serves the built frontend. Deployed on Render from the first hour and redeployed at every checkpoint.

## You own

- Root `package.json`, `.gitignore`
- `backend/package.json`
- `backend/src/server.js`, `routes.js`, `store.js`, `engine.js`, `validate.js`, `constants.js`
- `roles/B_BACKEND.md`

Do not edit `backend/src/agent/**` (C), `frontend/**` (A) or `mocks/**`.

## Read first

`AGENTS.md`, `ARCHITECTURE.md` (all of it: constants, models, API table, validation rules, engine rules, function contracts).

## Tasks (in order)

**B0. Repo** (by 10:00)
- The repo exists, and `main` already holds the docs plus the starter files (root `package.json`, `backend/package.json`, `constants.js`, stub `validate.js`, stub `agent/index.js`). Create the branches `role/frontend`, `role/backend`, `role/agent` from `main` and add teammates as collaborators. This one-time setup is the last time anyone pushes to `main` by hand.
- Switch to `role/backend` and stay there (AGENTS.md rule 1).
- Done when: all three teammates have cloned the repo and checked out their branch.

**B1. Server skeleton** (by 10:15)
- `backend/package.json` is already on `main` (`type: module`, `express`, `dotenv`, `@google/genai`). Don't change it unless the team agrees, because C's branch depends on it too.
- `server.js`: load the root `.env`, `express.json()`, mount `routes.js` at `/api`. In production, serve `frontend/dist` statically, with a fallback that sends `index.html` for any other GET. Listen on `PORT`.
- `GET /api/health` → `{ ok: true, mockAi: process.env.USE_MOCK_AI === 'true' || !process.env.GEMINI_API_KEY }`.
- Load `.env` with `fileURLToPath` (ARCHITECTURE.md → Root package.json), not `.pathname`.
- Done when: `npm start` and `curl localhost:3001/api/health` returns the JSON.

**B2. Deploy skeleton** (by 10:30)
- Render → New Web Service → repo, branch **`role/backend`** (you can't push to `main`; switch the service to `main` at CP1), build command `npm --prefix backend install` (there's no `frontend/` on your branch yet; change it to `npm run build` at CP1), start `npm start`, Free. Env: `NODE_ENV=production`, `USE_MOCK_AI=true` for now.
- Until A's frontend is merged, `/` has no `frontend/dist`. Make the static fallback answer `FlowPilot API is running` when `frontend/dist/index.html` doesn't exist, so the server doesn't crash.
- Done when: `https://<app>.onrender.com/api/health` works. Post the URL in the team chat, and log it in your decisions log (C adds it to the README).

**B3. Store + seed** (by 10:45)
- `constants.js` is already final on `main`. Don't change it.
- `store.js`: load `mocks/seed.json` at startup into two arrays. Functions: `listWorkflows()` (newest first), `getWorkflow(id)`, `saveWorkflow(wf)` (new id `wf_` + 4 random chars, `createdAt` = now; returns the saved copy), `listSubmissions(workflowId?)` (newest first), `getSubmission(id)`, `saveSubmission(sub)` (insert, or replace if the id exists; new ids from a counter: `sub_2001`, `sub_2002`, ...; sets `updatedAt`), `listPendingFor(role)`.
- Done when: a quick script logs 3 workflows and 3 submissions.

**B4. GET routes** (by 11:00 ← CP1)
- Routes 1, 2, 4, 5, 7, 8, 9 from the API table. `/api/samples` returns `mocks/samples.json` as-is. Route 4 maps to `WorkflowSummary`. Route 9 checks that `role` is in ROLES (400 otherwise).
- Done when: each route's output matches the shape of its mock file (compare key by key).

**B5. validate.js** (by 11:30)
- Replace the stub `validate.js` on `main` with `validateWorkflow(workflow)` implementing all 8 rules in ARCHITECTURE.md, returning `{ ok, errors: [{ path, message }] }` with clear messages (C's agent reads them).
- Done when: the 3 seed workflows return `ok: true`; deleting `approverRole` from the lab booking's `s2` returns the exact error in `mocks/tools/validate_workflow.json`; removing the notify step returns the "no notify step to SUBMITTER" error.

**B6. engine.js** (by 12:10)
- `startSubmission(workflow, data)` and `decide(submission, workflow, { role, decision, comment })`, following the "Engine rules" **and their "Locked details"** in ARCHITECTURE.md (an empty field makes the condition false; notify to a role makes no AI call; status_update sets statusLabel immediately). Import `draftMessage` from `./agent/index.js` for notify steps and rejections. Save through `store.saveSubmission`.
- Condition check: `> < >= <=` → `Number(a) op Number(b)`; `== !=` → `String(a) op String(b)`.
- Done when: lab booking with hours 3 → waiting FACULTY → approve → waiting HOD → approve → completed "Booked" with a message. With hours 1 → after FACULTY approval it skips the HOD step and completes.

**B7. POST routes** (by 12:30 ← CP2)
- Routes 3, 6 and 10 exactly as in ARCHITECTURE.md → "Exact route behaviour": the check order, the error strings from `mocks/errors.json`, data cleaning (trim, drop unknown keys, leave out empty optional fields, `Number()` + NaN check, select options check).
- Done when: the whole demo flow works with curl, and on the deployed URL with `USE_MOCK_AI=true`.

**B8. Edge cases + hardening** (by 13:45 ← CP3)
- Wrap every route in try/catch → 500 `{ error: 'Something went wrong' }`, and log the real error. Unknown `/api/*` → 404 `{ error: 'Not found' }`. Malformed JSON → 400 `{ error: 'Invalid JSON body' }` (an error handler after `express.json()`). Sort newest first everywhere.
- At CP2, set the Render env to `USE_MOCK_AI=false`, `GEMINI_API_KEY` (demo-only Google project) and `GEMINI_MODEL`.
- Done when: the CP3 check passes on the deployed URL.

**After the 3 PM submission:** draw an architecture diagram (from the Components section) as a PNG for the README and slides. Stretch S1: route 11 `POST /api/workflows/:id/edit`, exactly as in ARCHITECTURE.md (the contract is already decided; `editWorkflow` already exists in the agent stub). Done when the response matches `mocks/edit_event_permission.json` → `response` in shape.

## Mocks to use until others are ready

- `backend/src/agent/index.js` is already on `main` as a stub that returns the mocks, so your routes and engine run from the start. Never edit it: C replaces it on their branch.
- Compare your responses against `mocks/*.json`. The frontend is built against those exact shapes.

## Hand-offs

Nothing blocks you: everything arrives through checkpoint PRs, and the stubs cover the gaps until then.
- You give A: real API routes at CP2 (same shapes as the mocks); the deployed URL by 10:30.
- You give C: the real `validateWorkflow` at the first CP after B5 (C uses the stub until then).
- You receive from C: the real `buildWorkflow` / `editWorkflow` / `draftMessage` at CP2.

## Prompt for your coding agent

```
You are building the backend of Campus FlowPilot in a hackathon. Read AGENTS.md, ARCHITECTURE.md and roles/B_BACKEND.md in this repo first. DESIGN.md is for context only.
Only create or edit: .gitignore, backend/src/{server,routes,store,engine,validate}.js, and roles/B_BACKEND.md. Never touch backend/src/agent/, frontend/, mocks/ or other docs. package.json files and constants.js are final; don't change them.
Work only on the branch role/backend. Never commit to or push to main. Check with `git branch --show-current` before every commit.
Use Node 20, ES modules, Express 4 and dotenv. Keep the code simple and beginner-readable, with no extra libraries.
Follow the API contracts, data models, validation rules, engine rules and function contracts in ARCHITECTURE.md exactly. Every response must match the shape of its mock file in mocks/.
Build tasks B0 to B8 from roles/B_BACKEND.md in order. After each task, check its "Done when" line (use curl or a small node script), append one line per decision or change to the "Decisions and changes log" at the bottom of roles/B_BACKEND.md, tell me the result, and stop so I can commit (on role/backend) before you start the next one.
```

## Decisions and changes log

Append one line per decision or change, newest last: `HH:MM task: what and why`. Commit it with the code (AGENTS.md rule 2).

- Setup: the root `package.json`, `backend/package.json` and `constants.js` are final on `main`; `validate.js` is a stub (rules 4 and 8) that B replaces in B5.
- Setup: Render deploys from `role/backend` until CP1, then from `main`. The root build installs the frontend with `--include=dev`.
- Setup: `/api/health` `mockAi` is also `true` when there is no `GEMINI_API_KEY`.
- Setup: every route's checks, error strings, id formats and data cleaning are locked in ARCHITECTURE.md → "Exact route behaviour".
- Setup: engine: an empty field makes the condition false; notify to a role makes no AI call (comment `Notified <ROLE>`); status_update sets statusLabel immediately; on reject, later steps are not added.
- Setup: route 11 (stretch S1) contract is decided: new workflow saved on each edit, original untouched.
- 10:15 B0: `main` pushed with the starter files; `role/frontend` and `role/backend` created from it. `role/agent` already existed (Styleads, commit 88e5795, older base, also contains backend files). Not touched; needs to pull `main`. Collaborators: Styleads (accepted), Taran018 (invite pending).
- 10:18 B1: `server.js` loads the root .env via fileURLToPath (quiet), imports routes after dotenv, serves `frontend/dist` only when NODE_ENV=production and answers `FlowPilot API is running` if there's no build yet. `routes.js` has route 1. Committed `backend/package-lock.json` for reproducible Render installs.
- 10:56 B3: `store.js`: every getter returns a deep copy (callers must save to change the store); `saveSubmission` assigns `sub_2xxx` + `createdAt` when missing and always sets `updatedAt`; `saveWorkflow` ignores any incoming id/createdAt; `getX` returns `null` when not found.
- 11:05 B2: Render live at https://flowpilot-eyfg.onrender.com (branch `role/backend`, build `npm --prefix backend install`, env `NODE_ENV=production`, `USE_MOCK_AI=true`). `/api/health` → `{ok:true,mockAi:true}`, `/` → `FlowPilot API is running`. At CP1: switch the branch to `main` and the build to `npm run build`. C: add this URL to the README.
- 11:09 B4: routes 1, 2, 4, 5, 7, 8, 9 in `routes.js`. Tests in `backend/test/routes.test.js` (built-in `node:test`, no new deps, no package.json change); run `node --test backend/test/routes.test.js`. Each response equals its mock file exactly. Known gap until B8: in production an unknown `/api/*` GET falls through to the frontend fallback (200 text) instead of 404 JSON.
- 11:11 B5: `validate.js` stub replaced with all 8 rules; export and return shape unchanged; rule 4 (missing role) and rule 8 messages kept word for word from the mocks. Decisions: all errors are reported at once in rule order; a *wrong* approverRole gets its own message naming the value; a bad snake_case key suggests a fix (e.g. 'student_name'); a missing/broken fields or steps list gives errors, never a crash; `when: undefined` = null; >,<,>=,<= on a non-number field reports at `steps[i].when.op`. C: paths look like `fields[2].type`, `steps[1].when.field`. 25 tests in `backend/test/validate.test.js`.
- 11:13 B6: `engine.js` with `startSubmission` / `decide` per Engine rules + Locked details. Decisions: on reject, `currentStepId` and `waitingForRole` become null; `decide` works on a copy and assumes the route has already checked pending + role (B7); new submissions list `id/createdAt/updatedAt` as null so the store fills them in the mocks' key order; final label = the last status_update that ran (even one before an approval), else `Completed`. Replaying HOD approving `sub_1001` equals `decision_response.json` apart from times + message text. 15 tests in `backend/test/engine.test.js`.
- 11:16 B7: routes 3, 6, 10 in `routes.js` (B4 code unchanged; only additions). Decisions the docs didn't settle: route 3 answers 200 (not 201); in route 6, numbers/booleans sent for text fields are stored as trimmed strings, objects/arrays are invalid, and Infinity counts as not a number; in route 10, a non-string comment becomes null. Unhandled async errors still need B8's try/catch. 18 tests in `backend/test/routes-post.test.js` (own file = own store). Local curl demo flow: build → submit hours 3 → FACULTY → HOD → completed "Booked" + message → 409 on a repeat.
- 11:36 Fixes from review: (1) engine: a notify message could see a stale `Waiting for <ROLE>` (or an empty label at start); `runSteps` now resets statusLabel to the last status so far, or `Completed`, before running steps. (2) validator: a step with a missing/empty/non-string id is now an error at `steps[i].id` (`Step N has no id...`); broken steps report missing ids, not duplicates. Failing tests written first for both.
- 11:36 B8: `routes.js` now parses JSON itself and ends with a 404 catch-all and an error handler: malformed JSON → 400 `Invalid JSON body`, unknown `/api/*` → 404 `Not found` (also in production, which closes the B4 gap), any route error → 500 `Something went wrong` + `console.error`. Async routes 3/6/10 wrapped in `handle()` so their errors reach it and the server never crashes. `server.js` no longer calls `express.json()` (it would catch bad JSON before the router). Lists were already newest first. 4 tests in `backend/test/errors.test.js`; full suite 78/78. Still to do at CP2 (on Render): `USE_MOCK_AI=false`, `GEMINI_API_KEY` (demo project), `GEMINI_MODEL`.
- 13:32 Test fix: `routes-post.test.js` now sets `USE_MOCK_AI=true` itself. Since C's real agent reached `main`, the route 3 test failed with no env set (agent added a "Missing Gemini key" trace item) and would spend quota with a key. Plain `node --test backend/test/*.test.js` now gives 78/78.
- 15:00 B9 auth (login + role-based workspaces + Admin veto spec): new `auth.js` (5 demo accounts as salt + scrypt hash, `timingSafeEqual`, dummy hash for unknown users; sessions = random 32-byte base64url token in a Map, 8 h; cookie `fp_session` HttpOnly, SameSite=Strict, Max-Age 28800, Secure when `req.secure`). `server.js` sets `trust proxy` (Render HTTPS) and warns when `DEMO_ACCOUNTS_ENABLED` isn't `true`. Routes: `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`; every workspace route needs a session (401 `Sign in required`), health stays public, unknown paths stay 404.
- 15:00 B9 permissions: route 3 checks ADMIN (403) before body/builder/save. One visibility rule `canSee` for list, per-workflow list (counts), detail and decisions: ADMIN all; own `submittedBy`; FACULTY/HOD/PRINCIPAL also what is pending for their role right now. Not visible → 404. Route 7 adds `mine=true` (My Requests). Route 9 takes the role from the session (`?role=` ignored): STUDENT 403, ADMIN all pending. Route 10 drops `role` from the body and requires `stepId` (400 if missing; 409 `This step has already been decided` if stale); a body `role` grants nothing.
- 15:00 B9 veto + concurrency: `POST /submissions/:id/veto` (ADMIN only, 409 if already rejected); engine `veto()` rejects the waiting entry as ADMIN (pending) or appends an `override` "Admin override" entry (completed), sets "Rejected by ADMIN" and replaces the message. `store.withSubmissionLock` serialises decisions/vetoes per submission; `saveSubmission(sub, expected)` refuses to save over a changed copy (409 `Submission changed; refresh and try again`). `constants.js` gains `USER_ROLES`, `STAFF_ROLES` (agreed contract change). Engine `startSubmission(workflow, data, submittedBy)`.
- 15:00 B9 tests: `test/helpers.js` (signs in per role), new `auth.test.js` (all 5 logins, cookie flags incl. Secure behind HTTPS, wrong password, disabled accounts, me/logout/expiry, 401 on every protected route, cross-account privacy by list/count/guessed id, staff visibility hand-off), plus build 403, stale step, two reviewers on one step, veto pending/completed/twice, veto racing an approval, stale save conflict. Suite 100/100.
- 16:30 B10 workspaces: added workspace & draft persistence to `store.js` (`ws_xxxx` IDs, `publishWorkspaceAtomically`, session-scoped `wsd_`/`wsa_` drafts with 30-min TTL, `withDraftLock`, `workspaceId` stored authoritatively on workflows), `validateWorkspaceDraft` + duplicate normalized name checks in `validate.js`, optional `workspaceId` propagation in `engine.js`, and routes 13–20 plus route 11 (`POST /api/workflows/:id/edit` preserving `workspaceId`) and `?workspaceId=` filters in `routes.js`. Preserved exact legacy keys for standalone/seed workflows and submissions; computed all workspace/workflow stats strictly via `canSee`. Added `backend/test/workspaces.test.js`; full test suite passes.

- 17:07 Audit backend (approved feature plan): added isolated 10,000-event in-memory store, ADMIN read APIs, request actor/operation context, committed save and message events, safe failed-write logging, and audit regression tests; no existing response shapes changed.
- 17:10 Audit validation: 112 backend tests pass; mock workspace E2E passes. Workspace filters also follow retained publication/draft links without mutating old snapshots. Each message draft is buffered until a successful save.
