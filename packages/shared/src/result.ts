import { z } from 'zod';

/**
 * Outcome of one inspection item.
 * NOT_TESTED: skipped, permission denied, or a prerequisite was missing (no SIM, not enrolled).
 * NOT_SUPPORTED: this model does not have the hardware (iPad earpiece, vibration motor, NFC).
 * INCONCLUSIVE: the test ran but the evidence cannot separate a fault from the environment
 * (no GPS fix indoors, no Bluetooth advertisers nearby), or the value was measured but there is
 * no reference to judge it against yet (reason "no_reference").
 */
export const TEST_STATUSES = [
  'PASS',
  'WARNING',
  'FAIL',
  'NOT_TESTED',
  'NOT_SUPPORTED',
  'INCONCLUSIVE',
] as const;
export const TestStatusSchema = z.enum(TEST_STATUSES);
export type TestStatus = z.infer<typeof TestStatusSchema>;

/**
 * Where a result came from, strongest to weakest for automated evidence:
 * AUTOMATIC: measured by the app with no user action.
 * INTERACTIVE: the user performed an action and the app detected its effect.
 * USER_CONFIRMED: the app could not observe the outcome; the user reported it.
 * AI_ASSESSED: a vision model judged a photo. It may add WARNING, never PASS on a measured test.
 * SCREENSHOT: read from a screenshot the user supplied; screenshots can be edited.
 * THIRD_PARTY: returned by an external provider (IMEI checks).
 */
export const RESULT_SOURCES = [
  'AUTOMATIC',
  'INTERACTIVE',
  'USER_CONFIRMED',
  'AI_ASSESSED',
  'SCREENSHOT',
  'THIRD_PARTY',
] as const;
export const ResultSourceSchema = z.enum(RESULT_SOURCES);
export type ResultSource = z.infer<typeof ResultSourceSchema>;

export const CONFIDENCE_LEVELS = ['high', 'medium', 'low'] as const;
export const ConfidenceSchema = z.enum(CONFIDENCE_LEVELS);
export type Confidence = z.infer<typeof ConfidenceSchema>;

/** Raw values a probe measured. Probes report these; they never decide a status. */
export const MetricValueSchema = z.union([z.number(), z.string(), z.boolean(), z.null()]);
export type MetricValue = z.infer<typeof MetricValueSchema>;
export const MetricsSchema = z.record(z.string(), MetricValueSchema);
export type Metrics = z.infer<typeof MetricsSchema>;

export const TestResultSchema = z.object({
  testId: z.string().min(1),
  /** What the result is about when a test has several, such as one camera lens. */
  subject: z.string().nullable().default(null),
  status: TestStatusSchema,
  source: ResultSourceSchema,
  confidence: ConfidenceSchema,
  /** 0-100 where a test produces one (audio); null where a score would be meaningless. */
  score: z.number().min(0).max(100).nullable(),
  metrics: MetricsSchema,
  /**
   * True when a per-model reference profile was used. Checks whose verdict depends on what is
   * normal for the model (benchmark speed, spec match, battery capacity, audio quality score)
   * cannot PASS without one; functional checks against a physical reference (signal detected,
   * gravity, checksum) can.
   */
  hasReference: z.boolean(),
  /** Machine codes explaining the status, translated by the app and the report page. */
  reasons: z.array(z.string()).default([]),
  measuredAt: z.iso.datetime(),
});
export type TestResult = z.infer<typeof TestResultSchema>;

/**
 * Scoring thresholds live on the server as numbered rulesets. Every report is stamped
 * with the version it was scored against so two reports can be compared fairly.
 */
export const RulesetSchema = z.object({
  version: z.string().min(1),
  publishedAt: z.iso.datetime(),
  /** Per-test thresholds, keyed by test id then threshold name. */
  thresholds: z.record(z.string(), z.record(z.string(), z.number())),
});
export type Ruleset = z.infer<typeof RulesetSchema>;
