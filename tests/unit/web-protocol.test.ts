import { describe, expect, it } from 'vitest';
import { ALL_TOOL_DECLARATIONS } from '../../src/gemini/tools';
import {
  buildWebAgentBootstrapPrompt,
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

  it('builds bootstrap prompt and formats tool results cleanly', () => {
    const bootstrap = buildWebAgentBootstrapPrompt(ALL_TOOL_DECLARATIONS, 'ACTIVE TAB: Demo');
    expect(bootstrap).toContain('read_page');
    expect(bootstrap).toContain('```gemini_tool');

    const resultPrompt = formatWebToolResultPrompt([
      { id: '1', name: 'read_page', response: { ok: true, tree: '[e1] button "Go"' } },
    ]);
    expect(resultPrompt).toContain('[Tool Result: read_page]');
    expect(resultPrompt).toContain('[e1] button');
  });
});
