import type { ResultSource } from './result';

/**
 * Inspection phases, ordered by how much they ask of the user.
 * 0: automatic, starts at once and runs in the background.
 * 1: hands-free with the phone lying on a table.
 * 2: guided, phone in hand.
 * 3: optional extra evidence (charger, NFC tag, screenshots, photos).
 */
export type InspectionPhase = 0 | 1 | 2 | 3;

export interface TestDefinition {
  id: string;
  phase: InspectionPhase;
  /** Best source this test can reach when everything works. */
  bestSource: ResultSource;
  /** True for the 22 items of the reference report in docs/reference. */
  inReferenceReport: boolean;
}

/**
 * The baseline catalogue: the 22 items of the reference report.
 * Items beyond the baseline (earpiece, per-lens cameras, flashlight, proximity, ...)
 * are added in the milestone that implements them.
 */
export const TEST_CATALOG = [
  { id: 'device_identity', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'os', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'cpu', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'memory', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'storage', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'display_spec', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'battery', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'wifi', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'bluetooth', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'nfc', phase: 0, bestSource: 'INTERACTIVE', inReferenceReport: true },
  { id: 'location', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'mobile_network', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'cpu_benchmark', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'storage_read_write', phase: 0, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'speaker', phase: 1, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'microphone', phase: 1, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'vibration', phase: 1, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'sensors', phase: 1, bestSource: 'AUTOMATIC', inReferenceReport: true },
  { id: 'touchscreen', phase: 2, bestSource: 'INTERACTIVE', inReferenceReport: true },
  { id: 'volume_buttons', phase: 2, bestSource: 'INTERACTIVE', inReferenceReport: true },
  { id: 'biometric', phase: 2, bestSource: 'INTERACTIVE', inReferenceReport: true },
  { id: 'camera', phase: 2, bestSource: 'AUTOMATIC', inReferenceReport: true },
] as const satisfies readonly TestDefinition[];

export type TestId = (typeof TEST_CATALOG)[number]['id'];

export function getTestDefinition(id: string): TestDefinition | undefined {
  return TEST_CATALOG.find((test) => test.id === id);
}
