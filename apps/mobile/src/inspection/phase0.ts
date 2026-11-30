import {
  CPU_WORKLOAD,
  evaluateBattery,
  evaluateBluetooth,
  evaluateCpu,
  evaluateCpuBenchmark,
  evaluateDeviceIdentity,
  evaluateDisplaySpec,
  evaluateIntegrity,
  evaluateLocation,
  evaluateLockFinance,
  evaluateLockManagement,
  evaluateLockSim,
  evaluateMemory,
  evaluateMobileNetwork,
  evaluateOs,
  evaluateStorage,
  evaluateStorageReadWrite,
  evaluateWifi,
  LOCK_APP_PACKAGES,
  notTested,
} from '@astly/shared';

import { diagnostics, type PingResult } from '../../modules/astly-diagnostics';
import { PING_URL } from '../config';
import { foldScreenFromAngle, type FoldScreen, type InspectionSession } from './session';

const GNSS_DURATION_MS = 40_000;

/** Facts that every later step needs: read before anything else starts. */
export async function readDeviceFacts(session: InspectionSession): Promise<void> {
  const d = diagnostics();
  const [info, sensors, audio, vibrator, nfc, cameras, fold] = await Promise.all([
    d.getDeviceInfo(),
    d.getSensorList(),
    d.getAudioRouting(),
    d.getVibratorInfo(),
    d.getNfcState(),
    d.getCameraList().catch(() => []),
    d.getFoldState().catch(() => ({ foldable: false, hingeAngleDeg: null })),
  ]);
  session.foldable = fold.foldable;
  session.device = info;
  session.sensors = sensors;
  session.audio = audio;
  session.vibrator = vibrator;
  session.nfc = nfc;
  session.cameras = cameras;
  session.changed();
}

/** Which screen of a foldable is lit right now; null on ordinary phones or when the hinge is unreadable. */
export async function currentFoldScreen(session: InspectionSession): Promise<FoldScreen | null> {
  if (!session.foldable) return null;
  const fold = await diagnostics()
    .getFoldState()
    .catch(() => null);
  return foldScreenFromAngle(fold?.hingeAngleDeg ?? null);
}

/**
 * Phase 0: everything the app can measure without the user. Starts after the location and
 * Bluetooth permissions were asked, and keeps running while the user goes through the next steps.
 */
export function startPhase0(session: InspectionSession): void {
  session.track('system', systemFacts(session));
  session.track('performance', performance(session));
  session.track('network', network(session));
  session.track('bluetooth', bluetooth(session));
  session.track('gnss', gnss(session));
}

async function systemFacts(session: InspectionSession): Promise<void> {
  const d = diagnostics();
  const info = session.device ?? (await d.getDeviceInfo());
  session.setResult(
    'device_identity',
    evaluateDeviceIdentity({
      manufacturer: info.manufacturer ?? null,
      brand: info.brand ?? null,
      model: info.model,
      marketName: info.marketName ?? null,
      socModel: info.socModel ?? null,
      isEmulator: info.isEmulator,
    })
  );
  session.setResult(
    'os',
    evaluateOs({
      osName: info.osName,
      osVersion: info.osVersion,
      sdkInt: info.sdkInt ?? null,
      securityPatch: info.securityPatch ?? null,
      buildType: info.buildType ?? null,
      buildTags: info.buildTags ?? null,
      now: new Date(),
    })
  );
  session.setResult('storage', evaluateStorage({ totalBytes: info.totalStorageBytes ?? null, freeBytes: info.freeStorageBytes ?? null }));

  const display = await d.getDisplayInfo();
  const xdpi = display.xdpi ?? null;
  const ydpi = display.ydpi ?? null;
  const diagonal = xdpi && ydpi ? Math.hypot(display.widthPx / xdpi, display.heightPx / ydpi) : null;
  session.setResult(
    'display_spec',
    evaluateDisplaySpec({
      widthPx: display.widthPx,
      heightPx: display.heightPx,
      densityDpi: display.densityDpi ?? null,
      refreshRateHz: display.refreshRateHz ?? null,
      supportedRefreshRatesHz: display.supportedRefreshRatesHz ?? [],
      hdrTypes: display.hdrTypes ?? [],
      diagonalInches: diagonal,
      foldScreen: await currentFoldScreen(session),
    })
  );

  const battery = await d.getBatteryInfo();
  session.batteryAtStart = battery;
  session.setResult(
    'battery',
    evaluateBattery({
      platform: session.platform,
      levelPercent: battery.levelPercent ?? null,
      health: battery.health ?? null,
      temperatureC: battery.temperatureC ?? null,
      voltageMv: battery.voltageMv ?? null,
      cycleCount: battery.cycleCount ?? null,
      chargeCounterUah: battery.chargeCounterUah ?? null,
      designCapacityMah: battery.designCapacityMah ?? null,
      status: battery.status,
      plugged: battery.plugged,
    })
  );

  const integrity = await d.getIntegritySignals();
  session.setResult(
    'device_integrity',
    evaluateIntegrity({
      emulator: integrity.emulator,
      rootPaths: integrity.rootPaths ?? [],
      testKeys: integrity.testKeys,
      verifiedBootState: integrity.verifiedBootState ?? null,
      bootloaderLocked: integrity.bootloaderLocked ?? null,
      adbEnabled: integrity.adbEnabled ?? null,
      developerOptionsEnabled: integrity.developerOptionsEnabled ?? null,
      hookSignals: integrity.hookSignals ?? [],
    })
  );

  if (session.platform === 'android') {
    const locks = await d.getLockSignals([...LOCK_APP_PACKAGES]);
    const activeAdmins = locks.activeAdmins ?? [];
    const installedLockApps = locks.installedLockApps ?? [];
    session.deviceSecure = locks.deviceSecure ?? null;
    session.setResult(
      'lock_finance',
      evaluateLockFinance({
        supported: locks.supported,
        activeAdmins,
        kioskApps: locks.kioskApps ?? null,
        installedLockApps,
        vendorProps: locks.vendorProps ?? {},
      })
    );
    session.setResult(
      'lock_management',
      evaluateLockManagement({
        supported: locks.supported,
        activeAdmins,
        installedLockApps,
        userRestrictions: locks.userRestrictions ?? {},
        organizationOwned: locks.organizationOwned ?? null,
      })
    );
    session.setResult('lock_sim', evaluateLockSim({ feature: locks.telephony ?? info.features.telephony, simStates: locks.simStates ?? [] }));
  }
}

async function performance(session: InspectionSession): Promise<void> {
  const d = diagnostics();
  const info = session.device ?? (await d.getDeviceInfo());
  const threads = Math.max(1, Math.min(info.processorCount, 12));
  const bench = await d.runCpuBenchmark({ rounds: CPU_WORKLOAD.rounds, seed: CPU_WORKLOAD.seed, threads });
  const freqs = (info.cpuMaxFreqKHz ?? []).filter((f): f is number => f != null);
  session.setResult(
    'cpu',
    evaluateCpu({
      processorCount: info.processorCount,
      cpuAbis: info.cpuAbis ?? [],
      socModel: info.socModel ?? null,
      maxFreqMHz: freqs.length ? Math.round(Math.max(...freqs) / 1000) : null,
      checksums: bench.checksums ?? null,
      expectedChecksum: CPU_WORKLOAD.expectedChecksum,
      error: bench.error ?? null,
    })
  );
  session.setResult(
    'cpu_benchmark',
    evaluateCpuBenchmark({
      singleThreadMs: bench.singleThreadMs ?? null,
      multiThreadMs: bench.multiThreadMs ?? null,
      threads: bench.threads,
      rounds: bench.rounds,
      error: bench.error ?? null,
    })
  );

  const memory = await d.runMemoryTest({ bytes: 64 * 1024 * 1024 });
  session.setResult(
    'memory',
    evaluateMemory({
      totalBytes: info.totalMemoryBytes,
      availableBytes: info.availableMemoryBytes ?? null,
      testedBytes: memory.error ? null : memory.bytes,
      mismatches: memory.error ? null : memory.mismatches,
      error: memory.error ?? null,
    })
  );

  const storage = await d.runStorageTest({ bytes: 32 * 1024 * 1024 });
  session.setResult(
    'storage_read_write',
    evaluateStorageReadWrite({
      bytes: storage.bytes,
      writeMs: storage.writeMs,
      readMs: storage.readMs,
      match: storage.match,
      error: storage.error ?? null,
    })
  );
}

async function network(session: InspectionSession): Promise<void> {
  const d = diagnostics();
  const state = await d.getNetworkState();
  const ping = (transport: 'wifi' | 'cellular', timeoutMs: number): Promise<PingResult | null> =>
    d.pingOverTransport({ transport, url: PING_URL, timeoutMs }).catch(() => null);
  const cellularUsable = state.cellular.feature && state.cellular.simState === 'ready';
  const [wifiPing, cellularPing] = await Promise.all([
    state.wifi.connected ? ping('wifi', 6000) : Promise.resolve(null),
    cellularUsable ? ping('cellular', 9000) : Promise.resolve(null),
  ]);
  const scan = state.wifi.enabled !== false ? await d.scanWifi({ timeoutMs: 5000 }).catch(() => null) : null;
  session.setResult(
    'wifi',
    evaluateWifi({
      feature: state.wifi.feature,
      enabled: state.wifi.enabled ?? null,
      connected: state.wifi.connected,
      pingOk: wifiPing?.ok ?? null,
      latencyMs: wifiPing?.latencyMs ?? null,
      rssiDbm: state.wifi.rssiDbm ?? null,
      linkSpeedMbps: state.wifi.linkSpeedMbps ?? null,
      accessPoints: scan?.accessPointCount ?? null,
    })
  );
  session.setResult(
    'mobile_network',
    evaluateMobileNetwork({
      feature: state.cellular.feature,
      simState: state.cellular.simState,
      activeSimCount: state.cellular.activeSimCount ?? null,
      signalLevel: state.cellular.signalLevel ?? null,
      signalDbm: state.cellular.signalDbm ?? null,
      operatorPresent: state.cellular.operatorPresent,
      pingOk: cellularPing?.ok ?? null,
      latencyMs: cellularPing?.latencyMs ?? null,
    })
  );
}

async function bluetooth(session: InspectionSession): Promise<void> {
  const scan = await diagnostics().scanBluetooth({ durationMs: 5000 });
  session.setResult(
    'bluetooth',
    evaluateBluetooth({
      feature: scan.feature,
      enabled: scan.enabled ?? null,
      scanned: scan.scanned,
      deviceCount: scan.deviceCount,
      strongestRssiDbm: scan.strongestRssiDbm ?? null,
      error: scan.error ?? null,
    })
  );
}

async function gnss(session: InspectionSession): Promise<void> {
  const result = await diagnostics().sampleGnss({ durationMs: GNSS_DURATION_MS });
  const samples = result.samples ?? [];
  if (result.error === 'permission_denied' && samples.length === 0 && !result.feature) {
    session.setResult('location', notTested('AUTOMATIC', 'permission_denied'));
    return;
  }
  session.setResult(
    'location',
    evaluateLocation({
      feature: result.feature,
      providerEnabled: result.providerEnabled,
      satelliteDataAvailable: result.satelliteDataAvailable,
      maxVisible: Math.max(0, ...samples.map((s) => s.visible)),
      maxUsed: Math.max(0, ...samples.map((s) => s.usedInFix)),
      bestCn0: samples.length ? Math.max(0, ...samples.map((s) => s.cn0[0] ?? 0)) : null,
      firstFixMs: result.firstFixMs ?? null,
      bestAccuracyM: result.bestAccuracyM ?? null,
      constellations: result.constellations ?? [],
      error: result.error ?? null,
    })
  );
}
