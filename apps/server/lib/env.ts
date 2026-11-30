/**
 * Server configuration. Every value is read inside a function, never at module scope: the build
 * runs with nothing set, and a route has to answer "not configured" instead of failing to load.
 * The names are listed in apps/server/.env.example.
 */

function read(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

/** What the server needs to verify tokens and reach the database. */
export function supabaseServerEnv(): { url: string; secretKey: string } | null {
  const url = read("SUPABASE_URL");
  const secretKey = read("SUPABASE_SECRET_KEY");
  return url && secretKey ? { url, secretKey } : null;
}

/**
 * What the app needs to sign in anonymously. The publishable key is public by design; it is
 * served by the API so the project can change without a new app build.
 */
export function supabasePublicEnv(): { url: string; publishableKey: string } | null {
  const url = read("SUPABASE_URL");
  const publishableKey = read("SUPABASE_PUBLISHABLE_KEY");
  return url && publishableKey ? { url, publishableKey } : null;
}

/** Public address of this server without a trailing slash, for report links and QR codes. */
export function appBaseUrl(): string | null {
  return read("APP_BASE_URL")?.replace(/\/+$/, "") || null;
}

export function upstashEnv(): { url: string; token: string } | null {
  const url = read("UPSTASH_REDIS_REST_URL");
  const token = read("UPSTASH_REDIS_REST_TOKEN");
  return url && token ? { url, token } : null;
}

/** Key for hashing IMEIs. Without it the server keeps only the last four digits. */
export function imeiHashSecret(): string | null {
  return read("IMEI_HASH_SECRET");
}

export const DEFAULT_REPORT_TTL_DAYS = 14;
const MAX_REPORT_TTL_DAYS = 3650;

/** Days a report stays on the public page. A value that is not a positive whole number is ignored. */
export function reportTtlDays(): number {
  const raw = read("REPORT_TTL_DAYS");
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_REPORT_TTL_DAYS;
  const days = Number(raw);
  return days >= 1 && days <= MAX_REPORT_TTL_DAYS ? days : DEFAULT_REPORT_TTL_DAYS;
}
