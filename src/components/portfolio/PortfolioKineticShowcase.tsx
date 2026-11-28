import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  motion,
  useScroll,
  useTransform,
  useSpring,
  useReducedMotion,
  AnimatePresence,
} from 'framer-motion';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { PortfolioCategory, PortfolioSectorItem, ProjectItem } from '../../types.ts';
import { soundFX } from '../../utils/soundFX.ts';
import { magneticCursor } from '../../utils/magneticCursorState.ts';
import { toCloudinaryThumbnailUrl } from '../../utils/cloudinaryUpload.ts';

interface PortfolioKineticShowcaseProps {
  projects: ProjectItem[];
  selectedCategory: PortfolioCategory;
  onSelectCategory: (cat: PortfolioCategory) => void;
  onSelectProject: (project: ProjectItem) => void;
  onExploreWorkClick: () => void;
  onRequestClick: (preselectedType?: string) => void;
  isReady?: boolean;
  isLoading?: boolean;
  fetchError?: string | null;
  onRetry?: () => void;
  sectorMeta?: { id: PortfolioCategory; label: string; subtitle: string }[];
  sectorItems?: PortfolioSectorItem[];
}

interface SectorCardConfig {
  id: Exclude<PortfolioCategory, 'all'>;
  indexLabel: string;
  label: string;
  subtitle: string;
  fallbackImage: string;
  preferredProjectId: string;
}

// Crisp 8x8 pixel-art 3D studio micro-glyphs for the opening character-decode sequence
const PixelGlyph: React.FC<{ variant: number; className?: string }> = ({ variant, className = '' }) => {
  const shapes: React.ReactNode[] = [
    // 0: Isometric 3D Cube
    <g key="cube">
      <rect x="3" y="1" width="2" height="1" fill="#fcfcfc" />
      <rect x="2" y="2" width="4" height="1" fill="#fe1e34" />
      <rect x="1" y="3" width="6" height="1" fill="#fcfcfc" />
      <rect x="1" y="4" width="2" height="2" fill="#d4d2d2" />
      <rect x="3" y="4" width="2" height="3" fill="#fe1e34" />
      <rect x="5" y="4" width="2" height="2" fill="#7a7777" />
      <rect x="2" y="6" width="4" height="1" fill="#fcfcfc" />
    </g>,
    // 1: Faceted Sphere / Wireframe Orb
    <g key="orb">
      <rect x="2" y="1" width="4" height="1" fill="#fcfcfc" />
      <rect x="1" y="2" width="1" height="4" fill="#d4d2d2" />
      <rect x="6" y="2" width="1" height="4" fill="#d4d2d2" />
      <rect x="2" y="6" width="4" height="1" fill="#fcfcfc" />
      <rect x="2" y="3" width="4" height="1" fill="#fe1e34" />
      <rect x="3" y="2" width="2" height="4" fill="#fcfcfc" opacity="0.65" />
    </g>,
    // 2: CAD Prism / Pyramid
    <g key="prism">
      <rect x="3" y="1" width="2" height="1" fill="#fe1e34" />
      <rect x="2" y="2" width="4" height="1" fill="#fcfcfc" />
      <rect x="2" y="3" width="2" height="2" fill="#d4d2d2" />
      <rect x="4" y="3" width="2" height="2" fill="#fe1e34" />
      <rect x="1" y="5" width="6" height="1" fill="#fcfcfc" />
      <rect x="1" y="6" width="6" height="1" fill="#7a7777" />
    </g>,
    // 3: Star / Spark Node
    <g key="spark">
      <rect x="3" y="0" width="2" height="2" fill="#fe1e34" />
      <rect x="3" y="6" width="2" height="2" fill="#fe1e34" />
      <rect x="0" y="3" width="2" height="2" fill="#fcfcfc" />
      <rect x="6" y="3" width="2" height="2" fill="#fcfcfc" />
      <rect x="2" y="2" width="4" height="4" fill="#d4d2d2" opacity="0.4" />
      <rect x="3" y="3" width="2" height="2" fill="#fcfcfc" />
    </g>,
    // 4: Caliper / Axis Crosshair
    <g key="axis">
      <rect x="1" y="1" width="2" height="1" fill="#fcfcfc" />
      <rect x="1" y="1" width="1" height="6" fill="#fcfcfc" />
      <rect x="1" y="6" width="6" height="1" fill="#fcfcfc" />
      <rect x="3" y="4" width="1" height="1" fill="#fe1e34" />
      <rect x="4" y="3" width="1" height="1" fill="#fe1e34" />
      <rect x="5" y="2" width="2" height="1" fill="#fe1e34" />
      <rect x="6" y="2" width="1" height="2" fill="#fe1e34" />
    </g>,
  ];

  return (
    <svg
      viewBox="0 0 8 8"
      shapeRendering="crispEdges"
      className={`inline-block w-[0.74em] h-[0.74em] align-middle ${className}`}
      aria-hidden="true"
    >
      {shapes[Math.abs(variant) % shapes.length]}
    </svg>
  );
};

// Balanced left/right flanking frames around the centered editorial headline
// Left list ordered outer -> inner (top-left down to bottom-left wing)
const LEFT_FLANK_OFFSETS: { x: number; y: number; rot: number; scale: number }[] = [
  { x: -535, y: -330, rot: -13, scale: 0.92 }, // Outer Upper Left
  { x: -595, y: -105, rot: -7, scale: 0.95 },  // Mid Left
  { x: -515, y: 110, rot: -11, scale: 0.92 },  // Lower Left
  { x: -315, y: 235, rot: -15, scale: 0.88 },  // Inner Bottom-Left Wing
];

// Right list ordered inner -> outer (bottom-right wing up to top-right)
const RIGHT_FLANK_OFFSETS: { x: number; y: number; rot: number; scale: number }[] = [
  { x: 315, y: 235, rot: 15, scale: 0.88 },    // Inner Bottom-Right Wing
  { x: 515, y: 110, rot: 11, scale: 0.92 },    // Lower Right
  { x: 595, y: -105, rot: 7, scale: 0.95 },     // Mid Right
  { x: 535, y: -330, rot: 13, scale: 0.92 },   // Outer Upper Right
];

const OPENING_TITLE = '3D Requests';

type IntroPhase = 'waiting' | 'glyphs' | 'decode' | 'flanked';

/**
 * Inspects a loaded image on a lightweight 32x32 offscreen canvas to determine
 * whether it has a transparent (no-background) perimeter, enabling pop-out cutout framing.
 * Returns null if the canvas is tainted by cross-origin restrictions.
 */
function inspectImageTransparency(img: HTMLImageElement, src: string): boolean | null {
  const lower = src.toLowerCase();
  if (lower.includes('/e_background_removal/')) {
    return true;
  }
  if (
    lower.startsWith('data:image/jpeg') ||
    lower.startsWith('data:image/jpg') ||
    /\.(jpe?g)(\?|#|$)/.test(lower)
  ) {
    return false;
  }

  try {
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;

    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    let borderPixels = 0;
    let transparentBorderPixels = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (x !== 0 && y !== 0 && x !== size - 1 && y !== size - 1) continue;
        borderPixels++;
        if (data[(y * size + x) * 4 + 3] < 235) {
          transparentBorderPixels++;
        }
      }
    }

    return transparentBorderPixels >= Math.max(8, Math.floor(borderPixels * 0.08));
  } catch {
    return null;
  }
}

export const PortfolioKineticShowcase: React.FC<PortfolioKineticShowcaseProps> = ({
  projects,
  selectedCategory,
  onSelectCategory,
  onSelectProject,
  onExploreWorkClick,
  onRequestClick,
  isReady = true,
  isLoading = false,
  fetchError = null,
  onRetry,
  sectorMeta,
  sectorItems,
}) => {
  const shouldReduceMotion = useReducedMotion();

  // Build sectors strictly from live Firestore CMS sectors (never fall back to bundled static data)
  const sectors = useMemo(() => {
    if (!sectorItems || sectorItems.length === 0) {
      return [];
    }

    const sourceList: SectorCardConfig[] = sectorItems.map((item, idx) => ({
      id: item.id as Exclude<PortfolioCategory, 'all'>,
      indexLabel: String(idx + 1).padStart(2, '0'),
      label: item.label,
      subtitle: item.subtitle,
      fallbackImage: item.thumbnail,
      preferredProjectId: item.preferredProjectId || '',
    }));

    return sourceList.map((cfg) => {
      const metaOverride = sectorMeta?.find((m) => m.id === cfg.id);
      const cmsItem = sectorItems.find((s) => s.id === cfg.id);
      const sectorProjects = projects.filter((p) => p.category === cfg.id);
      const preferred =
        sectorProjects.find((p) => p.id === cfg.preferredProjectId) ||
        sectorProjects.find((p) => p.featured) ||
        sectorProjects[0];

      const resolvedImage = toCloudinaryThumbnailUrl(
        cmsItem?.thumbnail || preferred?.heroImage || cfg.fallbackImage || ''
      );

      return {
        ...cfg,
        label: cmsItem?.label || metaOverride?.label || cfg.label,
        subtitle: cmsItem?.subtitle || metaOverride?.subtitle || cfg.subtitle,
        count: sectorProjects.length,
        heroProject: preferred,
        image: resolvedImage,
        projectTitle: preferred?.title || cmsItem?.label || metaOverride?.label || cfg.label,
      };
    });
  }, [projects, sectorMeta, sectorItems]);

  // Intro choreography state — starts directly without waiting for a portfolio preloader
  const [phase, setPhase] = useState<IntroPhase>(
    shouldReduceMotion ? 'flanked' : isReady ? 'glyphs' : 'waiting'
  );
  // True once the initial staggered flight out to the flanking sides finishes
  const [flanksSettled, setFlanksSettled] = useState<boolean>(!!shouldReduceMotion);
  const [decodedCount, setDecodedCount] = useState<number>(
    shouldReduceMotion ? OPENING_TITLE.length : 0
  );
  const [glyphTick, setGlyphTick] = useState<number>(0);

  // ---------------- ACT 1 CHOREOGRAPHED 2.2s FLANK -> FAN MORPH (ONE-WAY LATCH) ----------------
  // Cards sweep out to frame the headline ('flanked') and immediately spend ~2.2 seconds
  // morphing & sorting card-by-card along curved trajectories into their exact slots on the radial fan.
  // Never reverses back to the sides once assembled!
  const [fanMorph, setFanMorph] = useState<number>(shouldReduceMotion ? 1 : 0);
  const [flankSnapshotOffset, setFlankSnapshotOffset] = useState<number>(0);
  const fanMorphRef = useRef<number>(shouldReduceMotion ? 1 : 0);
  const fanMorphStartRef = useRef<number | null>(null);
  const isFanAnimatingRef = useRef<boolean>(false);
  const hasAssembledFanRef = useRef<boolean>(!!shouldReduceMotion);
  const phaseRef = useRef<IntroPhase>(phase);
  phaseRef.current = phase;

  // Sticky scroll-runway refs: scrolling down smoothly accelerates fan rotation for 1 full round
  // through all sectors before releasing naturally into the rest of the page.
  const fanTrackRef = useRef<HTMLDivElement>(null);
  const scrollBarFillRef = useRef<HTMLSpanElement>(null);
  const targetScrollProgressRef = useRef<number>(0);
  const smoothedScrollProgressRef = useRef<number>(0);
  const [isScrollRoundComplete, setIsScrollRoundComplete] = useState<boolean>(false);
  const isScrollRoundCompleteRef = useRef<boolean>(false);

  // Active/hovered sector for inline thumbnail + Act 2 centerpiece showcase
  const [hoveredSectorId, setHoveredSectorId] = useState<Exclude<PortfolioCategory, 'all'> | null>(
    null
  );
  const [spotlightIndex, setSpotlightIndex] = useState<number>(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [transparentImages, setTransparentImages] = useState<Record<string, boolean>>({});
  const probedTransparencyRef = useRef<Set<string>>(new Set());

  const evaluateImageTransparency = useCallback((src: string, img: HTMLImageElement) => {
    if (!src || !img.complete || img.naturalWidth === 0) return;
    if (probedTransparencyRef.current.has(src)) return;
    probedTransparencyRef.current.add(src);

    const detected = inspectImageTransparency(img, src);
    if (detected !== null) {
      setTransparentImages((prev) => (prev[src] === detected ? prev : { ...prev, [src]: detected }));
      return;
    }

    // Fallback for CORS-enabled remote PNG/WebP URLs (e.g., Cloudinary): probe silently with crossOrigin
    const probe = new Image();
    probe.crossOrigin = 'anonymous';
    probe.onload = () => {
      const corsResult = inspectImageTransparency(probe, src);
      if (corsResult !== null) {
        setTransparentImages((prev) =>
          prev[src] === corsResult ? prev : { ...prev, [src]: corsResult }
        );
      }
    };
    probe.src = src;
  }, []);

  // Continuous curved radial wheel carousel state (degrees offset)
  const wheelOffsetRef = useRef<number>(0);
  const wheelVelocityRef = useRef<number>(0);
  const isWheelHoveredRef = useRef<boolean>(false);
  const isDraggingRef = useRef<boolean>(false);
  const dragStartXRef = useRef<number>(0);
  const dragStartOffsetRef = useRef<number>(0);
  const didDragMoveRef = useRef<boolean>(false);
  const [wheelOffset, setWheelOffset] = useState<number>(0);
  const [viewportWidth, setViewportWidth] = useState<number>(
    typeof window !== 'undefined' ? window.innerWidth : 1440
  );
  const [viewportHeight, setViewportHeight] = useState<number>(
    typeof window !== 'undefined' ? window.innerHeight : 900
  );

  // Sync viewport dimensions for responsive, uncropped arc geometry
  useEffect(() => {
    const onResize = () => {
      setViewportWidth(window.innerWidth);
      setViewportHeight(window.innerHeight);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Run the opening sequence ONLY after preloader completes — stops at 'flanked' until user scrolls!
  const timersRef = useRef<number[]>([]);
  const clearAllTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    soundFX.stopDecodeTelemetry(false);
  }, []);

  const runIntroSequence = useCallback(
    (initialDelayMs = 40) => {
      clearAllTimers();
      if (shouldReduceMotion) {
        setPhase('flanked');
        setFlanksSettled(true);
        setDecodedCount(OPENING_TITLE.length);
        hasAssembledFanRef.current = true;
        isFanAnimatingRef.current = false;
        fanMorphRef.current = 1;
        setFanMorph(1);
        return;
      }

      // If the fan has already assembled during this session mount, never send cards back to sides
      if (hasAssembledFanRef.current) {
        setPhase('flanked');
        setFlanksSettled(true);
        setDecodedCount(OPENING_TITLE.length);
        fanMorphRef.current = 1;
        setFanMorph(1);
        return;
      }

      // Reset wheel gently to balanced hero angle & start immediately
      wheelVelocityRef.current = 0;
      isFanAnimatingRef.current = false;
      fanMorphStartRef.current = null;
      fanMorphRef.current = 0;
      setFanMorph(0);
      setPhase('glyphs');
      setFlanksSettled(false);
      setDecodedCount(0);

      // Start continuous high-speed spin + digital decoding telemetry SFX immediately
      soundFX.startDecodeTelemetry();

      // Animated shimmer ticks during the pure-glyph entrance wave (~0.8s)
      for (let g = 1; g <= 5; g++) {
        const tickId = window.setTimeout(() => {
          setGlyphTick((t) => t + 1);
        }, initialDelayMs + g * 145);
        timersRef.current.push(tickId);
      }

      // Act 1B: Letter-by-letter playful pixel-glyph decode into "3D Requests"
      const decodeStartMs = initialDelayMs + 780;
      const startDecodeTimer = window.setTimeout(() => {
        setPhase('decode');
      }, decodeStartMs);
      timersRef.current.push(startDecodeTimer);

      const charStepMs = 80;
      for (let i = 1; i <= OPENING_TITLE.length; i++) {
        const tid = window.setTimeout(() => {
          setDecodedCount(i);
          setGlyphTick((t) => t + 1);
          if (OPENING_TITLE[i - 1] !== ' ') {
            soundFX.playDecodeCharTick(i, OPENING_TITLE.length);
          }
        }, decodeStartMs + i * charStepMs);
        timersRef.current.push(tid);
      }

      // Brief readable beat on "3D Requests" before sorting cards to left & right sides
      const flankStartMs = decodeStartMs + OPENING_TITLE.length * charStepMs + 600;

      // Act 1C: Snapshot current fast-spin wheel offset, stop continuous decode stream with lock chime,
      // and sweep cards cleanly out onto the left/right flanks
      const flankTimer = window.setTimeout(() => {
        soundFX.stopDecodeTelemetry(true);
        setFlankSnapshotOffset(wheelOffsetRef.current);
        setPhase('flanked');
        soundFX.playNextStage();
      }, flankStartMs);
      timersRef.current.push(flankTimer);

      // Start the 2.2s card-by-card sorting morph right as the cards settle onto the sides
      // (zero static 2-second freeze — the full 2.2s is spent gracefully sorting each card into the fan)
      const morphBeginMs = flankStartMs + 1140;
      const morphBeginTimer = window.setTimeout(() => {
        setFlanksSettled(true);
        hasAssembledFanRef.current = true;
        fanMorphStartRef.current = performance.now();
        isFanAnimatingRef.current = true;
        soundFX.playSelect();

        // Subtle ascending mechanical lock ticks synced to each card sorting into its fan slot
        const totalSlots = Math.max(1, sectors.length);
        for (let step = 0; step < totalSlots; step++) {
          const settleDelayMs = Math.round(
            ((step / Math.max(totalSlots - 1, 1)) * 0.52 + 0.34) * 2200
          );
          const sortTickId = window.setTimeout(() => {
            soundFX.playCardSortTick(step, totalSlots);
          }, settleDelayMs);
          timersRef.current.push(sortTickId);
        }
      }, morphBeginMs);
      timersRef.current.push(morphBeginTimer);
    },
    [clearAllTimers, shouldReduceMotion, sectors.length]
  );

  // Trigger opening sequence once live Firestore sectors are available (or show static header if empty)
  useEffect(() => {
    if (!isReady) return;
    if (isLoading || sectors.length === 0) {
      if (!isLoading) {
        setPhase('flanked');
        setDecodedCount(OPENING_TITLE.length);
      }
      return;
    }
    runIntroSequence(40);
    return () => clearAllTimers();
  }, [isReady, isLoading, sectors.length, runIntroSequence, clearAllTimers]);

  const isFanActive = phase === 'flanked' && fanMorph >= 0.94;

  // Responsive arc wheel geometry (hoisted before scroll/RAF effects so scroll spin uses exact totalRingSpan)
  const isMobile = viewportWidth < 640;
  const isTablet = viewportWidth >= 640 && viewportWidth < 1024;
  const isCompactHeight = viewportHeight < 840;
  const isVeryCompactHeight = viewportHeight < 720;

  const wheelRadius = isMobile ? 640 : isTablet ? 980 : 1280;
  const cardWidth = isMobile
    ? 156
    : isTablet
      ? 188
      : isVeryCompactHeight
        ? 172
        : isCompactHeight
          ? 194
          : 214;
  const cardHeight = isMobile
    ? 208
    : isTablet
      ? 246
      : isVeryCompactHeight
        ? 222
        : isCompactHeight
          ? 250
          : 278;
  const cutoutHeadroom = isMobile ? 24 : isCompactHeight ? 28 : 36;
  const fanStageHeight = cardHeight + (isMobile ? 106 : isCompactHeight ? 116 : 138);
  const angleStep = isMobile ? 19.0 : isTablet ? 14.0 : 11.4; // degrees per card slot
  const totalRingSpan = angleStep * Math.max(sectors.length, 1); // full modular cycle (1 complete round of all sectors)
  const totalRingSpanRef = useRef<number>(totalRingSpan);
  totalRingSpanRef.current = totalRingSpan;

  // Responsive scroll-runway distance: enough travel for 1 silky full round through all sectors
  const scrollRunwayPx = isMobile
    ? Math.round(Math.max(viewportHeight * 1.45, 920))
    : isTablet
      ? Math.round(Math.max(viewportHeight * 1.65, 1120))
      : Math.round(Math.max(viewportHeight * 1.85, 1360));
  const fanTrackHeightPx = viewportHeight + scrollRunwayPx;

  // Compute deterministic per-sector flank slot & center-outward sorting choreography
  // so left-arc cards flank on the left, right-arc cards flank on the right, and cards sort symmetrically into place.
  const sectorChoreography = useMemo(() => {
    const count = sectors.length;
    const canonicalEntries = sectors.map((_, idx) => {
      let angle = (idx * angleStep - flankSnapshotOffset) % totalRingSpan;
      if (angle > totalRingSpan / 2) angle -= totalRingSpan;
      if (angle < -totalRingSpan / 2) angle += totalRingSpan;
      return { idx, angle };
    });

    // Order left-to-right across the curved fan arc
    const sortedLeftToRight = [...canonicalEntries].sort((a, b) => a.angle - b.angle);
    const leftCount = Math.ceil(count / 2);
    const rightCount = count - leftCount;

    // Interleave center-outward: bottom inner pair sorts into the fan first, sweeping outward to top corners
    const centerOutOrder: number[] = [];
    let lPtr = leftCount - 1;
    let rPtr = leftCount;
    while (lPtr >= 0 || rPtr < count) {
      if (lPtr >= 0) centerOutOrder.push(sortedLeftToRight[lPtr--].idx);
      if (rPtr < count) centerOutOrder.push(sortedLeftToRight[rPtr++].idx);
    }

    const result: {
      flank: { x: number; y: number; rot: number; scale: number };
      sortStep: number;
      sideSign: -1 | 1;
    }[] = new Array(count);

    sortedLeftToRight.forEach((entry, arcRank) => {
      const isLeftSide = arcRank < leftCount;
      let flank: { x: number; y: number; rot: number; scale: number };
      if (isLeftSide) {
        const mappedIdx =
          leftCount <= 1
            ? LEFT_FLANK_OFFSETS.length - 1
            : Math.round((arcRank / (leftCount - 1)) * (LEFT_FLANK_OFFSETS.length - 1));
        flank = LEFT_FLANK_OFFSETS[mappedIdx];
      } else {
        const rightRank = arcRank - leftCount;
        const mappedIdx =
          rightCount <= 1
            ? 0
            : Math.round((rightRank / (rightCount - 1)) * (RIGHT_FLANK_OFFSETS.length - 1));
        flank = RIGHT_FLANK_OFFSETS[mappedIdx];
      }

      result[entry.idx] = {
        flank,
        sortStep: Math.max(0, centerOutOrder.indexOf(entry.idx)),
        sideSign: isLeftSide ? -1 : 1,
      };
    });

    return result;
  }, [sectors, angleStep, totalRingSpan, flankSnapshotOffset]);

  // Track sticky runway scroll progress (0 -> 1) cleanly on native scroll without blocking page scrolling
  useEffect(() => {
    if (shouldReduceMotion) return;

    const syncScrollProgress = () => {
      const trackEl = fanTrackRef.current;
      if (!trackEl) return;
      const rect = trackEl.getBoundingClientRect();
      const scrollable = Math.max(rect.height - window.innerHeight, 1);
      const progress = Math.min(Math.max(-rect.top / scrollable, 0), 1);
      targetScrollProgressRef.current = progress;

      // If the user starts scrolling down early before the intro reaches the fan morph,
      // gently transition straight into the card-by-card fan sorting so scrolling feels immediately responsive.
      if (progress > 0.03 && !hasAssembledFanRef.current) {
        clearAllTimers();
        setDecodedCount(OPENING_TITLE.length);
        setFlankSnapshotOffset(wheelOffsetRef.current);
        setPhase('flanked');
        setFlanksSettled(true);
        hasAssembledFanRef.current = true;
        fanMorphStartRef.current = performance.now();
        isFanAnimatingRef.current = true;
      }
    };

    syncScrollProgress();
    window.addEventListener('scroll', syncScrollProgress, { passive: true });
    window.addEventListener('resize', syncScrollProgress, { passive: true });
    return () => {
      window.removeEventListener('scroll', syncScrollProgress);
      window.removeEventListener('resize', syncScrollProgress);
    };
  }, [shouldReduceMotion, clearAllTimers]);

  // Continuous curved radial wheel animation + smooth 2.2s card-by-card morph + scroll-driven full-round spin (60fps RAF)
  useEffect(() => {
    if (shouldReduceMotion) return;
    let rafId = 0;
    let lastTime = performance.now();
    const MORPH_DURATION_MS = 2200;
    const SCROLL_ROUNDS = 1.05; // 1 full clean revolution through all sectors + slight visual loop overlap

    const tick = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // 1. Linear master morph progress across 2.2 seconds; each card applies its own single smooth easing curve
      if (isFanAnimatingRef.current && fanMorphStartRef.current !== null) {
        const elapsed = Math.max(0, now - fanMorphStartRef.current);
        // If user scrolls deep into the runway while still morphing, gently assist completion
        const scrollBoost = targetScrollProgressRef.current > 0.14 ? targetScrollProgressRef.current * 0.75 : 0;
        const linear = Math.min(Math.max(elapsed / MORPH_DURATION_MS, scrollBoost), 1);
        fanMorphRef.current = linear;
        setFanMorph(linear);
        if (linear >= 1) {
          isFanAnimatingRef.current = false;
          fanMorphRef.current = 1;
          setFanMorph(1);
        }
      }

      // 2. Smoothly chase native scroll progress inside the sticky fan runway
      const prevScrollP = smoothedScrollProgressRef.current;
      const targetScrollP = targetScrollProgressRef.current;
      const scrollDiff = targetScrollP - prevScrollP;
      const scrollStep =
        Math.abs(scrollDiff) < 0.0001
          ? scrollDiff
          : scrollDiff * (1 - Math.exp(-10.5 * dt));
      const nextScrollP = prevScrollP + scrollStep;
      smoothedScrollProgressRef.current = nextScrollP;

      // Update hairline scroll-round progress indicator at 60fps directly on DOM
      if (scrollBarFillRef.current) {
        scrollBarFillRef.current.style.transform = `scaleX(${Math.max(0.02, nextScrollP)})`;
      }
      const roundDone = nextScrollP >= 0.92;
      if (roundDone !== isScrollRoundCompleteRef.current) {
        isScrollRoundCompleteRef.current = roundDone;
        setIsScrollRoundComplete(roundDone);
      }

      // 3. Drive fan rotation: immediate high-speed intro spin from frame 1 through decode -> normal speed + scroll spin after morph
      if (!isDraggingRef.current) {
        const isIntroSpinning =
          phaseRef.current === 'waiting' ||
          phaseRef.current === 'glyphs' ||
          phaseRef.current === 'decode';
        const isMorphingIntoFan = phaseRef.current === 'flanked' && fanMorphRef.current < 0.98;
        const fanReady = phaseRef.current === 'flanked' && fanMorphRef.current >= 0.94;

        // Immediate high-speed kinetic spin (~5.2 cards/sec across all viewports) from initial load through text decode,
        // calm hold while cards sort from flanks into their exact fan slots,
        // then back to normal smooth 4.2 deg/sec orbital drift once assembled into the fan.
        let baseDrift = 0;
        if (isIntroSpinning) {
          baseDrift = totalRingSpanRef.current * 0.65;
        } else if (fanReady && !isMorphingIntoFan && !isWheelHoveredRef.current) {
          baseDrift = 4.2;
        }

        // Scroll delta smoothly speeds up the fan's rotation through 1 full sector round
        const scrollSpinScale = fanMorphRef.current >= 0.35 ? fanMorphRef.current : 0;
        const scrollSpinDelta =
          scrollStep * totalRingSpanRef.current * SCROLL_ROUNDS * scrollSpinScale;

        const nextOffset =
          wheelOffsetRef.current +
          (baseDrift + wheelVelocityRef.current) * dt +
          scrollSpinDelta;

        wheelVelocityRef.current *= Math.pow(0.06, dt); // smooth friction damping
        if (Math.abs(wheelVelocityRef.current) < 0.05) {
          wheelVelocityRef.current = 0;
        }

        if (Math.abs(nextOffset - wheelOffsetRef.current) > 0.0005) {
          wheelOffsetRef.current = nextOffset;
          setWheelOffset(nextOffset);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [shouldReduceMotion]);

  // Pointer drag handlers for the curved fan wheel (active once assembled into the fan)
  const handleWheelPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isFanActive) return;
    isDraggingRef.current = true;
    didDragMoveRef.current = false;
    dragStartXRef.current = e.clientX;
    dragStartOffsetRef.current = wheelOffsetRef.current;
    wheelVelocityRef.current = 0;
  };

  const handleWheelPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || !isFanActive) return;
    const dx = e.clientX - dragStartXRef.current;
    if (Math.abs(dx) > 6) {
      didDragMoveRef.current = true;
    }
    const sensitivity = viewportWidth < 768 ? 0.095 : 0.055;
    const nextOffset = dragStartOffsetRef.current - dx * sensitivity;
    wheelVelocityRef.current = (nextOffset - wheelOffsetRef.current) * 14;
    wheelOffsetRef.current = nextOffset;
    setWheelOffset(nextOffset);
  };

  const handleWheelPointerUp = () => {
    isDraggingRef.current = false;
  };

  const nudgeWheel = (direction: -1 | 1) => {
    soundFX.playStep(direction);
    wheelVelocityRef.current = direction * 68;
  };

  // Inline thumbnail sector resolves to hovered sector, selected sector, or spotlight sector
  const activePreviewSector = useMemo(() => {
    if (sectors.length === 0) return null;
    if (hoveredSectorId) {
      return sectors.find((s) => s.id === hoveredSectorId) || sectors[0];
    }
    if (selectedCategory !== 'all') {
      return sectors.find((s) => s.id === selectedCategory) || sectors[0];
    }
    return sectors[spotlightIndex % sectors.length];
  }, [hoveredSectorId, selectedCategory, sectors, spotlightIndex]);

  // Gently cycle spotlight sector when idle so the inline thumbnail feels alive
  useEffect(() => {
    if (hoveredSectorId || shouldReduceMotion || sectors.length === 0) return;
    const interval = window.setInterval(() => {
      setSpotlightIndex((prev) => (prev + 1) % sectors.length);
    }, 4500);
    return () => window.clearInterval(interval);
  }, [hoveredSectorId, sectors.length, shouldReduceMotion]);

  // ---------------- ACT 3: HORIZONTAL KINETIC STATEMENT STRIP (00:06) ----------------
  const marqueeBandRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress: marqueeScroll } = useScroll({
    target: marqueeBandRef,
    offset: ['start end', 'end start'],
  });
  const smoothMarquee = useSpring(marqueeScroll, {
    stiffness: 80,
    damping: 24,
    restDelta: 0.001,
  });
  const stripX = useTransform(
    smoothMarquee,
    [0, 1],
    shouldReduceMotion ? ['0%', '0%'] : ['8%', '-10%']
  );
  const leftPeekX = useTransform(
    smoothMarquee,
    [0, 0.5, 1],
    shouldReduceMotion ? [0, 0, 0] : [-55, 0, -30]
  );
  const leftPeekRotate = useTransform(
    smoothMarquee,
    [0, 1],
    shouldReduceMotion ? [0, 0] : [-10, 8]
  );

  const handleSectorCardClick = (sector: (typeof sectors)[number]) => {
    if (didDragMoveRef.current) return;
    soundFX.playSelect();
    onSelectCategory(sector.id);
  };

  return (
    <div className="relative w-full text-[#fcfcfc]">
      {/* =====================================================================
          ACT 1: STICKY SCROLL RUNWAY — GLYPH DECODE -> SIDE FLANKS -> 2.2s SORTING MORPH -> FULL-ROUND SCROLL FAN
         ===================================================================== */}
      <div
        ref={fanTrackRef}
        style={shouldReduceMotion ? undefined : { height: `${fanTrackHeightPx}px` }}
        className="relative w-full z-20"
      >
        <div className="sticky top-0 min-h-screen w-full flex flex-col justify-between pt-20 sm:pt-24 pb-6 overflow-x-clip overflow-y-visible select-none">
          {/* Subtle Crimson Ambient Focus Glow (Transparent so ScrollVideoBackground shines through) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 w-[900px] h-[480px] rounded-full opacity-55 blur-[130px]"
            style={{
              background:
                'radial-gradient(circle at 50% 40%, rgba(254,30,52,0.12) 0%, rgba(16,15,17,0.22) 50%, transparent 75%)',
            }}
          />

        {/* CENTER HEADLINE STAGE: Morphs from Pixel Glyphs -> Decode -> Orbital Scatter -> Editorial Fan */}
        <div className="relative z-20 flex-1 flex flex-col items-center justify-center px-6 sm:px-8 pt-2 pb-2 min-h-[205px] sm:min-h-[235px]">
          <AnimatePresence mode="wait">
            {phase === 'waiting' ? (
              <motion.div
                key="waiting-stage"
                initial={{ opacity: 0 }}
                animate={{ opacity: 0 }}
                exit={{ opacity: 0 }}
                className="h-24"
              />
            ) : phase === 'glyphs' ? (
              <motion.div
                key="pure-glyphs-headline"
                initial={{ opacity: 0, scale: 0.9, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="flex items-center justify-center gap-4 sm:gap-6 text-4xl sm:text-6xl md:text-7xl"
              >
                {[0, 1, 2, 3].map((slot) => (
                  <motion.span
                    key={slot}
                    initial={{ opacity: 0, y: 10, scale: 0.8 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ delay: slot * 0.09, duration: 0.3 }}
                    className="inline-flex items-center justify-center"
                  >
                    <PixelGlyph variant={slot + glyphTick} />
                  </motion.span>
                ))}
              </motion.div>
            ) : phase === 'decode' ? (
              <motion.div
                key="decode-headline"
                initial={{ opacity: 0.85, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -28, filter: 'blur(10px)' }}
                transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                className="text-center max-w-4xl mx-auto"
              >
                <h1 className="font-display text-4xl sm:text-6xl md:text-7xl font-extrabold tracking-[-0.035em] text-[#fcfcfc] leading-[1.08] drop-shadow-[0_6px_32px_rgba(0,0,0,0.85)]">
                  {OPENING_TITLE.split('').map((char, idx) => {
                    if (char === ' ') {
                      return (
                        <span key={idx} className="inline-block w-[0.28em]">
                          &nbsp;
                        </span>
                      );
                    }
                    const isDecoded = idx < decodedCount;
                    const isActiveGlyph = idx >= decodedCount && idx < decodedCount + 3;
                    if (isDecoded) {
                      return (
                        <motion.span
                          key={`char-${idx}`}
                          initial={{ opacity: 0.35, y: 6, scale: 0.94 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                          className="inline-block"
                        >
                          {char}
                        </motion.span>
                      );
                    }
                    if (isActiveGlyph) {
                      return (
                        <span
                          key={`glyph-${idx}`}
                          className="inline-flex items-center justify-center mx-[0.04em]"
                        >
                          <PixelGlyph variant={idx + glyphTick} />
                        </span>
                      );
                    }
                    return (
                      <span key={`pending-${idx}`} className="inline-block opacity-0">
                        {char}
                      </span>
                    );
                  })}
                </h1>
              </motion.div>
            ) : (
              <motion.div
                key="editorial-headline"
                initial={{ opacity: 0, y: 24, filter: 'blur(12px)' }}
                animate={{
                  opacity: 1,
                  y: 0,
                  filter: 'blur(0px)',
                }}
                transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
                className="text-center max-w-[740px] mx-auto space-y-5 relative z-30"
              >
                {/* Two-Line Editorial Headline with Live Inline Sector Preview Thumbnail */}
                <h1
                  className="font-display text-3xl sm:text-5xl md:text-[56px] lg:text-[62px] font-bold tracking-[-0.03em] leading-[1.14] text-[#fcfcfc] drop-shadow-[0_8px_36px_rgba(0,0,0,0.85)]"
                  style={{ textWrap: 'balance' }}
                >
                  <span className="font-normal text-[#9e9b9b]">From </span>
                  <span className="text-[#fcfcfc]">sketch</span>{' '}
                  {/* Inline Live Thumbnail Mirroring Video 00:02-00:03 */}
                  {activePreviewSector && activePreviewSector.image ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (activePreviewSector.heroProject) {
                          soundFX.playSelect();
                          onSelectProject(activePreviewSector.heroProject);
                        }
                      }}
                      title={`Inspect ${activePreviewSector.projectTitle}`}
                      className="group/thumb relative inline-flex align-middle mx-1 sm:mx-2 w-12 h-9 sm:w-16 sm:h-11 md:w-[74px] md:h-[50px] rounded-[10px] overflow-hidden border border-white/25 hover:border-[#fe1e34] shadow-[0_8px_24px_rgba(0,0,0,0.65)] transition-all duration-300 hover:scale-105 -translate-y-[0.06em]"
                    >
                      <AnimatePresence mode="wait">
                        <motion.img
                          key={activePreviewSector.image}
                          src={activePreviewSector.image}
                          alt={activePreviewSector.label}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          initial={{ opacity: 0, scale: 1.12 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.96 }}
                          transition={{ duration: 0.35 }}
                          className="w-full h-full object-cover"
                        />
                      </AnimatePresence>
                      <span className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-white/10 pointer-events-none" />
                    </button>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="inline-flex align-middle mx-1 sm:mx-2 w-12 h-9 sm:w-16 sm:h-11 md:w-[74px] md:h-[50px] rounded-[10px] border border-white/15 bg-white/[0.08] animate-pulse -translate-y-[0.06em]"
                    />
                  )}{' '}
                  <span className="font-normal text-[#9e9b9b]">to </span>
                  <span className="text-[#fcfcfc]">production</span>
                  <br />
                  <span className="text-[#fcfcfc]">built </span>
                  <span className="font-normal text-[#9e9b9b]">through </span>
                  <span className="text-[#fcfcfc]">real craft</span>
                  <span className="text-[#fe1e34]">.</span>
                </h1>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* CURVED RADIAL FAN OF 8 PORTFOLIO DISCIPLINE CARDS (Scroll-Triggered Descent from Sides) */}
        <div
          onPointerEnter={() => {
            isWheelHoveredRef.current = true;
          }}
          onPointerLeave={() => {
            isWheelHoveredRef.current = false;
            isDraggingRef.current = false;
          }}
          onPointerDown={handleWheelPointerDown}
          onPointerMove={handleWheelPointerMove}
          onPointerUp={handleWheelPointerUp}
          onPointerCancel={handleWheelPointerUp}
          style={{ height: `${fanStageHeight}px` }}
          className={`relative z-20 w-full shrink-0 flex items-start justify-center touch-pan-y overflow-visible ${
            isFanActive ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
          }`}
        >
          {/* Bottom HUD: Arc Navigation Controls & Scroll-Round Progress appear smoothly once cards finish sorting */}
          <div className="pointer-events-none absolute inset-x-4 sm:inset-x-8 bottom-1 sm:bottom-2 z-40 flex items-center justify-between max-w-7xl mx-auto">
            {isFanActive ? (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    nudgeWheel(-1);
                  }}
                  aria-label="Rotate discipline fan left"
                  className="pointer-events-auto glass-button w-10 h-10 rounded-[10px] flex items-center justify-center text-[#d4d2d2] hover:text-[#fcfcfc] transition-all"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <div className="flex flex-col items-center gap-1.5 max-w-[calc(100%-6rem)] bg-[#0a0a0c]/75 backdrop-blur-md px-3 sm:px-4 py-1.5 sm:py-2 rounded-[8px] border border-white/[0.08] text-center">
                  <span className="text-[10px] sm:text-[11px] font-mono text-[#b5b2b2] tracking-tight leading-tight">
                    <span className="sm:hidden">
                      {isScrollRoundComplete
                        ? 'Round complete · Keep scrolling ↓'
                        : 'Scroll or drag to spin sectors'}
                    </span>
                    <span className="hidden sm:inline">
                      {isScrollRoundComplete
                        ? 'Sector round complete · Continue scrolling to showroom'
                        : 'Scroll or drag to spin sectors · Click any card to filter'}
                    </span>
                  </span>
                  {!shouldReduceMotion && (
                    <span
                      aria-hidden="true"
                      className="relative w-28 sm:w-48 h-[2px] rounded-full bg-white/15 overflow-hidden"
                    >
                      <span
                        ref={scrollBarFillRef}
                        style={{
                          transform: `scaleX(${Math.max(0.02, smoothedScrollProgressRef.current)})`,
                          transformOrigin: 'left center',
                        }}
                        className="block w-full h-full bg-[#fe1e34] transition-none will-change-transform"
                      />
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    nudgeWheel(1);
                  }}
                  aria-label="Rotate discipline fan right"
                  className="pointer-events-auto glass-button w-10 h-10 rounded-[10px] flex items-center justify-center text-[#d4d2d2] hover:text-[#fcfcfc] transition-all"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            ) : null}
          </div>

          {/* Radial Wheel Anchor */}
          <div className="relative w-full h-full flex items-start justify-center overflow-visible">
            {isLoading && sectors.length === 0 ? (
              [-2, -1, 0, 1, 2].map((slot) => {
                const rawAngle = slot * angleStep;
                const rad = (rawAngle * Math.PI) / 180;
                const arcX = Math.sin(rad) * wheelRadius;
                const arcY = (1 - Math.cos(rad)) * wheelRadius * 0.34 + cutoutHeadroom;
                const arcRot = rawAngle * 0.72;
                return (
                  <div
                    key={`fan-skeleton-${slot}`}
                    style={{
                      width: `${cardWidth}px`,
                      height: `${cardHeight}px`,
                      transform: `translate3d(${arcX}px, ${arcY}px, 0) rotate(${arcRot}deg)`,
                      zIndex: 20 - Math.abs(slot),
                    }}
                    className="absolute top-0 rounded-[20px] border border-white/10 bg-[#131217]/80 animate-pulse shadow-[0_24px_60px_-14px_rgba(0,0,0,0.85)]"
                  />
                );
              })
            ) : !isLoading && fetchError && sectors.length === 0 ? (
              <div className="mt-8 max-w-md mx-auto rounded-[16px] bg-[#121116]/90 border border-[#fe1e34]/45 p-6 text-center space-y-3">
                <p className="text-xs font-mono text-red-200">{fetchError}</p>
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="px-4 py-2 rounded-[8px] bg-[#fe1e34] hover:bg-[#dc192c] text-white text-xs font-mono font-bold uppercase tracking-wider transition-colors"
                  >
                    Retry Live Sync
                  </button>
                )}
              </div>
            ) : !isLoading && sectors.length === 0 ? (
              <div className="mt-8 max-w-md mx-auto rounded-[16px] bg-[#121116]/85 border border-white/15 p-6 text-center space-y-2">
                <p className="text-xs font-mono text-[#b5b2b2]">
                  No published portfolio sectors found in Firestore yet.
                </p>
              </div>
            ) : (
              sectors.map((sector, idx) => {
              // Wrap angle symmetrically around [-totalRingSpan/2, +totalRingSpan/2]
              let rawAngle = (idx * angleStep - wheelOffset) % totalRingSpan;
              if (rawAngle > totalRingSpan / 2) rawAngle -= totalRingSpan;
              if (rawAngle < -totalRingSpan / 2) rawAngle += totalRingSpan;

              const rad = (rawAngle * Math.PI) / 180;
              const arcX = Math.sin(rad) * wheelRadius;
              // Gentle shallow arc dip with top headroom so pop-out cutouts & outer cards render 100% uncropped
              const arcY = (1 - Math.cos(rad)) * wheelRadius * 0.34 + cutoutHeadroom;
              const arcRot = rawAngle * 0.72;

              // Side-flanking target paired to each card's natural left/right side of the fan
              const choreo = sectorChoreography[idx] || {
                flank: LEFT_FLANK_OFFSETS[0],
                sortStep: idx,
                sideSign: -1 as const,
              };
              const { flank, sortStep, sideSign } = choreo;
              const flankScaleX = Math.min(Math.max(viewportWidth / 1440, 0.42), 1.06);
              const flankScaleY = isMobile ? 0.56 : isTablet ? 0.82 : 1;
              const flankX = flank.x * flankScaleX;
              const flankY = flank.y * flankScaleY;

              const isWaiting = phase === 'waiting';
              const isGlyphEntrance = phase === 'glyphs';
              const isFlanked = phase === 'flanked';
              const isHovered = hoveredSectorId === sector.id && isFlanked;
              const isSelected = selectedCategory === sector.id;

              // Per-card choreographed cascade over 2.2s: each card gets ~1.05s of silky flight
              // launching center-outward one-by-one into its exact slot on the radial fan
              const staggerWindow = 0.52;
              const cardDelay =
                (sortStep / Math.max(sectors.length - 1, 1)) * staggerWindow;
              const rawLocalT = Math.min(
                Math.max((fanMorph - cardDelay) / (1 - staggerWindow), 0),
                1
              );
              // Single smooth ease-in-out cubic (never double-eased!) for tactile, unhurried landing
              const t =
                rawLocalT < 0.5
                  ? 4 * rawLocalT * rawLocalT * rawLocalT
                  : 1 - Math.pow(-2 * rawLocalT + 2, 3) / 2;

              // Sculpted quadratic Bezier arc from side flank -> exact radial fan slot
              // Upper flanks sweep wide around the headline; lower wings lift cleanly into the center of the arc
              const oneMinusT = 1 - t;
              const flightArc = Math.sin(Math.PI * t);
              const isUpperFlank = flankY < arcY;
              const ctrlX =
                (flankX + arcX) * 0.5 + sideSign * (isUpperFlank ? 84 : 52) * flankScaleX;
              const ctrlY = isUpperFlank
                ? (flankY + arcY) * 0.5 - 18 * flankScaleY
                : Math.min(flankY, arcY) - 26 * flankScaleY;

              const morphedX =
                oneMinusT * oneMinusT * flankX +
                2 * oneMinusT * t * ctrlX +
                t * t * arcX;
              const morphedY =
                oneMinusT * oneMinusT * flankY +
                2 * oneMinusT * t * ctrlY +
                t * t * arcY;
              const bankRot = flightArc * sideSign * -8.5;
              const morphedRot = flank.rot + (arcRot - flank.rot) * t + bankRot;
              const morphedScale =
                flank.scale + (1 - flank.scale) * t + flightArc * 0.055;

              const targetX = isFlanked ? morphedX : arcX;
              const targetY = isWaiting
                ? arcY + 140
                : isFlanked
                  ? morphedY - (isHovered ? 20 : 0)
                  : arcY;
              const targetRot = isFlanked ? morphedRot : arcRot;
              const targetScale = isWaiting
                ? 0.88
                : isFlanked
                  ? morphedScale * (isHovered ? 1.06 : isSelected ? 1.03 : 1)
                  : 1;

              // Seam-safe opacity falloff: always fades smoothly to 0 just before wrapping at ±totalRingSpan/2
              const absAngle = Math.abs(rawAngle);
              const fadeEnd = Math.min(46, totalRingSpan / 2 - 0.6);
              const fadeStart = Math.max(24, fadeEnd - 10);
              const wheelOpacity =
                absAngle > fadeEnd
                  ? 0
                  : absAngle > fadeStart
                    ? 1 - (absAngle - fadeStart) / (fadeEnd - fadeStart)
                    : 1;
              const arcOpacity = isWaiting
                ? 0
                : isFlanked
                  ? 0.96 + (wheelOpacity - 0.96) * t
                  : wheelOpacity;

              const isCardInFlight = isFlanked && rawLocalT > 0.02 && rawLocalT < 0.96;
              const zIdx = isHovered
                ? 50
                : isCardInFlight
                  ? 38 + (sectors.length - sortStep)
                  : Math.round(30 - absAngle * 0.4);

              const imgBroken = failedImages[sector.image];
              const isCutout =
                !imgBroken &&
                (sector.image.includes('/e_background_removal/') ||
                  Boolean(transparentImages[sector.image]));

              // Keep transform CSS-transition-free during immediate high-speed intro spin (glyphs & decode)
              // so cards spin smoothly at 60fps from frame 1 with zero static state;
              // use choreographed CSS flight only when parting out to the side flanks.
              const cardTransition = isWaiting
                ? 'none'
                : isGlyphEntrance
                  ? `opacity 480ms ease ${idx * 32}ms`
                  : isFlanked && !flanksSettled
                    ? `transform 940ms cubic-bezier(0.22, 1, 0.36, 1) ${sortStep * 32}ms, opacity 480ms ease`
                    : isDraggingRef.current
                      ? 'none'
                      : isHovered
                        ? 'transform 240ms cubic-bezier(0.16, 1, 0.3, 1), opacity 220ms ease'
                        : 'opacity 220ms ease';

              return (
                <button
                  key={sector.id}
                  type="button"
                  data-sector-card={sector.id}
                  data-cutout={isCutout ? 'true' : 'false'}
                  onClick={() => handleSectorCardClick(sector)}
                  onMouseEnter={() => {
                    setHoveredSectorId(sector.id);
                    setSpotlightIndex(idx);
                    soundFX.playHover();
                    magneticCursor.hoverProject({
                      title: sector.label,
                      category: `${sector.count} Works`,
                      actionLabel: 'FILTER SECTOR',
                    });
                  }}
                  onMouseLeave={() => {
                    setHoveredSectorId((prev) => (prev === sector.id ? null : prev));
                    magneticCursor.reset();
                  }}
                  style={{
                    width: `${cardWidth}px`,
                    height: `${cardHeight}px`,
                    zIndex: zIdx,
                    opacity: arcOpacity,
                    pointerEvents: arcOpacity < 0.15 ? 'none' : 'auto',
                    transform: `translate3d(${targetX}px, ${targetY}px, 0) rotate(${targetRot}deg) scale(${targetScale})`,
                    transition: cardTransition,
                  }}
                  className="group absolute top-0 rounded-[20px] overflow-visible bg-transparent text-center will-change-transform focus-visible:outline-2 focus-visible:outline-[#fe1e34]"
                >
                  {/* Clipped Architectural Card Frame (holds border, studio backdrop, and opaque photos) */}
                  <div
                    className={`absolute inset-0 rounded-[20px] overflow-hidden border transition-all duration-300 shadow-[0_24px_60px_-14px_rgba(0,0,0,0.85)] ${
                      isHovered || isSelected
                        ? 'border-[#fe1e34] shadow-[0_24px_70px_-10px_rgba(254,30,52,0.38)]'
                        : 'border-white/[0.16] group-hover:border-[#fe1e34]/80'
                    } ${
                      isCutout
                        ? 'bg-gradient-to-b from-[#1a191f]/95 via-[#111014]/96 to-[#08080a]/98'
                        : 'bg-[#0c0b0e]'
                    }`}
                  >
                    {/* Subtle Studio Pedestal Spotlight for Floating Transparent Cutouts */}
                    {isCutout && (
                      <>
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 opacity-85"
                          style={{
                            background:
                              'radial-gradient(circle at 50% 34%, rgba(254,30,52,0.16) 0%, rgba(255,255,255,0.05) 36%, transparent 72%)',
                          }}
                        />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent"
                        />
                      </>
                    )}

                    {/* Opaque Full-Bleed Sector Photo (stays neatly framed inside card border) */}
                    {!imgBroken && !isCutout && sector.image && (
                      <img
                        src={sector.image}
                        alt={sector.label}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        draggable={false}
                        ref={(el) => {
                          if (el && el.complete && el.naturalWidth > 0) {
                            evaluateImageTransparency(sector.image, el);
                          }
                        }}
                        onLoad={(e) => evaluateImageTransparency(sector.image, e.currentTarget)}
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [sector.image]: true }))
                        }
                        className="w-full h-full object-cover bg-transparent transition-transform duration-700 ease-out group-hover:scale-105"
                      />
                    )}

                    {/* Missing or Broken Image Placeholder Surface */}
                    {(imgBroken || !sector.image) && (
                      <div className="w-full h-full bg-gradient-to-br from-[#1d1b1e] via-[#121113] to-[#080808]" />
                    )}

                    {/* Subtle Top Specular Glint */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-white/[0.08] to-transparent"
                    />
                  </div>

                  {/* Floating Cutout Image Layer (breaks freely outside card borders with zero cropping) */}
                  {!imgBroken && isCutout && sector.image && (
                    <img
                      src={sector.image}
                      alt={sector.label}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      draggable={false}
                      onError={() =>
                        setFailedImages((prev) => ({ ...prev, [sector.image]: true }))
                      }
                      className="pointer-events-none absolute left-1/2 -translate-x-1/2 -top-[14%] w-[132%] h-[98%] max-w-none object-contain object-center bg-transparent z-10 drop-shadow-[0_24px_28px_rgba(0,0,0,0.92)] transition-transform duration-500 ease-out group-hover:scale-[1.08] group-hover:-translate-y-2.5"
                    />
                  )}

                  {/* Sector Name Plate — ONLY Sector Name, Full & Uncropped */}
                  <div className="pointer-events-none absolute inset-x-[1px] bottom-[1px] z-20 rounded-b-[19px] bg-gradient-to-t from-[#060608]/95 via-[#060608]/78 to-transparent pt-10 pb-3.5 px-3 flex flex-col items-center justify-end text-center">
                    <span
                      className="w-full font-display font-bold text-[13px] sm:text-[15px] md:text-[16px] text-[#fcfcfc] tracking-[-0.02em] leading-[1.18] whitespace-normal break-words drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)]"
                      style={{ textWrap: 'balance' }}
                    >
                      {sector.label}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 h-[2px] rounded-full transition-all duration-300 ${
                        isHovered || isSelected
                          ? 'w-8 bg-[#fe1e34] opacity-100'
                          : 'w-4 bg-white/30 opacity-75 group-hover:w-8 group-hover:bg-[#fe1e34]'
                      }`}
                    />
                  </div>
                </button>
              );
            })
            )}
          </div>
        </div>
        </div>
      </div>

      {/* =====================================================================
          ACT 3: HORIZONTAL KINETIC STATEMENT STRIP WITH TILTED TAGS (Video 00:06)
         ===================================================================== */}
      <div
        ref={marqueeBandRef}
        className="relative z-20 w-full py-20 sm:py-28 md:py-32 bg-[#080809]/68 backdrop-blur-md border-y border-white/[0.08] overflow-hidden"
      >
        {/* Left-Edge Gliding Studio Artifact Peek (Echoing the foreground object peeking on the left in 00:06) */}
        {(sectors[5]?.image || sectors[0]?.image) && (
          <motion.div
            style={{ x: leftPeekX, rotate: leftPeekRotate }}
            aria-hidden="true"
            className="hidden lg:block absolute -left-8 top-1/2 -translate-y-1/2 w-28 h-28 rounded-[18px] overflow-hidden border border-white/15 shadow-[0_18px_50px_rgba(0,0,0,0.85)] opacity-85 pointer-events-none"
          >
            <img
              src={sectors[5]?.image || sectors[0]?.image}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-transparent to-black/35" />
          </motion.div>
        )}

        {/* Scroll-Driven Horizontal Kinetic Headline */}
        <div className="max-w-[1440px] mx-auto px-6 sm:px-10">
          <motion.div
            style={{ x: stripX }}
            className="flex flex-wrap lg:flex-nowrap items-center justify-center gap-x-4 sm:gap-x-6 gap-y-4 will-change-transform"
          >
            <span className="font-display text-4xl sm:text-6xl md:text-7xl font-medium tracking-[-0.03em] text-[#7c7979] whitespace-nowrap">
              Crafting
            </span>

            {/* Stacked Tilted Editorial Tags (Exact 00:06 dual-tilted composition) */}
            <span className="inline-flex flex-col items-center justify-center -my-2 select-none shrink-0">
              <span className="inline-block -rotate-3 px-3.5 py-1 rounded-[7px] bg-[#fe1e34] text-[#fcfcfc] font-display text-sm sm:text-lg font-bold tracking-tight shadow-[0_10px_28px_rgba(254,30,52,0.42)]">
                tactile
              </span>
              <span className="inline-block rotate-2 -mt-1 px-3.5 py-1 rounded-[7px] bg-[#1b1a1d]/95 border border-white/15 text-[#f3efef] font-sans text-xs sm:text-sm font-medium tracking-tight shadow-[0_10px_24px_rgba(0,0,0,0.65)]">
                and manifold
              </span>
            </span>

            <span className="font-display text-4xl sm:text-6xl md:text-7xl font-medium tracking-[-0.03em] text-[#7c7979] whitespace-nowrap">
              3D
            </span>

            <span className="font-display text-4xl sm:text-6xl md:text-7xl font-extrabold tracking-[-0.035em] text-[#fcfcfc] whitespace-nowrap">
              experiences<span className="text-[#fe1e34]">.</span>
            </span>
          </motion.div>

          {/* Clean Unboxed Metadata Proof Row + Direct Jump */}
          <div className="mt-10 sm:mt-12 flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-6 text-xs font-mono text-[#a3a0a0]">
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <span>NURBS STEP &amp; IGES</span>
              <span aria-hidden="true" className="text-[#525252]">·</span>
              <span>Watertight SLA &amp; SLS</span>
              <span aria-hidden="true" className="text-[#525252]">·</span>
              <span>Unreal Engine 5 Ready</span>
            </div>

            <button
              type="button"
              onClick={() => {
                soundFX.playSelect();
                onExploreWorkClick();
              }}
              className="inline-flex items-center gap-1.5 text-[#fcfcfc] hover:text-[#fe1e34] transition-colors font-semibold whitespace-nowrap shrink-0"
            >
              <span>Enter 3D Showroom Below</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#fe1e34]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
