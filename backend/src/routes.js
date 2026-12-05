// All API routes, mounted at /api by server.js. Owner: B.
import express from 'express';

const router = express.Router();

// True when the agent will use mocks instead of Gemini (no key, or mock mode switched on)
function isMockAi() {
  return process.env.USE_MOCK_AI === 'true' || !process.env.GEMINI_API_KEY;
}

// Route 1: health check
router.get('/health', (req, res) => {
  res.json({ ok: true, mockAi: isMockAi() });
});

export default router;
