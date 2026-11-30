import {
  correlate,
  deinterleave,
  fft,
  median,
  nextPow2,
  powerToDb,
  referenceSpectrum,
  resample,
  rms,
  round,
  toDb,
  type ReferenceSpectrum,
} from './dsp';
import { ANALYSIS_RATE, logSweep, SPEAKER_SIGNAL, sweepTimeOf, type SpeakerSignalSpec } from './signals';

/** Frequency bands of the sweep reported separately, in Hz. */
export const SPEAKER_BANDS: readonly (readonly [number, number])[] = [
  [200, 500],
  [500, 1_000],
  [1_000, 2_000],
  [2_000, 4_000],
  [4_000, 7_000],
];

/** What one microphone channel heard during a loopback capture. Raw measurements only. */
export type ChannelAnalysis = {
  channel: number;
  /** Background level before playback, dBFS. */
  noiseDbfs: number;
  /** Level of the recorded sweep, dBFS. */
  sweepDbfs: number;
  snrDb: number;
  /** Normalised correlation with the reference sweep at the best lag, 0-1. */
  correlation: number;
  /** Correlation peak over the median correlation magnitude. */
  peakToMedian: number;
  /** Delay between starting playback and the sweep arriving at this microphone. */
  latencyMs: number;
  /** Per band of SPEAKER_BANDS: sweep level in that band over the background level, dB. */
  bandSnrDb: number[];
  /** Total harmonic distortion of the tone, percent (harmonics 2-5). */
  thdPercent: number;
  /** The tone over the spectral floor next to it, dB. */
  toneSnrDb: number;
  /** Share of samples at or near full scale during playback. */
  clippedFraction: number;
};

export type LoopbackAnalysis = {
  channels: ChannelAnalysis[];
  /** True when the platform returned the same signal on every channel (one microphone). */
  channelsIdentical: boolean;
};

export type LoopbackInput = {
  pcm: Float32Array;
  sampleRate: number;
  channels: number;
  /** Frame (at sampleRate) where playback was started. */
  playbackStartFrame: number | null;
};

let cachedReference: { key: string; spectrum: ReferenceSpectrum } | null = null;

function sweepReference(spec: SpeakerSignalSpec, size: number): ReferenceSpectrum {
  const key = `${JSON.stringify(spec)}:${size}`;
  if (cachedReference?.key !== key) {
    cachedReference = { key, spectrum: referenceSpectrum(logSweep(ANALYSIS_RATE, spec), size) };
  }
  return cachedReference.spectrum;
}

function channelsIdentical(pcm: Float32Array, channels: number): boolean {
  if (channels < 2) return true;
  const frames = Math.floor(pcm.length / channels);
  let maxDiff = 0;
  let maxAbs = 0;
  for (let i = 0; i < frames; i++) {
    const a = pcm[i * channels];
    const b = pcm[i * channels + 1];
    maxDiff = Math.max(maxDiff, Math.abs(a - b));
    maxAbs = Math.max(maxAbs, Math.abs(a));
  }
  return maxDiff <= Math.max(1e-6, maxAbs * 1e-4);
}

/** Distortion of a pure tone from a Hann-windowed FFT of `segment` at ANALYSIS_RATE. */
export function toneDistortion(segment: Float32Array, toneHz: number): { thdPercent: number; toneSnrDb: number } {
  const size = Math.max(256, Math.min(8192, nextPow2(segment.length)));
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const count = Math.min(size, segment.length);
  for (let i = 0; i < count; i++) {
    re[i] = segment[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (count - 1)));
  }
  fft(re, im);
  const binHz = ANALYSIS_RATE / size;
  const power = (hz: number) => {
    const center = Math.round(hz / binHz);
    let p = 0;
    for (let b = center - 3; b <= center + 3; b++) {
      if (b > 0 && b < size / 2) p += re[b] * re[b] + im[b] * im[b];
    }
    return p;
  };
  const fundamental = power(toneHz);
  let harmonics = 0;
  for (let h = 2; h <= 5; h++) {
    if (toneHz * h < ANALYSIS_RATE / 2 - 50) harmonics += power(toneHz * h);
  }
  // Floor: median bin power away from the tone and its harmonics, scaled to a 7-bin sum.
  const floorBins: number[] = [];
  for (let b = 5; b < size / 2; b++) {
    const hz = b * binHz;
    let nearHarmonic = false;
    for (let h = 1; h <= 6; h++) if (Math.abs(hz - toneHz * h) < 8 * binHz) nearHarmonic = true;
    if (!nearHarmonic) floorBins.push(re[b] * re[b] + im[b] * im[b]);
  }
  const floor = median(floorBins) * 7;
  return {
    thdPercent: fundamental > 0 ? (Math.sqrt(harmonics) / Math.sqrt(fundamental)) * 100 : 100,
    toneSnrDb: powerToDb(fundamental) - powerToDb(floor),
  };
}

/**
 * Analyses a capture made while `speakerSignal` played: finds the sweep in each channel,
 * measures the background before playback, the level per band, and the tone's distortion.
 */
export function analyzeLoopback(input: LoopbackInput, spec: SpeakerSignalSpec = SPEAKER_SIGNAL): LoopbackAnalysis {
  const { pcm, sampleRate, channels } = input;
  const startFrame = input.playbackStartFrame ?? Math.round(sampleRate * 0.3);
  const ratio = sampleRate / ANALYSIS_RATE;
  const start = Math.max(0, Math.round(startFrame / ratio));
  const sweepLength = Math.round(ANALYSIS_RATE * spec.sweepSeconds);
  // Output latency on phones is below 400 ms; search 600 ms after the start of playback.
  const window = sweepLength + Math.round(ANALYSIS_RATE * 0.6);
  const reference = sweepReference(spec, nextPow2(window));
  const referenceNorm = Math.sqrt(reference.energy);

  const result: ChannelAnalysis[] = [];
  for (let c = 0; c < Math.max(1, channels); c++) {
    const raw = deinterleave(pcm, channels, c);
    const x = resample(raw, sampleRate, ANALYSIS_RATE);

    // Background: from 100 ms into the recording until 20 ms before playback.
    const noiseStart = Math.round(ANALYSIS_RATE * 0.1);
    const noiseEnd = Math.max(noiseStart + 1, start - Math.round(ANALYSIS_RATE * 0.02));
    const noise = rms(x, noiseStart, noiseEnd);

    const segment = x.subarray(start, Math.min(x.length, start + window));
    const r = correlate(segment, reference);
    let best = 0;
    let bestLag = 0;
    const magnitudes = new Float64Array(r.length);
    for (let k = 0; k < r.length; k++) {
      magnitudes[k] = Math.abs(r[k]);
      if (magnitudes[k] > best) {
        best = magnitudes[k];
        bestLag = k;
      }
    }
    const aligned = start + bestLag;
    const sweepRms = rms(x, aligned, aligned + sweepLength);
    const segmentNorm = sweepRms * Math.sqrt(sweepLength);
    const correlation = segmentNorm > 0 && referenceNorm > 0 ? best / (segmentNorm * referenceNorm) : 0;
    const medianMagnitude = median(magnitudes);

    const bandSnrDb = SPEAKER_BANDS.map(([lo, hi]) => {
      const a = aligned + Math.round(ANALYSIS_RATE * sweepTimeOf(lo, spec));
      const b = aligned + Math.round(ANALYSIS_RATE * sweepTimeOf(Math.min(hi, spec.sweepEndHz), spec));
      return round(toDb(rms(x, a, b)) - toDb(noise), 1);
    });

    // Middle of the tone, away from its fades and from the room's echo of the sweep.
    const toneStart = aligned + sweepLength + Math.round(ANALYSIS_RATE * (spec.gapSeconds + 0.08));
    const toneLength = Math.round(ANALYSIS_RATE * Math.min(0.25, spec.toneSeconds - 0.12));
    const toneSegment = x.subarray(Math.min(toneStart, x.length), Math.min(x.length, toneStart + toneLength));
    const distortion = toneSegment.length > 256 ? toneDistortion(toneSegment, spec.toneHz) : { thdPercent: 100, toneSnrDb: 0 };

    // Clipping on the raw channel over the whole playback.
    const playFrom = Math.round(startFrame);
    const playTo = Math.min(raw.length, playFrom + Math.round(sampleRate * (spec.sweepSeconds + spec.gapSeconds + spec.toneSeconds + 0.6)));
    let clipped = 0;
    for (let i = playFrom; i < playTo; i++) if (Math.abs(raw[i]) >= 0.98) clipped++;

    result.push({
      channel: c,
      noiseDbfs: round(toDb(noise), 1),
      sweepDbfs: round(toDb(sweepRms), 1),
      snrDb: round(toDb(sweepRms) - toDb(noise), 1),
      correlation: round(correlation, 3),
      peakToMedian: round(medianMagnitude > 0 ? best / medianMagnitude : 0, 1),
      latencyMs: round((bestLag / ANALYSIS_RATE) * 1000, 1),
      bandSnrDb,
      thdPercent: round(distortion.thdPercent, 2),
      toneSnrDb: round(distortion.toneSnrDb, 1),
      clippedFraction: round(playTo > playFrom ? clipped / (playTo - playFrom) : 0, 4),
    });
  }
  return { channels: result, channelsIdentical: channelsIdentical(pcm, channels) };
}

/** Level of a recording without playback: for the noise check and the speak-into-the-mic fallback. */
export function levelProfile(pcm: Float32Array, sampleRate: number, channels: number, frameMs = 50): { channel: number; floorDbfs: number; peakDbfs: number }[] {
  const out: { channel: number; floorDbfs: number; peakDbfs: number }[] = [];
  for (let c = 0; c < Math.max(1, channels); c++) {
    const x = deinterleave(pcm, channels, c);
    const frame = Math.max(1, Math.round((sampleRate * frameMs) / 1000));
    const levels: number[] = [];
    // Skip the first 100 ms, where some devices still ramp up their input gain.
    for (let i = Math.round(sampleRate * 0.1); i + frame <= x.length; i += frame) levels.push(toDb(rms(x, i, i + frame)));
    levels.sort((a, b) => a - b);
    out.push({
      channel: c,
      floorDbfs: round(levels.length ? levels[Math.floor(levels.length * 0.2)] : -120, 1),
      peakDbfs: round(levels.length ? levels[Math.floor(levels.length * 0.95)] : -120, 1),
    });
  }
  return out;
}
