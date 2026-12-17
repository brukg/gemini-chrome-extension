import { createId, SCHEDULE_ALARM_PREFIX } from '../shared/messaging';
import { isSafeNavigationUrl } from '../shared/safety';
import {
  appendScheduleLog,
  getSettings,
  listSchedules,
  saveConversation,
  saveSchedule,
  updateSitePermission,
} from '../shared/storage';
import type { Conversation, ScheduleRunLog, ScheduledTask } from '../shared/types';
import { runAgentTurn } from './agent-loop';
import { createStreamProvider } from './provider';
import { getTargetTab, openNewTab, sendToContent } from './tab-manager';
import { executeBrowserTool } from './tool-executor';

export async function syncSchedulesToAlarms(): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.alarms) return;

  const existingAlarms = await chrome.alarms.getAll();
  for (const alarm of existingAlarms) {
    if (alarm.name.startsWith(SCHEDULE_ALARM_PREFIX)) {
      await chrome.alarms.clear(alarm.name);
    }
  }

  const schedules = await listSchedules();
  for (const task of schedules) {
    if (!task.enabled) continue;
    const periodInMinutes = Math.max(1, Math.round(task.intervalMinutes));
    chrome.alarms.create(`${SCHEDULE_ALARM_PREFIX}${task.id}`, {
      delayInMinutes: periodInMinutes,
      periodInMinutes,
    });
  }
}

export async function executeScheduledTask(
  scheduleId: string,
  onCompleted?: (schedules: ScheduledTask[], logs: ScheduleRunLog[]) => void
): Promise<ScheduleRunLog> {
  const schedules = await listSchedules();
  const task = schedules.find((s) => s.id === scheduleId);
  if (!task) {
    throw new Error(`Scheduled task "${scheduleId}" was not found.`);
  }

  const settings = await getSettings();
  if (settings.authProvider === 'api' && !settings.apiKey) {
    const failLog: ScheduleRunLog = {
      id: createId('schedlog'),
      scheduleId: task.id,
      scheduleName: task.name,
      timestamp: Date.now(),
      ok: false,
      summary: 'Skipped: Gemini API key is not configured for API provider.',
      error: 'Missing API key',
    };
    const logs = await appendScheduleLog(failLog);
    onCompleted?.(schedules, logs);
    return failLog;
  }

  let activeTabId: number | undefined;
  let activeTab = await getTargetTab();
  if (task.targetUrl && isSafeNavigationUrl(task.targetUrl)) {
    activeTab = await openNewTab({ url: task.targetUrl, active: false, groupInGemini: true });
  }
  activeTabId = activeTab?.id;

  const conversation: Conversation = {
    id: createId('conv'),
    title: `[Scheduled] ${task.name}`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    mode: 'agent',
    model: settings.model,
    uiMessages: [],
    apiContents: [],
  };

  const controller = new AbortController();
  const headlessSettings = {
    ...settings,
    permissionMode: task.permissionMode,
  };

  let logEntry: ScheduleRunLog;
  try {
    const streamProvider = createStreamProvider(headlessSettings, conversation.id, {
      getWebThreadUrl: () => conversation.webThreadUrl,
      getWebChatMetadata: () => conversation.webChatMetadata,
    });
    const resultConv = await runAgentTurn(
      {
        streamGenerate: streamProvider,
        executeTool: (name, args) =>
          executeBrowserTool(name, args, {
            runId: createId('schedrun'),
            getSettings: () => headlessSettings,
            onAllowSite: async (host) => {
              await updateSitePermission(host, 'auto-safe');
            },
            requestApproval: async () => 'deny', // Headless scheduled runs never auto-approve gated high-risk actions
            requestHumanHandoff: async () => ({ resumed: false }),
            getActiveTabId: () => activeTabId,
            setActiveTabId: (id) => {
              activeTabId = id;
            },
          }),
        setOverlay: async (active, statusText) => {
          if (typeof activeTabId === 'number') {
            await sendToContent(activeTabId, {
              type: 'SET_AGENT_OVERLAY',
              active,
              statusText,
            }).catch(() => {});
          }
        },
        saveConversation: async (conv) => {
          await saveConversation(conv);
        },
      },
      {
        conversation,
        userText: task.prompt,
        attachments: [],
        mode: 'agent',
        model: settings.model,
        settings: headlessSettings,
        activeTab,
        attachedTabs: [],
        signal: controller.signal,
      }
    );

    const lastMsg = resultConv.uiMessages[resultConv.uiMessages.length - 1];
    const summary = (lastMsg?.text || 'Scheduled task finished.').slice(0, 400);

    logEntry = {
      id: createId('schedlog'),
      scheduleId: task.id,
      scheduleName: task.name,
      timestamp: Date.now(),
      ok: true,
      summary,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logEntry = {
      id: createId('schedlog'),
      scheduleId: task.id,
      scheduleName: task.name,
      timestamp: Date.now(),
      ok: false,
      summary: `Failed: ${msg}`,
      error: msg,
    };
  }

  const nextRunAt = task.enabled ? Date.now() + task.intervalMinutes * 60_000 : undefined;
  const updatedSchedules = await saveSchedule({
    ...task,
    lastRunAt: Date.now(),
    nextRunAt,
  });
  const logs = await appendScheduleLog(logEntry);

  if (chrome.notifications?.create) {
    chrome.notifications.create(`gemini-sched-${logEntry.id}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
      title: `Gemini Scheduled Task: ${task.name}`,
      message: logEntry.summary.slice(0, 180),
    });
  }

  onCompleted?.(updatedSchedules, logs);
  return logEntry;
}
