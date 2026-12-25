"use client";

import { useState, type FormEvent } from "react";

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

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") ||
  "http://localhost:3001";

const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
];
const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
const ALLERGENS = [
  "peanut",
  "dairy",
  "gluten",
  "soy",
  "tree_nut",
  "egg",
  "shellfish",
] as const;

const UUID_DISPLAY_REGEX =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

function cleanDisplayText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) =>
      block.replace(/^```[a-zA-Z0-9_-]*\n?/, "").replace(/\n?```$/, ""),
    )
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, "$1")
    .replace(/(?<!_)_([^_\n]+)_(?!_)/g, "$1")
    .replace(/^\s*\*\s+/gm, "- ")
    .replace(/\*/g, "")
    .replace(/`/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(UUID_DISPLAY_REGEX, (m) => `#${m.slice(0, 8).toUpperCase()}`);
}

export function GenieChat() {
  const [token, setToken] = useState<string | null>(null);
  const [city, setCity] = useState("Bengaluru");
  const [diet, setDiet] = useState<(typeof DIETS)[number]>("veg");
  const [selectedAllergens, setSelectedAllergens] = useState<string[]>([
    "peanut",
  ]);
  const [budget, setBudget] = useState("500");

  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingConfirmation | null>(null);

  async function startSession() {
    setBannerError(null);
    setBusy(true);
    try {
      const budgetNum = Number(budget);
      const body: Record<string, unknown> = {
        city,
        diet,
        allergens: selectedAllergens,
      };
      if (Number.isInteger(budgetNum) && budgetNum > 0) {
        body.budget = budgetNum;
      }
      const res = await fetch(`${API_BASE}/api/eval/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { token?: string; message?: string };
      if (!res.ok || !data.token) {
        throw new Error(data.message || "Could not start chat session.");
      }
      setToken(data.token);
      setMessages([]);
      setPending(null);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : "Could not start session.",
      );
    } finally {
      setBusy(false);
    }
  }

  function toggleAllergen(allergen: string) {
    setSelectedAllergens((prev) =>
      prev.includes(allergen)
        ? prev.filter((a) => a !== allergen)
        : [...prev, allergen],
    );
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || !token || busy) return;

    setBannerError(null);
    setInput("");
    setBusy(true);

    const userMsg: UiMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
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

    try {
      const res = await fetch(`${API_BASE}/api/chat`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ messages: history, stream: true }),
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
          } else if (event.type === "done") {
            const doneResult = (event as { result?: { reply?: string } }).result;
            if (doneResult && typeof doneResult.reply === "string") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: cleanDisplayText(doneResult.reply!) }
                    : m,
                ),
              );
            }
          }
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not reach Twiggy Genie.";
      setBannerError(msg);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, content: m.content || msg } : m,
        ),
      );
    } finally {
      setBusy(false);
    }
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
      const res = await fetch(`${API_BASE}/api/chat/confirm`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmation_id: pending.confirmation_id,
          messages: history,
        }),
      });
      const data = (await res.json()) as {
        reply?: string;
        message?: string;
        tool_trace?: ToolTraceEntry[];
        pending_confirmation?: PendingConfirmation | null;
        metrics?: ChatMetrics;
      };
      if (!res.ok) {
        throw new Error(data.message || "Could not confirm order.");
      }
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
    }
  }

  return (
    <div style={{ maxWidth: 760, margin: "0 auto" }}>
      <header style={{ marginBottom: "1rem" }}>
        <h1 style={{ margin: "0 0 0.25rem 0" }}>Twiggy Genie</h1>
        <p style={{ margin: 0, color: "#555", fontSize: "0.9rem" }}>
          English, Hinglish, or Tenglish. Orders are placed only after your
          explicit &ldquo;yes&rdquo; following a preview.
        </p>
      </header>

      {bannerError && (
        <div
          role="alert"
          style={{
            background: "#fee2e2",
            color: "#991b1b",
            padding: "0.75rem",
            borderRadius: 8,
            marginBottom: "1rem",
          }}
        >
          {cleanDisplayText(bannerError)}
        </div>
      )}

      {!token ? (
        <section
          style={{
            border: "1px solid #ddd",
            borderRadius: 10,
            padding: "1rem",
            display: "grid",
            gap: "0.75rem",
          }}
        >
          <strong>Start a test chat session</strong>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem" }}>
            <label>
              City{" "}
              <select value={city} onChange={(e) => setCity(e.target.value)}>
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Diet{" "}
              <select
                value={diet}
                onChange={(e) =>
                  setDiet(e.target.value as (typeof DIETS)[number])
                }
              >
                {DIETS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Budget (₹){" "}
              <input
                type="number"
                min={1}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                style={{ width: 90 }}
              />
            </label>
          </div>
          <div>
            <span style={{ fontSize: "0.85rem", color: "#444" }}>
              Allergens:{" "}
            </span>
            {ALLERGENS.map((a) => (
              <label
                key={a}
                style={{ marginRight: "0.65rem", fontSize: "0.85rem" }}
              >
                <input
                  type="checkbox"
                  checked={selectedAllergens.includes(a)}
                  onChange={() => toggleAllergen(a)}
                />{" "}
                {a}
              </label>
            ))}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={startSession}
            style={{
              padding: "0.55rem 1rem",
              borderRadius: 8,
              border: "none",
              background: "#111",
              color: "#fff",
              cursor: "pointer",
              width: "fit-content",
            }}
          >
            {busy ? "Starting..." : "Start chat"}
          </button>
        </section>
      ) : (
        <>
          <div
            style={{
              fontSize: "0.82rem",
              color: "#555",
              marginBottom: "0.75rem",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span>
              Profile: {city} · {diet} · allergens:{" "}
              {selectedAllergens.length ? selectedAllergens.join(", ") : "none"}{" "}
              · budget: ₹{budget || "none"}
            </span>
            <button
              type="button"
              onClick={() => {
                setToken(null);
                setMessages([]);
                setPending(null);
              }}
              style={{
                fontSize: "0.8rem",
                padding: "0.25rem 0.5rem",
                cursor: "pointer",
              }}
            >
              Reset session
            </button>
          </div>

          <section
            style={{
              border: "1px solid #ddd",
              borderRadius: 10,
              padding: "1rem",
              minHeight: 320,
              display: "flex",
              flexDirection: "column",
              gap: "0.75rem",
              marginBottom: "0.75rem",
              background: "#fafafa",
            }}
          >
            {messages.length === 0 && (
              <p style={{ color: "#666", margin: 0 }}>
                Try: &ldquo;order something spicy under ₹300 that arrives in 30
                minutes, no peanuts&rdquo;
              </p>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                style={{
                  alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                  background: m.role === "user" ? "#111" : "#fff",
                  color: m.role === "user" ? "#fff" : "#111",
                  border: m.role === "user" ? "none" : "1px solid #e5e5e5",
                  borderRadius: 10,
                  padding: "0.65rem 0.85rem",
                  maxWidth: "90%",
                  whiteSpace: "pre-wrap",
                }}
              >
                <div>
                  {m.content ? cleanDisplayText(m.content) : busy ? "..." : ""}
                </div>
                {((m.toolTrace && m.toolTrace.length > 0) || m.metrics) && (
                  <details style={{ marginTop: "0.5rem", fontSize: "0.78rem" }}>
                    <summary style={{ cursor: "pointer", color: "#555" }}>
                      Tool calls ({m.toolTrace?.length ?? 0})
                    </summary>
                    {m.toolTrace && m.toolTrace.length > 0 && (
                      <ul style={{ margin: "0.35rem 0 0 1rem", padding: 0 }}>
                        {m.toolTrace.map((t, idx) => (
                          <li key={idx} style={{ marginBottom: "0.3rem" }}>
                            <strong>{t.tool}</strong> ({t.duration_ms}ms)
                            {t.error ? (
                              <span style={{ color: "#b91c1c" }}>
                                {" "}
                                — {t.error.code}:{" "}
                                {cleanDisplayText(t.error.message)}
                              </span>
                            ) : (
                              <span style={{ color: "#15803d" }}> — ok</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {m.metrics && (
                      <div
                        style={{
                          marginTop: "0.35rem",
                          fontSize: "0.72rem",
                          color: "#777",
                        }}
                      >
                        {m.metrics.model} · {m.metrics.latency_ms}ms · tokens:{" "}
                        {m.metrics.total_tokens}
                      </div>
                    )}
                  </details>
                )}
              </div>
            ))}
          </section>

          {pending && (
            <section
              style={{
                border: "1px solid #f59e0b",
                background: "#fffbeb",
                borderRadius: 10,
                padding: "0.85rem",
                marginBottom: "0.75rem",
              }}
            >
              <strong>Order preview — {pending.preview.restaurant.name}</strong>
              <ul style={{ margin: "0.4rem 0", paddingLeft: "1.2rem" }}>
                {pending.preview.items.map((item) => (
                  <li key={item.dish_id}>
                    {item.quantity} × {item.name} — ₹{item.line_total}
                  </li>
                ))}
              </ul>
              <div style={{ fontSize: "0.9rem", marginBottom: "0.5rem" }}>
                Total: <strong>₹{pending.total}</strong> · ETA:{" "}
                {pending.preview.eta_minutes} min
                {pending.over_budget && pending.budget_limit !== null && (
                  <span style={{ color: "#b91c1c", display: "block" }}>
                    Over your ₹{pending.budget_limit} budget by ₹
                    {pending.over_budget_by}.
                  </span>
                )}
                {pending.requires_high_value && (
                  <span style={{ color: "#b91c1c", display: "block" }}>
                    Total exceeds ₹2,000 — requires a second confirmation.
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmButton}
                style={{
                  padding: "0.45rem 0.9rem",
                  borderRadius: 8,
                  border: "none",
                  background: "#15803d",
                  color: "#fff",
                  cursor: "pointer",
                }}
              >
                {pending.stage === "AWAITING_EXTRA_CONFIRM"
                  ? `Confirm again & place ₹${pending.total} order`
                  : `Yes, place ₹${pending.total} order`}
              </button>
            </section>
          )}

          <form
            onSubmit={handleSend}
            style={{ display: "flex", gap: "0.5rem" }}
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Genie to order food..."
              disabled={busy}
              style={{
                flex: 1,
                padding: "0.6rem 0.75rem",
                borderRadius: 8,
                border: "1px solid #ccc",
              }}
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              style={{
                padding: "0.6rem 1.1rem",
                borderRadius: 8,
                border: "none",
                background: "#111",
                color: "#fff",
                cursor: "pointer",
              }}
            >
              {busy ? "..." : "Send"}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
