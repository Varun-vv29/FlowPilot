# Role A: Frontend / UI (Person A)

## Goal

Build every screen in DESIGN.md Part 1 in React, so the 2-minute demo flow runs smoothly on the deployed URL. The live agent-trace view is the star of the demo, so make it clear and good-looking.

## You own

- `frontend/**` (everything inside: `package.json`, `vite.config.js`, `index.html`, `src/**`)
- `roles/A_FRONTEND.md`

Do not edit `backend/`, `mocks/` or the root docs. Need a change? Ask C (contracts) or B (API behaviour).

## Read first

`AGENTS.md`, `ARCHITECTURE.md` (data models + API contracts), `DESIGN.md` (screens + demo flow).

## Tasks (in order)

**A1. Scaffold** (by 10:30)
- `npm create vite@latest frontend -- --template react` (React 18, plain JS).
- `vite.config.js`: `envDir: '..'` (reads the root `.env`); `server.proxy: { '/api': 'http://localhost:3001' }`; `server.fs.allow: ['..']` (so you can import `../mocks/*.json`).
- `src/api.js`: one function per endpoint: `getHealth, getSamples, buildWorkflow(description), listWorkflows, getWorkflow(id), createSubmission(workflowId, data), listSubmissions(workflowId), getSubmission(id), listApprovals(role), decide(id, { role, decision, comment })`. Each does `fetch` and throws `new Error(body.error)` when `!res.ok`.
- Mock mode: if `import.meta.env.VITE_USE_MOCKS === 'true'`, each function returns the matching `mocks/*.json` instead (see the mock table in ARCHITECTURE.md). For `buildWorkflow`, use the same keyword rule as the backend fallback (ARCHITECTURE.md → Fallback), matching whole words only so "food" doesn't match `od`: `lab` → `build_lab_booking`, `leave`/`od`/`on duty` → `build_od_request`, `event`/`club`/`fest`/`budget` → `build_event_permission`, otherwise `build_lab_booking`. Add a 1.5 s fake delay so the loaders show.
- Done when: `npm run dev` opens a page, and `getSamples()` returns the 3 samples in mock mode.

**A2. Layout** (by 10:45)
- Top bar with logo text, tabs (Build / Workflows / Inbox), role picker (`STUDENT, FACULTY, HOD, PRINCIPAL, ADMIN`). Inbox is disabled for STUDENT. Plain `useState` for tab, role and the selected workflow/submission.
- Done when: switching tabs and roles works; Inbox is greyed out for STUDENT.

**A3. Build screen, static** (by 11:00 ← CP1)
- Textarea, sample chips from `getSamples()`, Build button, empty trace panel, workflow preview with step cards (a reusable `StepCard` component: icon by type, label, detail line, "only if hours > 2" badge).
- Done when: on mocks, clicking a chip then Build shows the preview of the lab booking workflow.

**A4. Agent trace animation** (by 11:30)
- `TracePanel` component: reveals `trace` items one by one every 350 ms; renders plan / tool_call / tool_result / final as in DESIGN.md. The `ok:false` result is red with its error list. Tool calls expand to show their JSON. Small "cached" badge if `source === 'mock'`.
- Loading state while the request runs ("Agent is building...").
- Done when: the mock lab-booking trace plays 20 items, with the red validate failure at item 13 and the fix after it.

**A5. Workflows screen + generated form** (by 12:15)
- List cards (`listWorkflows`) → detail (`getWorkflow`): step cards on the left, generated form on the right (input type by `field.type`, select options, required star), submissions for this workflow below (`listSubmissions(id)`).
- Submit → `createSubmission` → open Submission detail. On a 400, highlight the `fields` keys in red.
- Build screen's **Open form** button jumps here with that workflow selected.
- Done when: the form for `wf_lab_booking` renders all 7 fields with the right input types and submits (mock returns `sub_1004`).

**A6. Submission detail** (by 12:30 ← CP2)
- Status pill (amber/green/red) with `statusLabel`, data table using field labels, timeline (icons per result, by + comment, HH:MM), AI message card ("Drafted by Gemini" if `source === 'ai'`, else "Template"), Refresh button.
- Done when: `mocks/submission_get.json` (OD, completed) and `mocks/decision_response.json` both display correctly.

**A7. Inbox** (by 13:15)
- `listApprovals(role)`, expandable rows, comment box, Approve / Reject → `decide()` → show the returned submission's detail, then re-fetch the list.
- Empty state: "Nothing waiting for <ROLE>."
- Done when, against the real backend: as FACULTY you approve `sub_1003`, and it leaves your list.

**A8. States + polish** (by 13:45 ← CP3)
- Every area has a loading, error and empty state (DESIGN.md). Dates shown as `9 Dec 2026`. Apply the suggested style (or your own).
- Done when: you run the full demo flow from DESIGN.md twice on the deployed URL without a console error.

**After the 3 PM submission:** record the 90-second backup video of the demo flow (screen recording, no audio needed). Then help with stretch S1 if C and B start it (an edit box under the workflow preview that sends the instruction and re-renders the steps).

## Mocks to use until the backend is ready

Set `VITE_USE_MOCKS=true` in your `.env`. Every function in `api.js` maps to a file in `mocks/`. Switch to `false` at CP2 and test against `npm run dev:backend`.

## Hand-offs

- You receive: the real API from B at CP2 (same shapes as the mocks); the live agent from C at CP2.
- You give: a working UI on `role/frontend` at each checkpoint; the backup video at ~15:30.

## Prompt for your coding agent

```
You are building the frontend of Campus FlowPilot in a hackathon. Read AGENTS.md, ARCHITECTURE.md, DESIGN.md and roles/A_FRONTEND.md in this repo first.
Only create or edit files inside frontend/. Never touch backend/, mocks/ or the root docs.
Use React 18 + Vite with plain JavaScript and plain CSS. No router, UI kit or state library. Keep the code simple and beginner-readable.
Follow the API contracts and data models in ARCHITECTURE.md exactly. In mock mode (VITE_USE_MOCKS=true), read the JSON files in ../mocks/.
Build tasks A1 to A8 from roles/A_FRONTEND.md in order. After each task, check its "Done when" line, tell me the result, and stop so I can commit before you start the next one.
```
