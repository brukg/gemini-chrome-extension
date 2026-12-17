import { createId } from '../shared/messaging';
import {
  classifyActionRisk,
  describeCaptchaHazard,
  extractHostname,
  isRestrictedUrl,
  shouldRequireApproval,
} from '../shared/safety';
import type {
  ActionRisk,
  ApprovalDecision,
  ConsoleLogEntry,
  ExtensionSettings,
  HumanHandoffRequest,
  PageSnapshot,
  PendingApproval,
  TabInfo,
} from '../shared/types';
import { cdpEvaluateJs, cdpGetFullAXTree, getCdpLogs } from './cdp';
import {
  captureTabScreenshot,
  closeTabById,
  getTargetTab,
  groupTabsInGeminiGroup,
  listWindowTabs,
  navigateTab,
  openNewTab,
  sendToContent,
  switchToTab,
  waitForTabComplete,
} from './tab-manager';

async function capturePostActionSnapshot(
  tabId: number,
  settleMs = 300
): Promise<Record<string, unknown> | null> {
  try {
    if (settleMs > 0) {
      await new Promise((r) => setTimeout(r, settleMs));
    }
    let tab = await chrome.tabs.get(tabId);
    if (tab.status === 'loading') {
      await waitForTabComplete(tabId, 8000).catch(() => {});
      await new Promise((r) => setTimeout(r, 150));
      tab = await chrome.tabs.get(tabId);
    }
    if (isRestrictedUrl(tab.url || '')) {
      return { url: tab.url || '', title: tab.title || '' };
    }
    const snapshot = await sendToContent<PageSnapshot>(tabId, {
      type: 'SNAPSHOT_DOM',
      maxElements: 100,
    });
    return {
      url: snapshot.url,
      title: snapshot.title,
      tree: snapshot.tree,
      totalInteractive: snapshot.totalInteractive,
      scroll: snapshot.scroll,
    };
  } catch {
    return null;
  }
}

export interface ToolExecutionContext {
  runId: string;
  getSettings: () => ExtensionSettings;
  onAllowSite: (host: string) => Promise<void>;
  requestApproval: (approval: PendingApproval) => Promise<ApprovalDecision>;
  requestHumanHandoff: (handoff: HumanHandoffRequest) => Promise<{ resumed: boolean; note?: string }>;
  getActiveTabId: () => number | undefined;
  setActiveTabId: (tabId: number) => void;
}

export interface ToolExecutionResult {
  ok: boolean;
  denied?: boolean;
  risk: ActionRisk;
  data?: Record<string, unknown>;
  error?: string;
  screenshot?: {
    mimeType: string;
    data: string;
    previewDataUrl: string;
  };
}

interface InspectedElement {
  found: boolean;
  tag?: string;
  role?: string;
  label?: string;
  inputType?: string;
  isInsideCaptcha?: boolean;
}

async function resolveTab(ctx: ToolExecutionContext): Promise<TabInfo> {
  const tab = await getTargetTab(ctx.getActiveTabId());
  if (!tab) {
    throw new Error('No browser tab is available.');
  }
  ctx.setActiveTabId(tab.id);
  return tab;
}

async function checkPolicyAndApprove(
  ctx: ToolExecutionContext,
  toolName: string,
  args: Record<string, unknown>,
  tabUrl: string | undefined,
  inspected?: InspectedElement
): Promise<{ allowed: boolean; denied?: boolean; risk: ActionRisk; error?: string }> {
  if (inspected?.isInsideCaptcha) {
    const handoff = await ctx.requestHumanHandoff({
      handoffId: createId('handoff'),
      runId: ctx.runId,
      reason: 'captcha',
      message:
        'Gemini detected a CAPTCHA or anti-bot element. Complete the verification directly in the page, then click Resume.',
      url: tabUrl,
    });
    if (!handoff.resumed) {
      return { allowed: false, denied: true, risk: 'high', error: 'Cancelled during human verification hand-off.' };
    }
    return {
      allowed: false,
      risk: 'high',
      error: 'Human verification completed. Call read_page to inspect the updated page before continuing.',
    };
  }

  const { risk, reason } = classifyActionRisk(toolName, args, {
    url: tabUrl,
    elementText: inspected?.label,
    elementRole: inspected?.role,
    inputType: inspected?.inputType,
  });

  const settings = ctx.getSettings();
  const policy = shouldRequireApproval(risk, tabUrl, settings);

  if (policy.decision === 'block') {
    return { allowed: false, denied: true, risk, error: policy.reason };
  }

  if (policy.decision === 'allow') {
    return { allowed: true, risk };
  }

  const targetHost = extractHostname(tabUrl) ?? undefined;
  const decision = await ctx.requestApproval({
    approvalId: createId('approval'),
    runId: ctx.runId,
    toolName,
    summary: reason,
    risk,
    reason: policy.reason,
    targetHost,
    targetUrl: tabUrl,
    details: args,
  });

  if (decision === 'deny') {
    return {
      allowed: false,
      denied: true,
      risk,
      error: `User denied ${toolName}.`,
    };
  }

  if (decision === 'allow-site' && targetHost && risk === 'write') {
    await ctx.onAllowSite(targetHost);
  }

  return { allowed: true, risk };
}

export async function executeBrowserTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<ToolExecutionResult> {
  try {
    // Tools that don't require an active webpage target first
    if (toolName === 'list_tabs') {
      const tabs = await listWindowTabs();
      return { ok: true, risk: 'read', data: { tabs } };
    }

    if (toolName === 'open_tab') {
      const url = String(args.url || '');
      const gate = await checkPolicyAndApprove(ctx, toolName, args, url);
      if (!gate.allowed) {
        return { ok: false, denied: gate.denied, risk: gate.risk, error: gate.error };
      }
      const tab = await openNewTab({
        url,
        active: args.active !== false,
        groupInGemini: Boolean(args.groupInGemini),
      });
      ctx.setActiveTabId(tab.id);
      return { ok: true, risk: gate.risk, data: { tab } };
    }

    if (toolName === 'switch_tab') {
      const tabId = Number(args.tabId);
      const gate = await checkPolicyAndApprove(ctx, toolName, args, undefined);
      if (!gate.allowed) {
        return { ok: false, denied: gate.denied, risk: gate.risk, error: gate.error };
      }
      const tab = await switchToTab(tabId);
      ctx.setActiveTabId(tab.id);
      return { ok: true, risk: gate.risk, data: { tab } };
    }

    if (toolName === 'close_tab') {
      const tabId = Number(args.tabId);
      const gate = await checkPolicyAndApprove(ctx, toolName, args, undefined);
      if (!gate.allowed) {
        return { ok: false, denied: gate.denied, risk: gate.risk, error: gate.error };
      }
      await closeTabById(tabId);
      return { ok: true, risk: gate.risk, data: { closedTabId: tabId } };
    }

    if (toolName === 'group_tabs') {
      const tabIds = Array.isArray(args.tabIds) ? args.tabIds.map(Number) : [];
      const gate = await checkPolicyAndApprove(ctx, toolName, args, undefined);
      if (!gate.allowed) {
        return { ok: false, denied: gate.denied, risk: gate.risk, error: gate.error };
      }
      const groupId = await groupTabsInGeminiGroup(
        tabIds,
        typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'Gemini'
      );
      return { ok: true, risk: gate.risk, data: { groupId, tabIds } };
    }

    if (toolName === 'request_human_help') {
      const reason =
        args.reason === 'captcha' || args.reason === 'login' ? args.reason : 'user_requested';
      const tab = await getTargetTab(ctx.getActiveTabId());
      const res = await ctx.requestHumanHandoff({
        handoffId: createId('handoff'),
        runId: ctx.runId,
        reason,
        message: String(args.message || 'Please complete the action in the browser and click Resume.'),
        url: tab?.url,
      });
      if (!res.resumed) {
        return { ok: false, denied: true, risk: 'read', error: 'Human assistance was cancelled.' };
      }
      return {
        ok: true,
        risk: 'read',
        data: { resumedByUser: true, note: res.note || '' },
      };
    }

    const tab = await resolveTab(ctx);

    switch (toolName) {
      case 'read_page': {
        const snapshot = await sendToContent<PageSnapshot>(tab.id, {
          type: 'SNAPSHOT_DOM',
          includeAll: Boolean(args.includeAll),
          maxElements: typeof args.maxElements === 'number' ? args.maxElements : undefined,
        });
        const captchaNotice = describeCaptchaHazard(snapshot.hazards);
        return {
          ok: true,
          risk: 'read',
          data: {
            url: snapshot.url,
            title: snapshot.title,
            tree: snapshot.tree,
            totalInteractive: snapshot.totalInteractive,
            truncated: snapshot.truncated,
            hazards: snapshot.hazards,
            scroll: snapshot.scroll,
            ...(captchaNotice ? { captchaWarning: captchaNotice } : {}),
          },
        };
      }

      case 'get_page_text': {
        const res = await sendToContent(tab.id, {
          type: 'GET_PAGE_TEXT',
          selector: typeof args.selector === 'string' ? args.selector : undefined,
          offset: typeof args.offset === 'number' ? args.offset : undefined,
          limit: typeof args.limit === 'number' ? args.limit : undefined,
        });
        return { ok: true, risk: 'read', data: res };
      }

      case 'take_screenshot': {
        const annotate = Boolean(args.annotate);
        const settings = ctx.getSettings();
        let annotationItems: Array<{ ref: string; rect: { x: number; y: number; width: number; height: number } }> = [];
        if (annotate && !tab.restricted) {
          try {
            const snap = await sendToContent<PageSnapshot>(tab.id, { type: 'SNAPSHOT_DOM', maxElements: 80 });
            annotationItems = snap.elements.map((e) => ({ ref: e.ref, rect: e.rect }));
            await sendToContent(tab.id, { type: 'SET_ANNOTATIONS', visible: true, items: annotationItems });
            await new Promise((r) => setTimeout(r, 60));
          } catch {
            // proceed with clean screenshot even if annotations fail
          }
        }
        try {
          const shot = await captureTabScreenshot(tab.id, { enableCdp: settings.enableCdp });
          return {
            ok: true,
            risk: 'read',
            data: {
              captured: true,
              url: tab.url,
              title: tab.title,
              annotatedCount: annotationItems.length,
            },
            screenshot: shot,
          };
        } finally {
          if (annotate && !tab.restricted) {
            await sendToContent(tab.id, { type: 'SET_ANNOTATIONS', visible: false }).catch(() => {});
          }
        }
      }

      case 'get_selected_text': {
        const res = await sendToContent(tab.id, { type: 'GET_SELECTION' });
        return { ok: true, risk: 'read', data: res };
      }

      case 'find_in_page': {
        const res = await sendToContent(tab.id, {
          type: 'FIND',
          query: String(args.query || ''),
        });
        return { ok: true, risk: 'read', data: res };
      }

      case 'get_console_logs': {
        const level = typeof args.level === 'string' ? args.level : 'all';
        const contentRes = await sendToContent<{ logs: ConsoleLogEntry[] }>(tab.id, {
          type: 'GET_CONSOLE_LOGS',
        }).catch(() => ({ logs: [] as ConsoleLogEntry[] }));
        const cdpLogs = ctx.getSettings().enableCdp ? getCdpLogs(tab.id, level) : [];
        const filteredContent =
          level === 'all'
            ? contentRes.logs
            : contentRes.logs.filter((l) => l.level === level);
        const combined = [...filteredContent, ...cdpLogs].sort((a, b) => a.timestamp - b.timestamp);
        return { ok: true, risk: 'read', data: { logs: combined, count: combined.length } };
      }

      case 'get_accessibility_tree': {
        const maxNodes = typeof args.maxNodes === 'number' ? args.maxNodes : 200;
        if (ctx.getSettings().enableCdp) {
          const ax = await cdpGetFullAXTree(tab.id, maxNodes);
          return { ok: true, risk: 'read', data: { source: 'cdp', ...ax } };
        }
        const snap = await sendToContent<PageSnapshot>(tab.id, {
          type: 'SNAPSHOT_DOM',
          includeAll: true,
          maxElements: maxNodes,
        });
        return {
          ok: true,
          risk: 'read',
          data: { source: 'dom', tree: snap.tree, nodeCount: snap.elements.length },
        };
      }

      case 'get_youtube_transcript': {
        const res = await sendToContent(tab.id, { type: 'GET_YOUTUBE_TRANSCRIPT' });
        return { ok: true, risk: 'read', data: res };
      }

      case 'click_element': {
        const inspected = await sendToContent<InspectedElement>(tab.id, {
          type: 'INSPECT_TARGET',
          ref: typeof args.ref === 'string' ? args.ref : undefined,
          selector: typeof args.selector === 'string' ? args.selector : undefined,
          x: typeof args.x === 'number' ? args.x : undefined,
          y: typeof args.y === 'number' ? args.y : undefined,
        });
        const gate = await checkPolicyAndApprove(ctx, toolName, args, tab.url, inspected);
        if (!gate.allowed) {
          return { ok: false, denied: gate.denied, risk: gate.risk, error: gate.error };
        }
        const res = await sendToContent(tab.id, {
          type: 'CLICK',
          ref: typeof args.ref === 'string' ? args.ref : undefined,
          selector: typeof args.selector === 'string' ? args.selector : undefined,
          x: typeof args.x === 'number' ? args.x : undefined,
          y: typeof args.y === 'number' ? args.y : undefined,
          button:
            args.button === 'right' || args.button === 'middle' ? args.button : 'left',
          doubleClick: Boolean(args.doubleClick),
        });
        const pageSnapshot = await capturePostActionSnapshot(tab.id, 350);
        return {
          ok: true,
          risk: gate.risk,
          data: { ...res, ...(pageSnapshot ? { pageSnapshot } : {}) },
        };
      }

      case 'type_text': {
        const inspected = await sendToContent<InspectedElement>(tab.id, {
          type: 'INSPECT_TARGET',
          ref: typeof args.ref === 'string' ? args.ref : undefined,
          selector: typeof args.selector === 'string' ? args.selector : undefined,
        });
        const gate = await checkPolicyAndApprove(ctx, toolName, args, tab.url, inspected);
        if (!gate.allowed) {
          return { ok: false, denied: gate.denied, risk: gate.risk, error: gate.error };
        }
        const res = await sendToContent(tab.id, {
          type: 'TYPE',
          ref: typeof args.ref === 'string' ? args.ref : undefined,
          selector: typeof args.selector === 'string' ? args.selector : undefined,
          text: String(args.text ?? ''),
          clearFirst: args.clearFirst !== false,
          pressEnter: Boolean(args.pressEnter),
        });
        return { ok: true, risk: gate.risk, data: res };
      }

      case 'press_key': {
        const gate = await checkPolicyAndApprove(ctx, toolName, args, tab.url);
        if (!gate.allowed) {
          return { ok: false, denied: gate.denied, risk: gate.risk, error: gate.error };
        }
        const res = await sendToContent(tab.id, {
          type: 'PRESS_KEY',
          key: String(args.key || ''),
          ctrl: Boolean(args.ctrl),
          alt: Boolean(args.alt),
          shift: Boolean(args.shift),
          meta: Boolean(args.meta),
        });
        const pageSnapshot = await capturePostActionSnapshot(tab.id, 250);
        return {
          ok: true,
          risk: gate.risk,
          data: { ...res, ...(pageSnapshot ? { pageSnapshot } : {}) },
        };
      }

      case 'select_option': {
        const inspected = await sendToContent<InspectedElement>(tab.id, {
          type: 'INSPECT_TARGET',
          ref: typeof args.ref === 'string' ? args.ref : undefined,
          selector: typeof args.selector === 'string' ? args.selector : undefined,
        });
        const gate = await checkPolicyAndApprove(ctx, toolName, args, tab.url, inspected);
        if (!gate.allowed) {
          return { ok: false, denied: gate.denied, risk: gate.risk, error: gate.error };
        }
        const res = await sendToContent(tab.id, {
          type: 'SELECT',
          ref: typeof args.ref === 'string' ? args.ref : undefined,
          selector: typeof args.selector === 'string' ? args.selector : undefined,
          value: typeof args.value === 'string' ? args.value : undefined,
          label: typeof args.label === 'string' ? args.label : undefined,
          index: typeof args.index === 'number' ? args.index : undefined,
        });
        const pageSnapshot = await capturePostActionSnapshot(tab.id, 200);
        return {
          ok: true,
          risk: gate.risk,
          data: { ...res, ...(pageSnapshot ? { pageSnapshot } : {}) },
        };
      }

      case 'scroll_page': {
        const gate = await checkPolicyAndApprove(ctx, toolName, args, tab.url);
        if (!gate.allowed) {
          return { ok: false, denied: gate.denied, risk: gate.risk, error: gate.error };
        }
        const dir = args.direction;
        const direction =
          dir === 'up' ||
          dir === 'down' ||
          dir === 'left' ||
          dir === 'right' ||
          dir === 'top' ||
          dir === 'bottom'
            ? dir
            : 'down';
        const res = await sendToContent(tab.id, {
          type: 'SCROLL',
          direction,
          amount: typeof args.amount === 'number' ? args.amount : undefined,
          ref: typeof args.ref === 'string' ? args.ref : undefined,
        });
        const pageSnapshot = await capturePostActionSnapshot(tab.id, 200);
        return {
          ok: true,
          risk: gate.risk,
          data: { ...res, ...(pageSnapshot ? { pageSnapshot } : {}) },
        };
      }

      case 'hover_element': {
        const inspected = await sendToContent<InspectedElement>(tab.id, {
          type: 'INSPECT_TARGET',
          ref: typeof args.ref === 'string' ? args.ref : undefined,
          selector: typeof args.selector === 'string' ? args.selector : undefined,
          x: typeof args.x === 'number' ? args.x : undefined,
          y: typeof args.y === 'number' ? args.y : undefined,
        });
        const gate = await checkPolicyAndApprove(ctx, toolName, args, tab.url, inspected);
        if (!gate.allowed) {
          return { ok: false, denied: gate.denied, risk: gate.risk, error: gate.error };
        }
        const res = await sendToContent(tab.id, {
          type: 'HOVER',
          ref: typeof args.ref === 'string' ? args.ref : undefined,
          selector: typeof args.selector === 'string' ? args.selector : undefined,
          x: typeof args.x === 'number' ? args.x : undefined,
          y: typeof args.y === 'number' ? args.y : undefined,
        });
        return { ok: true, risk: gate.risk, data: res };
      }

      case 'wait': {
        const res = await sendToContent(tab.id, {
          type: 'WAIT_FOR',
          ms: typeof args.ms === 'number' ? args.ms : undefined,
          selector: typeof args.selector === 'string' ? args.selector : undefined,
          text: typeof args.text === 'string' ? args.text : undefined,
        });
        const pageSnapshot = await capturePostActionSnapshot(tab.id, 0);
        return {
          ok: true,
          risk: 'read',
          data: { ...res, ...(pageSnapshot ? { pageSnapshot } : {}) },
        };
      }

      case 'navigate': {
        const url = typeof args.url === 'string' ? args.url : undefined;
        const action =
          args.action === 'back' || args.action === 'forward' || args.action === 'reload'
            ? args.action
            : undefined;
        const gate = await checkPolicyAndApprove(ctx, toolName, args, url || tab.url);
        if (!gate.allowed) {
          return { ok: false, denied: gate.denied, risk: gate.risk, error: gate.error };
        }
        const updatedTab = await navigateTab(tab.id, { url, action });
        ctx.setActiveTabId(updatedTab.id);
        const pageSnapshot = await capturePostActionSnapshot(updatedTab.id, 200);
        return {
          ok: true,
          risk: gate.risk,
          data: { tab: updatedTab, ...(pageSnapshot ? { pageSnapshot } : {}) },
        };
      }

      case 'evaluate_js': {
        const gate = await checkPolicyAndApprove(ctx, toolName, args, tab.url);
        if (!gate.allowed) {
          return { ok: false, denied: gate.denied, risk: gate.risk, error: gate.error };
        }
        const value = await cdpEvaluateJs(tab.id, String(args.code || 'null'));
        return { ok: true, risk: gate.risk, data: { result: value } };
      }

      default:
        return { ok: false, risk: 'high', error: `Unsupported tool "${toolName}".` };
    }
  } catch (err) {
    return {
      ok: false,
      risk: 'read',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
