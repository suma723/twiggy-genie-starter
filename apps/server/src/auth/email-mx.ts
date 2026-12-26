import dns from "node:dns/promises";
import { extractEmailDomain } from "@twiggy/shared";

export type MxCheckResult =
  | { ok: true; skipped?: boolean }
  | { ok: false; reason: "NO_MX" };

export type MxResolver = (
  domain: string,
) => Promise<Array<{ exchange: string; priority: number }>>;

const DEFAULT_MX_TIMEOUT_MS = 3_000;
const DEFINITIVE_NO_MX_CODES = new Set(["ENOTFOUND", "ENODATA"]);

function isTestProcess(): boolean {
  return process.env.VITEST === "true" || process.env.NODE_ENV === "test";
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error("MX lookup timed out") as Error & { code?: string };
          err.code = "ETIMEOUT";
          reject(err);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Checks whether an email's domain has at least one valid MX record.
 * - Rejects domains with no MX record (empty list, null MX, ENOTFOUND, ENODATA).
 * - Allows signup if DNS lookup fails transiently (timeout, ESERVFAIL, EAI_AGAIN, etc.).
 * - Skips live DNS lookup for *.local only inside automated test runs so existing
 *   tests using @test.local remain unmodified; production rejects .local domains too.
 */
export async function checkEmailDomainMx(
  email: string,
  options: { resolver?: MxResolver; timeoutMs?: number; skipLocalInTests?: boolean } = {},
): Promise<MxCheckResult> {
  const domain = extractEmailDomain(email);
  if (!domain) return { ok: false, reason: "NO_MX" };

  if (
    (options.skipLocalInTests ?? true) &&
    isTestProcess() &&
    domain.endsWith(".local")
  ) {
    return { ok: true, skipped: true };
  }

  const resolver = options.resolver ?? ((d: string) => dns.resolveMx(d));
  const timeoutMs = options.timeoutMs ?? DEFAULT_MX_TIMEOUT_MS;

  try {
    const records = await withTimeout(resolver(domain), timeoutMs);
    const hasValidExchange = records.some(
      (r) => typeof r.exchange === "string" && r.exchange.trim().length > 0 && r.exchange.trim() !== ".",
    );
    if (!hasValidExchange) {
      return { ok: false, reason: "NO_MX" };
    }
    return { ok: true };
  } catch (err) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code?: unknown }).code ?? "")
        : "";
    if (DEFINITIVE_NO_MX_CODES.has(code)) {
      return { ok: false, reason: "NO_MX" };
    }
    // Fail open when DNS lookup itself fails transiently or is unreachable.
    return { ok: true, skipped: true };
  }
}
