import type { ResultSource } from './result';

/**
 * Inspection phases, ordered by how much they ask of the user.
 * 0: automatic, starts at once and runs in the background.
 * 1: hands-free with the phone lying on a table.
 * 2: guided, phone in hand.
 * 3: optional extra evidence (charger, NFC tag, IMEI).
 */
export type InspectionPhase = 0 | 1 | 2 | 3;

export type TestGroup =
  | 'identity'
  | 'performance'
  | 'display'
  | 'battery'
  | 'connectivity'
  | 'audio'
  | 'sensors'
  | 'controls'
  | 'camera'
  | 'locks';

export const TEST_GROUPS: readonly TestGroup[] = [
  'identity',
  'performance',
  'display',
  'battery',
  'connectivity',
  'audio',
  'sensors',
  'controls',
  'camera',
  'locks',
];

/** The 22 rows of the reference report in docs/reference. Every one must be covered. */
export const REFERENCE_ITEMS = [
  'device_identity',
  'os',
  'cpu',
  'memory',
  'storage',
  'display_spec',
  'battery',
  'sensors',
  'camera',
  'microphone',
  'speaker',
  'touchscreen',
  'vibration',
  'wifi',
  'bluetooth',
  'nfc',
  'location',
  'mobile_network',
  'biometric',
  'volume_buttons',
  'cpu_benchmark',
  'storage_read_write',
] as const;
export type ReferenceItem = (typeof REFERENCE_ITEMS)[number];

export type Platform = 'android' | 'ios';

export interface TestDefinition {
  id: string;
  phase: InspectionPhase;
  group: TestGroup;
  /** Best source this test can reach when everything works. */
  bestSource: ResultSource;
  /** The row of the reference report this test fills, if any. */
  referenceItem: ReferenceItem | null;
  platforms: readonly Platform[];
  /** Hardware condition, used for the overall grade. Identity and lock results are reported apart. */
  countsForGrade: boolean;
  /** One result per subject (camera lenses, the two screens of a foldable) instead of one in total. */
  perSubject?: boolean;
  /** Kept so reports saved by an older app still render; new inspections do not produce it. */
  legacy?: boolean;
}

const both = ['android', 'ios'] as const;

export const TEST_CATALOG = [
  { id: 'device_identity', phase: 0, group: 'identity', bestSource: 'AUTOMATIC', referenceItem: 'device_identity', platforms: both, countsForGrade: false },
  { id: 'os', phase: 0, group: 'identity', bestSource: 'AUTOMATIC', referenceItem: 'os', platforms: both, countsForGrade: false },
  { id: 'device_integrity', phase: 0, group: 'identity', bestSource: 'AUTOMATIC', referenceItem: null, platforms: both, countsForGrade: false },

  { id: 'cpu', phase: 0, group: 'performance', bestSource: 'AUTOMATIC', referenceItem: 'cpu', platforms: both, countsForGrade: true },
  { id: 'cpu_benchmark', phase: 0, group: 'performance', bestSource: 'AUTOMATIC', referenceItem: 'cpu_benchmark', platforms: both, countsForGrade: true },
  { id: 'memory', phase: 0, group: 'performance', bestSource: 'AUTOMATIC', referenceItem: 'memory', platforms: both, countsForGrade: true },
  { id: 'storage', phase: 0, group: 'performance', bestSource: 'AUTOMATIC', referenceItem: 'storage', platforms: both, countsForGrade: true },
  { id: 'storage_read_write', phase: 0, group: 'performance', bestSource: 'AUTOMATIC', referenceItem: 'storage_read_write', platforms: both, countsForGrade: true },

  { id: 'display_spec', phase: 0, group: 'display', bestSource: 'AUTOMATIC', referenceItem: 'display_spec', platforms: both, countsForGrade: true },
  { id: 'display_panel', phase: 2, group: 'display', bestSource: 'USER_CONFIRMED', referenceItem: 'display_spec', platforms: both, countsForGrade: true, perSubject: true },
  { id: 'touchscreen', phase: 2, group: 'display', bestSource: 'INTERACTIVE', referenceItem: 'touchscreen', platforms: both, countsForGrade: true, perSubject: true },
  { id: 'ghost_touch', phase: 1, group: 'display', bestSource: 'AUTOMATIC', referenceItem: null, platforms: both, countsForGrade: true },

  { id: 'battery', phase: 0, group: 'battery', bestSource: 'AUTOMATIC', referenceItem: 'battery', platforms: both, countsForGrade: true },
  { id: 'charging_port', phase: 3, group: 'battery', bestSource: 'INTERACTIVE', referenceItem: null, platforms: both, countsForGrade: true },
  { id: 'wireless_charging', phase: 3, group: 'battery', bestSource: 'INTERACTIVE', referenceItem: null, platforms: both, countsForGrade: true },

  { id: 'wifi', phase: 0, group: 'connectivity', bestSource: 'AUTOMATIC', referenceItem: 'wifi', platforms: both, countsForGrade: true },
  { id: 'mobile_network', phase: 0, group: 'connectivity', bestSource: 'AUTOMATIC', referenceItem: 'mobile_network', platforms: both, countsForGrade: true },
  { id: 'bluetooth', phase: 0, group: 'connectivity', bestSource: 'AUTOMATIC', referenceItem: 'bluetooth', platforms: both, countsForGrade: true },
  { id: 'location', phase: 0, group: 'connectivity', bestSource: 'AUTOMATIC', referenceItem: 'location', platforms: both, countsForGrade: true },
  { id: 'nfc', phase: 3, group: 'connectivity', bestSource: 'INTERACTIVE', referenceItem: 'nfc', platforms: both, countsForGrade: true },

  { id: 'speaker', phase: 1, group: 'audio', bestSource: 'AUTOMATIC', referenceItem: 'speaker', platforms: both, countsForGrade: true },
  { id: 'earpiece', phase: 1, group: 'audio', bestSource: 'AUTOMATIC', referenceItem: null, platforms: both, countsForGrade: true },
  { id: 'microphone', phase: 1, group: 'audio', bestSource: 'AUTOMATIC', referenceItem: 'microphone', platforms: both, countsForGrade: true },
  { id: 'vibration', phase: 1, group: 'audio', bestSource: 'AUTOMATIC', referenceItem: 'vibration', platforms: both, countsForGrade: true },

  { id: 'accelerometer', phase: 1, group: 'sensors', bestSource: 'AUTOMATIC', referenceItem: 'sensors', platforms: both, countsForGrade: true },
  { id: 'gyroscope', phase: 2, group: 'sensors', bestSource: 'INTERACTIVE', referenceItem: 'sensors', platforms: both, countsForGrade: true },
  { id: 'magnetometer', phase: 2, group: 'sensors', bestSource: 'INTERACTIVE', referenceItem: 'sensors', platforms: both, countsForGrade: true },
  { id: 'barometer', phase: 1, group: 'sensors', bestSource: 'AUTOMATIC', referenceItem: 'sensors', platforms: both, countsForGrade: true },
  { id: 'proximity', phase: 2, group: 'sensors', bestSource: 'INTERACTIVE', referenceItem: 'sensors', platforms: both, countsForGrade: true },
  { id: 'light_sensor', phase: 2, group: 'sensors', bestSource: 'INTERACTIVE', referenceItem: 'sensors', platforms: ['android'], countsForGrade: true },

  { id: 'volume_buttons', phase: 2, group: 'controls', bestSource: 'INTERACTIVE', referenceItem: 'volume_buttons', platforms: both, countsForGrade: true },
  { id: 'power_button', phase: 2, group: 'controls', bestSource: 'INTERACTIVE', referenceItem: null, platforms: both, countsForGrade: true },
  { id: 'silent_switch', phase: 2, group: 'controls', bestSource: 'USER_CONFIRMED', referenceItem: null, platforms: ['ios'], countsForGrade: true },
  { id: 'biometric', phase: 2, group: 'controls', bestSource: 'INTERACTIVE', referenceItem: 'biometric', platforms: both, countsForGrade: true },

  { id: 'camera_lens', phase: 2, group: 'camera', bestSource: 'AUTOMATIC', referenceItem: 'camera', platforms: both, countsForGrade: true, perSubject: true },
  { id: 'flashlight', phase: 1, group: 'camera', bestSource: 'AUTOMATIC', referenceItem: null, platforms: both, countsForGrade: true },

  // Locks and ownership, strongest evidence last (docs/plan.md, "ล็อกและภาระผูกพันของเครื่อง").
  { id: 'lock_finance', phase: 0, group: 'locks', bestSource: 'AUTOMATIC', referenceItem: null, platforms: ['android'], countsForGrade: false },
  { id: 'lock_management', phase: 0, group: 'locks', bestSource: 'AUTOMATIC', referenceItem: null, platforms: ['android'], countsForGrade: false },
  { id: 'lock_sim', phase: 0, group: 'locks', bestSource: 'AUTOMATIC', referenceItem: null, platforms: ['android'], countsForGrade: false },
  { id: 'lock_account', phase: 3, group: 'locks', bestSource: 'USER_CONFIRMED', referenceItem: null, platforms: both, countsForGrade: false },
  { id: 'imei_lock_check', phase: 3, group: 'locks', bestSource: 'THIRD_PARTY', referenceItem: null, platforms: both, countsForGrade: false },
  { id: 'lock_signals', phase: 0, group: 'locks', bestSource: 'AUTOMATIC', referenceItem: null, platforms: ['android'], countsForGrade: false, legacy: true },
] as const satisfies readonly TestDefinition[];

export type TestId = (typeof TEST_CATALOG)[number]['id'];

export function getTestDefinition(id: string): TestDefinition | undefined {
  return TEST_CATALOG.find((test) => test.id === id);
}

/** Tests a new inspection on this platform should produce. */
export function testsForPlatform(platform: Platform): TestDefinition[] {
  return (TEST_CATALOG as readonly TestDefinition[]).filter((test) => !test.legacy && test.platforms.includes(platform));
}
