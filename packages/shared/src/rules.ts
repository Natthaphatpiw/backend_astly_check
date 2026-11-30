import type { Confidence, Metrics, ResultSource, TestStatus } from './result';

/**
 * Ruleset r1: the thresholds that turn measured values into a status. This is the only place
 * where a status is decided; the probes return raw values and the app and the server both call
 * these functions, so a report can be re-scored on the server with the same version.
 *
 * Thresholds here are generic. They catch clear faults (no signal, a dead sensor, data that
 * comes back corrupted). Checks whose normal range depends on the model (benchmark speed,
 * capacity against the spec, audio quality score) report raw values with reason "no_reference"
 * until per-model reference profiles exist.
 */
export const RULESET_VERSION = 'r1-2026-11-30';

export const THRESHOLDS = {
  os: { maxPatchAgeDays: 365 },
  storage: { minFreeBytes: 1e9, minFreeFraction: 0.03 },
  battery: { hotC: 45, minVoltageMv: 3000, maxVoltageMv: 4700, lowCapacityRatio: 0.8, minLevelForEstimate: 30 },
  location: { minSatellites: 4, minCn0: 20 },
  speaker: {
    minCorrelation: 0.25,
    minPeakToMedian: 8,
    passSnrDb: 15,
    detectSnrDb: 6,
    weakBandSnrDb: 6,
    maxThdPercent: 15,
    noisyRoomDbfs: -30,
  },
  earpiece: { minCorrelation: 0.2, minPeakToMedian: 8, passSnrDb: 10 },
  microphone: { maxChannelGapDb: 20, speakDeltaDb: 15 },
  vibration: { minAudioRatioDb: 6, minAccelRatioDb: 4 },
  flashlight: { minDeltaLuma: 12, minRatio: 1.4, brightSceneLuma: 150 },
  accelerometer: { gravity: 9.80665, maxGravityError: 0.8, failGravityError: 3, maxRestStd: 0.3 },
  gyroscope: { maxRestBias: 0.08, maxRestStd: 0.1, minRotationDeg: 45, maxGravityErrorDeg: 15, maxMagneticErrorDeg: 25 },
  magnetometer: { minFieldUt: 15, maxFieldUt: 80 },
  barometer: { minHpa: 800, maxHpa: 1090 },
  light: { minStartLux: 10, dropFraction: 0.5 },
  touchscreen: { warnCoverage: 1, failCoverage: 0.95, minTouches: 2 },
  camera: {
    minMeanLuma: 8,
    minSharpness: 15,
    minFocusRatio: 1.25,
    minUniformity: 0.12,
    maxBackgroundVariation: 0.3,
    maxSpots: 0,
    minFrameDifference: 0.05,
  },
} as const;

export type Evaluation = {
  status: TestStatus;
  source: ResultSource;
  confidence: Confidence;
  score: number | null;
  metrics: Metrics;
  hasReference: boolean;
  reasons: string[];
};

function evaluation(
  status: TestStatus,
  source: ResultSource,
  confidence: Confidence,
  metrics: Metrics,
  reasons: string[] = [],
  score: number | null = null
): Evaluation {
  return { status, source, confidence, score, metrics, hasReference: false, reasons };
}

const round = (value: number | null | undefined, digits = 1): number | null =>
  value == null || !Number.isFinite(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits;

const gb = (bytes: number | null | undefined) => round(bytes == null ? null : bytes / 1024 ** 3, 1);

/** For tests skipped by the user or never reached. */
export function notTested(source: ResultSource, reason = 'skipped', metrics: Metrics = {}): Evaluation {
  return evaluation('NOT_TESTED', source, 'high', metrics, [reason]);
}

export function notSupported(source: ResultSource, reason = 'unsupported_by_device', metrics: Metrics = {}): Evaluation {
  return evaluation('NOT_SUPPORTED', source, 'high', metrics, [reason]);
}

// ---------------------------------------------------------------------------------------------
// Phase 0: identity and system
// ---------------------------------------------------------------------------------------------

export function evaluateDeviceIdentity(input: {
  manufacturer: string | null;
  brand: string | null;
  model: string;
  marketName: string | null;
  socModel: string | null;
  isEmulator: boolean;
}): Evaluation {
  const metrics: Metrics = {
    manufacturer: input.manufacturer,
    brand: input.brand,
    model: input.model,
    marketName: input.marketName,
    soc: input.socModel,
  };
  if (input.isEmulator) return evaluation('WARNING', 'AUTOMATIC', 'high', metrics, ['emulator']);
  if (!input.model) return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['probe_error']);
  // The identity was read. Comparing RAM, storage and display with the model's specification
  // needs the device catalogue, which has no entries yet.
  return evaluation('PASS', 'AUTOMATIC', 'medium', metrics, ['spec_not_compared']);
}

export function evaluateOs(input: {
  osName: string;
  osVersion: string;
  sdkInt: number | null;
  securityPatch: string | null;
  buildType: string | null;
  buildTags: string | null;
  now: Date;
}): Evaluation {
  const patchAgeDays =
    input.securityPatch && /^\d{4}-\d{2}-\d{2}$/.test(input.securityPatch)
      ? Math.floor((input.now.getTime() - Date.parse(`${input.securityPatch}T00:00:00Z`)) / 86_400_000)
      : null;
  const metrics: Metrics = {
    os: `${input.osName} ${input.osVersion}`,
    sdkInt: input.sdkInt,
    securityPatch: input.securityPatch,
    patchAgeDays,
    buildType: input.buildType,
  };
  const reasons: string[] = [];
  if (patchAgeDays != null && patchAgeDays > THRESHOLDS.os.maxPatchAgeDays) reasons.push('security_patch_old');
  if ((input.buildType != null && input.buildType !== 'user') || input.buildTags?.includes('test-keys')) {
    reasons.push('non_release_build');
  }
  return evaluation(reasons.length ? 'WARNING' : 'PASS', 'AUTOMATIC', 'high', metrics, reasons);
}

export function evaluateIntegrity(input: {
  emulator: boolean;
  rootPaths: string[];
  testKeys: boolean;
  verifiedBootState: string | null;
  bootloaderLocked: boolean | null;
  adbEnabled: boolean | null;
  developerOptionsEnabled: boolean | null;
  hookSignals: string[];
}): Evaluation {
  const metrics: Metrics = {
    rootPaths: input.rootPaths.length ? input.rootPaths.join(', ') : null,
    hooks: input.hookSignals.length ? input.hookSignals.join(', ') : null,
    verifiedBootState: input.verifiedBootState,
    bootloaderLocked: input.bootloaderLocked,
    adbEnabled: input.adbEnabled,
    developerOptionsEnabled: input.developerOptionsEnabled,
  };
  const reasons: string[] = [];
  if (input.emulator) reasons.push('emulator');
  if (input.rootPaths.length) reasons.push('root_found');
  if (input.hookSignals.length) reasons.push('hook_found');
  if (input.testKeys) reasons.push('test_keys');
  if (input.bootloaderLocked === false) reasons.push('bootloader_unlocked');
  if (input.verifiedBootState != null && input.verifiedBootState !== 'green') reasons.push('verified_boot_not_green');
  if (reasons.length) return evaluation('WARNING', 'AUTOMATIC', 'high', metrics, reasons);
  // Finding nothing does not prove the software is untouched: a rooted device can hide every
  // signal above. Only attestation (Play Integrity, App Attest) can turn this into a PASS.
  const info: string[] = ['attestation_not_available'];
  if (input.developerOptionsEnabled) info.push('developer_options_on');
  if (input.adbEnabled) info.push('adb_enabled');
  return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'medium', metrics, info);
}

/** Every thread of the fixed workload must produce the expected checksum. */
export const CPU_WORKLOAD = { rounds: 40_000_000, seed: 0x2545f491, expectedChecksum: '996829437' } as const;

export function evaluateCpu(input: {
  processorCount: number;
  cpuAbis: string[];
  socModel: string | null;
  maxFreqMHz: number | null;
  checksums: string[] | null;
  expectedChecksum: string;
  error: string | null;
}): Evaluation {
  const metrics: Metrics = {
    cores: input.processorCount,
    abi: input.cpuAbis[0] ?? null,
    soc: input.socModel,
    maxFreqMHz: input.maxFreqMHz,
    threadsChecked: input.checksums ? input.checksums.length : null,
  };
  if (input.error || input.checksums == null || input.checksums.length === 0) {
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['probe_error']);
  }
  const wrong = input.checksums.filter((c) => c !== input.expectedChecksum).length;
  metrics.wrongResults = wrong;
  // A wrong result from integer arithmetic means a core computed incorrectly: unstable silicon,
  // overheating or a modified build. It is never caused by the environment.
  if (wrong > 0) return evaluation('FAIL', 'AUTOMATIC', 'high', metrics, ['checksum_mismatch']);
  return evaluation('PASS', 'AUTOMATIC', 'high', metrics);
}

export function evaluateCpuBenchmark(input: {
  singleThreadMs: number | null;
  multiThreadMs: number | null;
  threads: number;
  rounds: number;
  error: string | null;
}): Evaluation {
  if (input.error || input.singleThreadMs == null || input.multiThreadMs == null) {
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', {}, ['probe_error']);
  }
  const metrics: Metrics = {
    singleThreadMs: round(input.singleThreadMs, 0),
    multiThreadMs: round(input.multiThreadMs, 0),
    threads: input.threads,
    // Million workload rounds per second, all threads together.
    multiThreadScore: round((input.rounds * input.threads) / (input.multiThreadMs * 1000), 0),
    singleThreadScore: round(input.rounds / (input.singleThreadMs * 1000), 0),
  };
  // Speed only means something next to other devices of the same model.
  return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'high', metrics, ['no_reference']);
}

export function evaluateMemory(input: {
  totalBytes: number;
  availableBytes: number | null;
  testedBytes: number | null;
  mismatches: number | null;
  error: string | null;
}): Evaluation {
  const metrics: Metrics = {
    totalGb: gb(input.totalBytes),
    availableGb: gb(input.availableBytes),
    testedMb: input.testedBytes == null ? null : Math.round(input.testedBytes / 1024 ** 2),
    mismatches: input.mismatches,
  };
  if (input.error || input.mismatches == null) {
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['probe_error', 'spec_not_compared']);
  }
  if (input.mismatches > 0) return evaluation('FAIL', 'AUTOMATIC', 'high', metrics, ['memory_pattern_mismatch']);
  return evaluation('PASS', 'AUTOMATIC', 'medium', metrics, ['spec_not_compared']);
}

export function evaluateStorage(input: { totalBytes: number | null; freeBytes: number | null }): Evaluation {
  const metrics: Metrics = { totalGb: gb(input.totalBytes), freeGb: gb(input.freeBytes) };
  if (input.totalBytes == null || input.freeBytes == null) {
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['probe_error']);
  }
  const t = THRESHOLDS.storage;
  if (input.freeBytes < t.minFreeBytes || input.freeBytes / input.totalBytes < t.minFreeFraction) {
    return evaluation('WARNING', 'AUTOMATIC', 'high', metrics, ['storage_almost_full', 'spec_not_compared']);
  }
  return evaluation('PASS', 'AUTOMATIC', 'medium', metrics, ['spec_not_compared']);
}

export function evaluateStorageReadWrite(input: {
  bytes: number;
  writeMs: number;
  readMs: number;
  match: boolean;
  error: string | null;
}): Evaluation {
  const metrics: Metrics = {
    testedMb: Math.round(input.bytes / 1024 ** 2),
    writeMBps: input.writeMs > 0 ? round(input.bytes / 1024 ** 2 / (input.writeMs / 1000), 0) : null,
    readMBps: input.readMs > 0 ? round(input.bytes / 1024 ** 2 / (input.readMs / 1000), 0) : null,
    match: input.match,
  };
  if (input.error === 'insufficient_space') return notTested('AUTOMATIC', 'insufficient_space', metrics);
  if (input.error) return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['probe_error']);
  if (!input.match) return evaluation('FAIL', 'AUTOMATIC', 'high', metrics, ['storage_data_mismatch']);
  return evaluation('PASS', 'AUTOMATIC', 'high', metrics);
}

export function evaluateDisplaySpec(input: {
  widthPx: number;
  heightPx: number;
  densityDpi: number | null;
  refreshRateHz: number | null;
  supportedRefreshRatesHz: number[];
  hdrTypes: string[];
  diagonalInches: number | null;
}): Evaluation {
  const metrics: Metrics = {
    resolution: `${input.widthPx} × ${input.heightPx}`,
    densityDpi: input.densityDpi,
    diagonalInches: round(input.diagonalInches, 1),
    maxRefreshHz: input.supportedRefreshRatesHz.length ? Math.round(Math.max(...input.supportedRefreshRatesHz)) : round(input.refreshRateHz, 0),
    refreshRates: input.supportedRefreshRatesHz.map((r) => Math.round(r)).filter((r, i, a) => a.indexOf(r) === i).join(', ') || null,
    hdr: input.hdrTypes.length ? input.hdrTypes.join(', ') : null,
  };
  // The panel reports these values itself; whether they match the model needs the catalogue.
  return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'high', metrics, ['no_reference']);
}

export function evaluateBattery(input: {
  platform: 'android' | 'ios';
  levelPercent: number | null;
  health: string | null;
  temperatureC: number | null;
  voltageMv: number | null;
  cycleCount: number | null;
  chargeCounterUah: number | null;
  designCapacityMah: number | null;
  status: string;
  plugged: string;
}): Evaluation {
  const t = THRESHOLDS.battery;
  const level = input.levelPercent;
  const plausibleCounter =
    input.chargeCounterUah != null && input.chargeCounterUah > 100_000 && input.chargeCounterUah < 30_000_000;
  const estimatedMah =
    plausibleCounter && level != null && level >= t.minLevelForEstimate ? input.chargeCounterUah! / 1000 / (level / 100) : null;
  // Many vendors leave the power profile at a 1000 mAh placeholder.
  const design = input.designCapacityMah != null && input.designCapacityMah > 1000 ? input.designCapacityMah : null;
  const ratio = estimatedMah != null && design != null ? estimatedMah / design : null;
  const metrics: Metrics = {
    levelPercent: round(level, 0),
    health: input.health,
    temperatureC: round(input.temperatureC, 1),
    voltageMv: input.voltageMv,
    cycleCount: input.cycleCount,
    estimatedCapacityMah: round(estimatedMah, 0),
    designCapacityMah: round(design, 0),
    capacityPercent: ratio == null ? null : round(ratio * 100, 0),
    charging: input.status === 'charging' || input.status === 'full',
  };
  if (input.platform === 'ios') {
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['ios_no_battery_health']);
  }
  const reasons: string[] = [];
  if (input.health === 'overheat' || input.health === 'dead' || input.health === 'over_voltage' || input.health === 'failure') {
    return evaluation('FAIL', 'AUTOMATIC', 'high', metrics, ['battery_health_bad']);
  }
  if (input.health === 'cold') {
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'medium', metrics, ['battery_cold']);
  }
  if (input.voltageMv != null && (input.voltageMv < t.minVoltageMv || input.voltageMv > t.maxVoltageMv)) {
    reasons.push('battery_voltage_odd');
  }
  if (input.temperatureC != null && input.temperatureC > t.hotC) reasons.push('battery_hot');
  if (ratio != null && ratio < t.lowCapacityRatio) reasons.push('capacity_low_estimate');
  if (ratio == null) reasons.push('capacity_unknown');
  if (input.health !== 'good' && input.health != null && reasons.length === 0) {
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['battery_health_unknown']);
  }
  const warn = reasons.some((r) => r !== 'capacity_unknown');
  return evaluation(warn ? 'WARNING' : 'PASS', 'AUTOMATIC', ratio == null ? 'medium' : 'high', metrics, reasons);
}

// ---------------------------------------------------------------------------------------------
// Phase 0: radios
// ---------------------------------------------------------------------------------------------

export function evaluateWifi(input: {
  feature: boolean;
  enabled: boolean | null;
  connected: boolean;
  pingOk: boolean | null;
  latencyMs: number | null;
  rssiDbm: number | null;
  linkSpeedMbps: number | null;
  accessPoints: number | null;
}): Evaluation {
  const metrics: Metrics = {
    connected: input.connected,
    latencyMs: round(input.latencyMs, 0),
    rssiDbm: input.rssiDbm,
    linkSpeedMbps: input.linkSpeedMbps,
    accessPoints: input.accessPoints,
  };
  if (!input.feature) return notSupported('AUTOMATIC', 'unsupported_by_device', metrics);
  if (input.enabled === false) return notTested('AUTOMATIC', 'wifi_off', metrics);
  if (input.connected && input.pingOk) return evaluation('PASS', 'AUTOMATIC', 'high', metrics);
  // Associated with an access point: the radio works even if the internet behind it does not.
  if (input.connected) return evaluation('PASS', 'AUTOMATIC', 'medium', metrics, ['internet_unreachable']);
  if ((input.accessPoints ?? 0) > 0) return evaluation('PASS', 'AUTOMATIC', 'medium', metrics, ['wifi_not_connected']);
  return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['wifi_not_connected', 'no_access_points']);
}

export function evaluateMobileNetwork(input: {
  feature: boolean;
  simState: string;
  activeSimCount: number | null;
  signalLevel: number | null;
  signalDbm: number | null;
  operatorPresent: boolean;
  pingOk: boolean | null;
  latencyMs: number | null;
}): Evaluation {
  const metrics: Metrics = {
    simState: input.simState,
    sims: input.activeSimCount,
    signalLevel: input.signalLevel,
    signalDbm: input.signalDbm,
    latencyMs: round(input.latencyMs, 0),
  };
  if (!input.feature) return notSupported('AUTOMATIC', 'unsupported_by_device', metrics);
  if (input.simState === 'absent') return notTested('AUTOMATIC', 'no_sim', metrics);
  if (input.simState === 'locked') return notTested('AUTOMATIC', 'sim_locked', metrics);
  if (input.pingOk) return evaluation('PASS', 'AUTOMATIC', 'high', metrics);
  if (input.operatorPresent && (input.signalLevel ?? 0) >= 1) {
    return evaluation('PASS', 'AUTOMATIC', 'medium', metrics, ['data_not_tested']);
  }
  return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['no_service']);
}

export function evaluateBluetooth(input: {
  feature: boolean;
  enabled: boolean | null;
  scanned: boolean;
  deviceCount: number;
  strongestRssiDbm: number | null;
  error: string | null;
}): Evaluation {
  const metrics: Metrics = { devicesFound: input.deviceCount, strongestRssiDbm: input.strongestRssiDbm };
  if (!input.feature) return notSupported('AUTOMATIC', 'unsupported_by_device', metrics);
  if (input.enabled === false || input.error === 'disabled') return notTested('AUTOMATIC', 'bluetooth_off', metrics);
  if (input.error === 'permission_denied') return notTested('AUTOMATIC', 'permission_denied', metrics);
  if (input.scanned && input.deviceCount > 0) return evaluation('PASS', 'AUTOMATIC', 'high', metrics);
  if (input.scanned) return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'medium', metrics, ['no_devices_nearby']);
  return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['probe_error']);
}

export function evaluateLocation(input: {
  feature: boolean;
  providerEnabled: boolean;
  satelliteDataAvailable: boolean;
  maxVisible: number;
  maxUsed: number;
  bestCn0: number | null;
  firstFixMs: number | null;
  bestAccuracyM: number | null;
  constellations: string[];
  error: string | null;
}): Evaluation {
  const metrics: Metrics = {
    satellitesVisible: input.maxVisible,
    satellitesUsed: input.maxUsed,
    bestCn0: round(input.bestCn0, 0),
    timeToFixS: input.firstFixMs == null ? null : round(input.firstFixMs / 1000, 0),
    accuracyM: round(input.bestAccuracyM, 0),
    constellations: input.constellations.length ? input.constellations.join(', ') : null,
  };
  if (!input.feature) return notSupported('AUTOMATIC', 'unsupported_by_device', metrics);
  if (input.error === 'permission_denied') return notTested('AUTOMATIC', 'permission_denied', metrics);
  if (input.error === 'disabled' || !input.providerEnabled) return notTested('AUTOMATIC', 'location_off', metrics);
  const t = THRESHOLDS.location;
  if (input.satelliteDataAvailable) {
    if (input.maxVisible >= t.minSatellites && (input.bestCn0 ?? 0) >= t.minCn0) {
      return evaluation('PASS', 'AUTOMATIC', 'high', metrics);
    }
    if (input.firstFixMs != null) return evaluation('PASS', 'AUTOMATIC', 'medium', metrics);
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'medium', metrics, ['indoors_weak_signal']);
  }
  // iOS: a fix may come from Wi-Fi, so it does not prove the GNSS receiver.
  return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['gnss_not_observable']);
}

export function evaluateNfc(input: {
  feature: boolean;
  enabled: boolean | null;
  tagRead: { techList: string[]; idLength: number } | null;
  attempted: boolean;
}): Evaluation {
  const metrics: Metrics = {
    enabled: input.enabled,
    tagTechnologies: input.tagRead ? input.tagRead.techList.join(', ') : null,
  };
  if (!input.feature) return notSupported('INTERACTIVE', 'unsupported_by_device', metrics);
  if (input.tagRead) return evaluation('PASS', 'INTERACTIVE', 'high', metrics);
  if (input.enabled === false) return notTested('INTERACTIVE', 'nfc_off', metrics);
  return notTested('INTERACTIVE', input.attempted ? 'tag_not_read' : 'tag_not_tapped', metrics);
}

// ---------------------------------------------------------------------------------------------
// Phase 1: audio
// ---------------------------------------------------------------------------------------------

export type ChannelMeasurement = {
  noiseDbfs: number;
  sweepDbfs: number;
  snrDb: number;
  correlation: number;
  peakToMedian: number;
  latencyMs: number;
  bandSnrDb: number[];
  thdPercent: number;
  clippedFraction: number;
};

type Detection = { detected: boolean; channel: ChannelMeasurement | null };

function bestChannel(channels: ChannelMeasurement[], minCorrelation: number, minPeak: number): Detection {
  const detected = channels.filter((c) => c.correlation >= minCorrelation && c.peakToMedian >= minPeak);
  const pool = detected.length ? detected : channels;
  const best = pool.reduce<ChannelMeasurement | null>((a, c) => (a == null || c.snrDb > a.snrDb ? c : a), null);
  return { detected: detected.length > 0, channel: best };
}

/** 0-100 quality score from generic expectations. Reported, but not used for the status. */
export function speakerScore(c: ChannelMeasurement): number {
  const detection = c.correlation >= THRESHOLDS.speaker.minCorrelation ? 40 : Math.max(0, (c.correlation / 0.25) * 20);
  const snr = Math.max(0, Math.min(30, ((c.snrDb - 6) / 24) * 30));
  const bands = (c.bandSnrDb.filter((b) => b >= 10).length / Math.max(1, c.bandSnrDb.length)) * 20;
  const thd = Math.max(0, Math.min(10, ((20 - c.thdPercent) / 17) * 10));
  return Math.round(detection + snr + bands + thd);
}

function channelMetrics(prefix: string, c: ChannelMeasurement | null): Metrics {
  if (c == null) return {};
  return {
    [`${prefix}SnrDb`]: round(c.snrDb, 1),
    [`${prefix}Correlation`]: round(c.correlation, 2),
    [`${prefix}ThdPercent`]: round(c.thdPercent, 1),
    [`${prefix}LatencyMs`]: round(c.latencyMs, 0),
    [`${prefix}WeakBands`]: c.bandSnrDb.filter((b) => b < THRESHOLDS.speaker.weakBandSnrDb).length,
  };
}

export type ChallengeOutcome = { kind: 'count'; correct: boolean; attempts: number } | null;

export function evaluateSpeaker(input: {
  hasSpeaker: boolean;
  externalAudioConnected: boolean;
  channels: ChannelMeasurement[] | null;
  error: string | null;
  challenge: ChallengeOutcome;
}): Evaluation {
  if (!input.hasSpeaker) return notSupported('AUTOMATIC');
  const t = THRESHOLDS.speaker;
  const d = input.channels && input.channels.length ? bestChannel(input.channels, t.minCorrelation, t.minPeakToMedian) : null;
  const metrics: Metrics = { ...channelMetrics('speaker', d?.channel ?? null), noiseDbfs: round(d?.channel?.noiseDbfs, 1) };
  const score = d?.channel ? speakerScore(d.channel) : null;

  if (input.challenge) {
    metrics.challengeAttempts = input.challenge.attempts;
    return input.challenge.correct
      ? evaluation('PASS', 'USER_CONFIRMED', 'medium', metrics, ['user_counted_correctly'], score)
      : evaluation('FAIL', 'USER_CONFIRMED', 'medium', metrics, ['user_counted_wrong'], score);
  }
  if (input.externalAudioConnected) return notTested('AUTOMATIC', 'external_audio_connected', metrics);
  if (input.error === 'permission_denied') return notTested('AUTOMATIC', 'permission_denied', metrics);
  if (d?.channel == null) return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['probe_error']);

  const c = d.channel;
  const noisy = c.noiseDbfs > t.noisyRoomDbfs;
  if (!d.detected || c.snrDb < t.detectSnrDb) {
    // Not heard. In a loud room that proves nothing; in a quiet one the speaker is silent.
    return noisy
      ? evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['room_too_noisy'], score)
      : evaluation('INCONCLUSIVE', 'AUTOMATIC', 'medium', metrics, ['signal_not_detected'], score);
  }
  const reasons: string[] = [];
  if (c.snrDb < t.passSnrDb) reasons.push('low_snr');
  if (c.bandSnrDb.some((b) => b < t.weakBandSnrDb)) reasons.push('weak_band');
  if (c.thdPercent > t.maxThdPercent) reasons.push('high_distortion');
  if (reasons.length) return evaluation('WARNING', 'AUTOMATIC', 'medium', metrics, [...reasons, 'no_reference'], score);
  return evaluation('PASS', 'AUTOMATIC', 'high', metrics, ['no_reference'], score);
}

/**
 * The speaker test above returns INCONCLUSIVE rather than FAIL when nothing was heard: the
 * app then runs the listen-and-count fallback, whose answer decides. A FAIL needs that answer.
 */
export function needsSpeakerFallback(e: Evaluation): boolean {
  return e.status === 'INCONCLUSIVE' && (e.reasons.includes('signal_not_detected') || e.reasons.includes('room_too_noisy'));
}

export function evaluateEarpiece(input: {
  hasEarpiece: boolean;
  channels: ChannelMeasurement[] | null;
  error: string | null;
  challenge: ChallengeOutcome;
}): Evaluation {
  if (!input.hasEarpiece) return notSupported('AUTOMATIC');
  const t = THRESHOLDS.earpiece;
  const d = input.channels && input.channels.length ? bestChannel(input.channels, t.minCorrelation, t.minPeakToMedian) : null;
  const metrics: Metrics = { ...channelMetrics('earpiece', d?.channel ?? null) };
  if (input.challenge) {
    metrics.challengeAttempts = input.challenge.attempts;
    return input.challenge.correct
      ? evaluation('PASS', 'USER_CONFIRMED', 'medium', metrics, ['user_counted_correctly'])
      : evaluation('FAIL', 'USER_CONFIRMED', 'medium', metrics, ['user_counted_wrong']);
  }
  if (input.error === 'permission_denied') return notTested('AUTOMATIC', 'permission_denied', metrics);
  if (d?.channel && d.detected && d.channel.snrDb >= t.passSnrDb) {
    return evaluation('PASS', 'AUTOMATIC', 'medium', metrics, ['no_reference']);
  }
  // The earpiece is quiet and points away from the microphones; not hearing it is expected on
  // some models, so the user listens instead.
  return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['earpiece_not_measurable']);
}

export function evaluateMicrophones(input: {
  channels: ChannelMeasurement[] | null;
  channelsIdentical: boolean;
  speakerDetected: boolean;
  error: string | null;
  /** Fallback: the user spoke; level rise over the background per channel, dB. */
  speechDeltaDb: number[] | null;
}): Evaluation {
  const t = THRESHOLDS.microphone;
  const channels = input.channels ?? [];
  const distinct = input.channelsIdentical ? channels.slice(0, 1) : channels;
  const metrics: Metrics = { micsTested: distinct.length };
  distinct.forEach((c, i) => {
    metrics[`mic${i + 1}SnrDb`] = round(c.snrDb, 1);
    metrics[`mic${i + 1}LevelDbfs`] = round(c.sweepDbfs, 1);
  });
  if (input.error === 'permission_denied') return notTested('AUTOMATIC', 'permission_denied', metrics);

  if (input.speechDeltaDb) {
    input.speechDeltaDb.forEach((v, i) => (metrics[`mic${i + 1}SpeechDeltaDb`] = round(v, 1)));
    const working = input.speechDeltaDb.filter((v) => v >= t.speakDeltaDb).length;
    if (working === input.speechDeltaDb.length && working > 0) {
      return evaluation('PASS', 'INTERACTIVE', 'medium', metrics, ['speech_detected']);
    }
    if (working > 0) return evaluation('WARNING', 'INTERACTIVE', 'medium', metrics, ['mic_weak']);
    return evaluation('FAIL', 'INTERACTIVE', 'medium', metrics, ['speech_not_detected']);
  }

  if (!distinct.length) return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['probe_error']);
  if (!input.speakerDetected) {
    // Neither speaker nor microphones heard the sweep: one of them is faulty, and only the
    // speak-into-the-microphone fallback can tell which.
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['speaker_mic_ambiguous']);
  }
  const levels = distinct.map((c) => c.sweepDbfs);
  const loudest = Math.max(...levels);
  const reasons: string[] = [];
  distinct.forEach((c) => {
    if (loudest - c.sweepDbfs > t.maxChannelGapDb || c.snrDb < THRESHOLDS.speaker.detectSnrDb) reasons.push('mic_weak');
  });
  if (input.channelsIdentical || channels.length < 2) reasons.push('single_mic_only');
  if (reasons.includes('mic_weak')) return evaluation('WARNING', 'AUTOMATIC', 'medium', metrics, [...new Set(reasons)]);
  return evaluation('PASS', 'AUTOMATIC', 'high', metrics, reasons);
}

export function evaluateVibration(input: {
  hasVibrator: boolean;
  audioRatioDb: number | null;
  accelRatioDb: number | null;
  pulsesHeard: number | null;
  pulsesFelt: number | null;
  pulses: number;
  error: string | null;
  challenge: ChallengeOutcome;
}): Evaluation {
  if (!input.hasVibrator) return notSupported('AUTOMATIC', 'no_vibrator');
  const t = THRESHOLDS.vibration;
  const metrics: Metrics = {
    audioRatioDb: round(input.audioRatioDb, 1),
    accelRatioDb: round(input.accelRatioDb, 1),
    pulsesHeard: input.pulsesHeard,
    pulsesFelt: input.pulsesFelt,
    pulses: input.pulses,
  };
  if (input.challenge) {
    metrics.challengeAttempts = input.challenge.attempts;
    return input.challenge.correct
      ? evaluation('PASS', 'USER_CONFIRMED', 'medium', metrics, ['user_counted_correctly'])
      : evaluation('FAIL', 'USER_CONFIRMED', 'medium', metrics, ['user_counted_wrong']);
  }
  const heard = (input.audioRatioDb ?? -99) >= t.minAudioRatioDb && (input.pulsesHeard ?? 0) >= input.pulses - 1;
  const felt = (input.accelRatioDb ?? -99) >= t.minAccelRatioDb && (input.pulsesFelt ?? 0) >= input.pulses - 1;
  if (heard && felt) return evaluation('PASS', 'AUTOMATIC', 'high', metrics);
  if (heard || felt) return evaluation('PASS', 'AUTOMATIC', 'medium', metrics);
  return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['vibration_not_detected']);
}

export function evaluateFlashlight(input: {
  flashAvailable: boolean;
  meanOff: number | null;
  meanOn: number | null;
  deltaLuma: number | null;
  ratio: number | null;
  exposureLocked: boolean;
  error: string | null;
  userSawLight: boolean | null;
}): Evaluation {
  const metrics: Metrics = {
    lumaOff: round(input.meanOff, 0),
    lumaOn: round(input.meanOn, 0),
    deltaLuma: round(input.deltaLuma, 0),
    exposureLocked: input.exposureLocked,
  };
  if (!input.flashAvailable && input.error === 'unsupported') return notSupported('AUTOMATIC', 'no_flash', metrics);
  if (input.userSawLight != null) {
    return input.userSawLight
      ? evaluation('PASS', 'USER_CONFIRMED', 'medium', metrics, ['user_saw_light'])
      : evaluation('FAIL', 'USER_CONFIRMED', 'medium', metrics, ['user_saw_no_light']);
  }
  if (input.error === 'permission_denied') return notTested('AUTOMATIC', 'permission_denied', metrics);
  if (input.error === 'busy') return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['camera_busy']);
  if (input.error || input.deltaLuma == null || input.ratio == null) {
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['probe_error']);
  }
  const t = THRESHOLDS.flashlight;
  if (input.deltaLuma >= t.minDeltaLuma && input.ratio >= t.minRatio) return evaluation('PASS', 'AUTOMATIC', 'high', metrics);
  if ((input.meanOff ?? 0) > t.brightSceneLuma) {
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['scene_too_bright']);
  }
  return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'medium', metrics, ['torch_not_detected']);
}

// ---------------------------------------------------------------------------------------------
// Sensors
// ---------------------------------------------------------------------------------------------

export type RestMeasurement = {
  count: number;
  rateHz: number | null;
  mean: number[];
  std: number[];
  magnitudeMean: number | null;
  frozen: boolean;
};

export type MotionMeasurement = {
  rotationDeg: number;
  gyroPeakRadS: number;
  gravityTurnDeg: number;
  gravityErrorDeg: number | null;
  magneticTurnDeg: number | null;
  magneticErrorDeg: number | null;
};

export function evaluateAccelerometer(input: { present: boolean; rest: RestMeasurement | null; motion: MotionMeasurement | null }): Evaluation {
  if (!input.present) return notSupported('AUTOMATIC', 'sensor_missing');
  const t = THRESHOLDS.accelerometer;
  const rest = input.rest;
  const metrics: Metrics = {
    gravity: round(rest?.magnitudeMean, 2),
    noise: round(rest ? Math.max(...rest.std) : null, 3),
    rateHz: round(rest?.rateHz, 0),
    gravityTurnDeg: round(input.motion?.gravityTurnDeg, 0),
  };
  if (rest == null) return notTested('AUTOMATIC', 'skipped', metrics);
  if (rest.count === 0) return evaluation('FAIL', 'AUTOMATIC', 'medium', metrics, ['sensor_no_data']);
  // Identical readings for two seconds at rest are suspicious but not proof: the rotation test
  // decides. It fails only when the phone turned and gravity did not move.
  const motion = input.motion;
  if (rest.frozen) {
    if (motion && motion.rotationDeg >= THRESHOLDS.gyroscope.minRotationDeg && motion.gravityTurnDeg < 5) {
      return evaluation('FAIL', 'INTERACTIVE', 'high', metrics, ['sensor_frozen']);
    }
    if (!motion || motion.gravityTurnDeg < 20) return evaluation('WARNING', 'AUTOMATIC', 'medium', metrics, ['sensor_frozen']);
  }
  const error = Math.abs((rest.magnitudeMean ?? 0) - t.gravity);
  if (error > t.failGravityError) return evaluation('FAIL', 'AUTOMATIC', 'high', metrics, ['gravity_off']);
  // A large spread at rest usually means the phone was moved or the table vibrated.
  if (Math.max(...rest.std) > t.maxRestStd) return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['moved_during_test']);
  if (error > t.maxGravityError) return evaluation('WARNING', 'AUTOMATIC', 'high', metrics, ['gravity_off']);
  return evaluation('PASS', 'AUTOMATIC', 'high', metrics);
}

export function evaluateGyroscope(input: { present: boolean; rest: RestMeasurement | null; motion: MotionMeasurement | null }): Evaluation {
  if (!input.present) return notSupported('INTERACTIVE', 'sensor_missing');
  const t = THRESHOLDS.gyroscope;
  const rest = input.rest;
  const motion = input.motion;
  const metrics: Metrics = {
    restBias: round(rest ? Math.max(...rest.mean.map(Math.abs)) : null, 3),
    rotationDeg: round(motion?.rotationDeg, 0),
    gravityErrorDeg: round(motion?.gravityErrorDeg, 1),
    magneticErrorDeg: round(motion?.magneticErrorDeg, 1),
  };
  if (rest && rest.count === 0) return evaluation('FAIL', 'AUTOMATIC', 'medium', metrics, ['sensor_no_data']);
  // Some gyroscopes report exactly zero at rest (a dead band); only the rotation test can tell.
  const drift = rest != null && Math.max(...rest.mean.map(Math.abs)) > t.maxRestBias;
  if (motion == null) {
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, drift ? ['gyro_drift', 'motion_test_not_done'] : ['motion_test_not_done']);
  }
  if (motion.rotationDeg < t.minRotationDeg && (motion.gravityTurnDeg ?? 0) < t.minRotationDeg) {
    return evaluation('INCONCLUSIVE', 'INTERACTIVE', 'low', metrics, ['not_enough_motion']);
  }
  const gravityOk = motion.gravityErrorDeg != null && motion.gravityErrorDeg <= t.maxGravityErrorDeg;
  const magneticOk = motion.magneticErrorDeg != null && motion.magneticErrorDeg <= t.maxMagneticErrorDeg;
  const gravityBad = motion.gravityErrorDeg != null && motion.gravityErrorDeg > t.maxGravityErrorDeg * 2;
  if (gravityOk || magneticOk) {
    return evaluation(drift ? 'WARNING' : 'PASS', 'INTERACTIVE', gravityOk ? 'high' : 'medium', metrics, drift ? ['gyro_drift'] : []);
  }
  if (gravityBad) return evaluation('FAIL', 'INTERACTIVE', 'medium', metrics, ['motion_inconsistent']);
  return evaluation('INCONCLUSIVE', 'INTERACTIVE', 'low', metrics, ['motion_inconsistent']);
}

export function evaluateMagnetometer(input: { present: boolean; rest: RestMeasurement | null; motion: MotionMeasurement | null }): Evaluation {
  if (!input.present) return notSupported('INTERACTIVE', 'sensor_missing');
  const t = THRESHOLDS.magnetometer;
  const rest = input.rest;
  const metrics: Metrics = {
    fieldUt: round(rest?.magnitudeMean, 1),
    magneticTurnDeg: round(input.motion?.magneticTurnDeg, 0),
    magneticErrorDeg: round(input.motion?.magneticErrorDeg, 1),
  };
  if (rest && rest.count === 0) return evaluation('FAIL', 'AUTOMATIC', 'medium', metrics, ['sensor_no_data']);
  if (rest?.frozen) {
    const motion = input.motion;
    if (motion && motion.rotationDeg >= THRESHOLDS.gyroscope.minRotationDeg && (motion.magneticTurnDeg ?? 0) < 5) {
      return evaluation('FAIL', 'INTERACTIVE', 'high', metrics, ['sensor_frozen']);
    }
    if (!motion || (motion.magneticTurnDeg ?? 0) < 20) return evaluation('WARNING', 'AUTOMATIC', 'medium', metrics, ['sensor_frozen']);
  }
  const field = rest?.magnitudeMean ?? null;
  // Metal, magnets and speakers nearby distort the field; out of range is the room, not a fault.
  const fieldOk = field != null && field >= t.minFieldUt && field <= t.maxFieldUt;
  const motion = input.motion;
  if (motion?.magneticErrorDeg != null && motion.magneticErrorDeg <= THRESHOLDS.gyroscope.maxMagneticErrorDeg) {
    return evaluation('PASS', 'INTERACTIVE', fieldOk ? 'high' : 'medium', metrics, fieldOk ? [] : ['field_out_of_range']);
  }
  if (motion == null) {
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, fieldOk ? ['motion_test_not_done'] : ['field_out_of_range', 'motion_test_not_done']);
  }
  if ((motion.magneticTurnDeg ?? 0) < 20) return evaluation('INCONCLUSIVE', 'INTERACTIVE', 'low', metrics, ['not_enough_motion']);
  return evaluation('INCONCLUSIVE', 'INTERACTIVE', 'low', metrics, fieldOk ? ['motion_inconsistent'] : ['field_out_of_range']);
}

export function evaluateBarometer(input: { present: boolean; rest: RestMeasurement | null }): Evaluation {
  if (!input.present) return notSupported('AUTOMATIC', 'sensor_missing');
  const rest = input.rest;
  const metrics: Metrics = { pressureHpa: round(rest?.mean[0], 1), rateHz: round(rest?.rateHz, 0) };
  if (rest == null) return notTested('AUTOMATIC', 'skipped', metrics);
  if (rest.count === 0) return evaluation('FAIL', 'AUTOMATIC', 'medium', metrics, ['sensor_no_data']);
  const p = rest.mean[0] ?? 0;
  const t = THRESHOLDS.barometer;
  if (p < t.minHpa || p > t.maxHpa) return evaluation('WARNING', 'AUTOMATIC', 'medium', metrics, ['pressure_out_of_range']);
  return evaluation('PASS', 'AUTOMATIC', 'high', metrics);
}

export function evaluateProximity(input: {
  present: boolean;
  sawNear: boolean;
  sawFarAgain: boolean;
  userSaysCovered: boolean;
  skipped: boolean;
}): Evaluation {
  if (!input.present) return notSupported('INTERACTIVE', 'sensor_missing');
  const metrics: Metrics = { near: input.sawNear, farAgain: input.sawFarAgain };
  if (input.sawNear && input.sawFarAgain) return evaluation('PASS', 'INTERACTIVE', 'high', metrics);
  if (input.sawNear) return evaluation('PASS', 'INTERACTIVE', 'medium', metrics);
  if (input.userSaysCovered) return evaluation('FAIL', 'INTERACTIVE', 'medium', metrics, ['not_detected_after_cover']);
  return notTested('INTERACTIVE', 'skipped', metrics);
}

export function evaluateLightSensor(input: {
  present: boolean;
  startLux: number | null;
  minLux: number | null;
  userSaysCovered: boolean;
  skipped: boolean;
}): Evaluation {
  if (!input.present) return notSupported('INTERACTIVE', 'sensor_missing');
  const t = THRESHOLDS.light;
  const metrics: Metrics = { startLux: round(input.startLux, 0), lowestLux: round(input.minLux, 0) };
  if (input.startLux == null) return notTested('INTERACTIVE', input.skipped ? 'skipped' : 'sensor_no_data', metrics);
  if (input.startLux < t.minStartLux) return evaluation('INCONCLUSIVE', 'INTERACTIVE', 'low', metrics, ['too_dark_to_test']);
  if (input.minLux != null && input.minLux <= input.startLux * (1 - t.dropFraction)) {
    return evaluation('PASS', 'INTERACTIVE', 'high', metrics);
  }
  if (input.userSaysCovered) return evaluation('FAIL', 'INTERACTIVE', 'medium', metrics, ['not_detected_after_cover']);
  return notTested('INTERACTIVE', 'skipped', metrics);
}

// ---------------------------------------------------------------------------------------------
// Phase 2: touch, buttons, biometrics, display
// ---------------------------------------------------------------------------------------------

export function evaluateTouchscreen(input: {
  cells: number;
  coveredCells: number;
  maxTouches: number;
  userGaveUp: boolean;
  skipped: boolean;
  multiTouchSkipped: boolean;
}): Evaluation {
  const coverage = input.cells > 0 ? input.coveredCells / input.cells : 0;
  const metrics: Metrics = {
    coveragePercent: round(coverage * 100, 1),
    deadCells: input.cells - input.coveredCells,
    maxTouches: input.maxTouches,
  };
  if (input.skipped && input.coveredCells === 0) return notTested('INTERACTIVE', 'skipped', metrics);
  const t = THRESHOLDS.touchscreen;
  if (coverage < t.warnCoverage) {
    if (!input.userGaveUp) return notTested('INTERACTIVE', 'skipped', metrics);
    return evaluation(coverage < t.failCoverage ? 'FAIL' : 'WARNING', 'INTERACTIVE', 'medium', metrics, ['dead_zones']);
  }
  if (input.maxTouches < t.minTouches && !input.multiTouchSkipped) {
    return evaluation('WARNING', 'INTERACTIVE', 'medium', metrics, ['multitouch_not_detected']);
  }
  return evaluation('PASS', 'INTERACTIVE', 'high', metrics, input.multiTouchSkipped ? ['multitouch_not_tested'] : []);
}

export function evaluateGhostTouch(input: { durationMs: number; touches: number; interrupted: boolean }): Evaluation {
  const metrics: Metrics = { seconds: round(input.durationMs / 1000, 0), touches: input.touches };
  if (input.interrupted) return notTested('AUTOMATIC', 'skipped', metrics);
  if (input.touches > 0) return evaluation('WARNING', 'AUTOMATIC', 'medium', metrics, ['unexpected_touches']);
  return evaluation('PASS', 'AUTOMATIC', 'medium', metrics);
}

export function evaluateVolumeButtons(input: { upDetected: boolean; downDetected: boolean; upAttempted: boolean; downAttempted: boolean }): Evaluation {
  const metrics: Metrics = { volumeUp: input.upDetected, volumeDown: input.downDetected };
  if (input.upDetected && input.downDetected) return evaluation('PASS', 'INTERACTIVE', 'high', metrics);
  const reasons: string[] = [];
  if (!input.upDetected && input.upAttempted) reasons.push('volume_up_not_detected');
  if (!input.downDetected && input.downAttempted) reasons.push('volume_down_not_detected');
  if (reasons.length) return evaluation('FAIL', 'INTERACTIVE', 'medium', metrics, reasons);
  if (input.upDetected || input.downDetected) return evaluation('INCONCLUSIVE', 'INTERACTIVE', 'low', metrics, ['partly_tested']);
  return notTested('INTERACTIVE', 'skipped', metrics);
}

export function evaluatePowerButton(input: { screenOffSeen: boolean; screenOnSeen: boolean; attempted: boolean }): Evaluation {
  const metrics: Metrics = { screenOff: input.screenOffSeen, screenOn: input.screenOnSeen };
  if (input.screenOffSeen) return evaluation('PASS', 'INTERACTIVE', input.screenOnSeen ? 'high' : 'medium', metrics);
  if (input.attempted) return evaluation('FAIL', 'INTERACTIVE', 'medium', metrics, ['power_not_detected']);
  return notTested('INTERACTIVE', 'skipped', metrics);
}

export function evaluateBiometric(input: {
  hasHardware: boolean;
  enrolled: boolean;
  types: string[];
  outcome: 'success' | 'cancelled' | 'lockout' | 'failed' | 'not_run';
  error: string | null;
}): Evaluation {
  const metrics: Metrics = { types: input.types.length ? input.types.join(', ') : null, enrolled: input.enrolled };
  if (!input.hasHardware) return notSupported('INTERACTIVE', 'unsupported_by_device', metrics);
  if (!input.enrolled) return notTested('INTERACTIVE', 'not_enrolled', metrics);
  switch (input.outcome) {
    case 'success':
      return evaluation('PASS', 'INTERACTIVE', 'high', metrics);
    case 'lockout':
      return evaluation('WARNING', 'INTERACTIVE', 'low', metrics, ['lockout']);
    case 'failed':
      return evaluation('WARNING', 'INTERACTIVE', 'low', metrics, ['not_recognized']);
    case 'cancelled':
      return notTested('INTERACTIVE', 'cancelled', metrics);
    default:
      return notTested('INTERACTIVE', 'skipped', metrics);
  }
}

export function evaluateDisplayPanel(input: { answered: boolean; defectsSeen: boolean }): Evaluation {
  const metrics: Metrics = { defectsSeen: input.answered ? input.defectsSeen : null };
  if (!input.answered) return notTested('USER_CONFIRMED', 'skipped', metrics);
  return input.defectsSeen
    ? evaluation('FAIL', 'USER_CONFIRMED', 'medium', metrics, ['user_reported_defect'])
    : evaluation('PASS', 'USER_CONFIRMED', 'low', metrics, ['user_reported_no_defect']);
}

export function evaluateSilentSwitch(input: { answered: boolean; works: boolean }): Evaluation {
  if (!input.answered) return notTested('USER_CONFIRMED', 'skipped');
  return input.works
    ? evaluation('PASS', 'USER_CONFIRMED', 'low', { works: true })
    : evaluation('FAIL', 'USER_CONFIRMED', 'medium', { works: false }, ['user_reported_defect']);
}

// ---------------------------------------------------------------------------------------------
// Cameras
// ---------------------------------------------------------------------------------------------

export type LensMeasurement = {
  openError: string | null;
  framesReceived: number;
  frameDifference: number | null;
  meanLuma: number | null;
  sharpness: number | null;
  gridUniformity: number | null;
  /** Sharpness at each focus distance of the sweep; empty for fixed-focus lenses. */
  focusSweepSharpness: number[];
  focusControllable: boolean;
  flatField: { meanLuma: number; backgroundVariation: number; spotCount: number; largestSpotPx: number } | null;
  skipped: boolean;
  /** Opened as one lens of a logical multi-camera; vendors often refuse that to apps. */
  viaLogicalCamera: boolean;
};

export function evaluateCameraLens(m: LensMeasurement): Evaluation {
  const t = THRESHOLDS.camera;
  const sweep = m.focusSweepSharpness.filter((v) => v > 0);
  const focusRatio = sweep.length >= 2 ? Math.max(...sweep) / Math.max(1e-6, Math.min(...sweep)) : null;
  const metrics: Metrics = {
    frames: m.framesReceived,
    brightness: round(m.meanLuma, 0),
    sharpness: round(m.sharpness, 0),
    uniformity: round(m.gridUniformity, 2),
    focusRange: round(focusRatio, 2),
    spots: m.flatField ? m.flatField.spotCount : null,
  };
  if (m.skipped && m.framesReceived === 0) return notTested('AUTOMATIC', 'skipped', metrics);
  if (m.openError === 'permission_denied') return notTested('AUTOMATIC', 'permission_denied', metrics);
  if (m.openError === 'busy') return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['camera_busy']);
  if (m.viaLogicalCamera && (m.openError || m.framesReceived === 0)) {
    return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'low', metrics, ['lens_not_exposed']);
  }
  if (m.openError) return evaluation('FAIL', 'AUTOMATIC', 'medium', metrics, ['camera_open_failed']);
  if (m.framesReceived === 0) return evaluation('FAIL', 'AUTOMATIC', 'high', metrics, ['no_frames']);

  const reasons: string[] = [];
  let fail = false;
  if (m.frameDifference != null && m.frameDifference < t.minFrameDifference && (m.meanLuma ?? 0) > t.minMeanLuma) {
    reasons.push('frozen_stream');
    fail = true;
  }
  if ((m.meanLuma ?? 0) < t.minMeanLuma) reasons.push('too_dark');
  if (m.sharpness != null && m.sharpness < t.minSharpness && (m.meanLuma ?? 0) >= t.minMeanLuma) reasons.push('blurry');
  if (m.gridUniformity != null && m.gridUniformity < t.minUniformity && (m.sharpness ?? 0) >= t.minSharpness) {
    reasons.push('uneven_sharpness');
  }
  if (m.focusControllable && focusRatio != null && focusRatio < t.minFocusRatio) reasons.push('focus_not_changing');
  if (m.flatField) {
    if (m.flatField.backgroundVariation > t.maxBackgroundVariation) reasons.push('surface_not_flat');
    else if (m.flatField.spotCount > t.maxSpots) reasons.push('dark_spots');
  }
  if (fail) return evaluation('FAIL', 'AUTOMATIC', 'medium', metrics, reasons);
  const faults = reasons.filter((r) => r !== 'surface_not_flat');
  if (faults.length) return evaluation('WARNING', 'AUTOMATIC', 'medium', metrics, reasons);
  return evaluation('PASS', 'AUTOMATIC', m.flatField && !reasons.length ? 'high' : 'medium', metrics, reasons);
}

// ---------------------------------------------------------------------------------------------
// Phase 3: charging
// ---------------------------------------------------------------------------------------------

export function evaluateChargingPort(input: {
  pluggedAtStart: string;
  detectedPlug: string | null;
  currentUa: number | null;
  voltageMv: number | null;
  attempted: boolean;
}): Evaluation {
  const metrics: Metrics = {
    plug: input.detectedPlug ?? input.pluggedAtStart,
    currentMa: input.currentUa == null ? null : Math.round(Math.abs(input.currentUa) / 1000),
    voltageMv: input.voltageMv,
  };
  const wired = (p: string | null) => p === 'ac' || p === 'usb' || p === 'dock';
  if (wired(input.detectedPlug)) return evaluation('PASS', 'INTERACTIVE', 'high', metrics);
  if (wired(input.pluggedAtStart)) return evaluation('PASS', 'AUTOMATIC', 'medium', metrics, ['already_plugged']);
  if (input.attempted) return evaluation('INCONCLUSIVE', 'INTERACTIVE', 'low', metrics, ['charger_not_detected']);
  return notTested('INTERACTIVE', 'skipped', metrics);
}

export function evaluateWirelessCharging(input: { detected: boolean; attempted: boolean; userSaysUnsupported: boolean }): Evaluation {
  if (input.userSaysUnsupported) return notSupported('USER_CONFIRMED', 'user_says_unsupported');
  if (input.detected) return evaluation('PASS', 'INTERACTIVE', 'high', { wireless: true });
  if (input.attempted) return evaluation('INCONCLUSIVE', 'INTERACTIVE', 'low', { wireless: false }, ['charger_not_detected']);
  return notTested('INTERACTIVE', 'skipped');
}

// ---------------------------------------------------------------------------------------------
// Locks and ownership: reported apart from the condition grade (docs/plan.md, section 5)
// ---------------------------------------------------------------------------------------------

export function evaluateLockSignals(input: {
  supported: boolean;
  activeAdmins: { packageName: string; label: string | null; isDeviceOwner: boolean; isProfileOwner: boolean }[];
  kioskApps: string[] | null;
  userRestrictions: Record<string, boolean>;
  knownLenderPackages: string[];
}): Evaluation {
  const restrictions = Object.entries(input.userRestrictions).filter(([, on]) => on).map(([name]) => name);
  const owner = input.activeAdmins.find((a) => a.isDeviceOwner);
  const metrics: Metrics = {
    deviceOwner: owner ? owner.label ?? owner.packageName : null,
    deviceAdmins: input.activeAdmins.length ? input.activeAdmins.map((a) => a.label ?? a.packageName).join(', ') : null,
    restrictions: restrictions.length ? restrictions.join(', ') : null,
    kioskApps: input.kioskApps && input.kioskApps.length ? input.kioskApps.join(', ') : null,
    lenderApps: input.knownLenderPackages.length ? input.knownLenderPackages.join(', ') : null,
  };
  if (!input.supported) return notSupported('AUTOMATIC', 'not_readable_on_platform', metrics);
  const reasons: string[] = [];
  if (owner) reasons.push('device_owner_present');
  if (input.activeAdmins.some((a) => !a.isDeviceOwner)) reasons.push('device_admin_active');
  if (restrictions.includes('no_factory_reset')) reasons.push('restriction_no_factory_reset');
  else if (restrictions.length) reasons.push('restrictions_present');
  if (input.kioskApps && input.kioskApps.length) reasons.push('kiosk_app_present');
  if (input.knownLenderPackages.length) reasons.push('lender_app_present');
  if (reasons.length) return evaluation('WARNING', 'AUTOMATIC', 'high', metrics, reasons);
  // Not finding a lock signal is never a PASS: the strongest locks cannot be seen from an app.
  return evaluation('INCONCLUSIVE', 'AUTOMATIC', 'medium', metrics, ['not_finding_lock_is_not_pass']);
}

export function evaluateImeiLockCheck(input: { imeiEntered: boolean }): Evaluation {
  return notTested('THIRD_PARTY', input.imeiEntered ? 'provider_not_connected' : 'imei_not_entered');
}
