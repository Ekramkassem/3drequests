import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import * as THREE from 'three';
import { ArrowUpRight, RotateCcw, FastForward, Layers } from 'lucide-react';
import { PortfolioCategory, ProjectItem } from '../../types.ts';
import { soundFX } from '../../utils/soundFX.ts';
import { magneticCursor } from '../../utils/magneticCursorState.ts';
import { createSafeWebGLRenderer } from '../../utils/webglSupport.ts';
import { VektorSectorGallery } from './VektorSectorGallery.tsx';

import {
  VANTE_CONSTANTS,
  clamp,
  mix,
  cubicOut,
  span,
  splitSectorTitle,
  buildRibbonSlots,
  computeRibbonCurvePoints,
  computeCardPhase,
  type GridSlotRect,
} from '../../utils/vanteRibbonMath.ts';

export interface SectorCategoryMeta {
  id: PortfolioCategory;
  label: string;
  count: number;
  subtitle: string;
}

interface SectorRibbonGalleryProps {
  sectorId: PortfolioCategory;
  sectorName: string;
  sectorSubtitle: string;
  projects: ProjectItem[];
  categories: SectorCategoryMeta[];
  triggerKey: number;
  onSelectCategory: (cat: PortfolioCategory) => void;
  onSelectProject: (project: ProjectItem) => void;
  onRequestClick: () => void;
  onResetFilters: () => void;
}

interface ThreeRibbonCard {
  i: number;
  title: string;
  project: ProjectItem | null;
  tex: THREE.Texture | null;
  geo: THREE.PlaneGeometry;
  mat: THREE.ShaderMaterial;
  mesh: THREE.Mesh;
  rect: GridSlotRect | null;
  loadToken: number;
}

// Exact Vante Three.js card shaders: analytic rounded rect, cover-fit aspect, backface UV flip, subtle hairline edge
const CARD_VS = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CARD_FS = `
  uniform sampler2D map;
  uniform vec2 cover;
  uniform float aspect;
  uniform float ready;
  uniform float radius;
  uniform float hovered;
  varying vec2 vUv;

  void main() {
    vec2 q = (abs(vUv - 0.5) - 0.5) * vec2(aspect, 1.0) + radius;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
    float px = fwidth(d);
    float a = 1.0 - smoothstep(-px, px, d);
    if (a < 0.01) discard;

    vec2 uv = vUv;
    if (!gl_FrontFacing) uv.x = 1.0 - uv.x;

    vec3 c = mix(vec3(0.075), texture2D(map, (uv - 0.5) * cover + 0.5).rgb, ready);
    float edge = smoothstep(-0.012 - px, -0.012, d);
    vec3 edgeColor = mix(vec3(1.0), vec3(0.996, 0.118, 0.204), hovered);
    float edgeStrength = mix(0.11, 0.72, hovered);
    gl_FragColor = vec4(mix(c, edgeColor, edge * edgeStrength), a);
  }
`;

const { CARD_W, CARD_H, STEP, NX, NY, GZ, FOV, SAMPLES, TOTAL_RIBBON_CARDS } = VANTE_CONSTANTS;

export const SectorRibbonGallery: React.FC<SectorRibbonGalleryProps> = ({
  sectorId,
  sectorName,
  sectorSubtitle,
  projects,
  categories,
  triggerKey,
  onSelectCategory,
  onSelectProject,
  onRequestClick,
  onResetFilters,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Direct DOM refs updated at 60fps from single scroll progress `p` (zero React re-renders per frame!)
  const l1Ref = useRef<HTMLDivElement>(null);
  const l2Ref = useRef<HTMLDivElement>(null);
  const capRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const crossRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLButtonElement>(null);
  const ribbonHudTopRef = useRef<HTMLDivElement>(null);
  const ribbonHudBotRef = useRef<HTMLDivElement>(null);

  const [pageIndex, setPageIndex] = useState<number>(0);
  const [vektorVisibility, setVektorVisibility] = useState<number>(0);
  const [vektorRevealNonce, setVektorRevealNonce] = useState<number>(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(false);
  const [webglFallback, setWebglFallback] = useState<boolean>(false);

  // Refs shared with the Three.js / CSS fallback loop
  const cardsRef = useRef<ThreeRibbonCard[]>([]);
  const fallbackCardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const ribbonSlotsRef = useRef(buildRibbonSlots(projects, 0, TOTAL_RIBBON_CARDS));
  const pRef = useRef<number>(0);
  const targetRef = useRef<number>(0);
  const prevTargetForVektorRef = useRef<number>(0);
  const vektorScrollDeltaRef = useRef<number>(0);
  const vektorVisRef = useRef<number>(0);
  const vektorEnteredRef = useRef<boolean>(false);
  const autoScrollRafRef = useRef<number | null>(null);
  const autoKickoffTimerRef = useRef<number | null>(null);
  const wakeLoopRef = useRef<(() => void) | null>(null);
  const onSelectProjectRef = useRef(onSelectProject);
  onSelectProjectRef.current = onSelectProject;

  // Reset pagination whenever sector changes
  useEffect(() => {
    setPageIndex(0);
  }, [sectorId, projects.length]);

  const totalPages = Math.max(1, Math.ceil(projects.length / 6));
  const safePage = Math.min(pageIndex, totalPages - 1);

  // Dynamically assemble 8 ribbon slots strictly from the active sector's projects
  const ribbonSlots = useMemo(
    () => buildRibbonSlots(projects, safePage, TOTAL_RIBBON_CARDS),
    [projects, safePage]
  );
  ribbonSlotsRef.current = ribbonSlots;

  const [topLine, bottomLine] = useMemo(() => splitSectorTitle(sectorName), [sectorName]);

  // Cancel any programmatic auto-scroll immediately when the user interacts manually
  const stopAutoPlay = useCallback(() => {
    if (autoKickoffTimerRef.current !== null) {
      window.clearTimeout(autoKickoffTimerRef.current);
      autoKickoffTimerRef.current = null;
    }
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
    setIsAutoPlaying(false);
  }, []);

  // Smoothly auto-glide window scroll through the sticky Vante track (0 -> 0.96)
  // Yields instantly on any manual wheel/touch/keyboard input!
  const startAutoPlayFromStart = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;

    stopAutoPlay();

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const getTrackMetrics = () => {
      const rect = track.getBoundingClientRect();
      const top = window.scrollY + rect.top;
      const scrollable = Math.max(track.offsetHeight - window.innerHeight, 1);
      return { top, scrollable };
    };

    const { top, scrollable } = getTrackMetrics();

    // Land right after the Vante ribbon finishes (p = 0.75) directly into the Vektor Curved Gallery!
    const LAND_PROGRESS = 0.75;

    if (prefersReduced) {
      window.scrollTo({ top: top + scrollable * LAND_PROGRESS, behavior: 'instant' });
      targetRef.current = LAND_PROGRESS;
      pRef.current = LAND_PROGRESS;
      prevTargetForVektorRef.current = LAND_PROGRESS;
      wakeLoopRef.current?.();
      return;
    }

    // Jump cleanly to the opening technical frame (p = 0) so the user watches the entire untouched Vante spiral ribbon
    window.scrollTo({ top, behavior: 'instant' });
    targetRef.current = 0;
    pRef.current = 0;
    prevTargetForVektorRef.current = 0;
    vektorScrollDeltaRef.current = 0;
    wakeLoopRef.current?.();
    setIsAutoPlaying(true);
    soundFX.playNextStage();

    const durationMs = 4900;
    let startTime = 0;

    const step = (now: number) => {
      if (startTime === 0) startTime = now;
      const elapsed = now - startTime;
      const rawT = clamp(elapsed / durationMs, 0, 1);
      // Smooth S-curve pace: deliberate headline pass, sweeping 3D spiral ribbon, seamless handoff into Vektor gallery
      const easedT =
        rawT < 0.5
          ? 2 * rawT * rawT
          : 1 - Math.pow(-2 * rawT + 2, 2) / 2;

      const nextProgress = easedT * LAND_PROGRESS;
      const { top: curTop, scrollable: curScrollable } = getTrackMetrics();
      const destY = curTop + curScrollable * nextProgress;
      window.scrollTo({ top: destY, behavior: 'instant' });
      targetRef.current = nextProgress;
      prevTargetForVektorRef.current = nextProgress;
      wakeLoopRef.current?.();

      if (rawT < 1) {
        autoScrollRafRef.current = requestAnimationFrame(step);
      } else {
        autoScrollRafRef.current = null;
        setIsAutoPlaying(false);
        soundFX.playPowerup(true);
      }
    };

    // Short 120ms breath on the first technical frame before gliding across the 3D spiral rail
    autoKickoffTimerRef.current = window.setTimeout(() => {
      autoKickoffTimerRef.current = null;
      autoScrollRafRef.current = requestAnimationFrame(step);
    }, 120);
  }, [stopAutoPlay]);

  const skipToGallery = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    stopAutoPlay();
    soundFX.playSelect();
    const LAND_PROGRESS = 0.75;
    const top = window.scrollY + track.getBoundingClientRect().top;
    const scrollable = Math.max(track.offsetHeight - window.innerHeight, 1);
    window.scrollTo({ top: top + scrollable * LAND_PROGRESS, behavior: 'smooth' });
    targetRef.current = LAND_PROGRESS;
    prevTargetForVektorRef.current = LAND_PROGRESS;
    wakeLoopRef.current?.();
  }, [stopAutoPlay]);

  // Synchronize window scroll smoothly inside the sticky gallery runway [0.75, 0.995] as
  // VektorSectorGallery traverses all works (0..1), so exiting after the last work is seamless.
  const handleVektorProgressSync = useCallback((sectorProgress: number) => {
    const track = trackRef.current;
    if (!track || autoScrollRafRef.current !== null) return;
    const desiredP = 0.75 + clamp(sectorProgress, 0, 1) * 0.245;
    const top = window.scrollY + track.getBoundingClientRect().top;
    const scrollable = Math.max(track.offsetHeight - window.innerHeight, 1);
    const destY = top + scrollable * desiredP;
    targetRef.current = desiredP;
    pRef.current = desiredP;
    prevTargetForVektorRef.current = desiredP;
    if (Math.abs(window.scrollY - destY) > 1.5) {
      window.scrollTo({ top: destY, behavior: 'instant' });
    }
  }, []);

  // Cancel auto-play on manual wheel / touch / keyboard scroll anywhere
  useEffect(() => {
    const onManualInput = () => {
      if (autoScrollRafRef.current !== null || autoKickoffTimerRef.current !== null) {
        stopAutoPlay();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Space'].includes(e.code)) {
        onManualInput();
      }
    };
    window.addEventListener('wheel', onManualInput, { passive: true });
    window.addEventListener('touchstart', onManualInput, { passive: true });
    window.addEventListener('keydown', onKeyDown, { passive: true });
    return () => {
      window.removeEventListener('wheel', onManualInput);
      window.removeEventListener('touchstart', onManualInput);
      window.removeEventListener('keydown', onKeyDown);
      stopAutoPlay();
    };
  }, [stopAutoPlay]);

  // Trigger full Vante spiral ribbon playback whenever a sector card is clicked from the fan or switcher!
  const lastTriggerRef = useRef<number>(0);
  useEffect(() => {
    if (triggerKey > 0 && triggerKey !== lastTriggerRef.current && projects.length > 0) {
      lastTriggerRef.current = triggerKey;
      const frame = requestAnimationFrame(() => {
        startAutoPlayFromStart();
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [triggerKey, projects.length, startAutoPlayFromStart]);

  // ---------------- THREE.JS SCENE (WITH GRACEFUL CSS FALLBACK), FIXED CATMULL-ROM RAIL & 60FPS LOOP ----------------
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    const track = trackRef.current;
    if (!canvas || !stage || !track) return;

    let contextLost = false;
    const safeGl = createSafeWebGLRenderer({
      canvas,
      alpha: true,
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
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    } else {
      setWebglFallback(true);
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);

    // Build the exact fixed centripetal CatmullRomCurve3 spiral rail (161 pts -> 1201 arc-length table)
    const pts = computeRibbonCurvePoints(160).map((pt) => new THREE.Vector3(pt.x, pt.y, pt.z));

    const path = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    path.arcLengthDivisions = 1500;
    const PATH_L = path.getLength();
    const pathP: THREE.Vector3[] = [];
    const pathT: THREE.Vector3[] = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const u = i / SAMPLES;
      pathP.push(path.getPointAt(u));
      pathT.push(path.getTangentAt(u));
    }

    const at = (s: number, op: THREE.Vector3, ot: THREE.Vector3) => {
      const f = clamp(s / PATH_L) * SAMPLES;
      const i = Math.min(SAMPLES - 1, Math.floor(f));
      const k = f - i;
      op.lerpVectors(pathP[i], pathP[i + 1], k);
      ot.lerpVectors(pathT[i], pathT[i + 1], k).normalize();
    };

    // Placeholder 1x1 dark texture so shader sampler is always valid before images finish loading
    let placeholderTex: THREE.DataTexture | null = null;
    const createdCards: ThreeRibbonCard[] = [];

    if (renderer) {
      const fallbackData = new Uint8Array([19, 19, 21, 255]);
      placeholderTex = new THREE.DataTexture(fallbackData, 1, 1, THREE.RGBAFormat);
      placeholderTex.colorSpace = THREE.NoColorSpace;
      placeholderTex.needsUpdate = true;

      // Create 8 flexible segmented PlaneGeometry meshes (28x3)
      for (let i = 0; i < TOTAL_RIBBON_CARDS; i++) {
        const geo = new THREE.PlaneGeometry(1, 1, NX, NY);
        const mat = new THREE.ShaderMaterial({
          vertexShader: CARD_VS,
          fragmentShader: CARD_FS,
          transparent: true,
          side: THREE.DoubleSide,
          uniforms: {
            map: { value: placeholderTex },
            cover: { value: new THREE.Vector2(1, 1) },
            aspect: { value: CARD_W / CARD_H },
            ready: { value: 0 },
            radius: { value: 0.018 },
            hovered: { value: 0 },
          },
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        mesh.visible = false;
        scene.add(mesh);

        createdCards.push({
          i,
          title: '',
          project: null,
          tex: null,
          geo,
          mat,
          mesh,
          rect: null,
          loadToken: 0,
        });
      }
    }
    cardsRef.current = createdCards;

    let W = 1;
    let H = 1;
    let asp = 1;

    const resize = () => {
      const rect = stage.getBoundingClientRect();
      W = Math.max(rect.width || window.innerWidth, 1);
      H = Math.max(rect.height || window.innerHeight, 1);
      asp = W / H;
      if (renderer && !contextLost) {
        renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(W, H, false);
      }
      camera.aspect = asp;
      camera.fov = asp < 16 / 9 ? (Math.atan(0.561 / asp) * 360) / Math.PI : FOV;
      camera.updateProjectionMatrix();
      scheduleRender();
    };

    // Reusable scratch vectors (zero per-frame GC allocations)
    const op = new THREE.Vector3();
    const ot = new THREE.Vector3();
    const up = new THREE.Vector3();
    const Y = new THREE.Vector3(0, 1, 0);
    const vp = new THREE.Vector3();

    const poseRibbon = (c: ThreeRibbonCard, head: number) => {
      const pos = c.geo.attributes.position as THREE.BufferAttribute;
      const centre = head - c.i * STEP;
      for (let iy = 0; iy <= NY; iy++) {
        for (let ix = 0; ix <= NX; ix++) {
          const k = iy * (NX + 1) + ix;
          const lu = ix / NX - 0.5;
          const lv = 0.5 - iy / NY;
          at(centre + lu * CARD_W, op, ot);
          up.copy(Y).addScaledVector(ot, -Y.dot(ot)).normalize();
          vp.copy(op).addScaledVector(up, lv * CARD_H);
          pos.setXYZ(k, vp.x, vp.y, vp.z);
        }
      }
      pos.needsUpdate = true;
    };

    // Read scroll progress relative to this section's sticky runway (#track)
    // Past p = 0.72, VektorSectorGallery directly owns mouse wheel & touch scrolling across ALL works.
    const readScroll = () => {
      const rect = track.getBoundingClientRect();
      const scrollable = Math.max(track.offsetHeight - window.innerHeight, 1);
      const nextTarget = clamp(-rect.top / scrollable, 0, 1);
      prevTargetForVektorRef.current = nextTarget;

      targetRef.current = nextTarget;
      scheduleRender();
    };

    // Master 60fps Vante ribbon render frame driven strictly by smoothed `p`
    // Ribbon animation (0.00 -> 0.63) is preserved 100% verbatim; right after it finishes, VektorSectorGallery takes over!
    const renderFrame = () => {
      const pp = pRef.current;

      // 1. Two-part headline crosses in opposite directions + rises 34vh over 0 -> 0.12
      const rise = 1 - cubicOut(span(pp, 0, 0.12));
      const run = mix(-50, 76, span(pp, 0, 0.58));
      if (l1Ref.current) {
        l1Ref.current.style.transform = `translate3d(${run}vw, ${rise * 34}vh, 0)`;
      }
      if (l2Ref.current) {
        l2Ref.current.style.transform = `translate3d(${-run}vw, ${rise * 34}vh, 0)`;
      }

      // 2. Center caption fades cleanly between 0.52 -> 0.57
      const capA = 1 - span(pp, 0.52, 0.57);
      if (capRef.current) {
        capRef.current.style.opacity = String(capA);
        capRef.current.style.transform = `translate(-50%, calc(-50% + ${rise * 34}vh))`;
      }

      // 3. Technical first-frame glow, hairline +, and top hint fade out by p = 0.05
      const introA = String(1 - span(pp, 0, 0.05));
      if (glowRef.current) glowRef.current.style.opacity = introA;
      if (crossRef.current) crossRef.current.style.opacity = introA;
      if (hintRef.current) {
        hintRef.current.style.opacity = introA;
        hintRef.current.style.pointerEvents = pp < 0.05 ? 'auto' : 'none';
      }

      // 4. Seamless handoff right after ribbon exits (p = 0.63 -> 0.72) into VektorSectorGallery
      const vekVis = span(pp, 0.63, 0.72);
      const ribHudOpacity = String(1 - vekVis);
      if (l1Ref.current) l1Ref.current.style.opacity = ribHudOpacity;
      if (l2Ref.current) l2Ref.current.style.opacity = ribHudOpacity;
      if (ribbonHudTopRef.current) {
        ribbonHudTopRef.current.style.opacity = ribHudOpacity;
        ribbonHudTopRef.current.style.pointerEvents = vekVis > 0.45 ? 'none' : '';
      }
      if (ribbonHudBotRef.current) {
        ribbonHudBotRef.current.style.opacity = ribHudOpacity;
        ribbonHudBotRef.current.style.pointerEvents = vekVis > 0.45 ? 'none' : '';
      }

      // Update React visibility smoothly (quantized so idle frames never re-render)
      const quantizedVis = Math.round(vekVis * 50) / 50;
      if (Math.abs(quantizedVis - vektorVisRef.current) >= 0.02 || (quantizedVis === 0 && vektorVisRef.current !== 0) || (quantizedVis === 1 && vektorVisRef.current !== 1)) {
        vektorVisRef.current = quantizedVis;
        setVektorVisibility(quantizedVis);
      }

      const enteredVektor = pp >= 0.66;
      if (enteredVektor && !vektorEnteredRef.current) {
        vektorEnteredRef.current = true;
        setVektorRevealNonce((n) => n + 1);
      } else if (pp < 0.58 && vektorEnteredRef.current) {
        vektorEnteredRef.current = false;
      }

      // 5. UNCHANGED Vante Ribbon along fixed CatmullRom rail (0.14 -> 0.63); exits cleanly top-right into Vektor Gallery
      if (renderer && !contextLost) {
        for (const c of createdCards) {
          if (!c.project) {
            c.mesh.visible = false;
            continue;
          }

          // Passing gridCapacity = 0 keeps the exact ribbon spiral (0.14..0.63) untouched and exits cleanly top-right
          const phase = computeCardPhase(pp, c.i, PATH_L, createdCards.length, 0);
          if (phase.mode === 'ribbon') {
            c.mesh.visible = true;
            poseRibbon(c, phase.head);
          } else {
            c.mesh.visible = false;
          }
        }
      } else {
        // Pure CSS 3D-projected ribbon fallback when WebGL is disabled or blocked by browser
        const activeSlots = ribbonSlotsRef.current;
        for (let i = 0; i < TOTAL_RIBBON_CARDS; i++) {
          const el = fallbackCardRefs.current[i];
          if (!el) continue;
          const slot = activeSlots[i];
          const phase = computeCardPhase(pp, i, PATH_L, TOTAL_RIBBON_CARDS, 0);
          if (!slot || phase.mode !== 'ribbon' || vekVis > 0.96) {
            el.style.opacity = '0';
            continue;
          }
          const centre = phase.head - i * STEP;
          at(centre, op, ot);
          vp.copy(op).project(camera);
          const dist = Math.max(1.8, Math.hypot(op.x, op.y, op.z));
          const sx = (vp.x * 0.5 + 0.5) * W;
          const sy = (-vp.y * 0.5 + 0.5) * H;
          const scale = clamp(6.6 / dist, 0.22, 1.35);
          const rotY = Math.atan2(ot.z, ot.x) * (180 / Math.PI);
          const depthFade = clamp(1 - (dist - 12) / 18, 0.3, 1) * (1 - vekVis);
          el.style.opacity = String(depthFade);
          el.style.zIndex = String(Math.round(100 - dist));
          el.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) perspective(900px) rotateY(${clamp(rotY * 0.28, -42, 42).toFixed(1)}deg)`;
        }
      }

      stage.dataset.progress = pp.toFixed(3);
      stage.dataset.galleryActive = String(pp >= 0.68);
      if (renderer && !contextLost && vekVis < 0.99) {
        renderer.render(scene, camera);
      }
      return false;
    };

    // Coalesced on-demand + smoothed render loop with proper software-WebGL afterDraw pacing
    let frameId = 0;
    let timerId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;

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

    function scheduleRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;

        // Exact Vante smoothing rule: p += (target - p) * 0.09 (faster step on paced software WebGL)
        const lerpFactor = isSoftwareGl ? 0.35 : 0.09;
        pRef.current += (targetRef.current - pRef.current) * lerpFactor;
        const pDiff = Math.abs(targetRef.current - pRef.current);
        if (pDiff < 0.0005) {
          pRef.current = targetRef.current;
        }

        const hoverAnimating = renderFrame();
        const needsMore = pDiff >= 0.0005 || hoverAnimating;

        const done = () => {
          if (disposed) return;
          renderBusy = false;
          if (needsMore || renderDirty) {
            scheduleRender();
          }
        };

        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    }

    wakeLoopRef.current = scheduleRender;
    resize();
    readScroll();
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('scroll', readScroll, { passive: true });
    scheduleRender();

    return () => {
      disposed = true;
      wakeLoopRef.current = null;
      cancelAnimationFrame(frameId);
      window.clearTimeout(timerId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', readScroll);
      magneticCursor.reset();

      createdCards.forEach((c) => {
        c.tex?.dispose();
        c.geo.dispose();
        c.mat.dispose();
      });
      placeholderTex?.dispose();
      safeGl?.dispose();
      cardsRef.current = [];
    };
  }, []);

  // ---------------- DYNAMIC TEXTURE HOT-SWAPPING WHENEVER SECTOR OR PROJECTS CHANGE ----------------
  useEffect(() => {
    const cards = cardsRef.current;
    if (cards.length === 0) return;

    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');

    cards.forEach((c, idx) => {
      const slot = ribbonSlots[idx];
      c.loadToken += 1;
      const myToken = c.loadToken;

      if (!slot) {
        c.title = '';
        c.project = null;
        c.mat.uniforms.ready.value = 0;
        return;
      }

      c.title = slot.title;
      c.project = slot.project;
      c.mat.uniforms.ready.value = 0;

      loader.load(
        slot.image,
        (loadedTex) => {
          // Guard against stale async loads if user rapidly clicked another sector
          if (c.loadToken !== myToken) {
            loadedTex.dispose();
            return;
          }
          loadedTex.colorSpace = THREE.NoColorSpace;
          loadedTex.minFilter = THREE.LinearFilter;
          loadedTex.magFilter = THREE.LinearFilter;
          loadedTex.generateMipmaps = false;

          const img = loadedTex.image as HTMLImageElement | undefined;
          const va = (img?.naturalWidth || 16) / (img?.naturalHeight || 9);
          const ca = CARD_W / CARD_H;
          c.mat.uniforms.cover.value.set(va > ca ? ca / va : 1, va > ca ? 1 : va / ca);

          const prevTex = c.tex;
          c.tex = loadedTex;
          c.mat.uniforms.map.value = loadedTex;
          c.mat.uniforms.ready.value = 1;
          prevTex?.dispose();
          wakeLoopRef.current?.();
        },
        undefined,
        () => {
          if (c.loadToken === myToken) {
            c.mat.uniforms.ready.value = 0;
            wakeLoopRef.current?.();
          }
        }
      );
    });
    wakeLoopRef.current?.();
  }, [ribbonSlots]);

  return (
    <div className="relative w-screen left-1/2 -translate-x-1/2 text-[#f4f1ea]">
      {/* Empty Filter State */}
      {projects.length === 0 ? (
        <div className="max-w-7xl mx-auto px-6 sm:px-8 py-20 text-center space-y-4">
          <div className="rounded-[18px] glass-panel p-14 space-y-4">
            <Layers className="w-8 h-8 text-[#fe1e34] mx-auto opacity-80" />
            <p className="text-sm font-mono text-[#b5b2b2]">
              No projects match your current filter in {sectorName}.
            </p>
            <button
              type="button"
              onClick={() => {
                soundFX.playSelect();
                onResetFilters();
              }}
              className="glass-crimson px-5 py-2.5 rounded-[8px] text-xs font-mono uppercase font-semibold tracking-wider text-white"
            >
              Reset Sector Filters
            </button>
          </div>
        </div>
      ) : (
        /* 820vh Scroll Track holding the sticky 100vh Stage: Vante Ribbon (0..0.64) -> Vektor Curved Gallery (0.64..1.00) */
        <div ref={trackRef} data-testid="vante-ribbon-track" className="relative w-full h-[820vh]">
          <div
            ref={stageRef}
            data-testid="vante-ribbon-stage"
            data-sector={sectorId}
            data-grid-ready={String(vektorVisibility > 0.5)}
            className="sticky top-0 h-screen w-full overflow-hidden bg-[#08080a]/72 border-y border-white/[0.08] select-none"
          >
            {/* Soft top atmospheric glow (fades out by p = 0.05) */}
            <div
              ref={glowRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[42%]"
              style={{
                background:
                  'linear-gradient(rgba(254,30,52,0.09), rgba(244,241,234,0.04) 45%, rgba(8,8,10,0))',
              }}
            />

            {/* Technical first-frame hairline with centered + (fades out by p = 0.05) */}
            <div
              ref={crossRef}
              aria-hidden="true"
              className="pointer-events-none absolute left-8 right-8 top-[37.5%] h-px bg-[rgba(244,241,234,0.14)]"
            >
              <i className="not-italic absolute left-1/2 -top-[0.62em] -ml-[0.3em] font-mono text-[13px] text-[#8d8b86] bg-[#0a0a0c]/90 px-[0.35em] leading-[1.2]">
                +
              </i>
            </div>

            {/* Two-part opposite-scrolling Sector Headline (Dynamic Sector Name) */}
            <h2 aria-label={sectorName} className="pointer-events-none">
              <div
                ref={l1Ref}
                aria-hidden="true"
                className="font-display absolute left-0 right-0 font-normal leading-none tracking-[-0.055em] whitespace-nowrap text-center will-change-transform text-[#fcfcfc]"
                style={{
                  top: 'calc(50% - 0.98em)',
                  fontSize: 'clamp(40px, 6.7vw, 130px)',
                }}
              >
                <span className="inline-block mr-[15vw]">{topLine}</span>
              </div>

              <div
                ref={l2Ref}
                aria-hidden="true"
                className="font-display absolute left-0 right-0 font-normal leading-none tracking-[-0.055em] whitespace-nowrap text-center will-change-transform text-[#fcfcfc]"
                style={{
                  top: 'calc(50% + 0.03em)',
                  fontSize: 'clamp(40px, 6.7vw, 130px)',
                }}
              >
                <span className="inline-block ml-[15vw]">
                  {bottomLine}
                  <span className="text-[#fe1e34]">.</span>
                </span>
              </div>
            </h2>

            {/* Center micro-caption sandwiched between the two lines (fades 0.52 -> 0.57) */}
            <div
              ref={capRef}
              className="pointer-events-none absolute left-1/2 top-1/2 w-[18em] text-center font-mono text-[clamp(9px,0.74vw,13px)] font-medium leading-[1.35] tracking-[0.06em] uppercase text-[#f4f1ea]"
              style={{ transform: 'translate(-50%, -50%)' }}
            >
              {sectorSubtitle} · {projects.length} {projects.length === 1 ? 'Work' : 'Works'}
            </div>

            {/* Full-Viewport Three.js WebGL Spiral Ribbon Canvas (100% Untouched Vante Spiral!) */}
            <canvas
              ref={canvasRef}
              className={`absolute inset-0 w-full h-full block ${webglFallback ? 'hidden' : ''}`}
            />

            {/* Graceful CSS 3D-Projected Spiral Ribbon Fallback when WebGL is disabled/blocked */}
            {webglFallback && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden z-10"
              >
                {ribbonSlots.map((slot, idx) => (
                  <div
                    key={`${slot.project.id}-${idx}`}
                    ref={(el) => {
                      fallbackCardRefs.current[idx] = el;
                    }}
                    className="absolute left-0 top-0 w-[min(360px,54vw)] aspect-[16/10] rounded-[12px] overflow-hidden border border-white/15 bg-[#121215] shadow-[0_24px_64px_rgba(0,0,0,0.75)] will-change-transform"
                    style={{ opacity: 0 }}
                  >
                    <img
                      src={slot.image}
                      alt={slot.title}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Top Center Technical CTA Hint (fades out by p = 0.05) */}
            <button
              ref={hintRef}
              type="button"
              onClick={() => {
                soundFX.playSelect();
                onRequestClick();
              }}
              className="hidden md:inline-block absolute left-1/2 top-[88px] -translate-x-1/2 z-30 font-mono text-[11.5px] tracking-[0.06em] text-[#f4f1ea] hover:text-[#fe1e34] pb-1.5 border-b border-[rgba(244,241,234,0.18)] transition-colors whitespace-nowrap"
            >
              {sectorId === 'all'
                ? 'START A 3D COMMISSION'
                : `COMMISSION ${sectorName.toUpperCase()}`}{' '}
              &nbsp;→
            </button>

            {/* Ribbon Stage Top Utility Bar (Fades out cleanly as Vektor Gallery enters at p > 0.63) */}
            <div
              ref={ribbonHudTopRef}
              className="pointer-events-none absolute left-5 right-5 sm:left-8 sm:right-8 top-[76px] z-30 flex items-center justify-between gap-4 transition-opacity duration-200"
            >
              {/* Left: Sector Badge + Boxed Batch Pager Arrows */}
              <div className="flex items-center gap-4 pointer-events-auto">
                <div className="flex items-center gap-2 text-xs font-mono tracking-[0.12em] uppercase text-[#fcfcfc]">
                  <span className="w-2 h-2 bg-[#fe1e34] inline-block rotate-45" />
                  <span className="font-semibold">{sectorName}</span>
                  <span className="text-[#8d8b86] tabular-nums hidden sm:inline">
                    ({safePage + 1}/{totalPages})
                  </span>
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playSelect();
                        setPageIndex((prev) => (prev - 1 + totalPages) % totalPages);
                      }}
                      aria-label="Previous 6 works in sector"
                      className="grid place-items-center w-9 h-9 border border-[rgba(244,241,234,0.16)] bg-[#0a0a0c]/70 hover:border-[#fe1e34] hover:text-[#fcfcfc] font-mono text-[11px] text-[#8d8b86] transition-colors"
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playSelect();
                        setPageIndex((prev) => (prev + 1) % totalPages);
                      }}
                      aria-label="Next 6 works in sector"
                      className="grid place-items-center w-9 h-9 border border-[rgba(244,241,234,0.16)] -ml-px bg-[#0a0a0c]/70 hover:border-[#fe1e34] hover:text-[#fcfcfc] font-mono text-[11px] text-[#8d8b86] transition-colors"
                    >
                      →
                    </button>
                  </div>
                )}
              </div>

              {/* Right: Skip to Gallery / Replay Ribbon Controls */}
              <div className="flex items-center gap-2 pointer-events-auto">
                <button
                  type="button"
                  onClick={skipToGallery}
                  className="glass-button inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] text-[10px] font-mono uppercase tracking-[0.12em] text-[#d4d2d2] hover:text-[#fcfcfc] transition-all whitespace-nowrap shrink-0"
                >
                  <FastForward className="w-3 h-3 text-[#fe1e34]" />
                  <span>{isAutoPlaying ? 'Skip to Gallery' : 'Jump to Gallery'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundFX.playSelect();
                    startAutoPlayFromStart();
                  }}
                  className="glass-button inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] text-[10px] font-mono uppercase tracking-[0.12em] text-[#d4d2d2] hover:text-[#fcfcfc] transition-all whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3 h-3 text-[#fe1e34]" />
                  <span>Replay Ribbon</span>
                </button>
              </div>
            </div>

            {/* Ribbon Stage Bottom 3-Column Footer HUD (Fades out cleanly as Vektor Gallery takes over) */}
            <div
              ref={ribbonHudBotRef}
              className="pointer-events-none absolute left-5 right-5 sm:left-8 sm:right-8 bottom-6 z-30 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-5 text-[11.5px] leading-[1.35] transition-opacity duration-200"
            >
              <p className="text-[#b5b2b2] max-w-[20em] hidden lg:block">
                Scroll to sweep the 3D ribbon into the curved glass sector gallery.
              </p>

              {/* Center: Interactive Sector Switcher */}
              <div className="pointer-events-auto flex items-center justify-center flex-wrap gap-y-1 font-mono text-[9.5px] xl:text-[10px] tracking-[0.05em] uppercase px-2">
                {categories.map((cat, idx) => {
                  const isActive = sectorId === cat.id;
                  return (
                    <React.Fragment key={cat.id}>
                      {idx > 0 && (
                        <span aria-hidden="true" className="text-[#666460] mx-1.5">
                          /
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playSelect();
                          onSelectCategory(cat.id);
                        }}
                        className={`transition-colors whitespace-nowrap ${
                          isActive
                            ? 'text-[#fe1e34] font-semibold'
                            : 'text-[#d4d2d2] hover:text-[#fcfcfc]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Right: Commission Action */}
              <div className="pointer-events-auto hidden lg:flex justify-self-end items-center gap-2.5 font-mono text-[10.5px] tracking-[0.08em] uppercase">
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playSelect();
                    onRequestClick();
                  }}
                  className="inline-flex items-center gap-1.5 text-[#f4f1ea] hover:text-[#fe1e34] transition-colors whitespace-nowrap"
                >
                  <span>{sectorId === 'all' ? 'Start Commission' : `Brief ${sectorName}`}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#fe1e34]" />
                </button>
                <span aria-hidden="true" className="w-4 h-px bg-[#f4f1ea]" />
              </div>
            </div>

            {/* VEKTOR LAB CURVED GLASS-RIM WEBGL GALLERY — Starts right after the ribbon animation finishes! */}
            <div className="absolute inset-0 z-[35] pointer-events-none">
              <VektorSectorGallery
                sectorId={sectorId}
                sectorName={sectorName}
                sectorSubtitle={sectorSubtitle}
                projects={projects}
                categories={categories}
                visibility={vektorVisibility}
                externalScrollDeltaRef={vektorScrollDeltaRef}
                revealNonce={vektorRevealNonce}
                onSelectCategory={onSelectCategory}
                onSelectProject={onSelectProject}
                onRequestClick={onRequestClick}
                onReplayRibbon={() => {
                  soundFX.playSelect();
                  startAutoPlayFromStart();
                }}
                onProgressSync={handleVektorProgressSync}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
