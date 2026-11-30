import type { NextRequest } from "next/server";

import { getBackend, notConfigured, reportDeps, respond, serverError } from "@/lib/backend";
import { apiError, bearerToken, clientIp, readJsonBody } from "@/lib/http";
import { getRateLimiter } from "@/lib/rate-limit";
import { uploadReport } from "@/lib/reports";

// A full report with every metric is a few tens of kilobytes. Photos never travel in this body.
const MAX_BODY_BYTES = 512 * 1024;

function rateLimited(retryAfterSeconds: number): Response {
  return apiError("rate_limited", "Too many uploads. Try again later.", 429, { "Retry-After": String(retryAfterSeconds) });
}

// Receives a finished report from the app. The app chooses the report id, so a retry after a
// lost response returns the stored copy instead of creating a second report.
export async function POST(request: NextRequest) {
  try {
    const backend = getBackend();
    if (!backend) return notConfigured();

    const limit = getRateLimiter();
    // By address first, so a flood of bad tokens is stopped before each one costs a call to Supabase Auth.
    const byIp = await limit("upload_ip", clientIp(request));
    if (!byIp.ok) return rateLimited(byIp.retryAfterSeconds);

    const token = bearerToken(request);
    const ownerId = token ? await backend.verifyToken(token) : null;
    if (!ownerId) return apiError("unauthorized", "A valid access token is required.", 401);

    const byUser = await limit("upload_user", ownerId);
    if (!byUser.ok) return rateLimited(byUser.retryAfterSeconds);

    const body = await readJsonBody(request, MAX_BODY_BYTES);
    if (!body.ok) {
      return body.reason === "too_large"
        ? apiError("invalid_request", "The report is larger than 512 KB.", 413)
        : apiError("invalid_request", "The body is not valid JSON.", 400);
    }

    return respond(await uploadReport(reportDeps(backend.store, request.nextUrl.origin), ownerId, body.value));
  } catch (error) {
    return serverError("POST /api/v1/inspections", error);
  }
}
