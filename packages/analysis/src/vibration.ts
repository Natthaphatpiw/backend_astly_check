import { mean, median, powerToDb, round } from './dsp';

export type VibrationInput = {
  /** Mono float PCM recorded during the pattern, or null when the microphone was unavailable. */
  audio: Float32Array | null;
  audioSampleRate: number | null;
  /** Float32 records of [tMs, x, y, z], times relative to the start of the recording. */
  accel: Float32Array | null;
  /** Alternating off/on durations in ms, starting with off. */
  pattern: number[];
  /** When the pattern started, ms from the start of the recording. */
  patternStartMs: number;
};

export type VibrationAnalysis = {
  /** Energy in the "on" windows over the "off" windows, dB. Null without that recording. */
  audioRatioDb: number | null;
  accelRatioDb: number | null;
  /** On windows whose energy stood clearly above the off windows. */
  pulsesHeardByAudio: number | null;
  pulsesFeltByAccel: number | null;
  pulses: number;
  accelRateHz: number | null;
};

type Window = { start: number; end: number; on: boolean };

/** On and off windows in ms, trimmed at the edges for motor spin-up and latency. */
export function patternWindows(pattern: number[], startMs: number, marginMs = 60): Window[] {
  const windows: Window[] = [{ start: 100, end: startMs - 20, on: false }];
  let t = startMs;
  pattern.forEach((duration, index) => {
    const on = index % 2 === 1;
    if (duration > 2 * marginMs) windows.push({ start: t + marginMs, end: t + duration - marginMs, on });
    t += duration;
  });
  windows.push({ start: t + 120, end: t + 400, on: false });
  return windows.filter((w) => w.end > w.start);
}

/** Mean power of a high-passed signal in each window. `at(i)` is the time of sample i in ms. */
function windowPowers(values: Float32Array, at: (i: number) => number, windows: Window[], highPassMs: number): number[] {
  // High-pass by subtracting a moving average over highPassMs; keeps the buzz, drops gravity and rumble.
  const n = values.length;
  const powers = windows.map(() => ({ sum: 0, count: 0 }));
  if (n === 0) return powers.map(() => 0);
  const span = Math.max(1, Math.round(highPassMs / Math.max(1e-6, (at(n - 1) - at(0)) / Math.max(1, n - 1))));
  // Ring buffer: Array.shift is linear in Hermes and would make this quadratic.
  const ring = new Float64Array(span);
  let running = 0;
  let filled = 0;
  for (let i = 0; i < n; i++) {
    const slot = i % span;
    if (filled === span) running -= ring[slot];
    else filled++;
    ring[slot] = values[i];
    running += values[i];
    const hp = values[i] - running / filled;
    const t = at(i);
    for (let w = 0; w < windows.length; w++) {
      if (t >= windows[w].start && t < windows[w].end) {
        powers[w].sum += hp * hp;
        powers[w].count++;
      }
    }
  }
  return powers.map((p) => (p.count > 0 ? p.sum / p.count : 0));
}

function summarize(powers: number[], windows: Window[]): { ratioDb: number; pulses: number } {
  const on = powers.filter((_, i) => windows[i].on);
  const off = powers.filter((_, i) => !windows[i].on && powers[i] > 0);
  const offLevel = median(off.length ? off : [1e-12]);
  const ratioDb = powerToDb(mean(on.length ? on : [0])) - powerToDb(offLevel);
  const pulses = on.filter((p) => powerToDb(p) - powerToDb(offLevel) >= 6).length;
  return { ratioDb: round(ratioDb, 1), pulses };
}

/** Compares the "on" and "off" parts of the pattern in the microphone and accelerometer recordings. */
export function analyzeVibration(input: VibrationInput): VibrationAnalysis {
  const windows = patternWindows(input.pattern, input.patternStartMs);
  const pulses = windows.filter((w) => w.on).length;

  let audioRatioDb: number | null = null;
  let pulsesHeardByAudio: number | null = null;
  if (input.audio != null && input.audioSampleRate != null && input.audio.length > 0) {
    const rate = input.audioSampleRate;
    const powers = windowPowers(input.audio, (i) => (i * 1000) / rate, windows, 5);
    const s = summarize(powers, windows);
    audioRatioDb = s.ratioDb;
    pulsesHeardByAudio = s.pulses;
  }

  let accelRatioDb: number | null = null;
  let pulsesFeltByAccel: number | null = null;
  let accelRateHz: number | null = null;
  if (input.accel != null && input.accel.length >= 16) {
    const count = Math.floor(input.accel.length / 4);
    const magnitude = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const x = input.accel[i * 4 + 1];
      const y = input.accel[i * 4 + 2];
      const z = input.accel[i * 4 + 3];
      magnitude[i] = Math.sqrt(x * x + y * y + z * z);
    }
    const at = (i: number) => input.accel![i * 4];
    const duration = at(count - 1) - at(0);
    accelRateHz = duration > 0 ? round(((count - 1) * 1000) / duration, 0) : null;
    const powers = windowPowers(magnitude, at, windows, 40);
    const s = summarize(powers, windows);
    accelRatioDb = s.ratioDb;
    pulsesFeltByAccel = s.pulses;
  }

  return { audioRatioDb, accelRatioDb, pulsesHeardByAudio, pulsesFeltByAccel, pulses, accelRateHz };
}
