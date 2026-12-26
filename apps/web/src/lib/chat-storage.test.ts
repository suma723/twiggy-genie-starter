import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  appendUniqueMessages,
  chatStorageKey,
  clearChatState,
  loadChatState,
  reconcileOrderSnapshot,
  saveChatState,
  type StorageLike,
} from "./chat-storage.ts";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

describe("chat-storage helpers (per-user sessionStorage)", () => {
  it("keeps chat keyed separately per user and survives reloads", () => {
    const storage = createMemoryStorage();
    saveChatState(storage, "user-a", {
      messages: [
        { id: "u-1", role: "user", content: "veg biryani please" },
        { id: "a-1", role: "assistant", content: "Found Veg Biryani for ₹220." },
      ],
      lastOrderStatuses: { "ord-1": "PLACED" },
      suggestionUsed: true,
      usualDismissed: false,
      celebratedOrderId: "ord-1",
    });
    saveChatState(storage, "user-b", {
      messages: [{ id: "u-2", role: "user", content: "masala dosa" }],
      lastOrderStatuses: {},
      suggestionUsed: false,
      usualDismissed: true,
      celebratedOrderId: null,
    });

    const loadedA = loadChatState(storage, "user-a");
    const loadedB = loadChatState(storage, "user-b");
    const freshC = loadChatState(storage, "user-c");

    assert.equal(loadedA.messages.length, 2);
    assert.equal(loadedA.lastOrderStatuses["ord-1"], "PLACED");
    assert.equal(loadedA.suggestionUsed, true);
    assert.equal(loadedA.celebratedOrderId, "ord-1");

    assert.equal(loadedB.messages.length, 1);
    assert.equal(loadedB.messages[0]?.content, "masala dosa");
    assert.equal(loadedB.usualDismissed, true);

    assert.deepEqual(freshC.messages, []);
    assert.deepEqual(freshC.lastOrderStatuses, {});
  });

  it("never stores tokens or pending confirmation objects, and drops empty placeholders", () => {
    const storage = createMemoryStorage();
    const withUnsafe = {
      messages: [
        {
          id: "u-1",
          role: "user" as const,
          content: "order",
          token: "secret-jwt-should-not-persist",
        } as never,
        {
          id: "a-empty",
          role: "assistant" as const,
          content: "",
        },
        {
          id: "a-1",
          role: "assistant" as const,
          content: "Preview ready",
          toolTrace: [
            {
              tool: "preview_order",
              input: {
                budget: 300,
                authorization: "Bearer abc",
                token: "xyz",
              },
              output: {
                confirmation_id: "conf-1",
                access_token: "nope",
              },
              duration_ms: 42,
            },
          ],
        },
      ],
      pending: { confirmation_id: "stale-conf" },
      token: "outer-secret",
      lastOrderStatuses: {},
      suggestionUsed: false,
      usualDismissed: false,
      celebratedOrderId: null,
    };

    saveChatState(storage, "user-a", withUnsafe);
    const raw = storage.getItem(chatStorageKey("user-a")) ?? "";

    assert.equal(raw.includes("secret-jwt-should-not-persist"), false);
    assert.equal(raw.includes("outer-secret"), false);
    assert.equal(raw.includes("Bearer abc"), false);
    assert.equal(raw.includes("stale-conf"), false);
    assert.equal(raw.includes("access_token"), false);
    assert.equal(raw.includes("a-empty"), false);

    const loaded = loadChatState(storage, "user-a");
    assert.equal(loaded.messages.length, 2);
    assert.equal(loaded.messages[1]?.toolTrace?.[0]?.input.budget, 300);
    assert.equal("authorization" in (loaded.messages[1]?.toolTrace?.[0]?.input ?? {}), false);
  });

  it("clears all twiggy chat entries on logout while leaving unrelated keys alone", () => {
    const storage = createMemoryStorage();
    storage.setItem("other_key", "keep-me");
    saveChatState(storage, "user-a", {
      messages: [{ id: "u-1", role: "user", content: "hi" }],
      lastOrderStatuses: {},
      suggestionUsed: false,
      usualDismissed: false,
      celebratedOrderId: null,
    });
    saveChatState(storage, "user-b", {
      messages: [{ id: "u-2", role: "user", content: "hello" }],
      lastOrderStatuses: {},
      suggestionUsed: false,
      usualDismissed: false,
      celebratedOrderId: null,
    });

    clearChatState(storage, "user-a");

    assert.deepEqual(loadChatState(storage, "user-a").messages, []);
    assert.deepEqual(loadChatState(storage, "user-b").messages, []);
    assert.equal(storage.getItem("other_key"), "keep-me");
  });

  it("handles corrupt JSON gracefully by starting a fresh chat", () => {
    const storage = createMemoryStorage();
    storage.setItem(chatStorageKey("user-a"), "{not-valid-json");
    const loaded = loadChatState(storage, "user-a");
    assert.deepEqual(loaded.messages, []);
    assert.deepEqual(loaded.lastOrderStatuses, {});
  });

  it("seeds statuses silently on a fresh tab and emits missed updates after returning", () => {
    const orderList = [
      {
        order_id: "ord-1",
        short_order_number: "#12345678",
        restaurant_name: "Spice Garden",
        status: "PLACED",
      },
    ];

    // Fresh tab: seed only, no spam message.
    const fresh = reconcileOrderSnapshot({}, orderList);
    assert.equal(fresh.nextStatuses["ord-1"], "PLACED");
    assert.equal(fresh.updates.length, 0);

    // User visited /orders; while away, status changed to ACCEPTED.
    const returned = reconcileOrderSnapshot(fresh.nextStatuses, [
      { ...orderList[0]!, status: "ACCEPTED" },
    ]);
    assert.equal(returned.nextStatuses["ord-1"], "ACCEPTED");
    assert.equal(returned.updates.length, 1);
    assert.match(
      returned.updates[0]!.content,
      /Live update: Order #12345678 from Spice Garden is now ACCEPTED\./,
    );

    // Deduplicates repeated status messages.
    const merged = appendUniqueMessages(returned.updates, returned.updates);
    assert.equal(merged.length, 1);
  });

  it("new tab (empty storage) starts fresh", () => {
    const tab1 = createMemoryStorage();
    const tab2 = createMemoryStorage();
    saveChatState(tab1, "user-a", {
      messages: [{ id: "u-1", role: "user", content: "tab 1 chat" }],
      lastOrderStatuses: { "ord-1": "PLACED" },
      suggestionUsed: false,
      usualDismissed: false,
      celebratedOrderId: null,
    });
    assert.equal(loadChatState(tab1, "user-a").messages.length, 1);
    assert.equal(loadChatState(tab2, "user-a").messages.length, 0);
  });
});
