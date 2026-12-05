import { Type } from '@google/genai';
import { createGemini, getGeminiModels, safeError } from './gemini.js';
import { workspacePlannerSystemPrompt } from './prompts.js';

export const MAX_WORKSPACE_WORKFLOWS = 6;

const plannerSchema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    description: { type: Type.STRING },
    singleProcessDetected: { type: Type.BOOLEAN },
    requestedWorkflowCount: { type: Type.INTEGER },
    omittedProcesses: { type: Type.ARRAY, items: { type: Type.STRING } },
    unsupportedRoles: { type: Type.ARRAY, items: { type: Type.STRING } },
    warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
    workflows: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          description: { type: Type.STRING },
        },
        required: ['name', 'description'],
      },
    },
  },
  required: ['name', 'description', 'singleProcessDetected', 'requestedWorkflowCount', 'warnings', 'workflows'],
};

const UNSUPPORTED_ROLE_PATTERNS = [
  { regex: /\bwarden\b/i, label: 'warden' },
  { regex: /\blibrarian\b/i, label: 'librarian' },
  { regex: /\baccountant\b/i, label: 'accountant' },
  { regex: /\btreasurer\b/i, label: 'treasurer' },
  { regex: /\bregistrar\b/i, label: 'registrar' },
  { regex: /\bmess manager\b/i, label: 'mess manager' },
  { regex: /\bdoctor\b|\bnurse\b|\bmedical officer\b/i, label: 'medical staff' },
];

// Normalize workflow names so exact or trivial "X" vs "X Workflow" duplicates collapse cleanly.
export function normalizeWorkflowName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\b(workflow|process|form)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function detectUnsupportedRoleWarnings(prompt, existingWarnings = []) {
  const warnings = [];
  const lowerCombined = existingWarnings.join(' ').toLowerCase();
  for (const { regex, label } of UNSUPPORTED_ROLE_PATTERNS) {
    const match = regex.exec(prompt);
    if (!match) continue;
    // If the prompt explicitly maps the mention to a supported role like "warden (ADMIN)", skip warning.
    const around = prompt.slice(Math.max(0, match.index - 10), match.index + match[0].length + 24);
    if (/\b(FACULTY|HOD|PRINCIPAL|ADMIN)\b/.test(around)) continue;
    if (!lowerCombined.includes(label)) {
      warnings.push(
        `Requested role "${label}" is not a built-in FlowPilot approver role (supported: FACULTY, HOD, PRINCIPAL, ADMIN). Verify the approval steps before publishing.`,
      );
    }
  }
  return warnings;
}

function parseJsonResponse(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) throw new Error('Planner returned an empty response');
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const jsonText = fenced ? fenced[1] : trimmed;
  return JSON.parse(jsonText);
}

export function normalizePlan(raw, prompt) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Planner response must be a JSON object');
  }
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : '';
  const description = typeof raw.description === 'string' && raw.description.trim()
    ? raw.description.trim()
    : '';
  if (!name) throw new Error('Planner did not return a workspace name');
  if (!Array.isArray(raw.workflows) || raw.workflows.length === 0) {
    throw new Error('Planner could not identify any independent workflows in the prompt');
  }

  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings.filter(w => typeof w === 'string' && w.trim()).map(w => w.trim())
    : [];
  const unsupportedRoles = Array.isArray(raw.unsupportedRoles)
    ? raw.unsupportedRoles.filter(r => typeof r === 'string' && r.trim()).map(r => r.trim())
    : [];

  for (const role of unsupportedRoles) {
    if (!warnings.some(w => w.toLowerCase().includes(role.toLowerCase()))) {
      warnings.push(
        `Role "${role}" is not a supported FlowPilot approver role (FACULTY, HOD, PRINCIPAL, ADMIN). Please review affected steps before publishing.`,
      );
    }
  }
  warnings.push(...detectUnsupportedRoleWarnings(prompt, warnings));

  // Deduplicate workflows with equivalent normalized names while preserving order.
  const uniqueWorkflows = [];
  const seenNames = new Set();
  const droppedDuplicates = [];
  for (const item of raw.workflows) {
    if (!item || typeof item !== 'object') continue;
    const wfName = typeof item.name === 'string' ? item.name.trim() : '';
    const wfDesc = typeof item.description === 'string' ? item.description.trim() : '';
    if (!wfName || !wfDesc) continue;
    const key = normalizeWorkflowName(wfName) || wfName.toLowerCase();
    if (seenNames.has(key)) {
      droppedDuplicates.push(wfName);
      continue;
    }
    seenNames.add(key);
    uniqueWorkflows.push({ name: wfName, description: wfDesc });
  }

  if (uniqueWorkflows.length === 0) {
    throw new Error('Planner produced no valid workflow definitions');
  }
  if (droppedDuplicates.length > 0) {
    warnings.push(`Removed duplicate process entry (${droppedDuplicates.join(', ')}) during planning.`);
  }

  const omittedProcesses = Array.isArray(raw.omittedProcesses)
    ? raw.omittedProcesses.filter(p => typeof p === 'string' && p.trim()).map(p => p.trim())
    : [];
  const rawRequestedCount = Number.isInteger(raw.requestedWorkflowCount) && raw.requestedWorkflowCount > 0
    ? raw.requestedWorkflowCount
    : uniqueWorkflows.length;

  let workflows = uniqueWorkflows;
  if (uniqueWorkflows.length > MAX_WORKSPACE_WORKFLOWS) {
    const overflow = uniqueWorkflows.slice(MAX_WORKSPACE_WORKFLOWS).map(w => w.name);
    for (const extra of overflow) {
      if (!omittedProcesses.includes(extra)) omittedProcesses.push(extra);
    }
    workflows = uniqueWorkflows.slice(0, MAX_WORKSPACE_WORKFLOWS);
  }

  const requestedWorkflowCount = Math.max(rawRequestedCount, uniqueWorkflows.length, workflows.length + omittedProcesses.length);
  const limitExceeded = requestedWorkflowCount > MAX_WORKSPACE_WORKFLOWS || omittedProcesses.length > 0;
  if (limitExceeded && !warnings.some(w => /6|six/i.test(w) && /limit|workflow|process/i.test(w))) {
    const omittedText = omittedProcesses.length > 0
      ? ` Omitted processes: ${omittedProcesses.join(', ')}.`
      : '';
    warnings.push(
      `Initial multi-workflow generation is limited to ${MAX_WORKSPACE_WORKFLOWS} workflows for reliability (${requestedWorkflowCount} processes detected).${omittedText} You can add more workflows after publishing with Add Workflow.`,
    );
  }

  const singleProcessDetected = workflows.length === 1 || Boolean(raw.singleProcessDetected && workflows.length === 1);
  if (singleProcessDetected && !warnings.some(w => /single|one/i.test(w))) {
    warnings.push(
      `Only one independent process ("${workflows[0].name}") was detected. You can switch to Single Workflow mode or review and publish this single-workflow workspace.`,
    );
  }

  return {
    name,
    description: description || `Workspace generated for: ${name}`,
    singleProcessDetected,
    requestedWorkflowCount,
    limitExceeded,
    omittedProcesses,
    unsupportedRoles,
    warnings: [...new Set(warnings)],
    workflows,
  };
}

export async function planWorkspace(prompt, generateContent) {
  const generators = Array.isArray(generateContent) ? generateContent
    : generateContent ? [generateContent]
    : getGeminiModels().map(model => createGemini(model).generateContent);

  if (!generators.length) {
    return { ok: false, error: 'Missing Gemini key or model' };
  }

  let lastError;
  for (const generate of generators) {
    try {
      const response = await generate({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: {
          systemInstruction: workspacePlannerSystemPrompt,
          responseMimeType: 'application/json',
          responseSchema: plannerSchema,
        },
      });
      const text = response?.text ?? response?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') ?? '';
      const parsed = parseJsonResponse(text);
      const plan = normalizePlan(parsed, prompt);
      return { ok: true, plan, source: 'ai' };
    } catch (error) {
      lastError = error;
    }
  }
  return { ok: false, error: `Workspace planning failed: ${safeError(lastError)}` };
}
