import { mean, median, round } from './dsp';

/** An 8-bit luma frame, row-major. */
export type LumaFrame = { width: number; height: number; luma: Uint8Array };

export type FrameStats = {
  meanLuma: number;
  /** Variance of the Laplacian: high for detailed, in-focus scenes; low for blur or blank walls. */
  sharpness: number;
  /** Sharpness of each cell of a 3 × 3 grid, row by row. */
  gridSharpness: number[];
  /** Weakest cell over the median cell, 0-1. A smudge or crack lowers one region. */
  gridUniformity: number;
  /** Share of pixels at 250 or above. */
  saturatedFraction: number;
};

function laplacianVariance(frame: LumaFrame, x0: number, y0: number, x1: number, y1: number): number {
  const { width, luma } = frame;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = Math.max(1, y0); y < Math.min(frame.height - 1, y1); y++) {
    const row = y * width;
    for (let x = Math.max(1, x0); x < Math.min(width - 1, x1); x++) {
      const i = row + x;
      const l = 4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - width] - luma[i + width];
      sum += l;
      sumSq += l * l;
      count++;
    }
  }
  if (count === 0) return 0;
  const m = sum / count;
  return sumSq / count - m * m;
}

export function frameStats(frame: LumaFrame): FrameStats {
  const { width, height, luma } = frame;
  let total = 0;
  let saturated = 0;
  for (let i = 0; i < luma.length; i++) {
    total += luma[i];
    if (luma[i] >= 250) saturated++;
  }
  const grid: number[] = [];
  for (let gy = 0; gy < 3; gy++) {
    for (let gx = 0; gx < 3; gx++) {
      grid.push(
        round(
          laplacianVariance(
            frame,
            Math.floor((gx * width) / 3),
            Math.floor((gy * height) / 3),
            Math.floor(((gx + 1) * width) / 3),
            Math.floor(((gy + 1) * height) / 3)
          ),
          1
        )
      );
    }
  }
  const med = median(grid);
  return {
    meanLuma: round(total / Math.max(1, luma.length), 1),
    sharpness: round(laplacianVariance(frame, 0, 0, width, height), 1),
    gridSharpness: grid,
    gridUniformity: round(med > 0 ? Math.min(...grid) / med : 0, 3),
    saturatedFraction: round(saturated / Math.max(1, luma.length), 4),
  };
}

/** Mean absolute difference between two frames of the same size; near 0 means a frozen stream. */
export function frameDifference(a: LumaFrame, b: LumaFrame): number {
  if (a.luma.length !== b.luma.length || a.luma.length === 0) return 0;
  let acc = 0;
  for (let i = 0; i < a.luma.length; i++) acc += Math.abs(a.luma[i] - b.luma[i]);
  return round(acc / a.luma.length, 2);
}

/** Box blur through a summed-area table. */
function boxBlur(frame: LumaFrame, radius: number): Float32Array {
  const { width, height, luma } = frame;
  const sat = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += luma[y * width + x];
      sat[(y + 1) * (width + 1) + (x + 1)] = sat[y * (width + 1) + (x + 1)] + rowSum;
    }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const s =
        sat[y1 * (width + 1) + x1] - sat[y0 * (width + 1) + x1] - sat[y1 * (width + 1) + x0] + sat[y0 * (width + 1) + x0];
      out[y * width + x] = s / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

export type FlatFieldAnalysis = {
  meanLuma: number;
  /** Spread of the smoothed background over its mean. Above about 0.3 the surface was not flat. */
  backgroundVariation: number;
  /** Dark blobs: dust, a dead pixel cluster or a damaged lens. */
  spotCount: number;
  largestSpotPx: number;
  /** Share of the frame covered by spots. */
  spotFraction: number;
};

/**
 * Finds dark spots on a frame of a plain, evenly lit surface: pixels clearly darker than their
 * smoothed surroundings, grouped into connected blobs. Frame borders are ignored because lenses
 * vignette there.
 */
export function analyzeFlatField(frame: LumaFrame, threshold = 0.22, minBlobPx = 3): FlatFieldAnalysis {
  const { width, height, luma } = frame;
  const radius = Math.max(4, Math.round(Math.min(width, height) / 16));
  const background = boxBlur(frame, radius);
  const marginX = Math.round(width * 0.06);
  const marginY = Math.round(height * 0.06);

  const bgValues: number[] = [];
  for (let y = marginY; y < height - marginY; y += 4) {
    for (let x = marginX; x < width - marginX; x += 4) bgValues.push(background[y * width + x]);
  }
  const bgMean = mean(bgValues);
  let bgVar = 0;
  for (const v of bgValues) bgVar += (v - bgMean) * (v - bgMean);
  const backgroundVariation = bgMean > 0 ? Math.sqrt(bgVar / Math.max(1, bgValues.length)) / bgMean : 1;

  const dark = new Uint8Array(width * height);
  for (let y = marginY; y < height - marginY; y++) {
    for (let x = marginX; x < width - marginX; x++) {
      const i = y * width + x;
      const bg = background[i];
      if (bg >= 25 && (bg - luma[i]) / bg > threshold) dark[i] = 1;
    }
  }

  // Connected components (4-neighbour) with an explicit stack.
  const seen = new Uint8Array(width * height);
  const stack: number[] = [];
  let spotCount = 0;
  let largest = 0;
  let spotPixels = 0;
  for (let i = 0; i < dark.length; i++) {
    if (!dark[i] || seen[i]) continue;
    let size = 0;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const p = stack.pop() as number;
      size++;
      const px = p % width;
      const neighbours = [p - 1, p + 1, p - width, p + width];
      for (const q of neighbours) {
        if (q < 0 || q >= dark.length) continue;
        if ((q === p - 1 && px === 0) || (q === p + 1 && px === width - 1)) continue;
        if (dark[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    if (size >= minBlobPx) {
      spotCount++;
      spotPixels += size;
      largest = Math.max(largest, size);
    }
  }
  return {
    meanLuma: round(bgMean, 1),
    backgroundVariation: round(backgroundVariation, 3),
    spotCount,
    largestSpotPx: largest,
    spotFraction: round(spotPixels / Math.max(1, width * height), 4),
  };
}

export type TorchAnalysis = {
  meanOff: number;
  meanOn: number;
  /** Brightness with the torch on minus with it off, 0-255 luma levels. */
  deltaLuma: number;
  ratio: number;
};

export function analyzeTorch(frames: { torch: boolean; meanLuma: number }[]): TorchAnalysis {
  const on = frames.filter((f) => f.torch).map((f) => f.meanLuma);
  const off = frames.filter((f) => !f.torch).map((f) => f.meanLuma);
  const meanOn = on.length ? median(on) : NaN;
  const meanOff = off.length ? median(off) : NaN;
  return {
    meanOff: round(meanOff, 1),
    meanOn: round(meanOn, 1),
    deltaLuma: round(meanOn - meanOff, 1),
    ratio: round((meanOn + 1) / (meanOff + 1), 2),
  };
}
