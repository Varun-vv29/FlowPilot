import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { generateWorkspace } from '../src/agent/index.js';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

const args = process.argv.slice(2);
const modeIdx = args.indexOf('--mode');
let mode = 'multi';
if (modeIdx !== -1) {
  mode = args[modeIdx + 1] || 'multi';
  args.splice(modeIdx, 2);
}

let prompt = args.join(' ').trim();
if (!prompt) {
  const samples = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../mocks/workspace_samples.json', import.meta.url)), 'utf8'));
  prompt = samples.samples[0].description;
}

const start = Date.now();
const result = await generateWorkspace({ prompt, mode });
console.log(JSON.stringify({
  ok: result.ok,
  source: result.source,
  elapsedMs: Date.now() - start,
  error: result.error || null,
  draft: result.draft
    ? {
        name: result.draft.name,
        description: result.draft.description,
        mode: result.draft.mode,
        singleProcessDetected: result.draft.singleProcessDetected,
        limitExceeded: result.draft.limitExceeded,
        omittedProcesses: result.draft.omittedProcesses,
        warnings: result.draft.warnings,
        hasFailures: result.draft.hasFailures,
        workflows: result.draft.workflows.map(w => ({
          tempId: w.tempId,
          name: w.name,
          status: w.status,
          source: w.source,
          error: w.error,
          fields: w.workflow?.fields?.map(f => `${f.key}:${f.type}${f.required ? '*' : ''}`),
          steps: w.workflow?.steps?.map(s => `${s.id}[${s.type}:${s.approverRole || s.status || s.to}${s.when ? ` if ${s.when.field}${s.when.op}${s.when.value}` : ''}]`),
        })),
        traceCount: result.draft.trace?.length,
      }
    : null,
}, null, 2));
if (!result.ok || result.draft?.hasFailures) process.exitCode = 1;
