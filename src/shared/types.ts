export type AuthProvider = 'web' | 'builtin' | 'api';
export type PermissionMode = 'ask' | 'auto-safe' | 'auto';
export type AgentMode = 'ask' | 'agent';
export type ThinkingLevel = 'off' | 'low' | 'medium' | 'high';
export type ThemeMode = 'system' | 'light' | 'dark';
export type ActionRisk = 'read' | 'write' | 'high';
export type SitePermissionOverride = 'auto-safe' | 'blocked';
export type WebToolMode = 'deep_research' | 'canvas' | 'create_image' | 'guided_learning';
export type QuickCheckDisplayMode = 'inline' | 'popup';
export type QuickCheckAction = 'fact_check' | 'summarize' | 'explain' | 'reply' | 'ask';
export type QuickCheckPlatform = 'x' | 'linkedin' | 'reddit' | 'hackernews' | 'github' | 'article';

export interface QuickCheckTarget {
  platform: QuickCheckPlatform;
  author?: string;
  handle?: string;
  timestamp?: string;
  title?: string;
  text: string;
  quotedText?: string;
  url: string;
  sourceLabel: string;
}

export interface WebChatMetadata {
  cid: string;
  rid: string;
  rcid: string;
  contextStr?: string;
  turnIndex?: number;
  toolsBootstrapped?: boolean;
  syncedWebTitle?: string;
}

export interface WebModelOption {
  id: string;
  name: string;
  description?: string;
  active?: boolean;
  modelId?: string;
  capacity?: number;
  capacityField?: number;
  modelNumber?: number;
  aliases?: string[];
  isAvailable?: boolean;
}

export interface MemoryFact {
  id: string;
  text: string;
  createdAt: number;
}

export interface WebSessionStatus {
  state: 'unknown' | 'connected' | 'connecting' | 'needs_signin' | 'error';
  message?: string;
  currentModel?: string;
  availableModels?: WebModelOption[];
  activeTools?: WebToolMode[];
}

export interface ModelOption {
  id: string;
  name: string;
  description: string;
  badge?: string;
  supportsThinking?: boolean;
  custom?: boolean;
}

export interface ExtensionSettings {
  authProvider: AuthProvider;
  geminiWebUrl: string;
  webModel: string;
  webChatTitlePrefix: string;
  apiKey: string;
  baseUrl: string;
  model: string;
  customModels: ModelOption[];
  fetchedModels: ModelOption[];
  thinkingLevel: ThinkingLevel;
  permissionMode: PermissionMode;
  defaultMode: AgentMode;
  enableCdp: boolean;
  autoAttachPageContext: boolean;
  floatingSelectionToolbar: boolean;
  quickCheckButtons: boolean;
  universalQuickCheck: boolean;
  quickCheckDisplayMode: QuickCheckDisplayMode;
  maxSteps: number;
  maxStepsVersion?: number;
  theme: ThemeMode;
  sitePermissions: Record<string, SitePermissionOverride>;
  blockedDomains: string[];
  systemInstructions: string;
  memories: MemoryFact[];
}

export interface GeminiInlineData {
  mimeType: string;
  data: string;
}

export interface GeminiFunctionCall {
  id?: string;
  name: string;
  args: Record<string, unknown>;
}

export interface GeminiFunctionResponse {
  id?: string;
  name: string;
  response: Record<string, unknown>;
}

export interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  inlineData?: GeminiInlineData;
  functionCall?: GeminiFunctionCall;
  functionResponse?: GeminiFunctionResponse;
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export type GeminiSchemaType = 'OBJECT' | 'STRING' | 'NUMBER' | 'INTEGER' | 'BOOLEAN' | 'ARRAY';

export interface GeminiSchema {
  type: GeminiSchemaType;
  description?: string;
  properties?: Record<string, GeminiSchema>;
  required?: string[];
  items?: GeminiSchema;
  enum?: string[];
}

export interface GeminiFunctionDeclaration {
  name: string;
  description: string;
  parameters: GeminiSchema;
}

export interface GeminiUsageMetadata {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
  thoughtsTokenCount?: number;
}

export interface Attachment {
  id: string;
  kind: 'image' | 'file' | 'tab' | 'selection' | 'console' | 'youtube';
  name: string;
  mimeType?: string;
  data?: string;
  previewDataUrl?: string;
  textContent?: string;
  sizeBytes?: number;
  meta?: string;
  tabId?: number;
  url?: string;
}

export interface ToolStep {
  id: string;
  toolName: string;
  label: string;
  args: Record<string, unknown>;
  status: 'running' | 'success' | 'error' | 'denied';
  durationMs?: number;
  outputSummary?: string;
  outputData?: Record<string, unknown>;
  error?: string;
  screenshotDataUrl?: string;
  risk: ActionRisk;
}

export interface UIMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  thought?: string;
  attachments?: Attachment[];
  toolSteps?: ToolStep[];
  generatedImages?: Array<{ url: string; alt?: string }>;
  timestamp: number;
  usage?: GeminiUsageMetadata;
  error?: string;
  stopped?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  mode: AgentMode;
  model: string;
  webThreadUrl?: string;
  webChatMetadata?: WebChatMetadata;
  uiMessages: UIMessage[];
  apiContents: GeminiContent[];
}

export interface TabInfo {
  id: number;
  windowId: number;
  title: string;
  url: string;
  favIconUrl?: string;
  active: boolean;
  groupId: number;
  restricted: boolean;
}

export interface PendingApproval {
  approvalId: string;
  runId: string;
  toolName: string;
  summary: string;
  risk: ActionRisk;
  reason: string;
  targetHost?: string;
  targetUrl?: string;
  details?: Record<string, unknown>;
}

export interface HumanHandoffRequest {
  handoffId: string;
  runId: string;
  reason: 'captcha' | 'login' | 'user_requested';
  message: string;
  url?: string;
}

export interface RecordedStep {
  id: string;
  type: 'click' | 'type' | 'select' | 'press_key' | 'navigate';
  description: string;
  selector?: string;
  label?: string;
  value?: string;
  key?: string;
  url?: string;
  timestamp: number;
}

export interface WorkflowShortcut {
  id: string;
  command: string;
  title: string;
  description: string;
  prompt: string;
  steps?: RecordedStep[];
  mode: AgentMode;
  pinned?: boolean;
  builtIn?: boolean;
  createdAt: number;
}

export interface ScheduledTask {
  id: string;
  name: string;
  prompt: string;
  targetUrl?: string;
  intervalMinutes: number;
  permissionMode: PermissionMode;
  enabled: boolean;
  lastRunAt?: number;
  nextRunAt?: number;
  createdAt: number;
}

export interface ScheduleRunLog {
  id: string;
  scheduleId: string;
  scheduleName: string;
  timestamp: number;
  ok: boolean;
  summary: string;
  error?: string;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SnapshotElement {
  ref: string;
  tag: string;
  role: string;
  label: string;
  inputType?: string;
  value?: string;
  checked?: boolean;
  disabled?: boolean;
  expanded?: boolean;
  selected?: boolean;
  rect: Rect;
}

export interface HazardReport {
  hasCaptcha: boolean;
  captchaType?: string;
  hasPasswordField: boolean;
}

export interface PageSnapshot {
  url: string;
  title: string;
  tree: string;
  elements: SnapshotElement[];
  totalInteractive: number;
  truncated: boolean;
  hazards: HazardReport;
  scroll: {
    x: number;
    y: number;
    maxX: number;
    maxY: number;
    viewportWidth: number;
    viewportHeight: number;
  };
}

export interface ConsoleLogEntry {
  level: 'log' | 'info' | 'warn' | 'error';
  source: 'content' | 'cdp' | 'network';
  text: string;
  timestamp: number;
  url?: string;
}

export interface ActiveRunInfo {
  runId: string;
  conversationId: string;
  status: 'running' | 'awaiting_approval' | 'awaiting_handoff';
  statusText: string;
}

export interface QueuedPanelAction {
  id: string;
  prompt?: string;
  autoSend?: boolean;
  attachScreenshot?: boolean;
  mode?: AgentMode;
  createdAt: number;
}

export type ApprovalDecision = 'approve' | 'allow-site' | 'deny';

export interface ExtensionStateSnapshot {
  settings: ExtensionSettings;
  webSession: WebSessionStatus;
  conversations: Conversation[];
  activeConversationId: string | null;
  shortcuts: WorkflowShortcut[];
  schedules: ScheduledTask[];
  scheduleLogs: ScheduleRunLog[];
  activeTab: TabInfo | null;
  openTabs: TabInfo[];
  lastNormalWindowId?: number | null;
  activeRun: ActiveRunInfo | null;
  pendingApproval: PendingApproval | null;
  pendingHandoff: HumanHandoffRequest | null;
  recording: { active: boolean; tabId: number | null; steps: RecordedStep[] };
  queuedAction: QueuedPanelAction | null;
}

export type PanelToBackgroundMessage =
  | { type: 'PING' }
  | { type: 'GET_STATE' }
  | { type: 'CHECK_WEB_SESSION'; ensureTab?: boolean }
  | { type: 'OPEN_GEMINI_SIGNIN' }
  | { type: 'START_NEW_WEB_CHAT' }
  | { type: 'LIST_WEB_MODELS'; openMenu?: boolean }
  | { type: 'SELECT_WEB_MODEL'; modelName: string }
  | { type: 'OPEN_GEMINI_DRIVE_PICKER' }
  | { type: 'ATTACH_CURRENT_PAGE'; tabId?: number }
  | { type: 'ATTACH_SELECTION'; tabId?: number }
  | { type: 'ATTACH_CONSOLE_LOGS'; tabId?: number }
  | { type: 'ATTACH_YOUTUBE_TRANSCRIPT'; tabId?: number }
  | { type: 'CAPTURE_ANNOTATED_SCREENSHOT'; tabId?: number }
  | { type: 'SEEK_YOUTUBE_VIDEO'; seconds: number; tabId?: number }
  | {
      type: 'SEND_MESSAGE';
      conversationId?: string;
      text: string;
      mode: AgentMode;
      model: string;
      webModel?: string;
      activeTools?: WebToolMode[];
      permissionMode: PermissionMode;
      attachments: Attachment[];
      attachedTabIds: number[];
      autoAttachPageContext: boolean;
    }
  | { type: 'ABORT_RUN'; runId?: string }
  | { type: 'APPROVAL_DECISION'; approvalId: string; decision: ApprovalDecision }
  | { type: 'HANDOFF_RESUME'; handoffId: string; resume: boolean; note?: string }
  | { type: 'CAPTURE_SCREENSHOT'; tabId?: number }
  | { type: 'START_REGION_SNIP'; tabId?: number }
  | { type: 'GROUP_TABS'; tabIds: number[]; title?: string }
  | { type: 'START_RECORDING'; tabId?: number }
  | { type: 'STOP_RECORDING' }
  | { type: 'TEST_CONNECTION'; apiKey: string; baseUrl: string }
  | { type: 'SYNC_MODELS'; apiKey?: string; baseUrl?: string }
  | { type: 'UPDATE_SETTINGS'; settings: Partial<ExtensionSettings> }
  | { type: 'DETACH_TO_POPUP'; conversationId?: string }
  | { type: 'SET_ACTIVE_CONVERSATION'; conversationId: string | null }
  | { type: 'DELETE_CONVERSATION'; conversationId: string }
  | { type: 'SAVE_SHORTCUT'; shortcut: WorkflowShortcut }
  | { type: 'DELETE_SHORTCUT'; shortcutId: string }
  | { type: 'SAVE_SCHEDULE'; schedule: ScheduledTask }
  | { type: 'DELETE_SCHEDULE'; scheduleId: string }
  | { type: 'RUN_SCHEDULE_NOW'; scheduleId: string }
  | { type: 'CONSUME_QUEUED_ACTION'; actionId: string };

export type BackgroundToPanelEvent =
  | { type: 'PONG' }
  | { type: 'STATE_SNAPSHOT'; state: ExtensionStateSnapshot }
  | { type: 'SETTINGS_UPDATED'; settings: ExtensionSettings }
  | { type: 'WEB_SESSION_UPDATED'; status: WebSessionStatus }
  | { type: 'WEB_MODELS_UPDATED'; currentModel?: string; models: WebModelOption[] }
  | { type: 'ATTACHMENT_ADDED'; attachment: Attachment }
  | { type: 'CONVERSATION_UPDATED'; conversation: Conversation }
  | { type: 'ACTIVE_TAB_CHANGED'; activeTab: TabInfo | null; openTabs: TabInfo[] }
  | { type: 'RUN_STARTED'; runId: string; conversationId: string; statusText: string }
  | { type: 'TEXT_DELTA'; runId: string; conversationId: string; delta: string }
  | { type: 'THOUGHT_DELTA'; runId: string; conversationId: string; delta: string }
  | { type: 'TOOL_START'; runId: string; conversationId: string; step: ToolStep }
  | { type: 'TOOL_END'; runId: string; conversationId: string; step: ToolStep }
  | { type: 'APPROVAL_REQUEST'; approval: PendingApproval }
  | { type: 'HUMAN_HANDOFF'; handoff: HumanHandoffRequest }
  | { type: 'RUN_COMPLETE'; runId: string; conversation: Conversation }
  | { type: 'RUN_ERROR'; runId: string; conversationId: string; error: string }
  | { type: 'SCREENSHOT_CAPTURED'; attachment: Attachment }
  | { type: 'RECORDING_UPDATED'; active: boolean; tabId: number | null; steps: RecordedStep[] }
  | { type: 'QUEUED_ACTION'; action: QueuedPanelAction }
  | { type: 'CONNECTION_RESULT'; requestType: 'TEST_CONNECTION' | 'SYNC_MODELS'; ok: boolean; models?: ModelOption[]; error?: string }
  | { type: 'SCHEDULES_UPDATED'; schedules: ScheduledTask[]; scheduleLogs: ScheduleRunLog[] }
  | { type: 'SHORTCUTS_UPDATED'; shortcuts: WorkflowShortcut[] }
  | { type: 'CONVERSATIONS_UPDATED'; conversations: Conversation[] }
  | { type: 'ACTIVE_CONVERSATION_UPDATED'; conversationId: string | null }
  | { type: 'ACTION_NOTICE'; level: 'info' | 'error'; message: string };

export type ContentRequest =
  | { type: 'PING' }
  | { type: 'SNAPSHOT_DOM'; includeAll?: boolean; maxElements?: number }
  | { type: 'GET_PAGE_TEXT'; selector?: string; offset?: number; limit?: number }
  | { type: 'INSPECT_TARGET'; ref?: string; selector?: string; x?: number; y?: number }
  | { type: 'CLICK'; ref?: string; selector?: string; x?: number; y?: number; button?: 'left' | 'right' | 'middle'; doubleClick?: boolean }
  | { type: 'TYPE'; ref?: string; selector?: string; text: string; clearFirst?: boolean; pressEnter?: boolean }
  | { type: 'PRESS_KEY'; key: string; ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean }
  | { type: 'SELECT'; ref?: string; selector?: string; value?: string; label?: string; index?: number }
  | { type: 'SCROLL'; direction?: 'up' | 'down' | 'left' | 'right' | 'top' | 'bottom'; amount?: number; ref?: string }
  | { type: 'HOVER'; ref?: string; selector?: string; x?: number; y?: number }
  | { type: 'FIND'; query: string }
  | { type: 'GET_SELECTION' }
  | { type: 'WAIT_FOR'; ms?: number; selector?: string; text?: string }
  | { type: 'SET_AGENT_OVERLAY'; active: boolean; statusText?: string }
  | { type: 'SET_ANNOTATIONS'; visible: boolean; items?: Array<{ ref: string; rect: Rect }> }
  | { type: 'START_REGION_SELECT' }
  | { type: 'START_RECORDING' }
  | { type: 'STOP_RECORDING' }
  | { type: 'GET_CONSOLE_LOGS' }
  | { type: 'GET_YOUTUBE_TRANSCRIPT' }
  | { type: 'SEEK_YOUTUBE'; seconds: number }
  | { type: 'SET_SELECTION_TOOLBAR'; enabled: boolean }
  | {
      type: 'SET_QUICK_CHECK_CONFIG';
      enabled: boolean;
      universalEnabled: boolean;
      displayMode?: QuickCheckDisplayMode;
    }
  | {
      type: 'SHOW_QUICK_CARD_CONVERSATION';
      conversationId: string;
      title: string;
      messages: Array<{ role: 'user' | 'model'; text: string; error?: string }>;
      activeRunId?: string;
    }
  | {
      type: 'SELECTION_INLINE_UPDATE';
      runId: string;
      conversationId?: string;
      status: 'streaming' | 'done' | 'error';
      text: string;
      error?: string;
    };

export interface ContentResponse<T = Record<string, unknown>> {
  ok: boolean;
  data?: T;
  error?: string;
}

