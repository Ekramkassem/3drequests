import { ProjectItem } from '../types.ts';
import { toCloudinaryThumbnailUrl } from './cloudinaryUpload.ts';

export interface VektorCardSlot {
  index: number;
  code: string;
  title: string;
  description: string;
  image: string;
  project: ProjectItem;
}

export interface VektorCardPoint {
  x: number;
  y: number;
  w: number;
  h: number;
  topY: number;
  botY: number;
}

export interface VektorGridRect {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export type VektorPaletteId = 'BLACK' | 'RED' | 'GREEN' | 'YELLOW' | 'BLUE';

export const VEKTOR_PALETTES: Record<VektorPaletteId, [number, number, number]> = {
  BLACK: [0.055, 0.055, 0.065],
  RED: [0.085, 0.05, 0.06],
  GREEN: [0.059, 0.055, 0.078],
  YELLOW: [0.08, 0.075, 0.05],
  BLUE: [0.05, 0.06, 0.09],
};

export const VEKTOR_CONSTANTS = {
  UNIQUE_CARDS: 10,
  GRID_PAGE_SIZE: 10,
  POOL_SIZE: 13,
  COPIES: 3,
  TOTAL_MESHES: 30,
  CARD_W_RATIO: 0.174,
  GAP_RATIO: 0.0046,
  PITCH_RATIO: 0.1786, // desktop CARD_W + GAP
  MOBILE_CARD_W_RATIO: 0.46,
  MOBILE_GAP_RATIO: 0.032,
  MOBILE_PITCH_RATIO: 0.492, // mobile CARD_W + GAP (guarantees clean separation on phones)
  MOBILE_BREAKPOINT: 760,
} as const;

export function getStripPitch(W: number): number {
  return W < VEKTOR_CONSTANTS.MOBILE_BREAKPOINT
    ? VEKTOR_CONSTANTS.MOBILE_PITCH_RATIO
    : VEKTOR_CONSTANTS.PITCH_RATIO;
}

export const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));

export const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Wraps any unbounded integer virtual slot index cleanly into [0, totalSlots - 1].
 */
export function wrapSlotIndex(virtualIndex: number, totalSlots: number): number {
  if (totalSlots <= 0) return 0;
  return ((virtualIndex % totalSlots) + totalSlots) % totalSlots;
}

/**
 * Maps a fixed pooled mesh index (0..poolSize-1) to the unique unbounded virtual card
 * index closest to `centerVirtualIdx` satisfying `v ≡ poolIndex (mod poolSize)`.
 * Guarantees zero mid-screen recycling: each card glides cleanly across the entire
 * viewport before recycling off-screen to the incoming side.
 */
export function getVirtualSlotForPoolMesh(
  poolIndex: number,
  centerVirtualIdx: number,
  poolSize: number = VEKTOR_CONSTANTS.POOL_SIZE
): number {
  const half = Math.floor(poolSize / 2);
  const minV = centerVirtualIdx - half;
  const rem = (((poolIndex - minV) % poolSize) + poolSize) % poolSize;
  return minV + rem;
}

/**
 * Wraps a horizontal strip offset infinitely over [-span/2, +span/2].
 */
export function wrapStripX(
  rawIndex: number,
  pos: number,
  pitch: number = VEKTOR_CONSTANTS.PITCH_RATIO,
  totalMeshes: number = VEKTOR_CONSTANTS.TOTAL_MESHES
): number {
  const span = totalMeshes * pitch;
  const half = span / 2;
  let x = (rawIndex * pitch - pos) % span;
  if (x < -half) x += span;
  if (x > half) x -= span;
  return x;
}

/**
 * Generates a crisp Vektor-style uppercase monospace display label from any project title.
 * Works dynamically even if project titles are edited later.
 */
export function formatVektorCode(title: string, fallbackIndex: number): string {
  const cleaned = title
    .replace(/[—–\-:/|]+/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .trim()
    .toUpperCase();

  if (!cleaned) {
    return `WRK ${String(fallbackIndex + 1).padStart(2, '0')}`;
  }

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0].slice(0, 10);
  }
  const first = words[0].slice(0, 6);
  const second = words[1].slice(0, 6);
  return `${first} ${second}`;
}

/**
 * Builds Vektor gallery card slots for ALL projects in the selected sector (no hard cap).
 */
export function buildVektorSlots(projects: ProjectItem[]): VektorCardSlot[] {
  if (projects.length === 0) return [];

  return projects.map((project, index) => ({
    index,
    code: formatVektorCode(project.title, index),
    title: project.title,
    description: project.summary,
    image: toCloudinaryThumbnailUrl(project.heroImage, Boolean(project.removeHeroBackground)),
    project,
  }));
}

/**
 * Computes the centered 5x2 (desktop) or 2x5 (mobile) grid layout rect in CSS pixels (origin top-left)
 * for page-local card index 0..9.
 */
export function computeVektorGridRect(
  pageSlotIndex: number,
  W: number,
  H: number
): VektorGridRect {
  const isMobile = W < VEKTOR_CONSTANTS.MOBILE_BREAKPOINT;

  if (isMobile) {
    const cols = 2;
    const rows = 5;
    const topSafe = 132;
    const botSafe = Math.max(H - 104, topSafe + 240);
    const safeH = botSafe - topSafe;
    const gapX = Math.max(W * 0.045, 14);
    const gapY = Math.max(H * 0.024, 18);
    const maxRowH = (safeH - (rows - 1) * gapY) / rows;
    const h = Math.max(maxRowH, 46);
    const w = Math.min((W - 44 - gapX) / cols, h * 1.15);

    const totalW = cols * w + (cols - 1) * gapX;
    const totalH = rows * h + (rows - 1) * gapY;

    const c = pageSlotIndex % cols;
    const r = Math.floor(pageSlotIndex / cols);

    const cx = (W - totalW) / 2 + w / 2 + c * (w + gapX);
    const cy = topSafe + (safeH - totalH) / 2 + h / 2 + r * (h + gapY);

    return { cx, cy, w, h };
  }

  const cols = 5;
  const rows = 2;
  const w = W * 0.122;
  const h = w / 0.68;
  const gapX = W * 0.018;
  const gapY = H * 0.036;

  const totalW = cols * w + (cols - 1) * gapX;
  const totalH = rows * h + (rows - 1) * gapY;

  const c = pageSlotIndex % cols;
  const r = Math.floor(pageSlotIndex / cols);

  const cx = (W - totalW) / 2 + w / 2 + c * (w + gapX);
  const cy = (H - totalH) / 2 + h / 2 + r * (h + gapY) + H * 0.032;

  return { cx, cy, w, h };
}

/**
 * Exact CPU mirror of the Vektor Lab smile-band vertex shader!
 * Coordinates are in CSS pixels with y=0 at top of viewport.
 * u in [-0.5, 0.5] (left to right), v in [-0.5, 0.5] (top to bottom: -0.5 = top edge, +0.5 = bottom edge).
 */
export function computeCardPoint(
  uX: number,
  u: number,
  v: number,
  W: number,
  H: number,
  hoverScale: number,
  gridMix: number,
  gridRect: VektorGridRect
): { x: number; y: number; cardW: number; cardH: number } {
  const isMobile = W < VEKTOR_CONSTANTS.MOBILE_BREAKPOINT;
  const distMult = isMobile ? 0.82 : 1.0;
  const cardW = W * (isMobile ? VEKTOR_CONSTANTS.MOBILE_CARD_W_RATIO : VEKTOR_CONSTANTS.CARD_W_RATIO);
  const centerX = W * 0.5 + uX * W;
  const vx = centerX + u * cardW * hoverScale;
  const dxn = Math.abs((vx - W * 0.5) / Math.max(W, 1));

  const topBase = isMobile ? 0.23 : 0.217;
  const botBase = isMobile ? 0.59 : 0.659;

  const topY = H * (topBase - 0.03 * smoothstep(0.3, 0.45, dxn * distMult));
  const botY = H * (botBase - 0.135 * smoothstep(0.12, 0.39, Math.abs(uX) * distMult));

  const midY = (topY + botY) * 0.5;
  const cardH = Math.max(botY - topY, 1);
  const vy = midY + v * cardH * hoverScale;

  // Mix toward grid rect when LIST/GRID is toggled
  const gx = gridRect.cx + u * gridRect.w * hoverScale;
  const gy = gridRect.cy + v * gridRect.h * hoverScale;

  return {
    x: mix(vx, gx, gridMix),
    y: mix(vy, gy, gridMix),
    cardW: mix(cardW, gridRect.w, gridMix),
    cardH: mix(cardH, gridRect.h, gridMix),
  };
}

/**
 * Finds the virtual index and wrapped unique slot index closest to screen center (x = 0)
 * for any arbitrary number of sector works `totalSlots`.
 */
export function findCenterCardIndex(
  pos: number,
  pitch: number = VEKTOR_CONSTANTS.PITCH_RATIO,
  totalSlots: number = VEKTOR_CONSTANTS.UNIQUE_CARDS
): { virtualIndex: number; uniqueIndex: number; offsetX: number } {
  const safePitch = Math.max(pitch, 1e-6);
  const virtualIndex = Math.round(pos / safePitch);
  const uniqueIndex = wrapSlotIndex(virtualIndex, Math.max(totalSlots, 1));
  const offsetX = virtualIndex * safePitch - pos;
  return {
    virtualIndex,
    uniqueIndex,
    offsetX,
  };
}

const SCRAMBLE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/**
 * Generates a Vektor-style random scramble code: 2-3 chars, space, 3-4 chars (e.g. "X5 F6A", "4HL 901W").
 */
export function generateScrambleCode(rng: () => number = Math.random): string {
  const lenA = rng() < 0.5 ? 2 : 3;
  const lenB = rng() < 0.5 ? 3 : 4;
  let a = '';
  let b = '';
  for (let i = 0; i < lenA; i++) {
    a += SCRAMBLE_CHARS[Math.floor(rng() * SCRAMBLE_CHARS.length)];
  }
  for (let i = 0; i < lenB; i++) {
    b += SCRAMBLE_CHARS[Math.floor(rng() * SCRAMBLE_CHARS.length)];
  }
  return `${a} ${b}`;
}

export interface VerticalStripScrollInput {
  targetPos: number;
  currentPos: number;
  pitch: number;
  totalSlots: number;
  deltaPx: number;
  edgeOverscroll: number;
  pxPerCard?: number;
  edgeReleaseThreshold?: number;
}

export interface VerticalStripScrollResult {
  /** True when the gallery should call preventDefault() and stay pinned on screen */
  intercept: boolean;
  /** Next strip target position in normalized viewport units */
  nextTargetPos: number;
  /** Updated signed overscroll accumulator at the start/end boundary */
  nextEdgeOverscroll: number;
  /** Normalized progress in [0, 1] across the active sector (0 = first work, 1 = last work) */
  sectorProgress: number;
}

/**
 * Advances or rewinds the curved gallery strip via vertical mouse wheel or vertical touch swipe
 * across ALL works in the active sector (work 1 -> work N) before releasing to native page scroll.
 * Preserves compatibility with arbitrary horizontal-drag offsets by operating on the current lap.
 */
export function stepStripVerticalScroll(
  input: VerticalStripScrollInput
): VerticalStripScrollResult {
  const {
    targetPos,
    currentPos,
    pitch,
    totalSlots,
    deltaPx,
    edgeOverscroll,
    pxPerCard = 135,
    edgeReleaseThreshold = 180,
  } = input;

  if (totalSlots <= 1 || Math.abs(deltaPx) < 0.01) {
    return {
      intercept: false,
      nextTargetPos: targetPos,
      nextEdgeOverscroll: 0,
      sectorProgress: totalSlots <= 1 ? 1 : 0,
    };
  }

  const safePitch = Math.max(pitch, 1e-6);
  const targetCard = targetPos / safePitch;
  const currentCard = currentPos / safePitch;

  // Determine the current lap [minCard, maxCard] corresponding to works 0..(totalSlots - 1)
  const lapIndex = Math.floor((targetCard + 1e-6) / totalSlots);
  const minCard = lapIndex * totalSlots;
  const maxCard = minCard + totalSlots - 1;
  const spanCards = Math.max(totalSlots - 1, 1);

  if (deltaPx > 0) {
    // Scrolling DOWN -> advance toward last work in sector
    if (targetCard < maxCard - 0.01) {
      const nextCard = Math.min(targetCard + deltaPx / pxPerCard, maxCard);
      return {
        intercept: true,
        nextTargetPos: nextCard * safePitch,
        nextEdgeOverscroll: 0,
        sectorProgress: clamp((nextCard - minCard) / spanCards, 0, 1),
      };
    }

    // Wait until visual strip has arrived near the last work before starting boundary release
    if (maxCard - currentCard > 0.65) {
      return {
        intercept: true,
        nextTargetPos: maxCard * safePitch,
        nextEdgeOverscroll: 0,
        sectorProgress: 1,
      };
    }

    const nextOverscroll = Math.max(0, edgeOverscroll) + deltaPx;
    if (nextOverscroll < edgeReleaseThreshold) {
      return {
        intercept: true,
        nextTargetPos: maxCard * safePitch,
        nextEdgeOverscroll: nextOverscroll,
        sectorProgress: 1,
      };
    }

    return {
      intercept: false,
      nextTargetPos: maxCard * safePitch,
      nextEdgeOverscroll: edgeReleaseThreshold,
      sectorProgress: 1,
    };
  } else {
    // Scrolling UP -> rewind toward first work in sector
    if (targetCard > minCard + 0.01) {
      const nextCard = Math.max(targetCard + deltaPx / pxPerCard, minCard);
      return {
        intercept: true,
        nextTargetPos: nextCard * safePitch,
        nextEdgeOverscroll: 0,
        sectorProgress: clamp((nextCard - minCard) / spanCards, 0, 1),
      };
    }

    // Wait until visual strip has arrived near the first work before starting upward release
    if (currentCard - minCard > 0.65) {
      return {
        intercept: true,
        nextTargetPos: minCard * safePitch,
        nextEdgeOverscroll: 0,
        sectorProgress: 0,
      };
    }

    const nextOverscroll = Math.min(0, edgeOverscroll) + deltaPx;
    if (Math.abs(nextOverscroll) < edgeReleaseThreshold) {
      return {
        intercept: true,
        nextTargetPos: minCard * safePitch,
        nextEdgeOverscroll: nextOverscroll,
        sectorProgress: 0,
      };
    }

    return {
      intercept: false,
      nextTargetPos: minCard * safePitch,
      nextEdgeOverscroll: -edgeReleaseThreshold,
      sectorProgress: 0,
    };
  }
}


