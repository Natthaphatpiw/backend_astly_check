import { describe, expect, it } from "vitest";

import { uploadReport } from "./reports";
import { fromInspectionRow, toInspectionRow, toResultRows } from "./store-supabase";
import { IMEI, OWNER, REPORT_ID, makeDeps, makeReport } from "./testing";

async function storedRecord() {
  const deps = makeDeps();
  await uploadReport(deps, OWNER, { report: makeReport(), language: "en" });
  const record = deps.store.inspections.get(REPORT_ID);
  if (!record) throw new Error("the upload did not store a record");
  return { deps, record };
}

describe("rows written to Supabase", () => {
  it("maps a record to the columns of `inspections`", async () => {
    const { record } = await storedRecord();
    const row = toInspectionRow(record);

    expect(row).toMatchObject({
      id: REPORT_ID,
      short_code: record.shortCode,
      owner_uid: OWNER,
      state: "finalized",
      reference_id: "STOCK-0042",
      platform: "android",
      model_identifier: "GKV4X",
      manufacturer: "Google",
      brand: "google",
      market_name: "Pixel 9a",
      os_name: "Android",
      os_version: "16",
      device_type: "phone",
      is_emulator: false,
      app_version: "0.1.0",
      language: "en",
      ruleset_version: "r2-2026-11-30",
      trust_tier: "unverified",
      lock_summary: "partial",
      imei_last4: "3809",
      client_created_at: "2026-11-30T09:30:00.000Z",
      finalized_at: "2026-11-30T10:00:00.000Z",
      expires_at: "2026-12-14T10:00:00.000Z",
    });
    expect(row.coverage_percent).toBeGreaterThanOrEqual(0);
    expect(row.coverage_percent).toBeLessThanOrEqual(100);
    expect(JSON.stringify(row)).not.toContain(IMEI);
  });

  it("writes one result row per subject, with '' for no subject", async () => {
    const { deps } = await storedRecord();
    const rows = toResultRows(REPORT_ID, deps.store.results.get(REPORT_ID) ?? []);

    const keys = rows.map((row) => `${row.test_id}|${row.subject}`);
    expect(new Set(keys).size).toBe(rows.length);
    expect(keys).toContain("battery|");
    expect(keys).toContain("camera_lens|back 5.4mm f/1.8 #0");
    expect(keys).toContain("camera_lens|front 2.7mm f/2.2 #1");
    expect(rows.every((row) => row.inspection_id === REPORT_ID)).toBe(true);
    expect(rows.find((row) => row.test_id === "speaker")).toMatchObject({ status: "WARNING", score: 61, reasons: ["speaker_mic_ambiguous"], has_reference: false });
  });

  it("reads a row back, with timestamps in the form the API contract uses", async () => {
    const { record } = await storedRecord();
    const row = toInspectionRow(record);
    const read = fromInspectionRow({
      ...(row as Parameters<typeof fromInspectionRow>[0]),
      // As PostgREST returns them.
      finalized_at: "2026-11-30T10:00:00+00:00",
      expires_at: "2026-12-14T17:00:00.000000+07:00",
      created_at: "2026-11-30T10:00:00.123456+00:00",
      coverage_percent: "86.00",
    });
    expect(read).toEqual({ ...record, coveragePercent: 86 });
  });

  it("treats a stored report that no longer parses as missing, not as an error", async () => {
    const { record } = await storedRecord();
    const row = { ...(toInspectionRow(record) as Parameters<typeof fromInspectionRow>[0]), created_at: "2026-11-30T10:00:00+00:00", report: { schemaVersion: 99 } };
    expect(fromInspectionRow(row).report).toBeNull();
  });
});
