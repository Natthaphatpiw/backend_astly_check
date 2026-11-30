import type { NextRequest } from "next/server";

import { getBackend, notConfigured, reportDeps, respond, serverError } from "@/lib/backend";
import { apiError, bearerToken, clientIp } from "@/lib/http";
import { getRateLimiter } from "@/lib/rate-limit";
import { deleteReport, getReport } from "@/lib/reports";

// Where the server keeps a report, for the installation that uploaded it. Same body as the
// upload response, without the delete code: that is only ever sent once.
export async function GET(request: NextRequest, ctx: RouteContext<"/api/v1/inspections/[id]">) {
  try {
    const backend = getBackend();
    if (!backend) return notConfigured();

    const token = bearerToken(request);
    const ownerId = token ? await backend.verifyToken(token) : null;
    if (!ownerId) return apiError("unauthorized", "A valid access token is required.", 401);

    const { id } = await ctx.params;
    return respond(await getReport(reportDeps(backend.store, request.nextUrl.origin), ownerId, id));
  } catch (error) {
    return serverError("GET /api/v1/inspections/[id]", error);
  }
}

// Removes a report from the server. The owner signs in as usual; anyone else needs the delete
// code from the upload, which keeps working after the app has been removed from the phone.
export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/v1/inspections/[id]">) {
  try {
    const backend = getBackend();
    if (!backend) return notConfigured();

    const token = bearerToken(request);
    const deleteCode = request.headers.get("x-delete-code")?.trim() || null;

    if (deleteCode) {
      // Guessing a 120-bit code is hopeless, but there is no reason to let anyone try at speed.
      const byIp = await getRateLimiter()("delete_ip", clientIp(request));
      if (!byIp.ok) {
        return apiError("rate_limited", "Too many attempts. Try again later.", 429, { "Retry-After": String(byIp.retryAfterSeconds) });
      }
    }

    const ownerId = token ? await backend.verifyToken(token) : null;
    const { id } = await ctx.params;
    return respond(await deleteReport({ store: backend.store }, id, { ownerId, deleteCode }));
  } catch (error) {
    return serverError("DELETE /api/v1/inspections/[id]", error);
  }
}
