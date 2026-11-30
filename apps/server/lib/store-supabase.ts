import { InspectionReportSchema, type Grade, type Language, type LockSummary, type TestResult } from "@astly/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { ImeiHistory, InspectionRecord, ReportStore } from "./store";

// Postgres: unique_violation.
const UNIQUE_VIOLATION = "23505";

/** Columns read back from `inspections`. Device fields are not listed: they are inside `report`. */
const RECORD_COLUMNS =
  "id, short_code, delete_code_hash, owner_uid, state, language, trust_tier, ruleset_version, overall_grade, " +
  "coverage_percent, lock_summary, imei_hash, imei_last4, adjusted, finalized_at, expires_at, created_at, report";

type InspectionRow = {
  id: string;
  short_code: string;
  delete_code_hash: string | null;
  owner_uid: string;
  state: "draft" | "finalized";
  language: string;
  trust_tier: "unverified" | "attested";
  ruleset_version: string | null;
  overall_grade: string | null;
  coverage_percent: number | string | null;
  lock_summary: string | null;
  imei_hash: string | null;
  imei_last4: string | null;
  adjusted: string[] | null;
  finalized_at: string | null;
  expires_at: string | null;
  created_at: string;
  report: unknown;
};

/** Postgres answers "2026-11-30T10:00:00+00:00"; the API contract wants the "Z" form. */
function toIso(value: string): string {
  return new Date(value).toISOString();
}

/** The row written to `inspections`. The device columns repeat `report.device` for SQL queries. */
export function toInspectionRow(record: InspectionRecord): Record<string, unknown> {
  const report = record.report;
  if (!report) throw new Error("an inspection cannot be stored without its report");
  return {
    id: record.id,
    short_code: record.shortCode,
    delete_code_hash: record.deleteCodeHash,
    reference_id: report.referenceId,
    owner_uid: record.ownerId,
    state: record.state,
    platform: report.device.platform,
    model_identifier: report.device.model,
    manufacturer: report.device.manufacturer,
    brand: report.device.brand,
    market_name: report.device.marketName,
    os_name: report.device.osName,
    os_version: report.device.osVersion,
    device_type: report.device.deviceType,
    is_emulator: report.device.isEmulator,
    app_version: report.appVersion,
    language: record.language,
    imei_hash: record.imeiHash,
    imei_last4: record.imeiLast4,
    ruleset_version: record.rulesetVersion,
    trust_tier: record.trustTier,
    overall_grade: record.grade,
    coverage_percent: record.coveragePercent,
    lock_summary: record.lockSummary,
    adjusted: record.adjusted,
    client_created_at: report.createdAt,
    finalized_at: record.finalizedAt,
    expires_at: record.expiresAt,
    report,
  };
}

export function toResultRows(inspectionId: string, results: TestResult[]): Record<string, unknown>[] {
  return results.map((r) => ({
    inspection_id: inspectionId,
    test_id: r.testId,
    // The column is part of the primary key, so "no subject" is the empty string.
    subject: r.subject ?? "",
    status: r.status,
    source: r.source,
    confidence: r.confidence,
    score: r.score,
    metrics: r.metrics,
    has_reference: r.hasReference,
    reasons: r.reasons,
    measured_at: r.measuredAt,
  }));
}

export function fromInspectionRow(row: InspectionRow): InspectionRecord {
  const report = InspectionReportSchema.safeParse(row.report);
  return {
    id: row.id,
    shortCode: row.short_code,
    deleteCodeHash: row.delete_code_hash,
    ownerId: row.owner_uid,
    state: row.state,
    language: (row.language === "en" ? "en" : "th") satisfies Language,
    trustTier: row.trust_tier,
    rulesetVersion: row.ruleset_version,
    grade: row.overall_grade as Grade | null,
    // numeric columns can arrive as strings.
    coveragePercent: Number(row.coverage_percent ?? 0),
    lockSummary: row.lock_summary as LockSummary | null,
    imeiHash: row.imei_hash,
    imeiLast4: row.imei_last4,
    adjusted: row.adjusted ?? [],
    finalizedAt: toIso(row.finalized_at ?? row.created_at),
    expiresAt: row.expires_at ? toIso(row.expires_at) : null,
    report: report.success ? report.data : null,
  };
}

/** ReportStore on Supabase Postgres. The client must be created with the secret key. */
export class SupabaseReportStore implements ReportStore {
  constructor(private readonly client: SupabaseClient) {}

  findById(id: string): Promise<InspectionRecord | null> {
    return this.findBy("id", id);
  }

  findByCode(shortCode: string): Promise<InspectionRecord | null> {
    return this.findBy("short_code", shortCode);
  }

  private async findBy(column: "id" | "short_code", value: string): Promise<InspectionRecord | null> {
    const { data, error } = await this.client.from("inspections").select(RECORD_COLUMNS).eq(column, value).maybeSingle();
    if (error) throw new Error(`reading inspections failed: ${error.message}`);
    return data ? fromInspectionRow(data as unknown as InspectionRow) : null;
  }

  async insertInspection(record: InspectionRecord): Promise<"created" | "id_taken" | "code_taken"> {
    const { error } = await this.client.from("inspections").insert(toInspectionRow(record));
    if (!error) return "created";
    if (error.code === UNIQUE_VIOLATION) {
      // The message names the constraint: inspections_short_code_key or inspections_pkey.
      return `${error.message} ${error.details ?? ""}`.includes("short_code") ? "code_taken" : "id_taken";
    }
    throw new Error(`inserting the inspection failed: ${error.message}`);
  }

  async insertResults(inspectionId: string, results: TestResult[]): Promise<void> {
    if (results.length === 0) return;
    const { error } = await this.client.from("inspection_results").insert(toResultRows(inspectionId, results));
    if (error) throw new Error(`inserting the results failed: ${error.message}`);
  }

  async delete(id: string): Promise<void> {
    // inspection_results and the other child tables go with it (on delete cascade).
    const { error } = await this.client.from("inspections").delete().eq("id", id);
    if (error) throw new Error(`deleting the inspection failed: ${error.message}`);
  }

  async countByImeiHash(imeiHash: string, options: { excludeId: string; before: string }): Promise<ImeiHistory> {
    const { data, count, error } = await this.client
      .from("inspections")
      .select("finalized_at", { count: "exact" })
      .eq("imei_hash", imeiHash)
      .eq("state", "finalized")
      .neq("id", options.excludeId)
      .lt("finalized_at", options.before)
      .order("finalized_at", { ascending: false })
      .limit(1);
    if (error) throw new Error(`counting reports of the device failed: ${error.message}`);
    const latest = (data as { finalized_at: string | null }[] | null)?.[0]?.finalized_at ?? null;
    return { earlierReports: count ?? 0, lastAt: latest ? toIso(latest) : null };
  }
}
