import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { buildWorkflow } from '../src/agent/builder.js';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
const description = process.argv.slice(2).join(' ').trim();
if (!description) {
  console.error('Usage: node backend/scripts/try-build.js "<description>"');
  process.exitCode = 1;
} else {
  const start = Date.now();
  const result = await buildWorkflow(description);
  console.log(JSON.stringify(result, null, 2));
  console.log(`Source: ${result.source}; elapsed: ${Date.now() - start} ms`);
  // A failed live run must not look like a successful smoke test merely because fallback worked.
  if (result.trace.some(item => item.kind === 'error')) process.exitCode = 1;
}
