/**
 * Small numeric toolkit: FFT, correlation, resampling and statistics. Written for Hermes, which
 * interprets JavaScript without a JIT, so the inner loops stay simple and allocation-free.
 */

export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

const twiddleCache = new Map<number, { cos: Float64Array; sin: Float64Array }>();

function twiddles(n: number) {
  let t = twiddleCache.get(n);
  if (t == null) {
    const half = n >> 1;
    const cos = new Float64Array(half);
    const sin = new Float64Array(half);
    for (let k = 0; k < half; k++) {
      cos[k] = Math.cos((-2 * Math.PI * k) / n);
      sin[k] = Math.sin((-2 * Math.PI * k) / n);
    }
    t = { cos, sin };
    twiddleCache.set(n, t);
  }
  return t;
}

/** In-place iterative radix-2 FFT. `re` and `im` share a power-of-two length. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n !== im.length || (n & (n - 1)) !== 0) {
    throw new Error('fft: length must be a power of two');
  }
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  const { cos, sin } = twiddles(n);
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step];
        const wi = sin[k * step];
        const a = i + k;
        const b = a + half;
        const br = re[b] * wr - im[b] * wi;
        const bi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - br;
        im[b] = im[a] - bi;
        re[a] += br;
        im[a] += bi;
      }
    }
  }
}

/** Inverse FFT, scaled so that ifft(fft(x)) == x. */
export function ifft(re: Float64Array, im: Float64Array): void {
  for (let i = 0; i < im.length; i++) im[i] = -im[i];
  fft(re, im);
  const n = re.length;
  for (let i = 0; i < n; i++) {
    re[i] /= n;
    im[i] = -im[i] / n;
  }
}

/** Spectrum of a real reference, kept so several correlations can reuse it. */
export type ReferenceSpectrum = { size: number; length: number; energy: number; re: Float64Array; im: Float64Array };

export function referenceSpectrum(reference: ArrayLike<number>, size: number): ReferenceSpectrum {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let energy = 0;
  for (let i = 0; i < reference.length && i < size; i++) {
    re[i] = reference[i];
    energy += reference[i] * reference[i];
  }
  fft(re, im);
  return { size, length: reference.length, energy, re, im };
}

/**
 * r[k] = sum_n x[n + k] * ref[n] for k = 0 .. x.length - ref.length. Uses circular correlation of
 * the reference's FFT size, which is exact for those lags when x.length <= size.
 */
export function correlate(x: ArrayLike<number>, ref: ReferenceSpectrum): Float64Array {
  const n = ref.size;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const len = Math.min(x.length, n);
  for (let i = 0; i < len; i++) re[i] = x[i];
  fft(re, im);
  for (let i = 0; i < n; i++) {
    // X * conj(R)
    const xr = re[i];
    const xi = im[i];
    re[i] = xr * ref.re[i] + xi * ref.im[i];
    im[i] = xi * ref.re[i] - xr * ref.im[i];
  }
  ifft(re, im);
  const lags = Math.max(1, len - ref.length + 1);
  return re.subarray(0, lags);
}

/** Windowed-sinc low-pass FIR. `cutoff` is a fraction of the sample rate (0..0.5). */
export function lowPassKernel(cutoff: number, taps: number): Float64Array {
  const kernel = new Float64Array(taps);
  const mid = (taps - 1) / 2;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - mid;
    const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    const window = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1));
    kernel[i] = sinc * window;
    sum += kernel[i];
  }
  for (let i = 0; i < taps; i++) kernel[i] /= sum;
  return kernel;
}

/**
 * Resamples to `targetRate`. Integer ratios decimate through a low-pass FIR; other ratios
 * low-pass then interpolate linearly, which is accurate enough below 7 kHz at 16 kHz.
 */
export function resample(x: Float32Array, rate: number, targetRate: number): Float32Array {
  if (rate === targetRate) return x;
  const ratio = rate / targetRate;
  if (ratio < 1) {
    // Upsampling is never needed by the probes; interpolate linearly.
    const out = new Float32Array(Math.floor(x.length / ratio));
    for (let i = 0; i < out.length; i++) {
      const pos = i * ratio;
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      out[i] = x[i0] * (1 - frac) + (x[Math.min(i0 + 1, x.length - 1)] ?? 0) * frac;
    }
    return out;
  }
  const kernel = lowPassKernel(0.45 / ratio, 63);
  const half = (kernel.length - 1) / 2;
  const outLength = Math.floor(x.length / ratio);
  const out = new Float32Array(outLength);
  const integer = Math.abs(ratio - Math.round(ratio)) < 1e-9;
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const center = integer ? Math.round(pos) : Math.floor(pos);
    const frac = integer ? 0 : pos - center;
    let acc = 0;
    let acc2 = 0;
    for (let k = 0; k < kernel.length; k++) {
      const idx = center + k - half;
      if (idx >= 0 && idx < x.length) acc += x[idx] * kernel[k];
      if (!integer) {
        const idx2 = idx + 1;
        if (idx2 >= 0 && idx2 < x.length) acc2 += x[idx2] * kernel[k];
      }
    }
    out[i] = integer ? acc : acc * (1 - frac) + acc2 * frac;
  }
  return out;
}

/** One channel of an interleaved buffer. */
export function deinterleave(pcm: Float32Array, channels: number, channel: number): Float32Array {
  if (channels === 1) return pcm;
  const frames = Math.floor(pcm.length / channels);
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) out[i] = pcm[i * channels + channel];
  return out;
}

export function rms(x: ArrayLike<number>, start = 0, end = x.length): number {
  const s = Math.max(0, Math.floor(start));
  const e = Math.min(x.length, Math.floor(end));
  if (e <= s) return 0;
  let acc = 0;
  for (let i = s; i < e; i++) acc += x[i] * x[i];
  return Math.sqrt(acc / (e - s));
}

export function toDb(amplitude: number): number {
  return 20 * Math.log10(Math.max(amplitude, 1e-9));
}

export function powerToDb(power: number): number {
  return 10 * Math.log10(Math.max(power, 1e-18));
}

export function mean(values: ArrayLike<number>): number {
  if (values.length === 0) return NaN;
  let acc = 0;
  for (let i = 0; i < values.length; i++) acc += values[i];
  return acc / values.length;
}

export function std(values: ArrayLike<number>): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  let acc = 0;
  for (let i = 0; i < values.length; i++) acc += (values[i] - m) * (values[i] - m);
  return Math.sqrt(acc / (values.length - 1));
}

export function median(values: ArrayLike<number>): number {
  if (values.length === 0) return NaN;
  const sorted = Array.from(values).sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function round(value: number, digits = 2): number {
  if (!Number.isFinite(value)) return value;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
