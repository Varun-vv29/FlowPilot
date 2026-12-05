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
5. Build against `mocks/` until the other parts are merged.

## Run locally (after B's setup task)

```
npm run build      # installs backend + frontend, builds frontend
npm start          # http://localhost:3001
# dev: terminal 1 -> npm run dev:backend ; terminal 2 -> npm run dev:frontend (Vite on 5173, proxies /api)
```

## Disclosures (required by the rules)

- Gemini API (Google) through the `@google/genai` SDK: workflow planning (function calling) and confirmation messages.
- Open-source libraries: React, Vite, Express. No pre-built project code. Everything else was written during the hackathon.
- Demo data (`mocks/seed.json`) is made up.

## Deployed demo

URL: _add after first deploy_
