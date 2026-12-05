# Design

## Part 1: Fixed (everyone builds to this)

### Layout

A single page with a top bar and a tab state (no router).

- **Top bar:** "FlowPilot" logo text on the left. Tabs: **Build** | **Workflows** | **Inbox**. **Role picker** on the right: `STUDENT`, `FACULTY`, `HOD`, `PRINCIPAL`, `ADMIN` (default `STUDENT`).
- The Inbox tab is disabled while the role is `STUDENT`.
- The current role is kept in React state only (no login).

### Screen 1: Build (`tab = build`)

| Area | Shows | Data |
| --- | --- | --- |
| Left: prompt panel | Textarea (placeholder: "Describe your process..."), 3 sample chips, **Build workflow** button | `GET /api/samples` → `samples[].label`; clicking a chip fills the textarea with `description` |
| Right: Agent trace panel | Vertical list of trace items, revealed one by one | `POST /api/workflows/build` → `trace` |
| Below (after build): Workflow preview | Name, field list (label + type + required star), step cards in order, **Open form** button | `workflow` from the build response |

Trace item rendering (the "agent steps live" view):
- `plan`: speech-bubble style row, text = `detail`.
- `tool_call`: monospace pill with `title` (e.g. `add_step`) + a short args summary. Click to expand the full JSON of `detail`.
- `tool_result`: indented under its call. Green tick if `ok: true`; **red cross, with the error messages listed, if `ok: false`** (this is the wow moment, so make it obvious).
- `final`: highlighted row "Workflow ready: 7 fields, 4 steps".
- Reveal: show one item every 350 ms after the response arrives (client-side animation). Show a "cached" badge if `source = "mock"`; keep it small.

Step card: icon by type (approval / status / notify), `label`, a detail line (`Approver: HOD` / `Status: Booked` / `Notify: SUBMITTER`), and a **condition badge** if `when` is set: `only if hours > 2`.

States: loading = button disabled + "Agent is building..." + a pulsing placeholder in the trace panel. Error = red banner with `error` text + a "Try a sample" hint. Empty trace panel = "The agent's steps will appear here."

### Screen 2: Workflows (`tab = workflows`)

- **List view:** cards from `GET /api/workflows` (name, description cut to 2 lines, "7 fields · 4 steps"). Click a card → detail view.
- **Detail view** (`GET /api/workflows/:id`), in two columns:
  - Left: step cards (same component as Build).
  - Right: **Generated form**. One input per field, by `type`: text/email → input, number → number input, date → date input, select → dropdown of `options`, textarea → textarea. Required star. **Submit** button.
  - Below: "Submissions for this workflow": list from `GET /api/submissions?workflowId=` (status pill, first field value, time). Click → Submission detail.
- Submit → `POST /api/workflows/:id/submissions` → open **Submission detail** for the returned submission. On a 400, highlight the `fields` returned.

### Submission detail (a panel, opened from the Workflows or Inbox screens)

- Header: workflow name, **status pill** (`pending_approval` amber, `completed` green, `rejected` red) showing `statusLabel`.
- Submitted data: key/label → value table (use the workflow's field labels).
- **Timeline:** one row per `timeline` entry: result icon (waiting = clock, approved = tick, rejected = cross, skipped = grey dash, done = dot), `label`, `by` + `comment` if present, time from `at` (HH:MM).
- **AI message card** (when `message` is not null): the text, with a small label "Drafted by Gemini" if `source = ai`, else "Template".
- **Refresh** button (re-fetches `GET /api/submissions/:id`).

### Screen 3: Inbox (`tab = inbox`, role ≠ STUDENT)

- List from `GET /api/approvals?role=<role>`: workflow name, first 3 data values, waiting step label, time.
- Each row expands into: the full data table, a comment input, and **Approve** / **Reject** buttons → `POST /api/submissions/:id/decision` → show the returned submission's detail. The row then leaves the list (re-fetch).
- Empty state: "Nothing waiting for <ROLE>."

### Global states

- Every fetch shows a loading state on its own area. Every error shows the `error` string from the response.
- Numbers in data display as-is; dates as `9 Dec 2026`.

### Demo flow (click by click, ~2 minutes)

1. Open the deployed URL (role = STUDENT, tab = Build).
2. Click the chip **Lab booking** → the textarea fills → click **Build workflow**.
3. Watch the trace: plan → set_form_fields → 4× add_step → validate_workflow **fails (no approver for the HOD step)** → update_step → validate OK → publish → "Workflow ready".
4. Workflow preview shows 4 step cards; the HOD card has the badge "only if hours > 2". Click **Open form**.
5. Fill the form: name, USN, email, AI/ML Lab, a date, **hours = 3**, purpose → **Submit**.
6. Submission detail: status "Waiting for FACULTY"; the timeline shows a waiting clock.
7. Role picker → **FACULTY** → Inbox → expand the request → comment "Slot is free" → **Approve**. Status becomes "Waiting for HOD" (the condition fired).
8. Role picker → **HOD** → Inbox → **Approve** with "OK for project". Status becomes **Booked**; the timeline is complete; the AI message card appears.
9. (Wow, optional) Ask a judge for their own process, type it, and build live.

## Part 2: Suggested style (optional; the frontend owner decides)

Change any of this freely without asking. No other role may depend on it.

- Vibe: clean, calm "control room": light background, one strong accent, the trace panel looking like a terminal log.
- Palette: background `#F7F7F5`, surface `#FFFFFF`, text `#1B1F24`, muted `#6B7280`, accent `#4F46E5` (indigo), success `#16A34A`, warning `#D97706`, danger `#DC2626`, trace panel background `#0F172A` with text `#E2E8F0`.
- Fonts: Inter (UI), JetBrains Mono (trace + JSON), from Google Fonts.
- Spacing: 8 px grid; cards with 12 px radius, 1 px border `#E5E7EB`, no heavy shadows.
- Motion: trace items fade + slide 6 px up on reveal; the status pill animates its colour change.

## Current extension: Admin audit log

The authenticated ADMIN navigation adds **Audit Log** to the current icon rail/tab layout. It uses the existing dark panel, controls, and responsive styles. The screen has category/outcome/account/workspace/date/search filters, Refresh, and cursor-based Load more. Rows show actor, action, outcome, and time; expandable details show generated schemas or committed event metadata and links to saved entities. Unpublished generation is explicitly labelled. Loading, empty, retry, session expiry, and restart/retention states are visible. The earlier role-picker description above is historical; authentication and permissions follow ARCHITECTURE.md.
