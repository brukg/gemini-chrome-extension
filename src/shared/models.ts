import type { ModelOption, WebModelOption } from './types';

export const DEFAULT_WEB_MODELS: WebModelOption[] = [
  { id: 'fast', name: 'Fast', description: 'Answers quickly (everyday tasks)' },
  { id: 'thinking', name: 'Thinking', description: 'Solves complex problems & reasoning' },
  { id: 'pro', name: 'Pro', description: 'Advanced math, code & deep analysis' },
];

export const DEFAULT_MODEL_ID = 'gemini-3.8-flash';
export const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com';

export const CURATED_MODELS: ModelOption[] = [
  {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    description: 'Fast, accurate reasoning & browser automation',
    badge: 'Recommended',
    supportsThinking: true,
  },
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    description: 'Frontier reasoning for complex multi-step workflows',
    badge: 'Frontier',
    supportsThinking: true,
  },
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    description: 'Deep analysis across multi-tab & long contexts',
    badge: 'Deep',
    supportsThinking: true,
  },
  {
    id: 'gemini-3.7-flash',
    name: 'Gemini 3.7 Flash',
    description: 'Balanced speed for structured debugging & forms',
    supportsThinking: true,
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    description: 'Ultra-fast lightweight Q&A and summaries',
    badge: 'Fastest',
    supportsThinking: false,
  },
];

export function normalizeModelId(rawName: string): string {
  return rawName.replace(/^models\//, '').trim();
}

export function mergeModels(
  curated: ModelOption[],
  fetched: ModelOption[] = [],
  custom: ModelOption[] = []
): ModelOption[] {
  const map = new Map<string, ModelOption>();

  for (const model of curated) {
    const id = normalizeModelId(model.id);
    if (id) map.set(id, { ...model, id });
  }

  for (const model of fetched) {
    const id = normalizeModelId(model.id);
    if (!id) continue;
    const existing = map.get(id);
    if (existing) {
      map.set(id, {
        ...model,
        ...existing,
        id,
        description: existing.description || model.description,
      });
    } else {
      map.set(id, { ...model, id });
    }
  }

  for (const model of custom) {
    const id = normalizeModelId(model.id);
    if (!id) continue;
    map.set(id, { ...model, id, custom: true });
  }

  return Array.from(map.values());
}

export function findModelDisplayName(modelId: string, allModels: ModelOption[]): string {
  const normalized = normalizeModelId(modelId);
  return allModels.find((m) => m.id === normalized)?.name ?? normalized;
}
