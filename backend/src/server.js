// Express server: the API at /api, plus the built frontend in production. Owner: B.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import express from 'express';

// Load the root .env before anything reads process.env.
// fileURLToPath (not URL.pathname) so the path also works on Windows.
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

// Imported after dotenv, so routes see the env values
const { default: routes } = await import('./routes.js');

const app = express();
const PORT = process.env.PORT || 3001;

// Render terminates HTTPS in front of the app: trust its X-Forwarded-Proto so req.secure is true
// there, which marks the session cookie Secure (auth.js)
app.set('trust proxy', 1);
const distDir = fileURLToPath(new URL('../../frontend/dist', import.meta.url));
const indexHtml = path.join(distDir, 'index.html');

// routes.js parses JSON and answers every /api request itself (unknown paths → 404, errors → JSON)
app.use('/api', routes);

// In production, serve the built frontend. Any other GET gets index.html (the app has no router).
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(distDir));
  app.get('*', (req, res) => {
    // Before the frontend is merged there is no build yet: answer with plain text instead of crashing
    if (fs.existsSync(indexHtml)) {
      res.sendFile(indexHtml);
    } else {
      res.type('text').send('FlowPilot API is running');
    }
  });
}

app.listen(PORT, () => {
  console.log(`FlowPilot server on http://localhost:${PORT} (${process.env.NODE_ENV || 'development'})`);
  if (process.env.DEMO_ACCOUNTS_ENABLED !== 'true') {
    console.warn('DEMO_ACCOUNTS_ENABLED is not "true": no account can sign in (see .env.example)');
  }
});
