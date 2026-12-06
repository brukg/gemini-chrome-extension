import { streamBuiltinAi } from '../gemini/builtin-ai';
import {
  streamGenerateContent,
  type StreamGenerateCallbacks,
  type StreamGenerateParams,
  type StreamGenerateResult,
} from '../gemini/client';
import type { ExtensionSettings, WebSessionStatus } from '../shared/types';
import { streamViaGeminiWeb } from './gemini-web';

export function createStreamProvider(
  settings: ExtensionSettings,
  conversationId: string,
  onWebStatusChange?: (status: WebSessionStatus) => void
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

  // Default: 'web' — uses signed-in Chrome gemini.google.com session with zero API key
  return (params, callbacks, signal) =>
    streamViaGeminiWeb(
      {
        conversationId,
        geminiWebUrl: settings.geminiWebUrl,
        onStatusChange: onWebStatusChange,
      },
      params,
      callbacks,
      signal
    );
}
