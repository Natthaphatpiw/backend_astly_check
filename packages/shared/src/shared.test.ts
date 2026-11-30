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
  evaluateLockAccount,
  evaluateLockFinance,
  evaluateLockManagement,
  evaluateLockSim,
  evaluateMagnetometer,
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
  normalizeUploadedResults,
  qrMatrix,
  resultTitle,
  statusLabel,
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

  it('judges the gyroscope against gravity and treats a compass that is off as calibration', () => {
    // Galaxy Z Fold4, 30 Nov 2026: turned flat around the vertical axis with an uncalibrated compass.
    const rest = { count: 200, rateHz: 100, mean: [0.001, 0.001, 0.001], std: [0.01, 0.01, 0.01], magnitudeMean: 0.002, frozen: false };
    const flatTurn = { rotationDeg: 142, gyroPeakRadS: 2, gravityTurnDeg: 20, gravityErrorDeg: 3, magneticTurnDeg: 147, magneticErrorDeg: 50.5 };
    expect(evaluateGyroscope({ present: true, rest, motion: flatTurn }).status).toBe('PASS');
    const field = { ...rest, mean: [20, 30, 36], magnitudeMean: 51.5 };
    const compass = evaluateMagnetometer({ present: true, rest: field, motion: flatTurn });
    expect(compass.status).toBe('PASS');
    expect(compass.reasons).toEqual(['compass_needs_calibration']);
    expect(evaluateMagnetometer({ present: true, rest: { ...field, magnitudeMean: 400 }, motion: flatTurn }).status).toBe('INCONCLUSIVE');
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
    // Four fingers seen while painting the grid: skipping the multi-touch screen leaves nothing untested.
    expect(evaluateTouchscreen({ cells: 100, coveredCells: 100, maxTouches: 4, userGaveUp: false, skipped: false, multiTouchSkipped: true }).reasons).toEqual([]);
    expect(evaluateTouchscreen({ cells: 100, coveredCells: 100, maxTouches: 1, userGaveUp: false, skipped: false, multiTouchSkipped: true }).reasons).toEqual(['multitouch_not_tested']);
  });

  it('grades a lens from its frames', () => {
    const flat = { meanLuma: 170, backgroundVariation: 0.05, frames: 5, moved: true, persistentSpots: 0, transientSpots: 0, largestSpotPx: 0 };
    const base = {
      openError: null,
      framesReceived: 4,
      frameDifference: 1.2,
      meanLuma: 110,
      sharpness: 300,
      focusSweepSharpness: [80, 300, 150],
      focusControllable: true,
      flatField: flat,
      skipped: false,
      viaLogicalCamera: false,
      equivFocalMm: 23.4,
      megapixels: 50,
    };
    expect(evaluateCameraLens(base).status).toBe('PASS');
    expect(evaluateCameraLens({ ...base, framesReceived: 0 }).status).toBe('FAIL');
    expect(evaluateCameraLens({ ...base, openError: 'busy' }).status).toBe('INCONCLUSIVE');
    expect(evaluateCameraLens({ ...base, openError: 'failed', viaLogicalCamera: true }).reasons).toEqual(['lens_not_exposed']);
  });

  it('only warns about dark spots that stay put while the scene moves', () => {
    const lens = {
      openError: null,
      framesReceived: 3,
      frameDifference: 1.2,
      meanLuma: 160,
      sharpness: 400,
      focusSweepSharpness: [],
      focusControllable: false,
      skipped: false,
      viaLogicalCamera: false,
    };
    const flat = { meanLuma: 170, backgroundVariation: 0.05, frames: 5, moved: true, persistentSpots: 0, transientSpots: 0, largestSpotPx: 0 };
    const fixedSpot = evaluateCameraLens({ ...lens, flatField: { ...flat, persistentSpots: 1, largestSpotPx: 30 } });
    expect(fixedSpot.status).toBe('WARNING');
    expect(fixedSpot.reasons).toContain('dark_spots');
    // vivo V2514, 30 Nov 2026: 90 "spots" on a textured surface and one on a ceiling held still.
    expect(evaluateCameraLens({ ...lens, flatField: { ...flat, persistentSpots: 90 } }).status).toBe('PASS');
    const still = evaluateCameraLens({ ...lens, flatField: { ...flat, moved: false, persistentSpots: 1 } });
    expect(still.status).toBe('PASS');
    expect(still.reasons).toEqual(['spots_need_motion']);
    expect(evaluateCameraLens({ ...lens, flatField: { ...flat, transientSpots: 40 } }).reasons).toEqual([]);
  });

  it('never passes integrity or locks just because nothing was found', () => {
    const clean = evaluateIntegrity({ emulator: false, rootPaths: [], testKeys: false, verifiedBootState: 'green', bootloaderLocked: true, adbEnabled: false, developerOptionsEnabled: false, hookSignals: [] });
    expect(clean.status).toBe('INCONCLUSIVE');
    const none = { supported: true, activeAdmins: [], kioskApps: null, installedLockApps: [], vendorProps: {} };
    expect(evaluateLockFinance(none).status).toBe('INCONCLUSIVE');
    expect(evaluateLockFinance(none).reasons).toContain('no_lock_signal');
    const unmanaged = evaluateLockManagement({ supported: true, activeAdmins: [], installedLockApps: [], userRestrictions: { no_factory_reset: false }, organizationOwned: false });
    expect(unmanaged.status).toBe('INCONCLUSIVE');
    expect(evaluateLockSim({ feature: true, simStates: ['ready'] }).status).toBe('INCONCLUSIVE');
  });

  it('reads Knox Guard from its state, not from the admin alone', () => {
    const knox = { packageName: 'com.samsung.android.kgclient', label: 'Device Services', isDeviceOwner: false, isProfileOwner: false };
    const base = { supported: true, activeAdmins: [knox], kioskApps: null, installedLockApps: [{ packageName: knox.packageName, label: 'Device Services', enabled: true }] };
    // Galaxy Z Fold4, 30 Nov 2026: the admin is listed and the state could not be read.
    const unknown = evaluateLockFinance({ ...base, vendorProps: {} });
    expect(unknown.status).toBe('WARNING');
    expect(unknown.reasons).toContain('knox_guard_state_unknown');
    expect(evaluateLockFinance({ ...base, vendorProps: { 'knox.kg.state': 'Active' } }).reasons).toContain('knox_guard_active');
    const paidOff = evaluateLockFinance({ ...base, vendorProps: { 'knox.kg.state': 'Completed' } });
    expect(paidOff.status).toBe('INCONCLUSIVE');
    expect(paidOff.reasons).toContain('knox_guard_completed');
    // Preinstalled and dormant on every Galaxy: installed without being an admin is no signal.
    expect(evaluateLockFinance({ ...base, activeAdmins: [], vendorProps: {} }).status).toBe('INCONCLUSIVE');
  });

  it('separates lender apps, organisation management and a personal admin app', () => {
    const lender = evaluateLockFinance({
      supported: true,
      activeAdmins: [],
      kioskApps: null,
      installedLockApps: [{ packageName: 'th.co.sgcapital.lending', label: 'SG Finance+', enabled: true }],
      vendorProps: {},
    });
    expect(lender.status).toBe('WARNING');
    expect(lender.reasons).toContain('lender_app_present');
    expect(lender.metrics.lenderApps).toBe('SG Finance Plus');

    const managed = evaluateLockManagement({
      supported: true,
      activeAdmins: [{ packageName: 'com.example.mdm', label: 'MDM', isDeviceOwner: true, isProfileOwner: false }],
      installedLockApps: [],
      userRestrictions: { no_factory_reset: true },
      organizationOwned: null,
    });
    expect(managed.status).toBe('WARNING');
    expect(managed.reasons).toEqual(expect.arrayContaining(['device_owner_present', 'restriction_no_factory_reset']));

    // vivo V2514, 30 Nov 2026: Outlook as a device admin for a work mailbox.
    const outlook = evaluateLockManagement({
      supported: true,
      activeAdmins: [{ packageName: 'com.microsoft.office.outlook', label: 'Outlook', isDeviceOwner: false, isProfileOwner: false }],
      installedLockApps: [],
      userRestrictions: {},
      organizationOwned: false,
    });
    expect(outlook.reasons).toEqual(['device_admin_active']);
    expect(outlook.metrics.deviceAdmins).toBe('Outlook');
  });

  it('passes the account check only on the word of the inspector and flags a refused SIM', () => {
    expect(evaluateLockAccount({ answer: null, deviceSecure: true }).status).toBe('NOT_TESTED');
    expect(evaluateLockAccount({ answer: 'still_signed_in', deviceSecure: true }).status).toBe('WARNING');
    const confirmed = evaluateLockAccount({ answer: 'signed_out', deviceSecure: false });
    expect(confirmed.status).toBe('PASS');
    expect(confirmed.source).toBe('USER_CONFIRMED');
    expect(evaluateLockSim({ feature: true, simStates: ['network_locked'] }).status).toBe('WARNING');
    expect(evaluateLockSim({ feature: true, simStates: ['absent'] }).status).toBe('NOT_TESTED');
  });

  it('has text for every reason code the rules can produce', () => {
    const source = TEST_CATALOG.length; // keep the import used
    expect(source).toBeGreaterThan(0);
    const codes = [
      'no_reference', 'spec_not_compared', 'room_too_noisy', 'not_finding_lock_is_not_pass', 'dead_zones', 'dark_spots', 'no_lock_signal',
      'knox_guard_state_unknown', 'knox_guard_active', 'knox_guard_locked', 'knox_guard_completed', 'knox_guard_not_enrolled', 'finance_admin_active',
      'finance_lock_may_be_hidden', 'lender_app_present', 'kiosk_app_present', 'work_profile_present', 'mdm_app_installed', 'sim_network_locked',
      'sim_restricted', 'sim_lock_needs_other_carrier', 'no_sim', 'account_check_not_done', 'account_still_signed_in', 'inspector_confirmed_signed_out',
      'screen_lock_still_set', 'compass_needs_calibration', 'far_not_seen', 'fold_one_screen_read', 'fold_other_screen_not_tested', 'spots_need_motion',
      'spot_check_skipped', 'surface_not_flat',
    ];
    for (const code of codes) {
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
      result('lock_finance', 'INCONCLUSIVE', ['no_lock_signal']),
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
    expect(summarize([result('lock_management', 'WARNING', ['device_owner_present'])]).locks).toBe('not_ready');
    // A report saved by 0.2.0 still counts.
    expect(summarize([result('lock_signals', 'WARNING', ['device_owner_present'])]).locks).toBe('not_ready');
  });

  it('needs the inspector and the IMEI provider before calling a phone ready', () => {
    const confirmed = { ...result('lock_account', 'PASS', ['inspector_confirmed_signed_out']), source: 'USER_CONFIRMED' as const };
    expect(summarize([result('lock_finance', 'INCONCLUSIVE', ['no_lock_signal'])]).locks).toBe('incomplete');
    expect(summarize([confirmed, result('lock_finance', 'INCONCLUSIVE', ['no_lock_signal'])]).locks).toBe('partial');
    expect(summarize([confirmed, result('imei_lock_check', 'PASS')]).locks).toBe('ready');
    expect(summarize([confirmed, result('lock_finance', 'WARNING', ['lender_app_present'])]).locks).toBe('not_ready');
  });

  it('labels a search that found nothing as "none found", never as a pass', () => {
    expect(statusLabel(result('lock_finance', 'INCONCLUSIVE', ['no_lock_signal']), 'th')).toBe('ไม่พบสัญญาณ');
    expect(statusLabel(result('cpu_benchmark', 'INCONCLUSIVE', ['no_reference']), 'th')).toBe('ยังไม่มีค่าอ้างอิง');
    expect(statusLabel(result('gyroscope', 'INCONCLUSIVE', ['motion_inconsistent']), 'th')).toBe('สรุปไม่ได้');
  });

  it('names a lens by its role and a foldable screen by its side', () => {
    const lens = { ...result('camera_lens', 'PASS'), subject: 'back 7.0mm f/1.6 #2', metrics: { equivFocalMm: 23.6 } };
    expect(resultTitle(lens, 'th')).toBe('กล้องหลัง มุมกว้าง (24 มม.)');
    expect(resultTitle({ ...lens, metrics: {} }, 'en')).toBe('Back camera 7.0mm f/1.6');
    expect(resultTitle({ ...result('touchscreen', 'PASS'), subject: 'inner' }, 'th')).toBe('จอสัมผัส · จอใน');
    expect(resultTitle(result('speaker', 'PASS'), 'th')).toBe('ลำโพง');
  });
});

describe('normalizeUploadedResults', () => {
  it('keeps measured results and resets verdicts a client cannot have reached', () => {
    const uploaded = [
      result('cpu', 'PASS'),
      result('made_up_test', 'PASS'),
      { ...result('imei_lock_check', 'PASS'), source: 'THIRD_PARTY' as const },
      result('lock_finance', 'PASS'),
      { ...result('lock_account', 'PASS'), source: 'USER_CONFIRMED' as const },
    ];
    const { results, adjusted } = normalizeUploadedResults(uploaded);
    expect(results.map((r) => `${r.testId}:${r.status}`)).toEqual(['cpu:PASS', 'imei_lock_check:NOT_TESTED', 'lock_finance:INCONCLUSIVE', 'lock_account:PASS']);
    expect(adjusted).toEqual(['made_up_test:unknown_test', 'imei_lock_check:source_not_accepted', 'lock_finance:lock_pass_not_accepted']);
    expect(summarize(results).locks).toBe('partial');
  });
});

describe('qrMatrix', () => {
  it('encodes a report link as a square of modules with finder patterns', () => {
    const matrix = qrMatrix('https://astlyserver.vercel.app/r/abcdefghjkmn');
    expect(matrix.length).toBeGreaterThanOrEqual(21);
    expect(matrix.every((row) => row.length === matrix.length)).toBe(true);
    expect(matrix[0]?.slice(0, 7).every(Boolean)).toBe(true);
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
      rulesetVersion: 'r2-2026-11-30',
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
    expect(report.remote).toBeNull();
    expect(th).not.toContain('<svg');
    const uploaded = {
      ...report,
      remote: { code: 'abcdefghjkmn', url: 'https://astlyserver.vercel.app/r/abcdefghjkmn', uploadedAt: '2026-11-30T03:05:00.000Z', expiresAt: null, deleteCode: 'secret-delete-code', trustTier: 'unverified' as const },
    };
    const withLink = renderReportHtml(uploaded, 'th');
    expect(withLink).toContain('https://astlyserver.vercel.app/r/abcdefghjkmn');
    expect(withLink).toContain('<svg');
    expect(withLink).not.toContain('secret-delete-code');
  });
});

describe('PingResponseSchema', () => {
  it('accepts the documented shape', () => {
    const body = { ok: true, service: 'astly-check', time: '2026-11-12T08:30:00.000Z' };
    expect(PingResponseSchema.parse(body)).toEqual(body);
  });
});
