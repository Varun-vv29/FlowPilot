// C0: live SDK smoke test. Run from any directory; never print credentials.
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import dotenv from 'dotenv';
import { GoogleGenAI, Type, FunctionCallingConfigMode } from '@google/genai';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

async function main() {
  const { GEMINI_API_KEY: apiKey, GEMINI_MODEL: model } = process.env;
  if (!apiKey || !model) throw new Error('Set GEMINI_API_KEY and GEMINI_MODEL in the root .env');
  if (process.env.USE_MOCK_AI === 'true') throw new Error('Set USE_MOCK_AI=false for this live C0 test');
  const timeout = Number(process.env.GEMINI_TIMEOUT_MS || 20000);
  if (!Number.isFinite(timeout) || timeout <= 0) throw new Error('GEMINI_TIMEOUT_MS must be positive');
  const sdk = JSON.parse(readFileSync(new URL('../node_modules/@google/genai/package.json', import.meta.url), 'utf8'));
  console.log(`SDK: @google/genai ${sdk.version}; model: ${model}`);
  const client = new GoogleGenAI({ apiKey, httpOptions: { timeout } });
  const hello = await client.models.generateContent({ model, contents: 'Say hello in one short sentence.' });
  if (!hello.text?.trim()) throw new Error('Hello call returned no text');
  console.log('Text:', hello.text);
  const response = await client.models.generateContent({
    model,
    contents: 'Call say_hello with name FlowPilot.',
    config: {
      tools: [{ functionDeclarations: [{ name: 'say_hello', description: 'Greet a name.',
        parameters: { type: Type.OBJECT, properties: { name: { type: Type.STRING } }, required: ['name'] } }] }],
      toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.ANY, allowedFunctionNames: ['say_hello'] } },
    },
  });
  console.log('response.functionCalls:', JSON.stringify(response.functionCalls, null, 2));
  const call = response.functionCalls?.find(item => item.name === 'say_hello');
  if (call?.args?.name !== 'FlowPilot') throw new Error('Expected say_hello with name FlowPilot');
  console.log('C0 passed: text generation and native function calling work.');
}

main().catch(error => {
  // SDK errors may carry request metadata; print only a redacted message.
  const message = String(error.message || error).split(process.env.GEMINI_API_KEY || '\0').join('[REDACTED]');
  console.error(`C0 failed: ${message}`);
  process.exitCode = 1;
});
