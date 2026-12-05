# Rules for every coding agent

Read this file, then `ARCHITECTURE.md`, `DESIGN.md` and your role file in `roles/`. Build only your role's tasks, in order. The two rules under "Two rules every person and every coding agent must follow" are not optional.

## Stack (fixed)

- Node 20+, npm. ES modules everywhere (`"type": "module"`).
- Backend: Express 4, `@google/genai` (latest), `dotenv`. No database: in-memory store seeded from `mocks/seed.json`.
- Frontend: React 18 + Vite 5, plain CSS, `fetch`. No router library, no UI kit, no state library.
- One deploy: Express serves the API at `/api/*` and the built frontend (`frontend/dist`) at `/`. Host: Render free web service.

## Folder structure

```
/                    README, AGENTS, CLAUDE, ARCHITECTURE, DESIGN, IMPLEMENTATION_PLAN, .env.example, package.json (root scripts)
/frontend/           Person A
/backend/src/        Person B (server, routes, store, engine, validate, constants)
/backend/src/agent/  Person C (Gemini agent + messages + mock fallback)
/backend/scripts/    Person C (CLI test scripts)
/mocks/              Person C keeps it, but the whole team must agree on any change
/roles/              each person's own file
```

## Code style

- Simple, readable, beginner-friendly JavaScript. Short functions, clear names, a comment above anything non-obvious.
- No TypeScript, no classes unless needed, no extra libraries beyond the stack above without asking the team.
- Build only what the task asks for. No extra features, no refactors of other people's files.
- Handle errors: every route returns JSON `{ "error": "..." }` with the right status code; the frontend shows a readable error.

## Ownership and contracts

- **Only edit files you own** (see the owner table in ARCHITECTURE.md). Need a change in someone else's file? Tell them.
- **Follow the API contracts, data models and function signatures in ARCHITECTURE.md exactly.** Every endpoint, error string, id format and edge case is already decided there ("Exact route behaviour", "Locked details"), so nobody needs to sync before building. If something is truly not covered, pick the simplest option that keeps every response matching its mock, and log it (rule 2 below).
- Contracts are frozen. Don't change them. If a change is unavoidable, log it in your role file and raise it at the next checkpoint. Only C then edits ARCHITECTURE.md and the mock, on `role/agent`.
- The starter files on `main` (ARCHITECTURE.md → "Starter files on main") exist so each person can run their part alone. Replace a stub only if you own it.
- Field names in JSON are camelCase, except form field keys, which are snake_case (e.g. `student_name`).

## Env variables

- All config comes from `.env` (see `.env.example`). Never hard-code keys. **Never commit `.env`.**
- Add any new variable to `.env.example` with a one-line comment, and tell the team.

## Gemini keys and rate limits

- Each teammate uses a Gemini key from **their own Google project** while building. The deployed demo uses a **separate** project's key, set in Render's env settings.
- Rate limits apply per project, not per key, so sharing one project starves everyone.
- Keep prompts short. Use `USE_MOCK_AI=true` while working on the UI or engine, so you don't spend quota.

## Two rules every person and every coding agent must follow

1. **Push only to your own branch, never to `main`.** A → `role/frontend`, B → `role/backend`, C → `role/agent`. Never run `git push origin main`, never commit on `main`, never force-push. Code reaches `main` only through a pull request from your branch at a checkpoint (IMPLEMENTATION_PLAN.md → Integration checkpoints). Before committing, check with `git branch --show-current`.
2. **Log every decision and change in your own role file.** After each task, append to the "Decisions and changes log" at the bottom of your file in `roles/` (A → `A_FRONTEND.md`, B → `B_BACKEND.md`, C → `C_AGENT.md`): what you built, any choice the docs didn't settle, anything you did differently from the docs, and anything a teammate must know. One line each, with the time: `11:20 B5: validate also rejects duplicate step ids (rule 3)`. Commit the log with the code it describes.

## Git

- One branch per role: `role/frontend`, `role/backend`, `role/agent`. Commit small and often with clear messages (`feat(engine): skip step when condition is false`).
- You may pull `main` into your branch at any time (`git pull origin main`), and you must after each checkpoint. That is the only way `main` touches your branch.
- The judges check commit history: commit every 20–30 minutes.
