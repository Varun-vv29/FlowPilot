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
- `src/api.js`: one function per endpoint: `getHealth, getSamples, buildWorkflow(description), listWorkflows, getWorkflow(id), createSubmission(workflowId, data), listSubmissions(workflowId), getSubmission(id), listApprovals(role), decide(id, { role, decision, comment }), editWorkflow(id, instruction)` (route 11, stretch). Each does `fetch`. When `!res.ok`, it throws `new Error(body.error)` with `err.status = res.status` and `err.fields = body.fields || []`, so forms can highlight fields. All error strings are fixed in `mocks/errors.json`; just display `error`.
- Mock mode: if `import.meta.env.VITE_USE_MOCKS === 'true'`, each function returns the matching `mocks/*.json` instead (see the mock table in ARCHITECTURE.md). For `buildWorkflow`, use the same keyword rule as the backend fallback (ARCHITECTURE.md → Fallback), matching whole words only so "food" doesn't match `od`: `lab` → `build_lab_booking`, `leave`/`od`/`on duty` → `build_od_request`, `event`/`club`/`fest`/`budget` → `build_event_permission`, otherwise `build_lab_booking`. `editWorkflow` returns `mocks/edit_event_permission.json` → `response`. Add a 1.5 s fake delay so the loaders show.
- Start on the branch `role/frontend` and never commit to `main` (AGENTS.md rule 1).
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
- Done when: the form for `wf_lab_booking` renders all 7 fields with the right input types and submits (mock returns `sub_2001`).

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

**After the 3 PM submission:** record the 90-second backup video of the demo flow (screen recording, no audio needed). Then:
- **S1 edit by chat** (contract already decided, ARCHITECTURE.md → Stretch decisions): under the workflow preview (Build) and on the workflow detail, a one-line input "Change this workflow..." + **Apply** → `editWorkflow(id, instruction)` → play the trace in the trace panel → show the returned (new) workflow. Build it against the mock; it works for real once B and C merge theirs.
- **S3 Copy timeline** button in Submission detail (frontend only; text format in ARCHITECTURE.md → Stretch decisions).

## Mocks to use until the backend is ready

Set `VITE_USE_MOCKS=true` in your `.env`. Every function in `api.js` maps to a file in `mocks/`. After CP2, run `git pull origin main` on your branch (that brings B's backend), then switch to `false` and test against `npm run dev:backend`.

Things already decided for you (no need to ask):
- Times: show `at` / `createdAt` as local `HH:MM`; dates as `9 Dec 2026`.
- A blank optional field is left out of `data` by the backend. Show `–` for missing values in data tables.
- Number fields: send the raw input string; the backend converts it and returns 400 `Some fields have invalid values` with `fields` if it isn't a number.
- Switching the role to STUDENT while on Inbox switches the tab to Build. There's no polling: data refreshes on tab open, after an action, and with the Refresh button.

## Hand-offs

Nothing blocks you: you build against `mocks/` until CP2.
- You receive: the real API from B and the live agent from C at CP2, through `git pull origin main` on your branch.
- You give: a working UI on `role/frontend` at each checkpoint; the backup video at ~15:30.

## Prompt for your coding agent

```
You are building the frontend of Campus FlowPilot in a hackathon. Read AGENTS.md, ARCHITECTURE.md, DESIGN.md and roles/A_FRONTEND.md in this repo first.
Only create or edit files inside frontend/, plus roles/A_FRONTEND.md. Never touch backend/, mocks/ or the root docs.
Work only on the branch role/frontend. Never commit to or push to main. Check with `git branch --show-current` before every commit.
Use React 18 + Vite with plain JavaScript and plain CSS. No router, UI kit or state library. Keep the code simple and beginner-readable.
Follow the API contracts and data models in ARCHITECTURE.md exactly. In mock mode (VITE_USE_MOCKS=true), read the JSON files in ../mocks/.
Build tasks A1 to A8 from roles/A_FRONTEND.md in order. After each task, check its "Done when" line, append one line per decision or change to the "Decisions and changes log" at the bottom of roles/A_FRONTEND.md, tell me the result, and stop so I can commit (on role/frontend) before you start the next one.
```

## Decisions and changes log

Append one line per decision or change, newest last: `HH:MM task: what and why`. Commit it with the code (AGENTS.md rule 2).

- Setup: the mock-mode build pick uses the backend's whole-word keyword rule; no match → lab booking.
- Setup: the mock submission id is now `sub_2001` (the store's counter starts there).
- Setup: `api.js` errors carry `status` and `fields`; every error string is fixed in `mocks/errors.json`.
- Setup: `editWorkflow` added to `api.js` (route 11, stretch S1; mock `edit_event_permission.json`). S3 Copy timeline is frontend only. S2 dropped.
- 10:40 A0: DESIGN.md Part 2 style replaced by the interfere.com look (light theme, Inter ss03, gray scale, 0.5px shadow rings, black primary button, blue #0090FF accent). Values read from its live stylesheet; brand, logo and copy not used.
- 10:40 A0: Berkeley Mono (paid) → JetBrains Mono; Heldane Text serif (paid) left out. Status text colours #9A4300 (pending) and #1A6B47 (completed) darkened to pass WCAG AA.
- 10:50 A1: Vite app written by hand instead of `npm create vite@latest`, so versions stay React 18.3 + Vite 5.4 (the create tool now installs React 19 / Vite 6+).
- 10:50 A1: every `api.js` function returns the response body exactly as the contract/mock shows it (e.g. `getSamples()` → `{ samples }`), so mock and live mode give the same shape.
- 10:50 A1: mock mode never throws; `listApprovals` returns the HOD mock for every role. A network failure throws `Could not reach the server` (status 0).
- 10:50 A1: design tokens live in `frontend/src/styles/tokens.css` as `--fp-*` variables; components use only these, never raw hex.
- 10:50 A1: `npm audit` reports 2 dev-server advisories in Vite 5 / esbuild; the fix needs Vite 6+, which the stack rules out. Dev-only, not in the built app.
- 11:05 A2: top bar measured from interfere's header: 64px, white, 1px bottom border, 13px tabs at weight 450, gray pill (#F0F0F0) for hover and the active tab (not an underline as the A0 plan said).
- 11:05 A2: content width is 1200px + 24px side padding (interfere's), so `--fp-max-width` changed from 1280 to 1200 and `--fp-page-padding` added.
- 11:05 A2: role picker is a native `<select>` styled like interfere's secondary button, with a visible "Role" label. Disabled Inbox shows a tooltip "Pick a role other than STUDENT to see the Inbox".
- 11:05 A2: tab, role, selectedWorkflowId and selectedSubmissionId live in `App.jsx` with plain `useState`. Each tab shows a temporary placeholder until its screen is built.
- 11:05 A2: added `frontend/public/favicon.svg` (black rounded square, white "F") because the missing favicon caused a 404 console error.
