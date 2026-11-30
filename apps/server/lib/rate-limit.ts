import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

import { upstashEnv } from "./env";

/**
 * upload_user: reports one signed-in install may send.
 * upload_ip: upload attempts from one address, counted before the token is checked. A shop with
 * several phones on one Wi-Fi shares it, which is why it is the looser of the two.
 * delete_ip: delete attempts that present a delete code instead of signing in.
 */
const LIMITS = {
  upload_user: { requests: 20, window: "1 h" },
  upload_ip: { requests: 60, window: "1 h" },
  delete_ip: { requests: 60, window: "1 h" },
} as const;

const REDIS_TIMEOUT_MS = 1500;

export type RateLimitBucket = keyof typeof LIMITS;
export type RateLimitDecision = { ok: true } | { ok: false; retryAfterSeconds: number };
export type RateLimiter = (bucket: RateLimitBucket, identifier: string) => Promise<RateLimitDecision>;

// Kept between requests while the function instance stays warm, so the limiter's own cache of
// blocked identifiers can answer without a Redis call.
let limiters: { key: string; byBucket: Record<RateLimitBucket, Ratelimit> } | null = null;
let warned = false;

function upstashLimiters(url: string, token: string): Record<RateLimitBucket, Ratelimit> {
  const key = `${url}\n${token}`;
  if (limiters?.key !== key) {
    const redis = new Redis({ url, token });
    const build = (bucket: RateLimitBucket) =>
      new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(LIMITS[bucket].requests, LIMITS[bucket].window),
        prefix: `astly:ratelimit:${bucket}`,
        // When Redis does not answer in time the request is let through; the library default
        // of 5 seconds would be added to every upload during an outage.
        timeout: REDIS_TIMEOUT_MS,
      });
    limiters = { key, byBucket: { upload_user: build("upload_user"), upload_ip: build("upload_ip"), delete_ip: build("delete_ip") } };
  }
  return limiters.byBucket;
}

/**
 * Rate limiter for this request. Without Upstash configured it allows everything and says so
 * once in the log: uploads must keep working on a fresh deployment and on a developer machine.
 */
export function getRateLimiter(): RateLimiter {
  const env = upstashEnv();
  if (!env) {
    if (!warned) {
      warned = true;
      console.warn("Rate limiting is off: UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are not set.");
    }
    return async () => ({ ok: true });
  }

  const byBucket = upstashLimiters(env.url, env.token);
  return async (bucket, identifier) => {
    try {
      const { success, reset } = await byBucket[bucket].limit(identifier);
      if (success) return { ok: true };
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((reset - Date.now()) / 1000)) };
    } catch (error) {
      // Redis being unreachable must not stop reports from being saved.
      console.error("Rate limit check failed; the request is allowed.", error);
      return { ok: true };
    }
  };
}
