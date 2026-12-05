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

**C1. Stub `agent/index.js`** (push by 10:20; B and A depend on it)
- Export `buildWorkflow(description)` → `mockFallback.pickMock(description)`; export `draftMessage(...)` → `mockFallback.templateMessage(...)`. Both async and never throw.
- `mockFallback.js`: keyword pick (ARCHITECTURE.md → Fallback), deep copy, `source: 'mock'`; template message, `source: 'fallback'`.
- Done when: B's build route returns the lab booking mock through your stub.

**C2. `tools.js`** (by 11:00 ← CP1)
- `createDraft()` → `{ name: '', fields: [], steps: [] }`.
- `toolDeclarations`: Gemini function declarations for the 6 tools in ARCHITECTURE.md (`set_form_fields, add_step, update_step, remove_step, validate_workflow, publish_workflow`). Keep descriptions short and precise. Put the allowed values (ROLES, FIELD_TYPES, OPS) in `enum`s, imported from `../constants.js`. `when` is an optional object `{ field, op, value }`.
- `runTool(draft, name, args)` → mutates the draft and returns the output shape from `mocks/tools/<name>.json`. `validate_workflow` and `publish_workflow` call B's `validateWorkflow({ ...draft, name: draft.name || 'Untitled' })` (until B5 lands, use a 3-line temporary check). Unknown tool → `{ ok: false, error: 'Unknown tool' }`.
- Done when: a small script replays the tool calls from `mocks/build_lab_booking.json` and gets the same results (including the validate failure, then the fix).

**C3. `builder.js` agent loop** (by 12:00)
- `gemini.js`: create the client from `GEMINI_API_KEY`; a `withTimeout(promise, GEMINI_TIMEOUT_MS)` helper.
- Loop (max `AGENT_MAX_TURNS`): send `contents` with `systemInstruction` (from `prompts.js`) and `tools: [{ functionDeclarations: toolDeclarations }]`. Push the model's content back into `contents` **unchanged** (this keeps any thought signatures). Each text part → a `plan` trace item. Each function call → a `tool_call` item, `runTool`, then a `tool_result` item (`ok` from the result), then send all results back as `functionResponse` parts. No calls in a turn → send "Continue: use the tools until publish_workflow returns ok." Stop when `publish_workflow` returns ok → add a `final` item `"<n> fields, <m> steps"`.
- Every trace item gets `i` and `ms` (time since start). Return `{ workflow: { name, description, fields, steps }, trace, source: 'ai' }`.
- Any throw / timeout / max turns / not published → `pickMock(description)`, keeping the real trace items so far, plus one `error` item `"Live agent failed: <reason>, showing cached run"`.
- `scripts/try-build.js "<description>"` prints the trace and the final workflow.
- Done when: all 3 sample descriptions (`mocks/samples.json`) publish a valid workflow live in under 20 s, using 3–6 model calls.

**C4. `messages.js`** (by 12:20)
- `draftMessage({ workflow, submission, step, outcome })`: one short Gemini call (no tools). Prompt: under 60 words, plain text, addressed to the requester by first name, uses only facts from the data, statusLabel, approver comments and `step.purpose`; no made-up details. On error or timeout → template.
- Done when: the lab booking's completed message reads like `mocks/message_draft.json`.

**C5. Wire + fallback switch** (by 12:30 ← CP2)
- `index.js` exports the real functions. If `USE_MOCK_AI === 'true'` or there's no key → mocks/templates directly.
- At CP2, run the checkpoint check on the deployed URL (IMPLEMENTATION_PLAN.md).
- Done when: the deployed app builds a live workflow, and flipping `USE_MOCK_AI` gives the cached run.

**C6. Prompt tuning** (by 13:30)
- `prompts.js` builder system prompt (start from this):
  > You turn a college process description into an approval workflow, using tools only. 1) Write a one-sentence plan. 2) Call set_form_fields with every field the requester fills: snake_case keys, correct types, and type number for any value a condition compares. 3) Call add_step for each step in order: approval steps (approverRole: FACULTY for teacher/lab in-charge/class advisor/faculty advisor, HOD for head of department, PRINCIPAL for principal/dean, ADMIN for office), optional status_update, and a final notify step to SUBMITTER. Use `when` for steps that only apply under a condition. 4) Call validate_workflow. Fix every error with update_step, add_step or remove_step, then validate again. 5) Call publish_workflow with a short title-case name. Don't invent steps that weren't described, except the final notify.
- Test the 3 samples + 2 of your own ("hostel late entry after 9 pm needs warden approval", "library book extension"). Keep the prompt short to save quota.
- Done when: 5/5 publish valid workflows; the trace reads well on screen.

**C7. Integration** (CP3 and after)
- Run the full DESIGN.md demo flow on the deployed URL at CP3 and after the final merge. Keep the bug list. Finalise the README (deployed URL, disclosures). Make any contract changes (ARCHITECTURE.md + mock first).
- 15:00–16:00: **pitch deck**, 6 slides: hook + problem (stat: over 40% of workers spend a quarter of their week on manual tasks, Smartsheet) → solution → architecture (B's diagram) → live demo → impact + next steps → team. Use the judge Q&A table in the research doc.

## Mocks to use

- `mocks/build_*.json` = your fallback output and the target shape.
- `mocks/tools/*.json` = the exact input/output of each tool.
- `mocks/message_draft.json` = the `draftMessage` target.

## Hand-offs

- You give B: the `agent/index.js` stub by 10:20, real functions at CP2.
- You receive from B: `validateWorkflow` (~11:30) and `constants.js` (~10:45).
- You give everyone: the checkpoint checks, final README, pitch deck.

## Honesty note for the demo

Don't force the agent to make mistakes. Live runs may validate first time; the cached lab-booking run shows a real repair recorded from the validator. If asked, say it is a cached run.

## Prompt for your coding agent

```
You are building the AI agent of Campus FlowPilot in a hackathon. Read AGENTS.md, ARCHITECTURE.md and roles/C_AGENT.md in this repo first, then mocks/build_lab_booking.json and mocks/tools/*.json.
Only create or edit files in backend/src/agent/ and backend/scripts/. Never edit B's files (backend/src/*.js outside agent/), frontend/ or mocks/.
Use the @google/genai SDK with native function calling and a simple hand-written loop (no LangChain or LangGraph). Plain JavaScript ES modules, simple and beginner-readable.
Follow the function contracts, tool shapes and fallback rules in ARCHITECTURE.md exactly. buildWorkflow and draftMessage must never throw: on any error they fall back to mocks/templates.
Build tasks C0 to C6 from roles/C_AGENT.md in order. After each task, check its "Done when" line (run the scripts), tell me the result, and stop so I can commit before you start the next one.
```

## Current implementation progress

See `../PROGRESS.md` for changes, decisions, checks, and outstanding tasks. Person C authorized implementing the API foundation in backend-owned files for this work. The C1 mock exports support those endpoints; C0 and live agent tasks remain pending. Push only to `role/agent`; Person C reviews before integration into `main`.
