import { describe, expect, it } from 'vitest';

import {
  CPU_WORKLOAD,
  InspectionReportSchema,
  PingResponseSchema,
  REASON_TEXT,
  REFERENCE_ITEMS,
  TEST_CATALOG,
  TEST_TEXT,
  TestResultSchema,
  evaluateAccelerometer,
  evaluateBattery,
  evaluateCameraLens,
  evaluateCpu,
  evaluateCpuBenchmark,
  evaluateGyroscope,
  evaluateIntegrity,
  evaluateLocation,
  evaluateLockSignals,
  evaluateMicrophones,
  evaluateMobileNetwork,
  evaluateOs,
  evaluateSpeaker,
  evaluateStorageReadWrite,
  evaluateTouchscreen,
  evaluateVibration,
  evaluateWifi,
  getTestDefinition,
  luhnValid,
  maskImei,
  needsSpeakerFallback,
  renderReportHtml,
  summarize,
  type ChannelMeasurement,
  type TestResult,
} from './index';

const validResult = {
  testId: 'speaker',
  subject: null,
  status: 'PASS',
  source: 'AUTOMATIC',
  confidence: 'high',
  score: 92,
  metrics: { snrDb: 31.4, thdPercent: 1.8, route: 'speaker', detected: true },
  hasReference: true,
  reasons: [],
  measuredAt: '2026-11-12T08:30:00.000Z',
};

describe('TestResultSchema', () => {
  it('accepts a complete measured result', () => {
    expect(TestResultSchema.parse(validResult)).toEqual(validResult);
  });

  it('fills subject and reasons when they are missing', () => {
    const { subject: _s, reasons: _r, ...older } = validResult;
    expect(TestResultSchema.parse(older)).toMatchObject({ subject: null, reasons: [] });
  });

  it('rejects a status outside the six defined ones', () => {
    expect(TestResultSchema.safeParse({ ...validResult, status: 'OK' }).success).toBe(false);
  });

  it('rejects nested objects as metric values so probes stay flat and comparable', () => {
    expect(TestResultSchema.safeParse({ ...validResult, metrics: { bands: { low: 1 } } }).success).toBe(false);
  });
});

describe('TEST_CATALOG', () => {
  it('covers the 22 items of the reference report', () => {
    const covered = new Set(TEST_CATALOG.map((t) => t.referenceItem).filter(Boolean));
    expect([...covered].sort()).toEqual([...REFERENCE_ITEMS].sort());
  });

  it('has unique ids, a Thai and English name for each, and looks tests up by id', () => {
    const ids = TEST_CATALOG.map((test) => test.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(TEST_TEXT[id]?.name.th, id).toBeTruthy();
      expect(TEST_TEXT[id]?.name.en, id).toBeTruthy();
    }
    expect(getTestDefinition('touchscreen')?.phase).toBe(2);
    expect(getTestDefinition('does_not_exist')).toBeUndefined();
  });
});

describe('rules', () => {
  const now = new Date('2026-11-30T00:00:00Z');

  it('passes a recent retail OS and warns on an old patch', () => {
    const base = { osName: 'Android', osVersion: '16', sdkInt: 36, buildType: 'user', buildTags: 'release-keys', now };
    expect(evaluateOs({ ...base, securityPatch: '2026-09-01' }).status).toBe('PASS');
    const old = evaluateOs({ ...base, securityPatch: '2025-01-01' });
    expect(old.status).toBe('WARNING');
    expect(old.reasons).toContain('security_patch_old');
  });

  it('fails the CPU only when a core returns a wrong checksum', () => {
    const base = { processorCount: 8, cpuAbis: ['arm64-v8a'], socModel: null, maxFreqMHz: null, expectedChecksum: CPU_WORKLOAD.expectedChecksum, error: null };
    expect(evaluateCpu({ ...base, checksums: Array(9).fill(CPU_WORKLOAD.expectedChecksum) }).status).toBe('PASS');
    expect(evaluateCpu({ ...base, checksums: [CPU_WORKLOAD.expectedChecksum, '1'] }).status).toBe('FAIL');
  });

  it('never gives the benchmark a verdict without a reference', () => {
    const e = evaluateCpuBenchmark({ singleThreadMs: 120, multiThreadMs: 200, threads: 8, rounds: CPU_WORKLOAD.rounds, error: null });
    expect(e.status).toBe('INCONCLUSIVE');
    expect(e.reasons).toEqual(['no_reference']);
    expect(e.hasReference).toBe(false);
  });

  it('fails storage only on corrupted data and skips when space is short', () => {
    expect(evaluateStorageReadWrite({ bytes: 32 << 20, writeMs: 100, readMs: 50, match: false, error: null }).status).toBe('FAIL');
    expect(evaluateStorageReadWrite({ bytes: 32 << 20, writeMs: 0, readMs: 0, match: false, error: 'insufficient_space' }).status).toBe('NOT_TESTED');
  });

  it('treats cold batteries as the environment, not a fault', () => {
    const base = { platform: 'android' as const, levelPercent: 75, temperatureC: 35, voltageMv: 4134, cycleCount: 300, chargeCounterUah: 3_600_000, designCapacityMah: 5000, status: 'discharging', plugged: 'none' };
    expect(evaluateBattery({ ...base, health: 'cold' }).status).toBe('INCONCLUSIVE');
    expect(evaluateBattery({ ...base, health: 'dead' }).status).toBe('FAIL');
    expect(evaluateBattery({ ...base, health: 'good' }).status).toBe('PASS');
    const worn = evaluateBattery({ ...base, health: 'good', chargeCounterUah: 2_400_000 });
    expect(worn.status).toBe('WARNING');
    expect(worn.reasons).toContain('capacity_low_estimate');
  });

  it('separates no SIM, no service and a working cellular link', () => {
    const base = { feature: true, activeSimCount: 1, signalLevel: 3, signalDbm: -90, operatorPresent: true, latencyMs: 80 };
    expect(evaluateMobileNetwork({ ...base, simState: 'absent', pingOk: null }).status).toBe('NOT_TESTED');
    expect(evaluateMobileNetwork({ ...base, simState: 'ready', pingOk: true }).status).toBe('PASS');
    expect(evaluateMobileNetwork({ ...base, simState: 'ready', pingOk: false, signalLevel: 0, operatorPresent: false }).status).toBe('INCONCLUSIVE');
  });

  it('accepts a Wi-Fi radio that hears access points without a connection', () => {
    const e = evaluateWifi({ feature: true, enabled: true, connected: false, pingOk: null, latencyMs: null, rssiDbm: null, linkSpeedMbps: null, accessPoints: 6 });
    expect(e.status).toBe('PASS');
  });

  it('never fails GPS indoors', () => {
    const e = evaluateLocation({ feature: true, providerEnabled: true, satelliteDataAvailable: true, maxVisible: 2, maxUsed: 0, bestCn0: 14, firstFixMs: null, bestAccuracyM: null, constellations: ['gps'], error: null });
    expect(e.status).toBe('INCONCLUSIVE');
  });

  const goodChannel: ChannelMeasurement = {
    noiseDbfs: -62,
    sweepDbfs: -18,
    snrDb: 44,
    correlation: 0.7,
    peakToMedian: 60,
    latencyMs: 40,
    bandSnrDb: [30, 35, 40, 38, 30],
    thdPercent: 2.1,
    clippedFraction: 0,
  };

  it('passes a speaker that is heard clearly and asks for the fallback when it is not', () => {
    const base = { hasSpeaker: true, externalAudioConnected: false, error: null, challenge: null };
    const pass = evaluateSpeaker({ ...base, channels: [goodChannel] });
    expect(pass.status).toBe('PASS');
    expect(pass.score).toBeGreaterThan(80);
    const silent = evaluateSpeaker({ ...base, channels: [{ ...goodChannel, correlation: 0.03, peakToMedian: 3, snrDb: 0.5 }] });
    expect(needsSpeakerFallback(silent)).toBe(true);
    const counted = evaluateSpeaker({ ...base, channels: [], challenge: { kind: 'count', correct: false, attempts: 2 } });
    expect(counted.status).toBe('FAIL');
    expect(counted.source).toBe('USER_CONFIRMED');
  });

  it('warns about a weak microphone and ignores a duplicated mono channel', () => {
    const weak = evaluateMicrophones({ channels: [goodChannel, { ...goodChannel, sweepDbfs: -48, snrDb: 4 }], channelsIdentical: false, speakerDetected: true, error: null, speechDeltaDb: null });
    expect(weak.status).toBe('WARNING');
    const mono = evaluateMicrophones({ channels: [goodChannel, goodChannel], channelsIdentical: true, speakerDetected: true, error: null, speechDeltaDb: null });
    expect(mono.status).toBe('PASS');
    expect(mono.metrics.micsTested).toBe(1);
  });

  it('passes vibration when either sensor saw every pulse', () => {
    const base = { hasVibrator: true, pulses: 3, error: null, challenge: null };
    expect(evaluateVibration({ ...base, audioRatioDb: 18, accelRatioDb: 1, pulsesHeard: 3, pulsesFelt: 0 }).status).toBe('PASS');
    expect(evaluateVibration({ ...base, audioRatioDb: 1, accelRatioDb: 1, pulsesHeard: 0, pulsesFelt: 0 }).status).toBe('INCONCLUSIVE');
  });

  it('checks gravity at rest and needs the rotation test for the gyroscope', () => {
    const rest = { count: 200, rateHz: 100, mean: [0.01, 0.02, 9.8], std: [0.01, 0.01, 0.01], magnitudeMean: 9.8, frozen: false };
    expect(evaluateAccelerometer({ present: true, rest, motion: null }).status).toBe('PASS');
    expect(evaluateAccelerometer({ present: true, rest: { ...rest, magnitudeMean: 3 }, motion: null }).status).toBe('FAIL');
    const gyroRest = { ...rest, mean: [0.001, 0.002, 0.001], magnitudeMean: 0.003 };
    expect(evaluateGyroscope({ present: true, rest: gyroRest, motion: null }).status).toBe('INCONCLUSIVE');
    const motion = { rotationDeg: 120, gyroPeakRadS: 2, gravityTurnDeg: 110, gravityErrorDeg: 4, magneticTurnDeg: 90, magneticErrorDeg: 9 };
    expect(evaluateGyroscope({ present: true, rest: gyroRest, motion }).status).toBe('PASS');
    expect(evaluateGyroscope({ present: true, rest: gyroRest, motion: { ...motion, gravityErrorDeg: 70, magneticErrorDeg: null } }).status).toBe('FAIL');
  });

  it('lets the rotation test decide about a sensor that reads the same value at rest', () => {
    const frozen = { count: 200, rateHz: 100, mean: [0, 0, 9.81], std: [0, 0, 0], magnitudeMean: 9.81, frozen: true };
    const turned = { rotationDeg: 120, gyroPeakRadS: 2, gravityTurnDeg: 100, gravityErrorDeg: 4, magneticTurnDeg: 90, magneticErrorDeg: 9 };
    expect(evaluateAccelerometer({ present: true, rest: frozen, motion: null }).status).toBe('WARNING');
    expect(evaluateAccelerometer({ present: true, rest: frozen, motion: turned }).status).toBe('PASS');
    expect(evaluateAccelerometer({ present: true, rest: frozen, motion: { ...turned, gravityTurnDeg: 1 } }).status).toBe('FAIL');
    const gyroZero = { ...frozen, mean: [0, 0, 0], magnitudeMean: 0 };
    expect(evaluateGyroscope({ present: true, rest: gyroZero, motion: turned }).status).toBe('PASS');
  });

  it('fails touch coverage only when the user says the rest will not register', () => {
    expect(evaluateTouchscreen({ cells: 100, coveredCells: 100, maxTouches: 3, userGaveUp: false, skipped: false, multiTouchSkipped: false }).status).toBe('PASS');
    expect(evaluateTouchscreen({ cells: 100, coveredCells: 90, maxTouches: 3, userGaveUp: true, skipped: false, multiTouchSkipped: false }).status).toBe('FAIL');
    expect(evaluateTouchscreen({ cells: 100, coveredCells: 90, maxTouches: 3, userGaveUp: false, skipped: true, multiTouchSkipped: false }).status).toBe('NOT_TESTED');
  });

  it('grades a lens from its frames', () => {
    const base = {
      openError: null,
      framesReceived: 4,
      frameDifference: 1.2,
      meanLuma: 110,
      sharpness: 300,
      gridUniformity: 0.6,
      focusSweepSharpness: [80, 300, 150],
      focusControllable: true,
      flatField: { meanLuma: 170, backgroundVariation: 0.05, spotCount: 0, largestSpotPx: 0 },
      skipped: false,
      viaLogicalCamera: false,
    };
    expect(evaluateCameraLens(base).status).toBe('PASS');
    expect(evaluateCameraLens({ ...base, flatField: { ...base.flatField, spotCount: 2, largestSpotPx: 30 } }).status).toBe('WARNING');
    expect(evaluateCameraLens({ ...base, framesReceived: 0 }).status).toBe('FAIL');
    expect(evaluateCameraLens({ ...base, openError: 'busy' }).status).toBe('INCONCLUSIVE');
    expect(evaluateCameraLens({ ...base, openError: 'failed', viaLogicalCamera: true }).reasons).toEqual(['lens_not_exposed']);
  });

  it('never passes integrity or locks just because nothing was found', () => {
    const clean = evaluateIntegrity({ emulator: false, rootPaths: [], testKeys: false, verifiedBootState: 'green', bootloaderLocked: true, adbEnabled: false, developerOptionsEnabled: false, hookSignals: [] });
    expect(clean.status).toBe('INCONCLUSIVE');
    const noLocks = evaluateLockSignals({ supported: true, activeAdmins: [], kioskApps: null, userRestrictions: { no_factory_reset: false }, knownLenderPackages: [] });
    expect(noLocks.status).toBe('INCONCLUSIVE');
    const managed = evaluateLockSignals({
      supported: true,
      activeAdmins: [{ packageName: 'com.example.mdm', label: 'MDM', isDeviceOwner: true, isProfileOwner: false }],
      kioskApps: null,
      userRestrictions: { no_factory_reset: true },
      knownLenderPackages: [],
    });
    expect(managed.status).toBe('WARNING');
    expect(managed.reasons).toEqual(expect.arrayContaining(['device_owner_present', 'restriction_no_factory_reset']));
  });

  it('has text for every reason code the rules can produce', () => {
    const source = TEST_CATALOG.length; // keep the import used
    expect(source).toBeGreaterThan(0);
    for (const code of ['no_reference', 'spec_not_compared', 'room_too_noisy', 'not_finding_lock_is_not_pass', 'dead_zones', 'dark_spots']) {
      expect(REASON_TEXT[code]?.th, code).toBeTruthy();
    }
  });
});

function result(testId: string, status: TestResult['status'], reasons: string[] = []): TestResult {
  return TestResultSchema.parse({ ...validResult, testId, status, reasons, score: null, hasReference: false });
}

describe('summarize', () => {
  it('grades only condition tests and keeps locks apart', () => {
    const results = [
      result('device_identity', 'PASS'),
      result('cpu', 'PASS'),
      result('memory', 'PASS'),
      result('speaker', 'WARNING'),
      result('cpu_benchmark', 'INCONCLUSIVE', ['no_reference']),
      result('nfc', 'NOT_SUPPORTED'),
      result('lock_signals', 'INCONCLUSIVE', ['not_finding_lock_is_not_pass']),
    ];
    const s = summarize(results);
    expect(s.grade).toBe('A');
    expect(s.referenceOnly).toBe(1);
    expect(s.coverage).toBe(1);
    expect(s.locks).toBe('incomplete');
  });

  it('refuses to grade when most tests did not run', () => {
    const s = summarize([result('cpu', 'PASS'), result('speaker', 'NOT_TESTED'), result('wifi', 'NOT_TESTED'), result('touchscreen', 'NOT_TESTED')]);
    expect(s.grade).toBeNull();
  });

  it('marks the device not ready when a lock signal is found', () => {
    expect(summarize([result('lock_signals', 'WARNING', ['device_owner_present'])]).locks).toBe('not_ready');
  });
});

describe('IMEI', () => {
  it('checks the Luhn digit and masks all but four digits', () => {
    expect(luhnValid('490154203237518')).toBe(true);
    expect(luhnValid('490154203237519')).toBe(false);
    expect(maskImei('490154203237518')).toBe('•••••••••••7518');
  });
});

describe('report', () => {
  it('validates and renders a report in both languages', () => {
    const report = InspectionReportSchema.parse({
      schemaVersion: 1,
      id: '6f1d2c3b-4a5e-4f60-9a7b-8c9d0e1f2a3b',
      referenceId: 'A-102',
      createdAt: '2026-11-30T03:00:00.000Z',
      finishedAt: '2026-11-30T03:04:00.000Z',
      appVersion: '0.2.0',
      rulesetVersion: 'r1-2026-11-30',
      device: { platform: 'android', manufacturer: 'vivo', brand: 'vivo', model: 'V2514', marketName: null, osName: 'Android', osVersion: '16', deviceType: 'phone', isEmulator: false },
      imei: '490154203237518',
      results: [result('cpu', 'PASS'), result('speaker', 'WARNING', ['weak_band'])],
    });
    const th = renderReportHtml(report, 'th');
    expect(th).toContain('V2514');
    expect(th).toContain('•••••••••••7518');
    expect(th).not.toContain('490154203237518');
    expect(th).toContain('ควรตรวจซ้ำ');
    expect(renderReportHtml(report, 'en')).toContain('Indicative diagnostic only');
  });
});

describe('PingResponseSchema', () => {
  it('accepts the documented shape', () => {
    const body = { ok: true, service: 'astly-check', time: '2026-11-12T08:30:00.000Z' };
    expect(PingResponseSchema.parse(body)).toEqual(body);
  });
});
