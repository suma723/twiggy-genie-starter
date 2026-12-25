"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  API_BASE,
  apiFetch,
  cleanDisplayText,
  type CartData,
  type WeatherSuggestionResponse,
} from "../lib/api";
import { useSession } from "../lib/session";
import { CartPanel } from "./CartPanel";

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

export function GenieChat() {
  const router = useRouter();
  const { ready, token, profile } = useSession();

  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const [cart, setCart] = useState<CartData | null>(null);
  const [weatherData, setWeatherData] =
    useState<WeatherSuggestionResponse | null>(null);
  const [suggestionUsed, setSuggestionUsed] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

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
      // ignore
    }
  }, [token]);

  useEffect(() => {
    if (ready && !token) {
      router.replace("/login");
    }
  }, [ready, token, router]);

  useEffect(() => {
    if (!token) return;
    void refreshCart();
    void refreshPendingState();

    let active = true;
    apiFetch<WeatherSuggestionResponse>("/api/suggestions/weather", { token })
      .then((res) => {
        if (active) setWeatherData(res);
      })
      .catch(() => {
        if (active) setWeatherData({ weather: null, suggestion: null });
      });

    return () => {
      active = false;
    };
  }, [token, refreshCart, refreshPendingState]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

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
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: cleanDisplayText(event.result!.reply!) }
                  : m,
              ),
            );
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
      setPending(data.pending_confirmation ?? null);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: cleanDisplayText(data.reply || "Done."),
          toolTrace: data.tool_trace ?? [],
          metrics: data.metrics,
        },
      ]);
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
      <div className="card">
        <p className="muted" style={{ margin: 0 }}>
          Loading Twiggy Genie...
        </p>
      </div>
    );
  }

  const suggestion = weatherData?.suggestion ?? null;

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          flexWrap: "wrap",
          gap: "0.5rem",
        }}
      >
        <div>
          <h1 style={{ fontSize: "1.55rem" }}>Order with Genie</h1>
          <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.88rem" }}>
            {profile.city} · {profile.diet}
            {profile.allergens.length > 0
              ? ` · avoiding ${profile.allergens.join(", ")}`
              : ""}
            {profile.default_budget !== null
              ? ` · budget ₹${profile.default_budget}`
              : ""}
          </p>
        </div>
        <span className="badge badge-orange">
          English · Hinglish · Tenglish
        </span>
      </div>

      {bannerError && (
        <div role="alert" className="alert-error">
          {cleanDisplayText(bannerError)}
        </div>
      )}

      <div className="chat-layout">
        <section style={{ display: "grid", gap: "0.75rem" }}>
          <div className="chat-messages" ref={scrollRef}>
            {messages.length === 0 && (
              <div style={{ display: "grid", gap: "0.75rem" }}>
                <p style={{ margin: 0, fontSize: "0.95rem" }}>
                  Hi! Tell me what you&apos;re craving in {profile.city}. I&apos;ll
                  respect your diet and allergies, preview the cart, and wait for
                  your &ldquo;yes&rdquo; before placing any order.
                </p>

                {suggestion && !suggestionUsed && (
                  <button
                    type="button"
                    className="suggestion-card"
                    disabled={busy}
                    onClick={() => {
                      setSuggestionUsed(true);
                      void sendChatText(suggestion.prompt);
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.78rem",
                        fontWeight: 700,
                        color: "var(--accent)",
                        textTransform: "uppercase",
                        letterSpacing: "0.03em",
                      }}
                    >
                      Weather pick · {suggestion.restaurant_name}
                    </span>
                    <span style={{ fontWeight: 700, fontSize: "0.98rem" }}>
                      {suggestion.dish_name} — ₹{suggestion.price} ({suggestion.eta_minutes} min)
                    </span>
                    <span className="muted" style={{ fontSize: "0.84rem" }}>
                      {suggestion.reason} Tap to ask Genie (won&apos;t order automatically).
                    </span>
                  </button>
                )}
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
          </div>

          {pending && (
            <div className="preview-card">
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
                  margin: "0 0 0.55rem",
                  paddingLeft: "1.15rem",
                  fontSize: "0.9rem",
                }}
              >
                {pending.preview.items.map((item) => (
                  <li key={item.dish_id}>
                    {item.quantity} × {item.name} — ₹{item.line_total}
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

          <form
            onSubmit={handleSubmit}
            style={{ display: "flex", gap: "0.5rem" }}
          >
            <input
              type="text"
              className="input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Try: "something spicy under ₹300, no peanuts"'
              disabled={busy}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !input.trim()}
            >
              {busy ? "..." : "Send"}
            </button>
          </form>
        </section>

        <CartPanel
          cart={cart}
          busy={busy}
          onSetQuantity={handleSetQuantity}
          onPreviewRequest={() => void sendChatText("preview my order")}
        />
      </div>
    </div>
  );
}
