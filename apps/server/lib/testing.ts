import type { InspectionReport, TestResult } from "@astly/shared";

import type { ReportDeps } from "./reports";
import { MemoryReportStore } from "./store-memory";

/** Fixtures for the unit tests. Not imported by any route or page. */

export const OWNER = "11111111-1111-4111-8111-111111111111";
export const STRANGER = "22222222-2222-4222-8222-222222222222";
export const REPORT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
/** Made up; passes the Luhn check like a real one. */
export const IMEI = "356938035643809";
export const NOW = new Date("2026-11-30T10:00:00.000Z");

export function result(testId: string, overrides: Partial<TestResult> = {}): TestResult {
  return {
    testId,
    subject: null,
    status: "PASS",
    source: "AUTOMATIC",
    confidence: "high",
    score: null,
    metrics: {},
    hasReference: false,
    reasons: [],
    measuredAt: "2026-11-30T09:40:00.000Z",
    ...overrides,
  };
}

export function makeReport(overrides: Partial<InspectionReport> = {}): InspectionReport {
  return {
    schemaVersion: 1,
    id: REPORT_ID,
    referenceId: "STOCK-0042",
    createdAt: "2026-11-30T09:30:00.000Z",
    finishedAt: "2026-11-30T09:45:00.000Z",
    appVersion: "0.1.0",
    rulesetVersion: "r2-2026-11-30",
    device: {
      platform: "android",
      manufacturer: "Google",
      brand: "google",
      model: "GKV4X",
      marketName: "Pixel 9a",
      osName: "Android",
      osVersion: "16",
      deviceType: "phone",
      isEmulator: false,
    },
    imei: IMEI,
    results: [
      result("battery", { metrics: { levelPercent: 80, temperatureC: 31.5 } }),
      result("wifi", { metrics: { latencyMs: 42 } }),
      result("speaker", { status: "WARNING", confidence: "medium", score: 61, reasons: ["speaker_mic_ambiguous"] }),
      result("touchscreen", { status: "FAIL", source: "INTERACTIVE", subject: "inner", metrics: { coveragePercent: 71 } }),
      result("cpu_benchmark", { status: "INCONCLUSIVE", reasons: ["no_reference"], metrics: { singleThreadScore: 1234 } }),
      result("camera_lens", { subject: "back 5.4mm f/1.8 #0", metrics: { equivFocalMm: 23, megapixels: 48 } }),
      result("camera_lens", { subject: "front 2.7mm f/2.2 #1", metrics: { equivFocalMm: 20, megapixels: 13 } }),
      result("nfc", { status: "NOT_SUPPORTED", reasons: ["unsupported_by_device"] }),
      result("lock_account", { source: "USER_CONFIRMED" }),
      result("lock_finance", { status: "INCONCLUSIVE", confidence: "low", reasons: ["no_lock_signal"] }),
    ],
    remote: null,
    ...overrides,
  };
}

export function makeDeps(overrides: Partial<ReportDeps> = {}): ReportDeps & { store: MemoryReportStore } {
  return {
    store: new MemoryReportStore(),
    now: () => NOW,
    baseUrl: "https://check.example",
    ttlDays: 14,
    imeiSecret: "unit-test-key",
    ...overrides,
  } as ReportDeps & { store: MemoryReportStore };
}
