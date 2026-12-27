"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  API_BASE,
  apiFetch,
  cleanDisplayText,
  formatFoodPreference,
  type CartData,
  type FoodSuggestionResponse,
  type UsualSuggestionResponse,
  type WeatherSuggestionResponse,
} from "../lib/api";
import {
  createSpeechRecognition,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  SPEECH_LANGUAGES,
  speakText,
  stopSpeaking,
  type BrowserSpeechRecognition,
  type SpeechLanguage,
} from "../lib/speech";
import {
  appendUniqueMessages,
  formatOrderStatusUpdate,
  getBrowserSessionStorage,
  loadChatState,
  reconcileOrderSnapshot,
  saveChatState,
  type OrderSnapshotItem,
} from "../lib/chat-storage";
import {
  getBrowserLocalStorage,
  pickExamplePrompts,
  type DisplayedExamplePrompt,
} from "../lib/example-prompts";
import { useSession } from "../lib/session";
import { CartPanel } from "./CartPanel";
import { ChefCatCelebration } from "./ChefCatCelebration";
import { VegDot } from "./VegDot";

interface ToolTraceEntry {
  tool: string;
  input: Record<string, unknown>;
  output?: unknown;
  error?: { code: string; message: string };
  duration_ms: number;
}

interface ChatMetrics {
  model: string;
  latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  tool_calls_count: number;
}

interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  restaurant: { id: string; name: string; city: string; cuisine: string };
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  total: number;
  eta_minutes: number;
  budget_limit: number | null;
  over_budget: boolean;
  over_budget_by: number | null;
  requires_high_value_confirmation: boolean;
}

interface PendingConfirmation {
  confirmation_id: string;
  stage: "AWAITING_PREVIEW_CONFIRM" | "AWAITING_EXTRA_CONFIRM";
  total: number;
  budget_limit: number | null;
  over_budget: boolean;
  over_budget_by: number | null;
  requires_high_value: boolean;
  expires_at: string;
  preview: OrderPreview;
}

interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolTrace?: ToolTraceEntry[];
  metrics?: ChatMetrics;
  errorCode?: string;
}

const CLIENT_CHAT_TIMEOUT_MS = 35_000;
const SEEN_SUGGESTIONS_KEY = "twiggy_seen_suggestions_v1";
const SUGGESTION_SEED_KEY = "twiggy_suggestion_seed_v1";

function readSeenSuggestions(): string[] {
  try {
    const raw = window.localStorage.getItem(SEEN_SUGGESTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((s): s is string => typeof s === "string").slice(-10)
      : [];
  } catch {
    return [];
  }
}

function recordSeenSuggestion(dishId: string): string[] {
  try {
    const prev = readSeenSuggestions().filter((id) => id !== dishId);
    const next = [...prev, dishId].slice(-10);
    window.localStorage.setItem(SEEN_SUGGESTIONS_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}

function nextSuggestionSeed(): number {
  try {
    const prev = Number(window.localStorage.getItem(SUGGESTION_SEED_KEY) ?? "0");
    const next = Number.isFinite(prev) ? prev + 1 : 1;
    window.localStorage.setItem(SUGGESTION_SEED_KEY, String(next));
    return next;
  } catch {
    return Math.floor(Math.random() * 100);
  }
}

export function GenieChat() {
  const router = useRouter();
  const { ready, token, profile } = useSession();

  const [examplePrompts, setExamplePrompts] = useState<DisplayedExamplePrompt[]>([]);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const [cart, setCart] = useState<CartData | null>(null);
  const [weatherData, setWeatherData] =
    useState<WeatherSuggestionResponse | null>(null);
  const [usualData, setUsualData] = useState<UsualSuggestionResponse | null>(null);
  const [usualDismissed, setUsualDismissed] = useState(false);
  const [suggestionUsed, setSuggestionUsed] = useState(false);
  const [reorderNotice, setReorderNotice] = useState<string | null>(null);
  const [celebratedOrderId, setCelebratedOrderId] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [sttSupported, setSttSupported] = useState(false);
  const [ttsSupported, setTtsSupported] = useState(false);
  const [speechLang, setSpeechLang] = useState<SpeechLanguage>("en-IN");
  const [isListening, setIsListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const speakRepliesRef = useRef(false);
  const speechLangRef = useRef<SpeechLanguage>("en-IN");
  const hydratedUserIdRef = useRef<string | null>(null);
  const examplePromptsUserIdRef = useRef<string | null>(null);
  const celebratedOrderIdsRef = useRef<Set<string>>(new Set());
  const lastOrderStatusesRef = useRef<Record<string, string>>({});
  const messagesRef = useRef<UiMessage[]>([]);
  const metaRef = useRef({
    suggestionUsed: false,
    usualDismissed: false,
    celebratedOrderId: null as string | null,
  });

  const userId = profile?.user_id ?? null;

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    metaRef.current = {
      suggestionUsed,
      usualDismissed,
      celebratedOrderId: celebratedOrderId ?? metaRef.current.celebratedOrderId,
    };
  }, [suggestionUsed, usualDismissed, celebratedOrderId]);

  const persistCurrentChat = useCallback(
    (
      targetUserId: string,
      nextMessages?: UiMessage[],
      nextStatuses?: Record<string, string>,
      nextMeta?: Partial<typeof metaRef.current>,
    ) => {
      if (hydratedUserIdRef.current !== targetUserId) return;
      saveChatState(getBrowserSessionStorage(), targetUserId, {
        messages: nextMessages ?? messagesRef.current,
        lastOrderStatuses: nextStatuses ?? lastOrderStatusesRef.current,
        suggestionUsed: nextMeta?.suggestionUsed ?? metaRef.current.suggestionUsed,
        usualDismissed: nextMeta?.usualDismissed ?? metaRef.current.usualDismissed,
        celebratedOrderId:
          nextMeta?.celebratedOrderId !== undefined
            ? nextMeta.celebratedOrderId
            : metaRef.current.celebratedOrderId,
      });
    },
    [],
  );

  const triggerOrderCelebration = useCallback(
    (orderId: string, nextStatuses?: Record<string, string>) => {
      if (celebratedOrderIdsRef.current.has(orderId)) return;
      celebratedOrderIdsRef.current.add(orderId);
      metaRef.current = {
        ...metaRef.current,
        celebratedOrderId: orderId,
      };
      if (userId) {
        persistCurrentChat(userId, undefined, nextStatuses, {
          celebratedOrderId: orderId,
        });
      }
      setCelebratedOrderId(orderId);
    },
    [userId, persistCurrentChat],
  );

  // Restore chat from per-user sessionStorage when returning to / or refreshing this tab.
  // Never restores tokens, pending confirmation buttons, or replays past order animations.
  useEffect(() => {
    if (!ready || !token || !userId) {
      if (ready && !token) {
        hydratedUserIdRef.current = null;
        examplePromptsUserIdRef.current = null;
        lastOrderStatusesRef.current = {};
      }
      return;
    }
    if (hydratedUserIdRef.current === userId) return;

    const restored = loadChatState(getBrowserSessionStorage(), userId);
    hydratedUserIdRef.current = userId;
    lastOrderStatusesRef.current = restored.lastOrderStatuses;
    messagesRef.current = restored.messages;
    if (restored.celebratedOrderId) {
      celebratedOrderIdsRef.current.add(restored.celebratedOrderId);
    }
    metaRef.current = {
      suggestionUsed: restored.suggestionUsed,
      usualDismissed: restored.usualDismissed,
      celebratedOrderId: restored.celebratedOrderId,
    };

    setPending(null);
    setMessages(restored.messages);
    setSuggestionUsed(restored.suggestionUsed);
    setUsualDismissed(restored.usualDismissed);
    setCelebratedOrderId(null);

    if (profile && examplePromptsUserIdRef.current !== userId) {
      examplePromptsUserIdRef.current = userId;
      setExamplePrompts(
        pickExamplePrompts(profile, {
          hour: new Date().getHours(),
          storage: getBrowserLocalStorage(),
        }),
      );
    }
  }, [ready, token, userId, profile]);

  // Keep per-user sessionStorage updated as chat progresses in this tab.
  useEffect(() => {
    if (!userId || hydratedUserIdRef.current !== userId) return;
    persistCurrentChat(userId, messages, lastOrderStatusesRef.current, {
      suggestionUsed,
      usualDismissed,
      celebratedOrderId: metaRef.current.celebratedOrderId,
    });
  }, [userId, messages, suggestionUsed, usualDismissed, celebratedOrderId, persistCurrentChat]);

  useEffect(() => {
    speakRepliesRef.current = speakReplies;
    if (!speakReplies) {
      stopSpeaking();
      setIsSpeaking(false);
    }
  }, [speakReplies]);

  useEffect(() => {
    speechLangRef.current = speechLang;
  }, [speechLang]);

  useEffect(() => {
    setSttSupported(isSpeechRecognitionSupported());
    setTtsSupported(isSpeechSynthesisSupported());
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      stopSpeaking();
    };
  }, []);

  const readReplyAloud = useCallback((replyText: string) => {
    if (!speakRepliesRef.current) return;
    speakText(replyText, speechLangRef.current, {
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
    });
  }, []);

  function handleMicToggle() {
    setVoiceNote(null);
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const recognition = createSpeechRecognition(speechLang);
    if (!recognition) {
      setSttSupported(false);
      return;
    }

    recognitionRef.current = recognition;
    setIsListening(true);

    recognition.onresult = (event) => {
      const chunks: string[] = [];
      for (let i = 0; i < event.results.length; i++) {
        const transcript = event.results[i]?.[0]?.transcript?.trim();
        if (transcript) chunks.push(transcript);
      }
      const text = chunks.join(" ").trim();
      if (text) {
        // Fill input only — user always presses Send (never auto-orders or auto-sends).
        setInput(text);
        setVoiceNote("Voice captured. Review it and press Send.");
      }
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setVoiceNote("Microphone permission denied.");
      } else if (event.error === "no-speech") {
        setVoiceNote("No speech detected. Try again.");
      } else if (event.error !== "aborted") {
        setVoiceNote("Could not capture voice. Try again.");
      }
    };

    recognition.onend = () => {
      setIsListening(false);
      recognitionRef.current = null;
    };

    try {
      recognition.start();
    } catch {
      setIsListening(false);
      recognitionRef.current = null;
      setVoiceNote("Could not start microphone.");
    }
  }

  function handleStopSpeaking() {
    stopSpeaking();
    setIsSpeaking(false);
  }

  const refreshCart = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch<{ cart: CartData }>("/api/cart", { token });
      setCart(res.cart);
    } catch {
      // ignore transient cart refresh errors
    }
  }, [token]);

  const refreshPendingState = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch<{
        pending_confirmation: PendingConfirmation | null;
      }>("/api/chat/state", { token });
      setPending(res.pending_confirmation);
    } catch {
      // Fail closed: never keep a stale preview button if server state cannot be verified.
      setPending(null);
    }
  }, [token]);

  useEffect(() => {
    if (ready && !token) {
      router.replace("/login");
    }
  }, [ready, token, router]);

  const loadSuggestion = useCallback(
    async (extraExclude: string[] = []) => {
      if (!token) return;
      const seen = Array.from(new Set([...readSeenSuggestions(), ...extraExclude]));
      const seed = nextSuggestionSeed();
      const qs = `?exclude=${encodeURIComponent(seen.join(","))}&seed=${seed}`;
      try {
        const res = await apiFetch<WeatherSuggestionResponse>(
          `/api/suggestions/weather${qs}`,
          { token },
        );
        if (res.suggestion) {
          recordSeenSuggestion(res.suggestion.dish_id);
          setWeatherData(res);
          return;
        }
        const fallback = await apiFetch<FoodSuggestionResponse>(
          `/api/suggestions/food${qs}`,
          { token },
        );
        if (fallback.suggestion) {
          recordSeenSuggestion(fallback.suggestion.dish_id);
        }
        setWeatherData({ weather: res.weather, suggestion: fallback.suggestion });
      } catch {
        try {
          const fallback = await apiFetch<FoodSuggestionResponse>(
            `/api/suggestions/food${qs}`,
            { token },
          );
          if (fallback.suggestion) {
            recordSeenSuggestion(fallback.suggestion.dish_id);
          }
          setWeatherData({ weather: null, suggestion: fallback.suggestion });
        } catch {
          setWeatherData({ weather: null, suggestion: null });
        }
      }
    },
    [token],
  );

  useEffect(() => {
    if (!token) return;
    try {
      const notice = window.sessionStorage.getItem("twiggy_reorder_notice");
      if (notice) {
        setReorderNotice(notice);
        window.sessionStorage.removeItem("twiggy_reorder_notice");
      }
    } catch {
      // ignore
    }
    void refreshCart();
    void refreshPendingState();

    let active = true;
    void loadSuggestion();

    apiFetch<UsualSuggestionResponse>("/api/suggestions/usual", { token })
      .then((res) => {
        if (active) setUsualData(res);
      })
      .catch(() => {
        if (active) setUsualData({ usual: null });
      });

    return () => {
      active = false;
    };
  }, [token, refreshCart, refreshPendingState, loadSuggestion]);

  // Live order status updates pushed via SSE (Bearer auth header, auto-reconnect on drop).
  // Reconciles initial snapshot against per-user sessionStorage so status changes that
  // happened while browsing /orders still appear after returning to chat.
  useEffect(() => {
    if (!token || !userId) return;
    const activeUserId = userId;
    let cancelled = false;
    let retryDelayMs = 1500;
    let controller: AbortController | null = null;
    let retryTimer: number | null = null;

    async function connect() {
      if (cancelled) return;
      controller = new AbortController();
      try {
        const res = await fetch(`${API_BASE}/api/orders/stream`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "text/event-stream",
          },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`Order stream HTTP ${res.status}`);
        }
        retryDelayMs = 1500;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split("\n\n");
          buffer = blocks.pop() ?? "";

          for (const block of blocks) {
            const dataLine = block
              .split("\n")
              .find((line) => line.startsWith("data:"));
            if (!dataLine) continue;
            const raw = dataLine.slice(5).trim();
            if (!raw) continue;
            const payload = JSON.parse(raw) as {
              type?: string;
              previous_status?: string | null;
              orders?: OrderSnapshotItem[];
              order?: OrderSnapshotItem;
            };
            if (payload.type === "snapshot" && Array.isArray(payload.orders)) {
              const { nextStatuses, updates } = reconcileOrderSnapshot(
                lastOrderStatusesRef.current,
                payload.orders,
              );
              lastOrderStatusesRef.current = nextStatuses;
              if (updates.length > 0) {
                setMessages((prev) => appendUniqueMessages(prev, updates));
              } else {
                persistCurrentChat(activeUserId, undefined, nextStatuses);
              }
            } else if (payload.type === "order_status" && payload.order) {
              const o = payload.order;
              const prevStatus =
                payload.previous_status ?? lastOrderStatusesRef.current[o.order_id] ?? null;
              const nextStatuses = {
                ...lastOrderStatusesRef.current,
                [o.order_id]: o.status,
              };
              lastOrderStatusesRef.current = nextStatuses;
              const updateMsg: UiMessage = {
                id: `sse-${o.order_id}-${o.status}`,
                role: "assistant",
                content: formatOrderStatusUpdate(o, prevStatus),
              };
              setMessages((prev) => {
                const next = appendUniqueMessages(prev, [updateMsg]);
                persistCurrentChat(activeUserId, next, nextStatuses);
                return next;
              });
            }
          }
        }
      } catch {
        // Disconnect or transient network error — reconnect below unless unmounted.
      }

      if (!cancelled) {
        const wait = retryDelayMs;
        retryDelayMs = Math.min(retryDelayMs * 2, 15_000);
        retryTimer = window.setTimeout(() => void connect(), wait);
      }
    }

    void connect();

    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      controller?.abort();
    };
  }, [token, userId, persistCurrentChat]);

  useEffect(() => {
    if (messages.length === 0 && !pending) return;
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, pending]);

  async function sendChatText(text: string) {
    const trimmed = text.trim();
    if (!trimmed || !token || busy) return;

    setBannerError(null);
    setBusy(true);

    const userMsg: UiMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: trimmed,
    };
    const assistantId = `a-${Date.now()}`;
    const history = [...messages, userMsg].map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: "assistant", content: "", toolTrace: [] },
    ]);

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), CLIENT_CHAT_TIMEOUT_MS);

    try {
      const res = await fetch(`${API_BASE}/api/chat`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ messages: history, stream: true }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errBody = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        throw new Error(errBody.message || `Chat failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
          const dataLine = chunk
            .split("\n")
            .find((line) => line.startsWith("data:"));
          if (!dataLine) continue;
          const payloadText = dataLine.slice(5).trim();
          if (!payloadText) continue;

          const event = JSON.parse(payloadText) as {
            type: string;
            delta?: string;
            entry?: ToolTraceEntry;
            pending_confirmation?: PendingConfirmation | null;
            metrics?: ChatMetrics;
            code?: string;
            message?: string;
            result?: { reply?: string };
          };

          if (event.type === "text" && typeof event.delta === "string") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: m.content + event.delta }
                  : m,
              ),
            );
          } else if (event.type === "tool_trace" && event.entry) {
            const entry = event.entry;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, toolTrace: [...(m.toolTrace ?? []), entry] }
                  : m,
              ),
            );
          } else if (event.type === "preview") {
            setPending(event.pending_confirmation ?? null);
          } else if (event.type === "order") {
            const ord = (
              event as { order?: { order_id?: string; status?: string } }
            ).order;
            if (ord?.order_id) {
              const nextStatuses = {
                ...lastOrderStatusesRef.current,
                [ord.order_id]: ord.status || "PLACED",
              };
              lastOrderStatusesRef.current = nextStatuses;
              triggerOrderCelebration(ord.order_id, nextStatuses);
              setReorderNotice(null);
            }
          } else if (event.type === "metrics" && event.metrics) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, metrics: event.metrics } : m,
              ),
            );
          } else if (event.type === "error") {
            setBannerError(event.message || "Genie encountered an error.");
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, errorCode: event.code } : m,
              ),
            );
          } else if (
            event.type === "done" &&
            event.result &&
            typeof event.result.reply === "string"
          ) {
            const finalReply = cleanDisplayText(event.result.reply);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: finalReply } : m,
              ),
            );
            readReplyAloud(finalReply);
          }
        }
      }
    } catch (err) {
      const isAbort =
        err instanceof Error &&
        (err.name === "AbortError" || err.name === "TimeoutError");
      const msg = isAbort
        ? "Genie took too long to respond (timeout). Please try again. No order was placed."
        : err instanceof Error
          ? err.message
          : "Could not reach Twiggy Genie.";
      setBannerError(msg);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, content: m.content || msg } : m,
        ),
      );
    } finally {
      window.clearTimeout(timer);
      setBusy(false);
      await refreshCart();
      await refreshPendingState();
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    setInput("");
    setVoiceNote(null);
    await sendChatText(text);
  }

  async function handleConfirmButton() {
    if (!token || !pending || busy) return;
    setBannerError(null);
    setBusy(true);

    const confirmText =
      pending.stage === "AWAITING_EXTRA_CONFIRM"
        ? "Yes, confirm and place order"
        : "Yes, place order";
    const userConfirmMsg: UiMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: confirmText,
    };
    const history = messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));
    setMessages((prev) => [...prev, userConfirmMsg]);

    try {
      const data = await apiFetch<{
        reply?: string;
        order?: { order_id?: string } | null;
        tool_trace?: ToolTraceEntry[];
        pending_confirmation?: PendingConfirmation | null;
        metrics?: ChatMetrics;
      }>("/api/chat/confirm", {
        method: "POST",
        token,
        body: JSON.stringify({
          confirmation_id: pending.confirmation_id,
          messages: history,
        }),
      });
      if (data.order?.order_id) {
        const nextStatuses = {
          ...lastOrderStatusesRef.current,
          [data.order.order_id]:
            (data.order as { status?: string }).status || "PLACED",
        };
        lastOrderStatusesRef.current = nextStatuses;
        triggerOrderCelebration(data.order.order_id, nextStatuses);
        setReorderNotice(null);
      }
      const cleanReply = cleanDisplayText(data.reply || "Done.");
      setPending(data.pending_confirmation ?? null);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: cleanReply,
          toolTrace: data.tool_trace ?? [],
          metrics: data.metrics,
        },
      ]);
      readReplyAloud(cleanReply);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : "Confirmation failed.",
      );
    } finally {
      setBusy(false);
      await refreshCart();
      await refreshPendingState();
    }
  }

  async function handleSetQuantity(dishId: string, quantity: number) {
    if (!token || busy) return;
    setBannerError(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ cart: CartData }>("/api/cart/items", {
        method: "POST",
        token,
        body: JSON.stringify({ dish_id: dishId, quantity }),
      });
      setCart(res.cart);
      setPending(null);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : "Could not update cart.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (!ready || !token || !profile) {
    return (
      <div className="chat-page">
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "2rem",
          }}
        >
          <p className="muted" style={{ margin: 0 }}>
            Loading Twiggy Genie...
          </p>
        </div>
      </div>
    );
  }

  const suggestion = weatherData?.suggestion ?? null;
  const usual = usualData?.usual ?? null;
  const cartCount = (cart?.items ?? []).reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="chat-page">
      <div className="chat-main">
        <div className="chat-topbar">
          <div className="chat-topbar-meta">
            <span>{profile.city}</span>
            <span aria-hidden="true">·</span>
            <span>{formatFoodPreference(profile)}</span>
            {profile.allergens.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>avoiding {profile.allergens.join(", ")}</span>
              </>
            )}
            {profile.default_budget !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>budget ₹{profile.default_budget}</span>
              </>
            )}
          </div>

          <div className="chat-topbar-actions">
            <span className="badge badge-orange chat-lang-badge">
              English · Hinglish · Tenglish
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm cart-toggle-btn"
              onClick={() => setCartOpen(true)}
              aria-label={`Open cart (${cartCount} items)`}
            >
              Cart{cartCount > 0 ? ` (${cartCount})` : ""}
            </button>
          </div>
        </div>

        <div className="chat-scroll" ref={scrollRef}>
          <div className={`chat-column ${messages.length === 0 ? "is-empty" : ""}`}>
            {messages.length === 0 && (
              <div className="chat-welcome">
                <div style={{ textAlign: "center", display: "grid", gap: "0.45rem" }}>
                  <h1 className="chat-welcome-title font-heading">
                    What are you craving today?
                  </h1>
                  <p className="muted chat-welcome-subtitle">
                    Tell me what you want in {profile.city}. I&apos;ll respect your
                    diet and allergies, preview the cart, and wait for your
                    &ldquo;yes&rdquo; before placing any order.
                  </p>
                </div>

                {((usual && !usualDismissed) || (suggestion && !suggestionUsed)) && (
                  <div className="suggestion-pair">
                    {usual && !usualDismissed && (
                      <div
                        className="suggestion-card"
                        style={{ cursor: "default" }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "0.5rem",
                          }}
                        >
                          <span
                            style={{
                              fontSize: "0.75rem",
                              fontWeight: 700,
                              color: "var(--accent)",
                              textTransform: "uppercase",
                              letterSpacing: "0.03em",
                            }}
                          >
                            Your usual · {usual.restaurant_name}
                          </span>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => setUsualDismissed(true)}
                          >
                            Not today
                          </button>
                        </div>
                        <span style={{ fontWeight: 700, fontSize: "0.98rem" }}>
                          {usual.dish_name} — ₹{usual.price} ({usual.eta_minutes} min)
                          {usual.price_changed && (
                            <span
                              className="badge badge-yellow"
                              style={{ marginLeft: "0.45rem" }}
                            >
                              was ₹{usual.last_price}
                            </span>
                          )}
                        </span>
                        <span className="muted" style={{ fontSize: "0.84rem" }}>
                          {usual.reason} Clicking only previews — nothing is ordered until you say yes.
                        </span>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          style={{ width: "fit-content", marginTop: "auto" }}
                          disabled={busy}
                          onClick={() => {
                            setUsualDismissed(true);
                            void sendChatText(usual.prompt);
                          }}
                        >
                          Preview my usual
                        </button>
                      </div>
                    )}

                    {suggestion && !suggestionUsed && (
                      <div className="suggestion-card" style={{ cursor: "default" }}>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "0.5rem",
                          }}
                        >
                          <span
                            style={{
                              fontSize: "0.75rem",
                              fontWeight: 700,
                              color: "var(--accent)",
                              textTransform: "uppercase",
                              letterSpacing: "0.03em",
                            }}
                          >
                            {weatherData?.weather ? "Weather pick" : "Safe pick"} ·{" "}
                            {suggestion.restaurant_name}
                          </span>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={busy}
                            onClick={() => void loadSuggestion([suggestion.dish_id])}
                          >
                            Another pick
                          </button>
                        </div>
                        <span style={{ fontWeight: 700, fontSize: "0.98rem", display: "inline-flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                          <VegDot vegType={suggestion.veg_type} />
                          <span>
                            {suggestion.dish_name} — ₹{suggestion.price} ({suggestion.eta_minutes} min)
                          </span>
                        </span>
                        <span className="muted" style={{ fontSize: "0.84rem" }}>
                          {suggestion.reason} Tap Preview to ask Genie (won&apos;t order automatically).
                        </span>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          style={{ width: "fit-content", marginTop: "auto" }}
                          disabled={busy}
                          onClick={() => {
                            setSuggestionUsed(true);
                            void sendChatText(suggestion.prompt);
                          }}
                        >
                          Preview suggestion
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="example-grid" aria-label="Example prompts">
                  {examplePrompts.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      className="example-card"
                      disabled={busy}
                      onClick={() => void sendChatText(ex.text)}
                    >
                      <span className="example-label">{ex.label}</span>
                      <span className="example-text">&ldquo;{ex.text}&rdquo;</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`msg-bubble ${
                  m.role === "user" ? "msg-user" : "msg-assistant"
                }`}
              >
                <div>
                  {m.content ? cleanDisplayText(m.content) : busy ? "..." : ""}
                </div>
                {((m.toolTrace && m.toolTrace.length > 0) || m.metrics) && (
                  <details style={{ marginTop: "0.45rem", fontSize: "0.78rem" }}>
                    <summary style={{ cursor: "pointer", color: "var(--text-muted)" }}>
                      Tool calls ({m.toolTrace?.length ?? 0})
                    </summary>
                    {m.toolTrace && m.toolTrace.length > 0 && (
                      <ul style={{ margin: "0.35rem 0 0 1.1rem", padding: 0 }}>
                        {m.toolTrace.map((t, idx) => (
                          <li key={idx} style={{ marginBottom: "0.28rem" }}>
                            <strong>{t.tool}</strong> ({t.duration_ms}ms)
                            {t.error ? (
                              <span style={{ color: "var(--danger)" }}>
                                {" "}
                                — {t.error.code}:{" "}
                                {cleanDisplayText(t.error.message)}
                              </span>
                            ) : (
                              <span style={{ color: "var(--success)" }}>
                                {" "}
                                — ok
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {m.metrics && (
                      <div
                        className="muted"
                        style={{ marginTop: "0.35rem", fontSize: "0.72rem" }}
                      >
                        {m.metrics.model} · {m.metrics.latency_ms}ms · tokens:{" "}
                        {m.metrics.total_tokens}
                      </div>
                    )}
                  </details>
                )}
              </div>
            ))}

            {pending && (
              <div className="preview-card">
                {reorderNotice && (
                  <div className="alert-warning" style={{ marginBottom: "0.55rem", fontSize: "0.82rem" }}>
                    {reorderNotice}
                  </div>
                )}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "0.45rem",
                    gap: "0.5rem",
                    flexWrap: "wrap",
                  }}
                >
                  <strong className="font-heading">
                    Order preview — {pending.preview.restaurant.name}
                  </strong>
                  <span className="badge badge-orange">
                    ETA {pending.preview.eta_minutes} min
                  </span>
                </div>
                <ul
                  style={{
                    listStyle: "none",
                    margin: "0 0 0.55rem",
                    padding: 0,
                    display: "grid",
                    gap: "0.25rem",
                    fontSize: "0.9rem",
                  }}
                >
                  {pending.preview.items.map((item) => (
                    <li
                      key={item.dish_id}
                      style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
                    >
                      <VegDot
                        vegType={
                          (item as { veg_type?: "veg" | "egg" | "nonveg" }).veg_type
                        }
                      />
                      <span>
                        {item.quantity} × {item.name} — ₹{item.line_total}
                      </span>
                    </li>
                  ))}
                </ul>
                <div style={{ fontSize: "0.92rem", marginBottom: "0.65rem" }}>
                  Total: <strong>₹{pending.total}</strong>
                  {pending.over_budget && pending.budget_limit !== null && (
                    <div className="alert-error" style={{ marginTop: "0.4rem" }}>
                      Over your ₹{pending.budget_limit} budget by ₹
                      {pending.over_budget_by}.
                    </div>
                  )}
                  {pending.requires_high_value && (
                    <div className="alert-warning" style={{ marginTop: "0.4rem" }}>
                      Total exceeds ₹2,000 — requires a second confirmation.
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-success"
                  disabled={busy}
                  onClick={handleConfirmButton}
                >
                  {pending.stage === "AWAITING_EXTRA_CONFIRM"
                    ? `Confirm again & place ₹${pending.total} order`
                    : `Yes, place order (₹${pending.total})`}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="chat-composer-dock">
          <div className="chat-composer-inner">
            {bannerError && (
              <div role="alert" className="alert-error" style={{ padding: "0.55rem 0.8rem" }}>
                {cleanDisplayText(bannerError)}
              </div>
            )}

            {(sttSupported || ttsSupported) && (
              <div className="voice-toolbar" role="group" aria-label="Voice controls">
                <select
                  className="voice-lang-select"
                  value={speechLang}
                  onChange={(e) => setSpeechLang(e.target.value as SpeechLanguage)}
                  aria-label="Voice language"
                  disabled={busy || isListening}
                >
                  {SPEECH_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>

                {ttsSupported && (
                  <>
                    <button
                      type="button"
                      className={`btn btn-sm ${
                        speakReplies ? "btn-primary" : "btn-outline"
                      }`}
                      aria-pressed={speakReplies}
                      onClick={() => setSpeakReplies((prev) => !prev)}
                    >
                      {speakReplies ? "Speaker: On" : "Speaker: Off"}
                    </button>

                    {isSpeaking && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={handleStopSpeaking}
                        aria-label="Stop speaking"
                      >
                        Stop
                      </button>
                    )}
                  </>
                )}

                {voiceNote && (
                  <span className="muted" style={{ fontSize: "0.78rem" }}>
                    {voiceNote}
                  </span>
                )}
              </div>
            )}

            <form onSubmit={handleSubmit} className="chat-composer-form">
              <input
                type="text"
                className="chat-composer-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder='Ask Genie: "something spicy under ₹300, no peanuts"'
                disabled={busy}
                aria-label="Message Twiggy Genie"
              />
              {sttSupported && (
                <button
                  type="button"
                  className={`btn btn-sm ${
                    isListening ? "btn-danger" : "btn-outline"
                  }`}
                  onClick={handleMicToggle}
                  disabled={busy}
                  aria-pressed={isListening}
                  aria-label={isListening ? "Stop listening" : "Speak message"}
                >
                  {isListening ? "Stop mic" : "Mic"}
                </button>
              )}
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || !input.trim()}
              >
                {busy ? "..." : "Send"}
              </button>
            </form>

            <p className="chat-composer-hint muted">
              Genie checks diet, allergies &amp; budget — and never orders without your yes.
            </p>
          </div>
        </div>
      </div>

      {celebratedOrderId && (
        <ChefCatCelebration
          orderId={celebratedOrderId}
          onDismiss={() => setCelebratedOrderId(null)}
        />
      )}

      {cartOpen && (
        <div
          className="cart-backdrop"
          onClick={() => setCartOpen(false)}
          aria-hidden="true"
        />
      )}

      <CartPanel
        cart={cart}
        busy={busy}
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        onSetQuantity={handleSetQuantity}
        onPreviewRequest={() => {
          setCartOpen(false);
          void sendChatText("preview my order");
        }}
      />
    </div>
  );
}
