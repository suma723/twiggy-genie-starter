import type { AddressInfo } from "node:net";
import { serve, type ServerType } from "@hono/node-server";
import {
  closeTestPool,
  getTestPool,
  runMigrations,
  seedDatabase,
} from "@twiggy/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

interface SseEvent {
  event: string;
  data: Record<string, unknown>;
}

async function readSseEvents(
  url: string,
  token: string,
  stopWhen: (events: SseEvent[]) => boolean,
  timeoutMs = 5_000,
): Promise<SseEvent[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const events: SseEvent[] = [];

  try {
    const res = await fetch(url, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "text/event-stream",
      },
      signal: controller.signal,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        const lines = block.split("\n");
        const eventLine = lines.find((l) => l.startsWith("event:"));
        const dataLine = lines.find((l) => l.startsWith("data:"));
        if (!dataLine) continue;
        const data = JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown>;
        events.push({
          event: eventLine ? eventLine.slice(6).trim() : "message",
          data,
        });
        if (stopWhen(events)) {
          controller.abort();
          return events;
        }
      }
    }
  } catch (err) {
    if (!(err instanceof Error && err.name === "AbortError")) {
      throw err;
    }
  } finally {
    clearTimeout(timer);
  }
  return events;
}

describe("Module 9 Feature 2: Live order tracking SSE (/api/orders/stream)", () => {
  const createdUserIds: string[] = [];
  let server: ServerType;
  let baseUrl = "";

  // Stage durations with comfortable margin over remote Postgres roundtrips.
  const app = createApp({
    pool: getTestPool(),
    commerce: {
      enforceOpenHours: false,
      stageDurationsMs: {
        placedMs: 1_200,
        acceptedMs: 10_000,
        preparingMs: 10_000,
        outForDeliveryMs: 10_000,
      },
    },
    orderStream: {
      pollIntervalMs: 150,
      maxDurationMs: 7_000,
    },
  });

  beforeAll(async () => {
    const pool = getTestPool();
    await runMigrations(pool);
    const countRes = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM restaurants",
    );
    if ((countRes.rows[0]?.count ?? 0) !== 120) {
      await seedDatabase(pool);
    }

    server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, () => {});
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  }, 60_000);

  afterAll(async () => {
    server?.close();
    if (createdUserIds.length > 0) {
      await getTestPool().query(
        "DELETE FROM users WHERE id = ANY($1::uuid[])",
        [createdUserIds],
      );
    }
    await closeTestPool();
  });

  async function createEvalUser() {
    const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: [],
        city: "Bengaluru",
      }),
    });
    const { token } = (await tokenRes.json()) as { token: string };
    const pRes = await fetch(`${baseUrl}/api/profile`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const { profile } = (await pRes.json()) as {
      profile: { user_id: string };
    };
    createdUserIds.push(profile.user_id);
    return { token, userId: profile.user_id };
  }

  async function placeOrder(token: string, dishId: string): Promise<string> {
    await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
    });
    const previewRes = await fetch(`${baseUrl}/api/orders/preview`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    const preview = (await previewRes.json()) as { confirmation_id: string };
    const orderRes = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
    });
    const orderJson = (await orderRes.json()) as {
      order: { order_id: string };
    };
    return orderJson.order.order_id;
  }

  it("requires auth, pushes PLACED -> ACCEPTED status updates, and isolates two users", async () => {
    const unauth = await fetch(`${baseUrl}/api/orders/stream`);
    expect(unauth.status).toBe(401);

    const dishRes = await getTestPool().query<{ id: string }>(
      `SELECT d.id
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND d.veg_type = 'veg'
       ORDER BY d.id ASC LIMIT 1`,
    );
    const dishId = dishRes.rows[0]!.id;

    const userA = await createEvalUser();
    const userB = await createEvalUser();

    const orderAId = await placeOrder(userA.token, dishId);

    const [eventsA, eventsB] = await Promise.all([
      readSseEvents(
        `${baseUrl}/api/orders/stream`,
        userA.token,
        (evs) =>
          evs.some(
            (e) =>
              e.event === "order_status" &&
              (e.data.order as { status?: string })?.status === "ACCEPTED",
          ),
        6_500,
      ),
      readSseEvents(
        `${baseUrl}/api/orders/stream`,
        userB.token,
        (evs) => evs.length >= 2,
        1_200,
      ),
    ]);

    const snapshotA = eventsA.find((e) => e.event === "snapshot");
    expect(snapshotA, JSON.stringify(eventsA)).toBeDefined();
    const snapOrdersA = snapshotA!.data.orders as Array<{ order_id: string }>;
    expect(snapOrdersA.some((o) => o.order_id === orderAId)).toBe(true);

    const acceptedEvent = eventsA.find(
      (e) =>
        e.event === "order_status" &&
        (e.data.order as { order_id?: string; status?: string })?.order_id ===
          orderAId &&
        (e.data.order as { status?: string })?.status === "ACCEPTED",
    );
    expect(acceptedEvent, `eventsA=${JSON.stringify(eventsA)}`).toBeDefined();
    expect(acceptedEvent!.data.previous_status).toBe("PLACED");
    expect(
      (acceptedEvent!.data.order as { short_order_number?: string })
        .short_order_number,
    ).toMatch(/^#[A-F0-9]{8}$/);

    // Strict two-user isolation: User B never sees User A's order in snapshot or updates.
    const snapshotB = eventsB.find((e) => e.event === "snapshot");
    expect(snapshotB).toBeDefined();
    expect(snapshotB!.data.orders).toEqual([]);
    expect(eventsB.some((e) => e.event === "order_status")).toBe(false);
  }, 30_000);
});
