import {
  ChatConfirmRequestSchema,
  ChatRequestSchema,
  type ChatStreamEvent,
} from "@twiggy/shared";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type pg from "pg";
import { extractBearerToken } from "../auth/crypto.js";
import { requireAuth } from "../auth/middleware.js";
import { formatZodError, parseJsonBody } from "../http.js";
import type { AppEnv } from "../types.js";
import {
  getValidPendingConfirmation,
  runGenieConfirmButton,
  runGenieTurn,
  type GenieAgentOptions,
} from "./agent.js";

export interface ChatRouteOptions {
  getDb: () => pg.Pool;
  getGenieOptions: () => GenieAgentOptions;
}

export function createChatRoutes(options: ChatRouteOptions): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const auth = requireAuth(options.getDb);

  app.use("*", auth);

  app.get("/state", async (c) => {
    const genie = options.getGenieOptions();
    const now = genie.now ? genie.now() : new Date();
    const pending = await getValidPendingConfirmation(
      genie.pool,
      c.get("userId"),
      now,
    );
    return c.json({
      pending_confirmation: pending
        ? {
            confirmation_id: pending.confirmation_id,
            stage: pending.stage,
            total: pending.total,
            budget_limit: pending.budget_limit,
            over_budget: pending.over_budget,
            over_budget_by: pending.over_budget_by,
            requires_high_value: pending.requires_high_value,
            expires_at: pending.expires_at,
            preview: pending.preview,
          }
        : null,
    });
  });

  app.post("/confirm", async (c) => {
    let rawBody: unknown = {};
    const contentLength = c.req.header("content-length");
    if (contentLength !== "0") {
      const text = await c.req.text();
      if (text.trim().length > 0) {
        try {
          rawBody = JSON.parse(text);
        } catch {
          return c.json(
            {
              error: "INVALID_JSON",
              message: "Request body must be valid JSON.",
            },
            400,
          );
        }
      }
    }

    const parsed = ChatConfirmRequestSchema.safeParse(rawBody);
    if (!parsed.success) return formatZodError(c, parsed.error);

    const bearerToken = extractBearerToken(c.req.header("authorization"));
    if (!bearerToken) {
      return c.json(
        { error: "UNAUTHORIZED", message: "Missing Bearer token." },
        401,
      );
    }

    const outcome = await runGenieConfirmButton({
      options: options.getGenieOptions(),
      userId: c.get("userId"),
      bearerToken,
      confirmationId: parsed.data.confirmation_id,
      messages: parsed.data.messages,
    });

    if (!outcome.ok) {
      return c.json(
        { error: outcome.code, message: outcome.message },
        409,
      );
    }

    return c.json(outcome.result);
  });

  app.post("/", async (c) => {
    const parsedBody = await parseJsonBody(c);
    if (!parsedBody.ok) return parsedBody.response;

    const parsed = ChatRequestSchema.safeParse(parsedBody.data);
    if (!parsed.success) return formatZodError(c, parsed.error);

    const bearerToken = extractBearerToken(c.req.header("authorization"));
    if (!bearerToken) {
      return c.json(
        { error: "UNAUTHORIZED", message: "Missing Bearer token." },
        401,
      );
    }

    const genieOptions = options.getGenieOptions();

    if (!parsed.data.stream) {
      const result = await runGenieTurn({
        options: genieOptions,
        userId: c.get("userId"),
        bearerToken,
        messages: parsed.data.messages,
      });
      return c.json(result);
    }

    return streamSSE(c, async (stream) => {
      const pendingWrites: Promise<void>[] = [];
      const enqueue = (event: ChatStreamEvent) => {
        pendingWrites.push(
          stream.writeSSE({
            event: event.type,
            data: JSON.stringify(event),
          }),
        );
      };

      await runGenieTurn({
        options: genieOptions,
        userId: c.get("userId"),
        bearerToken,
        messages: parsed.data.messages,
        onEvent: enqueue,
      });

      await Promise.all(pendingWrites);
    });
  });

  return app;
}
