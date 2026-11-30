import Constants from 'expo-constants';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import type { MotionAnalysis, RestStats } from '@astly/analysis';
import {
  RULESET_VERSION,
  TestResultSchema,
  evaluateAccelerometer,
  evaluateBarometer,
  evaluateGyroscope,
  evaluateImeiLockCheck,
  evaluateLockAccount,
  evaluateMagnetometer,
  evaluateNfc,
  evaluatePowerButton,
  evaluateVolumeButtons,
  newReportId,
  notTested,
  testsForPlatform,
  type AccountAnswer,
  type Evaluation,
  type InspectionReport,
  type TestResult,
} from '@astly/shared';

import {
  diagnostics,
  type AudioRouting,
  type BatteryInfo,
  type CameraDesc,
  type DeviceInfo,
  type NfcState,
  type SensorDesc,
  type SensorKind,
  type VibratorInfo,
} from '../../modules/astly-diagnostics';
import { saveReport } from '../storage/reports';

export type PlatformName = 'android' | 'ios';

/** The two screens of a foldable. Results for the display carry the screen as their subject. */
export type FoldScreen = 'cover' | 'inner';

/** Below this hinge angle the phone is shut and the cover screen is the one in use. */
const FOLD_CLOSED_MAX_DEG = 30;

export function foldScreenFromAngle(angleDeg: number | null): FoldScreen | null {
  if (angleDeg == null) return null;
  return angleDeg < FOLD_CLOSED_MAX_DEG ? 'cover' : 'inner';
}

const resultKey = (testId: string, subject: string | null) => (subject ? `${testId}|${subject}` : testId);

/**
 * What screens render from. A new object after every change: the session itself is mutable and
 * keeps its identity, so React Compiler would otherwise reuse output computed from stale data.
 */
export type SessionSnapshot = {
  version: number;
  results: ReadonlyMap<string, TestResult>;
  pending: string[];
  nfcEnabled: boolean | null;
  imei: string | null;
};

export function resultFrom(snapshot: SessionSnapshot, testId: string, subject: string | null = null): TestResult | undefined {
  return snapshot.results.get(resultKey(testId, subject));
}

/**
 * Everything one inspection has measured so far. Steps write results and shared context here;
 * screens re-render through useSession. Lives in memory only: leaving the inspection drops it.
 */
export class InspectionSession {
  readonly id = newReportId();
  readonly createdAt = new Date().toISOString();
  readonly platform: PlatformName = Platform.OS === 'ios' ? 'ios' : 'android';
  referenceId: string | null = null;

  device: DeviceInfo | null = null;
  batteryAtStart: BatteryInfo | null = null;
  sensors: SensorDesc[] = [];
  audio: AudioRouting | null = null;
  vibrator: VibratorInfo | null = null;
  cameras: CameraDesc[] = [];
  nfc: NfcState | null = null;
  nfcTag: { techList: string[]; idLength: number } | null = null;
  nfcAttempted = false;

  rest: Partial<Record<SensorKind, RestStats>> = {};
  motion: MotionAnalysis | null = null;
  volumeUp = { detected: false, attempted: false };
  volumeDown = { detected: false, attempted: false };
  power = { off: false, on: false, attempted: false };
  previousMediaVolume: number | null = null;
  imei: string | null = null;
  /** Null on phones that do not fold. */
  foldable = false;
  /** A screen lock is set, read with the lock signals; shown with the inspector's account check. */
  deviceSecure: boolean | null = null;
  accountAnswer: AccountAnswer | null = null;
  /** Where the flow is, kept here so the inspection survives the activity being recreated. */
  stepId: string | null = null;
  fallbacks: string[] | null = null;
  granted = { microphone: false, camera: false };
  /** The second screen of a foldable, once the user chose to test it too. */
  otherScreen: FoldScreen | null = null;

  /** Phase 1 measurements kept so a fallback answer can re-evaluate them. */
  inputs: Record<string, unknown> = {};

  private results = new Map<string, TestResult>();
  private pending = new Map<string, Promise<void>>();
  private listeners = new Set<() => void>();
  private version = 0;
  private snapshot: SessionSnapshot = { version: 0, results: new Map(), pending: [], nfcEnabled: null, imei: null };

  /**
   * Updates shared context from a screen. Screens call this instead of assigning fields, so
   * React sees a method call rather than a mutated prop, and subscribers re-render.
   */
  patch(
    values: Partial<
      Pick<
        InspectionSession,
        | 'referenceId'
        | 'motion'
        | 'volumeUp'
        | 'volumeDown'
        | 'power'
        | 'previousMediaVolume'
        | 'imei'
        | 'nfc'
        | 'nfcTag'
        | 'nfcAttempted'
        | 'accountAnswer'
        | 'stepId'
      >
    >
  ): void {
    Object.assign(this, values);
    this.changed();
  }

  hasSensor(kind: SensorKind): boolean {
    return this.sensors.some((s) => s.kind === kind);
  }

  setResult(testId: string, evaluation: Evaluation, subject: string | null = null): void {
    this.results.set(
      resultKey(testId, subject),
      TestResultSchema.parse({ testId, subject, ...evaluation, measuredAt: new Date().toISOString() })
    );
    this.changed();
  }

  getResult(testId: string, subject: string | null = null): TestResult | undefined {
    return this.results.get(resultKey(testId, subject));
  }

  allResults(): TestResult[] {
    return [...this.results.values()];
  }

  /** Runs background work and records it so the finish step can wait for it. */
  track(label: string, work: Promise<void>): void {
    const tracked = work
      .catch((error) => {
        console.warn(`[inspection] ${label} failed`, error);
      })
      .finally(() => {
        this.pending.delete(label);
        this.changed();
      });
    this.pending.set(label, tracked);
    this.changed();
  }

  pendingLabels(): string[] {
    return [...this.pending.keys()];
  }

  async waitForBackground(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.all(this.pending.values());
    }
  }

  changed(): void {
    this.version++;
    this.snapshot = {
      version: this.version,
      results: new Map(this.results),
      pending: [...this.pending.keys()],
      nfcEnabled: this.nfc?.enabled ?? null,
      imei: this.imei,
    };
    this.listeners.forEach((listener) => listener());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  /** Results that are only known once every step has run. */
  private finalResults(): void {
    const present = (kind: SensorKind) => this.hasSensor(kind);
    this.setResult('accelerometer', evaluateAccelerometer({ present: present('accelerometer'), rest: this.rest.accelerometer ?? null, motion: this.motion }));
    this.setResult('gyroscope', evaluateGyroscope({ present: present('gyroscope'), rest: this.rest.gyroscope ?? null, motion: this.motion }));
    this.setResult('magnetometer', evaluateMagnetometer({ present: present('magnetometer'), rest: this.rest.magnetometer ?? null, motion: this.motion }));
    this.setResult('barometer', evaluateBarometer({ present: present('barometer'), rest: this.rest.barometer ?? null }));
    this.setResult(
      'volume_buttons',
      evaluateVolumeButtons({
        upDetected: this.volumeUp.detected,
        downDetected: this.volumeDown.detected,
        upAttempted: this.volumeUp.attempted,
        downAttempted: this.volumeDown.attempted,
      })
    );
    this.setResult('power_button', evaluatePowerButton({ screenOffSeen: this.power.off, screenOnSeen: this.power.on, attempted: this.power.attempted }));
    if (!this.getResult('nfc')) {
      this.setResult('nfc', evaluateNfc({ feature: this.nfc?.feature ?? false, enabled: this.nfc?.enabled ?? null, tagRead: this.nfcTag, attempted: this.nfcAttempted }));
    }
    this.setResult('lock_account', evaluateLockAccount({ answer: this.accountAnswer, deviceSecure: this.deviceSecure }));
    this.setResult('imei_lock_check', evaluateImeiLockCheck({ imeiEntered: this.imei != null }));
    // A foldable has two panels; whichever was not in use is listed as untested, not left out.
    if (this.foldable) {
      for (const testId of ['touchscreen', 'display_panel']) {
        // The hinge could not be read, so the result is not tied to a screen: leave it as it is.
        if (this.getResult(testId)) continue;
        const tested = (['cover', 'inner'] as FoldScreen[]).filter((screen) => this.getResult(testId, screen));
        for (const screen of ['cover', 'inner'] as FoldScreen[]) {
          if (!tested.includes(screen)) {
            const source = testId === 'touchscreen' ? 'INTERACTIVE' : 'USER_CONFIRMED';
            this.setResult(testId, notTested(source, tested.length ? 'fold_other_screen_not_tested' : 'skipped'), screen);
          }
        }
      }
    }
    for (const test of testsForPlatform(this.platform)) {
      if (test.perSubject) {
        if (![...this.results.values()].some((r) => r.testId === test.id)) this.setResult(test.id, notTested(test.bestSource, 'skipped'));
      } else if (!this.getResult(test.id)) {
        this.setResult(test.id, notTested(test.bestSource, 'skipped'));
      }
    }
  }

  async finish(): Promise<InspectionReport> {
    await this.waitForBackground();
    this.finalResults();
    if (this.previousMediaVolume != null && this.platform === 'android') {
      await diagnostics().setMediaVolume(this.previousMediaVolume).catch(() => undefined);
    }
    const device = this.device;
    const report: InspectionReport = {
      schemaVersion: 1,
      id: this.id,
      referenceId: this.referenceId,
      createdAt: this.createdAt,
      finishedAt: new Date().toISOString(),
      appVersion: Constants.expoConfig?.version ?? '0.0.0',
      rulesetVersion: RULESET_VERSION,
      device: {
        platform: this.platform,
        manufacturer: device?.manufacturer ?? null,
        brand: device?.brand ?? null,
        model: device?.model ?? 'unknown',
        marketName: device?.marketName ?? null,
        osName: device?.osName ?? Platform.OS,
        osVersion: device?.osVersion ?? String(Platform.Version),
        deviceType: device?.deviceType ?? 'unknown',
        isEmulator: device?.isEmulator ?? false,
      },
      imei: this.imei,
      results: this.allResults(),
      remote: null,
    };
    await saveReport(report);
    return report;
  }
}

let current: InspectionSession | null = null;

export function startSession(referenceId: string | null): InspectionSession {
  current = new InspectionSession();
  current.referenceId = referenceId?.trim() ? referenceId.trim() : null;
  return current;
}

export function getSession(): InspectionSession | null {
  return current;
}

export function endSession(): void {
  current = null;
}

/** The latest snapshot; the caller re-renders whenever the session records something. */
export function useSessionSnapshot(session: InspectionSession): SessionSnapshot {
  return useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
}
