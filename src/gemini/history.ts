import type { GeminiContent, GeminiInlineData, GeminiPart } from '../shared/types';

export interface ToolTurnResult {
  id?: string;
  name: string;
  response: Record<string, unknown>;
  inlineImages?: GeminiInlineData[];
}

export function appendUserTurn(contents: GeminiContent[], parts: GeminiPart[]): GeminiContent[] {
  return [
    ...contents,
    {
      role: 'user',
      parts: parts.map((p) => structuredClone(p)),
    },
  ];
}

export function appendModelTurn(contents: GeminiContent[], rawModelParts: GeminiPart[]): GeminiContent[] {
  return [
    ...contents,
    {
      role: 'model',
      // Preserve every part verbatim including thoughtSignature and functionCall.id
      parts: rawModelParts.map((p) => structuredClone(p)),
    },
  ];
}

export function appendToolResultsTurn(
  contents: GeminiContent[],
  results: ToolTurnResult[]
): GeminiContent[] {
  const parts: GeminiPart[] = [];

  for (const result of results) {
    parts.push({
      functionResponse: {
        ...(result.id ? { id: result.id } : {}),
        name: result.name,
        response: result.response,
      },
    });
  }

  for (const result of results) {
    if (result.inlineImages && result.inlineImages.length > 0) {
      for (const img of result.inlineImages) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.data,
          },
        });
      }
    }
  }

  return [
    ...contents,
    {
      role: 'user',
      parts,
    },
  ];
}

export function pruneOldInlineImages(contents: GeminiContent[], keepLastN = 2): GeminiContent[] {
  const imageLocations: Array<{ contentIdx: number; partIdx: number }> = [];

  contents.forEach((turn, contentIdx) => {
    turn.parts.forEach((part, partIdx) => {
      if (part.inlineData) {
        imageLocations.push({ contentIdx, partIdx });
      }
    });
  });

  if (imageLocations.length <= keepLastN) {
    return contents.map((turn) => ({
      role: turn.role,
      parts: turn.parts.map((p) => structuredClone(p)),
    }));
  }

  const pruneCount = imageLocations.length - keepLastN;
  const toPrune = new Set(
    imageLocations.slice(0, pruneCount).map((loc) => `${loc.contentIdx}:${loc.partIdx}`)
  );

  return contents.map((turn, contentIdx) => ({
    role: turn.role,
    parts: turn.parts.map((part, partIdx) => {
      if (toPrune.has(`${contentIdx}:${partIdx}`)) {
        return { text: '[Earlier screenshot omitted to conserve context]' };
      }
      return structuredClone(part);
    }),
  }));
}
