import {
  analyzeLoopback,
  analyzeTorch,
  analyzeVibration,
  beeps,
  levelProfile,
  restStats,
  speakerSignal,
  type LoopbackAnalysis,
} from '@astly/analysis';
import {
  evaluateEarpiece,
  evaluateFlashlight,
  evaluateMicrophones,
  evaluateSpeaker,
  evaluateVibration,
  needsSpeakerFallback,
  type ChallengeOutcome,
  type ChannelMeasurement,
} from '@astly/shared';

import { diagnostics, fromFloat32, toFloat32, type SensorKind } from '../../modules/astly-diagnostics';
import type { InspectionSession } from './session';

const RATE = 48_000;
/** Three 300 ms pulses with 250 ms gaps, starting at once. */
export const VIBRATION_PATTERN = [0, 300, 250, 300, 250, 300];

export type TableItem = 'sensors' | 'speaker' | 'earpiece' | 'vibration' | 'flashlight' | 'analysis';
export type Fallback = 'speaker' | 'earpiece' | 'microphone' | 'vibration' | 'flashlight';

type SpeakerInput = Parameters<typeof evaluateSpeaker>[0];
type EarpieceInput = Parameters<typeof evaluateEarpiece>[0];
type MicInput = Parameters<typeof evaluateMicrophones>[0];
type VibrationInput = Parameters<typeof evaluateVibration>[0];
type FlashlightInput = Parameters<typeof evaluateFlashlight>[0];

function toMeasurements(analysis: LoopbackAnalysis | null): ChannelMeasurement[] | null {
  return analysis ? analysis.channels.map((c) => ({ ...c })) : null;
}

/** Lets the UI repaint between heavy steps; analysis blocks the JS thread for a while. */
const yieldToUi = () => new Promise((resolve) => setTimeout(resolve, 30));

/** Runs one item; an exception is logged and turned into `fallback` so the next item still runs. */
async function attempt<T>(label: string, work: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await work();
  } catch (error) {
    console.warn(`[inspection] ${label} failed`, error);
    return fallback;
  }
}

/**
 * Phase 1 with the phone lying face up and untouched: sensors at rest, speaker and microphones,
 * earpiece, vibration and flashlight, one after another so they do not disturb each other.
 */
export async function runTableTests(
  session: InspectionSession,
  permissions: { microphone: boolean; camera: boolean },
  onItem: (item: TableItem, state: 'running' | 'done') => void
): Promise<Fallback[]> {
  const d = diagnostics();
  const routing = await d.getAudioRouting();
  session.audio = routing;

  // Sensors at rest, 2 seconds.
  onItem('sensors', 'running');
  const restKinds = (['accelerometer', 'gyroscope', 'magnetometer', 'barometer'] as SensorKind[]).filter((k) => session.hasSensor(k));
  if (restKinds.length) {
    const recordings = await attempt('sensors at rest', () => d.recordSensors({ kinds: restKinds, durationMs: 2000, rateHz: 100 }), []);
    for (const r of recordings) {
      session.rest[r.kind] = restStats({ samples: toFloat32(r.samples), valuesPerSample: r.valuesPerSample });
    }
  }
  onItem('sensors', 'done');

  // Speaker, recorded by every microphone the platform exposes.
  onItem('speaker', 'running');
  const signal = fromFloat32(speakerSignal(RATE));
  let speakerAnalysis: LoopbackAnalysis | null = null;
  let speakerError: string | null = permissions.microphone ? null : 'permission_denied';
  if (permissions.microphone && routing.hasSpeaker && !routing.externalAudioConnected) {
    const capture = await attempt(
      'speaker',
      () =>
        d.runAudioCapture(
          { output: 'speaker', sampleRate: RATE, channels: 2, inputSource: 'unprocessed', preRollMs: 500, postRollMs: 400, gain: 0.9 },
          signal
        ),
      { error: 'failed' } as Awaited<ReturnType<typeof d.runAudioCapture>>
    );
    speakerError = capture.error ?? null;
    if (!capture.error) {
      await yieldToUi();
      speakerAnalysis = analyzeLoopback({
        pcm: toFloat32(capture.pcm),
        sampleRate: capture.sampleRate,
        channels: capture.channels,
        playbackStartFrame: capture.playbackStartFrame ?? null,
      });
    }
  }
  // Second listen for the microphones. The first recording is unprocessed, which many phones
  // deliver as one microphone copied to both channels (Galaxy Z Fold4 and vivo V2514 both did).
  // The camcorder source is the one tuned for stereo video and usually feeds a different
  // microphone to each channel. Played quieter: only the levels are compared.
  let micAnalysis: LoopbackAnalysis | null = null;
  let micSource: string | null = null;
  if (speakerAnalysis && speakerAnalysis.channelsIdentical) {
    const capture = await attempt(
      'microphones',
      () =>
        d.runAudioCapture(
          { output: 'speaker', sampleRate: RATE, channels: 2, inputSource: 'camcorder', preRollMs: 400, postRollMs: 300, gain: 0.35 },
          signal
        ),
      { error: 'failed' } as Awaited<ReturnType<typeof d.runAudioCapture>>
    );
    if (!capture.error && capture.channels === 2) {
      await yieldToUi();
      const analysis = analyzeLoopback({
        pcm: toFloat32(capture.pcm),
        sampleRate: capture.sampleRate,
        channels: capture.channels,
        playbackStartFrame: capture.playbackStartFrame ?? null,
      });
      if (!analysis.channelsIdentical) {
        micAnalysis = analysis;
        micSource = capture.inputSourceUsed ?? 'camcorder';
      }
    }
  }
  onItem('speaker', 'done');

  // Earpiece.
  onItem('earpiece', 'running');
  let earpieceAnalysis: LoopbackAnalysis | null = null;
  let earpieceError: string | null = permissions.microphone ? null : 'permission_denied';
  if (permissions.microphone && routing.hasEarpiece && !routing.externalAudioConnected) {
    const capture = await attempt(
      'earpiece',
      () =>
        d.runAudioCapture(
          { output: 'earpiece', sampleRate: RATE, channels: 2, inputSource: 'unprocessed', preRollMs: 500, postRollMs: 400, gain: 1 },
          signal
        ),
      { error: 'failed' } as Awaited<ReturnType<typeof d.runAudioCapture>>
    );
    earpieceError = capture.error ?? null;
    if (!capture.error) {
      await yieldToUi();
      earpieceAnalysis = analyzeLoopback({
        pcm: toFloat32(capture.pcm),
        sampleRate: capture.sampleRate,
        channels: capture.channels,
        playbackStartFrame: capture.playbackStartFrame ?? null,
      });
    }
  }
  onItem('earpiece', 'done');

  // Vibration, heard by the microphone and felt by the accelerometer.
  onItem('vibration', 'running');
  const vibrator = session.vibrator ?? (await d.getVibratorInfo());
  let vibrationInput: VibrationInput;
  if (vibrator.hasVibrator) {
    const capture = await attempt(
      'vibration',
      () =>
        d.runVibrationCapture({
          pattern: VIBRATION_PATTERN,
          recordAudio: permissions.microphone,
          recordAccelerometer: session.hasSensor('accelerometer'),
          sampleRate: RATE,
        }),
      { hasVibrator: true, patternStartMs: null, audioSampleRate: null, audioPcm: null, accelSamples: null, error: 'failed' }
    );
    await yieldToUi();
    const v = analyzeVibration({
      audio: capture.audioPcm ? toFloat32(capture.audioPcm) : null,
      audioSampleRate: capture.audioSampleRate ?? null,
      accel: capture.accelSamples ? toFloat32(capture.accelSamples) : null,
      pattern: VIBRATION_PATTERN,
      patternStartMs: capture.patternStartMs ?? 400,
    });
    vibrationInput = {
      hasVibrator: true,
      audioRatioDb: v.audioRatioDb,
      accelRatioDb: v.accelRatioDb,
      pulsesHeard: v.pulsesHeardByAudio,
      pulsesFelt: v.pulsesFeltByAccel,
      pulses: v.pulses,
      error: capture.error ?? null,
      challenge: null,
    };
  } else {
    vibrationInput = { hasVibrator: false, audioRatioDb: null, accelRatioDb: null, pulsesHeard: null, pulsesFelt: null, pulses: 3, error: null, challenge: null };
  }
  onItem('vibration', 'done');

  // Flashlight against the table.
  onItem('flashlight', 'running');
  let flashlightInput: FlashlightInput;
  if (permissions.camera) {
    const torch = await attempt('flashlight', () => d.runTorchCapture({ framesPerPhase: 5, phases: ['off', 'on', 'off', 'on', 'off'] }), {
      cameraId: null,
      flashAvailable: true,
      exposureLocked: false,
      frames: [],
      error: 'failed',
    });
    const t = torch.frames?.length ? analyzeTorch(torch.frames) : null;
    flashlightInput = {
      flashAvailable: torch.flashAvailable,
      meanOff: t?.meanOff ?? null,
      meanOn: t?.meanOn ?? null,
      deltaLuma: t?.deltaLuma ?? null,
      ratio: t?.ratio ?? null,
      exposureLocked: torch.exposureLocked,
      error: torch.error ?? null,
      userSawLight: null,
    };
  } else {
    flashlightInput = { flashAvailable: true, meanOff: null, meanOn: null, deltaLuma: null, ratio: null, exposureLocked: false, error: 'permission_denied', userSawLight: null };
  }
  onItem('flashlight', 'done');

  onItem('analysis', 'running');
  const speakerInput: SpeakerInput = {
    hasSpeaker: routing.hasSpeaker,
    externalAudioConnected: routing.externalAudioConnected,
    channels: toMeasurements(speakerAnalysis),
    error: speakerError,
    challenge: null,
  };
  const speaker = evaluateSpeaker(speakerInput);
  const speakerDetected = speaker.status === 'PASS' || speaker.status === 'WARNING';
  const micInput: MicInput = {
    channels: toMeasurements(micAnalysis ?? speakerAnalysis),
    channelsIdentical: micAnalysis ? false : (speakerAnalysis?.channelsIdentical ?? true),
    speakerDetected,
    error: speakerError,
    speechDeltaDb: null,
    source: micSource,
  };
  const earpieceInput: EarpieceInput = {
    hasEarpiece: routing.hasEarpiece,
    channels: toMeasurements(earpieceAnalysis),
    error: earpieceError,
    challenge: null,
  };
  session.inputs = { speaker: speakerInput, microphone: micInput, earpiece: earpieceInput, vibration: vibrationInput, flashlight: flashlightInput };

  session.setResult('speaker', speaker);
  const mic = evaluateMicrophones(micInput);
  session.setResult('microphone', mic);
  const earpiece = evaluateEarpiece(earpieceInput);
  session.setResult('earpiece', earpiece);
  const vibration = evaluateVibration(vibrationInput);
  session.setResult('vibration', vibration);
  const flashlight = evaluateFlashlight(flashlightInput);
  session.setResult('flashlight', flashlight);
  onItem('analysis', 'done');

  // Listening fallbacks need no microphone, so they also cover a declined microphone permission.
  const fallbacks: Fallback[] = [];
  const speakerReachable = routing.hasSpeaker && !routing.externalAudioConnected;
  if (speakerReachable && (needsSpeakerFallback(speaker) || speakerError === 'permission_denied')) fallbacks.push('speaker');
  if (earpiece.status === 'INCONCLUSIVE' && routing.hasEarpiece && !routing.externalAudioConnected) fallbacks.push('earpiece');
  if (permissions.microphone && mic.status === 'INCONCLUSIVE') fallbacks.push('microphone');
  if (vibration.status === 'INCONCLUSIVE') fallbacks.push('vibration');
  if (flashlight.status === 'INCONCLUSIVE' && permissions.camera) fallbacks.push('flashlight');
  return fallbacks;
}

/** Plays `count` beeps through the speaker or the earpiece. */
export async function playBeeps(output: 'speaker' | 'earpiece', count: number): Promise<void> {
  await diagnostics().playSignal({ output, sampleRate: RATE, gain: 1 }, fromFloat32(beeps(RATE, count)));
}

export async function vibrateCount(count: number): Promise<void> {
  const pattern: number[] = [0];
  for (let i = 0; i < count; i++) pattern.push(350, i < count - 1 ? 450 : 0);
  await diagnostics().vibrate(pattern);
}

export function applyCountChallenge(session: InspectionSession, target: 'speaker' | 'earpiece' | 'vibration', outcome: NonNullable<ChallengeOutcome>): void {
  if (target === 'speaker') {
    const input = session.inputs.speaker as SpeakerInput;
    const result = evaluateSpeaker({ ...input, challenge: outcome });
    session.setResult('speaker', result);
    // The user heard the speaker: if the microphones heard nothing, they are the suspects now.
    const mic = session.inputs.microphone as MicInput;
    if (outcome.correct && mic && !mic.speakerDetected) {
      session.inputs.microphone = { ...mic, speakerDetected: true };
      session.setResult('microphone', evaluateMicrophones(session.inputs.microphone as MicInput));
    }
  } else if (target === 'earpiece') {
    session.setResult('earpiece', evaluateEarpiece({ ...(session.inputs.earpiece as EarpieceInput), challenge: outcome }));
  } else {
    session.setResult('vibration', evaluateVibration({ ...(session.inputs.vibration as VibrationInput), challenge: outcome }));
  }
}

/** Records the user speaking and returns how far each microphone rose above the background. */
export async function measureSpeech(): Promise<{ deltas: number[] } | { error: string }> {
  const capture = await diagnostics().runAudioCapture(
    { output: 'none', sampleRate: RATE, channels: 2, inputSource: 'unprocessed', preRollMs: 0, postRollMs: 4000, gain: 0 },
    new Uint8Array(0)
  );
  if (capture.error) return { error: capture.error };
  const pcm = toFloat32(capture.pcm);
  const profile = levelProfile(pcm, capture.sampleRate, capture.channels);
  const identical = capture.channels < 2 || analyzeLoopbackIdentical(pcm, capture.channels);
  const used = identical ? profile.slice(0, 1) : profile;
  return { deltas: used.map((p) => p.peakDbfs - p.floorDbfs) };
}

function analyzeLoopbackIdentical(pcm: Float32Array, channels: number): boolean {
  for (let i = 0; i + 1 < pcm.length; i += channels) {
    if (Math.abs(pcm[i] - pcm[i + 1]) > 1e-6) return false;
  }
  return true;
}

export function applySpeechTest(session: InspectionSession, deltas: number[]): void {
  const input = session.inputs.microphone as MicInput;
  session.inputs.microphone = { ...input, speechDeltaDb: deltas };
  session.setResult('microphone', evaluateMicrophones(session.inputs.microphone as MicInput));
}

/** Keeps the torch on for about 3 seconds while the user looks at it. */
export async function flashTorchForUser(): Promise<void> {
  await diagnostics().runTorchCapture({ framesPerPhase: 15, phases: ['on'] });
}

export function applyTorchAnswer(session: InspectionSession, sawLight: boolean): void {
  session.setResult('flashlight', evaluateFlashlight({ ...(session.inputs.flashlight as FlashlightInput), userSawLight: sawLight }));
}
