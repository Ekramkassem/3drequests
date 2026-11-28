import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { PortfolioCategory, ProjectItem } from '../../types.ts';
import {
  VEKTOR_CONSTANTS,
  VEKTOR_PALETTES,
  type VektorCardSlot,
  type VektorPaletteId,
  buildVektorSlots,
  clamp,
  computeCardPoint,
  computeVektorGridRect,
  findCenterCardIndex,
  generateScrambleCode,
  getStripPitch,
  getVirtualSlotForPoolMesh,
  stepStripVerticalScroll,
  wrapSlotIndex,
} from '../../utils/vektorGalleryMath.ts';
import { createSafeWebGLRenderer } from '../../utils/webglSupport.ts';
import { soundFX } from '../../utils/soundFX.ts';

export interface VektorSectorCategoryMeta {
  id: PortfolioCategory;
  label: string;
  count: number;
  subtitle: string;
}

interface VektorSectorGalleryProps {
  sectorId: PortfolioCategory;
  sectorName: string;
  sectorSubtitle: string;
  projects: ProjectItem[];
  categories: VektorSectorCategoryMeta[];
  /** 0..1 visibility factor from parent sticky transition right after the Vante ribbon finishes */
  visibility: number;
  /** External scroll delta injected when user scrolls vertically past the ribbon end */
  externalScrollDeltaRef: React.MutableRefObject<number>;
  /** Incremented whenever the gallery enters view from the ribbon so the intro 5x7 block-reveal plays */
  revealNonce: number;
  onSelectCategory: (cat: PortfolioCategory) => void;
  onSelectProject: (project: ProjectItem) => void;
  onRequestClick: () => void;
  onReplayRibbon: () => void;
  /** Keeps the parent sticky runway scroll synced (0..1 -> p in [0.75, 0.995]) while wheel/touch traverses all works */
  onProgressSync?: (sectorProgress: number) => void;
  /** When true, integrates cleanly inside a landing page section without irrelevant sector-switcher/ribbon buttons */
  embeddedOfferMode?: boolean;
  /** Optional starting color palette for the glass rim & radial glow */
  defaultPalette?: VektorPaletteId;
}

interface VektorMeshCard {
  poolIndex: number;
  virtualIndex: number;
  slotIndex: number;
  boundImageUrl: string;
  mesh: THREE.Mesh | null;
  geo: THREE.PlaneGeometry | null;
  mat: THREE.ShaderMaterial | null;
  uX: number;
  copyFade: number;
  wasVisible: boolean;
  revealStart: number;
  revealDelay: number;
  hoverAmount: number;
}

interface TextureCacheEntry {
  tex: THREE.Texture | null;
  aspect: number;
  loading: boolean;
  failed: boolean;
  lastUsed: number;
}


// ---------------- PASS 1: BACKGROUND QUAD SHADER ----------------
const BG_VS = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
  }
`;

const BG_FS = `
  precision highp float;
  uniform vec3 uBase;
  uniform float uTime;
  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    float dist = length((vUv - 0.5) * vec2(1.4, 1.0));
    vec3 col = uBase * (1.0 + 0.25 * clamp(1.0 - dist, 0.0, 1.0));
    float grain = (hash12(vUv * 900.0 + fract(uTime * 0.37)) - 0.5) * 0.012;
    // Semi-transparent center so the site's animated video background shows through while scrolling,
    // deepening gently toward the outer glass-slab perimeter
    float bgAlpha = mix(0.16, 0.62, smoothstep(0.22, 0.96, dist));
    gl_FragColor = vec4(col + grain, bgAlpha);
  }
`;

// ---------------- PASS 1: SMILE-BAND CARD VERTEX & FRAGMENT SHADERS ----------------
const CARD_VS = `
  uniform float uX;
  uniform vec2 uRes;
  uniform float uS;
  uniform float uGrid;
  uniform vec4 uGR;
  uniform float uMobile;
  varying vec2 vUv;
  varying vec2 vSize;

  void main() {
    vUv = uv;
    float W = uRes.x;
    float H = uRes.y;
    float distMult = mix(1.0, 0.82, uMobile);
    float cardW = W * mix(0.174, 0.46, uMobile);
    float centerX = W * 0.5 + uX * W;

    // position.x in [-0.5, 0.5], position.y in [-0.5, 0.5] (+0.5 is UV top)
    float u = position.x;
    float v = -position.y; // -0.5 at top edge, +0.5 at bottom edge

    float vx = centerX + u * cardW * uS;
    float dxn = abs((vx - W * 0.5) / max(W, 1.0));

    float topBase = mix(0.217, 0.23, uMobile);
    float botBase = mix(0.659, 0.59, uMobile);

    float topY = H * (topBase - 0.03 * smoothstep(0.30, 0.45, dxn * distMult));
    float botY = H * (botBase - 0.135 * smoothstep(0.12, 0.39, abs(uX) * distMult));

    float midY = (topY + botY) * 0.5;
    float cardH = max(botY - topY, 1.0);
    float vy = midY + v * cardH * uS;

    // Grid layout rect: uGR = (cx, cy, w, h)
    float gx = uGR.x + u * uGR.z * uS;
    float gy = uGR.y + v * uGR.w * uS;

    float fx = mix(vx, gx, uGrid);
    float fy = mix(vy, gy, uGrid);

    vSize = mix(vec2(cardW, cardH), uGR.zw, uGrid) * uS;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(fx, fy, 0.0, 1.0);
  }
`;

const CARD_FS = `
  precision highp float;
  uniform sampler2D uMap;
  uniform vec2 uCover;
  uniform float uReady;
  uniform float uRev;
  uniform float uSeed;
  uniform float uHover;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec2 vSize;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    if (uOpacity <= 0.005) discard;

    // Contain-fit rounded rectangle SDF in exact CSS pixels (prevents cropping wide/landscape artwork)
    vec2 imgSize = vSize / max(uCover, vec2(0.0001));
    vec2 halfSize = imgSize * 0.5;
    float radius = min(imgSize.x, imgSize.y) * 0.048;
    vec2 p = abs(vUv - 0.5) * vSize - (halfSize - radius);
    float d = length(max(p, 0.0)) + min(max(p.x, p.y), 0.0) - radius;
    float a = (1.0 - smoothstep(-0.8, 0.8, d)) * uOpacity;
    if (a < 0.01) discard;

    // Contain-fit texture sampling (premultiplied RGBA with mipmaps for crisp transparent cutout edges)
    vec2 texUv = (vUv - 0.5) * uCover + 0.5;
    vec4 texel = texture2D(uMap, clamp(texUv, 0.0, 1.0));
    float texA = mix(1.0, smoothstep(0.015, 0.985, texel.a), uReady);
    vec3 straightRgb = texel.a > 0.001 ? (texel.rgb / texel.a) : vec3(0.0);
    vec3 imgCol = mix(vec3(0.05), straightRgb, uReady);

    // 5 x 7 block-reveal glitch grid (scale rev by 1.12 so uRev=1.0 clears 100% of cells)
    vec2 gridDim = vec2(5.0, 7.0);
    vec2 cell = floor(vUv * gridDim);
    float r = hash21(cell + vec2(uSeed * 13.7, uSeed * 7.3)) * 0.92 + 0.04;
    float rev = uRev * 1.12;

    vec3 col = imgCol;
    float finalA = a * texA;
    if (r > rev) {
      col = vec3(0.043, 0.043, 0.058);
      finalA = a * texA;
    } else if (r > rev - 0.12) {
      vec2 cellUv = (cell + 0.5) / gridDim;
      vec2 pixTexUv = clamp((cellUv - 0.5) * uCover + 0.5, 0.001, 0.999);
      vec4 pixTexel = texture2D(uMap, pixTexUv);
      vec3 pixStraight = pixTexel.a > 0.001 ? (pixTexel.rgb / pixTexel.a) : vec3(0.0);
      vec3 pixCol = mix(vec3(0.05), pixStraight, uReady) * 0.8;
      col = mix(imgCol, pixCol, 0.85);
    }

    if (finalA < 0.01) discard;
    // Hover brightens by 8%
    col *= (1.0 + uHover * 0.08);
    gl_FragColor = vec4(col, finalA);
  }
`;

// ---------------- PASS 2: FULL-SCREEN GLASS-SLAB RIM + RGB DISPERSION + EDGE LIGHTS ----------------
const GLASS_VS = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
  }
`;

const GLASS_FS = `
  precision highp float;
  uniform sampler2D tDiffuse;
  uniform vec2 uRes;
  uniform float uTime;
  varying vec2 vUv;

  // Signed distance INSIDE the rounded viewport rectangle (positive inside, 0 at edge)
  float sdInsideViewport(vec2 px, vec2 res, float rad) {
    vec2 halfR = res * 0.5;
    vec2 p = abs(px - halfR) - (halfR - rad);
    float outsideD = length(max(p, 0.0)) + min(max(p.x, p.y), 0.0) - rad;
    return -outsideD;
  }

  void main() {
    float W = uRes.x;
    float H = uRes.y;
    float minDim = min(W, H);
    vec2 px = vUv * uRes;
    float rad = 0.22 * minDim;

    float d = sdInsideViewport(px, uRes, rad);
    float rim = 0.17 * minDim * (1.0 + 0.30 * smoothstep(0.25, 0.0, vUv.y));
    float t = clamp(1.0 - d / max(rim, 1.0), 0.0, 1.0);

    // Outward normal from finite differences of the SDF
    float eps = 1.5;
    float dx = sdInsideViewport(px + vec2(eps, 0.0), uRes, rad) - sdInsideViewport(px - vec2(eps, 0.0), uRes, rad);
    float dy = sdInsideViewport(px + vec2(0.0, eps), uRes, rad) - sdInsideViewport(px - vec2(0.0, eps), uRes, rad);
    vec2 grad = vec2(dx, dy);
    float gl = length(grad);
    vec2 n = gl > 0.0001 ? -(grad / gl) : vec2(0.0); // outward normal
    vec2 tang = vec2(-n.y, n.x);

    // Inward refraction + 5-tap tangential RGB chromatic dispersion
    vec2 baseOff = n * (t * t * rim * 0.46);
    float spread = t * t * t * 0.003 * minDim;

    vec3 col = vec3(0.0);
    float alphaAcc = 0.0;
    for (int i = -2; i <= 2; i++) {
      float fi = float(i) * 0.5;
      vec2 tapOff = tang * (fi * spread);
      vec2 uvR = clamp((px - baseOff * 1.06 + tapOff) / uRes, 0.001, 0.999);
      vec2 uvG = clamp((px - baseOff * 1.00 + tapOff) / uRes, 0.001, 0.999);
      vec2 uvB = clamp((px - baseOff * 0.94 + tapOff) / uRes, 0.001, 0.999);
      vec4 sR = texture2D(tDiffuse, uvR);
      vec4 sG = texture2D(tDiffuse, uvG);
      vec4 sB = texture2D(tDiffuse, uvB);
      col.r += sR.r;
      col.g += sG.g;
      col.b += sB.b;
      alphaAcc += max(sG.a, max(sR.a, sB.a));
    }
    col *= 0.2;
    float baseA = alphaAcc * 0.2;

    // Three independent drifting RGB edge light patches around screen perimeter
    float ang = atan((px.y - H * 0.5) / max(H, 1.0), (px.x - W * 0.5) / max(W, 1.0));
    float T = uTime;

    float lr = 0.5 + 0.5 * (0.62 * sin(2.0 * ang + 0.55 * T) + 0.38 * sin(3.0 * ang - 0.41 * T + 1.7));
    float lg = 0.5 + 0.5 * (0.62 * sin(2.0 * ang - 0.47 * T + 2.3) + 0.38 * sin(ang - 0.33 * T + 4.1));
    float lb = 0.5 + 0.5 * (0.62 * sin(ang + 0.38 * T + 4.6) + 0.38 * sin(3.0 * ang + 0.52 * T + 0.9));

    float R = smoothstep(0.32, 0.90, lr);
    float G = smoothstep(0.32, 0.90, lg) * (1.0 - 0.65 * R);
    float B = smoothstep(0.32, 0.90, lb);

    float xEdge = min(px.x, W - px.x);
    float bottom = px.y;
    float top = H - px.y;
    float k = clamp(min(xEdge / (0.12 * W), min(bottom / (0.19 * H), top / (0.09 * H))), 0.0, 1.0);
    float mask = pow(1.0 - k, 1.7);

    vec3 light = vec3(R, G, B) + vec3(0.16, 0.15, 0.34);
    float luma = dot(light, vec3(0.299, 0.587, 0.114));
    light = mix(light, vec3(luma), 0.12);

    vec3 edgeGlow = light * mask * 0.34;
    float outAlpha = clamp(baseA + mask * 0.26, 0.0, 1.0);
    // Premultiplied output for clean transparent WebGL compositing over the animated video background:
    // cards (baseA = 1.0) stay 100% solid, center background stays see-through, edge lights stay additive & bright
    gl_FragColor = vec4(col * baseA + edgeGlow, outAlpha);
  }
`;

const PALETTE_ORDER: VektorPaletteId[] = ['BLACK', 'RED', 'GREEN', 'YELLOW', 'BLUE'];

/**
 * Procedural glossy metallic 3D spinning plus sign rendered onto a lightweight 2D canvas
 * with zero external video/404 dependencies, accelerating cleanly with scroll velocity.
 */
const SpinningChromeCross: React.FC<{
  speedRef: React.MutableRefObject<number>;
  active: boolean;
  onClick: () => void;
}> = ({ speedRef, active, onClick }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 3D beveled plus-sign box arms (horizontal + vertical bars)
    const makeBox = (w: number, h: number, d: number) => {
      const hw = w / 2;
      const hh = h / 2;
      const hd = d / 2;
      const verts: [number, number, number][] = [
        [-hw, -hh, -hd], [hw, -hh, -hd], [hw, hh, -hd], [-hw, hh, -hd],
        [-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd],
      ];
      const faces = [
        [0, 1, 2, 3], [4, 5, 6, 7],
        [0, 1, 5, 4], [2, 3, 7, 6],
        [0, 3, 7, 4], [1, 2, 6, 5],
      ];
      return { verts, faces };
    };

    const boxes = [makeBox(1.55, 0.52, 0.44), makeBox(0.52, 1.55, 0.44)];
    let angleY = 0.4;
    let angleX = 0.35;
    let rafId = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (active) {
        const boost = 1 + clamp(speedRef.current * 42, 0, 8);
        angleY += dt * 1.25 * boost;
        angleX = Math.sin(angleY * 0.65) * 0.48 + 0.25;

        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        const cy = Math.cos(angleY);
        const sy = Math.sin(angleY);
        const cx = Math.cos(angleX);
        const sx = Math.sin(angleX);

        type Quad = { pts: [number, number][]; z: number; light: number };
        const quads: Quad[] = [];

        for (const box of boxes) {
          const transformed = box.verts.map(([x, y, z]) => {
            // Rotate Y then X
            const x1 = x * cy + z * sy;
            const z1 = -x * sy + z * cy;
            const y2 = y * cx - z1 * sx;
            const z2 = y * sx + z1 * cx;
            return [x1, y2, z2] as [number, number, number];
          });

          for (const f of box.faces) {
            const p0 = transformed[f[0]];
            const p1 = transformed[f[1]];
            const p2 = transformed[f[2]];
            const p3 = transformed[f[3]];

            const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
            const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
            let nx = uy * vz - uz * vy;
            let ny = uz * vx - ux * vz;
            let nz = ux * vy - uy * vx;
            const nl = Math.hypot(nx, ny, nz) || 1;
            nx /= nl; ny /= nl; nz /= nl;

            const avgZ = (p0[2] + p1[2] + p2[2] + p3[2]) * 0.25;
            // Two-point studio metallic reflection (cool lavender top-left + subtle warm rim)
            const key = Math.abs(nx * -0.45 + ny * -0.7 + nz * 0.55);
            const rim = Math.abs(nx * 0.6 + ny * 0.3 + nz * -0.7);
            const light = clamp(0.18 + Math.pow(key, 1.6) * 0.72 + Math.pow(rim, 3) * 0.35, 0, 1);

            const proj = (pt: [number, number, number]): [number, number] => {
              const scale = 34 / (4.2 - pt[2]);
              return [w * 0.5 + pt[0] * scale * 2.2, h * 0.5 + pt[1] * scale * 2.2];
            };

            quads.push({
              pts: [proj(p0), proj(p1), proj(p2), proj(p3)],
              z: avgZ,
              light,
            });
          }
        }

        quads.sort((a, b) => a.z - b.z);

        for (const q of quads) {
          ctx.beginPath();
          ctx.moveTo(q.pts[0][0], q.pts[0][1]);
          ctx.lineTo(q.pts[1][0], q.pts[1][1]);
          ctx.lineTo(q.pts[2][0], q.pts[2][1]);
          ctx.lineTo(q.pts[3][0], q.pts[3][1]);
          ctx.closePath();

          const r = Math.round(55 + q.light * 185);
          const g = Math.round(58 + q.light * 186);
          const b = Math.round(72 + q.light * 183);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fill();
          ctx.strokeStyle = `rgba(231, 228, 238, ${0.14 + q.light * 0.35})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [active, speedRef]);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Jump ahead 3 to 6 works"
      title="Jump ahead 3–6 works"
      className="cursor-pointer mix-blend-screen transition-transform duration-300 hover:scale-110 focus-visible:outline-1 focus-visible:outline-[#e7e4ee]"
    >
      <canvas ref={canvasRef} width={180} height={102} className="w-[116px] md:w-[138px] h-auto block" />
    </button>
  );
};

export const VektorSectorGallery: React.FC<VektorSectorGalleryProps> = ({
  sectorId,
  sectorName,
  sectorSubtitle,
  projects,
  categories,
  visibility,
  externalScrollDeltaRef,
  revealNonce,
  onSelectCategory,
  onSelectProject,
  onRequestClick,
  onReplayRibbon,
  onProgressSync,
  embeddedOfferMode = false,
  defaultPalette = 'GREEN',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const titleElRef = useRef<HTMLDivElement>(null);
  const tickElRef = useRef<HTMLDivElement>(null);
  const counterElRef = useRef<HTMLSpanElement>(null);
  const labelRefs = useRef<(HTMLDivElement | null)[]>([]);
  const fallbackCardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const fallbackImgRefs = useRef<(HTMLImageElement | null)[]>([]);

  const [isGridMode, setIsGridMode] = useState<boolean>(false);
  const [gridPage, setGridPage] = useState<number>(0);
  const [palette, setPalette] = useState<VektorPaletteId>(defaultPalette);
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(() => !soundFX.getMuted());
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [activeOverlaySlot, setActiveOverlaySlot] = useState<VektorCardSlot | null>(null);
  const [overlayOpen, setOverlayOpen] = useState<boolean>(false);
  const [overlayClearedBlocks, setOverlayClearedBlocks] = useState<boolean[]>(() =>
    Array.from({ length: 35 }, () => false)
  );
  const [sectorMenuOpen, setSectorMenuOpen] = useState<boolean>(false);
  const [webglFallback, setWebglFallback] = useState<boolean>(false);

  // Include ALL works in the selected sector (no 10-project cap)
  const slots = useMemo<VektorCardSlot[]>(() => buildVektorSlots(projects), [projects]);
  const totalGridPages = Math.max(1, Math.ceil(slots.length / VEKTOR_CONSTANTS.GRID_PAGE_SIZE));
  const safeGridPage = Math.min(gridPage, totalGridPages - 1);

  // Shared refs for 60fps Three.js loop (zero React re-renders per frame)
  const slotsRef = useRef<VektorCardSlot[]>(slots);
  slotsRef.current = slots;
  const visibilityRef = useRef<number>(visibility);
  visibilityRef.current = visibility;
  const isGridModeRef = useRef<boolean>(isGridMode);
  isGridModeRef.current = isGridMode;
  const gridPageRef = useRef<number>(safeGridPage);
  gridPageRef.current = safeGridPage;
  const paletteRef = useRef<VektorPaletteId>(palette);
  paletteRef.current = palette;
  const sfxEnabledRef = useRef<boolean>(sfxEnabled);
  sfxEnabledRef.current = sfxEnabled;
  const activeOverlayRef = useRef<boolean>(!!activeOverlaySlot);
  activeOverlayRef.current = !!activeOverlaySlot;

  const targetPosRef = useRef<number>(0);
  const currentPosRef = useRef<number>(0);
  const viewportWRef = useRef<number>(typeof window !== 'undefined' ? window.innerWidth : 1440);
  const scrollSpeedRef = useRef<number>(0);
  const gridMixRef = useRef<number>(0);
  const centerUniqueIdxRef = useRef<number>(0);
  const cardsRef = useRef<VektorMeshCard[]>([]);
  const retriggerRevealRef = useRef<(() => void) | null>(null);
  const edgeOverscrollRef = useRef<number>(0);
  const onProgressSyncRef = useRef(onProgressSync);
  onProgressSyncRef.current = onProgressSync;
  const goToGridPageRef = useRef<(nextPage: number) => void>(() => {});

  // Keep local button indicator synced with the unified site-wide SFX engine
  useEffect(() => {
    return soundFX.subscribe((muted) => {
      setSfxEnabled(!muted);
    });
  }, []);

  const showToast = useCallback((text: string) => {
    setToastMsg(text);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 1800);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  // Open the full-bleed WebGL project showcase directly on card click (skipping intermediate popup window)
  const openCardDetail = useCallback(
    (slot: VektorCardSlot) => {
      if (sfxEnabledRef.current) {
        soundFX.playBlip(440, 0.08, 0.05);
      }
      onSelectProject(slot.project);
    },
    [onSelectProject]
  );

  const openCardDetailRef = useRef(openCardDetail);
  openCardDetailRef.current = openCardDetail;

  // Staggered 5x7 dark block vanish inside the detail overlay (300–1000ms random delays)
  useEffect(() => {
    if (!activeOverlaySlot) return;
    const timers: number[] = [];
    for (let i = 0; i < 35; i++) {
      const delay = 300 + Math.random() * 700;
      const t = window.setTimeout(() => {
        setOverlayClearedBlocks((prev) => {
          const next = [...prev];
          next[i] = true;
          return next;
        });
      }, delay);
      timers.push(t);
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [activeOverlaySlot]);

  const closeCardDetail = useCallback(() => {
    setOverlayOpen(false);
    window.setTimeout(() => {
      setActiveOverlaySlot(null);
    }, 520);
  }, []);

  const stepStrip = useCallback((deltaCards: number) => {
    if (isGridModeRef.current || slotsRef.current.length <= 1) return;
    const pitch = getStripPitch(viewportWRef.current);
    targetPosRef.current = Math.round(targetPosRef.current / pitch) * pitch + pitch * deltaCards;
    if (sfxEnabledRef.current) {
      soundFX.playBlip(deltaCards > 0 ? 520 : 420, 0.05, 0.04);
    }
  }, []);

  const goToGridPage = useCallback(
    (nextPage: number) => {
      const maxPages = Math.max(1, Math.ceil(slotsRef.current.length / VEKTOR_CONSTANTS.GRID_PAGE_SIZE));
      const clamped = ((nextPage % maxPages) + maxPages) % maxPages;
      edgeOverscrollRef.current = 0;
      setGridPage(clamped);
      if (sfxEnabledRef.current) {
        soundFX.playBlip(620, 0.05, 0.04);
      }
      window.setTimeout(() => {
        retriggerRevealRef.current?.();
      }, 24);
    },
    []
  );
  goToGridPageRef.current = goToGridPage;

  // Close overlay on Esc, navigate strip or grid pages on ArrowLeft/ArrowRight
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeOverlayRef.current) {
        closeCardDetail();
        return;
      }
      if (visibilityRef.current < 0.5 || activeOverlayRef.current) return;
      if (isGridModeRef.current) {
        if (e.key === 'ArrowRight') {
          goToGridPage(gridPageRef.current + 1);
        } else if (e.key === 'ArrowLeft') {
          goToGridPage(gridPageRef.current - 1);
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        stepStrip(1);
      } else if (e.key === 'ArrowLeft') {
        stepStrip(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeCardDetail, goToGridPage, stepStrip]);

  // Reset strip position, grid page & replay intro 5x7 reveal whenever sector or project list changes
  useEffect(() => {
    targetPosRef.current = 0;
    currentPosRef.current = 0;
    centerUniqueIdxRef.current = 0;
    edgeOverscrollRef.current = 0;
    setGridPage(0);

    // Force pool cards to re-bind fresh sector slots immediately on next frame
    for (const c of cardsRef.current) {
      c.slotIndex = -1;
      c.boundImageUrl = '';
    }

    if (titleElRef.current && slots[0]) {
      titleElRef.current.textContent = slots[0].code;
    }
    if (tickElRef.current) {
      tickElRef.current.style.left = '0%';
    }
    if (counterElRef.current) {
      const pad = Math.max(2, String(slots.length).length);
      counterElRef.current.textContent =
        slots.length > 0
          ? `${String(1).padStart(pad, '0')} / ${String(slots.length).padStart(pad, '0')}`
          : '00 / 00';
    }
    retriggerRevealRef.current?.();
  }, [sectorId, revealNonce, slots]);

  // Re-run block reveal on every card whenever LIST/GRID toggles, landing on the page containing the active work
  const toggleGridMode = useCallback(() => {
    setIsGridMode((prev) => {
      const next = !prev;
      if (next) {
        const activePage = Math.floor(
          centerUniqueIdxRef.current / VEKTOR_CONSTANTS.GRID_PAGE_SIZE
        );
        setGridPage(activePage);
      }
      if (sfxEnabledRef.current) {
        soundFX.playBlip(660, 0.06, 0.045);
      }
      window.setTimeout(() => {
        retriggerRevealRef.current?.();
      }, 40);
      return next;
    });
  }, []);

  const handleCrossClick = useCallback(() => {
    if (isGridModeRef.current) return;
    if (sfxEnabledRef.current) {
      soundFX.playBlip(220, 0.09, 0.055);
    }
    const jumpCards = 3 + Math.floor(Math.random() * 4);
    targetPosRef.current += getStripPitch(viewportWRef.current) * jumpCards;
  }, []);

  // ---------------- THREE.JS 2-PASS CURVED SMILE STRIP + GLASS-SLAB POST-PROCESS (WITH CSS FALLBACK) ----------------
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let contextLost = false;
    const safeGl = createSafeWebGLRenderer({
      canvas,
      alpha: true,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
      onContextLost: () => {
        contextLost = true;
        setWebglFallback(true);
      },
    });

    const renderer = safeGl?.renderer ?? null;
    const isSoftwareGl = safeGl ? safeGl.isSoftwareGl : false;
    if (renderer) {
      setWebglFallback(false);
      renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      renderer.setClearColor(0x000000, 0);
    } else {
      setWebglFallback(true);
    }

    let rt: THREE.WebGLRenderTarget | null = null;
    let pass1Scene: THREE.Scene | null = null;
    let pass1Camera: THREE.OrthographicCamera | null = null;
    let bgGeo: THREE.PlaneGeometry | null = null;
    let bgMat: THREE.ShaderMaterial | null = null;
    let fallbackTex: THREE.DataTexture | null = null;
    let pass2Scene: THREE.Scene | null = null;
    let pass2Camera: THREE.OrthographicCamera | null = null;
    let glassGeo: THREE.PlaneGeometry | null = null;
    let glassMat: THREE.ShaderMaterial | null = null;

    if (renderer) {
      // Offscreen render target for Pass 1 (background + 30 smile-band cards)
      rt = new THREE.WebGLRenderTarget(1, 1, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        depthBuffer: false,
        stencilBuffer: false,
      });

      // Pass 1 scene & camera (CSS pixel space: top = 0, bottom = H)
      pass1Scene = new THREE.Scene();
      pass1Camera = new THREE.OrthographicCamera(0, 1, 0, 1, -10, 10);

      // Background quad in Pass 1 (NoBlending writes exact radial alpha to rt so the center is see-through)
      bgGeo = new THREE.PlaneGeometry(1, 1);
      bgMat = new THREE.ShaderMaterial({
        vertexShader: BG_VS,
        fragmentShader: BG_FS,
        transparent: true,
        blending: THREE.NoBlending,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uBase: { value: new THREE.Vector3(...VEKTOR_PALETTES.GREEN) },
          uTime: { value: 0 },
        },
      });
      const bgMesh = new THREE.Mesh(bgGeo, bgMat);
      bgMesh.frustumCulled = false;
      bgMesh.renderOrder = -10;
      pass1Scene.add(bgMesh);

      // Placeholder 1x1 dark texture
      fallbackTex = new THREE.DataTexture(
        new Uint8Array([13, 13, 16, 255]),
        1,
        1,
        THREE.RGBAFormat
      );
      fallbackTex.colorSpace = THREE.NoColorSpace;
      fallbackTex.needsUpdate = true;

      // Pass 2 scene & camera (full-screen glass-slab rim post-process)
      pass2Scene = new THREE.Scene();
      pass2Camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      glassGeo = new THREE.PlaneGeometry(1, 1);
      glassMat = new THREE.ShaderMaterial({
        vertexShader: GLASS_VS,
        fragmentShader: GLASS_FS,
        transparent: true,
        blending: THREE.NoBlending,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          tDiffuse: { value: rt.texture },
          uRes: { value: new THREE.Vector2(1440, 900) },
          uTime: { value: 0 },
        },
      });
      const glassMesh = new THREE.Mesh(glassGeo, glassMat);
      glassMesh.frustumCulled = false;
      pass2Scene.add(glassMesh);
    }

    // Fixed ring-buffer pool of 13 WebGL card meshes (dynamically binds ANY number of sector works!)
    const POOL_SIZE = VEKTOR_CONSTANTS.POOL_SIZE;
    const GRID_PAGE_SIZE = VEKTOR_CONSTANTS.GRID_PAGE_SIZE;
    const createdCards: VektorMeshCard[] = [];
    for (let i = 0; i < POOL_SIZE; i++) {
      let geo: THREE.PlaneGeometry | null = null;
      let mat: THREE.ShaderMaterial | null = null;
      let mesh: THREE.Mesh | null = null;

      if (renderer && pass1Scene && fallbackTex) {
        geo = new THREE.PlaneGeometry(1, 1, 48, 1);
        mat = new THREE.ShaderMaterial({
          vertexShader: CARD_VS,
          fragmentShader: CARD_FS,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          side: THREE.DoubleSide,
          uniforms: {
            uMap: { value: fallbackTex },
            uCover: { value: new THREE.Vector2(1, 1) },
            uReady: { value: 0 },
            uRev: { value: 0 },
            uSeed: { value: (i * 1.37 + 0.41) % 10 },
            uHover: { value: 0 },
            uOpacity: { value: 1 },
            uX: { value: 0 },
            uRes: { value: new THREE.Vector2(1440, 900) },
            uS: { value: 1 },
            uGrid: { value: 0 },
            uGR: { value: new THREE.Vector4(0, 0, 180, 260) },
            uMobile: { value: 0 },
          },
        });
        mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        mesh.renderOrder = i;
        pass1Scene.add(mesh);
      }

      createdCards.push({
        poolIndex: i,
        virtualIndex: i,
        slotIndex: -1,
        boundImageUrl: '',
        mesh,
        geo,
        mat,
        uX: 0,
        copyFade: 0,
        wasVisible: false,
        revealStart: 0,
        revealDelay: 0,
        hoverAmount: 0,
      });
    }
    cardsRef.current = createdCards;

    // On-demand LRU WebGL texture pool (supports 200+ works smoothly within bounded GPU memory)
    let disposed = false;
    const MAX_CACHED_TEXTURES = 48;
    const EVICT_TARGET = 40;
    const textureCache = new Map<string, TextureCacheEntry>();
    const texLoader = new THREE.TextureLoader();
    texLoader.setCrossOrigin('anonymous');

    const evictUnusedTextures = () => {
      let loadedCount = 0;
      textureCache.forEach((entry) => {
        if (entry.tex) loadedCount++;
      });
      if (loadedCount <= MAX_CACHED_TEXTURES) return;

      const activeUrls = new Set<string>();
      for (const c of createdCards) {
        if (c.boundImageUrl) activeUrls.add(c.boundImageUrl);
      }

      const candidates: [string, TextureCacheEntry][] = [];
      textureCache.forEach((entry, url) => {
        if (entry.tex && !activeUrls.has(url)) {
          candidates.push([url, entry]);
        }
      });
      candidates.sort((a, b) => a[1].lastUsed - b[1].lastUsed);

      for (const [url, entry] of candidates) {
        if (loadedCount <= EVICT_TARGET) break;
        entry.tex?.dispose();
        textureCache.delete(url);
        loadedCount--;
      }
    };

    const requestTexture = (url: string): TextureCacheEntry | null => {
      if (!url || !renderer || contextLost) return null;
      const nowMs = performance.now();
      const existing = textureCache.get(url);
      if (existing) {
        existing.lastUsed = nowMs;
        return existing;
      }

      const entry: TextureCacheEntry = {
        tex: null,
        aspect: 1,
        loading: true,
        failed: false,
        lastUsed: nowMs,
      };
      textureCache.set(url, entry);

      texLoader.load(
        url,
        (loadedTex) => {
          if (disposed) {
            loadedTex.dispose();
            return;
          }
          loadedTex.colorSpace = THREE.NoColorSpace;
          loadedTex.premultiplyAlpha = true;
          loadedTex.generateMipmaps = true;
          loadedTex.minFilter = THREE.LinearMipmapLinearFilter;
          loadedTex.magFilter = THREE.LinearFilter;
          loadedTex.wrapS = THREE.ClampToEdgeWrapping;
          loadedTex.wrapT = THREE.ClampToEdgeWrapping;
          loadedTex.needsUpdate = true;

          const img = loadedTex.image as HTMLImageElement | undefined;
          entry.tex = loadedTex;
          entry.aspect = (img?.naturalWidth || 4) / (img?.naturalHeight || 5);
          entry.loading = false;
          entry.failed = false;
          entry.lastUsed = performance.now();

          for (const c of createdCards) {
            if (c.boundImageUrl === url && c.mat) {
              c.mat.uniforms.uMap.value = loadedTex;
              c.mat.uniforms.uReady.value = 1;
            }
          }
          evictUnusedTextures();
        },
        undefined,
        () => {
          entry.loading = false;
          entry.failed = true;
          for (const c of createdCards) {
            if (c.boundImageUrl === url && c.mat) {
              c.mat.uniforms.uReady.value = 0;
            }
          }
        }
      );

      return entry;
    };

    const prefetchWindow = (centerVirtual: number, gridMode: boolean, page: number) => {
      const activeSlots = slotsRef.current;
      const total = activeSlots.length;
      if (total === 0 || !renderer || contextLost) return;

      if (gridMode) {
        const start = page * GRID_PAGE_SIZE;
        const end = Math.min(start + GRID_PAGE_SIZE * 2, total);
        for (let i = start; i < end; i++) {
          requestTexture(activeSlots[i].image);
        }
      } else {
        for (let offset = -7; offset <= 7; offset++) {
          const sIdx = wrapSlotIndex(centerVirtual + offset, total);
          requestTexture(activeSlots[sIdx].image);
        }
      }
    };

    let W = 1440;
    let H = 900;
    let dpr = 1;
    let introStartMs = performance.now();
    let lastPrefetchedKey = '';

    const triggerStaggeredReveal = () => {
      introStartMs = performance.now();
      for (const c of createdCards) {
        c.wasVisible = false;
        c.revealStart = introStartMs;
        c.revealDelay = 0;
        if (c.mat) c.mat.uniforms.uRev.value = 0;
      }
    };
    retriggerRevealRef.current = triggerStaggeredReveal;

    const resize = () => {
      const prevPitch = getStripPitch(W);
      const rect = container.getBoundingClientRect();
      W = Math.max(rect.width || window.innerWidth, 1);
      H = Math.max(rect.height || window.innerHeight, 1);
      viewportWRef.current = W;
      const nextPitch = getStripPitch(W);
      if (prevPitch !== nextPitch && prevPitch > 0) {
        const ratio = nextPitch / prevPitch;
        targetPosRef.current *= ratio;
        currentPosRef.current *= ratio;
      }

      if (renderer && !contextLost && rt && pass1Camera && glassMat) {
        dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
        renderer.setPixelRatio(dpr);
        renderer.setSize(W, H, false);
        rt.setSize(Math.max(Math.round(W * dpr), 1), Math.max(Math.round(H * dpr), 1));

        pass1Camera.left = 0;
        pass1Camera.right = W;
        pass1Camera.top = 0;
        pass1Camera.bottom = H;
        pass1Camera.updateProjectionMatrix();

        glassMat.uniforms.uRes.value.set(W, H);
        const isMobile = W < VEKTOR_CONSTANTS.MOBILE_BREAKPOINT ? 1 : 0;

        for (const c of createdCards) {
          if (!c.mat) continue;
          c.mat.uniforms.uRes.value.set(W, H);
          c.mat.uniforms.uMobile.value = isMobile;
          const gr = computeVektorGridRect(c.poolIndex % GRID_PAGE_SIZE, W, H);
          c.mat.uniforms.uGR.value.set(gr.cx, gr.cy, gr.w, gr.h);
        }
      }
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    // Hit-test cards using exact CPU mirror `computeCardPoint`
    const pickCard = (clientX: number, clientY: number): VektorMeshCard | null => {
      if (visibilityRef.current < 0.5 || activeOverlayRef.current) return null;
      const rect = container.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const gMix = gridMixRef.current;
      const maxHitUx = W < VEKTOR_CONSTANTS.MOBILE_BREAKPOINT ? 0.95 : 0.72;

      for (const c of createdCards) {
        if (c.slotIndex < 0 || c.copyFade < 0.25) continue;
        if (gMix > 0.4 && c.poolIndex >= GRID_PAGE_SIZE) continue;
        if (gMix < 0.4 && Math.abs(c.uX) > maxHitUx) continue;

        const gr = computeVektorGridRect(c.poolIndex % GRID_PAGE_SIZE, W, H);
        const tl = computeCardPoint(c.uX, -0.5, -0.5, W, H, 1, gMix, gr);
        const br = computeCardPoint(c.uX, 0.5, 0.5, W, H, 1, gMix, gr);
        const minX = Math.min(tl.x, br.x);
        const maxX = Math.max(tl.x, br.x);
        const minY = Math.min(tl.y, br.y);
        const maxY = Math.max(tl.y, br.y);

        if (px >= minX && px <= maxX && py >= minY && py <= maxY) {
          return c;
        }
      }
      return null;
    };

    // Pointer drag, hover & click picking (touch-friendly on mobile: horizontal swipes glide strip, vertical scroll stays native)
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragStartTarget = 0;
    let dragMoved = false;
    let dragAxisLocked: 'x' | 'y' | null = null;
    let hoveredPoolIdx = -1;

    const onPointerDown = (e: PointerEvent) => {
      if (visibilityRef.current < 0.5 || activeOverlayRef.current) return;
      // Ignore clicks on buttons/links
      if ((e.target as HTMLElement)?.closest('button, a')) return;
      isDragging = true;
      dragMoved = false;
      dragAxisLocked = null;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragStartTarget = targetPosRef.current;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (visibilityRef.current < 0.5 || activeOverlayRef.current) return;

      if (isDragging && !isGridModeRef.current) {
        const dx = e.clientX - dragStartX;
        const dy = e.clientY - dragStartY;
        if (!dragAxisLocked && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
          dragAxisLocked = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
        }
        if (dragAxisLocked === 'x') {
          dragMoved = true;
          edgeOverscrollRef.current = 0;
          const dragMult = W < VEKTOR_CONSTANTS.MOBILE_BREAKPOINT ? 1.5 : 1.1;
          targetPosRef.current = dragStartTarget - (dx / Math.max(W, 1)) * dragMult;
        } else if (dragAxisLocked === 'y') {
          dragMoved = true;
        }
      }

      if (e.pointerType !== 'touch') {
        const hit = pickCard(e.clientX, e.clientY);
        hoveredPoolIdx = hit ? hit.poolIndex : -1;
        container.style.cursor = isDragging ? 'grabbing' : hit ? 'pointer' : 'default';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      dragAxisLocked = null;
      container.style.cursor = 'default';
      if (!dragMoved) {
        const hit = pickCard(e.clientX, e.clientY);
        if (hit && hit.slotIndex >= 0) {
          const slot = slotsRef.current[hit.slotIndex];
          if (slot) {
            // On touch screens, pointerup fires before the browser's synthetic compatibility click.
            // Absorb that single trailing ghost click so the newly opened modal does not receive an extra click,
            // while immediately clearing the guard if the user starts a real new tap (pointerdown).
            if (e.pointerType === 'touch') {
              let cleanupTimer = 0;
              const cleanup = () => {
                window.clearTimeout(cleanupTimer);
                window.removeEventListener('click', swallowGhostClick, true);
                window.removeEventListener('pointerdown', onFreshPointerDown, true);
              };
              const swallowGhostClick = (clickEvent: MouseEvent) => {
                clickEvent.stopPropagation();
                clickEvent.preventDefault();
                cleanup();
              };
              const onFreshPointerDown = () => {
                cleanup();
              };
              window.addEventListener('click', swallowGhostClick, true);
              window.addEventListener('pointerdown', onFreshPointerDown, true);
              cleanupTimer = window.setTimeout(cleanup, 450);
            }
            openCardDetailRef.current(slot);
          }
        }
      }
    };

    const onPointerCancel = () => {
      isDragging = false;
      dragAxisLocked = null;
      container.style.cursor = 'default';
    };

    // Vertical wheel & touch interception: traverse ALL sector works (1 -> N in strip mode,
    // or page 1 -> K in LIST/GRID mode) while the gallery is pinned full-screen, then release smoothly.
    let gridScrollAccum = 0;
    let lastGridFlipMs = 0;

    const isGalleryPinned = (): boolean => {
      if (embeddedOfferMode) return false;
      if (visibilityRef.current < 0.85 || activeOverlayRef.current) return false;
      const rect = container.getBoundingClientRect();
      return Math.abs(rect.top) <= 14;
    };

    const consumeVerticalScroll = (
      deltaPx: number,
      isTouch: boolean,
      isFreshBoundaryGesture: boolean
    ): boolean => {
      if (Math.abs(deltaPx) < 0.5) return false;
      const totalSlots = slotsRef.current.length;
      const releaseThreshold = isTouch ? (isFreshBoundaryGesture ? 42 : 140) : 180;

      if (isGridModeRef.current) {
        const maxPages = Math.max(1, Math.ceil(totalSlots / VEKTOR_CONSTANTS.GRID_PAGE_SIZE));
        if (maxPages <= 1) return false;

        const curPage = gridPageRef.current;
        const nowMs = performance.now();
        const flipStepPx = isTouch ? 55 : 95;

        if (deltaPx > 0) {
          if (curPage < maxPages - 1) {
            edgeOverscrollRef.current = 0;
            gridScrollAccum = Math.max(0, gridScrollAccum) + deltaPx;
            if (gridScrollAccum >= flipStepPx && nowMs - lastGridFlipMs > 260) {
              lastGridFlipMs = nowMs;
              gridScrollAccum = 0;
              const nextPage = curPage + 1;
              goToGridPageRef.current(nextPage);
              onProgressSyncRef.current?.(nextPage / Math.max(maxPages - 1, 1));
            }
            return true;
          }
          onProgressSyncRef.current?.(1);
          edgeOverscrollRef.current = Math.max(0, edgeOverscrollRef.current) + deltaPx;
          return edgeOverscrollRef.current < releaseThreshold;
        } else {
          if (curPage > 0) {
            edgeOverscrollRef.current = 0;
            gridScrollAccum = Math.min(0, gridScrollAccum) + deltaPx;
            if (Math.abs(gridScrollAccum) >= flipStepPx && nowMs - lastGridFlipMs > 260) {
              lastGridFlipMs = nowMs;
              gridScrollAccum = 0;
              const prevPage = curPage - 1;
              goToGridPageRef.current(prevPage);
              onProgressSyncRef.current?.(prevPage / Math.max(maxPages - 1, 1));
            }
            return true;
          }
          onProgressSyncRef.current?.(0);
          edgeOverscrollRef.current = Math.min(0, edgeOverscrollRef.current) + deltaPx;
          return Math.abs(edgeOverscrollRef.current) < releaseThreshold;
        }
      }

      // Strip / curved list mode: scroll across ALL sector works (1 -> N) before releasing!
      const res = stepStripVerticalScroll({
        targetPos: targetPosRef.current,
        currentPos: currentPosRef.current,
        pitch: getStripPitch(W),
        totalSlots,
        deltaPx,
        edgeOverscroll: edgeOverscrollRef.current,
        pxPerCard: isTouch ? 105 : 135,
        edgeReleaseThreshold: releaseThreshold,
      });

      targetPosRef.current = res.nextTargetPos;
      edgeOverscrollRef.current = res.nextEdgeOverscroll;
      if (res.intercept) {
        onProgressSyncRef.current?.(res.sectorProgress);
      }
      return res.intercept;
    };

    const onWheel = (e: WheelEvent) => {
      if (visibilityRef.current < 0.6 || activeOverlayRef.current) return;

      // Normalize wheel delta across pixel/line/page delta modes
      const scale = e.deltaMode === 1 ? 28 : e.deltaMode === 2 ? H : 1;
      const dx = e.deltaX * scale;
      const dy = e.deltaY * scale;

      // Horizontal wheel glides the strip freely (infinite wrap)
      if (!isGridModeRef.current && Math.abs(dx) > Math.abs(dy) * 0.65 && Math.abs(dx) > 1) {
        e.preventDefault();
        edgeOverscrollRef.current = 0;
        const mult = W < VEKTOR_CONSTANTS.MOBILE_BREAKPOINT ? 0.0011 : 0.00042;
        targetPosRef.current += dx * mult;
        return;
      }

      // Vertical mouse wheel reveals ALL sector works while gallery is pinned before scrolling below/above
      if (Math.abs(dy) > 0.5 && isGalleryPinned()) {
        if (consumeVerticalScroll(dy, false, false)) {
          e.preventDefault();
        }
      }
    };

    // Non-passive touch handlers so vertical touch swipes reveal ALL works before leaving the gallery
    let touchActive = false;
    let touchStartX = 0;
    let touchStartY = 0;
    let lastTouchY = 0;
    let touchAxis: 'x' | 'y' | null = null;
    let touchStartedAtBoundary = false;

    const isSettledAtBoundary = (): boolean => {
      const totalSlots = slotsRef.current.length;
      if (totalSlots <= 1) return true;
      if (isGridModeRef.current) {
        const maxPages = Math.max(1, Math.ceil(totalSlots / VEKTOR_CONSTANTS.GRID_PAGE_SIZE));
        return gridPageRef.current === 0 || gridPageRef.current >= maxPages - 1;
      }
      const pitch = getStripPitch(W);
      const targetCard = targetPosRef.current / Math.max(pitch, 1e-6);
      const lapIndex = Math.floor((targetCard + 1e-6) / totalSlots);
      const minCard = lapIndex * totalSlots;
      const maxCard = minCard + totalSlots - 1;
      return targetCard <= minCard + 0.05 || targetCard >= maxCard - 0.05;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !isGalleryPinned()) {
        touchActive = false;
        return;
      }
      if ((e.target as HTMLElement)?.closest('button, a')) {
        touchActive = false;
        return;
      }
      touchActive = true;
      touchAxis = null;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      lastTouchY = touchStartY;
      touchStartedAtBoundary = isSettledAtBoundary();
      edgeOverscrollRef.current = 0;
      gridScrollAccum = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!touchActive || e.touches.length !== 1 || !isGalleryPinned()) return;
      const curX = e.touches[0].clientX;
      const curY = e.touches[0].clientY;
      const totalDx = curX - touchStartX;
      const totalDy = curY - touchStartY;

      if (!touchAxis && (Math.abs(totalDx) > 5 || Math.abs(totalDy) > 5)) {
        touchAxis = Math.abs(totalDx) >= Math.abs(totalDy) ? 'x' : 'y';
      }

      if (touchAxis === 'x' && !isGridModeRef.current) {
        // Horizontal touch swipe handled by onPointerMove; prevent accidental vertical drift
        if (e.cancelable) e.preventDefault();
        return;
      }

      if (touchAxis === 'y') {
        const deltaY = lastTouchY - curY; // finger moving up => positive scroll down
        lastTouchY = curY;
        if (consumeVerticalScroll(deltaY, true, touchStartedAtBoundary)) {
          if (e.cancelable) e.preventDefault();
        }
      }
    };

    const onTouchEnd = () => {
      touchActive = false;
      touchAxis = null;
      gridScrollAccum = 0;
    };

    container.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('wheel', onWheel, { passive: false });
    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', onTouchEnd, { passive: true });
    container.addEventListener('touchcancel', onTouchEnd, { passive: true });

    // Main render loop with exact Vektor Lab easing & software-WebGL afterDraw pacing
    let frameId = 0;
    let timerId = 0;
    let lastNow = performance.now();
    let frameCounter = 0;
    const targetBaseVec = new THREE.Vector3(...VEKTOR_PALETTES.GREEN);

    const afterDraw = (cb: () => void) => {
      if (!renderer || contextLost) {
        timerId = window.setTimeout(cb, 16);
        return;
      }
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            timerId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            timerId = window.setTimeout(cb, 80);
          }
        };
        timerId = window.setTimeout(poll, 5);
      } else {
        timerId = window.setTimeout(cb, 80);
      }
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min((now - lastNow) / 1000, 0.08);
      lastNow = now;
      const elapsedSec = now * 0.001;

      const vis = visibilityRef.current;

      // Only execute heavy 2-pass WebGL / CSS layout updates when Vektor Gallery is visible on screen
      if (vis > 0.01) {
        frameCounter += 1;

        const activeSlots = slotsRef.current;
        const totalSlots = activeSlots.length;
        const isMobile = W < VEKTOR_CONSTANTS.MOBILE_BREAKPOINT;
        const activePitch = getStripPitch(W);

        // Consume any vertical scroll delta passed down from the post-ribbon sticky runway
        if (Math.abs(externalScrollDeltaRef.current) > 0.00001) {
          if (!isGridModeRef.current) {
            const pitchScale = activePitch / VEKTOR_CONSTANTS.PITCH_RATIO;
            targetPosRef.current += externalScrollDeltaRef.current * pitchScale;
          }
          externalScrollDeltaRef.current = 0;
        }

        // Exact Vektor Lab inertia: pos += (target - pos) * (1 - (1 - 0.12)^(dt * 30))
        const easeAlpha = 1 - Math.pow(1 - 0.12, dt * 30);
        const diff = targetPosRef.current - currentPosRef.current;
        currentPosRef.current += diff * easeAlpha;
        scrollSpeedRef.current = Math.abs(diff);

        // Morph progress between curved strip (0) and 5x2 / 2x5 grid (1)
        const targetGrid = isGridModeRef.current ? 1 : 0;
        const gridLerp = isSoftwareGl ? 0.58 : 1 - Math.pow(0.82, dt * 60);
        gridMixRef.current += (targetGrid - gridMixRef.current) * gridLerp;
        if (Math.abs(targetGrid - gridMixRef.current) < 0.002) {
          gridMixRef.current = targetGrid;
        }
        const gMix = gridMixRef.current;

        // Palette lerp at 5% per frame
        if (bgMat && glassMat) {
          const palRgb = VEKTOR_PALETTES[paletteRef.current] || VEKTOR_PALETTES.GREEN;
          targetBaseVec.set(palRgb[0], palRgb[1], palRgb[2]);
          bgMat.uniforms.uBase.value.lerp(targetBaseVec, 0.05);
          bgMat.uniforms.uTime.value = elapsedSec;
          glassMat.uniforms.uTime.value = elapsedSec;
        }

        // Determine center card across ALL sector works & scramble title while moving
        const center = findCenterCardIndex(currentPosRef.current, activePitch, Math.max(totalSlots, 1));
        const prefetchKey = `${totalSlots}:${center.virtualIndex}:${isGridModeRef.current}:${gridPageRef.current}`;
        if (prefetchKey !== lastPrefetchedKey) {
          lastPrefetchedKey = prefetchKey;
          prefetchWindow(center.virtualIndex, isGridModeRef.current, gridPageRef.current);
        }

        if (center.uniqueIndex !== centerUniqueIdxRef.current) {
          centerUniqueIdxRef.current = center.uniqueIndex;
          if (sfxEnabledRef.current && vis > 0.6 && !isGridModeRef.current) {
            soundFX.playBlip(1400, 0.04, 0.035);
          }
        }

        if (tickElRef.current) {
          const pct = totalSlots <= 1 ? 0 : (center.uniqueIndex / (totalSlots - 1)) * 100;
          tickElRef.current.style.left = `${pct}%`;
        }
        if (counterElRef.current) {
          const pad = Math.max(2, String(totalSlots).length);
          const nextCounter =
            totalSlots > 0
              ? `${String(center.uniqueIndex + 1).padStart(pad, '0')} / ${String(totalSlots).padStart(pad, '0')}`
              : '00 / 00';
          if (counterElRef.current.textContent !== nextCounter) {
            counterElRef.current.textContent = nextCounter;
          }
        }

        const titleEl = titleElRef.current;
        if (titleEl) {
          const curSlot = activeSlots[center.uniqueIndex];
          if (Math.abs(diff) > 0.004 && !isGridModeRef.current) {
            if (frameCounter % 3 === 0) {
              titleEl.textContent = generateScrambleCode();
            }
          } else if (curSlot) {
            titleEl.textContent = curSlot.code;
          }
        }

        // Update all 13 pooled cards (virtualized across ALL sector works) + floating DOM code labels
        const introElapsedSec = (now - introStartMs) / 1000;
        const revealCutoff = isMobile ? 0.96 : 0.78;
        const labelCutoff = isMobile ? 0.72 : 0.68;
        const useGridAssignment = isGridModeRef.current || gMix > 0.01;
        const pageOffset = gridPageRef.current * GRID_PAGE_SIZE;

        for (const c of createdCards) {
          const vIdx = getVirtualSlotForPoolMesh(c.poolIndex, center.virtualIndex, POOL_SIZE);
          const uX = vIdx * activePitch - currentPosRef.current;
          c.uX = uX;

          let nextSlotIdx = -1;
          let copyFade = 0;

          if (useGridAssignment) {
            if (c.poolIndex < GRID_PAGE_SIZE) {
              const gIdx = pageOffset + c.poolIndex;
              if (gIdx < totalSlots) {
                nextSlotIdx = gIdx;
                copyFade = 1;
              } else {
                nextSlotIdx = -1;
                copyFade = 0;
              }
            } else {
              nextSlotIdx = totalSlots > 0 ? wrapSlotIndex(vIdx, totalSlots) : -1;
              copyFade = totalSlots > 0 ? clamp(1 - gMix * 2.4, 0, 1) : 0;
            }
          } else if (totalSlots > 0) {
            nextSlotIdx = wrapSlotIndex(vIdx, totalSlots);
            copyFade = 1;
          }

          c.copyFade = copyFade;
          const slot = nextSlotIdx >= 0 ? activeSlots[nextSlotIdx] : null;
          const nextImageUrl = slot?.image || '';

          // Hot-bind slot & texture whenever this pool mesh recycles to a new project
          if (c.slotIndex !== nextSlotIdx || c.boundImageUrl !== nextImageUrl) {
            const wasPreviouslyBound = c.slotIndex !== -1;
            c.slotIndex = nextSlotIdx;
            c.virtualIndex = vIdx;
            c.boundImageUrl = nextImageUrl;

            const lblEl = labelRefs.current[c.poolIndex];
            if (lblEl) {
              lblEl.textContent = slot?.code || '';
            }

            const fbImg = fallbackImgRefs.current[c.poolIndex];
            if (fbImg && slot) {
              if (fbImg.getAttribute('src') !== slot.image) {
                fbImg.src = slot.image;
              }
              fbImg.alt = slot.title;
            }

            if (c.mat && renderer && !contextLost) {
              if (nextImageUrl) {
                const texEntry = requestTexture(nextImageUrl);
                if (texEntry?.tex) {
                  c.mat.uniforms.uMap.value = texEntry.tex;
                  c.mat.uniforms.uReady.value = 1;
                } else {
                  if (fallbackTex) c.mat.uniforms.uMap.value = fallbackTex;
                  c.mat.uniforms.uReady.value = 0;
                }
              } else {
                if (fallbackTex) c.mat.uniforms.uMap.value = fallbackTex;
                c.mat.uniforms.uReady.value = 0;
              }

              // When recycled off-screen in strip mode, arm the 5x7 block-reveal for re-entry
              if (wasPreviouslyBound && !useGridAssignment && Math.abs(uX) >= revealCutoff) {
                c.wasVisible = false;
                c.mat.uniforms.uRev.value = 0;
              }
            }
          }

          // Hover scale (1.5% scale up + 8% brightness)
          const isHov = hoveredPoolIdx === c.poolIndex && copyFade > 0.2 ? 1 : 0;
          c.hoverAmount += (isHov - c.hoverAmount) * 0.18;
          const hoverScale = 1 + c.hoverAmount * 0.015;

          const gr = computeVektorGridRect(c.poolIndex % GRID_PAGE_SIZE, W, H);
          const tl = computeCardPoint(uX, -0.5, -0.5, W, H, hoverScale, gMix, gr);
          const tr = computeCardPoint(uX, 0.5, -0.5, W, H, hoverScale, gMix, gr);
          const br = computeCardPoint(uX, 0.5, 0.5, W, H, hoverScale, gMix, gr);

          if (c.mat && renderer && !contextLost) {
            c.mat.uniforms.uX.value = uX;
            c.mat.uniforms.uGrid.value = gMix;
            c.mat.uniforms.uOpacity.value = copyFade;
            c.mat.uniforms.uHover.value = c.hoverAmount;
            c.mat.uniforms.uS.value = hoverScale;

            // Contain-fit aspect for current card screen size so wide/landscape images zoom out cleanly instead of cropping
            const cardW = Math.max(br.x - tl.x, 1);
            const cardH = Math.max(br.y - tl.y, 1);
            const cardAspect = cardW / cardH;
            const cachedTex = c.boundImageUrl ? textureCache.get(c.boundImageUrl) : undefined;
            if (cachedTex?.tex && c.mat.uniforms.uReady.value < 0.5) {
              c.mat.uniforms.uMap.value = cachedTex.tex;
              c.mat.uniforms.uReady.value = 1;
            }
            const texAspect = cachedTex?.tex ? cachedTex.aspect : cardAspect;
            c.mat.uniforms.uCover.value.set(
              texAspect > cardAspect ? 1 : cardAspect / texAspect,
              texAspect > cardAspect ? texAspect / cardAspect : 1
            );

            // 5x7 block-reveal timing: intro stagger + re-reveal every time card enters viewport band
            const inRange = copyFade > 0.05 && (Math.abs(uX) < revealCutoff || gMix > 0.25);
            if (introElapsedSec < 1.8) {
              const introRev = clamp((introElapsedSec - 0.16 - Math.abs(uX) * 0.65) / 0.9, 0, 1);
              c.mat.uniforms.uRev.value = introRev;
              if (inRange) c.wasVisible = true;
            } else {
              if (inRange && !c.wasVisible) {
                c.wasVisible = true;
                c.revealStart = now;
                c.revealDelay = Math.random() * 45;
                c.mat.uniforms.uRev.value = 0;
              } else if (!inRange && c.wasVisible) {
                c.wasVisible = false;
              }
              if (c.wasVisible) {
                const revT = clamp((now - c.revealStart - c.revealDelay) / 520, 0, 1);
                c.mat.uniforms.uRev.value = revT;
              }
            }
          } else {
            // Pure CSS fallback positioning matching exact smile-band & 2x5 / 5x2 grid math
            const fbEl = fallbackCardRefs.current[c.poolIndex];
            if (fbEl) {
              const onScreen = copyFade > 0.05 && (gMix > 0.25 || Math.abs(uX) < 0.88);
              if (onScreen) {
                const cardW = Math.max(br.x - tl.x, 1);
                const cardH = Math.max(br.y - tl.y, 1);
                fbEl.style.opacity = String(copyFade);
                fbEl.style.width = `${cardW.toFixed(1)}px`;
                fbEl.style.height = `${cardH.toFixed(1)}px`;
                fbEl.style.transform = `translate3d(${tl.x.toFixed(1)}px, ${tl.y.toFixed(1)}px, 0)`;
                fbEl.style.filter = c.hoverAmount > 0.02 ? `brightness(${(1 + c.hoverAmount * 0.1).toFixed(3)})` : '';
              } else {
                fbEl.style.opacity = '0';
              }
            }
          }

          // Position & tilt DOM card code label above card's top-left corner
          const lbl = labelRefs.current[c.poolIndex];
          if (lbl) {
            const showLabel =
              copyFade > 0.2 && Boolean(slot) && (gMix > 0.3 || Math.abs(uX) < labelCutoff);
            if (showLabel) {
              const angleRad = Math.atan2(tr.y - tl.y, tr.x - tl.x);
              lbl.style.opacity = String(copyFade * 0.68);
              lbl.style.transform = `translate3d(${tl.x + 2}px, ${tl.y - Math.max(H * 0.005, 4)}px, 0) translateY(-100%) rotate(${angleRad}rad)`;
            } else {
              lbl.style.opacity = '0';
            }
          }
        }

        // Update non-visible verification state attributes
        container.dataset.totalSlots = String(totalSlots);
        container.dataset.centerIndex = String(center.uniqueIndex);
        container.dataset.centerCode = activeSlots[center.uniqueIndex]?.code || '';
        container.dataset.gridMode = String(isGridModeRef.current);
        container.dataset.gridPage = String(gridPageRef.current);
        container.dataset.palette = paletteRef.current;

        if (renderer && !contextLost && rt && pass1Scene && pass1Camera && pass2Scene && pass2Camera) {
          // Render Pass 1 -> RenderTarget
          renderer.setRenderTarget(rt);
          renderer.clear();
          renderer.render(pass1Scene, pass1Camera);

          // Render Pass 2 -> Screen (glass rim refraction + RGB edge lights over transparent center)
          renderer.setRenderTarget(null);
          renderer.clear();
          renderer.render(pass2Scene, pass2Camera);

          if (isSoftwareGl) {
            afterDraw(tick);
          } else {
            frameId = requestAnimationFrame(tick);
          }
        } else {
          frameId = requestAnimationFrame(tick);
        }
      } else {
        // Light idle check while user is still above in the Vante ribbon
        timerId = window.setTimeout(() => {
          if (!disposed) frameId = requestAnimationFrame(tick);
        }, 120);
      }
    };

    const startLoop = () => {
      if (!disposed) {
        introStartMs = performance.now();
        frameId = requestAnimationFrame(tick);
      }
    };

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(startLoop).catch(startLoop);
    } else {
      startLoop();
    }

    return () => {
      disposed = true;
      retriggerRevealRef.current = null;
      cancelAnimationFrame(frameId);
      window.clearTimeout(timerId);
      window.removeEventListener('resize', resize);
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('wheel', onWheel);
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchEnd);

      createdCards.forEach((c) => {
        c.geo?.dispose();
        c.mat?.dispose();
      });
      textureCache.forEach((entry) => entry.tex?.dispose());
      textureCache.clear();
      fallbackTex?.dispose();
      bgGeo?.dispose();
      bgMat?.dispose();
      glassGeo?.dispose();
      glassMat?.dispose();
      rt?.dispose();
      safeGl?.dispose();
      cardsRef.current = [];
    };
  }, [externalScrollDeltaRef]);

  const isVisibleInteractive = visibility > 0.45;

  return (
    <div
      ref={containerRef}
      data-testid="vektor-sector-gallery"
      data-sector={sectorId}
      data-visible={String(isVisibleInteractive)}
      className={`absolute inset-0 w-full h-full overflow-hidden font-mono text-[#e7e4ee] select-none touch-pan-y transition-opacity duration-300 ${
        isVisibleInteractive ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      style={{ opacity: visibility }}
    >
      {/* Full-Viewport 2-Pass WebGL Glass-Rim Curved Gallery Canvas */}
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 w-full h-full block ${webglFallback ? 'hidden' : ''}`}
      />

      {/* Graceful CSS Curved Smile-Band + Vivid Glass Rim Fallback when WebGL is disabled/blocked */}
      {webglFallback && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0"
            style={{
              background:
                'radial-gradient(ellipse at 50% 50%, rgba(15,14,20,0.22) 22%, rgba(15,14,20,0.68) 92%)',
              boxShadow:
                'inset 0 0 85px rgba(126, 232, 250, 0.24), inset 0 0 140px rgba(206, 159, 252, 0.2), inset 0 -55px 95px rgba(255, 166, 214, 0.2)',
            }}
          />
          <div className="pointer-events-none absolute inset-0 z-[5] overflow-hidden">
            {Array.from({ length: VEKTOR_CONSTANTS.POOL_SIZE }).map((_, i) => {
              const slot = slots.length > 0 ? slots[i % slots.length] : null;
              return (
                <div
                  key={`fb-${i}`}
                  ref={(el) => {
                    fallbackCardRefs.current[i] = el;
                  }}
                  className="absolute left-0 top-0 rounded-[10px] overflow-hidden bg-transparent border border-white/12 shadow-[0_18px_46px_rgba(0,0,0,0.65)] will-change-transform"
                  style={{ opacity: 0 }}
                >
                  <img
                    ref={(el) => {
                      fallbackImgRefs.current[i] = el;
                    }}
                    src={slot?.image || ''}
                    alt={slot?.title || ''}
                    loading="lazy"
                    className="w-full h-full bg-transparent object-contain"
                  />
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Floating Monospace Code Labels Positioned by CPU Vertex Mirror */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {Array.from({ length: VEKTOR_CONSTANTS.POOL_SIZE }).map((_, i) => {
          const slot = slots.length > 0 ? slots[i % slots.length] : null;
          return (
            <div
              key={i}
              ref={(el) => {
                labelRefs.current[i] = el;
              }}
              className="absolute left-0 top-0 origin-bottom-left uppercase tracking-[0.04em] text-[#e7e4ee] whitespace-nowrap will-change-transform"
              style={{
                fontSize: 'max(9px, 0.74vw)',
                opacity: 0,
              }}
            >
              {slot?.code || ''}
            </div>
          );
        })}
      </div>

      {/* TOP VEKTOR NAV (Positioned cleanly below the site's fixed global Header or inside embedded stage) */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-20 uppercase tracking-[0.04em]"
        style={{ fontSize: 'max(9px, 0.74vw)' }}
      >
        {/* Choose Sector Hub Link (Left 28.5%, Top 74px) — hidden in embeddedOfferMode */}
        {!embeddedOfferMode && (
          <button
            type="button"
            onClick={() => {
              setSectorMenuOpen((o) => !o);
              showToast(`${sectorName.toUpperCase()} — ${projects.length} WORKS`);
            }}
            className="hidden md:inline-block pointer-events-auto absolute left-[28.5%] top-[74px] text-[#e7e4ee] hover:text-white transition-colors after:content-[''] after:block after:h-px after:bg-[#e7e4ee] after:scale-x-0 hover:after:scale-x-100 after:origin-right hover:after:origin-left after:transition-transform after:duration-[450ms] after:ease-[cubic-bezier(0.16,1,0.3,1)] whitespace-nowrap"
          >
            CHOOSE SECTOR
          </button>
        )}

        {/* LIST / GRID Toggle */}
        <button
          type="button"
          onClick={toggleGridMode}
          aria-pressed={isGridMode}
          className={`pointer-events-auto absolute left-[6%] md:left-[37.5%] ${
            embeddedOfferMode ? 'top-6 md:top-8' : 'top-[86px] md:top-[96px]'
          } text-[#e7e4ee] hover:text-white transition-colors after:content-[''] after:block after:h-px after:bg-[#e7e4ee] after:scale-x-0 hover:after:scale-x-100 after:origin-right hover:after:origin-left after:transition-transform after:duration-[450ms] after:ease-[cubic-bezier(0.16,1,0.3,1)] whitespace-nowrap`}
        >
          {isGridMode ? 'STRIP/CURVE' : 'LIST/GRID'}
        </button>

        {/* Center Geometric Line-Art Studio Glyph */}
        <div
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 ${
            embeddedOfferMode ? 'top-4 md:top-5' : 'top-[68px]'
          } flex flex-col items-center gap-0.5`}
        >
          <svg
            viewBox="0 0 40 46"
            className="w-[max(20px,2.2vw)] h-auto"
            fill="none"
            stroke="#e7e4ee"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            {/* Vertical stem & crossbar */}
            <line x1="20" y1="2" x2="20" y2="34" />
            <line x1="11" y1="10" x2="29" y2="10" />
            {/* Circle r7 with inner dot r2.4 */}
            <circle cx="20" cy="21" r="7" />
            <circle cx="20" cy="21" r="2.4" fill="#e7e4ee" />
            {/* Side ticks */}
            <line x1="6" y1="21" x2="10" y2="21" />
            <line x1="30" y1="21" x2="34" y2="21" />
            {/* Two little legs */}
            <line x1="16" y1="34" x2="12" y2="43" />
            <line x1="24" y1="34" x2="28" y2="43" />
          </svg>
          <span
            className="text-[#e7e4ee] tracking-[0.12em]"
            style={{ fontSize: 'max(8px, 0.62vw)' }}
          >
            3DR
          </span>
        </div>

        {/* REPLAY RIBBON (hidden in embeddedOfferMode) */}
        {!embeddedOfferMode && (
          <button
            type="button"
            onClick={onReplayRibbon}
            className="pointer-events-auto absolute right-[6%] md:right-auto md:left-[60.8%] top-[86px] md:top-[96px] text-[#e7e4ee] hover:text-white transition-colors after:content-[''] after:block after:h-px after:bg-[#e7e4ee] after:scale-x-0 hover:after:scale-x-100 after:origin-right hover:after:origin-left after:transition-transform after:duration-[450ms] after:ease-[cubic-bezier(0.16,1,0.3,1)] whitespace-nowrap"
          >
            REPLAY RIBBON
          </button>
        )}

        {/* LET'S TALK / Claim $100 Slot CTA */}
        <button
          type="button"
          onClick={onRequestClick}
          className={`${
            embeddedOfferMode
              ? 'inline-block right-[6%] md:right-auto md:left-[60.8%] top-6 md:top-8 text-[#fe1e34] font-bold'
              : 'hidden md:inline-block left-[68.2%] top-[74px] text-[#e7e4ee]'
          } pointer-events-auto absolute hover:text-white transition-colors after:content-[''] after:block after:h-px after:bg-[#e7e4ee] after:scale-x-0 hover:after:scale-x-100 after:origin-right hover:after:origin-left after:transition-transform after:duration-[450ms] after:ease-[cubic-bezier(0.16,1,0.3,1)] whitespace-nowrap`}
        >
          {embeddedOfferMode ? 'CLAIM $100 SLOT ↓' : "LET'S TALK"}
        </button>
      </div>

      {/* Optional Quick Sector Drawer (toggled by clicking CHOOSE SECTOR or footer sector label) */}
      {sectorMenuOpen && (
        <div className="absolute left-1/2 -translate-x-1/2 top-[128px] z-30 flex flex-wrap items-center justify-center gap-2 px-4 py-2.5 rounded-[8px] bg-[#0f0e14]/92 border border-[#e7e4ee]/15 max-w-[90vw]">
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setSectorMenuOpen(false);
                onSelectCategory(cat.id);
              }}
              className={`px-2 py-1 text-[10px] uppercase tracking-[0.06em] transition-colors whitespace-nowrap ${
                cat.id === sectorId
                  ? 'text-[#fe1e34] font-semibold'
                  : 'text-[#e7e4ee]/70 hover:text-[#e7e4ee]'
              }`}
            >
              {cat.id === sectorId ? `▪ ${cat.label}` : cat.label}
            </button>
          ))}
        </div>
      )}

      {/* SPINNING 3D CROSS (Centred at Left 50%, Top 76% desktop / 68% mobile) */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 top-[68%] md:top-[76%] z-20 transition-opacity duration-500 ${
          isGridMode ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-auto'
        }`}
      >
        <SpinningChromeCross
          speedRef={scrollSpeedRef}
          active={isVisibleInteractive && !isGridMode && !activeOverlaySlot}
          onClick={handleCrossClick}
        />
      </div>

      {/* GIANT MONOSPACE SCRAMBLING TITLE (Left 29%, Top 85.7% desktop; Centered, Top 76.5% mobile) */}
      <div
        ref={titleElRef}
        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 md:left-[29%] md:translate-x-0 top-[76.5%] md:top-[85.7%] -translate-y-1/2 z-20 font-mono font-normal tracking-[0.02em] whitespace-pre text-center md:text-left text-[#e7e4ee] transition-opacity duration-500 max-w-[92vw] overflow-hidden text-ellipsis ${
          isGridMode ? 'opacity-0' : 'opacity-100'
        }`}
        style={{ fontSize: 'clamp(19px, 4.5vw, 74px)' }}
      >
        {slots[0]?.code || sectorName.toUpperCase()}
      </div>

      {/* PROGRESS RULE, SLIDING 1x7px TICK & FULL-SECTOR COUNTER / STEPPERS */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 md:left-[57.1%] md:translate-x-0 top-[85%] md:top-[89.7%] -translate-y-1/2 z-20 flex items-center gap-3 transition-opacity duration-500 ${
          isGridMode ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-auto'
        }`}
      >
        <div className="pointer-events-none relative w-[34vw] md:w-[13.8vw] h-px bg-[#e7e4ee]/50">
          <div
            ref={tickElRef}
            className="absolute top-1/2 -translate-y-1/2 w-[1px] h-[7px] bg-[#e7e4ee]"
            style={{
              left: '0%',
              transition: 'left 0.45s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          />
        </div>

        <div
          className="inline-flex items-center gap-2 uppercase tracking-[0.06em] text-[#e7e4ee]/80 tabular-nums whitespace-nowrap"
          style={{ fontSize: 'max(9px, 0.72vw)' }}
        >
          <button
            type="button"
            onClick={() => stepStrip(-1)}
            aria-label="Previous work in sector"
            className="px-1.5 py-0.5 text-[#e7e4ee]/70 hover:text-white transition-colors"
          >
            ←
          </button>
          <span ref={counterElRef} data-testid="vektor-counter">
            {slots.length > 0
              ? `${String(1).padStart(Math.max(2, String(slots.length).length), '0')} / ${String(slots.length).padStart(Math.max(2, String(slots.length).length), '0')}`
              : '00 / 00'}
          </span>
          <button
            type="button"
            onClick={() => stepStrip(1)}
            aria-label="Next work in sector"
            className="px-1.5 py-0.5 text-[#e7e4ee]/70 hover:text-white transition-colors"
          >
            →
          </button>
        </div>
      </div>

      {/* GRID MODE PAGINATION BAR (Allows browsing ALL sector works 10 per page in LIST/GRID mode) */}
      {isGridMode && totalGridPages > 1 && (
        <div
          data-testid="vektor-grid-pagination"
          className="pointer-events-auto absolute left-1/2 -translate-x-1/2 bottom-[8.8%] md:bottom-[7.2%] z-20 inline-flex items-center gap-2 md:gap-4 uppercase tracking-[0.06em] text-[#e7e4ee]/85 tabular-nums whitespace-nowrap"
          style={{ fontSize: 'max(9px, 0.74vw)' }}
        >
          <button
            type="button"
            onClick={() => goToGridPage(safeGridPage - 1)}
            aria-label="Previous grid page"
            className="px-1.5 md:px-2 py-1 text-[#e7e4ee]/75 hover:text-white transition-colors"
          >
            ← PREV
          </button>
          <span>
            PAGE {String(safeGridPage + 1).padStart(2, '0')} / {String(totalGridPages).padStart(2, '0')} ·{' '}
            {safeGridPage * VEKTOR_CONSTANTS.GRID_PAGE_SIZE + 1}–
            {Math.min((safeGridPage + 1) * VEKTOR_CONSTANTS.GRID_PAGE_SIZE, slots.length)} OF {slots.length}
          </span>
          <button
            type="button"
            onClick={() => goToGridPage(safeGridPage + 1)}
            aria-label="Next grid page"
            className="px-1.5 md:px-2 py-1 text-[#e7e4ee]/75 hover:text-white transition-colors"
          >
            NEXT →
          </button>
        </div>
      )}

      {/* FOOTER (Bottom 2.1%) */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-[2.1%] z-20 uppercase tracking-[0.04em]"
        style={{ fontSize: 'max(9px, 0.74vw)' }}
      >
        {/* SFX Toggle (Left 1.4%) — controls unified site-wide tech SFX (enabled by default) */}
        <button
          type="button"
          onClick={() => {
            const nextMuted = soundFX.toggleMute();
            setSfxEnabled(!nextMuted);
            if (!nextMuted) soundFX.playBlip(660, 0.06, 0.05);
          }}
          aria-pressed={sfxEnabled}
          className="pointer-events-auto absolute left-[2%] md:left-[1.4%] bottom-0 inline-flex items-center gap-1.5 text-[#e7e4ee]/80 hover:text-[#e7e4ee] transition-colors whitespace-nowrap"
        >
          <svg
            viewBox="0 0 16 14"
            className="w-3.5 h-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            aria-hidden="true"
          >
            <path d="M2 5h2.5L8 2v10L4.5 9H2z" />
            {sfxEnabled && (
              <>
                <path d="M10.5 4.5a3.5 3.5 0 0 1 0 5" />
                <path d="M12.8 2.5a6.5 6.5 0 0 1 0 9" />
              </>
            )}
          </svg>
          <span>SFX</span>
        </button>

        {/* Active Sector Hub Label (Left 29.1%, hidden on mobile and in embeddedOfferMode) */}
        {!embeddedOfferMode && (
          <button
            type="button"
            onClick={() => setSectorMenuOpen((o) => !o)}
            className="hidden md:inline-block pointer-events-auto absolute left-[29.1%] bottom-0 text-[#e7e4ee]/70 hover:text-[#e7e4ee] transition-colors whitespace-nowrap"
          >
            {sectorName.toUpperCase()} HUB
          </button>
        )}

        {/* Studio Mark Centered at 50% */}
        <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-0 text-[#e7e4ee]/85 whitespace-nowrap">
          3D REQUESTS
        </span>

        {/* Year at Left 68.8% (hidden on mobile) */}
        <span className="hidden md:inline-block pointer-events-none absolute left-[68.8%] bottom-0 text-[#e7e4ee]/60 whitespace-nowrap">
          ©2026
        </span>

        {/* Stacked Right-Aligned Palette Switcher (Right 1.2%) */}
        <div
          className="pointer-events-auto absolute right-[2%] md:right-[1.2%] bottom-0 flex flex-col items-end text-right leading-[1.18]"
          style={{ fontSize: 'max(8px, 0.66vw)' }}
        >
          {PALETTE_ORDER.map((id) => {
            const active = palette === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setPalette(id);
                  if (sfxEnabledRef.current) {
                    soundFX.playBlip(660, 0.04, 0.035);
                  }
                }}
                className={`uppercase tracking-[0.04em] transition-opacity whitespace-nowrap ${
                  active ? 'opacity-100 text-[#e7e4ee]' : 'opacity-55 hover:opacity-85 text-[#e7e4ee]'
                }`}
              >
                {active ? `▪ ${id}` : id}
              </button>
            );
          })}
        </div>
      </div>

      {/* Centered Transient Toast */}
      {toastMsg && (
        <div
          role="status"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-40 px-4 py-2 bg-[#0f0e14]/92 border border-[#e7e4ee]/20 text-[11px] uppercase tracking-[0.08em] text-[#e7e4ee]"
        >
          {toastMsg}
        </div>
      )}

      {/* VEKTOR LAB CLIP-PATH 5x7 BLOCK-REVEAL DETAIL OVERLAY (portaled to body to escape transformed 820vh track) */}
      {activeOverlaySlot &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={activeOverlaySlot.title}
            data-testid="vektor-detail-overlay"
            className="fixed inset-0 z-[999] bg-[#0f0e14]/[0.95] font-mono text-[#e7e4ee] flex items-center justify-center overflow-y-auto px-6 md:px-14 py-14"
            style={{
              clipPath: overlayOpen ? 'inset(0% 0% 0% 0%)' : 'inset(50% 0% 50% 0%)',
              transition: 'clip-path 0.7s cubic-bezier(0.77, 0, 0.18, 1)',
            }}
          >
            {/* Top-Right CLOSE Button */}
            <button
              type="button"
              onClick={closeCardDetail}
              className="absolute right-6 md:right-10 top-6 md:top-8 text-[#e7e4ee] hover:text-white uppercase tracking-[0.08em] text-xs after:content-[''] after:block after:h-px after:bg-[#e7e4ee] after:scale-x-0 hover:after:scale-x-100 after:origin-right hover:after:origin-left after:transition-transform after:duration-[450ms]"
            >
              CLOSE
            </button>

            <div className="w-full max-w-6xl grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-14 items-center">
              {/* Left: High-Res Project Image with 5x7 Dark Block Glitch Reveal */}
              <div className="flex justify-center md:justify-end">
                <div className="relative h-[44vh] md:h-[70vh] aspect-[0.68] rounded-[0.6vw] overflow-hidden bg-transparent border border-white/10">
                  <img
                    src={activeOverlaySlot.project.heroImage || activeOverlaySlot.image}
                    alt={activeOverlaySlot.title}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full bg-transparent ${
                      activeOverlaySlot.project.removeHeroBackground
                        ? 'object-contain p-3'
                        : 'object-cover'
                    }`}
                  />
                  {/* 5x7 Dark Block Vanish Overlay */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 grid grid-cols-5 grid-rows-7"
                  >
                    {overlayClearedBlocks.map((cleared, idx) => (
                      <div
                        key={idx}
                        className="bg-[#0b0b0f] transition-opacity duration-200"
                        style={{ opacity: cleared ? 0 : 1 }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Right: Project Index, Giant Monospace Title, Description & Studio Actions */}
              <div className="space-y-5 text-left">
                <p className="text-xs uppercase tracking-[0.08em] text-[#e7e4ee]/56">
                  WORK {String(activeOverlaySlot.index + 1).padStart(2, '0')} · {sectorName.toUpperCase()} · {sectorSubtitle.toUpperCase()}
                </p>

                <h3
                  className="font-mono font-normal tracking-[0.02em] leading-[1.05] text-[#e7e4ee]"
                  style={{ fontSize: 'clamp(28px, 4.2vw, 66px)' }}
                >
                  {activeOverlaySlot.code}
                </h3>

                <p className="text-sm text-[#e7e4ee]/90 font-medium">
                  {activeOverlaySlot.title}
                </p>

                <p className="text-xs md:text-sm text-[#e7e4ee]/72 leading-[1.7] max-w-[44ch]">
                  {activeOverlaySlot.description}
                </p>

                <div className="pt-2 flex flex-wrap gap-x-6 gap-y-2 text-[11px] text-[#e7e4ee]/56 border-t border-[#e7e4ee]/12">
                  <span>POLY: {activeOverlaySlot.project.technicalSpecs.polycount}</span>
                  <span>MESH: {activeOverlaySlot.project.technicalSpecs.topologyType}</span>
                  <span>CLIENT: {activeOverlaySlot.project.client}</span>
                </div>

                <div className="pt-3 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      const proj = activeOverlaySlot.project;
                      setActiveOverlaySlot(null);
                      setOverlayOpen(false);
                      onSelectProject(proj);
                    }}
                    className="px-4 py-2.5 bg-[#e7e4ee] text-[#0f0e14] hover:bg-white text-[11px] uppercase tracking-[0.08em] font-medium transition-colors"
                  >
                    Inspect Full Case Study →
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveOverlaySlot(null);
                      setOverlayOpen(false);
                      onRequestClick();
                    }}
                    className="px-4 py-2.5 border border-[#e7e4ee]/25 text-[#e7e4ee] hover:border-[#fe1e34] hover:text-white text-[11px] uppercase tracking-[0.08em] transition-colors"
                  >
                    Commission Similar ↗
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
