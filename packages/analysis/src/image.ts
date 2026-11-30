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

type DarkMap = {
  /** 1 where a pixel is clearly darker than its smoothed surroundings. */
  dark: Uint8Array;
  /** (background - luma) / background per pixel, 0 outside the analysed area. */
  residual: Float32Array;
  meanLuma: number;
  backgroundVariation: number;
};

/** Frame borders are ignored because lenses vignette there. */
function darkMap(frame: LumaFrame, threshold: number): DarkMap {
  const { width, height, luma } = frame;
  const radius = Math.max(4, Math.round(Math.min(width, height) / 16));
  const background = boxBlur(frame, radius);
  const marginX = Math.round(width * 0.06);
  const marginY = Math.round(height * 0.06);

  const bgValues: number[] = [];
  for (let y = marginY; y < height - marginY; y += 4) {
    for (let x = marginX; x < width - marginX; x += 4) bgValues.push(background[y * width + x] ?? 0);
  }
  const bgMean = mean(bgValues);
  let bgVar = 0;
  for (const v of bgValues) bgVar += (v - bgMean) * (v - bgMean);
  const backgroundVariation = bgMean > 0 ? Math.sqrt(bgVar / Math.max(1, bgValues.length)) / bgMean : 1;

  const dark = new Uint8Array(width * height);
  const residual = new Float32Array(width * height);
  for (let y = marginY; y < height - marginY; y++) {
    for (let x = marginX; x < width - marginX; x++) {
      const i = y * width + x;
      const bg = background[i] ?? 0;
      if (bg < 25) continue;
      const r = (bg - (luma[i] ?? 0)) / bg;
      residual[i] = r;
      if (r > threshold) dark[i] = 1;
    }
  }
  return { dark, residual, meanLuma: bgMean, backgroundVariation };
}

/** Connected components (4-neighbour) of a mask, with an explicit stack. */
function blobs(mask: Uint8Array, width: number, minBlobPx: number): { count: number; largest: number; pixels: number } {
  const seen = new Uint8Array(mask.length);
  const stack: number[] = [];
  let count = 0;
  let largest = 0;
  let pixels = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    let size = 0;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const p = stack.pop() as number;
      size++;
      const px = p % width;
      const neighbours = [p - 1, p + 1, p - width, p + width];
      for (const q of neighbours) {
        if (q < 0 || q >= mask.length) continue;
        if ((q === p - 1 && px === 0) || (q === p + 1 && px === width - 1)) continue;
        if (mask[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    if (size >= minBlobPx) {
      count++;
      pixels += size;
      largest = Math.max(largest, size);
    }
  }
  return { count, largest, pixels };
}

/**
 * Finds dark spots on one frame of a plain, evenly lit surface: pixels clearly darker than their
 * smoothed surroundings, grouped into connected blobs. One frame cannot tell a mark on the
 * surface from a defect of the camera; analyzeFlatFieldStack can.
 */
export function analyzeFlatField(frame: LumaFrame, threshold = 0.22, minBlobPx = 3): FlatFieldAnalysis {
  const map = darkMap(frame, threshold);
  const found = blobs(map.dark, frame.width, minBlobPx);
  return {
    meanLuma: round(map.meanLuma, 1),
    backgroundVariation: round(map.backgroundVariation, 3),
    spotCount: found.count,
    largestSpotPx: found.largest,
    spotFraction: round(found.pixels / Math.max(1, frame.width * frame.height), 4),
  };
}

const DETAIL_CLIP = 0.06;

/** Fine detail averaged over `factor` × `factor` blocks: small enough to compare at many shifts, and less noisy. */
function shrink(map: Float32Array, width: number, height: number, factor: number): { data: Float32Array; width: number; height: number } {
  const w = Math.floor(width / factor);
  const h = Math.floor(height / factor);
  const data = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let dy = 0; dy < factor; dy++) {
        const row = (y * factor + dy) * width + x * factor;
        // Clipped: one deep spot must not outweigh the faint texture that shows the movement.
        for (let dx = 0; dx < factor; dx++) acc += Math.max(-DETAIL_CLIP, Math.min(DETAIL_CLIP, map[row + dx] ?? 0));
      }
      data[y * w + x] = acc / (factor * factor);
    }
  }
  return { data, width: w, height: h };
}

export type SceneShift = {
  /** How far the scene moved between the two frames, in pixels of the frame. 0 when it did not. */
  shiftPx: number;
  /** How well the two frames match at that shift, 0-1. Low when there is no detail to follow. */
  match: number;
};

/**
 * How far the detail of a plain surface travelled between two frames, by trying every shift up to
 * about a sixth of the frame and keeping the best match. Sensor noise differs from frame to
 * frame and matches at no shift, so a camera held still reads as 0, and so does a surface with
 * nothing on it.
 */
function sceneShift(a: Float32Array, b: Float32Array, width: number, height: number): SceneShift {
  const factor = Math.max(2, Math.round(Math.min(width, height) / 60));
  const sa = shrink(a, width, height, factor);
  const sb = shrink(b, width, height, factor);
  const w = sa.width;
  const h = sa.height;
  const range = Math.max(4, Math.round(Math.min(w, h) / 6));
  const score = (dx: number, dy: number): number => {
    let ab = 0;
    let aa = 0;
    let bb = 0;
    for (let y = range; y < h - range; y++) {
      for (let x = range; x < w - range; x++) {
        const va = sa.data[y * w + x] ?? 0;
        const vb = sb.data[(y + dy) * w + (x + dx)] ?? 0;
        ab += va * vb;
        aa += va * va;
        bb += vb * vb;
      }
    }
    return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
  };
  const still = score(0, 0);
  let best = still;
  let bestDx = 0;
  let bestDy = 0;
  for (let dy = -range; dy <= range; dy++) {
    for (let dx = -range; dx <= range; dx++) {
      const c = score(dx, dy);
      if (c > best) {
        best = c;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }
  // A real shift matches clearly, and clearly better than not shifting at all.
  const moved = best >= 0.35 && best - still >= 0.15 && (bestDx !== 0 || bestDy !== 0);
  return { shiftPx: moved ? round(Math.hypot(bestDx, bestDy) * factor, 0) : 0, match: round(best, 2) };
}

export type FlatFieldStack = {
  meanLuma: number;
  backgroundVariation: number;
  frames: number;
  /** How far the surface travelled across the image from the first frame to the last, in pixels. */
  movement: number;
  /** The scene shifted between frames, so a spot that stayed put is not part of the scene. */
  moved: boolean;
  /** Dark blobs at the same pixels in every frame: on the sensor or lens, not on the surface. */
  persistentSpots: number;
  /** Largest number of blobs in one frame that were not there in all of them. */
  transientSpots: number;
  largestSpotPx: number;
};

/**
 * Dark spots across several frames of a plain surface taken while the phone moves. Texture and
 * marks on the surface travel across the image; a defect of the sensor or lens does not. A pixel
 * counts as a persistent spot only when it, or a direct neighbour, is dark in every frame.
 * `moved` is true only when the surface was seen to travel: without that, staying put proves
 * nothing, because a mark on a wall also stays put in front of a camera held still.
 */
export function analyzeFlatFieldStack(frames: LumaFrame[], threshold = 0.22, minBlobPx = 3, minShiftPx = 4): FlatFieldStack {
  const first = frames[0];
  if (!first) {
    return { meanLuma: 0, backgroundVariation: 1, frames: 0, movement: 0, moved: false, persistentSpots: 0, transientSpots: 0, largestSpotPx: 0 };
  }
  const { width, height } = first;
  const usable = frames.filter((f) => f.width === width && f.height === height);
  const maps = usable.map((f) => darkMap(f, threshold));

  // One pixel of tolerance: autofocus breathing and stabilisation shift the image slightly.
  const dilate = (mask: Uint8Array) => {
    const out = new Uint8Array(mask.length);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (mask[i] || mask[i - 1] || mask[i + 1] || mask[i - width] || mask[i + width]) out[i] = 1;
      }
    }
    return out;
  };
  const persistent = new Uint8Array(maps[0]!.dark);
  for (let m = 1; m < maps.length; m++) {
    const other = dilate(maps[m]!.dark);
    for (let i = 0; i < persistent.length; i++) if (!other[i]) persistent[i] = 0;
  }
  const fixed = blobs(persistent, width, minBlobPx);
  const perFrame = maps.map((m) => blobs(m.dark, width, minBlobPx).count);
  const transient = Math.max(0, Math.max(...perFrame) - fixed.count);

  // The largest travel from the first frame: a small circle comes back to where it started.
  let movement = 0;
  for (let m = 1; m < maps.length; m++) {
    movement = Math.max(movement, sceneShift(maps[0]!.residual, maps[m]!.residual, width, height).shiftPx);
  }
  const flattest = maps.reduce((best, m) => (m.backgroundVariation < best.backgroundVariation ? m : best), maps[0]!);
  return {
    meanLuma: round(flattest.meanLuma, 1),
    backgroundVariation: round(flattest.backgroundVariation, 3),
    frames: maps.length,
    movement,
    moved: movement >= minShiftPx,
    persistentSpots: fixed.count,
    transientSpots: transient,
    largestSpotPx: fixed.largest,
  };
}

/** Focal length on a 35 mm camera that frames the same view, from the sensor's physical size. */
export function equivalentFocalLength(focalMm: number | null | undefined, sensorWidthMm: number | null | undefined, sensorHeightMm: number | null | undefined): number | null {
  if (!focalMm || !sensorWidthMm || !sensorHeightMm) return null;
  const diagonal = Math.hypot(sensorWidthMm, sensorHeightMm);
  return diagonal > 0 ? round((focalMm * 43.27) / diagonal, 1) : null;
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
