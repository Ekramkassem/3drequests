import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCropFrameRect,
  computeCoverScale,
  detectBorderBackgroundColor,
  computeRemovedBackgroundMask,
  applyBrushMaskStroke,
  composeMaskedRgba,
  maskHasTransparency,
} from './imageEditorMath.ts';

function makeTestImage(
  w: number,
  h: number,
  bg: [number, number, number],
  drawFn?: (x: number, y: number) => [number, number, number] | null
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const color = drawFn?.(x, y) || bg;
      data[p] = color[0];
      data[p + 1] = color[1];
      data[p + 2] = color[2];
      data[p + 3] = 255;
    }
  }
  return data;
}

describe('imageEditorMath', () => {
  it('computeCropFrameRect centers crop box cleanly within padded stage bounds', () => {
    const rect = computeCropFrameRect(600, 480, 3 / 4, 24);
    assert.ok(rect.x >= 24 && rect.y >= 24);
    assert.ok(Math.abs(rect.width / rect.height - 0.75) < 0.001);
    assert.ok(rect.height <= 480 - 48 + 0.01);
  });

  it('computeCoverScale covers rotated and unrotated images cleanly', () => {
    const scale0 = computeCoverScale(1600, 900, 400, 400, 0);
    assert.ok(Math.abs(scale0 - 400 / 900) < 0.001);
    const scale90 = computeCoverScale(1600, 900, 400, 400, 90);
    assert.ok(Math.abs(scale90 - 400 / 900) < 0.001);
  });

  it('detectBorderBackgroundColor detects dark studio backdrop despite bright central subject', () => {
    const img = makeTestImage(24, 24, [14, 14, 18], (x, y) =>
      x >= 6 && x <= 17 && y >= 6 && y <= 17 ? [230, 60, 45] : null
    );
    const bg = detectBorderBackgroundColor(img, 24, 24);
    assert.ok(Math.abs(bg.r - 14) <= 2);
    assert.ok(Math.abs(bg.g - 14) <= 2);
    assert.ok(Math.abs(bg.b - 18) <= 2);
  });

  it('contiguous edge flood-fill removes outer backdrop while preserving enclosed interior region of same color', () => {
    // White background (248,248,248), thick red ring (220,30,40), white hole in center (x=9..10, y=9..10)
    const img = makeTestImage(20, 20, [248, 248, 248], (x, y) => {
      const inOuterBox = x >= 4 && x <= 15 && y >= 4 && y <= 15;
      const inInnerHole = x >= 8 && x <= 11 && y >= 8 && y <= 11;
      if (inOuterBox && !inInnerHole) return [220, 30, 40];
      return null;
    });

    const mask = computeRemovedBackgroundMask(img, 20, 20, {
      targetColor: { r: 248, g: 248, b: 248 },
      tolerance: 25,
      feather: 10,
      contiguous: true,
    });

    // Outer corner removed
    assert.equal(mask[0], 0);
    // Red ring preserved
    assert.equal(mask[5 * 20 + 5], 255);
    // Enclosed white hole preserved when using edge flood-fill
    assert.equal(mask[9 * 20 + 9], 255);
    assert.equal(maskHasTransparency(mask), true);

    // Magic-wand click inside the enclosed hole clears that hole cleanly
    const holeClearedMask = computeRemovedBackgroundMask(
      img,
      20,
      20,
      {
        targetColor: { r: 248, g: 248, b: 248 },
        tolerance: 25,
        feather: 10,
        contiguous: true,
        seeds: [{ x: 9, y: 9 }],
      },
      mask
    );
    assert.equal(holeClearedMask[9 * 20 + 9], 0);
    assert.equal(holeClearedMask[5 * 20 + 5], 255);
  });

  it('applyBrushMaskStroke erases and restores alpha non-destructively', () => {
    const img = makeTestImage(16, 16, [40, 120, 220]);
    const initialMask = new Uint8ClampedArray(16 * 16).fill(255);

    const erased = applyBrushMaskStroke(initialMask, img, 16, 16, 8, 8, 3, 'erase', 0.8);
    assert.equal(erased[8 * 16 + 8], 0);
    assert.equal(erased[0], 255);

    const restored = applyBrushMaskStroke(erased, img, 16, 16, 8, 8, 3, 'restore', 0.8);
    assert.equal(restored[8 * 16 + 8], 255);

    const composed = composeMaskedRgba(img, erased);
    assert.equal(composed[(8 * 16 + 8) * 4 + 3], 0);
    assert.equal(composed[3], 255);
  });
});
