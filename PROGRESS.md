# Progress and decisions

## 2026-12-05 — API foundation on role/agent

- Person C explicitly authorized implementing the API endpoints and creating necessary agent files, including backend files normally owned by B. This exception covers this API foundation; other ownership boundaries remain in place.
- Added the ten endpoints from ARCHITECTURE.md, in-memory seeded store, validator, approval engine, JSON error handling, and production static serving.
- Added root scripts and backend dependency setup. Frontend remains A's responsibility.
- Added C1 mock builder and template message exports to make the API runnable before live Gemini setup. Build responses identify themselves as `source: "mock"`; messages use `source: "fallback"`.
- C0 is pending: the local Gemini key/model and live SDK smoke test are still needed. C2–C6 live-agent work is not claimed complete. C1 was brought forward specifically to support the requested endpoints.
- No API contract or mock fixtures changed. The health endpoint follows the documented env flag; until live integration lands, the agent always uses mocks, so run with USE_MOCK_AI=true.
- Approval decisions are protected against concurrent processing of the same submission. Numeric input rejects non-finite values instead of storing invalid numbers.
- Agent updates record changes, decisions, progress, and verification here. All pushes go to the role branch. Person C reviews before integration into main.
- Verification: `npm --prefix backend test` passed all 6 tests covering all ten endpoints, unique saved workflow ids, independent mock copies, numeric conversion, Faculty → HOD completion, conditional skip, rejection, validator repair errors, malformed JSON, and 400/403/404/409 responses. Dependency installation completed with zero reported vulnerabilities. Live SDK calls and production frontend serving are not yet verified.
- Deployment and frontend build are pending A's frontend and B's Render setup.
