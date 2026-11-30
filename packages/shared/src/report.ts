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

/** Where the server keeps its copy of a report. Stored with the local file after an upload. */
export const RemoteReportSchema = z.object({
  /** Public handle in the report URL and QR. */
  code: z.string().min(12),
  url: z.string().min(1),
  uploadedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable(),
  /** Lets the owner delete the server copy after the app is gone. Never shown on the public page. */
  deleteCode: z.string().nullable(),
  trustTier: z.enum(['unverified', 'attested']),
});
export type RemoteReport = z.infer<typeof RemoteReportSchema>;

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
  remote: RemoteReportSchema.nullable().default(null),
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

/**
 * Looked for lock or tampering signals and found none. That is not a pass: the strongest locks
 * are invisible to an app, so the report says "none found" rather than "clear".
 */
export function isNoSignal(result: TestResult): boolean {
  return (
    result.status === 'INCONCLUSIVE' &&
    result.reasons.some((r) => r === 'no_lock_signal' || r === 'attestation_not_available' || r === 'not_finding_lock_is_not_pass')
  );
}

/** How a result is labelled and coloured: the status, or one of two clearer names for INCONCLUSIVE. */
export type DisplayStatus = TestResult['status'] | 'REFERENCE_ONLY' | 'NO_SIGNAL';

export function displayStatus(result: TestResult): DisplayStatus {
  if (isReferenceOnly(result)) return 'REFERENCE_ONLY';
  if (isNoSignal(result)) return 'NO_SIGNAL';
  return result.status;
}

export type Grade = 'A' | 'B' | 'C' | 'D';

/**
 * ready: the inspector confirmed the accounts are gone and an IMEI provider found no lock.
 * partial: the inspector confirmed, but no IMEI check was made.
 * not_ready: a lock signal was found.
 * incomplete: nothing found and nothing confirmed.
 */
export type LockSummary = 'ready' | 'partial' | 'not_ready' | 'incomplete';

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
  locks: LockSummary;
  /** Lock results that found something, for the line under the lock summary. */
  lockFindings: number;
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
  const lockFindings = lockResults.filter((r) => r.status === 'WARNING' || r.status === 'FAIL').length;
  const lockPassed = (testId: string) => lockResults.some((r) => r.testId === testId && r.status === 'PASS');
  let locks: LockSummary = 'incomplete';
  if (lockFindings > 0) locks = 'not_ready';
  else if (lockPassed('lock_account') && lockPassed('imei_lock_check')) locks = 'ready';
  else if (lockPassed('lock_account') || lockPassed('imei_lock_check')) locks = 'partial';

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
    lockFindings,
    rulesetVersion: RULESET_VERSION,
  };
}

const FACING_ORDER: Record<string, number> = { back: 0, front: 1, external: 2, cover: 0, inner: 1 };

/** Back cameras before front ones, each from the widest lens to the longest. */
function subjectRank(r: TestResult): number {
  const facing = FACING_ORDER[(r.subject ?? '').split(' ')[0] ?? ''] ?? 3;
  const focal = typeof r.metrics.equivFocalMm === 'number' ? r.metrics.equivFocalMm : 999;
  return facing * 10_000 + focal;
}

export function resultsByGroup(results: TestResult[]): { group: TestGroup; results: TestResult[] }[] {
  const order: TestGroup[] = ['locks', 'identity', 'performance', 'display', 'battery', 'connectivity', 'audio', 'sensors', 'controls', 'camera'];
  const rank = (r: TestResult) => TEST_CATALOG.findIndex((t) => t.id === r.testId);
  return order
    .map((group) => ({
      group,
      results: results
        .filter((r) => getTestDefinition(r.testId)?.group === group)
        .sort((a, b) => rank(a) - rank(b) || subjectRank(a) - subjectRank(b) || (a.subject ?? '').localeCompare(b.subject ?? '')),
    }))
    .filter((g) => g.results.length > 0);
}

/** Results that need a second look, worst first: the list at the top of a report. */
export function attentionItems(results: TestResult[]): TestResult[] {
  const weight = (r: TestResult) => (r.status === 'FAIL' ? 0 : 1);
  const lockFirst = (r: TestResult) => (getTestDefinition(r.testId)?.group === 'locks' ? 0 : 1);
  return results
    .filter((r) => r.status === 'FAIL' || r.status === 'WARNING')
    .sort((a, b) => weight(a) - weight(b) || lockFirst(a) - lockFirst(b));
}

/**
 * What the server keeps of an uploaded report. The client is not trusted with verdicts it cannot
 * have reached: results for unknown tests are dropped, and a lock result may only pass on the
 * inspector's confirmation. Provider results are written by the server itself, so one sent by a
 * client is reset to "not tested".
 */
export function normalizeUploadedResults(results: TestResult[]): { results: TestResult[]; adjusted: string[] } {
  const adjusted: string[] = [];
  const kept: TestResult[] = [];
  for (const r of results) {
    const definition = getTestDefinition(r.testId);
    if (!definition) {
      adjusted.push(`${r.testId}:unknown_test`);
      continue;
    }
    const fromOutside = r.source === 'THIRD_PARTY' || r.source === 'AI_ASSESSED' || r.source === 'SCREENSHOT';
    if (fromOutside && r.status !== 'NOT_TESTED' && r.status !== 'NOT_SUPPORTED') {
      adjusted.push(`${r.testId}:source_not_accepted`);
      kept.push({ ...r, status: 'NOT_TESTED', confidence: 'high', score: null, metrics: {}, reasons: ['provider_not_connected'] });
      continue;
    }
    if (definition.group === 'locks' && r.status === 'PASS' && r.source !== 'USER_CONFIRMED') {
      adjusted.push(`${r.testId}:lock_pass_not_accepted`);
      kept.push({ ...r, status: 'INCONCLUSIVE', confidence: 'low', reasons: ['no_lock_signal'] });
      continue;
    }
    kept.push(r);
  }
  return { results: kept, adjusted };
}
