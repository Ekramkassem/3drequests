import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVektorSlots,
  computeCardPoint,
  computeVektorGridRect,
  findCenterCardIndex,
  formatVektorCode,
  generateScrambleCode,
  getStripPitch,
  getVirtualSlotForPoolMesh,
  stepStripVerticalScroll,
  wrapSlotIndex,
  wrapStripX,
  VEKTOR_CONSTANTS,
} from './vektorGalleryMath';
import type { ProjectItem } from '../types';

function makeProject(id: string, title: string, heroImage: string, extras: string[] = []): ProjectItem {
  return {
    id,
    title,
    category: 'industrial',
    categoryLabel: 'Industrial CAD',
    client: 'Test Studio',
    year: '2026',
    heroImage,
    galleryImages: [heroImage, ...extras],
    summary: 'Precision CAD engineering deliverable.',
    creativeRationale: 'High tolerance NURBS design.',
    deliverables: ['STEP'],
    materials: ['Anodized Aluminum'],
    software: ['SolidWorks', 'Blender'],
    technicalSpecs: {
      polycount: '240k',
      topologyType: 'NURBS',
      textureResolution: '4K PBR',
      engineCompatibility: 'KeyShot',
    },
    featured: false,
  };
}

test('formatVektorCode produces clean uppercase monospace labels from arbitrary project titles', () => {
  assert.equal(formatVektorCode('Atlas-6 — Six-Axis Collaborative Robot', 0), 'ATLAS 6');
  assert.equal(formatVektorCode('Aether Acoustics Halo', 1), 'AETHER ACOUST');
  assert.equal(formatVektorCode('Monolith', 2), 'MONOLITH');
  assert.equal(formatVektorCode('   ', 4), 'WRK 05');
});

test('buildVektorSlots preserves ALL projects in a sector without capping at 10', () => {
  const manyProjects = Array.from({ length: 55 }, (_, i) =>
    makeProject(`p-${i}`, `Industrial Unit ${i + 1}`, `/img-${i}.jpg`)
  );
  const slots = buildVektorSlots(manyProjects);
  assert.equal(slots.length, 55);
  assert.equal(slots[0].image, '/img-0.jpg');
  assert.equal(slots[14].image, '/img-14.jpg');
  assert.equal(slots[54].image, '/img-54.jpg');
  assert.equal(buildVektorSlots([]).length, 0);
});

test('getVirtualSlotForPoolMesh assigns contiguous virtual indices around center without mid-screen jumps', () => {
  const poolSize = VEKTOR_CONSTANTS.POOL_SIZE;
  const center0 = Array.from({ length: poolSize }, (_, m) => getVirtualSlotForPoolMesh(m, 0, poolSize)).sort(
    (a, b) => a - b
  );
  assert.deepEqual(center0, [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6]);

  // Advancing center by 1 should keep 12 of 13 meshes pinned to their exact same virtual index!
  let unchanged = 0;
  for (let m = 0; m < poolSize; m++) {
    if (getVirtualSlotForPoolMesh(m, 0, poolSize) === getVirtualSlotForPoolMesh(m, 1, poolSize)) {
      unchanged++;
    }
  }
  assert.equal(unchanged, poolSize - 1);
  assert.equal(wrapSlotIndex(-1, 55), 54);
  assert.equal(wrapSlotIndex(55, 55), 0);
  assert.equal(wrapSlotIndex(70, 55), 15);
});

test('wrapStripX wraps infinitely across 30 meshes without gaps', () => {
  const span = VEKTOR_CONSTANTS.TOTAL_MESHES * VEKTOR_CONSTANTS.PITCH_RATIO;
  const x0 = wrapStripX(0, 0);
  assert.equal(x0, 0);
  const xWrapped = wrapStripX(0, span);
  assert.ok(Math.abs(xWrapped) < 1e-9);
  const xNeg = wrapStripX(29, 0);
  assert.ok(Math.abs(xNeg + VEKTOR_CONSTANTS.PITCH_RATIO) < 1e-6);
});

test('computeCardPoint reproduces Vektor smile band heights (tallest at center, shorter & lifted at edges)', () => {
  const W = 1440;
  const H = 900;
  const dummyGrid = computeVektorGridRect(0, W, H);

  const centerTop = computeCardPoint(0, 0, -0.5, W, H, 1, 0, dummyGrid);
  const centerBot = computeCardPoint(0, 0, 0.5, W, H, 1, 0, dummyGrid);
  const centerRatio = (centerBot.y - centerTop.y) / H;
  assert.ok(centerRatio > 0.43 && centerRatio < 0.45, `Expected ~44% H at center, got ${centerRatio}`);

  const outerTop = computeCardPoint(0.45, 0, -0.5, W, H, 1, 0, dummyGrid);
  const outerBot = computeCardPoint(0.45, 0, 0.5, W, H, 1, 0, dummyGrid);
  const outerRatio = (outerBot.y - outerTop.y) / H;
  assert.ok(outerRatio > 0.32 && outerRatio < 0.35, `Expected ~33.7% H at far edge, got ${outerRatio}`);
  // Outer card top lifts upward (smaller y) compared to center card top
  assert.ok(outerTop.y < centerTop.y);
});

test('mobile curved strip and 2x5 grid have zero overlapping cards and stay inside safe viewport bounds', () => {
  const W = 390;
  const H = 844;
  const pitch = getStripPitch(W);
  assert.equal(pitch, VEKTOR_CONSTANTS.MOBILE_PITCH_RATIO);

  // Adjacent strip cards must have positive horizontal separation (no overlap!)
  const dummyGrid = computeVektorGridRect(0, W, H);
  const uX0 = wrapStripX(0, 0, pitch);
  const uX1 = wrapStripX(1, 0, pitch);
  const c0Right = computeCardPoint(uX0, 0.5, 0, W, H, 1, 0, dummyGrid).x;
  const c1Left = computeCardPoint(uX1, -0.5, 0, W, H, 1, 0, dummyGrid).x;
  assert.ok(c1Left - c0Right >= 10, `Expected >=10px gap on mobile strip, got ${c1Left - c0Right}`);

  // All 10 mobile 2x5 grid rects must fit inside safe bounds with zero overlap
  const rects = Array.from({ length: 10 }, (_, i) => computeVektorGridRect(i, W, H));
  for (const r of rects) {
    assert.ok(r.cy - r.h / 2 >= 120, 'Top of mobile grid must clear top nav');
    assert.ok(r.cy + r.h / 2 <= H - 80, 'Bottom of mobile grid must clear footer & pagination');
    assert.ok(r.cx - r.w / 2 >= 16 && r.cx + r.w / 2 <= W - 16, 'Sides must stay inside viewport');
  }
  // Check pairwise non-overlap across all 10 mobile grid cards
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      const sepX = Math.abs(a.cx - b.cx) - (a.w + b.w) / 2;
      const sepY = Math.abs(a.cy - b.cy) - (a.h + b.h) / 2;
      assert.ok(sepX >= 8 || sepY >= 12, `Mobile grid cards ${i} and ${j} overlap (${sepX}, ${sepY})`);
    }
  }
});

test('findCenterCardIndex tracks center card accurately across any sector size', () => {
  assert.equal(findCenterCardIndex(0, VEKTOR_CONSTANTS.PITCH_RATIO, 10).uniqueIndex, 0);
  assert.equal(findCenterCardIndex(VEKTOR_CONSTANTS.PITCH_RATIO * 3, VEKTOR_CONSTANTS.PITCH_RATIO, 10).uniqueIndex, 3);
  assert.equal(findCenterCardIndex(VEKTOR_CONSTANTS.PITCH_RATIO * 12, VEKTOR_CONSTANTS.PITCH_RATIO, 10).uniqueIndex, 2);
  // Large 55-work sector does NOT wrap at 10 — reaches work #12, #41, #54 cleanly!
  assert.equal(findCenterCardIndex(VEKTOR_CONSTANTS.PITCH_RATIO * 12, VEKTOR_CONSTANTS.PITCH_RATIO, 55).uniqueIndex, 12);
  assert.equal(findCenterCardIndex(VEKTOR_CONSTANTS.PITCH_RATIO * 41, VEKTOR_CONSTANTS.PITCH_RATIO, 55).uniqueIndex, 41);
  assert.equal(findCenterCardIndex(-VEKTOR_CONSTANTS.PITCH_RATIO, VEKTOR_CONSTANTS.PITCH_RATIO, 55).uniqueIndex, 54);
});

test('generateScrambleCode returns 2-3 chars, space, 3-4 uppercase alphanumeric chars', () => {
  for (let i = 0; i < 20; i++) {
    const code = generateScrambleCode();
    assert.match(code, /^[A-Z0-9]{2,3} [A-Z0-9]{3,4}$/);
  }
});

test('stepStripVerticalScroll reveals all 56 works before releasing downward and rewinds cleanly before releasing upward', () => {
  const pitch = VEKTOR_CONSTANTS.PITCH_RATIO;
  const totalSlots = 56;
  let targetPos = 0;
  let currentPos = 0;
  let overscroll = 0;
  let releasedAtStep = -1;

  // Scroll downward in 100px notches; must intercept all the way until work #56 (index 55) is reached!
  for (let i = 0; i < 120; i++) {
    const res = stepStripVerticalScroll({
      targetPos,
      currentPos,
      pitch,
      totalSlots,
      deltaPx: 100,
      edgeOverscroll: overscroll,
      pxPerCard: 135,
      edgeReleaseThreshold: 180,
    });
    targetPos = res.nextTargetPos;
    currentPos = targetPos; // simulate settled strip
    overscroll = res.nextEdgeOverscroll;
    if (!res.intercept) {
      releasedAtStep = i;
      break;
    }
  }

  assert.ok(releasedAtStep > 70, `Should not release before revealing all 56 works (released at step ${releasedAtStep})`);
  assert.equal(findCenterCardIndex(targetPos, pitch, totalSlots).uniqueIndex, 55);

  // Scrolling back up from work #56 must intercept all the way back to work #1 (index 0) before releasing upward
  overscroll = 0;
  let upReleasedAt = -1;
  for (let i = 0; i < 120; i++) {
    const res = stepStripVerticalScroll({
      targetPos,
      currentPos,
      pitch,
      totalSlots,
      deltaPx: -100,
      edgeOverscroll: overscroll,
      pxPerCard: 135,
      edgeReleaseThreshold: 180,
    });
    targetPos = res.nextTargetPos;
    currentPos = targetPos;
    overscroll = res.nextEdgeOverscroll;
    if (!res.intercept) {
      upReleasedAt = i;
      break;
    }
  }

  assert.ok(upReleasedAt > 70, `Should not release upward before returning to work #1 (released at ${upReleasedAt})`);
  assert.equal(findCenterCardIndex(targetPos, pitch, totalSlots).uniqueIndex, 0);
});
