import { afterEach, describe, expect, it, vi } from "vitest";

import { appBaseUrl, imeiHashSecret, reportTtlDays, supabasePublicEnv, supabaseServerEnv, upstashEnv } from "./env";

const NAMES = [
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_PUBLISHABLE_KEY",
  "APP_BASE_URL",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "IMEI_HASH_SECRET",
  "REPORT_TTL_DAYS",
];

function clear() {
  for (const name of NAMES) vi.stubEnv(name, "");
}

afterEach(() => vi.unstubAllEnvs());

describe("server configuration", () => {
  it("reports nothing as configured when nothing is set", () => {
    clear();
    expect(supabaseServerEnv()).toBeNull();
    expect(supabasePublicEnv()).toBeNull();
    expect(upstashEnv()).toBeNull();
    expect(appBaseUrl()).toBeNull();
    expect(imeiHashSecret()).toBeNull();
    expect(reportTtlDays()).toBe(14);
  });

  it("needs both values of a pair", () => {
    clear();
    vi.stubEnv("SUPABASE_URL", "https://project.supabase.co");
    expect(supabaseServerEnv()).toBeNull();
    expect(supabasePublicEnv()).toBeNull();
    vi.stubEnv("SUPABASE_SECRET_KEY", "placeholder-secret");
    expect(supabaseServerEnv()).toEqual({ url: "https://project.supabase.co", secretKey: "placeholder-secret" });
    expect(supabasePublicEnv()).toBeNull();
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
    expect(upstashEnv()).toBeNull();
  });

  it("drops a trailing slash from the base URL", () => {
    clear();
    vi.stubEnv("APP_BASE_URL", " https://check.example/ ");
    expect(appBaseUrl()).toBe("https://check.example");
  });

  it("falls back to 14 days for a lifetime that is not a positive whole number", () => {
    clear();
    for (const [value, days] of [["180", 180], ["1", 1], ["0", 14], ["-3", 14], ["2.5", 14], ["abc", 14], ["99999", 14]] as const) {
      vi.stubEnv("REPORT_TTL_DAYS", value);
      expect(reportTtlDays(), value).toBe(days);
    }
  });
});
