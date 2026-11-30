import { mean, median, round, std } from './dsp';

/** Float32 records of [tMs, v0, v1, v2] as the sensor probe returns them. */
export type SensorSamples = { samples: Float32Array; valuesPerSample: number };

export type RestStats = {
  count: number;
  rateHz: number | null;
  /** Mean of each value, and of the vector magnitude for 3-axis sensors. */
  mean: number[];
  std: number[];
  magnitudeMean: number | null;
  magnitudeStd: number | null;
  /** Every sample identical: a stuck or simulated sensor. */
  frozen: boolean;
};

function column(s: SensorSamples, index: number): Float32Array {
  const count = Math.floor(s.samples.length / 4);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) out[i] = s.samples[i * 4 + index];
  return out;
}

export function restStats(s: SensorSamples): RestStats {
  const count = Math.floor(s.samples.length / 4);
  const values = s.valuesPerSample;
  const t = column(s, 0);
  const duration = count > 1 ? t[count - 1] - t[0] : 0;
  const cols = Array.from({ length: values }, (_, i) => column(s, i + 1));
  let frozen = count > 3;
  for (let i = 1; i < count && frozen; i++) {
    for (let c = 0; c < values; c++) {
      if (cols[c][i] !== cols[c][0]) {
        frozen = false;
        break;
      }
    }
  }
  let magnitudeMean: number | null = null;
  let magnitudeStd: number | null = null;
  if (values === 3 && count > 0) {
    const mag = new Float32Array(count);
    for (let i = 0; i < count; i++) mag[i] = Math.hypot(cols[0][i], cols[1][i], cols[2][i]);
    magnitudeMean = round(mean(mag), 3);
    magnitudeStd = round(std(mag), 4);
  }
  return {
    count,
    rateHz: duration > 0 ? round(((count - 1) * 1000) / duration, 1) : null,
    mean: cols.map((c) => round(mean(c), 4)),
    std: cols.map((c) => round(std(c), 4)),
    magnitudeMean,
    magnitudeStd,
    frozen,
  };
}

// ---------------------------------------------------------------------------------------------
// Motion consistency: does the gyroscope's rotation explain how gravity and the magnetic field
// moved in the phone's frame?
// ---------------------------------------------------------------------------------------------

type Vec = [number, number, number];
type Quat = [number, number, number, number]; // w, x, y, z

function qMul(a: Quat, b: Quat): Quat {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
}

function qNormalize(q: Quat): Quat {
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

/** Rotates v by the inverse of q (q maps the current frame to the initial frame). */
function rotateInverse(q: Quat, v: Vec): Vec {
  const conj: Quat = [q[0], -q[1], -q[2], -q[3]];
  const p = qMul(qMul(conj, [0, v[0], v[1], v[2]]), q);
  return [p[1], p[2], p[3]];
}

function angleDeg(a: Vec, b: Vec): number {
  const na = Math.hypot(...a);
  const nb = Math.hypot(...b);
  if (na === 0 || nb === 0) return NaN;
  const c = Math.min(1, Math.max(-1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (na * nb)));
  return (Math.acos(c) * 180) / Math.PI;
}

/** Vector of a recording averaged over [t - halfMs, t + halfMs]. */
function averageAt(s: SensorSamples, t: number, halfMs: number): Vec | null {
  const count = Math.floor(s.samples.length / 4);
  let x = 0;
  let y = 0;
  let z = 0;
  let n = 0;
  for (let i = 0; i < count; i++) {
    const ti = s.samples[i * 4];
    if (ti < t - halfMs) continue;
    if (ti > t + halfMs) break;
    x += s.samples[i * 4 + 1];
    y += s.samples[i * 4 + 2];
    z += s.samples[i * 4 + 3];
    n++;
  }
  return n > 0 ? [x / n, y / n, z / n] : null;
}

export type MotionAnalysis = {
  /** Largest rotation from the starting attitude the gyroscope integrated, degrees. */
  rotationDeg: number;
  gyroPeakRadS: number;
  /** Largest change of the gravity direction the accelerometer saw, degrees. */
  gravityTurnDeg: number;
  /** Median angle between gravity predicted from the gyroscope and gravity measured, degrees. */
  gravityErrorDeg: number | null;
  magneticTurnDeg: number | null;
  magneticErrorDeg: number | null;
  checkpoints: number;
};

/**
 * Integrates the gyroscope from the first sample and, every 100 ms, compares where gravity and
 * the magnetic field should be (initial vectors rotated by the integrated attitude) with where
 * the accelerometer and magnetometer put them. A checkpoint counts when the vector has turned at
 * least `minTurnDeg`, or when the gyroscope itself reports that much rotation: a turn around the
 * vertical axis leaves gravity where it was, and the gyroscope must predict exactly that. Before
 * either has turned, agreement says nothing.
 */
export function analyzeMotion(
  gyro: SensorSamples,
  accel: SensorSamples,
  magnet: SensorSamples | null,
  minTurnDeg = 20
): MotionAnalysis {
  const count = Math.floor(gyro.samples.length / 4);
  const g = (i: number, k: number) => gyro.samples[i * 4 + k];
  const attitudes: { t: number; q: Quat }[] = [];
  let q: Quat = [1, 0, 0, 0];
  let peak = 0;
  let maxRotation = 0;
  if (count > 0) attitudes.push({ t: g(0, 0), q });
  for (let i = 1; i < count; i++) {
    const dt = (g(i, 0) - g(i - 1, 0)) / 1000;
    if (dt <= 0 || dt > 0.2) continue;
    const wx = (g(i - 1, 1) + g(i, 1)) / 2;
    const wy = (g(i - 1, 2) + g(i, 2)) / 2;
    const wz = (g(i - 1, 3) + g(i, 3)) / 2;
    const w = Math.hypot(wx, wy, wz);
    peak = Math.max(peak, Math.hypot(g(i, 1), g(i, 2), g(i, 3)));
    if (w > 0) {
      const half = (w * dt) / 2;
      const s = Math.sin(half) / w;
      q = qNormalize(qMul(q, [Math.cos(half), wx * s, wy * s, wz * s]));
    }
    maxRotation = Math.max(maxRotation, (2 * Math.acos(Math.min(1, Math.abs(q[0]))) * 180) / Math.PI);
    attitudes.push({ t: g(i, 0), q });
  }

  const start = attitudes.length ? attitudes[0].t : 0;
  const end = attitudes.length ? attitudes[attitudes.length - 1].t : 0;
  // Reference vectors are averaged around start + 80 ms, so attitudes are taken relative to the
  // attitude at that moment rather than to the first gyroscope sample.
  const referenceTime = start + 80;
  const g0 = averageAt(accel, referenceTime, 80);
  const m0 = magnet ? averageAt(magnet, referenceTime, 80) : null;
  let r = 0;
  while (r < attitudes.length - 1 && attitudes[r + 1].t <= referenceTime) r++;
  const q0 = attitudes.length ? attitudes[r].q : ([1, 0, 0, 0] as Quat);
  const q0Inverse: Quat = [q0[0], -q0[1], -q0[2], -q0[3]];
  const gravityErrors: number[] = [];
  const magneticErrors: number[] = [];
  let gravityTurn = 0;
  let magneticTurn = 0;
  let checkpoints = 0;
  let a = 0;
  for (let t = start + 200; t <= end - 50; t += 100) {
    while (a < attitudes.length - 1 && attitudes[a + 1].t <= t) a++;
    const attitude = qMul(q0Inverse, attitudes[a].q);
    const rotated = (2 * Math.acos(Math.min(1, Math.abs(attitude[0]))) * 180) / Math.PI >= minTurnDeg;
    checkpoints++;
    if (g0) {
      const measured = averageAt(accel, t, 50);
      if (measured) {
        const turn = angleDeg(g0, measured);
        gravityTurn = Math.max(gravityTurn, turn);
        if (turn >= minTurnDeg || rotated) gravityErrors.push(angleDeg(rotateInverse(attitude, g0), measured));
      }
    }
    if (m0 && magnet) {
      const measured = averageAt(magnet, t, 50);
      if (measured) {
        const turn = angleDeg(m0, measured);
        magneticTurn = Math.max(magneticTurn, turn);
        if (turn >= minTurnDeg || rotated) magneticErrors.push(angleDeg(rotateInverse(attitude, m0), measured));
      }
    }
  }
  return {
    rotationDeg: round(maxRotation, 1),
    gyroPeakRadS: round(peak, 2),
    gravityTurnDeg: round(gravityTurn, 1),
    gravityErrorDeg: gravityErrors.length >= 3 ? round(median(gravityErrors), 1) : null,
    magneticTurnDeg: magnet ? round(magneticTurn, 1) : null,
    magneticErrorDeg: magneticErrors.length >= 3 ? round(median(magneticErrors), 1) : null,
    checkpoints,
  };
}
