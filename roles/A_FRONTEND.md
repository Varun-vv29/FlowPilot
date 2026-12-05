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
- 11:30 A3: Build screen = header ("Build a workflow" + one line from the README), prompt card (5/12 width) and trace panel (7/12, the star). Stacks to one column under 900px.
- 11:30 A3: StepCard measured from interfere's issue-detail panel: white card, hairline ring, 32px tinted icon tile (8px corners), 13px text. Tint by type: approval blue, status_update green, notify gray. Condition badge is a gray tag pill: `only if <field> <op> <value>`.
- 11:30 A3: workflow preview = issue-detail panel: 24px padding, fields as 32px rows with hairline dividers and the type in mono, steps as StepCards. Open form stays disabled until A5 wires it.
- 11:30 A3: Build is disabled while the textarea is empty, and while a build is running (stops double submits). Errors show as one red line for now; A4 adds the banner, loader and trace.
- 11:30 A3: shared buttons, chips, cards and screen header live in `src/styles/ui.css`. Build results stay in BuildScreen state, so they clear when you leave the tab (fine for the demo: Open form moves on anyway).
- 12:05 A4: TracePanel reveals one item every 350ms; each row fades in with a 6px rise and a 4px blur (interfere's activity-row motion). The panel is capped at 600px and scrolls itself to the newest item.
- 12:05 A4: rows by kind: plan = white message bubble; tool_call = mono pill (name + short args summary, click to expand the JSON); tool_result = indented with a small connector, green tick + short text ("s2 saved", "Valid", "Published"); ok:false = red-tinted block with a red outline listing every error message; final = solid black row "Workflow ready: 7 fields, 4 steps"; error (agent fallback) = amber row.
- 12:05 A4: every row shows its `ms` as seconds on the right (e.g. 5.7s), like interfere's activity timestamps. Header shows "N / total" and a small CACHED badge when source = mock.
- 12:05 A4: the workflow preview now appears only after the last trace item is revealed; a new build hides the old preview and trace.
- 12:05 A4: loading = button disabled with "Agent is building..." + 4 pulsing skeleton rows. Error = red banner with the `error` string + "Try a sample above." When the backend is down, Vite's proxy answers 500 with no body, so the banner says "Something went wrong".
- 14:30 R1: A0 was wrong: interfere.com renders DARK (a script adds class "dark"); A0 had read only the raw CSS. Tokens redone from DevTools computed styles of the rendered page: page oklch(0.15 0 0), panel #111, text white .93/.686/.392, borders white .07, primary button white .95 with black text.
- 14:30 R1: DEVIATION from DESIGN.md Part 1 (agreed with the user): the page now has interfere's landing layout: fixed header (logo, the 3 tabs as nav, role picker, "Build a workflow" button), a hero (our own headline/subtitle/buttons), and the live app inside interfere-style product frame under it (rail with Build/Workflows/Inbox, breadcrumb bar). All Part 1 screens, copy strings and the demo click path are unchanged; the app just lives inside the frame.
- 14:30 R1: Build screen = interfere issue view: left 440px detail panel (prompt, samples, Build, workflow facts as field rows), right panel with segmented tabs Activity (agent trace) / Steps / Form fields. The "preview below" from DESIGN.md is now the Steps and Form fields tabs plus the facts rows; Open form sits in the frame's top bar.
- 14:30 R1: motion measured with DevTools on interfere and copied: hero words rise (translateY 20% + blur 10px, 800ms, 400ms +40ms/word), subtitle 640ms, buttons 800ms, glow + frame fade 1s from 200ms, frame contents blur-in 800ms from 800ms. Trace entries: dot fades 400ms, content blurs in 500ms 400ms later, hairline grows 300ms; 350ms cadence kept from DESIGN.md (interfere uses 800ms).
- 14:30 R1: agent trace redrawn as interfere's activity timeline (dot + hairline, "title · time" header). ok:false = red-tinted block with a red bar per error; final = green row; tool calls open a code block with JSON syntax colours. Loading = shimmer text + delayed spinner.
- 14:30 R1: Build stays mounted while other tabs are open (hidden), so a finished trace survives a tab switch; finished animations are switched off ("settled") so they never replay, and the trace keeps its scroll position.
- 14:30 R1: interfere's logo, wordmark, copy, customer logos, testimonial and images are not used. No keyboard-hint boxes on buttons (we have no shortcuts). Review workspace with the reference measurements: C:\Users\Varun\flowpilot-review (outside the repo).
- 14:30 R1: reviewed by 3 independent reviewers (styles, layout, motion) against the live site at 1440/1280/1024; all three OK in round 3. Known edge case: leaving Build during the last ~1s of a trace replays the unfinished entries once.
- 15:40 R2: sections below the product frame (LandingSections.jsx), our own words in interfere's layouts: office-name marquee strip (30s loop, rises in at 1s); statement whose highlighted word cycles every 3s (one clause lit at a time, matching column art at full opacity, others 40%); scroll card whose words go from 3.5% white + 6px blur to sharp as the card scrolls up (same progress maths as interfere); footer with closing headline, link columns and project disclosures (Gemini API, React/Vite, Express).
- 15:40 R2: interfere's 3 large feature sections, security card, changelog and pixel wordmark were deliberately left out. Newsreader (Google) replaces their paid serif. The scroll card's byline is ours (FlowPilot / Neural Nexus · Track 1), not a testimonial.
- 15:40 R2: reduced motion: the word cycle doesn't start and the marquee stops. Reviewed by the 3 reviewers; all OK in round 3.
- 17:00 A5: Workflows screen inside the frame. List = interfere inbox cards ("PUBLISHED 3" group head, #id, name, description cut to 2 lines, "7 fields · 4 steps"). Detail = issue view: left pane (tile, #id, name, description, Fields/Steps/Created rows, step cards), right pane with segmented tabs Form / Submissions (instead of "submissions below": same content, fits the frame).
- 17:00 A5: generated form: input per field.type, select with a "Choose..." empty option, required star (+ "(required)" for screen readers), numbers sent as raw strings. A 400 shows the error banner and outlines exactly the returned `fields`; typing in a field clears its outline.
- 17:00 A5: Submit → submission view (a stub with id + status pill until A6). Breadcrumb "Workflows" is a link back. Build's Open form jumps here with that workflow; header/hero "Workflows" always opens the list.
- 17:00 A5: mock `listSubmissions(workflowId)` now filters by workflowId like the real route. New shared pieces: format.js (HH:MM, "9 Dec 2026", "–" for missing), StatusPill (amber/green/red, animated colour), ui.css pane/facts/skeleton classes, thin dark scrollbars inside the frame.
- 17:00 A5: Workflows stays mounted under an open submission (Back is instant) and Form/Submissions panels stay mounted (typed values survive). No layout shift when data loads. Reviewed (styles/layout/motion) — all fixes applied; gate 52/52.
- 17:30 A6: Submission detail (`SubmissionDetail.jsx/.css`) laid out like the A5 issue view. Left pane = tile, #id, workflow name, StatusPill with `statusLabel`, date · HH:MM, "Submitted data" table using the workflow's field labels (dates as "9 Dec 2026", missing values "–", extra keys prettified). Right pane = Activity timeline (icons: waiting clock, approved tick, rejected cross, skipped dash, done dot; label · HH:MM, result chip, `by` + quoted comment) and the message card ("Drafted by Gemini" if `source === 'ai'`, else "Template").
- 17:30 A6: Refresh re-fetches `GET /api/submissions/:id`, shows "Refreshing...", and keeps the page in place (message card keyed by its text so an unchanged message doesn't replay its entrance). A failed refresh shows the error banner. Field labels come from `getWorkflow(workflowId)`; if that fails the keys are shown instead.
- 17:30 A6: gate (a6-gate.mjs, mock mode) all PASS with no console errors: sub_2001 (waiting), sub_1002 (OD, completed, skipped step, AI message), sub_1001 → Refresh → `decision_response.json` (Booked, 4 entries, message appears).
- 17:40 A6: mock mode now looks up by id: `getWorkflow(id)` returns that workflow from `mocks/seed.json` and `getSubmission(id)` the matching mock (the approved `decision_response` version of sub_1001 comes first, so Refresh on it flips amber → green). Combined review: icon centre aligned to the label, data skeleton height follows the field count, done dot 4–5px.
- 18:10 A7: Inbox (`InboxScreen.jsx/.css`). Header "Waiting for <ROLE>" + count; each request is a row: workflow name, first 3 data values (workflow field order, dates formatted), waiting step label, HH:MM. A row expands in place (one open at a time) into the full labelled data table, an optional comment box and Approve / Reject (buttons show "Approving..." / "Rejecting..." and both lock while the request runs). Empty state: "Nothing waiting for <ROLE>."
- 18:10 A7: Approve/Reject → `decide(id, { role, decision: 'approve'|'reject', comment })` → opens the returned submission in `SubmissionDetail` (breadcrumb "Inbox") and re-fetches the list straight away, so the row is already gone when you press Back. Inbox stays mounted (hidden) under the detail like Workflows. List reloads when the tab opens and when the role changes (no polling). A 403/409 shows the server's message inside the row; a 409 also re-fetches the list.
- 18:10 A7: gate (a7-gate.mjs, mock mode) all PASS, no console errors: STUDENT tab disabled, FACULTY row + expand + comment + Approve → detail (Booked, 4 entries, message), Back, Reject path, switching to STUDENT on Inbox goes to Build. Mock mode returns the HOD mock for every role and the same decision response, so the row is still listed after a decision there; that is expected.
- 18:10 A7: NOT yet verified against the real backend ("approve sub_1003 as FACULTY, it leaves the list"): the backend running on :3001 only has `/api/health` so far (no `/api/approvals` or `/api/submissions/:id`). Needs B7; re-run with `VITE_USE_MOCKS=false` once it is merged.
- 18:40 A8: state audit, every area has loading / error / empty: Build (samples inline error, build error banner + hint, button re-enabled), Workflows list + detail + submissions, Submission detail (Refresh error banner, labels fall back to keys), Inbox (skeleton, error, "Nothing waiting for <ROLE>."). Dates are "9 Dec 2026", times HH:MM everywhere.
- 18:40 A8: added a "Try again" button to the Workflows-list and Inbox error banners (new shared `.banner-retry` in ui.css); before, the only way out of a failed load was switching tabs.
- 18:40 A8: checked error states against the REAL backend (:3001 currently serves only /api/health, so every other call is a 404): every area ends in a readable banner, no endless skeleton, no JS exceptions (only the browser's own 404 network lines). A6 (74) and A7 (17) mock gates still pass.
- 18:40 A8: NOT done: the full demo flow twice on the deployed URL (nothing deployed; backend routes for samples/workflows/submissions/approvals are not there yet). Re-run against the real backend after CP2/CP3 merge with VITE_USE_MOCKS=false.
- 19:00 A8: quote card ("Every request that waits...") now has the interfere-style colour wash (maroon bottom-left, purple centre, navy bottom-right radial gradients over the old dark base) and faint chevron outlines on the left/right edges (hidden under 900px). CSS only, in LandingSections.css.
- 15:20 A9: retired VITE_USE_MOCKS and all ../../mocks/*.json imports from api.js and vite.config.js; added login/getMe/logout/vetoSubmission, removed role from listApprovals/decide (added stepId to decide), added mine/workflowId query builder on listSubmissions, and registered a 401 handler (ignoring /auth/login and /auth/me) to return to LoginScreen with "Your session ended. Sign in again.".
- 15:20 A9: replaced the role picker with LoginScreen (demo login ID chips fill only username, never prefilling passwords); App mounts Workspace keyed by user.id + sessionKey so logout/expiry/restart wipes all workspace state; TopBar shows account ID, role badge, and Log out; tabs/rail/Hero/Footer filter strictly by signed-in role (Build mounted only for ADMIN, first tab Workflows/Inbox/Build).
- 15:27 A9: updated LoginScreen demo account buttons to autofill both Login ID and demo password on click per user request.
- 15:50 UI: centred the product showcase frame inside `.hero-stage` (`min(1320px, calc(100% - 32px))`), removed `--fp-frame-bleed` right overflow and asymmetric right padding, and anchored `.hero-glow` with `inset: -32px` (`-20px` on mobile) and `blur(64px)` around all four edges of the frame.
- 16:22 UI: reduced `.hero-top` top padding from 144px to 64px (`--fp-space-16`; 48px under 1024px, 40px on mobile) and set `.hero-stage` top margin to 56px (48px under 1024px, 36px on mobile) so hero text sits vertically balanced between the navbar and the preview frame.
- 15:20 A9: InboxScreen now shows "Waiting for <ROLE>" (staff) or "All pending requests" (ADMIN) with assigned role tags on rows, binds decisions to currentStepId, gives ADMIN "Reject request" (pending veto) for non-ADMIN steps, and shows a receipt banner + refreshes instead of opening detail (or shows a handled/refreshed notice on 404/409).
- 15:20 A9: added RequestsScreen for "My Requests" (mine=true) and ADMIN "All Requests", and added Admin veto inline confirmation panel + dated "Admin override" timeline entry handling to SubmissionDetail (requiring explicit confirm click with overturn warning on completed requests).
- 16:45 A10 workspaces: added workspace API helpers to `api.js` and updated `Workspaces` tab label in `constants.js` (preserving `workflows` id so `Hero.jsx`/`LandingSections.jsx` remain untouched). Added collapsible workspace tree sidebar and multi-level breadcrumbs (`Workspaces / <Workspace> / <Workflow>`) in `AppFrame.jsx`/`.css` without modifying `.frame` positioning/glow CSS.
- 16:45 A10 build & review: extended `BuildScreen` with `Single Workflow` / `Multiple Workflows` mode cards, 10,000-char limit/counter, multi-workflow sample chips, honest post-completion `WorkspaceTracePanel` playback with collapsible per-workflow traces, editable workspace/workflow names, expandable form + step previews, single-workflow retry/regenerate/remove, single-process mode switch callout, and duplicate-guarded `Publish Workspace`.
- 16:45 A10 overview & filters: added `WorkspacesScreen` (directory + Standalone Workflows, Workspace Overview with visibility-scoped statistics, and ADMIN `Add Workflow` inline panel) and added workspace badges + optional workspace filter dropdowns in `InboxScreen`, `RequestsScreen`, and `SubmissionDetail`.
- 17:10 A11 UI sync (Person B on behalf of A): restored the original look on top of the workspace feature. AppFrame starts as the icon rail (top-bar panel icon opens the workspace tree); tab and breadcrumb label back to "Workflows"; Build opens on "New workflow" (single mode default) with a compact "One workflow / Whole workspace" .seg toggle instead of mode cards, original copy and "Build workflow"/"Publish workflow" labels; Workflows directory hides the empty Workspaces section and labels standalone as "Published" until a workspace exists; approval-count plurals fixed.
- 17:07 Audit UI (approved feature plan): added ADMIN Audit Log navigation, filters, cursor loading, expandable generated schema summaries, entity links, and restart/retention notices; preserved main UI sync defaults.
- 17:10 Audit validation: Vite production build passes; Chromium checks pass for ADMIN navigation, expandable four-workflow summaries, search/clear, Refresh, mobile panel width, student tab exclusion, and no page errors. Browser tooling installed only under /tmp, no app dependency changes.
- 17:10 A12 Build composer: moved the One workflow / Whole workspace choice into the prompt box as a chat-style pill picker (menu with hints, tick on the current choice, closes on pick, outside click or Escape); removed the separate toggle above the box. BuildScreen.jsx/.css only.
- 17:13 Audit follow-up: merged main build composer picker change, unified audit text/select/date controls at 44px with shared input colors/focus, and made stale-backend audit 404 actionable. Chromium verified equal field heights, desktop/mobile layout, and navigation; frontend build passes.
- 17:17 Admin sidebar icons: replaced duplicate file glyphs with a request-list icon for All Requests and a clock/history icon for Audit Log; both share the existing 16px stroke system. Frontend build passes.
- 18:30 A13 Signed-in view: Hero hides the headline, subtitle and buttons and App hides LandingSections for signed-in users (window only); the landing/login page is unchanged.
- 18:30 A13 Sidebar: removed the redundant toggle in the sidebar header; the top-bar panel button is the only toggle (aria-expanded, focus ring). Rail and sidebar are now one element animating 52px<->224px (280ms, cubic-bezier(0.77,0,0.175,1)) with labels fading through a 2px blur, the workspace tree folding, a shared spring hover highlight, staggered workflow rows, turning chevrons and an animated trigger icon; role tile now sits at the bottom in both states.
- 18:30 A13 Auth hand-off: new authTransition.js. Sign in/out exit (180ms) -> window FLIP-settles (480ms ease-out-expo) -> sidebar then panel arrive (base.css anim-side-in / anim-panel-in). The slow staged entrance now plays on first page load only; the hero copy returns quickly after sign out. Reduced motion: fades only.
- 18:55 A14 Hero: headline set in Instrument Serif Italic (Google Fonts link in index.html, --fp-font-display token), two explicit lines flush left with the logo, clamp(48px..76px) on 0.94 leading, last baseline aligned with the right column. Signed-out hero CTA is now a quiet "Learn more" button that scrolls to the How-it-works statement (#stmt-title, scroll-margin under the header); top-bar and footer Sign in unchanged.
- 19:20 A15 Build loader: added the thinking-orbs npm dependency (MIT, React 18 peer only; team please note per AGENTS.md). New ThinkingPill.jsx/.css (composing orb, dark theme, demo pill ported to plain CSS) replaces the spinner + text row in TracePanel and WorkspaceTracePanel; shimmer text and skeleton lines kept.
