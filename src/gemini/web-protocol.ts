import type { ToolTurnResult } from './history';
import { ALL_TOOL_DECLARATIONS } from './tools';
import type { GeminiFunctionCall, GeminiFunctionDeclaration } from '../shared/types';

const KNOWN_TOOL_NAMES = new Set(ALL_TOOL_DECLARATIONS.map((t) => t.name));

export function buildWebAgentBootstrapPrompt(
  tools: GeminiFunctionDeclaration[],
  systemPrompt: string
): string {
  const toolSummaries = tools
    .map((tool) => {
      const props = tool.parameters.properties
        ? Object.keys(tool.parameters.properties).join(', ')
        : '';
      return `- ${tool.name}(${props}): ${tool.description}`;
    })
    .join('\n');

  return [
    'SYSTEM INSTRUCTIONS FOR BROWSER ASSISTANT:',
    systemPrompt,
    '',
    'HOW TO CALL BROWSER TOOLS:',
    'When you need to inspect or interact with the user\'s active browser tab, output one or more fenced `gemini_tool` JSON blocks and STOP so the extension can execute them and send you the results:',
    '```gemini_tool',
    '{"name": "read_page", "args": {}}',
    '```',
    '',
    'RULES:',
    '- Emit ONLY valid JSON inside ```gemini_tool ... ``` blocks.',
    '- Do NOT pretend you clicked or read anything without actually emitting a ```gemini_tool block first and waiting for [Tool Result].',
    '- When you have completed the task or are answering the user directly, respond in clear Markdown with NO ```gemini_tool block.',
    '',
    'AVAILABLE TOOLS:',
    toolSummaries,
  ].join('\n');
}

export function formatWebToolResultPrompt(results: ToolTurnResult[]): string {
  const blocks = results.map((res) => {
    const serialized = JSON.stringify(res.response);
    const trimmed =
      serialized.length > 14000 ? `${serialized.slice(0, 14000)}... [truncated]` : serialized;
    return `[Tool Result: ${res.name}]\n\`\`\`json\n${trimmed}\n\`\`\``;
  });

  return [
    ...blocks,
    '',
    'Continue based on these tool results. Emit another ```gemini_tool block if another browser action is needed, or provide your final Markdown response.',
  ].join('\n');
}

function normalizeParsedToolPayload(parsed: unknown, knownTools: Set<string>): GeminiFunctionCall[] {
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const calls: GeminiFunctionCall[] = [];

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name || !knownTools.has(name)) continue;
    const args =
      obj.args && typeof obj.args === 'object' && !Array.isArray(obj.args)
        ? (obj.args as Record<string, unknown>)
        : {};
    calls.push({
      id: `webcall_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name,
      args,
    });
  }

  return calls;
}

export function parseWebToolResponse(
  rawText: string,
  knownTools: Set<string> = KNOWN_TOOL_NAMES
): {
  cleanText: string;
  functionCalls: GeminiFunctionCall[];
} {
  if (!rawText) {
    return { cleanText: '', functionCalls: [] };
  }

  const functionCalls: GeminiFunctionCall[] = [];
  const fenceRegex = /```(gemini_tool|json)?\s*([\s\S]*?)```/gi;
  const rangesToStrip: Array<{ start: number; end: number }> = [];

  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(rawText)) !== null) {
    const lang = (match[1] || '').toLowerCase();
    const inner = (match[2] || '').trim();
    if (!inner) continue;

    // For ```json or bare ``` fences, only parse as a tool call if explicitly gemini_tool or looks like { "name": ... }
    if (lang !== 'gemini_tool' && !inner.includes('"name"')) {
      continue;
    }

    try {
      const parsed = JSON.parse(inner);
      const calls = normalizeParsedToolPayload(parsed, knownTools);
      if (calls.length > 0) {
        functionCalls.push(...calls);
        rangesToStrip.push({ start: match.index, end: match.index + match[0].length });
      }
    } catch {
      // Ignore malformed JSON or ordinary code snippets
    }
  }

  if (rangesToStrip.length === 0) {
    return { cleanText: rawText.trim(), functionCalls: [] };
  }

  let clean = '';
  let cursor = 0;
  for (const range of rangesToStrip) {
    clean += rawText.slice(cursor, range.start);
    cursor = range.end;
  }
  clean += rawText.slice(cursor);

  return {
    cleanText: clean.replace(/\n{3,}/g, '\n\n').trim(),
    functionCalls,
  };
}
