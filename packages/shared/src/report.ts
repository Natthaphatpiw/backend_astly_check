import { z } from 'zod';

import { TestResultSchema, type TestResult } from './result';
import { RULESET_VERSION } from './rules';
import { TEST_CATALOG, getTestDefinition, type TestGroup } from './tests';

export const DeviceSummarySchema = z.object({
  platform: z.enum(['android', 'ios']),
  manufacturer: z.string().nullable(),
  brand: z.string().nullable(),
  model: z.string(),
  marketName: z.string().nullable(),
  osName: z.string(),
  osVersion: z.string(),
  deviceType: z.enum(['phone', 'tablet', 'unknown']),
  isEmulator: z.boolean(),
});
export type DeviceSummary = z.infer<typeof DeviceSummarySchema>;

export const InspectionReportSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(8),
  /** Optional label a shop or seller types in (stock number, customer reference). */
  referenceId: z.string().nullable(),
  createdAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  appVersion: z.string(),
  rulesetVersion: z.string(),
  device: DeviceSummarySchema,
  /**
   * Typed in by the user and checked with the Luhn digit only. Stays on the device; anything
   * shown to others uses the last four digits.
   */
  imei: z.string().regex(/^\d{15}$/).nullable(),
  results: z.array(TestResultSchema),
});
export type InspectionReport = z.infer<typeof InspectionReportSchema>;

export function newReportId(random: () => number = Math.random): string {
  // RFC 4122 version 4 layout; crypto.randomUUID is not in every Hermes build.
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16));
  hex[12] = '4';
  hex[16] = ((parseInt(hex[16] ?? '0', 16) & 0x3) | 0x8).toString(16);
  const s = hex.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export function maskImei(imei: string | null): string | null {
  return imei == null ? null : `${'•'.repeat(Math.max(0, imei.length - 4))}${imei.slice(-4)}`;
}

/** A measured value with no verdict yet: excluded from coverage rather than counted as untested. */
export function isReferenceOnly(result: TestResult): boolean {
  return result.status === 'INCONCLUSIVE' && result.reasons.includes('no_reference');
}

export type Grade = 'A' | 'B' | 'C' | 'D';

export type ReportSummary = {
  /** Null when too little was tested to grade. */
  grade: Grade | null;
  passed: number;
  warnings: number;
  failed: number;
  /** Tests that could have run on this device but have no verdict (skipped, inconclusive). */
  untested: number;
  /** Measured, waiting for a per-model reference. */
  referenceOnly: number;
  notSupported: number;
  /** Share of applicable condition tests that reached PASS, WARNING or FAIL. */
  coverage: number;
  locks: 'ready' | 'not_ready' | 'incomplete';
  rulesetVersion: string;
};

const GRADED: readonly string[] = ['PASS', 'WARNING', 'FAIL'];

/**
 * Grade from the condition tests only; identity, integrity and lock results are reported
 * separately. Needs at least half of the applicable tests to have a verdict.
 */
export function summarize(results: TestResult[]): ReportSummary {
  const condition = results.filter((r) => getTestDefinition(r.testId)?.countsForGrade);
  const graded = condition.filter((r) => GRADED.includes(r.status));
  const passed = graded.filter((r) => r.status === 'PASS').length;
  const warnings = graded.filter((r) => r.status === 'WARNING').length;
  const failed = graded.filter((r) => r.status === 'FAIL').length;
  const notSupported = condition.filter((r) => r.status === 'NOT_SUPPORTED').length;
  const referenceOnly = condition.filter(isReferenceOnly).length;
  const untested = condition.length - graded.length - notSupported - referenceOnly;
  const applicable = graded.length + untested;
  const coverage = applicable > 0 ? graded.length / applicable : 0;

  let grade: Grade | null = null;
  if (coverage >= 0.5) {
    if (failed === 0 && warnings <= 1) grade = 'A';
    else if (failed === 0 && warnings <= 3) grade = 'B';
    else if (failed <= 1 && warnings <= 6) grade = 'C';
    else grade = 'D';
  }

  const lockResults = results.filter((r) => getTestDefinition(r.testId)?.group === 'locks');
  let locks: ReportSummary['locks'] = 'incomplete';
  if (lockResults.some((r) => r.status === 'WARNING' || r.status === 'FAIL')) locks = 'not_ready';
  else if (lockResults.length > 0 && lockResults.every((r) => r.status === 'PASS' || r.status === 'NOT_SUPPORTED')) {
    locks = lockResults.some((r) => r.status === 'PASS') ? 'ready' : 'incomplete';
  }

  return {
    grade,
    passed,
    warnings,
    failed,
    untested,
    referenceOnly,
    notSupported,
    coverage: Math.round(coverage * 100) / 100,
    locks,
    rulesetVersion: RULESET_VERSION,
  };
}

export function resultsByGroup(results: TestResult[]): { group: TestGroup; results: TestResult[] }[] {
  const order: TestGroup[] = ['identity', 'performance', 'display', 'battery', 'connectivity', 'audio', 'sensors', 'controls', 'camera', 'locks'];
  const rank = (r: TestResult) => TEST_CATALOG.findIndex((t) => t.id === r.testId);
  return order
    .map((group) => ({
      group,
      results: results
        .filter((r) => getTestDefinition(r.testId)?.group === group)
        .sort((a, b) => rank(a) - rank(b) || (a.subject ?? '').localeCompare(b.subject ?? '')),
    }))
    .filter((g) => g.results.length > 0);
}
