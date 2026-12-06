import { describe, expect, it, vi } from 'vitest';
import { runAgentTurn } from '../../src/background/agent-loop';
import { DEFAULT_SETTINGS } from '../../src/shared/storage';
import type { Conversation, GeminiContent } from '../../src/shared/types';

function makeConv(): Conversation {
  return {
    id: 'conv_test',
    title: 'New Chat',
    createdAt: 1,
    updatedAt: 1,
    mode: 'agent',
    model: 'gemini-3.8-flash',
    uiMessages: [],
    apiContents: [],
  };
}

describe('agent-loop', () => {
  it('runs multi-step tool loop, echoes thoughtSignature verbatim, and cleans up overlay', async () => {
    const sentPayloads: GeminiContent[][] = [];
    const overlayStates: boolean[] = [];

    const streamGenerate = vi.fn(async (params, callbacks) => {
      sentPayloads.push(structuredClone(params.contents));
      if (sentPayloads.length === 1) {
        callbacks.onThoughtDelta?.('Checking the page first.');
        return {
          rawModelParts: [
            { thought: true, text: 'Checking the page first.' },
            {
              functionCall: { id: 'fc_1', name: 'read_page', args: {} },
              thoughtSignature: 'SIG_ROUND_TRIP_999',
            },
          ],
          functionCalls: [{ id: 'fc_1', name: 'read_page', args: {} }],
          text: '',
          thought: 'Checking the page first.',
        };
      }

      callbacks.onTextDelta?.('All done!');
      return {
        rawModelParts: [{ text: 'All done!' }],
        functionCalls: [],
        text: 'All done!',
        thought: '',
      };
    });

    const executeTool = vi.fn(async () => ({
      ok: true,
      risk: 'read' as const,
      data: { tree: '[e1] button "Continue"' },
    }));

    const conv = await runAgentTurn(
      {
        streamGenerate,
        executeTool,
        setOverlay: async (active) => {
          overlayStates.push(active);
        },
        saveConversation: async () => {},
      },
      {
        conversation: makeConv(),
        userText: 'Inspect this page',
        attachments: [],
        mode: 'agent',
        model: 'gemini-3.8-flash',
        settings: DEFAULT_SETTINGS,
        activeTab: null,
        attachedTabs: [],
        signal: new AbortController().signal,
      }
    );

    expect(streamGenerate).toHaveBeenCalledTimes(2);
    expect(executeTool).toHaveBeenCalledWith('read_page', {});

    // Verify turn 2 sent the verbatim thoughtSignature back to Gemini
    const turn2ModelParts = sentPayloads[1][1].parts;
    expect(turn2ModelParts[1].thoughtSignature).toBe('SIG_ROUND_TRIP_999');
    expect(sentPayloads[1][2].parts[0].functionResponse?.name).toBe('read_page');

    // Overlay started active and cleaned up to false at end
    expect(overlayStates[0]).toBe(true);
    expect(overlayStates[overlayStates.length - 1]).toBe(false);

    const lastUi = conv.uiMessages[conv.uiMessages.length - 1];
    expect(lastUi.text).toBe('All done!');
    expect(lastUi.toolSteps).toHaveLength(1);
    expect(lastUi.toolSteps?.[0].status).toBe('success');
  });

  it('respects AbortSignal and turns off overlay on cancellation', async () => {
    const controller = new AbortController();
    const overlayStates: boolean[] = [];

    const streamGenerate = vi.fn(async () => {
      controller.abort();
      return {
        rawModelParts: [{ functionCall: { id: 'fc_1', name: 'read_page', args: {} } }],
        functionCalls: [{ id: 'fc_1', name: 'read_page', args: {} }],
        text: '',
        thought: '',
      };
    });

    const executeTool = vi.fn();

    const conv = await runAgentTurn(
      {
        streamGenerate,
        executeTool,
        setOverlay: async (active) => {
          overlayStates.push(active);
        },
        saveConversation: async () => {},
      },
      {
        conversation: makeConv(),
        userText: 'Stop immediately',
        attachments: [],
        mode: 'agent',
        model: 'gemini-3.8-flash',
        settings: DEFAULT_SETTINGS,
        activeTab: null,
        attachedTabs: [],
        signal: controller.signal,
      }
    );

    expect(executeTool).not.toHaveBeenCalled();
    expect(overlayStates[overlayStates.length - 1]).toBe(false);
    expect(conv.uiMessages[1].stopped).toBe(true);
  });

  it('caps iterations at settings.maxSteps', async () => {
    const streamGenerate = vi.fn(async () => ({
      rawModelParts: [{ functionCall: { name: 'read_page', args: {} } }],
      functionCalls: [{ name: 'read_page', args: {} }],
      text: '',
      thought: '',
    }));

    const executeTool = vi.fn(async () => ({
      ok: true,
      risk: 'read' as const,
      data: { tree: '' },
    }));

    const conv = await runAgentTurn(
      {
        streamGenerate,
        executeTool,
        setOverlay: async () => {},
        saveConversation: async () => {},
      },
      {
        conversation: makeConv(),
        userText: 'Loop limit test',
        attachments: [],
        mode: 'agent',
        model: 'gemini-3.8-flash',
        settings: { ...DEFAULT_SETTINGS, maxSteps: 3 },
        activeTab: null,
        attachedTabs: [],
        signal: new AbortController().signal,
      }
    );

    expect(streamGenerate).toHaveBeenCalledTimes(3);
    expect(conv.uiMessages[1].text).toContain('maximum autonomous step limit (3)');
  });
});
