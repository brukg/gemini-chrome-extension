import { DEFAULT_BASE_URL, DEFAULT_MODEL_ID } from './models';
import type {
  Conversation,
  ExtensionSettings,
  ScheduleRunLog,
  ScheduledTask,
  WorkflowShortcut,
} from './types';

export const STORAGE_KEYS = {
  SETTINGS: 'gemini_chrome_settings',
  CONVERSATIONS: 'gemini_chrome_conversations',
  ACTIVE_CONVERSATION_ID: 'gemini_chrome_active_conversation_id',
  SHORTCUTS: 'gemini_chrome_shortcuts',
  SCHEDULES: 'gemini_chrome_schedules',
  SCHEDULE_LOGS: 'gemini_chrome_schedule_logs',
} as const;

export const DEFAULT_GEMINI_WEB_URL = 'https://gemini.google.com/app';

export const DEFAULT_SETTINGS: ExtensionSettings = {
  authProvider: 'web',
  geminiWebUrl: DEFAULT_GEMINI_WEB_URL,
  webModel: 'Fast',
  webChatTitlePrefix: '[Panel]',
  apiKey: '',
  baseUrl: DEFAULT_BASE_URL,
  model: DEFAULT_MODEL_ID,
  customModels: [],
  fetchedModels: [],
  thinkingLevel: 'medium',
  permissionMode: 'ask',
  defaultMode: 'agent',
  enableCdp: false,
  autoAttachPageContext: true,
  floatingSelectionToolbar: true,
  quickCheckButtons: true,
  universalQuickCheck: true,
  quickCheckDisplayMode: 'inline',
  maxSteps: 0,
  maxStepsVersion: 2,
  theme: 'system',
  sitePermissions: {},
  blockedDomains: [],
  systemInstructions: '',
  memories: [],
};

export const BUILTIN_SHORTCUTS: WorkflowShortcut[] = [
  {
    id: 'builtin-summarize',
    command: 'summarize',
    title: 'Summarize this page',
    description: 'Concise executive summary and key takeaways from the active tab',
    prompt:
      'Summarize the current webpage clearly with a TL;DR followed by key bullet points and important links or numbers.',
    mode: 'ask',
    pinned: true,
    builtIn: true,
    createdAt: 1,
  },
  {
    id: 'builtin-extract-table',
    command: 'extract-table',
    title: 'Extract structured table',
    description: 'Pull key data from the active tab into a clean Markdown table',
    prompt:
      'Inspect the current page and extract the primary entities, items, prices, dates, or attributes into a clean Markdown table.',
    mode: 'ask',
    pinned: true,
    builtIn: true,
    createdAt: 2,
  },
  {
    id: 'builtin-compare-tabs',
    command: 'compare-tabs',
    title: 'Compare open tabs',
    description: 'List open tabs, inspect relevant pages, and compare them side-by-side',
    prompt:
      'List the open tabs in this window, read the content of the most relevant tabs, and produce a structured comparison highlighting differences and recommendations.',
    mode: 'agent',
    pinned: true,
    builtIn: true,
    createdAt: 3,
  },
  {
    id: 'builtin-debug-page',
    command: 'debug-page',
    title: 'Debug page & console',
    description: 'Inspect DOM structure, console errors, and layout issues on the active tab',
    prompt:
      'Check the console logs and inspect the interactive DOM structure of the current page. Report any errors, broken elements, or accessibility issues.',
    mode: 'agent',
    pinned: false,
    builtIn: true,
    createdAt: 4,
  },
  {
    id: 'builtin-fill-form',
    command: 'fill-form',
    title: 'Help fill form',
    description: 'Inspect form fields on the page and guide or fill them safely',
    prompt:
      'Read the current webpage to identify all visible form fields and their requirements. Ask for or fill in values carefully without submitting until confirmed.',
    mode: 'agent',
    pinned: false,
    builtIn: true,
    createdAt: 5,
  },
];

const MAX_CONVERSATIONS = 50;
const MAX_SCHEDULE_LOGS = 100;

async function storageGet<T>(key: string, fallback: T): Promise<T> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return fallback;
  }
  const result = await chrome.storage.local.get(key);
  return result[key] === undefined ? fallback : (result[key] as T);
}

async function storageSet<T>(key: string, value: T): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return;
  }
  await chrome.storage.local.set({ [key]: value });
}

export async function getSettings(): Promise<ExtensionSettings> {
  const saved = await storageGet<Partial<ExtensionSettings>>(STORAGE_KEYS.SETTINGS, {});
  const migratedMaxSteps =
    (saved.maxStepsVersion ?? 0) < 2 && (saved.maxSteps === 25 || saved.maxSteps === 40)
      ? 0
      : saved.maxSteps;
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    webChatTitlePrefix:
      typeof saved.webChatTitlePrefix === 'string'
        ? saved.webChatTitlePrefix
        : DEFAULT_SETTINGS.webChatTitlePrefix,
    quickCheckButtons: saved.quickCheckButtons ?? DEFAULT_SETTINGS.quickCheckButtons,
    universalQuickCheck: saved.universalQuickCheck ?? DEFAULT_SETTINGS.universalQuickCheck,
    quickCheckDisplayMode: saved.quickCheckDisplayMode === 'popup' ? 'popup' : 'inline',
    maxSteps: migratedMaxSteps ?? DEFAULT_SETTINGS.maxSteps,
    maxStepsVersion: 2,
    sitePermissions: { ...DEFAULT_SETTINGS.sitePermissions, ...(saved.sitePermissions ?? {}) },
    blockedDomains: Array.isArray(saved.blockedDomains) ? saved.blockedDomains : [],
    customModels: Array.isArray(saved.customModels) ? saved.customModels : [],
    fetchedModels: Array.isArray(saved.fetchedModels) ? saved.fetchedModels : [],
    memories: Array.isArray(saved.memories) ? saved.memories : [],
  };
}

export async function saveSettings(partial: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next: ExtensionSettings = {
    ...current,
    ...partial,
    maxStepsVersion: 2,
    sitePermissions: partial.sitePermissions ?? current.sitePermissions,
    blockedDomains: partial.blockedDomains ?? current.blockedDomains,
    customModels: partial.customModels ?? current.customModels,
    fetchedModels: partial.fetchedModels ?? current.fetchedModels,
    memories: partial.memories ?? current.memories,
  };
  await storageSet(STORAGE_KEYS.SETTINGS, next);
  return next;
}

export async function updateSitePermission(
  host: string,
  override: 'auto-safe' | 'blocked' | null
): Promise<ExtensionSettings> {
  const settings = await getSettings();
  const nextPermissions = { ...settings.sitePermissions };
  if (override === null) {
    delete nextPermissions[host];
  } else {
    nextPermissions[host] = override;
  }
  return saveSettings({ sitePermissions: nextPermissions });
}

export async function listConversations(): Promise<Conversation[]> {
  const items = await storageGet<Conversation[]>(STORAGE_KEYS.CONVERSATIONS, []);
  return [...items].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getConversation(id: string): Promise<Conversation | null> {
  const items = await listConversations();
  return items.find((c) => c.id === id) ?? null;
}

export async function saveConversation(conversation: Conversation): Promise<Conversation[]> {
  const items = await listConversations();
  const filtered = items.filter((c) => c.id !== conversation.id);
  const next = [conversation, ...filtered]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CONVERSATIONS);
  await storageSet(STORAGE_KEYS.CONVERSATIONS, next);
  return next;
}

export async function getStoredActiveConversationId(): Promise<string | null | undefined> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return undefined;
  }
  const result = await chrome.storage.local.get(STORAGE_KEYS.ACTIVE_CONVERSATION_ID);
  const val = result[STORAGE_KEYS.ACTIVE_CONVERSATION_ID];
  if (val === undefined) return undefined;
  if (val === null) return null;
  return typeof val === 'string' ? val : undefined;
}

export async function setActiveConversationId(id: string | null): Promise<void> {
  await storageSet<string | null>(STORAGE_KEYS.ACTIVE_CONVERSATION_ID, id);
}

export async function resolveActiveConversationId(
  conversations: Conversation[]
): Promise<string | null> {
  const stored = await getStoredActiveConversationId();
  if (stored === undefined) {
    return conversations[0]?.id ?? null;
  }
  if (stored === null) {
    return null;
  }
  return conversations.some((c) => c.id === stored) ? stored : null;
}

export async function deleteConversation(id: string): Promise<Conversation[]> {
  const items = await listConversations();
  const next = items.filter((c) => c.id !== id);
  await storageSet(STORAGE_KEYS.CONVERSATIONS, next);
  const storedActive = await getStoredActiveConversationId();
  if (storedActive === id) {
    await setActiveConversationId(null);
  }
  return next;
}

export async function listShortcuts(): Promise<WorkflowShortcut[]> {
  const saved = await storageGet<WorkflowShortcut[] | null>(STORAGE_KEYS.SHORTCUTS, null);
  if (!saved) {
    await storageSet(STORAGE_KEYS.SHORTCUTS, BUILTIN_SHORTCUTS);
    return [...BUILTIN_SHORTCUTS];
  }
  return saved;
}

export async function saveShortcut(shortcut: WorkflowShortcut): Promise<WorkflowShortcut[]> {
  const current = await listShortcuts();
  const idx = current.findIndex((s) => s.id === shortcut.id);
  const next = [...current];
  if (idx >= 0) {
    next[idx] = shortcut;
  } else {
    next.unshift(shortcut);
  }
  await storageSet(STORAGE_KEYS.SHORTCUTS, next);
  return next;
}

export async function deleteShortcut(id: string): Promise<WorkflowShortcut[]> {
  const current = await listShortcuts();
  const next = current.filter((s) => s.id !== id);
  await storageSet(STORAGE_KEYS.SHORTCUTS, next);
  return next;
}

export async function listSchedules(): Promise<ScheduledTask[]> {
  return storageGet<ScheduledTask[]>(STORAGE_KEYS.SCHEDULES, []);
}

export async function saveSchedule(schedule: ScheduledTask): Promise<ScheduledTask[]> {
  const current = await listSchedules();
  const idx = current.findIndex((s) => s.id === schedule.id);
  const next = [...current];
  if (idx >= 0) {
    next[idx] = schedule;
  } else {
    next.unshift(schedule);
  }
  await storageSet(STORAGE_KEYS.SCHEDULES, next);
  return next;
}

export async function deleteSchedule(id: string): Promise<ScheduledTask[]> {
  const current = await listSchedules();
  const next = current.filter((s) => s.id !== id);
  await storageSet(STORAGE_KEYS.SCHEDULES, next);
  return next;
}

export async function listScheduleLogs(): Promise<ScheduleRunLog[]> {
  return storageGet<ScheduleRunLog[]>(STORAGE_KEYS.SCHEDULE_LOGS, []);
}

export async function appendScheduleLog(entry: ScheduleRunLog): Promise<ScheduleRunLog[]> {
  const current = await listScheduleLogs();
  const next = [entry, ...current].slice(0, MAX_SCHEDULE_LOGS);
  await storageSet(STORAGE_KEYS.SCHEDULE_LOGS, next);
  return next;
}
