import { describe, expect, it } from 'vitest';

import {
  analyzeFlatField,
  analyzeFlatFieldStack,
  analyzeLoopback,
  analyzeMotion,
  analyzeTorch,
  analyzeVibration,
  correlate,
  equivalentFocalLength,
  fft,
  frameStats,
  ifft,
  levelProfile,
  referenceSpectrum,
  resample,
  restStats,
  speakerSignal,
  tone,
  toneDistortion,
} from './index';

/** Deterministic noise so failures reproduce. */
function noise(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32 - 0.5;
  };
}

/** A capture as the probe returns it: background, then the played signal after a delay. */
function fakeCapture(options: {
  rate?: number;
  gains: number[];
  delayMs?: number;
  noiseLevel?: number;
  clip?: number;
}) {
  const rate = options.rate ?? 48_000;
  const signal = speakerSignal(rate);
  const pre = Math.round(rate * 0.4);
  const delay = Math.round(((options.delayMs ?? 60) * rate) / 1000);
  const frames = pre + signal.length + Math.round(rate * 0.3) + delay;
  const channels = options.gains.length;
  const pcm = new Float32Array(frames * channels);
  const rand = noise(42);
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const j = i - pre - delay;
      let v = (j >= 0 && j < signal.length ? signal[j] * options.gains[c] : 0) + rand() * (options.noiseLevel ?? 0.002);
      if (options.clip != null) v = Math.max(-options.clip, Math.min(options.clip, v));
      pcm[i * channels + c] = v;
    }
  }
  return { pcm, sampleRate: rate, channels, playbackStartFrame: pre };
}

describe('fft', () => {
  it('round-trips through ifft', () => {
    const re = new Float64Array(64).map((_, i) => Math.sin(i) + i / 10);
    const im = new Float64Array(64);
    const original = re.slice();
    fft(re, im);
    ifft(re, im);
    for (let i = 0; i < 64; i++) expect(re[i]).toBeCloseTo(original[i], 9);
  });

  it('finds the lag of a shifted reference', () => {
    const ref = tone(16_000, 700, 0.05, 1);
    const x = new Float32Array(4000);
    x.set(ref, 1234);
    const r = correlate(x, referenceSpectrum(ref, 4096));
    let best = 0;
    for (let k = 1; k < r.length; k++) if (r[k] > r[best]) best = k;
    expect(best).toBe(1234);
  });
});

describe('resample', () => {
  it('keeps a 1 kHz tone when going from 48 kHz to 16 kHz', () => {
    const y = resample(tone(48_000, 1_000, 0.2, 0.5), 48_000, 16_000);
    expect(y.length).toBe(3200);
    const { thdPercent } = toneDistortion(y.subarray(400, 2800), 1_000);
    expect(thdPercent).toBeLessThan(1);
  });
});

describe('analyzeLoopback', () => {
  it('detects a clean speaker on both microphones and measures the delay', () => {
    const result = analyzeLoopback(fakeCapture({ gains: [0.3, 0.1], delayMs: 60 }));
    expect(result.channelsIdentical).toBe(false);
    for (const ch of result.channels) {
      expect(ch.correlation).toBeGreaterThan(0.9);
      expect(ch.latencyMs).toBeGreaterThan(55);
      expect(ch.latencyMs).toBeLessThan(65);
      expect(ch.snrDb).toBeGreaterThan(25);
      expect(ch.thdPercent).toBeLessThan(2);
      expect(ch.bandSnrDb.every((b) => b > 20)).toBe(true);
    }
    expect(result.channels[0].sweepDbfs - result.channels[1].sweepDbfs).toBeCloseTo(9.5, 0);
  });

  it('reports no correlation when nothing was played', () => {
    const result = analyzeLoopback(fakeCapture({ gains: [0], noiseLevel: 0.01 }));
    expect(result.channels[0].correlation).toBeLessThan(0.2);
    expect(result.channels[0].snrDb).toBeLessThan(3);
  });

  it('reports heavy distortion when the signal is clipped', () => {
    const result = analyzeLoopback(fakeCapture({ gains: [1], clip: 0.15 }));
    expect(result.channels[0].thdPercent).toBeGreaterThan(15);
    expect(result.channels[0].correlation).toBeGreaterThan(0.5);
  });

  it('flags a mono signal duplicated into two channels', () => {
    const mono = fakeCapture({ gains: [0.3] });
    const pcm = new Float32Array(mono.pcm.length * 2);
    mono.pcm.forEach((v, i) => {
      pcm[i * 2] = v;
      pcm[i * 2 + 1] = v;
    });
    expect(analyzeLoopback({ ...mono, pcm, channels: 2 }).channelsIdentical).toBe(true);
  });

  it('measures background and peaks without playback', () => {
    const capture = fakeCapture({ gains: [0.5] });
    const [profile] = levelProfile(capture.pcm, capture.sampleRate, 1);
    expect(profile.floorDbfs).toBeLessThan(-50);
    expect(profile.peakDbfs).toBeGreaterThan(-20);
  });
});

describe('analyzeVibration', () => {
  const pattern = [0, 300, 250, 300, 250, 300];
  const start = 400;

  function recordings(vibrating: boolean) {
    const rate = 16_000;
    const audio = new Float32Array(Math.round(rate * 2.4));
    const rand = noise(7);
    const onAt = (tMs: number) => {
      let t = start;
      for (let i = 0; i < pattern.length; i++) {
        if (tMs >= t && tMs < t + pattern[i]) return i % 2 === 1;
        t += pattern[i];
      }
      return false;
    };
    for (let i = 0; i < audio.length; i++) {
      const tMs = (i * 1000) / rate;
      audio[i] = rand() * 0.002 + (vibrating && onAt(tMs) ? 0.05 * Math.sin((2 * Math.PI * 170 * i) / rate) : 0);
    }
    const accelCount = 2400 / 2.5;
    const accel = new Float32Array(accelCount * 4);
    for (let i = 0; i < accelCount; i++) {
      const tMs = i * 2.5;
      accel[i * 4] = tMs;
      accel[i * 4 + 3] = 9.81 + rand() * 0.01 + (vibrating && onAt(tMs) ? 0.4 * Math.sin(2 * Math.PI * 170 * (tMs / 1000)) : 0);
    }
    return { audio, audioSampleRate: rate, accel, pattern, patternStartMs: start };
  }

  it('hears and feels every pulse of a working motor', () => {
    const result = analyzeVibration(recordings(true));
    expect(result.audioRatioDb).toBeGreaterThan(20);
    expect(result.accelRatioDb).toBeGreaterThan(10);
    expect(result.pulsesHeardByAudio).toBe(3);
    expect(result.pulsesFeltByAccel).toBe(3);
  });

  it('finds nothing when the motor does not move', () => {
    const result = analyzeVibration(recordings(false));
    expect(result.audioRatioDb!).toBeLessThan(3);
    expect(result.pulsesHeardByAudio).toBe(0);
  });
});

describe('image analysis', () => {
  function frame(width: number, height: number, f: (x: number, y: number) => number) {
    const luma = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) luma[y * width + x] = Math.max(0, Math.min(255, f(x, y)));
    return { width, height, luma };
  }

  it('scores a detailed scene sharper than a blurred one', () => {
    const sharp = frameStats(frame(160, 120, (x, y) => ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 ? 200 : 50)));
    const blurred = frameStats(frame(160, 120, (x, y) => 125 + 30 * Math.sin(x / 15) * Math.cos(y / 15)));
    expect(sharp.sharpness).toBeGreaterThan(blurred.sharpness * 50);
    expect(sharp.gridUniformity).toBeGreaterThan(0.8);
  });

  it('finds a dark spot on a flat field', () => {
    const clean = analyzeFlatField(frame(160, 120, () => 180));
    expect(clean.spotCount).toBe(0);
    const spotted = analyzeFlatField(frame(160, 120, (x, y) => (Math.hypot(x - 80, y - 60) < 3 ? 60 : 180)));
    expect(spotted.spotCount).toBe(1);
    expect(spotted.largestSpotPx).toBeGreaterThan(15);
  });

  it('keeps a spot that stays put and drops marks that move with the scene', () => {
    // A lightly textured wall that slides 6 px per frame, with a mark on it and a defect on the sensor.
    const rand = noise(11);
    const shot = (shift: number, sensorSpot: boolean, grain = 0) =>
      frame(160, 120, (x, y) => {
        if (sensorSpot && Math.hypot(x - 100, y - 40) < 3) return 60;
        if (Math.hypot(x - shift - 40, y - 70) < 3) return 70;
        // Two wavelengths that never line up again within the frame, like the grain of a real wall.
        const u = x - shift;
        return 180 + 5 * Math.sin(u / 3) * Math.cos(y / 4) + 4 * Math.sin(u / 7.3 + y / 5.1) + grain * rand();
      });
    const moving = analyzeFlatFieldStack([0, 6, 12, 18, 24].map((shift) => shot(shift, true)));
    expect(moving.moved).toBe(true);
    expect(moving.movement).toBeGreaterThanOrEqual(12);
    expect(moving.persistentSpots).toBe(1);
    expect(moving.transientSpots).toBeGreaterThanOrEqual(1);

    const clean = analyzeFlatFieldStack([0, 6, 12, 18, 24].map((shift) => shot(shift, false)));
    expect(clean.moved).toBe(true);
    expect(clean.persistentSpots).toBe(0);

    // Held still, the mark on the wall cannot be told from a defect: both persist, nothing moved.
    // Sensor noise changes every frame; that alone must not read as movement.
    const still = analyzeFlatFieldStack([0, 0, 0, 0, 0].map((shift) => shot(shift, false, 14)));
    expect(still.moved).toBe(false);
    expect(still.movement).toBe(0);
    expect(still.persistentSpots).toBe(1);

    // A blank surface gives nothing to follow, so movement cannot be claimed either.
    const blank = analyzeFlatFieldStack([0, 1, 2].map(() => frame(160, 120, () => 180 + 10 * rand())));
    expect(blank.moved).toBe(false);
  });

  it('converts a focal length to its 35 mm equivalent from the sensor size', () => {
    // 1/1.28-inch main sensor (about 9.8 × 7.4 mm) behind a 7.0 mm lens, and a small sensor behind a 7.0 mm tele.
    expect(equivalentFocalLength(7.0, 9.8, 7.35)).toBeCloseTo(24.7, 0);
    expect(equivalentFocalLength(7.0, 3.7, 2.8)).toBeGreaterThan(60);
    expect(equivalentFocalLength(7.0, null, 2.8)).toBeNull();
  });

  it('measures the torch as the brightness difference', () => {
    const t = analyzeTorch([
      { torch: false, meanLuma: 4 },
      { torch: true, meanLuma: 120 },
      { torch: false, meanLuma: 5 },
    ]);
    expect(t.deltaLuma).toBeGreaterThan(100);
  });
});

describe('sensors', () => {
  function records(rows: number[][]) {
    const out = new Float32Array(rows.length * 4);
    rows.forEach((r, i) => out.set(r, i * 4));
    return out;
  }

  it('summarises a resting accelerometer and spots a frozen sensor', () => {
    const rand = noise(3);
    const live = restStats({ samples: records(Array.from({ length: 200 }, (_, i) => [i * 10, rand() * 0.02, rand() * 0.02, 9.81 + rand() * 0.02])), valuesPerSample: 3 });
    expect(live.magnitudeMean).toBeCloseTo(9.81, 1);
    expect(live.rateHz).toBeCloseTo(100, 0);
    expect(live.frozen).toBe(false);
    const stuck = restStats({ samples: records(Array.from({ length: 50 }, (_, i) => [i * 10, 0, 0, 0])), valuesPerSample: 3 });
    expect(stuck.frozen).toBe(true);
  });

  it('agrees when the gyroscope rotation explains the gravity and field directions', () => {
    // Rotate about the x axis at 1 rad/s for 2 s. In the phone frame, world vectors turn the other way.
    const gyroRows: number[][] = [];
    const accelRows: number[][] = [];
    const magRows: number[][] = [];
    for (let i = 0; i <= 200; i++) {
      const t = i * 10;
      const angle = t / 1000;
      gyroRows.push([t, 1, 0, 0]);
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      // Initial gravity (0, 0, 9.81) and field (0, 30, -20) seen after rotating the frame by +angle about x.
      accelRows.push([t, 0, 9.81 * s, 9.81 * c]);
      magRows.push([t, 0, 30 * c + -20 * s, -30 * s + -20 * c]);
    }
    const result = analyzeMotion(
      { samples: records(gyroRows), valuesPerSample: 3 },
      { samples: records(accelRows), valuesPerSample: 3 },
      { samples: records(magRows), valuesPerSample: 3 }
    );
    expect(result.rotationDeg).toBeGreaterThan(100);
    expect(result.gravityTurnDeg).toBeGreaterThan(100);
    expect(result.gravityErrorDeg!).toBeLessThan(3);
    expect(result.magneticErrorDeg!).toBeLessThan(3);
  });

  it('checks gravity during a turn around the vertical axis, where gravity does not move', () => {
    // Phone flat on a table, spun 1 rad/s about z. A sound gyroscope predicts gravity stays put.
    const rows = (rate: number[]) => Array.from({ length: 201 }, (_, i) => [i * 10, ...rate]);
    const accel = { samples: records(rows([0, 0, 9.81])), valuesPerSample: 3 };
    const flat = analyzeMotion({ samples: records(rows([0, 0, 1])), valuesPerSample: 3 }, accel, null);
    expect(flat.rotationDeg).toBeGreaterThan(100);
    expect(flat.gravityTurnDeg).toBeLessThan(1);
    expect(flat.gravityErrorDeg!).toBeLessThan(2);
    // A gyroscope that claims a turn about x while gravity stays put is wrong.
    const wrongAxis = analyzeMotion({ samples: records(rows([1, 0, 0])), valuesPerSample: 3 }, accel, null);
    expect(wrongAxis.gravityErrorDeg!).toBeGreaterThan(30);
  });

  it('disagrees when the gyroscope reads nothing while gravity turns', () => {
    const gyroRows: number[][] = [];
    const accelRows: number[][] = [];
    for (let i = 0; i <= 200; i++) {
      const t = i * 10;
      const angle = t / 1000;
      gyroRows.push([t, 0, 0, 0]);
      accelRows.push([t, 0, 9.81 * Math.sin(angle), 9.81 * Math.cos(angle)]);
    }
    const result = analyzeMotion({ samples: records(gyroRows), valuesPerSample: 3 }, { samples: records(accelRows), valuesPerSample: 3 }, null);
    expect(result.gravityErrorDeg!).toBeGreaterThan(30);
  });
});
