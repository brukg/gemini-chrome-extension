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

  it('supports unlimited steps when settings.maxSteps is 0', async () => {
    let callCount = 0;
    const seenRemainingSteps: Array<number | undefined> = [];

    const streamGenerate = vi.fn(async (params, callbacks) => {
      callCount += 1;
      seenRemainingSteps.push(params.remainingSteps);
      if (callCount <= 55) {
        return {
          rawModelParts: [{ functionCall: { name: 'read_page', args: {} } }],
          functionCalls: [{ name: 'read_page', args: {} }],
          text: '',
          thought: '',
        };
      }
      callbacks.onTextDelta('Completed 55 tool steps.');
      return {
        rawModelParts: [{ text: 'Completed 55 tool steps.' }],
        functionCalls: [],
        text: 'Completed 55 tool steps.',
        thought: '',
      };
    });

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
        userText: 'Unlimited loop test',
        attachments: [],
        mode: 'agent',
        model: 'gemini-3.8-flash',
        settings: { ...DEFAULT_SETTINGS, maxSteps: 0 },
        activeTab: null,
        attachedTabs: [],
        signal: new AbortController().signal,
      }
    );

    expect(streamGenerate).toHaveBeenCalledTimes(56);
    expect(executeTool).toHaveBeenCalledTimes(55);
    expect(seenRemainingSteps.every((v) => v === undefined)).toBe(true);
    expect(conv.uiMessages[1].text).toBe('Completed 55 tool steps.');
    expect(conv.uiMessages[1].text).not.toContain('maximum autonomous step limit');
  });

  it('marks denied tools with denied status and passes denial back to Gemini', async () => {
    const sentPayloads: GeminiContent[][] = [];

    const streamGenerate = vi.fn(async (params, callbacks) => {
      sentPayloads.push(structuredClone(params.contents));
      if (sentPayloads.length === 1) {
        return {
          rawModelParts: [{ functionCall: { id: 'fc_del', name: 'click_element', args: { ref: 'e1' } } }],
          functionCalls: [{ id: 'fc_del', name: 'click_element', args: { ref: 'e1' } }],
          text: '',
          thought: '',
        };
      }
      callbacks.onTextDelta?.('Understood, I cancelled that action.');
      return {
        rawModelParts: [{ text: 'Understood, I cancelled that action.' }],
        functionCalls: [],
        text: 'Understood, I cancelled that action.',
        thought: '',
      };
    });

    const executeTool = vi.fn(async () => ({
      ok: false,
      denied: true,
      risk: 'high' as const,
      error: 'User denied click_element.',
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
        userText: 'Delete the item',
        attachments: [],
        mode: 'agent',
        model: 'gemini-3.8-flash',
        settings: DEFAULT_SETTINGS,
        activeTab: null,
        attachedTabs: [],
        signal: new AbortController().signal,
      }
    );

    expect(conv.uiMessages[1].toolSteps?.[0].status).toBe('denied');
    expect(conv.uiMessages[1].text).toBe('Understood, I cancelled that action.');
    const funcResp = sentPayloads[1][2].parts[0].functionResponse;
    expect(funcResp?.response).toEqual({
      ok: false,
      error: 'User denied click_element.',
      denied: true,
    });
  });

  it('attaches screenshot inlineData to apiContents and previewDataUrl to ToolStep', async () => {
    let callNum = 0;
    const streamGenerate = vi.fn(async (_params, callbacks) => {
      callNum++;
      if (callNum === 1) {
        return {
          rawModelParts: [{ functionCall: { id: 'fc_shot', name: 'take_screenshot', args: { annotate: true } } }],
          functionCalls: [{ id: 'fc_shot', name: 'take_screenshot', args: { annotate: true } }],
          text: '',
          thought: '',
        };
      }
      callbacks.onTextDelta?.('I see the page.');
      return {
        rawModelParts: [{ text: 'I see the page.' }],
        functionCalls: [],
        text: 'I see the page.',
        thought: '',
      };
    });

    const executeTool = vi.fn(async () => ({
      ok: true,
      risk: 'read' as const,
      data: { captured: true },
      screenshot: {
        mimeType: 'image/jpeg',
        data: 'BASE64_JPEG_MOCK',
        previewDataUrl: 'data:image/jpeg;base64,BASE64_JPEG_MOCK',
      },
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
        userText: 'Look at the screen',
        attachments: [],
        mode: 'agent',
        model: 'gemini-3.8-flash',
        settings: DEFAULT_SETTINGS,
        activeTab: null,
        attachedTabs: [],
        signal: new AbortController().signal,
      }
    );

    expect(conv.uiMessages[1].toolSteps?.[0].screenshotDataUrl).toBe(
      'data:image/jpeg;base64,BASE64_JPEG_MOCK'
    );
    const toolTurn = conv.apiContents[2];
    expect(toolTurn.parts[1].inlineData).toEqual({
      mimeType: 'image/jpeg',
      data: 'BASE64_JPEG_MOCK',
    });
  });
});
