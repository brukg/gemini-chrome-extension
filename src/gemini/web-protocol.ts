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
    'YOU ARE CONNECTED TO A LIVE CHROME EXTENSION BROWSER AGENT RUNNER.',
    'You DO have full browser-control tools in this session: whenever you output a fenced `gemini_tool` JSON block, the Chrome extension intercepts it, executes the real browser action (reading DOM, clicking, typing, selecting, scrolling, navigating, taking screenshots, managing tabs) in the user\'s active tab, and immediately sends back `[Tool Result: ...]`.',
    '',
    'SYSTEM INSTRUCTIONS FOR BROWSER ASSISTANT:',
    systemPrompt,
    '',
    'HOW TO CALL BROWSER TOOLS:',
    'Output one or more fenced `gemini_tool` JSON blocks and STOP so the extension executes them and sends you `[Tool Result: ...]`:',
    '```gemini_tool',
    '{"name": "read_page", "args": {}}',
    '```',
    'Examples:',
    '- Click element ref: `{"name": "click_element", "args": {"ref": "e12"}}`',
    '- Type into input ref: `{"name": "type_text", "args": {"ref": "e5", "text": "hello", "pressEnter": false}}`',
    '- Navigate to URL: `{"name": "navigate", "args": {"url": "https://example.com"}}`',
    '',
    'RULES:',
    '- There is NO tool-call limit per turn in this extension (autonomous multi-step execution is unlimited by default until finished or the user clicks Stop). NEVER stop early or claim you "reached the tool-call limit for this turn" - keep executing until the user\'s goal is completely finished or you need human approval/help.',
    '- `click_element`, `navigate`, `scroll_page`, `select_option`, `press_key`, and `wait` automatically return the updated `pageSnapshot` (`url`, `title`, `tree`). Reuse those fresh `[e1]`/`[e2]` refs directly instead of wasting extra `wait` or `read_page` turns.',
    '- You may batch multiple `gemini_tool` actions with known refs in a single JSON array (`[{"name": "type_text", ...}, {"name": "click_element", ...}]`).',
    '- NEVER claim you cannot click buttons, navigate pages, or interact with the browser, and NEVER tell the user to click manually when they ask you to perform a browser action. Always output a `gemini_tool` block and STOP.',
    '- Emit ONLY valid JSON inside ```gemini_tool ... ``` blocks.',
    '- Do NOT pretend you clicked or read anything without actually emitting a ```gemini_tool block first and waiting for [Tool Result].',
    '- When you have completed the task or are answering the user directly, respond in clear Markdown with NO ```gemini_tool block.',
    '',
    'AVAILABLE TOOLS:',
    toolSummaries,
  ].join('\n');
}

export function buildWebAgentTurnReminder(tools: GeminiFunctionDeclaration[]): string {
  const names = tools.map((t) => t.name).join(', ');
  return [
    '[Agent Mode Active - Live Browser Tools Enabled]',
    `You have live browser-control tools (${names}) and unlimited multi-step execution (NO tool-call limit per turn).`,
    'When browser inspection or interaction is needed, emit a ```gemini_tool {"name": "...", "args": {...}} ``` block and STOP. Do NOT stop early or claim a tool-call limit - keep acting until done.',
  ].join('\n');
}

export function formatWebToolResultPrompt(
  results: ToolTurnResult[],
  remainingSteps?: number
): string {
  const blocks = results.map((res) => {
    const serialized = JSON.stringify(res.response);
    const trimmed =
      serialized.length > 14000 ? `${serialized.slice(0, 14000)}... [truncated]` : serialized;
    return `[Tool Result: ${res.name}]\n\`\`\`json\n${trimmed}\n\`\`\``;
  });

  const budgetLine =
    typeof remainingSteps === 'number' && Number.isFinite(remainingSteps)
      ? `You still have ${remainingSteps} tool steps remaining in this turn (no small 3-5 tool-call limit).`
      : 'You have UNLIMITED tool steps remaining in this turn (NO tool-call limit).';

  return [
    ...blocks,
    '',
    `${budgetLine} Do NOT stop early or say you reached a tool-call limit. Use the fresh pageSnapshot refs above to emit the next \`\`\`gemini_tool block until the task is complete, or give your final Markdown answer when finished. Never tell the user you lack browser tools.`,
  ].join('\n');
}

function normalizeParsedToolPayload(parsed: unknown, knownTools: Set<string>): GeminiFunctionCall[] {
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const calls: GeminiFunctionCall[] = [];

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawName = obj.name ?? obj.tool ?? obj.function;
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name || !knownTools.has(name)) continue;
    const rawArgs = obj.args ?? obj.arguments ?? obj.parameters;
    const args =
      rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
        ? (rawArgs as Record<string, unknown>)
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

    // For ```json or bare ``` fences, only parse as a tool call if explicitly gemini_tool or looks like a tool call object
    if (lang !== 'gemini_tool' && !inner.includes('"name"') && !inner.includes('"tool"')) {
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
