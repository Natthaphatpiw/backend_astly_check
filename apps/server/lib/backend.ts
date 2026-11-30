import { supabaseTokenVerifier, type TokenVerifier } from "./auth";
import { appBaseUrl, imeiHashSecret, reportTtlDays } from "./env";
import { apiError, json, noContent } from "./http";
import type { Outcome, ReportDeps } from "./reports";
import { SupabaseReportStore } from "./store-supabase";
import type { ReportStore } from "./store";
import { getSupabase } from "./supabase";

/** The real store and token check, or null while the Supabase variables are not set. */
export function getBackend(): { store: ReportStore; verifyToken: TokenVerifier } | null {
  const client = getSupabase();
  if (!client) return null;
  return { store: new SupabaseReportStore(client), verifyToken: supabaseTokenVerifier(client) };
}

/** What the report logic needs for one request. Links use APP_BASE_URL, else the address that was called. */
export function reportDeps(store: ReportStore, requestOrigin: string): ReportDeps {
  return {
    store,
    now: () => new Date(),
    baseUrl: appBaseUrl() ?? requestOrigin,
    ttlDays: reportTtlDays(),
    imeiSecret: imeiHashSecret(),
  };
}

export function notConfigured(): Response {
  return apiError("server_not_configured", "The server has no database configured yet.", 503);
}

export function respond<T>(outcome: Outcome<T>): Response {
  if (!outcome.ok) return apiError(outcome.code, outcome.message, outcome.status);
  return outcome.status === 204 ? noContent() : json(outcome.body, outcome.status);
}

/** Last resort of every route: log the cause, tell the caller nothing about it. */
export function serverError(route: string, error: unknown): Response {
  console.error(`${route} failed.`, error);
  return apiError("server_error", "Unexpected server error.", 500);
}
