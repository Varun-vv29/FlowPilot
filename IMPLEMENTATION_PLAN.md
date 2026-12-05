# Implementation plan (Neural Nexus, Sat 5 Dec 2026)

Hard times: **2:45 PM** deployed link tested · **3:00 PM** 1st submission (repo/demo check) · 4:00 PM shortlist · **5:50 PM** final submission · 6–8 PM pitch.

People: **A** = Frontend · **B** = Backend + deploy · **C** = Agent + integration + pitch.

## Timeline

| Time | A (Frontend) | B (Backend + deploy) | C (Agent + integration) |
| --- | --- | --- | --- |
| 09:40–10:00 | Clone, Gemini key in own project, `.env` | One-time setup (the only push to `main` by hand): push `main` with the starter files, create the 3 branches from it, add collaborators | Gemini key in own project; `try-gemini.js` hello call; check the SDK function-call shape |
| 10:00–10:30 | A1 Vite scaffold + proxy + mocks loader | B1 Express skeleton + `/api/health` + static serving; **B2 deploy skeleton to Render** | C1 `mockFallback.js` (the `agent/index.js` stub is already on `main`, so nobody waits) |
| 10:30–11:00 | A2 layout, tabs, role picker; A3 Build screen on mocks | B3 store + seed; B4 GET routes | C2 tools.js on a draft (offline unit test with tools mocks) |
| **11:00 CP1** | PRs merged to `main` (see Integration checkpoints); Render switches to `main` and redeploys. Check: deployed URL shows Build screen with sample chips from real `/api/samples`. | | |
| 11:00–12:30 | A4 trace animation; A5 Workflows list + detail + generated form; A6 Submission detail | B5 validate.js; B6 engine.js; B7 POST routes (submissions, decision, approvals) | C3 builder.js agent loop live with Gemini; C4 messages.js; C5 mock fallback + timeouts |
| **12:30 CP2** | PRs merged, redeploy. Check: real build via Gemini on the deployed URL; submit works; Faculty approve works. Set `GEMINI_API_KEY` (demo project) on Render. | | |
| 12:30–13:45 | A7 Inbox screen; A8 loading/error/empty states | B8 edge cases (400/403/404/409), `Number()` conversion, newest-first sorting | C6 prompt tuning on all 3 samples + 2 custom prompts; C7 end-to-end test as integrator |
| **13:45 CP3** | Full demo flow (DESIGN.md) on the deployed URL, twice: once live, once with `USE_MOCK_AI=true`. Write the bug list. | | |
| 13:45–14:30 | Fix UI bugs, polish | Fix API bugs; README "Run locally" check | Fix agent bugs; README disclosures + deployed URL |
| Lunch ~14:00 | Eat in shifts: A first, then B, then C (hacking continues) | | |
| **14:30** | **FEATURE FREEZE** (bug fixes only) | | |
| 14:30–14:45 | Final PRs merged to `main`, B redeploys, C runs the demo flow on the deployed URL | | |
| **15:00** | **1st submission**: repo link, README, deployed link | | |
| 15:00–16:00 | Record a 90 s backup demo video (screen recording) | Architecture diagram image for the README/slides | Pitch deck (6 slides) + speaker split |
| 16:00–17:20 | Stretch S1 (edit-by-chat UI) or polish | Stretch S1 route 11 `POST /api/workflows/:id/edit` (contract already in ARCHITECTURE.md) | Stretch S1 `editWorkflow` + `add_step.beforeStepId` (contract already in ARCHITECTURE.md) |
| **17:20** | **FINAL FREEZE**; PRs merged, redeploy, demo flow ×2 | | |
| **17:50** | **Final submission** | | |
| 17:55 | Open the deployed URL to wake Render; rehearse the pitch once | | |

## Integration checkpoints

Nobody pushes to `main` (AGENTS.md rule 1). At each CP (10 minutes max):
1. Everyone commits (code + their role file's decisions log) and pushes **their own branch**.
2. Everyone opens (or updates) a GitHub pull request from their branch into `main`. Keep one PR open per branch all day and reuse it.
3. C merges the PRs on GitHub in this order: `role/backend`, then `role/agent`, then `role/frontend`. Owners never overlap and each starter file is changed by one branch only, so there are no conflicts. C reads the three decision logs while merging.
4. Render auto-deploys from `main` after the merge.
5. C runs the check for that CP on the **deployed** URL.
6. Everyone runs `git pull origin main` on their own branch, then pushes their branch again.

## Deploy (B)

- Deploy a skeleton in the first hour, then redeploy at every checkpoint. For the skeleton (B2), point the Render service at `role/backend`. At CP1, switch it to `main` (Render → Settings → Branch) and change the build command from `npm --prefix backend install` to `npm run build`. From then on it auto-deploys on every merge. Never deploy for the first time near the deadline.
- Render → New → Web Service → repo → branch `role/backend` (until CP1, then `main`). Build command: `npm run build`. Start command: `npm start`. Instance: Free.
- Env on Render: `GEMINI_API_KEY` (from a 4th, demo-only Google project), `GEMINI_MODEL`, `USE_MOCK_AI=false`, `NODE_ENV=production`.
- The free tier sleeps after 15 min idle and takes 30–60 s to wake. Open the URL before every check and before the pitch.

## Git flow

- Branches: `role/frontend` (A), `role/backend` (B), `role/agent` (C). `main` = deployable and only changes through PRs merged at checkpoints. Never push to `main`.
- Commit every 20–30 min (judges check history). Message style: `feat(area): what`.
- Contracts are frozen and every endpoint is already decided (ARCHITECTURE.md). Anything unsettled → decide simply, log it in your role file, mention it at the next CP. Only C edits ARCHITECTURE.md/mocks, on `role/agent`.

## Demo backup plan

1. Live Gemini fails → set `USE_MOCK_AI=true` on Render (one env change, ~1 min redeploy) → identical demo from cached traces.
2. Render down → run locally (`npm run build && npm start`) on a laptop + mobile hotspot.
3. Everything down → play the 90 s backup video recorded at 15:00.
4. Seeded data (`mocks/seed.json`) means the Inbox and Workflows screens always have content.

## Stretch (only after the 3 PM submission works)

- S1 edit by chat: "also need principal approval if over 10,000" → agent edits the existing workflow; show the changed steps.
- S2 clarifying question: if the description names no approver, the agent asks one question before building.
- S3 timeline export as text (audit log).
