import { describe, expect, it } from 'vitest';
import { ALL_TOOL_DECLARATIONS } from '../../src/gemini/tools';
import {
  buildWebAgentBootstrapPrompt,
  buildWebAgentTurnReminder,
  formatWebToolResultPrompt,
  parseWebToolResponse,
} from '../../src/gemini/web-protocol';

describe('web-protocol', () => {
  it('extracts gemini_tool blocks and strips them cleanly from user-facing text', () => {
    const raw = [
      'Let me check the page first.',
      '',
      '```gemini_tool',
      '{"name": "read_page", "args": {"includeAll": false}}',
      '```',
    ].join('\n');

    const parsed = parseWebToolResponse(raw);
    expect(parsed.cleanText).toBe('Let me check the page first.');
    expect(parsed.functionCalls).toHaveLength(1);
    expect(parsed.functionCalls[0].name).toBe('read_page');
    expect(parsed.functionCalls[0].args).toEqual({ includeAll: false });
  });

  it('supports multiple tool blocks and array tool payloads while ignoring normal JSON snippets', () => {
    const raw = [
      'Here is normal JSON data:',
      '```json',
      '{"price": 42, "currency": "USD"}',
      '```',
      '',
      '```gemini_tool',
      '[{"name": "type_text", "args": {"ref": "e1", "text": "Alice"}}, {"name": "click_element", "args": {"ref": "e2"}}]',
      '```',
    ].join('\n');

    const parsed = parseWebToolResponse(raw);
    expect(parsed.cleanText).toContain('"price": 42');
    expect(parsed.functionCalls.map((c) => c.name)).toEqual(['type_text', 'click_element']);
    expect(parsed.functionCalls[0].args).toEqual({ ref: 'e1', text: 'Alice' });
  });

  it('builds bootstrap prompt, turn reminder, and formats tool results cleanly', () => {
    const bootstrap = buildWebAgentBootstrapPrompt(ALL_TOOL_DECLARATIONS, 'ACTIVE TAB: Demo');
    expect(bootstrap).toContain('read_page');
    expect(bootstrap).toContain('```gemini_tool');
    expect(bootstrap).toContain('LIVE CHROME EXTENSION BROWSER AGENT RUNNER');
    expect(bootstrap).toContain('NEVER claim you cannot click buttons');
    expect(bootstrap).toContain('NO tool-call limit per turn');
    expect(bootstrap).toContain('pageSnapshot');

    const reminder = buildWebAgentTurnReminder(ALL_TOOL_DECLARATIONS);
    expect(reminder).toContain('Agent Mode Active');
    expect(reminder).toContain('click_element');
    expect(reminder).toContain('keep acting until done');

    const resultPrompt = formatWebToolResultPrompt(
      [{ id: '1', name: 'read_page', response: { ok: true, tree: '[e1] button "Go"' } }],
      37
    );
    expect(resultPrompt).toContain('[Tool Result: read_page]');
    expect(resultPrompt).toContain('[e1] button');
    expect(resultPrompt).toContain('37 tool steps remaining');
    expect(resultPrompt).toContain('Do NOT stop early or say you reached a tool-call limit');
    expect(resultPrompt).toContain('Never tell the user you lack browser tools');

    const unlimitedResultPrompt = formatWebToolResultPrompt([
      { id: '2', name: 'click_element', response: { ok: true } },
    ]);
    expect(unlimitedResultPrompt).toContain('UNLIMITED tool steps remaining');
  });

  it('parses tool/arguments/parameters key variants cleanly', () => {
    const raw = [
      '```json',
      '{"tool": "click_element", "arguments": {"ref": "e9"}}',
      '```',
      '',
      '```gemini_tool',
      '{"name": "navigate", "parameters": {"url": "https://example.com"}}',
      '```',
    ].join('\n');

    const parsed = parseWebToolResponse(raw);
    expect(parsed.functionCalls).toHaveLength(2);
    expect(parsed.functionCalls[0]).toMatchObject({ name: 'click_element', args: { ref: 'e9' } });
    expect(parsed.functionCalls[1]).toMatchObject({
      name: 'navigate',
      args: { url: 'https://example.com' },
    });
  });
});
