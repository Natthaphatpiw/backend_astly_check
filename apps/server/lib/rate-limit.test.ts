import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("rate limiter", () => {
  it("allows everything and warns once when Upstash is not configured", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getRateLimiter } = await import("./rate-limit");

    for (let i = 0; i < 100; i++) {
      expect(await getRateLimiter()("upload_user", "someone")).toEqual({ ok: true });
    }
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("lets a request through when Redis cannot be reached", async () => {
    // Nothing listens on this port, so every call to Redis fails.
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "http://127.0.0.1:9");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "placeholder");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getRateLimiter } = await import("./rate-limit");

    const started = Date.now();
    expect(await getRateLimiter()("upload_ip", "203.0.113.7")).toEqual({ ok: true });
    expect(Date.now() - started).toBeLessThan(4000);
  }, 10_000);
});
