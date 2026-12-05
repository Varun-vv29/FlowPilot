# Role C: Agent / AI + Integration (Person C)

## Goal

Build the Gemini builder agent, which plans, calls tools, validates and fixes itself, then publishes. Also build the confirmation-message writer and a mock fallback so the demo never breaks. You also own integration (checkpoint checks, README, contract changes) and the pitch deck.

## You own

- `backend/src/agent/index.js`, `gemini.js`, `builder.js`, `tools.js`, `prompts.js`, `messages.js`, `mockFallback.js`
- `backend/scripts/try-gemini.js`, `backend/scripts/try-build.js`
- `mocks/**` (any change needs team agreement first)
- Root docs (`README.md`, `ARCHITECTURE.md`, `DESIGN.md`, `IMPLEMENTATION_PLAN.md`, `AGENTS.md`, `.env.example`): you edit them, but only after the team agrees
- `roles/C_AGENT.md`

Do not edit `backend/src/*.js` outside `agent/` (B), or `frontend/**` (A).

## Read first

`AGENTS.md`, `ARCHITECTURE.md` (the "Function contracts", "Validation rules" and "Agent" sections in particular), `mocks/build_lab_booking.json`, `mocks/tools/*.json`.

## Tasks (in order)

**C0. Gemini hello** (by 10:00)
- Create a key in your own Google project (AI Studio). In AI Studio's rate-limit page, check which Flash model your project has free quota for → set `GEMINI_MODEL`.
- `scripts/try-gemini.js`: one `generateContent` call plus one call with a dummy function declaration. Print `response.functionCalls`.
- Done when: you know the exact function-call shape your installed `@google/genai` returns (the docs now also show `client.interactions.create`; use whichever works).

**C1. `mockFallback.js`** (by 10:30)
- A working stub `agent/index.js` is already on `main`, so B is never blocked. Move its logic into `mockFallback.js`: `pickMock(description)` (whole-word keyword pick, deep copy, workflow without `id`/`createdAt`, `description` = the input, `source: 'mock'`), `unchangedEdit(workflow, instruction)` and `templateMessage(...)` (`source: 'fallback'`). Then make `index.js` call them.
- Done when: `node -e` calls to all three exports return the mock shapes, including `pickMock('hostel food complaint')`, which returns lab booking and not OD.

**C2. `tools.js`** (by 11:00 ← CP1)
- `createDraft()` → `{ name: '', fields: [], steps: [] }`.
- `toolDeclarations`: Gemini function declarations for the 6 tools in ARCHITECTURE.md, including `add_step`'s optional `beforeStepId` (`set_form_fields, add_step, update_step, remove_step, validate_workflow, publish_workflow`). Keep descriptions short and precise. Put the allowed values (ROLES, FIELD_TYPES, OPS) in `enum`s, imported from `../constants.js`. `when` is an optional object `{ field, op, value }`.
- `runTool(draft, name, args)` → mutates the draft and returns the output shape from `mocks/tools/<name>.json`. `validate_workflow` and `publish_workflow` call B's `validateWorkflow({ ...draft, name: draft.name || 'Untitled' })` (the stub `validate.js` on `main` already checks rules 4 and 8, so this works before B's real version is merged). Unknown tool → `{ ok: false, error: 'Unknown tool' }`.
- Done when: a small script replays the tool calls from `mocks/build_lab_booking.json` and gets the same results (including the validate failure, then the fix), and `mocks/tools/add_step_before.json` gives the same output.

**C3. `builder.js` agent loop** (by 12:00)
- `gemini.js`: create the client from `GEMINI_API_KEY`; a `withTimeout(promise, GEMINI_TIMEOUT_MS)` helper.
- Loop (max `AGENT_MAX_TURNS`): send `contents` with `systemInstruction` (from `prompts.js`) and `tools: [{ functionDeclarations: toolDeclarations }]`. Push the model's content back into `contents` **unchanged** (this keeps any thought signatures). Each text part → a `plan` trace item. Each function call → a `tool_call` item, `runTool`, then a `tool_result` item (`ok` from the result), then send all results back as `functionResponse` parts. No calls in a turn → send "Continue: use the tools until publish_workflow returns ok." Stop when `publish_workflow` returns ok → add a `final` item `"<n> fields, <m> steps"`.
- Every trace item gets `i` and `ms` (time since start). Return `{ workflow: { name, description, fields, steps }, trace, source: 'ai' }`.
- Any throw / timeout / max turns / not published → `pickMock(description)`, keeping the real trace items so far, plus one `error` item `"Live agent failed: <reason>, showing cached run"`.
- `scripts/try-build.js "<description>"` prints the trace and the final workflow.
- Done when: all 3 sample descriptions (`mocks/samples.json`) publish a valid workflow live in under 20 s, using 3–6 model calls.

**C4. `messages.js`** (by 12:20)
- `draftMessage({ workflow, submission, step, outcome })` (arguments exactly as in ARCHITECTURE.md → Locked details; `step` is the rejected approval step when `outcome` is `rejected`): one short Gemini call (no tools). Prompt: under 60 words, plain text, addressed to the requester by first name, uses only facts from the data, statusLabel, approver comments and `step.purpose`; no made-up details. On error or timeout → template.
- Done when: the lab booking's completed message reads like `mocks/message_draft.json`.

**C5. Wire + fallback switch** (by 12:30 ← CP2)
- `index.js` exports the real `buildWorkflow`, `editWorkflow` (until C8, it returns `unchangedEdit`) and `draftMessage`. If `USE_MOCK_AI === 'true'` or there's no key → mocks/templates directly.
- At CP2, run the checkpoint check on the deployed URL (IMPLEMENTATION_PLAN.md).
- Done when: the deployed app builds a live workflow, and flipping `USE_MOCK_AI` gives the cached run.

**C6. Prompt tuning** (by 13:30)
- `prompts.js` builder system prompt (start from this):
  > You turn a college process description into an approval workflow, using tools only. 1) Write a one-sentence plan. 2) Call set_form_fields with every field the requester fills: snake_case keys, correct types, and type number for any value a condition compares. 3) Call add_step for each step in order: approval steps (approverRole: FACULTY for teacher/lab in-charge/class advisor/faculty advisor, HOD for head of department, PRINCIPAL for principal/dean, ADMIN for office), optional status_update, and a final notify step to SUBMITTER. Use `when` for steps that only apply under a condition. 4) Call validate_workflow. Fix every error with update_step, add_step or remove_step, then validate again. 5) Call publish_workflow with a short title-case name. Don't invent steps that weren't described, except the final notify.
- Test the 3 samples + 2 of your own ("hostel late entry after 9 pm needs warden approval", "library book extension"). Keep the prompt short to save quota.
- Done when: 5/5 publish valid workflows; the trace reads well on screen.

**C7. Integration** (CP3 and after)
- Run the full DESIGN.md demo flow on the deployed URL at CP3 and after the final merge. Keep the bug list. Finalise the README (deployed URL, disclosures), on `role/agent`.
- At every checkpoint: merge the three PRs on GitHub (backend → agent → frontend) and read all three decision logs. A contract change is a last resort: write it in ARCHITECTURE.md + the mock on `role/agent`, log it, and it reaches everyone through the next CP merge.
- 15:00–16:00: **pitch deck**, 6 slides: hook + problem (stat: over 40% of workers spend a quarter of their week on manual tasks, Smartsheet) → solution → architecture (B's diagram) → live demo → impact + next steps → team. Use the judge Q&A table in the research doc.

**C8. Stretch S1: `editWorkflow`** (16:00–17:20)
- The same loop as `builder.js`, but the draft starts as a copy of the existing workflow's `{ name, fields, steps }`, and the user message is `Current workflow: <JSON>. Change: <instruction>`. Return `description` = `<old>

Edit: <instruction>`. Fallback → `unchangedEdit`.
- Done when: the instruction in `mocks/edit_event_permission.json` gives a 5-step workflow like its `response`.

## Mocks to use

- `mocks/build_*.json` = your fallback output and the target shape.
- `mocks/tools/*.json` = the exact input/output of each tool.
- `mocks/message_draft.json` = the `draftMessage` target.
- `mocks/edit_event_permission.json` = the `editWorkflow` / route 11 target.

## Hand-offs

Nothing blocks you: `constants.js` (final) and a stub `validate.js` are already on `main`.
- You give B: the real functions at CP2 (through your PR).
- You receive from B: the real `validateWorkflow` at the first CP after B5. Your code doesn't change, because the import path is the same.
- You give everyone: the checkpoint checks, final README, pitch deck.

## Honesty note for the demo

Don't force the agent to make mistakes. Live runs may validate first time; the cached lab-booking run shows a real repair recorded from the validator. If asked, say it is a cached run.

## Prompt for your coding agent

```
You are building the AI agent of Campus FlowPilot in a hackathon. Read AGENTS.md, ARCHITECTURE.md and roles/C_AGENT.md in this repo first, then mocks/build_lab_booking.json and mocks/tools/*.json.
Only create or edit files in backend/src/agent/, backend/scripts/ and roles/C_AGENT.md. Never edit B's files (backend/src/*.js outside agent/, package.json files), frontend/ or mocks/. The stub backend/src/agent/index.js is yours to replace.
Work only on the branch role/agent. Never commit to or push to main. Check with `git branch --show-current` before every commit.
Use the @google/genai SDK with native function calling and a simple hand-written loop (no LangChain or LangGraph). Plain JavaScript ES modules, simple and beginner-readable.
Follow the function contracts, tool shapes and fallback rules in ARCHITECTURE.md exactly. buildWorkflow, editWorkflow and draftMessage must never throw: on any error they fall back to mocks/templates.
Build tasks C0 to C6 from roles/C_AGENT.md in order. After each task, check its "Done when" line (run the scripts), append one line per decision or change to the "Decisions and changes log" at the bottom of roles/C_AGENT.md, tell me the result, and stop so I can commit (on role/agent) before you start the next one.
```

## Decisions and changes log

Append one line per decision or change, newest last: `HH:MM task: what and why`. Commit it with the code (AGENTS.md rule 2).

- Setup: the stub `agent/index.js` (returns mocks; exports `buildWorkflow`, `editWorkflow`, `draftMessage`) is on `main`; C1 is now `mockFallback.js`.
- Setup: the fallback keyword pick uses whole words only (`od` no longer matches "food"); no match → lab booking.
- Setup: build/edit return the workflow without `id`/`createdAt`; `description` = the user's text.
- Setup: `draftMessage` runs only for notify-to-SUBMITTER and rejections; on reject, `step` = the rejected approval step.
- Setup: removed the invented sentences ("carry your ID card...") from the mock messages, to match the C4 "no made-up details" rule.
- Setup: stretch S1 decided: `editWorkflow`, `add_step.beforeStepId`, mocks `edit_event_permission.json` and `tools/add_step_before.json`. S2 dropped. S3 frontend only.
- Setup: C merges the checkpoint PRs; nobody pushes to `main`.

- 10:21 Integration: merged B0/B1 via PR #1 (main 5ef9a79); adopted the team lead’s updated main tree in role/agent, superseding our earlier API implementation without rewriting branch history. B1 health smoke test passed. Contracts now lock route errors, whole-word fallback, id-free agent outputs, and editWorkflow/beforeStepId.
- 10:21 C0 complete: added backend/scripts/try-gemini.js; root .env loaded via fileURLToPath, configured timeout, credentials never printed. Live @google/genai 3.7.0 with gemini-3.5-flash-lite passed text generation and forced dummy function calling; response.functionCalls is an array of { name, args, id }, with args a parsed object. No model or key change needed. C1 is next; starter agent left unchanged.
- 10:23 C1 complete: extracted pickMock, unchangedEdit, and templateMessage into mockFallback.js; index.js delegates through the same three async exports. Preserved whole-word precedence, input descriptions, id-free drafts, recorded traces, and fallback sources.
- 10:23 C1 decision/checks: deep-copy edit drafts to prevent callers mutating the original; trim names and split whitespace for the existing first-name greeting. Offline assertions passed for eight keyword cases (including hostel food complaint), fixture shapes/traces, copy isolation, edits, messages, and async wrappers. Initial test guessed the OD title incorrectly; corrected the test to compare fixture names. No API calls or teammate dependencies.
- 10:26 C2 complete: added tools.js with createDraft, six Gemini declarations using shared enums, and runTool. Supports beforeStepId insertion, automatic renumbering, copied fields/steps, partial updates, null conditions, and validation/publish through B’s unchanged validateWorkflow import.
- 10:26 C2 decisions: allow incomplete steps so the validator can report repairable errors; default omitted add-step conditions to null; ignore caller IDs/control keys in step data; missing IDs return errors without mutation. Publish rejects empty names and returns ok only after validation. B’s current validator still checks only rules 4 and 8; full validation awaits B5.
- 10:26 C2 checks: all 9 lab trace calls and final draft matched fixtures; insertion/removal matched the event edit fixtures; verified missing-ID errors, copy isolation, condition clearing, unknown tools, and blocked publication. Offline only; no Gemini quota used. C3 is next.
- 10:30 C3 implementation: added gemini.js (configured SDK client, SDK timeout plus withTimeout, redacted errors), prompts.js, builder.js, and try-build.js CLI. Loop preserves original model contents/signatures, executes batched calls in order, echoes call IDs/results, continues text-only turns, and stops on successful publish. Index remains the C1 stub until C5.
- 10:30 C3 fallback: mock mode/missing key avoid calls; errors, timeouts, missing content and exhausted turns return cached workflow with preserved live trace plus one error item. Trace i/ms are sequential; CLI exits nonzero on live failure. Added offline regression script backend/scripts/test-builder.js; all checks passed, including repair, IDs/signatures, publication, timeout, redaction, and fallback.
- 10:30 C3 live checks: all three samples published with gemini-3.5-flash-lite under 20 seconds (initial lab 10.903s, OD 2.819s, event 5.747s; counted rerun 7.360s/7.138s/4.952s). Counted runs used 2 model calls each, below the planned 3–6 because Gemini batches tools; retained this quota-saving behavior since publish validates locally. Generated workflows passed independent assertions for all 8 contract rules; production validator still checks only rules 4/8 pending B5. Prompt/readability tuning remains C6.
- 10:35 C4 complete: added messages.js with one Gemini call and no tools, using requester/data, statusLabel, outcome, step purpose and actual approval decisions/comments. Prompt requests plain text under 60 words, first-name address, no invented facts, and treats supplied values as data. Uses the shared configured timeout and existing template on errors.
- 10:35 C4 decision: empty or 60+ word model output falls back to the template rather than being truncated. Mock mode and missing key skip Gemini. Added optional generator for offline checks; index.js wiring remains C5. No dependency on new B work; integration still needs B to supply the contracted current status and timeline.
- 10:35 C4 verification: test-messages.js passed completed/rejected input checks, one-call/no-tools behavior, no mutation, errors, timeout, empty/long output, mock mode and missing key. Live gemini-3.5-flash-lite returned a 35-word lab confirmation in 6.368s and a 25-word rejection in 4.409s, both grounded in supplied facts. C5 is next.
- 10:39 C5 wiring complete, deployed acceptance pending: index.js now delegates buildWorkflow/draftMessage to the live implementations unless USE_MOCK_AI=true or the key is absent; editWorkflow continues to return unchangedEdit until C8. Switch is read per call; no contract changes.
- 10:39 C5 local verification: builder/message regression scripts passed. Public exports passed mock mode, missing-key mode, live build (8.128s), live message, switching back to cached build/template, and unchanged edit. Local .env was not modified.
- 10:39 C5 dependency: fetched remotes; backend/main still have only B0/B1, no open PRs, README deployment URL remains blank, and GitHub lists no deployments. Cannot run CP2 on a deployed app yet. Need B's B5 validator, B6/B7 engine/routes, Render URL and demo-project env, plus A's CP2 UI for the browser flow. C5 is not fully accepted until the deployed live/mock checks pass; no deployment or main merge performed for this task.
- 11:05 Model fallback: benchmarked available Flash models and switched local .env to gemini-3.6-flash (primary) after gemini-3.8-flash/3.7-flash hit 503/504 timeouts. Updated gemini.js, builder.js, and messages.js to retry failed primary runs on gemini-3.5-flash-lite with a fresh draft/trace (keeping thought signatures isolated per model) before falling back to mockFallback.js. Kept fallback model constant in gemini.js to avoid unagreed .env.example changes; verified with offline tests and live primary/fallback-1 runs.
- 11:28 C compliance fixes: supersedes the hard-coded model/fresh displayed trace decisions above. GEMINI_FALLBACK_MODEL configures the optional secondary model; blank disables retry. Updated .env.example and ARCHITECTURE.md with the authorized model retry policy. AGENT_MAX_TURNS is shared across models and counts failed calls; exhausted primary budget goes directly to mocks.
- 11:28 C compliance checks: retain all attempt trace entries with continuous i/ms and a fallback restart plan item, while drafts/conversations remain isolated. Builder and message regression checks passed, including both partial traces, successful fallback trace retention, one-turn total budget, and fresh fallback history. B-owned files remain unchanged; B's reported engine/validator/error-handling issues are still outstanding.
- 11:53 C6 complete: tested all three samples plus explicit ADMIN hostel late-entry and FACULTY library-extension prompts against B's full validator in an isolated combined checkout; 5/5 published live valid workflows. Custom prompts specify supported roles rather than inventing a warden mapping. Tuned boundary wording, PM conversion, and edit insertion order after live tests exposed >=21, >9, and insertion before an existing approval. Targeted final retests passed arrival_hour >21 and the expected five-step event edit.
- 11:53 C6 limitation: model retries were frequent in this session; initial builds took 22.787s, 14.919s, 22.176s, 19.636s and 21.502s. The earlier under-20-second target is not consistently met under current model availability. Trace review shows fallback restarts and retained calls; semantic correctness still requires review for arbitrary descriptions.
- 11:53 C8 complete (user authorized remaining C work except C7): reused the builder loop with a fresh copy of the existing draft per attempt, current-workflow/change prompt, original name preservation, appended Edit description, and unchanged-workflow fallback. Wired public editWorkflow to live editing. Added test-editor.js: fixture edit, immutable original, id-free return, preserved fields/name, isolated retry, model failures, mock mode and absent key all pass. Live edit inserted HOD approval for expected_attendees >200 before status/notify and preserved the original.
- 11:53 Verification/handoff: all 78 B tests and builder/message/editor regression scripts pass together with B's fixed backend. The earlier B findings are resolved in origin/role/backend 6c190b0. No new CLI, B-file edits, merge or C7 work. B still needs stretch route 11 to expose editWorkflow over HTTP; A needs its edit UI. C5 deployed acceptance remains pending: Render health currently reports mockAi:true and main lacks the combined code. Need reviewed deployment plus demo key/model/fallback env before live deployed verification.
- 12:12 E2E CLI test runner: added zero-dependency backend/scripts/test-flow.js and backend/scripts/flow-scenarios.json so coding agents and humans can test the full API flow over HTTP (--suite, --auto, --json, --render, non-TTY fail-fast exit 2, inbox checks, dynamic autoData, conditional skips, and 400/403/409 assertions). Route 11 edits skip cleanly on 404 unless --require-edit is passed. Verified 7/7 suite runs against Render (mockAi:true) and 7/7 live runs + event_permission live run (source:ai) against an isolated combined role/agent + origin/role/backend server.
- 13:12 Agent quality fixes (audit 2-5): fixed messages.js to drop step.purpose when outcome is rejected (preventing false rejection-reason inference), prefer person-name fields over company/club/lab fields, and instruct natural role phrasing; updated tools.js to clarify step-type schemas and strip stray properties by step type and options on non-select fields; tuned prompts.js to preserve explicit select choices, mark descriptive fields optional, add student_name/email if underspecified, and avoid premise-conditions/multi-tier invention. All 78 backend tests, builder/message/editor regression tests, and live IT-helpdesk + rejection checks pass.
- 13:26 Split agent models (feat/split-agent-models): added optional GEMINI_MESSAGE_MODEL (default gemini-3.1-flash-lite in .env.example) and getMessageModels() in gemini.js so draftMessage uses the lightweight message model first (falling back to GEMINI_MODEL when blank, then GEMINI_FALLBACK_MODEL, then templateMessage) while buildWorkflow/editWorkflow keep GEMINI_MODEL -> GEMINI_FALLBACK_MODEL -> mockFallback. Documented in ARCHITECTURE.md and .env.example; verified with 78 backend tests, unit checks, and live E2E lab_booking flow (15s total, source: ai).
- 15:00 Contracts for login / role workspaces / Admin veto (agreed spec): ARCHITECTURE.md gains Authentication, Permissions, Admin veto and Concurrency sections; routes 7-10 updated (session role, `mine=true`, no `role` in route 9/10, `stepId` on decisions) and new route 12 `/veto`. Submission gains `submittedBy` (after `workflowName`); TimelineEntry gains type `override`. `VITE_USE_MOCKS` retired (fixture mode would bypass sign-in): `.env.example` replaces it with `DEMO_ACCOUNTS_ENABLED=true`.
- 15:00 Mocks: every Submission (seed + responses) has `submittedBy: "student.demo"`; new `auth_login.json`, `veto_response.json` (ADMIN overturns completed sub_1002, generated by the real engine); `errors.json` drops `400_approvals_role`, adds the auth/inbox/build/veto/stepId/stale/conflict strings.
- 15:00 messages.js: `override` entries count as decisions in the message facts, so a veto notice doesn't read as if the earlier approvals still stand. CLI `test-flow.js` signs in per role (ADMIN builds, STUDENT submits, reviewers decide with `stepId`), supports `{ "veto": true }` decisions; scenarios now expect 404 for a wrong-role/after-completion decision and add veto-while-pending and overturn-completed runs. Suite 9/9 with mock AI. README: Demo sign-in table + judge walkthrough.
- 15:16 README: replaced team and project-process material with a product guide, example workflows, local run, free Render setup, and the live URL. Described the role picker accurately because account login and Admin authorization are not in this branch; the deployed root currently returns 404 and needs Render production settings/build checked.
- 15:30 Merge README product guide with Demo sign-in, judge walkthrough, role-based workspace docs, and `DEMO_ACCOUNTS_ENABLED=true` Render instructions.
- 16:10 Workspace generation contracts: documented `Workspace`, `WorkspaceSummary`, `WorkspaceDraft`, `workspaceId` on `Workflow`, virtual `standalone` grouping, and endpoints 13–20 in `ARCHITECTURE.md` (preserving existing standalone workflow/submission shapes so seed mock equality stays intact). Added `mocks/workspace_samples.json`, `mocks/workspace_college_fest.json`, `mocks/workspace_academic_ops.json`, workspace error codes in `mocks/errors.json`, and `WORKSPACE_BUILD_CONCURRENCY=2` in `.env.example`.
- 16:15 Workspace planning & orchestration agent: added `backend/src/agent/planner.js` (Gemini structured JSON planner with `GEMINI_MODEL` -> `GEMINI_FALLBACK_MODEL` retry, 6-workflow cap with explicit omitted-process warnings, single-process detection, duplicate-name normalization, unsupported-role warnings), `backend/src/agent/workspace.js` (bounded concurrency pool, real chronological workspace + per-workflow trace retention, per-workflow retry & workspace addition generation), strict `allowMockFallback: false` option on `builder.js`, and honest mock fallback in `mockFallback.js` (returns `MOCK_UNSUPPORTED_PROMPT` limitation on unknown custom prompts instead of substituting unrelated cached workflows). Verified with `test-builder.js`, `test-editor.js`, `test-messages.js`, `test-workspace-agent.js`, and live `try-workspace.js`.
- 16:50 E2E workspace acceptance suite: added `backend/scripts/test-workspace-e2e.js` verifying College Fest Management end-to-end (4 workflows, conditional `budget > 10000` PRINCIPAL and `hours > 4` HOD triggers & skips, duplicate publish `409`, privacy-scoped stats, `Add Workflow`, single-workflow mode, seeded workflows, and `403` guards) in both `--mock` and `--live` Gemini modes.

- 17:07 Audit integration (approved feature plan): documented additive audit contracts and no-database retention, deterministic artifact summaries with no extra Gemini calls; implementation spans A/B/C ownership on user-requested feat/ai-workspace-generation branch after fast-forward to main 1662369.
- 17:10 Audit validation: documented no backfill, no durable storage, no extra model call; verified feature against main 1662369. Build emits the existing-size-class Vite chunk warning (>500 kB); bundle splitting is outside this feature.
