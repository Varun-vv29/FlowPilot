import { GoogleGenAI } from '@google/genai';

export function getGeminiModels() {
  const primary = process.env.GEMINI_MODEL?.trim();
  const fallback = process.env.GEMINI_FALLBACK_MODEL?.trim();
  if (!primary) return [];
  return !fallback || primary === fallback ? [primary] : [primary, fallback];
}

// Notifications use a lighter model when configured, otherwise share the primary build model.
export function getMessageModels() {
  const primary = process.env.GEMINI_MESSAGE_MODEL?.trim() || process.env.GEMINI_MODEL?.trim();
  const fallback = process.env.GEMINI_FALLBACK_MODEL?.trim();
  if (!primary) return [];
  return !fallback || primary === fallback ? [primary] : [primary, fallback];
}

export function withTimeout(promise, milliseconds) {
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Gemini timed out after ${milliseconds} ms`)), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function createGemini(modelOverride) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = modelOverride || process.env.GEMINI_MODEL;
  if (!apiKey || !model) throw new Error('Missing Gemini key or model');
  const timeout = Number(process.env.GEMINI_TIMEOUT_MS || 20000);
  if (!Number.isFinite(timeout) || timeout <= 0) throw new Error('GEMINI_TIMEOUT_MS must be positive');
  const client = new GoogleGenAI({ apiKey, httpOptions: { timeout } });
  return {
    model,
    generateContent: request => withTimeout(client.models.generateContent({ ...request, model }), timeout),
  };
}

export function safeError(error) {
  const message = String(error?.message || error);
  return process.env.GEMINI_API_KEY ? message.split(process.env.GEMINI_API_KEY).join('[REDACTED]') : message;
}
