/**
 * Test signals. The same functions build what the speaker plays (at the device rate) and the
 * reference the recording is correlated with (at the analysis rate), so both describe the same
 * continuous signal.
 */

/** Analysis runs at this rate: enough for a sweep to 7 kHz, small enough for Hermes. */
export const ANALYSIS_RATE = 16_000;

export const SPEAKER_SIGNAL = {
  sweepStartHz: 200,
  sweepEndHz: 7_000,
  sweepSeconds: 1.0,
  gapSeconds: 0.15,
  toneHz: 1_000,
  toneSeconds: 0.4,
  amplitude: 0.5,
  fadeSeconds: 0.01,
} as const;

export type SpeakerSignalSpec = typeof SPEAKER_SIGNAL;

function applyFade(x: Float32Array, rate: number, seconds: number): void {
  const n = Math.min(Math.floor(rate * seconds), Math.floor(x.length / 2));
  for (let i = 0; i < n; i++) {
    const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / n);
    x[i] *= g;
    x[x.length - 1 - i] *= g;
  }
}

/** Exponential sine sweep (Farina). Time maps to frequency logarithmically. */
export function logSweep(rate: number, spec: SpeakerSignalSpec = SPEAKER_SIGNAL): Float32Array {
  const n = Math.round(rate * spec.sweepSeconds);
  const out = new Float32Array(n);
  const k = Math.log(spec.sweepEndHz / spec.sweepStartHz);
  const scale = (2 * Math.PI * spec.sweepStartHz * spec.sweepSeconds) / k;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    out[i] = spec.amplitude * Math.sin(scale * (Math.exp((t * k) / spec.sweepSeconds) - 1));
  }
  applyFade(out, rate, spec.fadeSeconds);
  return out;
}

export function tone(rate: number, hz: number, seconds: number, amplitude: number, fadeSeconds = 0.01): Float32Array {
  const n = Math.round(rate * seconds);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = amplitude * Math.sin((2 * Math.PI * hz * i) / rate);
  applyFade(out, rate, fadeSeconds);
  return out;
}

/** Sweep, gap, then a pure tone for the distortion measurement. */
export function speakerSignal(rate: number, spec: SpeakerSignalSpec = SPEAKER_SIGNAL): Float32Array {
  const sweep = logSweep(rate, spec);
  const gap = Math.round(rate * spec.gapSeconds);
  const t = tone(rate, spec.toneHz, spec.toneSeconds, spec.amplitude, spec.fadeSeconds);
  const out = new Float32Array(sweep.length + gap + t.length);
  out.set(sweep, 0);
  out.set(t, sweep.length + gap);
  return out;
}

/** Where a frequency of the sweep occurs, in seconds from the sweep start. */
export function sweepTimeOf(hz: number, spec: SpeakerSignalSpec = SPEAKER_SIGNAL): number {
  return (spec.sweepSeconds * Math.log(hz / spec.sweepStartHz)) / Math.log(spec.sweepEndHz / spec.sweepStartHz);
}

/** `count` beeps for the listen-and-count fallback. */
export function beeps(rate: number, count: number, hz = 1_000, onSeconds = 0.18, offSeconds = 0.42, amplitude = 0.6): Float32Array {
  const beep = tone(rate, hz, onSeconds, amplitude, 0.01);
  const period = beep.length + Math.round(rate * offSeconds);
  const out = new Float32Array(period * count);
  for (let i = 0; i < count; i++) out.set(beep, i * period);
  return out;
}
