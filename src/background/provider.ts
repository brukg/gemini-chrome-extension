import { streamBuiltinAi } from '../gemini/builtin-ai';
import {
  streamGenerateContent,
  type StreamGenerateCallbacks,
  type StreamGenerateParams,
  type StreamGenerateResult,
} from '../gemini/client';
import type { ExtensionSettings, WebSessionStatus, WebToolMode } from '../shared/types';
import { streamViaGeminiWeb } from './gemini-web';

export function createStreamProvider(
  settings: ExtensionSettings,
  conversationId: string,
  opts: {
    existingWebThreadUrl?: string;
    webModel?: string;
    activeTools?: WebToolMode[];
    onWebStatusChange?: (status: WebSessionStatus) => void;
  } = {}
): (
  params: StreamGenerateParams,
  callbacks: StreamGenerateCallbacks,
  signal?: AbortSignal
) => Promise<StreamGenerateResult> {
  if (settings.authProvider === 'builtin') {
    return (params, callbacks, signal) => streamBuiltinAi(params, callbacks, signal);
  }

  if (settings.authProvider === 'api') {
    return (params, callbacks, signal) => streamGenerateContent(params, callbacks, signal);
  }

  // Default: 'web' — uses dedicated pinned Chrome gemini.google.com tab with isolated threads
  return (params, callbacks, signal) =>
    streamViaGeminiWeb(
      {
        conversationId,
        existingWebThreadUrl: opts.existingWebThreadUrl,
        geminiWebUrl: settings.geminiWebUrl,
        webModel: opts.webModel || settings.webModel,
        activeTools: opts.activeTools,
        onStatusChange: opts.onWebStatusChange,
      },
      params,
      callbacks,
      signal
    );
}
