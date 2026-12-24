import type { Context, MiddlewareHandler } from "hono";

export interface RateLimitConfig {
  max: number;
  windowMs: number;
  now?: () => number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

function getClientKey(c: Context): string {
  const xff = c.req.header("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = c.req.header("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local";
}

export function createRateLimiter(config: RateLimitConfig): MiddlewareHandler {
  const buckets = new Map<string, Bucket>();
  const now = config.now ?? (() => Date.now());

  return async (c, next) => {
    const currentTime = now();

    // Keep memory bounded if many unique client keys appear over time
    if (buckets.size > 10_000) {
      for (const [k, v] of buckets) {
        if (v.resetAt <= currentTime) {
          buckets.delete(k);
        }
      }
    }

    const key = getClientKey(c);
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= currentTime) {
      bucket = { count: 0, resetAt: currentTime + config.windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    if (bucket.count > config.max) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((bucket.resetAt - currentTime) / 1000),
      );
      c.header("Retry-After", String(retryAfterSeconds));
      return c.json(
        {
          error: "RATE_LIMITED",
          message: "Too many requests. Please try again later.",
          retry_after_seconds: retryAfterSeconds,
        },
        429,
      );
    }

    await next();
  };
}
