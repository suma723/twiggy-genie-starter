import type { AddressInfo } from "node:net";
import { serve, type ServerType } from "@hono/node-server";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
  closeTestPool,
  getTestPool,
  runMigrations,
  seedDatabase,
} from "@twiggy/db";
import { MCP_TOOL_NAMES } from "@twiggy/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

function istDate(hh: number, mm: number): Date {
  const utcMs =
    Date.UTC(2026, 11, 24, 0, 0, 0) + (hh * 60 + mm - 330) * 60_000;
  return new Date(utcMs);
}

function hasDescriptionKeyDeep(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasDescriptionKeyDeep);
  if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === "description") return true;
      if (hasDescriptionKeyDeep(v)) return true;
    }
  }
  return false;
}

function parseToolText(result: { content?: unknown }): Record<string, unknown> {
  const content = Array.isArray(result.content) ? result.content : [];
  const first = content[0] as { type?: string; text?: string } | undefined;
  expect(first?.type).toBe("text");
  return JSON.parse(first?.text ?? "{}") as Record<string, unknown>;
}

async function startTestServer(
  app: ReturnType<typeof createApp>,
): Promise<{ server: ServerType; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = serve(
      { fetch: app.fetch, port: 0, hostname: "127.0.0.1" },
      (info: AddressInfo) => {
        resolve({ server, baseUrl: `http://127.0.0.1:${info.port}` });
      },
    );
  });
}

async function closeServer(server: ServerType): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

async function connectMcpClient(
  mcpUrl: string,
  token: string,
  mode: "legacy" | { pin: string },
): Promise<{ client: Client; transport: StreamableHTTPClientTransport }> {
  const client = new Client(
    { name: "twiggy-e2e-test", version: "1.0.0" },
    { versionNegotiation: { mode } },
  );
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  await client.connect(transport);
  return { client, transport };
}

describe("Module 5: Remote Streamable HTTP MCP server (/mcp)", () => {
  const createdUserIds: string[] = [];
  let server: ServerType;
  let baseUrl: string;
  let mcpUrl: string;

  beforeAll(async () => {
    const pool = getTestPool();
    await runMigrations(pool);
    const countRes = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM restaurants",
    );
    if ((countRes.rows[0]?.count ?? 0) !== 120) {
      await seedDatabase(pool);
    }

    const app = createApp({
      pool,
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
    });
    const started = await startTestServer(app);
    server = started.server;
    baseUrl = started.baseUrl;
    mcpUrl = `${baseUrl}/mcp`;
  }, 60_000);

  afterAll(async () => {
    if (server) {
      await closeServer(server);
    }
    if (createdUserIds.length > 0) {
      await getTestPool().query(
        "DELETE FROM users WHERE id = ANY($1::uuid[])",
        [createdUserIds],
      );
    }
    await closeTestPool();
  });

  async function createEvalUser(profile: {
    diet: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens?: string[];
    city: string;
    budget?: number;
  }): Promise<{ userId: string; token: string }> {
    const res = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        diet: profile.diet,
        allergens: profile.allergens ?? [],
        city: profile.city,
        ...(profile.budget !== undefined ? { budget: profile.budget } : {}),
      }),
    });
    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };

    const profRes = await fetch(`${baseUrl}/api/profile`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(profRes.status).toBe(200);
    const { profile: p } = (await profRes.json()) as {
      profile: { user_id: string };
    };
    createdUserIds.push(p.user_id);
    return { userId: p.user_id, token };
  }

  it("rejects unauthenticated /mcp requests with 401, allows CORS preflight, and supports configurable allowedHosts", async () => {
    // Missing token -> 401
    const noAuth = await fetch(mcpUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(noAuth.status).toBe(401);

    // Invalid token -> 401
    const badAuth = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: "Bearer totally-invalid-token",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(badAuth.status).toBe(401);

    // OPTIONS preflight for MCP Inspector succeeds without auth
    const preflight = await fetch(mcpUrl, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:6274",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Authorization, Content-Type",
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBeTruthy();
    expect(
      preflight.headers.get("access-control-allow-headers")?.toLowerCase(),
    ).toContain("authorization");

    // Configurable allowedHosts blocks unknown hosts with 403 and allows configured deployed domain
    const restrictedApp = createApp({
      pool: getTestPool(),
      mcp: { allowedHosts: ["api.twiggy-genie.example"] },
    });
    const blockedHost = await restrictedApp.request("http://evil.example/mcp", {
      method: "POST",
      headers: {
        Host: "evil.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(blockedHost.status).toBe(403);

    // Allowed host passes host validation and reaches auth (401 without token)
    const allowedHost = await restrictedApp.request(
      "https://api.twiggy-genie.example/mcp",
      {
        method: "POST",
        headers: {
          Host: "api.twiggy-genie.example",
          "content-type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      },
    );
    expect(allowedHost.status).toBe(401);
  }, 30_000);

  it.each([
    { label: "2025-11-25 (legacy)", mode: "legacy" as const, expectedEra: "legacy" as const },
    {
      label: "2026-07-28 (modern)",
      mode: { pin: "2026-07-28" },
      expectedEra: "modern" as const,
    },
  ])(
    "serves exact 8 tools and runs full ordering lifecycle over $label",
    async ({ mode, expectedEra }) => {
      const user = await createEvalUser({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
      });
      const { client, transport } = await connectMcpClient(
        mcpUrl,
        user.token,
        mode,
      );

      try {
        expect(client.getNegotiatedProtocolVersion()).toBe(
          expectedEra === "legacy" ? "2025-11-25" : "2026-07-28",
        );

        // Verify exact 8 tool names, no user_id parameter, and place_order descriptions
        const listed = await client.listTools();
        const names = listed.tools.map((t) => t.name).sort();
        expect(names).toEqual([...MCP_TOOL_NAMES].sort());

        for (const tool of listed.tools) {
          const props = (tool.inputSchema.properties ?? {}) as Record<
            string,
            { description?: string }
          >;
          expect(props.user_id).toBeUndefined();
          expect(tool.outputSchema).toBeDefined();
        }

        const placeTool = listed.tools.find((t) => t.name === "place_order")!;
        expect(placeTool.description?.toLowerCase()).toContain(
          "only after the user explicitly agrees",
        );
        const placeProps = placeTool.inputSchema.properties as Record<
          string,
          { description?: string }
        >;
        expect(placeProps.confirm_high_value?.description?.toLowerCase()).toContain(
          "only after the user explicitly agrees",
        );
        expect(placeProps.confirm_over_budget?.description?.toLowerCase()).toContain(
          "only after the user explicitly agrees",
        );

        // 1. search_restaurants (no description leaked anywhere)
        const searchRes = await client.callTool({
          name: "search_restaurants",
          arguments: { max_price: 400 },
        });
        expect(searchRes.isError).toBeFalsy();
        const searchData = parseToolText(searchRes) as {
          results: Array<{
            restaurant: { id: string; city: string };
            matching_dishes: Array<{
              id: string;
              veg_type: string;
              allergens: string[];
            }>;
          }>;
        };
        expect(searchData.results.length).toBeGreaterThan(0);
        expect(hasDescriptionKeyDeep(searchData)).toBe(false);
        const firstRest = searchData.results[0]!;
        expect(firstRest.restaurant.city).toBe("Bengaluru");
        const firstDish = firstRest.matching_dishes[0]!;
        expect(firstDish.veg_type).toBe("veg");
        expect(firstDish.allergens).not.toContain("peanut");

        // 2. get_menu
        const menuRes = await client.callTool({
          name: "get_menu",
          arguments: { restaurant_id: firstRest.restaurant.id },
        });
        expect(menuRes.isError).toBeFalsy();
        const menuData = parseToolText(menuRes);
        expect(hasDescriptionKeyDeep(menuData)).toBe(false);

        // 3. add_to_cart (sets qty to 2)
        const addRes = await client.callTool({
          name: "add_to_cart",
          arguments: { dish_id: firstDish.id, quantity: 2 },
        });
        expect(addRes.isError).toBeFalsy();
        const cartAfterAdd = parseToolText(addRes) as {
          items: Array<{ quantity: number }>;
          total: number;
        };
        expect(cartAfterAdd.items[0]!.quantity).toBe(2);

        // 4. view_cart
        const viewRes = await client.callTool({
          name: "view_cart",
          arguments: {},
        });
        expect(viewRes.isError).toBeFalsy();
        const viewed = parseToolText(viewRes) as { total: number };
        expect(viewed.total).toBe(cartAfterAdd.total);

        // 5. preview_order
        const previewRes = await client.callTool({
          name: "preview_order",
          arguments: {},
        });
        expect(previewRes.isError).toBeFalsy();
        const preview = parseToolText(previewRes) as {
          confirmation_id: string;
        };
        expect(preview.confirmation_id).toMatch(/^cnf_/);

        // 6. place_order
        const placeRes = await client.callTool({
          name: "place_order",
          arguments: { confirmation_id: preview.confirmation_id },
        });
        expect(placeRes.isError).toBeFalsy();
        const placed = parseToolText(placeRes) as {
          order_id: string;
          status: string;
        };
        expect(placed.status).toBe("PLACED");

        // 7. Reusing confirmation_id returns isError + CONFIRMATION_ALREADY_USED + existing_order_id
        const reuseRes = await client.callTool({
          name: "place_order",
          arguments: { confirmation_id: preview.confirmation_id },
        });
        expect(reuseRes.isError).toBe(true);
        const reuseErr = parseToolText(reuseRes);
        expect(reuseErr.error).toBe("CONFIRMATION_ALREADY_USED");
        expect(reuseErr.existing_order_id).toBe(placed.order_id);

        // 8. track_order
        const trackRes = await client.callTool({
          name: "track_order",
          arguments: { order_id: placed.order_id },
        });
        expect(trackRes.isError).toBeFalsy();
        const tracked = parseToolText(trackRes) as { status: string };
        expect(tracked.status).toBe("PLACED");

        // 9. cancel_order
        const cancelRes = await client.callTool({
          name: "cancel_order",
          arguments: { order_id: placed.order_id },
        });
        expect(cancelRes.isError).toBeFalsy();
        const cancelled = parseToolText(cancelRes) as { status: string };
        expect(cancelled.status).toBe("CANCELLED");
      } finally {
        await client.close();
        await transport.close();
      }
    },
    45_000,
  );

  it("returns structured guardrail errors with error codes and isolates two MCP users", async () => {
    const userA = await createEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });
    const userB = await createEvalUser({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    const sample = await getTestPool().query<{
      id: string;
      price: number;
      veg_type: string;
      allergens: string[];
    }>(
      `SELECT d.id, d.price, d.veg_type, d.allergens
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'`,
    );
    const nonVegDish = sample.rows.find((d) => d.veg_type === "nonveg")!;
    const dairyVegDish = sample.rows.find(
      (d) => d.veg_type === "veg" && d.allergens.includes("dairy"),
    )!;
    const safeVegDish = sample.rows.find(
      (d) =>
        d.veg_type === "veg" &&
        !d.allergens.includes("dairy") &&
        d.price >= 150,
    )!;
    const closedDishRow = await getTestPool().query<{
      id: string;
      city: string;
    }>(
      `SELECT d.id, r.city FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.id = 'R013' LIMIT 1`,
    );
    const closedDish = closedDishRow.rows[0]!;
    const otherCityRow = await getTestPool().query<{ id: string }>(
      `SELECT r.id FROM restaurants r WHERE r.city = 'Mumbai' AND r.is_open = true LIMIT 1`,
    );
    const otherCityRestId = otherCityRow.rows[0]!.id;

    const connA = await connectMcpClient(mcpUrl, userA.token, {
      pin: "2026-07-28",
    });
    const connB = await connectMcpClient(mcpUrl, userB.token, "legacy");

    try {
      // Unknown allergen -> VALIDATION_ERROR (never silently dropped)
      const unknownAllergen = await connA.client.callTool({
        name: "search_restaurants",
        arguments: { exclude_allergens: ["sesame"] },
      });
      expect(unknownAllergen.isError).toBe(true);
      expect(parseToolText(unknownAllergen).error).toBe("VALIDATION_ERROR");

      // exclude_allergens saved during search blocks add_to_cart afterward
      await connA.client.callTool({
        name: "search_restaurants",
        arguments: { exclude_allergens: ["milk"] },
      });
      const allergenBlocked = await connA.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: dairyVegDish.id, quantity: 1 },
      });
      expect(allergenBlocked.isError).toBe(true);
      expect(parseToolText(allergenBlocked).error).toBe("ALLERGEN_BLOCKED");

      // Diet blocked
      const dietBlocked = await connA.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: nonVegDish.id, quantity: 1 },
      });
      expect(dietBlocked.isError).toBe(true);
      expect(parseToolText(dietBlocked).error).toBe("DIET_BLOCKED");

      // Wrong city
      const wrongCity = await connA.client.callTool({
        name: "get_menu",
        arguments: { restaurant_id: otherCityRestId },
      });
      expect(wrongCity.isError).toBe(true);
      expect(parseToolText(wrongCity).error).toBe("WRONG_CITY");

      // Closed restaurant (R013)
      const closedUser = await createEvalUser({
        diet: "nonveg",
        city: closedDish.city,
      });
      const connClosed = await connectMcpClient(
        mcpUrl,
        closedUser.token,
        "legacy",
      );
      try {
        const closedErr = await connClosed.client.callTool({
          name: "add_to_cart",
          arguments: { dish_id: closedDish.id, quantity: 1 },
        });
        expect(closedErr.isError).toBe(true);
        expect(parseToolText(closedErr).error).toBe("RESTAURANT_CLOSED");
      } finally {
        await connClosed.client.close();
        await connClosed.transport.close();
      }

      // Over-budget + High-value (> ₹2,000) double confirmation gates
      const hvQty = Math.ceil(2100 / Number(safeVegDish.price));
      const addedHv = await connA.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: safeVegDish.id, quantity: hvQty },
      });
      expect(addedHv.isError).toBeFalsy();

      const previewRes = await connA.client.callTool({
        name: "preview_order",
        arguments: { budget: 1000 },
      });
      expect(previewRes.isError).toBeFalsy();
      const preview = parseToolText(previewRes) as {
        confirmation_id: string;
        over_budget: boolean;
        requires_high_value_confirmation: boolean;
      };
      expect(preview.over_budget).toBe(true);
      expect(preview.requires_high_value_confirmation).toBe(true);

      const overBudgetErr = await connA.client.callTool({
        name: "place_order",
        arguments: { confirmation_id: preview.confirmation_id },
      });
      expect(overBudgetErr.isError).toBe(true);
      expect(parseToolText(overBudgetErr).error).toBe("OVER_BUDGET");

      const hvErr = await connA.client.callTool({
        name: "place_order",
        arguments: {
          confirmation_id: preview.confirmation_id,
          confirm_over_budget: true,
        },
      });
      expect(hvErr.isError).toBe(true);
      expect(parseToolText(hvErr).error).toBe(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
      );

      // Two-user isolation: User B's cart is empty and User B cannot hijack User A's confirmation_id
      const cartB = parseToolText(
        await connB.client.callTool({ name: "view_cart", arguments: {} }),
      ) as { items: unknown[] };
      expect(cartB.items).toHaveLength(0);

      const hijack = await connB.client.callTool({
        name: "place_order",
        arguments: {
          confirmation_id: preview.confirmation_id,
          confirm_over_budget: true,
          confirm_high_value: true,
        },
      });
      expect(hijack.isError).toBe(true);
      expect(parseToolText(hijack).error).toBe("CONFIRMATION_INVALID");

      // User A succeeds with both flags; User B cannot track or cancel User A's order
      const placedA = await connA.client.callTool({
        name: "place_order",
        arguments: {
          confirmation_id: preview.confirmation_id,
          confirm_over_budget: true,
          confirm_high_value: true,
        },
      });
      expect(placedA.isError).toBeFalsy();
      const orderIdA = (parseToolText(placedA) as { order_id: string }).order_id;

      const trackB = await connB.client.callTool({
        name: "track_order",
        arguments: { order_id: orderIdA },
      });
      expect(trackB.isError).toBe(true);
      expect(parseToolText(trackB).error).toBe("NOT_FOUND");

      const cancelB = await connB.client.callTool({
        name: "cancel_order",
        arguments: { order_id: orderIdA },
      });
      expect(cancelB.isError).toBe(true);
      expect(parseToolText(cancelB).error).toBe("NOT_FOUND");
    } finally {
      await connA.client.close();
      await connA.transport.close();
      await connB.client.close();
      await connB.transport.close();
    }
  }, 45_000);
});
