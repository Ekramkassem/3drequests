export type CropPresetId = 'original' | '3:4' | '16:10' | '4:3' | '1:1';

export interface CropPreset {
  id: CropPresetId;
  label: string;
  hint: string;
  ratio: number | null; // null = use source image aspect ratio
}

export const CROP_PRESETS: CropPreset[] = [
  { id: '3:4', label: '3:4 Fan', hint: 'Sector Card', ratio: 3 / 4 },
  { id: '16:10', label: '16:10 Hero', hint: 'Ribbon / Cover', ratio: 16 / 10 },
  { id: '4:3', label: '4:3 Grid', hint: 'Gallery Frame', ratio: 4 / 3 },
  { id: '1:1', label: '1:1 Square', hint: 'Thumbnail', ratio: 1 },
  { id: 'original', label: 'Original', hint: 'Source Ratio', ratio: null },
];

export interface CropBoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RGBColor {
  r: number;
  g: number;
  b: number;
}

export interface BackgroundRemovalOptions {
  targetColor: RGBColor;
  tolerance: number; // 0..140 perceptual RGB distance
  feather: number; // 0..45 smooth alpha ramp width
  contiguous: boolean; // true = edge/seed flood-fill; false = global color match
  seeds?: Array<{ x: number; y: number }>; // if omitted and contiguous=true, seeds all 4 edges
  choke?: number; // 0..2 edge alpha choke passes to remove fringe halo
}

export function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Compute centered crop frame rectangle inside the interactive stage viewport.
 */
export function computeCropFrameRect(
  stageW: number,
  stageH: number,
  targetRatio: number,
  padding: number = 28
): CropBoxRect {
  const safeW = Math.max(80, stageW - padding * 2);
  const safeH = Math.max(80, stageH - padding * 2);
  const ratio = Math.max(0.25, Math.min(4, targetRatio || 1));

  let width = safeW;
  let height = width / ratio;
  if (height > safeH) {
    height = safeH;
    width = height * ratio;
  }

  return {
    x: (stageW - width) / 2,
    y: (stageH - height) / 2,
    width,
    height,
  };
}

/**
 * Base scale that covers the crop box cleanly at zoom = 1.
 */
export function computeCoverScale(
  imgW: number,
  imgH: number,
  cropW: number,
  cropH: number,
  rotationDeg: number = 0
): number {
  if (imgW <= 0 || imgH <= 0 || cropW <= 0 || cropH <= 0) return 1;
  const rad = Math.abs((rotationDeg * Math.PI) / 180);
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rotW = imgW * cos + imgH * sin;
  const rotH = imgW * sin + imgH * cos;
  return Math.max(cropW / Math.max(1, rotW), cropH / Math.max(1, rotH));
}

/**
 * Perceptual weighted Euclidean distance in RGB space (0..~441).
 */
export function perceptualColorDistance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const rMean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const weightR = 2 + rMean / 256;
  const weightG = 4;
  const weightB = 2 + (255 - rMean) / 256;
  // Normalize to approximately 0..255 range comparable to standard RGB distance
  return Math.sqrt((weightR * dr * dr + weightG * dg * dg + weightB * db * db) / 9);
}

/**
 * Automatically sample perimeter + corner pixels to identify the dominant backdrop color.
 * Uses quantized 24-level RGB histogram clustering so stray foreground edges don't skew the mean.
 */
export function detectBorderBackgroundColor(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): RGBColor {
  if (width <= 0 || height <= 0 || rgba.length < 4) {
    return { r: 0, g: 0, b: 0 };
  }

  const buckets = new Map<
    number,
    { count: number; sumR: number; sumG: number; sumB: number }
  >();

  const addPixel = (x: number, y: number, weight: number = 1) => {
    const idx = (y * width + x) * 4;
    if (rgba[idx + 3] < 24) return;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const existing = buckets.get(key);
    if (existing) {
      existing.count += weight;
      existing.sumR += r * weight;
      existing.sumG += g * weight;
      existing.sumB += b * weight;
    } else {
      buckets.set(key, {
        count: weight,
        sumR: r * weight,
        sumG: g * weight,
        sumB: b * weight,
      });
    }
  };

  const stepX = Math.max(1, Math.floor(width / 48));
  const stepY = Math.max(1, Math.floor(height / 48));

  for (let x = 0; x < width; x += stepX) {
    addPixel(x, 0, 1);
    addPixel(x, height - 1, 1);
  }
  for (let y = 0; y < height; y += stepY) {
    addPixel(0, y, 1);
    addPixel(width - 1, y, 1);
  }
  // Extra weight on the 4 corners (strongest signal for studio backdrops)
  addPixel(0, 0, 4);
  addPixel(width - 1, 0, 4);
  addPixel(0, height - 1, 4);
  addPixel(width - 1, height - 1, 4);

  let best: { count: number; sumR: number; sumG: number; sumB: number } | null = null;
  for (const bucket of buckets.values()) {
    if (!best || bucket.count > best.count) {
      best = bucket;
    }
  }

  if (!best || best.count === 0) {
    return { r: rgba[0] || 0, g: rgba[1] || 0, b: rgba[2] || 0 };
  }

  return {
    r: Math.round(best.sumR / best.count),
    g: Math.round(best.sumG / best.count),
    b: Math.round(best.sumB / best.count),
  };
}

/**
 * Produces an updated alpha mask (Uint8ClampedArray of length width * height, 0..255)
 * starting from `baseMask` (or original image alpha if omitted).
 * Supports both contiguous edge/seed BFS flood-fill (keeps enclosed subject details intact!)
 * and global color keying, plus soft edge feathering & subtle edge fringe choke.
 */
export function computeRemovedBackgroundMask(
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: BackgroundRemovalOptions,
  baseMask?: Uint8ClampedArray
): Uint8ClampedArray {
  const total = width * height;
  const mask = new Uint8ClampedArray(total);
  if (baseMask && baseMask.length === total) {
    mask.set(baseMask);
  } else {
    for (let i = 0; i < total; i++) {
      mask[i] = sourceRgba[i * 4 + 3];
    }
  }

  const tol = clampNum(options.tolerance, 1, 160);
  const feather = clampNum(options.feather, 0, 60);
  const softLimit = tol + feather;
  const { r: tr, g: tg, b: tb } = options.targetColor;

  if (!options.contiguous) {
    for (let i = 0; i < total; i++) {
      if (mask[i] === 0) continue;
      const p = i * 4;
      const dist = perceptualColorDistance(
        sourceRgba[p],
        sourceRgba[p + 1],
        sourceRgba[p + 2],
        tr,
        tg,
        tb
      );
      if (dist <= tol) {
        mask[i] = 0;
      } else if (feather > 0 && dist < softLimit) {
        const factor = (dist - tol) / feather;
        const smooth = factor * factor * (3 - 2 * factor);
        mask[i] = Math.min(mask[i], Math.round(mask[i] * smooth));
      }
    }
  } else {
    // Iterative BFS flood-fill from borders or explicit user seed points
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const tryEnqueue = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const idx = y * width + x;
      if (visited[idx]) return;
      const p = idx * 4;
      const dist = perceptualColorDistance(
        sourceRgba[p],
        sourceRgba[p + 1],
        sourceRgba[p + 2],
        tr,
        tg,
        tb
      );
      if (dist <= tol) {
        visited[idx] = 1;
        mask[idx] = 0;
        queue[tail++] = idx;
      } else if (feather > 0 && dist < softLimit) {
        visited[idx] = 2; // soft boundary pixel (feathered, does not expand further)
        const factor = (dist - tol) / feather;
        const smooth = factor * factor * (3 - 2 * factor);
        mask[idx] = Math.min(mask[idx], Math.round(mask[idx] * smooth));
      }
    };

    if (options.seeds && options.seeds.length > 0) {
      for (const seed of options.seeds) {
        const sx = clampNum(Math.round(seed.x), 0, width - 1);
        const sy = clampNum(Math.round(seed.y), 0, height - 1);
        const idx = sy * width + sx;
        if (!visited[idx]) {
          visited[idx] = 1;
          mask[idx] = 0;
          queue[tail++] = idx;
        }
      }
    } else {
      for (let x = 0; x < width; x++) {
        tryEnqueue(x, 0);
        tryEnqueue(x, height - 1);
      }
      for (let y = 1; y < height - 1; y++) {
        tryEnqueue(0, y);
        tryEnqueue(width - 1, y);
      }
    }

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % width;
      const y = (idx - x) / width;

      // Also compare against immediate neighbor gradient so gentle studio vignetting clears smoothly
      const pCur = idx * 4;
      const cr = sourceRgba[pCur];
      const cg = sourceRgba[pCur + 1];
      const cb = sourceRgba[pCur + 2];

      const checkNeighbor = (nx: number, ny: number) => {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) return;
        const nIdx = ny * width + nx;
        if (visited[nIdx]) return;
        const np = nIdx * 4;
        const nr = sourceRgba[np];
        const ng = sourceRgba[np + 1];
        const nb = sourceRgba[np + 2];

        const distTarget = perceptualColorDistance(nr, ng, nb, tr, tg, tb);
        const distLocal = perceptualColorDistance(nr, ng, nb, cr, cg, cb);

        // Allow subtle studio lighting gradients (within 1.35x tolerance if locally continuous)
        const effectiveDist =
          distLocal <= Math.min(18, tol * 0.45)
            ? Math.min(distTarget, distTarget * 0.82)
            : distTarget;

        if (effectiveDist <= tol) {
          visited[nIdx] = 1;
          mask[nIdx] = 0;
          queue[tail++] = nIdx;
        } else if (feather > 0 && effectiveDist < softLimit) {
          visited[nIdx] = 2;
          const factor = (effectiveDist - tol) / feather;
          const smooth = factor * factor * (3 - 2 * factor);
          mask[nIdx] = Math.min(mask[nIdx], Math.round(mask[nIdx] * smooth));
        }
      };

      checkNeighbor(x - 1, y);
      checkNeighbor(x + 1, y);
      checkNeighbor(x, y - 1);
      checkNeighbor(x, y + 1);
    }
  }

  // Optional 1-pixel fringe choke to trim leftover anti-aliased background halo
  const chokePasses = clampNum(Math.round(options.choke || 0), 0, 2);
  let working = mask;
  for (let pass = 0; pass < chokePasses; pass++) {
    const next = new Uint8ClampedArray(working);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x;
        const cur = working[idx];
        if (cur === 0) continue;
        const minNeighbor = Math.min(
          working[idx - 1],
          working[idx + 1],
          working[idx - width],
          working[idx + width]
        );
        if (minNeighbor === 0) {
          // Softly taper boundary pixels adjacent to transparency
          next[idx] = Math.round(cur * 0.45);
        }
      }
    }
    working = next;
  }

  return working;
}

/**
 * Paint a soft circular erase or restore stroke onto an alpha mask.
 */
export function applyBrushMaskStroke(
  mask: Uint8ClampedArray,
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  mode: 'erase' | 'restore',
  hardness: number = 0.65
): Uint8ClampedArray {
  const next = new Uint8ClampedArray(mask);
  const r = Math.max(1, radius);
  const rSq = r * r;
  const innerR = r * clampNum(hardness, 0.1, 0.98);
  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(width - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(height - 1, Math.ceil(cy + r));

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dSq = dx * dx + dy * dy;
      if (dSq > rSq) continue;
      const dist = Math.sqrt(dSq);
      const strength =
        dist <= innerR ? 1 : 1 - (dist - innerR) / Math.max(0.0001, r - innerR);
      const idx = y * width + x;
      if (mode === 'erase') {
        const target = Math.round(next[idx] * (1 - strength));
        next[idx] = Math.min(next[idx], target);
      } else {
        const origAlpha = sourceRgba[idx * 4 + 3];
        const blended = Math.round(next[idx] + (origAlpha - next[idx]) * strength);
        next[idx] = Math.max(next[idx], blended);
      }
    }
  }
  return next;
}

/**
 * Combines untouched source RGB channels with the editable alpha mask.
 */
export function composeMaskedRgba(
  sourceRgba: Uint8ClampedArray,
  alphaMask: Uint8ClampedArray
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(sourceRgba.length);
  const total = alphaMask.length;
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const a = alphaMask[i];
    if (a === 0) {
      out[p] = 0;
      out[p + 1] = 0;
      out[p + 2] = 0;
      out[p + 3] = 0;
    } else {
      out[p] = sourceRgba[p];
      out[p + 1] = sourceRgba[p + 1];
      out[p + 2] = sourceRgba[p + 2];
      out[p + 3] = a;
    }
  }
  return out;
}

/**
 * Checks whether an alpha mask actually contains any transparency (< 250).
 */
export function maskHasTransparency(alphaMask: Uint8ClampedArray): boolean {
  for (let i = 0; i < alphaMask.length; i++) {
    if (alphaMask[i] < 250) return true;
  }
  return false;
}
