import { createGemini, getGeminiModels, safeError } from './gemini.js';
import { builderSystemPrompt } from './prompts.js';
import { createDraft, toolDeclarations, runTool } from './tools.js';
import { pickMock } from './mockFallback.js';

async function runBuildAttempt(description, generate, maxTurns, start) {
  const trace = [];
  const record = (kind, title, detail, ok) => trace.push({
    i: trace.length + 1, kind, title, detail: structuredClone(detail), ok, ms: Date.now() - start,
  });
  try {
    const draft = createDraft();
    const contents = [{ role: 'user', parts: [{ text: description }] }];
    for (let turn = 0; turn < maxTurns; turn++) {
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
        const result = runTool(draft, call.name, args);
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
    throw new Error(`Agent did not publish within ${maxTurns} turns`);
  } catch (error) {
    error.attemptTrace = trace;
    throw error;
  }
}

// The optional generator (or list of generators) lets offline checks test single runs and model fallbacks.
export async function buildWorkflow(description, generateContent) {
  if (process.env.USE_MOCK_AI === 'true' || (!generateContent && !process.env.GEMINI_API_KEY)) return pickMock(description);
  const start = Date.now();
  let lastTrace = [];
  try {
    const maxTurns = Number(process.env.AGENT_MAX_TURNS || 8);
    if (!Number.isInteger(maxTurns) || maxTurns < 1) throw new Error('AGENT_MAX_TURNS must be a positive integer');
    const generators = Array.isArray(generateContent) ? generateContent
      : generateContent ? [generateContent]
      : getGeminiModels().map(model => createGemini(model).generateContent);
    if (!generators.length) throw new Error('Missing Gemini key or model');
    let lastError;
    for (const generate of generators) {
      try {
        return await runBuildAttempt(description, generate, maxTurns, start);
      } catch (error) {
        lastError = error;
        if (error.attemptTrace?.length) lastTrace = error.attemptTrace;
      }
    }
    throw lastError;
  } catch (error) {
    const fallback = pickMock(description);
    lastTrace.push({
      i: lastTrace.length + 1,
      kind: 'error',
      title: 'Live agent failed',
      detail: `Live agent failed: ${safeError(error)}, showing cached run`,
      ok: false,
      ms: Date.now() - start,
    });
    return { ...fallback, trace: lastTrace };
  }
}
