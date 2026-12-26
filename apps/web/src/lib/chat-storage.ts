export const CHAT_STORAGE_PREFIX = "twiggy_chat_v1:";
const MAX_STORED_MESSAGES = 100;
const SENSITIVE_KEY_PATTERN =
  /^(token|access_token|refresh_token|eval_token|bearer|authorization|password|api_key|secret|session_token)$/i;

export interface StoredToolTraceEntry {
  tool: string;
  input: Record<string, unknown>;
  output?: unknown;
  error?: { code: string; message: string };
  duration_ms: number;
}

export interface StoredChatMetrics {
  model: string;
  latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  tool_calls_count: number;
}

export interface StoredChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolTrace?: StoredToolTraceEntry[];
  metrics?: StoredChatMetrics;
  errorCode?: string;
}

export interface StoredChatState {
  version: 1;
  messages: StoredChatMessage[];
  lastOrderStatuses: Record<string, string>;
  suggestionUsed: boolean;
  usualDismissed: boolean;
  celebratedOrderId: string | null;
}

export interface StorageLike {
  length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface OrderSnapshotItem {
  order_id: string;
  short_order_number: string;
  restaurant_name: string;
  status: string;
}

export function chatStorageKey(userId: string): string {
  return `${CHAT_STORAGE_PREFIX}${userId}`;
}

export function emptyChatState(): StoredChatState {
  return {
    version: 1,
    messages: [],
    lastOrderStatuses: {},
    suggestionUsed: false,
    usualDismissed: false,
    celebratedOrderId: null,
  };
}

function stripSensitiveFields(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveFields(item, depth + 1));
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) continue;
    clean[k] = stripSensitiveFields(v, depth + 1);
  }
  return clean;
}

function sanitizeToolTrace(raw: unknown): StoredToolTraceEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const entries: StoredToolTraceEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.tool !== "string" || typeof obj.duration_ms !== "number") {
      continue;
    }
    const cleanInput =
      obj.input && typeof obj.input === "object" && !Array.isArray(obj.input)
        ? (stripSensitiveFields(obj.input) as Record<string, unknown>)
        : {};
    const entry: StoredToolTraceEntry = {
      tool: obj.tool,
      input: cleanInput,
      duration_ms: obj.duration_ms,
    };
    if (obj.output !== undefined) {
      entry.output = stripSensitiveFields(obj.output);
    }
    if (obj.error && typeof obj.error === "object") {
      const err = obj.error as Record<string, unknown>;
      if (typeof err.code === "string" && typeof err.message === "string") {
        entry.error = { code: err.code, message: err.message };
      }
    }
    entries.push(entry);
  }
  return entries.length > 0 ? entries : undefined;
}

function sanitizeMetrics(raw: unknown): StoredChatMetrics | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const m = raw as Record<string, unknown>;
  if (
    typeof m.model !== "string" ||
    typeof m.latency_ms !== "number" ||
    typeof m.input_tokens !== "number" ||
    typeof m.output_tokens !== "number" ||
    typeof m.total_tokens !== "number" ||
    typeof m.tool_calls_count !== "number"
  ) {
    return undefined;
  }
  return {
    model: m.model,
    latency_ms: m.latency_ms,
    input_tokens: m.input_tokens,
    output_tokens: m.output_tokens,
    total_tokens: m.total_tokens,
    tool_calls_count: m.tool_calls_count,
  };
}

function sanitizeMessage(raw: unknown): StoredChatMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  if (
    typeof m.id !== "string" ||
    (m.role !== "user" && m.role !== "assistant") ||
    typeof m.content !== "string"
  ) {
    return null;
  }
  const toolTrace = sanitizeToolTrace(m.toolTrace);
  const metrics = sanitizeMetrics(m.metrics);
  const errorCode = typeof m.errorCode === "string" ? m.errorCode : undefined;

  // Drop empty streaming placeholders if navigation happened mid-stream.
  if (m.content.length === 0 && !toolTrace && !errorCode) {
    return null;
  }

  const out: StoredChatMessage = {
    id: m.id,
    role: m.role,
    content: m.content,
  };
  if (toolTrace) out.toolTrace = toolTrace;
  if (metrics) out.metrics = metrics;
  if (errorCode) out.errorCode = errorCode;
  return out;
}

function sanitizeOrderStatuses(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [orderId, status] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof orderId === "string" && typeof status === "string" && status.length > 0) {
      result[orderId] = status;
    }
  }
  return result;
}

export function loadChatState(
  storage: StorageLike | null | undefined,
  userId: string,
): StoredChatState {
  if (!storage || !userId) return emptyChatState();
  try {
    const raw = storage.getItem(chatStorageKey(userId));
    if (!raw) return emptyChatState();
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || parsed.version !== 1) {
      return emptyChatState();
    }
    const rawMessages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const messages = rawMessages
      .map(sanitizeMessage)
      .filter((m): m is StoredChatMessage => m !== null)
      .slice(-MAX_STORED_MESSAGES);

    return {
      version: 1,
      messages,
      lastOrderStatuses: sanitizeOrderStatuses(parsed.lastOrderStatuses),
      suggestionUsed: parsed.suggestionUsed === true,
      usualDismissed: parsed.usualDismissed === true,
      celebratedOrderId:
        typeof parsed.celebratedOrderId === "string"
          ? parsed.celebratedOrderId
          : null,
    };
  } catch {
    return emptyChatState();
  }
}

export function saveChatState(
  storage: StorageLike | null | undefined,
  userId: string,
  state: Omit<StoredChatState, "version">,
): void {
  if (!storage || !userId) return;
  try {
    const messages = state.messages
      .map(sanitizeMessage)
      .filter((m): m is StoredChatMessage => m !== null)
      .slice(-MAX_STORED_MESSAGES);

    // Intentionally never persists pending confirmation state or auth tokens.
    const payload: StoredChatState = {
      version: 1,
      messages,
      lastOrderStatuses: sanitizeOrderStatuses(state.lastOrderStatuses),
      suggestionUsed: Boolean(state.suggestionUsed),
      usualDismissed: Boolean(state.usualDismissed),
      celebratedOrderId:
        typeof state.celebratedOrderId === "string"
          ? state.celebratedOrderId
          : null,
    };
    storage.setItem(chatStorageKey(userId), JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode access errors.
  }
}

export function clearChatState(
  storage: StorageLike | null | undefined,
  userId?: string | null,
): void {
  if (!storage) return;
  try {
    if (userId) {
      storage.removeItem(chatStorageKey(userId));
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith(CHAT_STORAGE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage errors on cleanup.
  }
}

export function formatOrderStatusUpdate(
  order: OrderSnapshotItem,
  previousStatus: string | null,
): string {
  const friendlyStatus = order.status.replace(/_/g, " ");
  return previousStatus
    ? `Live update: Order ${order.short_order_number} from ${order.restaurant_name} is now ${friendlyStatus}.`
    : `Live update: New order ${order.short_order_number} from ${order.restaurant_name} (${friendlyStatus}).`;
}

/**
 * Reconciles an SSE `snapshot` event against previously seen order statuses
 * stored in sessionStorage. Fresh tabs seed statuses silently; returning tabs
 * emit live update messages for any status transitions that occurred while away.
 */
export function reconcileOrderSnapshot(
  previousStatuses: Record<string, string>,
  orders: OrderSnapshotItem[],
): {
  nextStatuses: Record<string, string>;
  updates: StoredChatMessage[];
} {
  const nextStatuses: Record<string, string> = { ...previousStatuses };
  const updates: StoredChatMessage[] = [];

  for (const order of orders) {
    const prev = previousStatuses[order.order_id];
    nextStatuses[order.order_id] = order.status;
    if (prev && prev !== order.status) {
      updates.push({
        id: `sse-${order.order_id}-${order.status}`,
        role: "assistant",
        content: formatOrderStatusUpdate(order, prev),
      });
    }
  }

  return { nextStatuses, updates };
}

export function appendUniqueMessages(
  existing: StoredChatMessage[],
  incoming: StoredChatMessage[],
): StoredChatMessage[] {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((m) => m.id));
  const additions = incoming.filter((m) => !seen.has(m.id));
  if (additions.length === 0) return existing;
  return [...existing, ...additions];
}

export function getBrowserSessionStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}
