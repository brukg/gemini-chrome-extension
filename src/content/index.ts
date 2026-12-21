import type { ContentRequest, ContentResponse } from '../shared/types';
import {
  clickElement,
  findInPage,
  getSelectedText,
  hoverElement,
  inspectTarget,
  pressKey,
  scrollPage,
  selectOption,
  typeText,
  waitForCondition,
} from './actions';
import { getCapturedConsoleLogs, installConsoleCapture } from './console-capture';
import { captureDomSnapshot, extractPageText, OVERLAY_ROOT_ID } from './dom-snapshot';
import { setAgentActiveOverlay, setSetOfMarkBadges, startRegionSelection } from './overlay';
import { installQuickCheck, setQuickCheckConfig } from './quick-check';
import { startWorkflowRecording, stopWorkflowRecording } from './recorder';
import {
  installSelectionToolbar,
  setSelectionToolbarEnabled,
  showQuickCardConversation,
  updateSelectionInlineResult,
} from './selection-toolbar';
import { extractYouTubeTranscript, seekYouTubeVideo } from './youtube-extractor';

declare global {
  interface Window {
    __GEMINI_CHROME_EXT_LOADED__?: boolean;
  }
}

async function handleContentRequest(req: ContentRequest): Promise<ContentResponse> {
  try {
    switch (req.type) {
      case 'PING':
        return { ok: true, data: { pong: true, url: location.href } };
      case 'SNAPSHOT_DOM':
        return {
          ok: true,
          data: captureDomSnapshot({
            includeAll: req.includeAll,
            maxElements: req.maxElements,
          }) as unknown as Record<string, unknown>,
        };
      case 'GET_PAGE_TEXT':
        return {
          ok: true,
          data: extractPageText({
            selector: req.selector,
            offset: req.offset,
            limit: req.limit,
          }),
        };
      case 'INSPECT_TARGET':
        return {
          ok: true,
          data: inspectTarget({ ref: req.ref, selector: req.selector, x: req.x, y: req.y }),
        };
      case 'CLICK':
        return {
          ok: true,
          data: clickElement({
            ref: req.ref,
            selector: req.selector,
            x: req.x,
            y: req.y,
            button: req.button,
            doubleClick: req.doubleClick,
          }),
        };
      case 'TYPE':
        return {
          ok: true,
          data: typeText({
            ref: req.ref,
            selector: req.selector,
            text: req.text,
            clearFirst: req.clearFirst,
            pressEnter: req.pressEnter,
          }),
        };
      case 'PRESS_KEY':
        return {
          ok: true,
          data: pressKey(req),
        };
      case 'SELECT':
        return {
          ok: true,
          data: selectOption(req),
        };
      case 'SCROLL':
        return {
          ok: true,
          data: scrollPage(req),
        };
      case 'HOVER':
        return {
          ok: true,
          data: hoverElement(req),
        };
      case 'FIND':
        return {
          ok: true,
          data: findInPage(req.query),
        };
      case 'GET_SELECTION':
        return {
          ok: true,
          data: getSelectedText(),
        };
      case 'WAIT_FOR':
        return {
          ok: true,
          data: await waitForCondition(req),
        };
      case 'SET_AGENT_OVERLAY':
        setAgentActiveOverlay(req.active, req.statusText);
        return { ok: true, data: { active: req.active } };
      case 'SET_ANNOTATIONS':
        setSetOfMarkBadges(req.visible, req.items ?? []);
        return { ok: true, data: { visible: req.visible } };
      case 'START_REGION_SELECT': {
        const region = await startRegionSelection();
        return { ok: true, data: { region } };
      }
      case 'START_RECORDING':
        startWorkflowRecording();
        return { ok: true, data: { recording: true } };
      case 'STOP_RECORDING':
        return { ok: true, data: { steps: stopWorkflowRecording() } };
      case 'GET_CONSOLE_LOGS':
        return { ok: true, data: { logs: getCapturedConsoleLogs() } };
      case 'GET_YOUTUBE_TRANSCRIPT':
        return { ok: true, data: await extractYouTubeTranscript() };
      case 'SEEK_YOUTUBE':
        return { ok: true, data: seekYouTubeVideo(req.seconds) };
      case 'SET_SELECTION_TOOLBAR':
        setSelectionToolbarEnabled(req.enabled);
        return { ok: true, data: { enabled: req.enabled } };
      case 'SET_QUICK_CHECK_CONFIG':
        setQuickCheckConfig({
          enabled: req.enabled,
          universalEnabled: req.universalEnabled,
          displayMode: req.displayMode,
        });
        return {
          ok: true,
          data: { enabled: req.enabled, universalEnabled: req.universalEnabled },
        };
      case 'SHOW_QUICK_CARD_CONVERSATION':
        showQuickCardConversation({
          conversationId: req.conversationId,
          title: req.title,
          messages: req.messages,
          activeRunId: req.activeRunId,
        });
        return { ok: true, data: { shown: true } };
      case 'SELECTION_INLINE_UPDATE':
        updateSelectionInlineResult(req);
        return { ok: true, data: { updated: true } };
      default:
        return { ok: false, error: `Unknown content request type` };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

if (!window.__GEMINI_CHROME_EXT_LOADED__) {
  window.__GEMINI_CHROME_EXT_LOADED__ = true;
  document.getElementById(OVERLAY_ROOT_ID)?.remove();
  installConsoleCapture();
  installSelectionToolbar();
  installQuickCheck();

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    chrome.storage.local
      .get('gemini_chrome_settings')
      .then((res) => {
        const s = res.gemini_chrome_settings as
          | {
              floatingSelectionToolbar?: boolean;
              quickCheckButtons?: boolean;
              universalQuickCheck?: boolean;
              quickCheckDisplayMode?: 'inline' | 'popup';
            }
          | undefined;
        if (s && typeof s.floatingSelectionToolbar === 'boolean') {
          setSelectionToolbarEnabled(s.floatingSelectionToolbar);
        }
        if (s) {
          setQuickCheckConfig({
            enabled: s.quickCheckButtons,
            universalEnabled: s.universalQuickCheck,
            displayMode: s.quickCheckDisplayMode,
          });
        }
      })
      .catch(() => {});

    chrome.storage.onChanged?.addListener((changes, area) => {
      if (area === 'local' && changes.gemini_chrome_settings?.newValue) {
        const s = changes.gemini_chrome_settings.newValue as {
          floatingSelectionToolbar?: boolean;
          quickCheckButtons?: boolean;
          universalQuickCheck?: boolean;
          quickCheckDisplayMode?: 'inline' | 'popup';
        };
        if (typeof s.floatingSelectionToolbar === 'boolean') {
          setSelectionToolbarEnabled(s.floatingSelectionToolbar);
        }
        setQuickCheckConfig({
          enabled: s.quickCheckButtons,
          universalEnabled: s.universalQuickCheck,
          displayMode: s.quickCheckDisplayMode,
        });
      }
    });
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object' || !('type' in message)) {
        return false;
      }
      void handleContentRequest(message as ContentRequest).then(sendResponse);
      return true;
    });
  }
}
