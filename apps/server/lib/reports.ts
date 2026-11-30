import {
  UploadReportRequestSchema,
  normalizeUploadedResults,
  summarize,
  type ApiErrorCode,
  type InspectionReport,
  type Language,
  type UploadReportResponse,
} from "@astly/shared";

import { hashDeleteCode, hashImei, isDeleteCode, isShortCode, newDeleteCode, newShortCode, normalizeCode, sameHash } from "./codes";
import type { ImeiHistory, InspectionRecord, ReportStore } from "./store";

/**
 * What the report routes do, as plain functions over a ReportStore. Nothing here knows about
 * Next or Supabase: the route handlers turn an Outcome into a Response.
 */

export type Outcome<T> = { ok: true; status: 200 | 201 | 204; body: T } | { ok: false; status: number; code: ApiErrorCode; message: string };

export type ReportDeps = {
  store: ReportStore;
  now: () => Date;
  /** Origin the report links point to, without a trailing slash. */
  baseUrl: string;
  ttlDays: number;
  /** Key for hashing IMEIs; null when the server has none. */
  imeiSecret: string | null;
};

/**
 * Versions that exist in the `rulesets` table (seeded by 0002_report_upload.sql).
 * inspections.ruleset_version is a foreign key, so storing any other value would fail the insert.
 * A new ruleset needs a migration that adds its row and an entry here.
 */
export const KNOWN_RULESETS: readonly string[] = ["r1-2026-11-30", "r2-2026-11-30"];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;
const CODE_ATTEMPTS = 3;

function fail(status: number, code: ApiErrorCode, message: string): Outcome<never> {
  return { ok: false, status, code, message };
}

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/** Earlier reports of the same device, or null when this report carries no IMEI hash. */
function history(store: ReportStore, record: Pick<InspectionRecord, "id" | "imeiHash" | "finalizedAt">): Promise<ImeiHistory | null> {
  if (!record.imeiHash) return Promise.resolve(null);
  return store.countByImeiHash(record.imeiHash, { excludeId: record.id, before: record.finalizedAt });
}

function toResponse(deps: ReportDeps, record: InspectionRecord, deleteCode: string | null, imeiHistory: ImeiHistory | null): UploadReportResponse {
  return {
    id: record.id,
    code: record.shortCode,
    url: `${deps.baseUrl}/r/${record.shortCode}`,
    uploadedAt: record.finalizedAt,
    expiresAt: record.expiresAt,
    deleteCode,
    trustTier: record.trustTier,
    adjusted: record.adjusted,
    imeiHistory,
  };
}

/** The copy the server already has, for its owner only. Never carries the delete code. */
async function existingFor(deps: ReportDeps, ownerId: string, record: InspectionRecord): Promise<Outcome<UploadReportResponse>> {
  if (record.ownerId !== ownerId) return fail(403, "forbidden", "This report belongs to another installation.");
  return { ok: true, status: 200, body: toResponse(deps, record, null, await history(deps.store, record)) };
}

/**
 * POST /api/v1/inspections. Stores a finished report once: sending the same report id again
 * returns the stored copy.
 */
export async function uploadReport(deps: ReportDeps, ownerId: string, body: unknown): Promise<Outcome<UploadReportResponse>> {
  const parsed = UploadReportRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.join(".") || "body";
    return fail(400, "invalid_request", `${where}: ${issue?.message ?? "invalid"}`.slice(0, 200));
  }
  const { report, language } = parsed.data;

  if (!report.finishedAt) return fail(400, "invalid_request", "report.finishedAt: only a finished inspection can be uploaded");
  // The id becomes the primary key, a uuid column, which Postgres keeps in lower case.
  if (!isUuid(report.id)) return fail(400, "invalid_request", "report.id: must be a UUID");
  const id = report.id.toLowerCase();

  const { results, adjusted } = normalizeUploadedResults(report.results);
  const seen = new Set<string>();
  for (const r of results) {
    const key = `${r.testId}\n${r.subject ?? ""}`;
    // Two verdicts for one item: the server will not pick one.
    if (seen.has(key)) return fail(400, "invalid_request", `report.results: more than one result for ${r.testId}`.slice(0, 200));
    seen.add(key);
  }

  const existing = await deps.store.findById(id);
  if (existing) return existingFor(deps, ownerId, existing);

  const rulesetKnown = KNOWN_RULESETS.includes(report.rulesetVersion);
  if (!rulesetKnown) adjusted.push("ruleset_unknown");

  const summary = summarize(results);
  const now = deps.now();
  const deleteCode = newDeleteCode();
  // The stored copy is what the public page serves, so the IMEI and the uploader's own link
  // data are removed here, once, rather than at every place that reads it.
  const stored: InspectionReport = { ...report, id, results, imei: null, remote: null };

  const record: InspectionRecord = {
    id,
    shortCode: newShortCode(),
    deleteCodeHash: await hashDeleteCode(deleteCode),
    ownerId,
    state: "finalized",
    language,
    // Until the server verifies an attestation, nothing proves a genuine app on a genuine device.
    trustTier: "unverified",
    rulesetVersion: rulesetKnown ? report.rulesetVersion : null,
    grade: summary.grade,
    coveragePercent: Math.round(summary.coverage * 100),
    lockSummary: summary.locks,
    imeiHash: report.imei && deps.imeiSecret ? await hashImei(report.imei, deps.imeiSecret) : null,
    imeiLast4: report.imei ? report.imei.slice(-4) : null,
    adjusted,
    finalizedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + deps.ttlDays * DAY_MS).toISOString(),
    report: stored,
  };

  // Counted before the insert: nothing after the insert may fail, because the delete code is
  // only ever returned by the response that created the report.
  const imeiHistory = await history(deps.store, record);

  let inserted = false;
  for (let attempt = 0; attempt < CODE_ATTEMPTS && !inserted; attempt++) {
    const outcome = await deps.store.insertInspection(record);
    if (outcome === "created") {
      inserted = true;
    } else if (outcome === "id_taken") {
      // The same report arrived twice at once and the other request won.
      const winner = await deps.store.findById(id);
      return winner ? existingFor(deps, ownerId, winner) : fail(500, "server_error", "The report could not be saved.");
    } else {
      record.shortCode = newShortCode();
    }
  }
  if (!inserted) return fail(500, "server_error", "The report could not be saved.");

  try {
    await deps.store.insertResults(record.id, results);
  } catch (error) {
    // The two inserts are separate requests to the database. A report without its result rows
    // must not stay behind, and removing it lets the app simply send the report again.
    console.error("Saving the results failed; removing the inspection again.", error);
    await deps.store.delete(record.id).catch((cleanupError) => console.error("Removing the inspection failed.", cleanupError));
    return fail(500, "server_error", "The report could not be saved.");
  }

  return { ok: true, status: 201, body: toResponse(deps, record, deleteCode, imeiHistory) };
}

/** GET /api/v1/inspections/[id], for the owner. */
export async function getReport(deps: ReportDeps, ownerId: string, id: string): Promise<Outcome<UploadReportResponse>> {
  const record = isUuid(id) ? await deps.store.findById(id.toLowerCase()) : null;
  if (!record) return fail(404, "not_found", "No report with this id.");
  return existingFor(deps, ownerId, record);
}

/**
 * DELETE /api/v1/inspections/[id]. Allowed for the owner, or for whoever holds the delete code,
 * which still works after the app and its anonymous account are gone.
 */
export async function deleteReport(
  deps: Pick<ReportDeps, "store">,
  id: string,
  credentials: { ownerId: string | null; deleteCode: string | null }
): Promise<Outcome<null>> {
  if (!credentials.ownerId && !credentials.deleteCode) return fail(401, "unauthorized", "Sign in or send the delete code.");

  const record = isUuid(id) ? await deps.store.findById(id.toLowerCase()) : null;
  if (!record) return fail(404, "not_found", "No report with this id.");

  const isOwner = credentials.ownerId != null && credentials.ownerId === record.ownerId;
  const hasCode =
    credentials.deleteCode != null &&
    record.deleteCodeHash != null &&
    isDeleteCode(normalizeCode(credentials.deleteCode)) &&
    sameHash(await hashDeleteCode(credentials.deleteCode), record.deleteCodeHash);
  if (!isOwner && !hasCode) return fail(403, "forbidden", "Not allowed to delete this report.");

  await deps.store.delete(record.id);
  return { ok: true, status: 204, body: null };
}

/** Everything the public page may show. No owner, no delete code, no IMEI beyond four digits. */
export type PublicReport = {
  code: string;
  language: Language;
  trustTier: "unverified" | "attested";
  uploadedAt: string;
  expiresAt: string | null;
  imeiLast4: string | null;
  /** `imei` and `remote` are always null in here. */
  report: InspectionReport;
  /** Earlier reports of the same device; null when the report has no IMEI hash. */
  history: ImeiHistory | null;
};

/** The report behind /r/[code], or null when the link is wrong or the report has expired. */
export async function findPublicReport(deps: Pick<ReportDeps, "store" | "now">, rawCode: string): Promise<PublicReport | null> {
  const code = normalizeCode(rawCode);
  // Checked before the database is asked, so arbitrary strings never reach a query.
  if (!isShortCode(code)) return null;

  const record = await deps.store.findByCode(code);
  if (!record || record.state !== "finalized" || !record.report) return null;
  if (record.expiresAt && Date.parse(record.expiresAt) <= deps.now().getTime()) return null;

  return {
    code: record.shortCode,
    language: record.language,
    trustTier: record.trustTier,
    uploadedAt: record.finalizedAt,
    expiresAt: record.expiresAt,
    imeiLast4: record.imeiLast4,
    // Stored that way already; repeated so a row written by anything else cannot leak them.
    report: { ...record.report, imei: null, remote: null },
    history: await history(deps.store, record),
  };
}
