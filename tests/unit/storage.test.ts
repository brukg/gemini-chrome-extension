import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteConversation,
  getSettings,
  getStoredActiveConversationId,
  resolveActiveConversationId,
  saveConversation,
  setActiveConversationId,
  STORAGE_KEYS,
} from '../../src/shared/storage';
import type { Conversation } from '../../src/shared/types';

function makeConv(id: string, updatedAt: number): Conversation {
  return {
    id,
    title: `Chat ${id}`,
    createdAt: updatedAt,
    updatedAt,
    mode: 'ask',
    model: 'Fast',
    uiMessages: [],
    apiContents: [],
  };
}

describe('storage active conversation and title prefix persistence', () => {
  let backing: Record<string, unknown>;

  beforeEach(() => {
    backing = {};
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: backing[key] })),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(backing, items);
          }),
          remove: vi.fn(async (key: string) => {
            delete backing[key];
          }),
        },
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults webChatTitlePrefix to [Panel] when missing and preserves explicit empty string', async () => {
    const initial = await getSettings();
    expect(initial.webChatTitlePrefix).toBe('[Panel]');

    backing[STORAGE_KEYS.SETTINGS] = { webChatTitlePrefix: '' };
    const disabled = await getSettings();
    expect(disabled.webChatTitlePrefix).toBe('');
  });

  it('resolves active conversation id across undefined, null, valid, and dangling states', async () => {
    const convs = [makeConv('c2', 200), makeConv('c1', 100)];
    await saveConversation(convs[1]);
    await saveConversation(convs[0]);

    // Never set -> restores most recent conversation
    expect(await getStoredActiveConversationId()).toBeUndefined();
    expect(await resolveActiveConversationId(convs)).toBe('c2');

    // Explicit New Chat (null) -> stays null
    await setActiveConversationId(null);
    expect(await getStoredActiveConversationId()).toBeNull();
    expect(await resolveActiveConversationId(convs)).toBeNull();

    // Valid stored ID -> restored
    await setActiveConversationId('c1');
    expect(await resolveActiveConversationId(convs)).toBe('c1');

    // Dangling ID -> returns null
    await setActiveConversationId('c_missing');
    expect(await resolveActiveConversationId(convs)).toBeNull();
  });

  it('clears stored active conversation id when deleting the active conversation', async () => {
    await saveConversation(makeConv('c1', 100));
    await saveConversation(makeConv('c2', 200));
    await setActiveConversationId('c2');

    await deleteConversation('c1');
    expect(await getStoredActiveConversationId()).toBe('c2');

    await deleteConversation('c2');
    expect(await getStoredActiveConversationId()).toBeNull();
  });
});
