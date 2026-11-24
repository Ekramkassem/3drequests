import test from 'node:test';
import assert from 'node:assert/strict';
import {
  splitSectorTitle,
  buildRibbonSlots,
  computeRibbonCurvePoints,
  computeCardPhase,
  computeGridSlotRect,
  VANTE_CONSTANTS,
} from './vanteRibbonMath';
import type { ProjectItem } from '../types';

function makeProject(id: string, title: string, heroImage: string, extras: string[] = []): ProjectItem {
  return {
    id,
    title,
    category: 'product',
    categoryLabel: 'Product Design',
    client: 'Test Client',
    year: '2026',
    heroImage,
    galleryImages: [heroImage, ...extras],
    summary: 'Summary',
    creativeRationale: 'Precision crafted 3D geometry.',
    deliverables: ['STEP'],
    materials: ['Aluminum'],
    software: ['Blender', 'Moi3D'],
    technicalSpecs: {
      polycount: '100k',
      topologyType: 'Sub-D Quads',
      textureResolution: '4K PBR',
      engineCompatibility: 'Unreal Engine 5',
    },
    featured: false,
  };
}

test('splitSectorTitle splits single, pair, multi-word, and empty names dynamically', () => {
  assert.deepEqual(splitSectorTitle('Characters'), ['CHARACTERS', 'WORKS']);
  assert.deepEqual(splitSectorTitle('Product Design'), ['PRODUCT', 'DESIGN']);
  assert.deepEqual(splitSectorTitle('Animation & CGI'), ['ANIMATION &', 'CGI']);
  assert.deepEqual(splitSectorTitle('Custom Hyper Real Worlds'), ['CUSTOM HYPER', 'REAL WORLDS']);
  assert.deepEqual(splitSectorTitle('   '), ['STUDIO', 'WORKS']);
});

test('buildRibbonSlots returns 8 slots with active page projects first and tail projects filling 7 & 8', () => {
  const projects = Array.from({ length: 10 }, (_, i) =>
    makeProject(`p-${i}`, `Project ${i}`, `/img/${i}.jpg`)
  );

  const page0 = buildRibbonSlots(projects, 0);
  assert.equal(page0.length, 8);
  assert.deepEqual(
    page0.map((s) => s.title),
    ['Project 0', 'Project 1', 'Project 2', 'Project 3', 'Project 4', 'Project 5', 'Project 6', 'Project 7']
  );

  const page1 = buildRibbonSlots(projects, 1);
  assert.equal(page1.length, 8);
  assert.equal(page1[0].title, 'Project 6');
  assert.equal(page1[3].title, 'Project 9');
  // Wraps back to start of sector for remaining ribbon slots
  assert.equal(page1[4].title, 'Project 0');
});

test('buildRibbonSlots enriches small sectors (<8 works) with secondary gallery images', () => {
  const projects = [
    makeProject('a', 'Alpha', '/a-hero.jpg', ['/a-alt1.jpg', '/a-alt2.jpg']),
    makeProject('b', 'Beta', '/b-hero.jpg', ['/b-alt1.jpg']),
  ];
  const slots = buildRibbonSlots(projects, 0);
  assert.equal(slots.length, 8);
  assert.equal(slots[0].image, '/a-hero.jpg');
  assert.equal(slots[1].image, '/b-hero.jpg');
  assert.equal(slots[2].image, '/a-alt1.jpg');
  assert.equal(slots[3].image, '/a-alt2.jpg');
  assert.equal(slots[4].image, '/b-alt1.jpg');
  assert.equal(buildRibbonSlots([], 0).length, 0);
});

test('computeRibbonCurvePoints obeys Vante near-arc (5.4-7.6) and far-run (~24) depth envelope', () => {
  const pts = computeRibbonCurvePoints(160);
  assert.equal(pts.length, 161);
  const depths = pts.map((p) => -p.z);
  const minDepth = Math.min(...depths);
  const maxDepth = Math.max(...depths);
  assert.ok(minDepth >= 5.39 && minDepth <= 5.5, `Expected near depth ~5.4, got ${minDepth}`);
  assert.ok(maxDepth >= 23.9 && maxDepth <= 24.05, `Expected far depth ~24.0, got ${maxDepth}`);
});

test('computeCardPhase transitions cards from hidden -> ribbon -> grid and excludes cards 6 & 7 from grid', () => {
  const pathLength = 82;
  // At p = 0, before ribbon starts (RIB_A = 0.14), all cards hidden
  assert.equal(computeCardPhase(0, 0, pathLength, 8, 6).mode, 'hidden');
  // At p = 0.35 (mid-ribbon), card 0 is actively riding the rail
  assert.equal(computeCardPhase(0.35, 0, pathLength, 8, 6).mode, 'ribbon');
  // At p = 0.96, cards 0..5 have landed cleanly in the 3x2 grid (q = 1)
  for (let i = 0; i < 6; i++) {
    const res = computeCardPhase(0.96, i, pathLength, 8, 6);
    assert.equal(res.mode, 'grid');
    assert.equal(res.q, 1);
  }
  // Cards 6 and 7 appear only on the ribbon and never land in the 3x2 grid
  assert.equal(computeCardPhase(0.96, 6, pathLength, 8, 6).mode, 'hidden');
  assert.equal(computeCardPhase(0.96, 7, pathLength, 8, 6).mode, 'hidden');
});

test('computeGridSlotRect switches cleanly between 3x2 desktop and 2x3 portrait layouts', () => {
  const tanH = Math.tan((VANTE_CONSTANTS.FOV * Math.PI) / 360);
  const desktopCard3 = computeGridSlotRect(3, 16 / 9, tanH);
  assert.equal(desktopCard3.c, 0);
  assert.equal(desktopCard3.r, 1);

  const portraitCard2 = computeGridSlotRect(2, 0.5, tanH);
  assert.equal(portraitCard2.c, 0);
  assert.equal(portraitCard2.r, 1);
});
