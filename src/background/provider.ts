import { streamBuiltinAi } from '../gemini/builtin-ai';
import {
  streamGenerateContent,
  type StreamGenerateCallbacks,
  type StreamGenerateParams,
  type StreamGenerateResult,
} from '../gemini/client';
import type {
  ExtensionSettings,
  WebChatMetadata,
  WebSessionStatus,
  WebToolMode,
} from '../shared/types';
import { streamViaGeminiWeb } from './gemini-web';

export function createStreamProvider(
  settings: ExtensionSettings,
  conversationId: string,
  opts: {
    existingWebThreadUrl?: string;
    existingWebChatMetadata?: WebChatMetadata;
    getWebThreadUrl?: () => string | undefined;
    getWebChatMetadata?: () => WebChatMetadata | undefined;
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

  // Default: 'web' — runs directly in background using signed-in Chrome Gemini cookies (zero tabs)
  return (params, callbacks, signal) =>
    streamViaGeminiWeb(
      {
        conversationId,
        existingWebThreadUrl: opts.getWebThreadUrl?.() ?? opts.existingWebThreadUrl,
        existingWebChatMetadata: opts.getWebChatMetadata?.() ?? opts.existingWebChatMetadata,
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
