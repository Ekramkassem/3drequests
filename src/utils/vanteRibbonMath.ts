import { ProjectItem } from '../types.ts';

export interface RibbonCardSlot {
  title: string;
  image: string;
  project: ProjectItem;
}

export interface RibbonCurvePoint {
  x: number;
  y: number;
  z: number;
}

export interface GridSlotRect {
  x: number;
  y: number;
  w: number;
  h: number;
  vw: number;
  vh: number;
  c: number;
  r: number;
}

export const VANTE_CONSTANTS = {
  CARD_W: 2.1,
  CARD_H: 1.32,
  GAP: 0.03,
  STEP: 2.1 + 0.03,
  NX: 28,
  NY: 3,
  GZ: 8,
  FOV: 35,
  SAMPLES: 1200,
  PH0: -1.5,
  PH1: Math.PI * 2 + 1.35,
  RIB_A: 0.14,
  RIB_B: 0.63,
  TOTAL_RIBBON_CARDS: 8,
} as const;

export const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothEase = (t: number): number => t * t * (3 - 2 * t);
export const cubicOut = (t: number): number => 1 - (1 - t) ** 3;
export const span = (p: number, a: number, b: number): number => clamp((p - a) / (b - a));

/**
 * Dynamically splits ANY sector name into two balanced headline lines
 * so the two-part opposite-sliding Vante headline always works even if sectors are renamed later.
 */
export function splitSectorTitle(name: string): [string, string] {
  const clean = name.trim();
  if (!clean) return ['STUDIO', 'WORKS'];
  const words = clean.split(/\s+/);
  if (words.length === 1) {
    return [words[0].toUpperCase(), 'WORKS'];
  }
  if (words.length === 2) {
    return [words[0].toUpperCase(), words[1].toUpperCase()];
  }
  const mid = Math.ceil(words.length / 2);
  return [
    words.slice(0, mid).join(' ').toUpperCase(),
    words.slice(mid).join(' ').toUpperCase(),
  ];
}

/**
 * Dynamically builds 8 ribbon slots strictly from the active sector's projects.
 * First 6 slots land in the calm 3x2 grid; slots 7 & 8 fly exclusively through the 3D spiral ribbon.
 */
export function buildRibbonSlots(
  projects: ProjectItem[],
  pageIndex: number,
  totalSlots: number = VANTE_CONSTANTS.TOTAL_RIBBON_CARDS
): RibbonCardSlot[] {
  if (projects.length === 0) return [];

  const totalPages = Math.max(1, Math.ceil(projects.length / 6));
  const safePage = clamp(Math.floor(pageIndex), 0, totalPages - 1);
  const pageStart = safePage * 6;
  const pageProjects = projects.slice(pageStart, pageStart + 6);
  const pool: RibbonCardSlot[] = [];

  // 1. Current page's up to 6 projects first (these land in the 3x2 grid)
  for (const p of pageProjects) {
    pool.push({
      title: p.title,
      image: p.heroImage,
      project: p,
    });
  }

  // 2. Remaining projects in the same sector for ribbon tail slots
  const remainingProjects = [
    ...projects.slice(pageStart + 6),
    ...projects.slice(0, pageStart),
  ];
  for (const p of remainingProjects) {
    if (pool.length >= totalSlots) break;
    pool.push({
      title: p.title,
      image: p.heroImage,
      project: p,
    });
  }

  // 3. If sector has fewer than 8 total projects, enrich with its projects' secondary gallery views
  if (pool.length < totalSlots) {
    for (const p of projects) {
      for (const img of p.galleryImages?.slice(1) || []) {
        if (pool.length >= totalSlots) break;
        if (img) {
          pool.push({
            title: p.title,
            image: img,
            project: p,
          });
        }
      }
      if (pool.length >= totalSlots) break;
    }
  }

  // 4. Guarantee `totalSlots` filled ribbon slots
  const slots: RibbonCardSlot[] = [];
  for (let i = 0; i < totalSlots; i++) {
    slots.push(pool[i % pool.length]);
  }
  return slots;
}

/**
 * Generates the exact 161 control points for the fixed Vante spiral Catmull-Rom rail.
 * Near pass stays shallow (5.4 - 7.6 units from camera), far pass reaches 24 units away.
 */
export function computeRibbonCurvePoints(segments = 160): RibbonCurvePoint[] {
  const pts: RibbonCurvePoint[] = [];
  const { PH0, PH1 } = VANTE_CONSTANTS;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const ph = mix(PH0, PH1, t);
    const cs = Math.cos(ph);
    const u = 2 * t - 1;
    const depth = cs > 0 ? 7.6 + 16.4 * cs ** 0.9 : 7.6 + 2.2 * cs;
    const edge = 0.84 + 0.5 * span(0.14 - t, 0, 0.14) + 0.8 * span(t, 0.84, 1);
    pts.push({
      x: edge * Math.sin(ph) * depth * 0.561,
      y: 0.5 * Math.sign(u) * Math.abs(u) ** 1.4 * depth * 0.63,
      z: -depth,
    });
  }
  return pts;
}

/**
 * Evaluates a single card's state (`hidden`, `ribbon`, or `grid`) from single scroll progress `p`.
 */
export function computeCardPhase(
  p: number,
  cardIndex: number,
  pathLength: number,
  totalCards: number,
  gridCapacity: number
): { mode: 'hidden' | 'ribbon' | 'grid'; head: number; q: number } {
  const { RIB_A, RIB_B, STEP, CARD_W } = VANTE_CONSTANTS;
  const pr = span(p, RIB_A, RIB_B);
  const head = mix(0, pathLength + totalCards * STEP, pr);
  const s = head - cardIndex * STEP;
  const end = pathLength - CARD_W;

  if (s < end) {
    return {
      mode: s > CARD_W ? 'ribbon' : 'hidden',
      head,
      q: 0,
    };
  }

  if (cardIndex < gridCapacity) {
    const st = mix(RIB_A, RIB_B, (end + cardIndex * STEP) / (pathLength + totalCards * STEP));
    const q = cubicOut(span(p, st, st + 0.13));
    return {
      mode: q > 0.001 ? 'grid' : 'hidden',
      head,
      q,
    };
  }

  return { mode: 'hidden', head, q: 0 };
}

/**
 * Computes responsive 3x2 (or 2x3 when aspect < 0.9) grid slot coordinates at z = -GZ.
 */
export function computeGridSlotRect(
  cardIndex: number,
  aspect: number,
  tanH: number
): GridSlotRect {
  const { GZ, CARD_W, CARD_H } = VANTE_CONSTANTS;
  const cols = aspect < 0.9 ? 2 : 3;
  const rows = aspect < 0.9 ? 3 : 2;
  const vh = 2 * GZ * tanH;
  const vw = vh * aspect;
  const gw = vw * (cols === 3 ? 0.74 : 0.88);
  const gap = gw * 0.017;
  const cw = (gw - gap * (cols - 1)) / cols;
  const ch = cw / (CARD_W / CARD_H);
  const gh = ch * rows + gap * 1.6 * (rows - 1);
  const c = cardIndex % cols;
  const r = Math.floor(cardIndex / cols);
  return {
    x: -gw / 2 + cw / 2 + c * (cw + gap),
    y: gh / 2 - ch / 2 - r * (ch + gap * 1.6),
    w: cw,
    h: ch,
    vw,
    vh,
    c,
    r,
  };
}
