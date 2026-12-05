# Rules for every coding agent

Read this file, then `ARCHITECTURE.md`, `DESIGN.md` and your role file in `roles/`. Build only your role's tasks, in order.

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
- **Follow the API contracts, data models and function signatures in ARCHITECTURE.md exactly.** Never change them silently. A change is agreed by the team first, then written into ARCHITECTURE.md and the matching `mocks/*.json` file, then coded.
- Field names in JSON are camelCase, except form field keys, which are snake_case (e.g. `student_name`).

## Env variables

- All config comes from `.env` (see `.env.example`). Never hard-code keys. **Never commit `.env`.**
- Add any new variable to `.env.example` with a one-line comment, and tell the team.

## Gemini keys and rate limits

- Each teammate uses a Gemini key from **their own Google project** while building. The deployed demo uses a **separate** project's key, set in Render's env settings.
- Rate limits apply per project, not per key, so sharing one project starves everyone.
- Keep prompts short. Use `USE_MOCK_AI=true` while working on the UI or engine, so you don't spend quota.

## Git

- Always push to your own role branch, never directly to `main`. Person C (the user) performs code reviews before integration.
- Always update the relevant agent instructions or `PROGRESS.md` with changes made, decisions made, verification results, and task progress. Never record secrets.

- One branch per role: `role/frontend`, `role/backend`, `role/agent`. Commit small and often with clear messages (`feat(engine): skip step when condition is false`).
- Integration into `main` requires Person C's review and follows the checkpoints in IMPLEMENTATION_PLAN.md. Pull `main` into your branch after each checkpoint.
- The judges check commit history: commit every 20–30 minutes.
