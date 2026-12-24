import type { Context } from "hono";
import type { ZodError } from "zod";

export async function parseJsonBody(
  c: Context,
): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  try {
    const data: unknown = await c.req.json();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: c.json(
        { error: "INVALID_JSON", message: "Request body must be valid JSON." },
        400,
      ),
    };
  }
}

export function formatZodError(c: Context, error: ZodError): Response {
  const issues = error.issues.map((i) => ({
    path: i.path.join("."),
    message: i.message,
  }));
  return c.json(
    {
      error: "VALIDATION_ERROR",
      message: issues[0]?.message ?? "Invalid request body.",
      issues,
    },
    400,
  );
}
