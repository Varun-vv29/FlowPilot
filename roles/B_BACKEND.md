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
- Create the GitHub repo and push this folder to `main`. Create branches `role/frontend`, `role/backend`, `role/agent`. Add teammates as collaborators.
- Root `package.json` with exactly the scripts in ARCHITECTURE.md.
- Done when: all three teammates have cloned the repo and checked out their branch.

**B1. Server skeleton** (by 10:15)
- `backend/package.json`: `"type": "module"`, deps `express`, `dotenv`, `@google/genai` (C uses it; you own the file).
- `server.js`: load the root `.env`, `express.json()`, mount `routes.js` at `/api`. In production, serve `frontend/dist` statically, with a fallback that sends `index.html` for any other GET. Listen on `PORT`.
- `GET /api/health` → `{ ok: true, mockAi: process.env.USE_MOCK_AI === 'true' }`.
- Done when: `npm start` and `curl localhost:3001/api/health` returns the JSON.

**B2. Deploy skeleton** (by 10:30)
- Render → New Web Service → repo, branch `main`, build `npm run build`, start `npm start`, Free. Env: `NODE_ENV=production`, `USE_MOCK_AI=true` for now.
- Done when: `https://<app>.onrender.com/api/health` works and `/` shows the Vite page. Post the URL in the team chat and in the README.

**B3. Store + seed** (by 10:45)
- `constants.js` exactly as in ARCHITECTURE.md.
- `store.js`: load `mocks/seed.json` at startup into two arrays. Functions: `listWorkflows()` (newest first), `getWorkflow(id)`, `saveWorkflow(wf)` (new id `wf_` + 4 random chars, `createdAt` = now; returns the saved copy), `listSubmissions(workflowId?)` (newest first), `getSubmission(id)`, `saveSubmission(sub)` (insert, or replace if the id exists; new ids `sub_2001`, `sub_2002`, ...), `listPendingFor(role)`.
- Done when: a quick script logs 3 workflows and 3 submissions.

**B4. GET routes** (by 11:00 ← CP1)
- Routes 1, 2, 4, 5, 7, 8, 9 from the API table. `/api/samples` returns `mocks/samples.json` as-is. Route 4 maps to `WorkflowSummary`. Route 9 checks that `role` is in ROLES (400 otherwise).
- Done when: each route's output matches the shape of its mock file (compare key by key).

**B5. validate.js** (by 11:30)
- `validateWorkflow(workflow)` implementing the 8 rules in ARCHITECTURE.md, returning `{ ok, errors: [{ path, message }] }` with clear messages (C's agent reads them).
- Done when: the 3 seed workflows return `ok: true`; deleting `approverRole` from the lab booking's `s2` returns the exact error in `mocks/tools/validate_workflow.json`; removing the notify step returns the "no notify step to SUBMITTER" error.

**B6. engine.js** (by 12:10)
- `startSubmission(workflow, data)` and `decide(submission, workflow, { role, decision, comment })`, following the "Engine rules" in ARCHITECTURE.md. Import `draftMessage` from `./agent/index.js` for notify steps and rejections. Save through `store.saveSubmission`.
- Condition check: `> < >= <=` → `Number(a) op Number(b)`; `== !=` → `String(a) op String(b)`.
- Done when: lab booking with hours 3 → waiting FACULTY → approve → waiting HOD → approve → completed "Booked" with a message. With hours 1 → after FACULTY approval it skips the HOD step and completes.

**B7. POST routes** (by 12:30 ← CP2)
- Route 3: check the description (string, 10–1000 chars) → `await buildWorkflow(description)` → `store.saveWorkflow(result.workflow)` → return `{ workflow: saved, trace, source }`.
- Route 6: 404 if there's no workflow; 400 `{ error, fields }` for missing required fields; convert number fields with `Number()`; `startSubmission` → 201.
- Route 10: check the body; 404; 409 if not `pending_approval`; 403 if `role !== waitingForRole`; then `decide`.
- Done when: the whole demo flow works with curl, and on the deployed URL with `USE_MOCK_AI=true`.

**B8. Edge cases + hardening** (by 13:45 ← CP3)
- Wrap every route in try/catch → 500 `{ error: 'Something went wrong' }`, and log the real error. Unknown `/api/*` → 404 JSON. Sort newest first everywhere.
- At CP2, set the Render env to `USE_MOCK_AI=false`, `GEMINI_API_KEY` (demo-only Google project) and `GEMINI_MODEL`.
- Done when: the CP3 check passes on the deployed URL.

**After the 3 PM submission:** draw an architecture diagram (from the Components section) as a PNG for the README and slides. Stretch S1, only if the team agrees a contract first: `POST /api/workflows/:id/edit { instruction }` → `{ workflow, trace, source }`.

## Mocks to use until others are ready

- Until C pushes `agent/index.js` (~10:20), use a temporary local stub (don't commit it) returning `mocks/build_lab_booking.json` and a template message.
- Compare your responses against `mocks/*.json`. The frontend is built against those exact shapes.

## Hand-offs

- You give A: real API routes at CP2 (same shapes as the mocks); the deployed URL by 10:30.
- You give C: `validateWorkflow` by 11:30 (C's `validate_workflow` tool imports it).
- You receive from C: `buildWorkflow` and `draftMessage` (stub at 10:20, real at CP2).

## Prompt for your coding agent

```
You are building the backend of Campus FlowPilot in a hackathon. Read AGENTS.md, ARCHITECTURE.md and roles/B_BACKEND.md in this repo first. DESIGN.md is for context only.
Only create or edit: root package.json, .gitignore, backend/package.json, and backend/src/{server,routes,store,engine,validate,constants}.js. Never touch backend/src/agent/, frontend/ or mocks/.
Use Node 20, ES modules, Express 4 and dotenv. Keep the code simple and beginner-readable, with no extra libraries.
Follow the API contracts, data models, validation rules, engine rules and function contracts in ARCHITECTURE.md exactly. Every response must match the shape of its mock file in mocks/.
Build tasks B0 to B8 from roles/B_BACKEND.md in order. After each task, check its "Done when" line (use curl or a small node script), tell me the result, and stop so I can commit before you start the next one.
```
