# Campus FlowPilot

Describe a college process in plain English ("lab booking needs HOD approval if over 2 hours").
An AI agent turns it into a validated workflow with a real form, runs each submission through conditional approvals and status updates, and drafts the confirmation message.
Built for Neural Nexus (BMSCE ACM), Track 1, PS 03: Intelligent Workflow Automation Builder.

## Files

| File | What it is |
| --- | --- |
| `AGENTS.md` | Rules every coding agent follows (read first) |
| `CLAUDE.md` | Points Claude Code at AGENTS.md |
| `ARCHITECTURE.md` | Components, folder owners, API contracts, data models, agent tools |
| `DESIGN.md` | Screens, user flow, demo click path (fixed) + suggested style (optional) |
| `IMPLEMENTATION_PLAN.md` | Hour-by-hour plan, checkpoints, git flow, freeze, backup |
| `roles/A_FRONTEND.md` | Person A: React UI |
| `roles/B_BACKEND.md` | Person B: Express API, engine, store, deploy |
| `roles/C_AGENT.md` | Person C: Gemini agent, messages, mocks, integration, pitch |
| `mocks/*.json` | Example response for every endpoint and agent tool. Build against these first |
| `.env.example` | Every env variable, with comments |

## How each teammate starts

1. Clone the repo, then check out your branch: `role/frontend`, `role/backend` or `role/agent`. **Push only to your branch, never to `main`.** `main` changes only through checkpoint PRs. Log your decisions in your role file (AGENTS.md, the two rules).
2. Create a Gemini API key in **your own** Google project in AI Studio. Don't share one project: rate limits are per project.
3. Copy `.env.example` to `.env` and add your key. Never commit `.env`.
4. Open your role file in `roles/`, copy the "Prompt for your coding agent" block, and paste it into Claude Code, Cursor or whatever agent you use.
5. Run the Express API locally (`npm run dev:backend`) and sign in with a demo account below; `mocks/` documents every response shape.

## Run locally (after B's setup task)

```
npm run build      # installs backend + frontend, builds frontend
npm start          # http://localhost:3001
# dev: terminal 1 -> npm run dev:backend ; terminal 2 -> npm run dev:frontend (Vite on 5173, proxies /api)
```

Set `DEMO_ACCOUNTS_ENABLED=true` in `.env` (and on Render), or nobody can sign in. Use `USE_MOCK_AI=true` to run without Gemini (cached agent runs, template messages).

## Demo sign-in

Each row is one **shared** demo identity: everyone using the same login sees the same request history.

| Role | Login ID | Demo password |
|---|---|---|
| Student | `student.demo` | `Campus-Fern-27` |
| Faculty | `faculty.demo` | `Lecture-Maple-48` |
| HOD | `hod.demo` | `Dept-Cedar-63` |
| Principal | `principal.demo` | `Hall-Aster-85` |
| Admin | `admin.demo` | `Office-Birch-94` |

What each account sees after signing in:
- **Student**: Workflows (fill out any published form) and My Requests (status and timeline of their own requests).
- **Faculty, HOD, Principal**: Inbox (approve or reject the step assigned to their role), Workflows, My Requests.
- **Admin**: Build (only Admin creates workflows), Workflows, Inbox (every pending request, with its assigned role), All Requests (Admin can reject any pending or completed request).

### Walkthrough for judges (about 3 minutes)

1. **Admin creates a workflow.** Sign in as `admin.demo`. On **Build**, click the *Lab booking* sample, then **Build**. Watch the agent trace, then **Open form**. Log out.
2. **Student submits.** Sign in as `student.demo`. Open **Workflows**, pick the new workflow, fill the form with **hours = 1**, and **Submit**. The request now shows *Waiting for FACULTY* under **My Requests**. Log out.
3. **Assigned staff approves.** Sign in as `faculty.demo`. Open the request in **Inbox** and **Approve**. A receipt appears and the inbox refreshes; with 1 hour the HOD step is skipped, so the request is completed ("Booked"). Log out.
4. **Admin overturns the completed request.** Sign in as `admin.demo`. Open **All Requests**, select the request, click **Reject request**, add a comment, and confirm the overturn. Log out.
5. **Student sees the rejection and its history.** Sign in as `student.demo`. **My Requests** shows *Rejected by ADMIN*; the timeline still lists the faculty approval and completion, followed by the dated **Admin override**, and the message is now the rejection notice.

Hours over 2 add an HOD approval after Faculty. Admin can also reject while a request is still waiting for another role.

## Disclosures (required by the rules)

- Gemini API (Google) through the `@google/genai` SDK: workflow planning (function calling) and confirmation messages.
- Open-source libraries: React, Vite, Express. No pre-built project code. Everything else was written during the hackathon.
- Demo data (`mocks/seed.json`) is made up.

## Deployed demo

URL: _add after first deploy_
