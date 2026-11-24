import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProjectSlides,
  computeGlitchEnvelope,
  computeGlitchSlices,
  computePortalRadius,
  computeShowcaseImagePlacement,
  formatShortProjectTitle,
  parseFrameLabelFromUrl,
  stepSlideIndex,
  trimMinimalCaption,
} from './projectShowcaseMath';
import type { ProjectItem } from '../types';

function makeSampleProject(): ProjectItem {
  return {
    id: 'prj-01-aether-halo',
    title: 'Aether Acoustics — Halo ANC Studio Headphones',
    category: 'product',
    categoryLabel: 'Product Design & Hardware',
    client: 'Aether Audio Labs',
    year: '2026',
    heroImage: '/portfolio_assets/PRJ-01_Aether/PRJ-01_Hero.jpg',
    galleryImages: [
      '/portfolio_assets/PRJ-01_Aether/PRJ-01_Hero.jpg',
      '/portfolio_assets/PRJ-01_Aether/PRJ-01b_Macro_Hinge.jpg',
      '/portfolio_assets/PRJ-01_Aether/PRJ-01c_Exploded_Assembly.jpg',
    ],
    summary:
      'Precision over-ear acoustic monitoring headphones sculpted with titanium gimbal yolks and memory-foam micro-perforations for mastering studios.',
    creativeRationale: 'Engineered for studio clarity.',
    deliverables: ['NURBS STEP Masters', 'KeyShot CMF Archive'],
    materials: ['Grade-5 Titanium', 'Anodized Champagne Gold'],
    software: ['Rhino 8', 'Blender'],
    technicalSpecs: {
      polycount: '342,000 polys (Manufacturing CAD)',
      topologyType: 'NURBS & Sub-D Quads',
      textureResolution: '8K PBR',
      engineCompatibility: 'KeyShot, UE5',
    },
    featured: true,
  };
}

test('buildProjectSlides deduplicates hero and gallery images and derives clean frame labels', () => {
  const slides = buildProjectSlides(makeSampleProject());
  assert.equal(slides.length, 3);
  assert.equal(slides[0].frameLabel, 'HERO FRAME');
  assert.equal(slides[1].frameLabel, 'MACRO HINGE');
  assert.equal(slides[2].frameLabel, 'EXPLODED ASSEMBLY');
  assert.equal(slides[0].headline, 'AETHER ACOUSTICS');
  assert.equal(slides[0].metaRows.length, 3);
});

test('parseFrameLabelFromUrl cleans prefixes and extensions cleanly', () => {
  assert.equal(parseFrameLabelFromUrl('/a/PRJ-08_Exploded_View.jpg', 1), 'EXPLODED VIEW');
  assert.equal(parseFrameLabelFromUrl('/a/CH-02_View1_View_1___Textured_Portrait.jpg', 0), 'TEXTURED PORTRAIT');
  assert.equal(parseFrameLabelFromUrl('/a/PRJ-01_Hero.jpg', 0), 'HERO FRAME');
});

test('formatShortProjectTitle and trimMinimalCaption keep copy concise', () => {
  assert.equal(formatShortProjectTitle('Vespera — Precision Espresso Machine'), 'VESPERA');
  const trimmed = trimMinimalCaption(
    'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen',
    10
  );
  assert.equal(trimmed.split(' ').length, 10);
});

test('computePortalRadius blooms from 0 to full diagonal coverage at progress=1', () => {
  const aspect = 16 / 9;
  assert.equal(computePortalRadius(0, aspect), 0);
  const full = computePortalRadius(1, aspect);
  assert.ok(full > Math.hypot(aspect, 1), `Expected radius ${full} > viewport diagonal`);
  assert.ok(computePortalRadius(0.5, aspect) > 0 && computePortalRadius(0.5, aspect) < full);
});

test('computeGlitchEnvelope and computeGlitchSlices activate only during transitions', () => {
  assert.equal(computeGlitchEnvelope(0), 0);
  assert.equal(computeGlitchEnvelope(1), 0);
  const mid = computeGlitchEnvelope(0.5);
  assert.ok(mid > 0.9);
  assert.equal(computeGlitchSlices(1, 0).length, 0);
  const slices = computeGlitchSlices(4, mid);
  assert.equal(slices.length, 3);
});

test('stepSlideIndex wraps cleanly in both directions', () => {
  assert.equal(stepSlideIndex(0, -1, 4), 3);
  assert.equal(stepSlideIndex(3, 1, 4), 0);
  assert.equal(stepSlideIndex(1, 2, 4), 3);
  assert.equal(stepSlideIndex(0, 1, 1), 0);
});

test('computeShowcaseImagePlacement always fits uncropped inside safe bounds clear of left/bottom text', () => {
  for (const aspect of [16 / 9, 1, 3 / 4]) {
    const d = computeShowcaseImagePlacement(aspect, 1440, 900, false);
    assert.ok(d.bounds.left >= 0.289, `Desktop image left ${d.bounds.left} overlaps left text zone`);
    assert.ok(d.bounds.right <= 0.941, `Desktop image right ${d.bounds.right} exceeds right margin`);
    assert.ok(d.bounds.bottom >= 0.159 && d.bounds.top <= 0.881);
    // Verify aspect ratio preserved in pixels
    const pxAspect = ((d.bounds.right - d.bounds.left) * 1440) / ((d.bounds.top - d.bounds.bottom) * 900);
    assert.ok(Math.abs(pxAspect - aspect) < 0.001, `Expected aspect ${aspect}, got ${pxAspect}`);

    const m = computeShowcaseImagePlacement(aspect, 390, 844, false);
    assert.ok(m.bounds.left >= 0.059 && m.bounds.right <= 0.941);
    assert.ok(m.bounds.bottom >= 0.359, `Mobile image bottom ${m.bounds.bottom} overlaps lower-left text`);
    assert.ok(m.bounds.top <= 0.891);
  }
  const pure = computeShowcaseImagePlacement(16 / 9, 1440, 900, true);
  assert.ok(Math.abs(pure.centerX - 0.5) < 0.001, 'Pure view should center artwork horizontally');
});

