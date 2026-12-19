import { DEFAULT_GEMINI_WEB_URL } from '../shared/storage';
import type { WebChatMetadata, WebModelOption } from '../shared/types';

export const GEMINI_MODEL_HEADER_KEY = 'x-goog-ext-525001261-jspb';
export const GEMINI_RENAME_CHAT_RPC_ID = 'MUAZcd';
export const DEFAULT_GEMINI_PUSH_ID = 'feeds/mcudyrk2a4khkz';
export const DEFAULT_GEMINI_LANGUAGE = 'en';

const ARTIFACTS_RE = /https?:\/\/googleusercontent\.com\/(?:\w+\/)+\d+\n*/g;
const CARD_CONTENT_RE = /^https?:\/\/googleusercontent\.com\/card_content\/\d+/;
const VERSION_RE = /(\d+)(?:\.\d+)?/;
const MODEL_PREFIX_RE = /^gemini-(?:\d+(?:\.\d+)?-)?/;

export interface GeminiEndpoints {
  initUrl: string;
  origin: string;
  accountPrefix: string;
  authUser: number;
  refererUrl: string;
  batchExecUrl: string;
  streamGenerateUrl: string;
  uploadUrl: string;
  threadUrlForCid: (cid: string) => string;
}

export function resolveGeminiEndpoints(geminiWebUrl = DEFAULT_GEMINI_WEB_URL): GeminiEndpoints {
  let parsed: URL;
  try {
    parsed = new URL(geminiWebUrl || DEFAULT_GEMINI_WEB_URL);
  } catch {
    parsed = new URL(DEFAULT_GEMINI_WEB_URL);
  }

  const origin = parsed.origin;
  const accountMatch = parsed.pathname.match(/^(\/u\/(\d+))/);
  const accountPrefix = accountMatch?.[1] ?? '';
  const authUser = accountMatch?.[2] ? Number.parseInt(accountMatch[2], 10) : 0;
  const isOfficialGemini = origin === 'https://gemini.google.com';

  const officialUploadUrl =
    authUser > 0
      ? `https://push.clients6.google.com/upload/?authuser=${authUser}`
      : 'https://push.clients6.google.com/upload/';

  return {
    initUrl: parsed.toString(),
    origin,
    accountPrefix,
    authUser,
    refererUrl: `${origin}${accountPrefix}/app`,
    batchExecUrl: `${origin}${accountPrefix}/_/BardChatUi/data/batchexecute`,
    streamGenerateUrl: `${origin}${accountPrefix}/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate`,
    uploadUrl: isOfficialGemini
      ? officialUploadUrl
      : `${origin}${accountPrefix}/upload`,
    threadUrlForCid: (cid: string) => {
      const cleanCid = cid.replace(/^c_/, '');
      return `${origin}${accountPrefix}/app/${cleanCid}`;
    },
  };
}

export interface ParsedInitPageResult {
  signedIn: boolean;
  reason?: string;
  accessToken?: string;
  buildLabel?: string;
  sessionId?: string;
  language: string;
  pushId: string;
  pctx?: string;
}

export function parseInitPageHtml(html: string, finalUrl = ''): ParsedInitPageResult {
  const lowerUrl = finalUrl.toLowerCase();
  if (lowerUrl.includes('accounts.google.com') || lowerUrl.includes('/servicelogin')) {
    return {
      signedIn: false,
      reason: 'accounts_login_redirect',
      language: DEFAULT_GEMINI_LANGUAGE,
      pushId: DEFAULT_GEMINI_PUSH_ID,
    };
  }

  const accessToken = html.match(/"SNlM0e"\s*:\s*"([^"]+)"/)?.[1];
  const buildLabel = html.match(/"cfb2h"\s*:\s*"([^"]+)"/)?.[1];
  const sessionId = html.match(/"FdrFJe"\s*:\s*"([^"]+)"/)?.[1];
  const language = html.match(/"TuX5cc"\s*:\s*"([^"]+)"/)?.[1] || DEFAULT_GEMINI_LANGUAGE;
  const pushId = html.match(/"qKIAYe"\s*:\s*"([^"]+)"/)?.[1] || DEFAULT_GEMINI_PUSH_ID;
  const pctx = html.match(/"Ylro7b"\s*:\s*"([^"]+)"/)?.[1];

  if (!accessToken) {
    return {
      signedIn: false,
      reason: 'missing_access_token',
      buildLabel,
      sessionId,
      language,
      pushId,
      pctx,
    };
  }

  return {
    signedIn: true,
    accessToken,
    buildLabel,
    sessionId,
    language,
    pushId,
    pctx,
  };
}

export async function computeSapisidHash(
  sapisid: string,
  origin: string,
  timestampSec = Math.floor(Date.now() / 1000)
): Promise<string | undefined> {
  if (!sapisid || typeof globalThis.crypto?.subtle?.digest !== 'function') {
    return undefined;
  }
  const input = `${timestampSec} ${sapisid} ${origin}`;
  const encoded = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-1', encoded);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `SAPISIDHASH ${timestampSec}_${hex}`;
}

export function getNestedValue<T = unknown>(
  data: unknown,
  path: Array<number | string>,
  defaultValue?: T
): T {
  let current: unknown = data;

  for (const key of path) {
    if (Array.isArray(current) && typeof key === 'number') {
      const idx = key < 0 ? current.length + key : key;
      if (idx >= 0 && idx < current.length) {
        current = current[idx];
        continue;
      }
      return defaultValue as T;
    }

    if (current && typeof current === 'object' && !Array.isArray(current) && typeof key === 'string') {
      const record = current as Record<string, unknown>;
      if (key in record) {
        current = record[key];
        continue;
      }
      return defaultValue as T;
    }

    return defaultValue as T;
  }

  return (current === undefined || current === null ? defaultValue : current) as T;
}

function isEmptyJspbValue(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  if (Array.isArray(val)) return val.length === 0;
  if (typeof val === 'object') return Object.keys(val as Record<string, unknown>).length === 0;
  return false;
}

export function getJspbField<T = unknown>(
  container: unknown,
  index: number,
  defaultValue?: T
): T {
  if (!Array.isArray(container) || container.length === 0) {
    return defaultValue as T;
  }

  let value: unknown = index >= 0 && index < container.length ? container[index] : undefined;

  // A plain object in the trailing slot is the JSPB sparse bundle keyed by (index + 1).
  const isTrailingDict =
    value !== null && typeof value === 'object' && !Array.isArray(value);

  if (isEmptyJspbValue(value) || isTrailingDict) {
    const last = container[container.length - 1];
    if (last && typeof last === 'object' && !Array.isArray(last)) {
      value = (last as Record<string, unknown>)[String(index + 1)];
    } else if (isTrailingDict) {
      value = undefined;
    }
  }

  return (isEmptyJspbValue(value) ? defaultValue : value) as T;
}

export class GeminiStreamFrameParser {
  private buffer = '';
  private prefixChecked = false;
  private expectedUnits: number | null = null;
  private lengthTokenEnd = 0;

  feed(chunkText: string): unknown[] {
    if (chunkText) {
      this.buffer += chunkText;
    }

    this.stripPrefixOnce();
    if (!this.prefixChecked) {
      return [];
    }

    const frames: unknown[] = [];

    while (true) {
      if (this.expectedUnits === null && !this.readLengthMarker()) {
        break;
      }
      if (this.expectedUnits === null) {
        break;
      }

      const start = this.lengthTokenEnd;
      const units = this.expectedUnits;

      if (this.buffer.length < start + units) {
        break;
      }

      // Google's rt=c length count normally includes the '\n' right after the digits,
      // so buffer.slice(start, start + units) starts with '\n' and ends cleanly after JSON.
      const inclusiveSlice = this.buffer.slice(start, start + units);
      const inclusiveParsed = this.tryParseJson(inclusiveSlice);
      if (inclusiveParsed.ok) {
        this.buffer = this.buffer.slice(start + units);
        this.resetFrameState();
        this.appendParsed(frames, inclusiveParsed.value);
        continue;
      }

      // Fallback in case a server/mock excludes the delimiter '\n' from the length count.
      if (this.buffer[start] === '\n') {
        if (this.buffer.length < start + 1 + units) {
          break;
        }
        const exclusiveSlice = this.buffer.slice(start + 1, start + 1 + units);
        const exclusiveParsed = this.tryParseJson(exclusiveSlice);
        if (exclusiveParsed.ok) {
          this.buffer = this.buffer.slice(start + 1 + units);
          this.resetFrameState();
          this.appendParsed(frames, exclusiveParsed.value);
          continue;
        }
      }

      // Malformed frame: advance past this length marker so we don't spin forever.
      this.buffer = this.buffer.slice(start + units);
      this.resetFrameState();
    }

    return frames;
  }

  flush(): unknown[] {
    return this.feed('');
  }

  private stripPrefixOnce(): void {
    if (this.prefixChecked) return;
    const prefix = ")]}'";
    if (this.buffer.length < prefix.length && prefix.startsWith(this.buffer)) {
      return;
    }
    if (this.buffer.startsWith(prefix)) {
      this.buffer = this.buffer.slice(prefix.length).trimStart();
    }
    this.prefixChecked = true;
  }

  private readLengthMarker(): boolean {
    this.buffer = this.buffer.replace(/^\s+/, '');
    if (!this.buffer) return false;

    const match = /^(\d+)\n/.exec(this.buffer);
    if (!match) return false;

    this.expectedUnits = Number.parseInt(match[1], 10);
    this.lengthTokenEnd = match[1].length;
    return Number.isFinite(this.expectedUnits) && this.expectedUnits > 0;
  }

  private tryParseJson(raw: string): { ok: boolean; value?: unknown } {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: false };
    try {
      return { ok: true, value: JSON.parse(trimmed) };
    } catch {
      return { ok: false };
    }
  }

  private appendParsed(out: unknown[], parsed: unknown): void {
    if (Array.isArray(parsed)) {
      out.push(...parsed);
    } else if (parsed !== undefined) {
      out.push(parsed);
    }
  }

  private resetFrameState(): void {
    this.expectedUnits = null;
    this.lengthTokenEnd = 0;
  }
}

export function extractJsonFrames(rawText: string): unknown[] {
  const parser = new GeminiStreamFrameParser();
  const framed = [...parser.feed(rawText), ...parser.flush()];
  if (framed.length > 0) return framed;

  const stripped = rawText.replace(/^\)\]\}'/, '').trim();
  if (!stripped) return [];

  try {
    const parsed = JSON.parse(stripped);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    // Fall back to NDJSON
  }

  const lines: unknown[] = [];
  for (const line of stripped.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        lines.push(...parsed);
      } else {
        lines.push(parsed);
      }
    } catch {
      // Ignore non-JSON lines
    }
  }
  return lines;
}

export function computeAccountCapacity(
  tierFlags: unknown[],
  capabilityFlags: unknown[]
): { capacity: number; capacityField: number } {
  if (tierFlags.includes(21)) return { capacity: 1, capacityField: 13 };
  if (tierFlags.includes(22)) return { capacity: 2, capacityField: 13 };
  if (capabilityFlags.includes(115)) return { capacity: 4, capacityField: 12 };
  if (tierFlags.includes(16) || capabilityFlags.includes(106)) {
    return { capacity: 3, capacityField: 12 };
  }
  if (tierFlags.includes(8) || capabilityFlags.includes(19)) {
    return { capacity: 2, capacityField: 12 };
  }
  return { capacity: 1, capacityField: 12 };
}

function deriveModelNameAndAliases(
  modelId: string,
  categoryName: string,
  displayName: string
): { primaryName: string; aliases: string[] } {
  const aliases = new Set<string>();
  if (modelId) aliases.add(modelId.toLowerCase());

  const catClean = categoryName.trim();
  const dispClean = displayName.trim();
  const majorVer = dispClean.match(VERSION_RE)?.[1];

  if (catClean) {
    const catSlug = catClean.toLowerCase().replace(/\s+/g, '-');
    aliases.add(catClean.toLowerCase());
    aliases.add(catSlug);
    aliases.add(`gemini-${catSlug}`);
    if (majorVer) aliases.add(`gemini-${majorVer}-${catSlug}`);
  }

  if (dispClean) {
    const dispSlug = dispClean.toLowerCase().replace(/\s+/g, '-');
    aliases.add(dispClean.toLowerCase());
    aliases.add(dispSlug);
    aliases.add(`gemini-${dispSlug}`);
  }

  const primaryName = dispClean || catClean || modelId;
  if (primaryName) aliases.add(primaryName.toLowerCase());
  return { primaryName, aliases: Array.from(aliases).sort() };
}

export interface ParsedUserStatus {
  statusCode: number | null;
  unauthenticated: boolean;
  models: WebModelOption[];
}

export function parseUserStatusRpc(rawResponseText: string): ParsedUserStatus {
  const frames = extractJsonFrames(rawResponseText);

  for (const part of frames) {
    if (!Array.isArray(part) || part.length < 3) continue;
    const rpcId = getNestedValue<string>(part, [1], '');
    if (rpcId && rpcId !== 'otAQ7b') continue;

    const bodyRaw = getNestedValue(part, [2]);
    let partBody: unknown = null;
    if (typeof bodyRaw === 'string') {
      try {
        partBody = JSON.parse(bodyRaw);
      } catch {
        partBody = null;
      }
    } else if (Array.isArray(bodyRaw)) {
      partBody = bodyRaw;
    }

    if (!Array.isArray(partBody)) continue;

    const statusCodeRaw = getNestedValue(partBody, [14]);
    const statusCode = typeof statusCodeRaw === 'number' ? statusCodeRaw : null;
    const unauthenticated = statusCode === 1016;

    const modelsList = getNestedValue<unknown[]>(partBody, [15], []);
    const tierFlags = getNestedValue<unknown[]>(partBody, [16], []);
    const capabilityFlags = getNestedValue<unknown[]>(partBody, [17], []);
    const { capacity, capacityField } = computeAccountCapacity(
      Array.isArray(tierFlags) ? tierFlags : [],
      Array.isArray(capabilityFlags) ? capabilityFlags : []
    );

    const models: WebModelOption[] = [];
    if (Array.isArray(modelsList)) {
      for (const mData of modelsList) {
        if (!Array.isArray(mData) || mData.length === 0) continue;
        const modelId = getNestedValue<string>(mData, [0], '');
        if (!modelId || typeof modelId !== 'string') continue;

        const categoryName = String(
          getNestedValue(mData, [1], '') || getNestedValue(mData, [10], '') || ''
        );
        const displayName = String(
          getNestedValue(mData, [11], '') ||
            getNestedValue(mData, [19], '') ||
            getNestedValue(mData, [1], '') ||
            modelId
        );
        const description = String(
          getNestedValue(mData, [12], '') || getNestedValue(mData, [2], '') || ''
        );
        const rawNumber = getNestedValue(mData, [17]);
        const secondaryNumber = getNestedValue(mData, [9]);
        const modelNumber =
          typeof rawNumber === 'number'
            ? rawNumber
            : typeof secondaryNumber === 'number'
              ? secondaryNumber
              : 1;

        const { primaryName, aliases } = deriveModelNameAndAliases(
          modelId,
          categoryName,
          displayName
        );

        models.push({
          id: modelId,
          name: primaryName,
          description,
          active: models.length === 0,
          modelId,
          capacity,
          capacityField,
          modelNumber,
          aliases,
          isAvailable: !(unauthenticated && models.length > 0),
        });
      }
    }

    return { statusCode, unauthenticated, models };
  }

  return { statusCode: null, unauthenticated: false, models: [] };
}

export function resolveWebModel(
  models: WebModelOption[],
  requestedName?: string
): WebModelOption | null {
  if (!requestedName || !models.length) return null;
  const target = requestedName.trim().toLowerCase();
  if (!target) return null;

  const usable = models.filter((m) => Boolean(m.modelId) && m.isAvailable !== false);
  if (!usable.length) return null;

  // 1. Exact match on id, modelId, or name
  const exact = usable.find(
    (m) =>
      m.id.toLowerCase() === target ||
      m.modelId?.toLowerCase() === target ||
      m.name.toLowerCase() === target
  );
  if (exact) return exact;

  // 2. Alias match
  const aliasMatch = usable.find((m) => m.aliases?.includes(target));
  if (aliasMatch) return aliasMatch;

  // 3. Normalized substring match (e.g. "Fast", "Thinking", "Pro")
  const normTarget = target.replace(MODEL_PREFIX_RE, '').replace(/_/g, '-');
  const fuzzy = usable.find((m) => {
    const normName = m.name.toLowerCase().replace(MODEL_PREFIX_RE, '').replace(/_/g, '-');
    return (
      normName === normTarget ||
      normName.includes(normTarget) ||
      normTarget.includes(normName)
    );
  });
  return fuzzy ?? null;
}

export function buildModelSelectionHeaders(
  model: WebModelOption | null,
  modelHeaderUuid: string,
  extendedThinking = false
): { headers: Record<string, string>; modelNumber: number } {
  const baseHeaders: Record<string, string> = {
    'x-goog-ext-73010989-jspb': '[0]',
    'x-goog-ext-73010990-jspb': '[0,0,0]',
  };

  if (!model?.modelId) {
    return { headers: baseHeaders, modelNumber: 1 };
  }

  const modelNumber = model.modelNumber ?? 1;
  const headerArr: unknown[] = [
    1,
    null,
    null,
    null,
    model.modelId,
    null,
    null,
    0,
    [4, 5, 6, 8],
    null,
    null,
    1,
    null,
    null,
    modelNumber,
    extendedThinking ? 2 : 1,
    modelHeaderUuid,
  ];

  return {
    headers: {
      ...baseHeaders,
      [GEMINI_MODEL_HEADER_KEY]: JSON.stringify(headerArr),
    },
    modelNumber,
  };
}

export function buildBatchExecuteRequest(opts: {
  endpoints: GeminiEndpoints;
  rpcId: string;
  payload: string;
  accessToken: string;
  buildLabel?: string;
  sessionId?: string;
  language: string;
  reqId: number;
  clientSessionUuid: string;
  sourcePath?: string;
  authHeader?: string;
}): { url: string; headers: Record<string, string>; body: URLSearchParams } {
  const url = new URL(opts.endpoints.batchExecUrl);
  url.searchParams.set('rpcids', opts.rpcId);
  url.searchParams.set('hl', opts.language || DEFAULT_GEMINI_LANGUAGE);
  url.searchParams.set('_reqid', String(opts.reqId));
  url.searchParams.set('rt', 'c');
  url.searchParams.set('source-path', opts.sourcePath || '/app');
  if (opts.buildLabel) url.searchParams.set('bl', opts.buildLabel);
  if (opts.sessionId) url.searchParams.set('f.sid', opts.sessionId);

  const batchHeader = JSON.stringify([
    1,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    [4, 5, 6, 8],
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    opts.clientSessionUuid,
  ]);

  const body = new URLSearchParams();
  body.set('at', opts.accessToken);
  body.set('f.req', JSON.stringify([[[opts.rpcId, opts.payload, null, 'generic']]]));

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    'X-Same-Domain': '1',
    'X-Goog-AuthUser': String(opts.endpoints.authUser),
    [GEMINI_MODEL_HEADER_KEY]: batchHeader,
    'x-goog-ext-73010989-jspb': '[0]',
  };
  if (opts.authHeader) {
    headers.Authorization = opts.authHeader;
  }

  return {
    url: url.toString(),
    headers,
    body,
  };
}

function resolveAttachmentKind(mimeType: string): number {
  const lower = mimeType.toLowerCase();
  if (lower.startsWith('image/')) return 1;
  if (lower.startsWith('video/')) return 2;
  if (lower.startsWith('audio/')) return 4;
  return 3;
}

export function buildStreamGenerateRequest(opts: {
  endpoints: GeminiEndpoints;
  prompt: string;
  uploadedFiles?: Array<{ uploadId: string; fileName: string; mimeType?: string }>;
  existingMetadata?: WebChatMetadata;
  model: WebModelOption | null;
  accessToken: string;
  buildLabel?: string;
  sessionId?: string;
  language: string;
  reqId: number;
  clientSessionUuid: string;
  modelHeaderUuid?: string;
  requestUuid: string;
  authHeader?: string;
  workspaceCompat?: boolean;
  deepResearch?: boolean;
  extendedThinking?: boolean;
}): { url: string; headers: Record<string, string>; body: URLSearchParams } {
  const url = new URL(opts.endpoints.streamGenerateUrl);
  if (opts.buildLabel) url.searchParams.set('bl', opts.buildLabel);
  url.searchParams.set('hl', opts.language || DEFAULT_GEMINI_LANGUAGE);
  url.searchParams.set('_reqid', String(opts.reqId));
  url.searchParams.set('rt', 'c');

  const reqFileData =
    opts.uploadedFiles && opts.uploadedFiles.length > 0
      ? opts.uploadedFiles.map((f) => {
          const mime = f.mimeType || 'application/octet-stream';
          const kind = resolveAttachmentKind(mime);
          return [[f.uploadId, kind, null, mime], f.fileName, null, null, null, null, null, null, [0]];
        })
      : null;

  const { headers: modelHeaders, modelNumber } = buildModelSelectionHeaders(
    opts.model,
    opts.modelHeaderUuid || opts.clientSessionUuid,
    Boolean(opts.extendedThinking)
  );

  const chatMetadata = opts.existingMetadata?.cid
    ? [
        opts.existingMetadata.cid,
        opts.existingMetadata.rid || '',
        opts.existingMetadata.rcid || '',
        null,
        null,
        null,
        null,
        null,
        null,
        opts.existingMetadata.contextStr || '',
      ]
    : ['', '', '', null, null, null, null, null, null, ''];

  const isMode8 = modelNumber === 8;
  const turnIdx = opts.existingMetadata?.cid ? (opts.existingMetadata.turnIndex ?? 1) : 0;

  const innerReqList: unknown[] = new Array(99).fill(null);
  innerReqList[0] = [opts.prompt, 0, null, reqFileData, null, null, 0];
  innerReqList[1] = [opts.language || DEFAULT_GEMINI_LANGUAGE];
  innerReqList[2] = chatMetadata;
  if (opts.deepResearch) {
    innerReqList[3] = `!${opts.requestUuid.replace(/-/g, '')}`;
    innerReqList[4] = opts.requestUuid.replace(/-/g, '');
  }
  innerReqList[6] = isMode8 ? [1] : [0];
  innerReqList[7] = 1;
  innerReqList[10] = 1;
  innerReqList[11] = 0;
  innerReqList[17] = [[turnIdx]];
  innerReqList[18] = 0;
  innerReqList[27] = 1;
  innerReqList[30] = isMode8 ? [] : [4];
  innerReqList[41] = [1];

  if (opts.deepResearch) {
    innerReqList[49] = 1;
    innerReqList[54] = [[[[[1]]]]];
    innerReqList[55] = [[1]];
  } else if (modelNumber === 3 || isMode8) {
    innerReqList[49] = opts.workspaceCompat ? 0 : 40;
  }

  innerReqList[53] = 0;
  innerReqList[59] = opts.requestUuid;
  innerReqList[61] = [];
  innerReqList[68] = isMode8 ? 2 : 1;
  innerReqList[79] = modelNumber;
  innerReqList[80] = opts.extendedThinking ? 2 : 1;

  if (isMode8) {
    innerReqList[83] = 1;
    innerReqList[91] = 1;
    innerReqList[96] = 1;
    innerReqList[98] = 1;
  } else {
    innerReqList[91] = 0;
    innerReqList[96] = opts.extendedThinking ? 1 : 0;
  }

  const body = new URLSearchParams();
  body.set('at', opts.accessToken);
  body.set('f.req', JSON.stringify([null, JSON.stringify(innerReqList)]));

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    'X-Same-Domain': '1',
    'X-Goog-AuthUser': String(opts.endpoints.authUser),
    'x-goog-ext-525005358-jspb': `["${opts.requestUuid}",1]`,
    ...modelHeaders,
  };
  if (opts.authHeader) {
    headers.Authorization = opts.authHeader;
  }

  return {
    url: url.toString(),
    headers,
    body,
  };
}

export interface ParsedCandidate {
  rcid: string;
  text: string;
  thought: string;
  generatedImages: Array<{ url: string; alt?: string }>;
}

export function parseCandidateData(candidateData: unknown[]): ParsedCandidate {
  const rcid = getNestedValue<string>(candidateData, [0], '');
  let text = getNestedValue<string>(candidateData, [1, 0], '');
  if (typeof text !== 'string') text = '';

  if (CARD_CONTENT_RE.test(text)) {
    text = getNestedValue<string>(candidateData, [22, 0], text) || text;
  }

  text = text.replace(ARTIFACTS_RE, '');

  const thoughtRaw = getNestedValue<string>(candidateData, [37, 0, 0], '');
  const thought = typeof thoughtRaw === 'string' ? thoughtRaw : '';

  const richBlock = getNestedValue<unknown>(candidateData, [12]);
  const generatedImages: Array<{ url: string; alt?: string }> = [];
  const seenUrls = new Set<string>();

  // Field 7: generated images
  const genField = getJspbField<unknown[]>(richBlock, 7, []);
  const genItems = getNestedValue<unknown[]>(genField, [0], []);
  if (Array.isArray(genItems)) {
    for (const item of genItems) {
      const url = getNestedValue<string>(item, [0, 3, 3], '');
      if (url && !seenUrls.has(url)) {
        seenUrls.add(url);
        const alt = getNestedValue<string>(item, [0, 3, 2], '') || undefined;
        generatedImages.push({ url, alt });
      }
    }
  }

  // Field 1: web images (if present)
  const webField = getJspbField<unknown[]>(richBlock, 1, []);
  if (Array.isArray(webField)) {
    for (const item of webField) {
      const url = getNestedValue<string>(item, [0, 0, 0], '');
      if (url && !seenUrls.has(url)) {
        seenUrls.add(url);
        const alt = getNestedValue<string>(item, [0, 4], '') || undefined;
        generatedImages.push({ url, alt });
      }
    }
  }

  return { rcid, text, thought, generatedImages };
}

export function extractStreamErrorCode(part: unknown[]): number | null {
  const code = getNestedValue(part, [5, 2, 0, 1, 0]);
  return typeof code === 'number' ? code : null;
}

export function normalizeGeminiCid(cid: string): string {
  const clean = cid.trim();
  if (!clean) return '';
  return clean.startsWith('c_') ? clean : `c_${clean}`;
}

export function formatPrefixedWebChatTitle(
  rawTitle: string,
  prefix: string,
  maxLength = 80
): string | null {
  const cleanPrefix = prefix.trim();
  if (!cleanPrefix) return null;

  const normalized = rawTitle.replace(/\s+/g, ' ').trim() || 'New Chat';
  const combined = normalized.toLowerCase().startsWith(cleanPrefix.toLowerCase())
    ? normalized
    : `${cleanPrefix} ${normalized}`;

  return combined.slice(0, maxLength).trim();
}

export function buildRenameChatRequest(opts: {
  endpoints: GeminiEndpoints;
  cid: string;
  title: string;
  accessToken: string;
  buildLabel?: string;
  sessionId?: string;
  language: string;
  reqId: number;
  clientSessionUuid: string;
  authHeader?: string;
}): { url: string; headers: Record<string, string>; body: URLSearchParams } {
  const normalizedCid = normalizeGeminiCid(opts.cid);
  const cleanTitle = opts.title.trim();

  return buildBatchExecuteRequest({
    endpoints: opts.endpoints,
    rpcId: GEMINI_RENAME_CHAT_RPC_ID,
    payload: JSON.stringify([null, [['title']], [normalizedCid, cleanTitle]]),
    accessToken: opts.accessToken,
    buildLabel: opts.buildLabel,
    sessionId: opts.sessionId,
    language: opts.language,
    reqId: opts.reqId,
    clientSessionUuid: opts.clientSessionUuid,
    authHeader: opts.authHeader,
  });
}

export function parseRenameChatResponse(rawText: string): {
  ok: boolean;
  conversationId?: string;
  title?: string;
} {
  const frames = extractJsonFrames(rawText);
  for (const frame of frames) {
    if (
      Array.isArray(frame) &&
      frame[0] === 'wrb.fr' &&
      frame[1] === GEMINI_RENAME_CHAT_RPC_ID &&
      typeof frame[2] === 'string'
    ) {
      try {
        const parsed = JSON.parse(frame[2]) as unknown;
        if (
          Array.isArray(parsed) &&
          Array.isArray(parsed[1]) &&
          typeof parsed[1][0] === 'string' &&
          parsed[1][0] &&
          typeof parsed[1][1] === 'string' &&
          parsed[1][1]
        ) {
          return {
            ok: true,
            conversationId: parsed[1][0],
            title: parsed[1][1],
          };
        }
      } catch {
        // Ignore malformed frame payload
      }
    }
  }
  return { ok: false };
}
