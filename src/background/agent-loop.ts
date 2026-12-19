import type { StreamGenerateCallbacks, StreamGenerateParams, StreamGenerateResult } from '../gemini/client';
import { appendModelTurn, appendToolResultsTurn, appendUserTurn, pruneOldInlineImages, type ToolTurnResult } from '../gemini/history';
import { ALL_TOOL_DECLARATIONS, buildSystemPrompt, formatToolStepLabel } from '../gemini/tools';
import { createId } from '../shared/messaging';
import type {
  AgentMode,
  Attachment,
  Conversation,
  ExtensionSettings,
  GeminiPart,
  TabInfo,
  ToolStep,
  UIMessage,
} from '../shared/types';
import type { ToolExecutionResult } from './tool-executor';

export interface AgentLoopDependencies {
  streamGenerate: (
    params: StreamGenerateParams,
    callbacks: StreamGenerateCallbacks,
    signal?: AbortSignal
  ) => Promise<StreamGenerateResult>;
  executeTool: (toolName: string, args: Record<string, unknown>) => Promise<ToolExecutionResult>;
  setOverlay: (active: boolean, statusText?: string) => Promise<void>;
  saveConversation: (conversation: Conversation) => Promise<void>;
  onTextDelta?: (delta: string) => void;
  onThoughtDelta?: (delta: string) => void;
  onToolStart?: (step: ToolStep) => void;
  onToolEnd?: (step: ToolStep) => void;
  onConversationUpdate?: (conversation: Conversation) => void;
}

export interface AgentRunInput {
  conversation: Conversation;
  userText: string;
  attachments: Attachment[];
  pageContextPrompt?: string;
  mode: AgentMode;
  model: string;
  settings: ExtensionSettings;
  activeTab: TabInfo | null;
  attachedTabs: TabInfo[];
  signal: AbortSignal;
}

export async function runAgentTurn(
  deps: AgentLoopDependencies,
  input: AgentRunInput
): Promise<Conversation> {
  const { conversation, userText, attachments, pageContextPrompt, mode, model, settings, signal } =
    input;

  const userMsg: UIMessage = {
    id: createId('msg'),
    role: 'user',
    text: userText,
    attachments: attachments.length > 0 ? attachments : undefined,
    timestamp: Date.now(),
  };

  const modelMsg: UIMessage = {
    id: createId('msg'),
    role: 'model',
    text: '',
    thought: '',
    toolSteps: [],
    timestamp: Date.now(),
  };

  conversation.mode = mode;
  conversation.model = model;
  conversation.updatedAt = Date.now();
  if (conversation.uiMessages.length === 0) {
    conversation.title = userText.trim().slice(0, 60) || 'New Chat';
  }
  conversation.uiMessages = [...conversation.uiMessages, userMsg, modelMsg];

  const userParts: GeminiPart[] = [];
  const fullTextPrompt = pageContextPrompt
    ? `${pageContextPrompt}\n\n---\nUser request:\n${userText}`
    : userText;
  userParts.push({ text: fullTextPrompt });

  for (const att of attachments) {
    if ((att.kind === 'image' || att.kind === 'file') && att.data && att.mimeType) {
      userParts.push({
        inlineData: {
          mimeType: att.mimeType,
          data: att.data,
        },
      });
    }
  }

  conversation.apiContents = appendUserTurn(conversation.apiContents, userParts);
  await deps.saveConversation(conversation);
  deps.onConversationUpdate?.(structuredClone(conversation));

  const systemPrompt = buildSystemPrompt({
    mode,
    activeTab: input.activeTab,
    attachedTabs: input.attachedTabs,
    customInstructions: settings.systemInstructions,
    memories: settings.memories,
  });

  const tools = mode === 'agent' ? ALL_TOOL_DECLARATIONS : [];
  const isUnlimited = !settings.maxSteps || settings.maxSteps <= 0;
  const maxSteps = isUnlimited
    ? Number.POSITIVE_INFINITY
    : Math.max(1, Math.min(settings.maxSteps, 1000));

  try {
    if (mode === 'agent') {
      await deps.setOverlay(true, 'Thinking...');
    }

    for (let stepIndex = 0; stepIndex < maxSteps; stepIndex++) {
      if (signal.aborted) {
        modelMsg.stopped = true;
        break;
      }

      const prunedContents = pruneOldInlineImages(conversation.apiContents, 2);

      const response = await deps.streamGenerate(
        {
          apiKey: settings.apiKey,
          baseUrl: settings.baseUrl,
          model,
          contents: prunedContents,
          systemPrompt,
          tools,
          thinkingLevel: settings.thinkingLevel,
          remainingSteps: isUnlimited ? undefined : maxSteps - stepIndex,
        },
        {
          onTextDelta: (delta) => {
            modelMsg.text += delta;
            deps.onTextDelta?.(delta);
          },
          onThoughtDelta: (delta) => {
            modelMsg.thought = (modelMsg.thought || '') + delta;
            deps.onThoughtDelta?.(delta);
          },
        },
        signal
      );

      if (response.usage) {
        modelMsg.usage = response.usage;
      }
      if (response.webThreadUrl) {
        conversation.webThreadUrl = response.webThreadUrl;
      }
      if (response.webChatMetadata) {
        const sameCid =
          Boolean(conversation.webChatMetadata?.cid) &&
          conversation.webChatMetadata?.cid === response.webChatMetadata.cid;
        conversation.webChatMetadata = {
          ...response.webChatMetadata,
          syncedWebTitle:
            response.webChatMetadata.syncedWebTitle ??
            (sameCid ? conversation.webChatMetadata?.syncedWebTitle : undefined),
        };
      }
      if (response.generatedImages && response.generatedImages.length > 0) {
        modelMsg.generatedImages = [
          ...(modelMsg.generatedImages || []),
          ...response.generatedImages,
        ];
      }

      conversation.apiContents = appendModelTurn(conversation.apiContents, response.rawModelParts);
      conversation.updatedAt = Date.now();
      await deps.saveConversation(conversation);

      if (response.functionCalls.length === 0 || mode !== 'agent') {
        break;
      }

      const turnToolResults: ToolTurnResult[] = [];

      for (const call of response.functionCalls) {
        if (signal.aborted) {
          modelMsg.stopped = true;
          break;
        }

        const label = formatToolStepLabel(call.name, call.args || {});
        const toolStep: ToolStep = {
          id: call.id || createId('tool'),
          toolName: call.name,
          label,
          args: call.args || {},
          status: 'running',
          risk: 'read',
        };

        modelMsg.toolSteps = [...(modelMsg.toolSteps || []), toolStep];
        deps.onToolStart?.(structuredClone(toolStep));

        if (mode === 'agent') {
          await deps.setOverlay(true, label);
        }

        const startMs = Date.now();
        const result = await deps.executeTool(call.name, call.args || {});
        const durationMs = Date.now() - startMs;

        toolStep.durationMs = durationMs;
        toolStep.risk = result.risk;
        toolStep.status = result.ok ? 'success' : result.denied ? 'denied' : 'error';
        toolStep.outputData = result.data;
        toolStep.error = result.error;
        if (result.screenshot) {
          toolStep.screenshotDataUrl = result.screenshot.previewDataUrl;
        }
        toolStep.outputSummary = result.ok
          ? 'Completed'
          : result.denied
          ? result.error || 'Denied by user'
          : result.error || 'Failed';

        deps.onToolEnd?.(structuredClone(toolStep));

        turnToolResults.push({
          id: call.id,
          name: call.name,
          response: result.ok
            ? { ok: true, ...(result.data ?? {}) }
            : { ok: false, error: result.error || 'Tool execution failed', denied: Boolean(result.denied) },
          inlineImages: result.screenshot
            ? [{ mimeType: result.screenshot.mimeType, data: result.screenshot.data }]
            : undefined,
        });
      }

      if (turnToolResults.length > 0) {
        conversation.apiContents = appendToolResultsTurn(conversation.apiContents, turnToolResults);
        conversation.updatedAt = Date.now();
        await deps.saveConversation(conversation);
        deps.onConversationUpdate?.(structuredClone(conversation));
      }

      if (signal.aborted) {
        modelMsg.stopped = true;
        break;
      }

      if (!isUnlimited && stepIndex === maxSteps - 1) {
        modelMsg.text += `\n\n_Reached maximum autonomous step limit (${maxSteps})._`;
      }
    }
  } catch (err) {
    if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      modelMsg.stopped = true;
    } else {
      modelMsg.error = err instanceof Error ? err.message : String(err);
      throw err;
    }
  } finally {
    await deps.setOverlay(false).catch(() => {});
    conversation.updatedAt = Date.now();
    await deps.saveConversation(conversation).catch(() => {});
    deps.onConversationUpdate?.(structuredClone(conversation));
  }

  return conversation;
}
