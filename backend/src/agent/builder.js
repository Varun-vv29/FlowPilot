import { createGemini, getGeminiModels, safeError } from './gemini.js';
import { builderSystemPrompt } from './prompts.js';
import { createDraft, toolDeclarations, runTool } from './tools.js';
import { pickMock, unchangedEdit } from './mockFallback.js';

async function runBuildAttempt(description, generate, budget, start, trace, original, instruction) {
  const record = (kind, title, detail, ok) => trace.push({
    i: trace.length + 1, kind, title, detail: structuredClone(detail), ok, ms: Date.now() - start,
  });
  try {
    const draft = original ? structuredClone({ name: original.name, fields: original.fields, steps: original.steps }) : createDraft();
    const text = original ? `Current workflow: ${JSON.stringify(draft)}\nChange: ${instruction}` : description;
    const contents = [{ role: 'user', parts: [{ text }] }];
    while (budget.remaining > 0) {
      budget.remaining--;
      const response = await generate({ contents, config: {
        systemInstruction: builderSystemPrompt,
        tools: [{ functionDeclarations: toolDeclarations }],
      } });
      const content = response.candidates?.[0]?.content;
      if (!content?.parts?.length) throw new Error('Gemini returned no content');
      // Preserve the entire model content, including opaque thought signatures.
      contents.push(content);
      const results = [];
      for (const part of content.parts) {
        if (part.text) record('plan', 'Plan', part.text, null);
        if (!part.functionCall) continue;
        const call = part.functionCall;
        const args = call.args ?? {};
        record('tool_call', call.name, args, null);
        // Edits create a new saved workflow but retain the original name by contract.
        const result = runTool(draft, call.name, original && call.name === 'publish_workflow'
          ? { ...args, name: original.name } : args);
        record('tool_result', call.name, result, result.ok);
        if (call.name === 'publish_workflow' && result.ok) {
          record('final', 'Workflow ready', `${draft.fields.length} fields, ${draft.steps.length} steps`, true);
          return { workflow: { ...draft, description }, trace, source: 'ai' };
        }
        results.push({ functionResponse: {
          name: call.name, ...(call.id ? { id: call.id } : {}), response: result,
        } });
      }
      contents.push({ role: 'user', parts: results.length ? results : [
        { text: 'Continue: use the tools until publish_workflow returns ok.' },
      ] });
    }
    throw new Error('Agent exhausted the shared model-turn budget');
  } catch (error) {
    throw error;
  }
}

// The optional generator (or list of generators) lets offline checks test single runs and model fallbacks.
export async function buildWorkflow(description, generateContent) {
  return runWorkflow(description, generateContent);
}

export async function editWorkflow(workflow, instruction, generateContent) {
  return runWorkflow(`${workflow.description}\n\nEdit: ${instruction}`, generateContent, workflow, instruction);
}

async function runWorkflow(description, generateContent, original, instruction) {
  const fallbackResult = () => original ? unchangedEdit(original, instruction) : pickMock(description);
  if (process.env.USE_MOCK_AI === 'true' || (!generateContent && !process.env.GEMINI_API_KEY)) return fallbackResult();
  const start = Date.now();
  const trace = [];
  try {
    const maxTurns = Number(process.env.AGENT_MAX_TURNS || 8);
    if (!Number.isInteger(maxTurns) || maxTurns < 1) throw new Error('AGENT_MAX_TURNS must be a positive integer');
    const budget = { remaining: maxTurns };
    const generators = Array.isArray(generateContent) ? generateContent
      : generateContent ? [generateContent]
      : getGeminiModels().map(model => createGemini(model).generateContent);
    if (!generators.length) throw new Error('Missing Gemini key or model');
    let lastError;
    for (const [index, generate] of generators.entries()) {
      if (budget.remaining === 0) break;
      if (index > 0) trace.push({
        i: trace.length + 1, kind: 'plan', title: 'Retry with fallback model',
        detail: 'The previous model attempt failed. Restarting with a fresh draft on the fallback model.',
        ok: null, ms: Date.now() - start,
      });
      try {
        return await runBuildAttempt(description, generate, budget, start, trace, original, instruction);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  } catch (error) {
    const fallback = fallbackResult();
    trace.push({
      i: trace.length + 1,
      kind: 'error',
      title: 'Live agent failed',
      detail: `Live agent failed: ${safeError(error)}, ${original ? 'showing the workflow unchanged' : 'showing cached run'}`,
      ok: false,
      ms: Date.now() - start,
    });
    return { ...fallback, trace };
  }
}
