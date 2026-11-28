import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { ProjectItem } from '../types.ts';
import { soundFX } from '../utils/soundFX.ts';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Eye,
  EyeOff,
  Info,
  X,
} from 'lucide-react';
import {
  buildProjectSlides,
  clamp,
  computeGlitchEnvelope,
  computeGlitchSlices,
  computeShowcaseImagePlacement,
  stepSlideIndex,
  type GlitchSliceStyle,
} from '../utils/projectShowcaseMath.ts';
import { createSafeWebGLRenderer } from '../utils/webglSupport.ts';
import { toCloudinaryThumbnailUrl } from '../utils/cloudinaryUpload.ts';

interface ProjectDetailModalProps {
  project: ProjectItem | null;
  allProjects: ProjectItem[];
  onClose: () => void;
  onSelectProject: (project: ProjectItem) => void;
  onRequestCommission: (project: ProjectItem) => void;
}

// ---------------- PASS 1: ALWAYS-FIT OSCAR PICO REFRACTIVE SPHERE-PORTAL + GLITCH SHADER ----------------
const PORTAL_VS = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
  }
`;

const PORTAL_FS = `
  precision highp float;
  uniform sampler2D uTexFrom;
  uniform sampler2D uTexTo;
  uniform vec2 uFitFrom;
  uniform vec2 uCenterFrom;
  uniform vec2 uFitTo;
  uniform vec2 uCenterTo;
  uniform float uReadyFrom;
  uniform float uReadyTo;
  uniform float uHasAlphaFrom;
  uniform float uHasAlphaTo;
  uniform float uProgress;
  uniform vec2 uOrigin;
  uniform vec2 uMouse;
  uniform float uLensHover;
  uniform vec2 uRes;
  uniform float uTime;
  varying vec2 vUv;

  float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }

  float easePortalBloom(float t) {
    float x = clamp(t, 0.0, 1.0);
    float cubic = x < 0.5 ? 4.0 * x * x * x : 1.0 - pow(-2.0 * x + 2.0, 3.0) * 0.5;
    return mix(x, cubic, 0.65);
  }

  // Always-fit (uncropped contain) premultiplied RGBA sampling:
  // Transparent background-removed cutouts integrate seamlessly onto the website canvas
  // with smooth anti-aliased edges and zero added background rectangle or hairline box.
  vec4 sampleFitted(sampler2D tex, vec2 uv, vec2 fitScale, vec2 center, float ready, float hasAlpha) {
    vec2 mapped = (uv - center) * fitScale + 0.5;
    if (mapped.x < 0.0 || mapped.x > 1.0 || mapped.y < 0.0 || mapped.y > 1.0) {
      return vec4(0.0);
    }

    vec2 rectPx = uRes / max(fitScale, vec2(0.001));
    vec2 edgePx = min(mapped, 1.0 - mapped) * rectPx;
    float edgeAA = smoothstep(0.0, 1.25, min(edgePx.x, edgePx.y));

    vec2 safeUv = clamp(mapped, 0.0005, 0.9995);
    vec4 texel = texture2D(tex, safeUv); // uploaded with premultiplyAlpha = true & mipmaps

    // Clean faint compression alpha dust (< 1.5%) while preserving smooth anti-aliased silhouette edges
    float rawA = texel.a;
    float cleanA = smoothstep(0.015, 0.985, rawA) * ready * edgeAA;
    vec3 premulRgb = rawA > 0.001 ? (texel.rgb / rawA) * cleanA : vec3(0.0);

    // Subtle 1px-feel gallery hairline ONLY for opaque rectangular renders (never around transparent cutouts!)
    if (hasAlpha < 0.5 && ready > 0.5) {
      float hairline = (1.0 - smoothstep(0.5, 1.5, min(edgePx.x, edgePx.y))) * edgeAA;
      premulRgb = mix(premulRgb, premulRgb + vec3(0.11, 0.11, 0.14) * cleanA, hairline * 0.65);
    }

    return vec4(premulRgb, cleanA);
  }

  // Chromatic RGB channel sampling in premultiplied RGBA space (preserves clean alpha)
  vec4 sampleFittedRGB(
    sampler2D tex,
    vec2 uvR,
    vec2 uvG,
    vec2 uvB,
    vec2 fitScale,
    vec2 center,
    float ready,
    float hasAlpha
  ) {
    vec4 sR = sampleFitted(tex, uvR, fitScale, center, ready, hasAlpha);
    vec4 sG = sampleFitted(tex, uvG, fitScale, center, ready, hasAlpha);
    vec4 sB = sampleFitted(tex, uvB, fitScale, center, ready, hasAlpha);
    float a = max(sG.a, max(sR.a, sB.a));
    return vec4(sR.r, sG.g, sB.b, a);
  }

  void main() {
    float aspect = uRes.x / max(uRes.y, 1.0);
    vec2 aspectVec = vec2(aspect, 1.0);

    // Gentle pointer parallax while keeping the fitted artwork cleanly inside bounds
    vec2 parallax = (uMouse - 0.5) * vec2(-0.009, 0.009);

    // Expanding refractive sphere portal math
    float p = clamp(uProgress, 0.0, 1.0);
    float ep = easePortalBloom(p);
    float glitchEnv = (p > 0.005 && p < 0.995) ? pow(sin(p * 3.14159265), 0.72) : 0.0;

    // Digital horizontal tear bands during transition
    float bandId = floor(vUv.y * 34.0);
    float bandClock = floor(uTime * 22.0);
    float bandRand = hash11(bandId * 13.7 + bandClock * 7.1);
    float sliceActive = step(0.84, bandRand) * glitchEnv;
    float sliceShift = (hash11(bandId * 3.1 + bandClock * 19.3) - 0.5) * 0.075 * sliceActive;

    vec2 baseUv = vUv + parallax + vec2(sliceShift, 0.0);

    // Distance from portal bloom origin in aspect-corrected units
    vec2 delta = (vUv - uOrigin) * aspectVec;
    float dist = length(delta);
    float maxDiag = length(aspectVec) * 1.18;
    float radius = ep * maxDiag;

    // Outgoing fitted image (subtle breath + chromatic glitch tear)
    vec2 fromUv = (baseUv - uCenterFrom) * (1.0 - 0.035 * ep) + uCenterFrom;
    float rgbFromShift = glitchEnv * 0.0085 + sliceActive * 0.012;
    vec4 colFrom = sampleFittedRGB(
      uTexFrom,
      fromUv + vec2(rgbFromShift, 0.0),
      fromUv,
      fromUv - vec2(rgbFromShift, 0.0),
      uFitFrom,
      uCenterFrom,
      uReadyFrom,
      uHasAlphaFrom
    );

    // Live interactive subtle refractive glass lens around cursor when idle (press-and-hold explore)
    if (p <= 0.001 && uLensHover > 0.01) {
      vec2 mDelta = (vUv - uMouse) * aspectVec;
      float mDist = length(mDelta);
      float mRad = 0.20;
      if (mDist < mRad) {
        float mr = mDist / mRad;
        float mz = sqrt(max(0.0, 1.0 - mr * mr));
        vec2 mWarp = mDelta * (1.0 - mz) * 0.14 * uLensHover / aspectVec;
        float mEdge = smoothstep(0.86, 1.0, mr) * 0.09 * uLensHover;
        colFrom = sampleFittedRGB(
          uTexFrom,
          fromUv - mWarp * 1.08,
          fromUv - mWarp,
          fromUv - mWarp * 0.92,
          uFitFrom,
          uCenterFrom,
          uReadyFrom,
          uHasAlphaFrom
        );
        colFrom.rgb += vec3(0.95, 0.92, 0.85) * mEdge * colFrom.a;
      }
    }

    vec4 finalCol = colFrom;

    if (p > 0.001) {
      // Smooth anti-aliased sphere boundary
      float feather = mix(0.0035, 0.008, glitchEnv);
      float mask = 1.0 - smoothstep(radius - feather, radius + feather, dist);

      if (mask > 0.001) {
        float rNorm = clamp(dist / max(radius, 0.0001), 0.0, 1.0);
        // Spherical fisheye magnification strong in mid-bloom, flattening cleanly to 1.0 as portal completes
        float bulge = (1.0 - smoothstep(0.62, 1.0, p)) * 0.78;
        float zSphere = sqrt(max(0.0, 1.0 - rNorm * rNorm * 0.92));
        vec2 sphereDir = dist > 0.0001 ? (delta / dist) : vec2(0.0);

        // Radial fisheye warp + chromatic RGB glass rim dispersion inside the portal orb
        vec2 warpBase = sphereDir * (rNorm * (1.0 - zSphere) * 0.42 * bulge) / aspectVec;
        float disp = (rNorm * rNorm * 0.032 * bulge) + glitchEnv * 0.006;

        vec2 toBase = (baseUv - uCenterTo) * (1.0 + 0.08 * (1.0 - ep)) + uCenterTo;
        vec2 uvR = toBase - warpBase * 1.10 + sphereDir * (disp / aspectVec);
        vec2 uvG = toBase - warpBase;
        vec2 uvB = toBase - warpBase * 0.90 - sphereDir * (disp / aspectVec);

        vec4 colTo = sampleFittedRGB(
          uTexTo,
          uvR,
          uvG,
          uvB,
          uFitTo,
          uCenterTo,
          uReadyTo,
          uHasAlphaTo
        );

        // Luminous crystal glass sphere rim + specular crescent matching Oscar Pico portal lens
        float rimBand = smoothstep(0.80, 0.985, rNorm) * bulge;
        float outerHalo = smoothstep(0.92, 1.0, rNorm) * bulge;
        float topSheen = clamp(dot(sphereDir, normalize(vec2(-0.35, 0.85))), 0.0, 1.0);
        vec3 rimGlow = vec3(0.98, 0.95, 0.84) * rimBand * (0.20 + 0.34 * topSheen)
                     + vec3(0.95, 0.90, 0.28) * outerHalo * 0.16;
        colTo.rgb = colTo.rgb * (1.0 - rimBand * 0.14) + rimGlow;
        colTo.a = clamp(colTo.a + max(max(rimGlow.r, rimGlow.g), rimGlow.b), 0.0, 1.0);

        finalCol = mix(colFrom, colTo, mask);
      }
    }

    gl_FragColor = finalCol;
  }
`;

// ---------------- PASS 2: VEKTOR LAB VIVID GLASS RIM + DRIFTING PASTEL RGB EDGE LIGHTS ----------------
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
    vec2 n = gl > 0.0001 ? -(grad / gl) : vec2(0.0);
    vec2 tang = vec2(-n.y, n.x);

    // Inward glass refraction + 5-tap tangential RGB chromatic dispersion along rounded rim (preserves alpha!)
    vec2 baseOff = n * (t * t * rim * 0.46);
    float spread = t * t * t * 0.003 * minDim;

    vec4 col = vec4(0.0);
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
      col.a += max(sG.a, max(sR.a, sB.a));
    }
    col *= 0.2;

    // Three independent drifting RGB edge light patches mixing into pastel mint, cyan, blue, lavender & pink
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

    // Bright vivid pastel RGB edge lights around the entire glass border while center stays transparent to canvas
    vec3 edgeGlow = light * mask * 0.42;
    float glowAlpha = clamp(max(max(edgeGlow.r, edgeGlow.g), edgeGlow.b) * 1.15, 0.0, 1.0);
    float outAlpha = clamp(col.a + glowAlpha * (1.0 - col.a), 0.0, 1.0);

    gl_FragColor = vec4(col.rgb + edgeGlow, outAlpha);
  }
`;

// Detects whether an image actually contains transparent alpha pixels (background-removed cutouts)
function detectImageHasAlpha(img: HTMLImageElement | undefined, src: string): boolean {
  if (!img) return false;
  const lower = src.toLowerCase();
  if (lower.includes('/e_background_removal/')) {
    return true;
  }
  if (lower.startsWith('data:image/jpeg') || lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return false;
  }
  try {
    const sampleSize = 48;
    const c = document.createElement('canvas');
    c.width = sampleSize;
    c.height = sampleSize;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.clearRect(0, 0, sampleSize, sampleSize);
    ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
    const data = ctx.getImageData(0, 0, sampleSize, sampleSize).data;
    let transparentCount = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 245) {
        transparentCount++;
        if (transparentCount >= 6) return true;
      }
    }
    return false;
  } catch {
    return lower.endsWith('.png') || lower.startsWith('data:image/png');
  }
}

export const ProjectDetailModal: React.FC<ProjectDetailModalProps> = ({
  project,
  allProjects,
  onClose,
  onSelectProject,
  onRequestCommission,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const slides = useMemo(() => (project ? buildProjectSlides(project) : []), [project]);

  const [activeSlideIdx, setActiveSlideIdx] = useState<number>(0);
  const [displaySlideIdx, setDisplaySlideIdx] = useState<number>(0);
  const [glitchIntensity, setGlitchIntensity] = useState<number>(0);
  const [glitchTick, setGlitchTick] = useState<number>(0);
  const [isPureView, setIsPureView] = useState<boolean>(false);
  const [isInfoOpen, setIsInfoOpen] = useState<boolean>(false);
  const [webglReady, setWebglReady] = useState<boolean>(true);

  // Adjacent studio projects for quick cross-project exploration
  const currentProjectIndex = project ? allProjects.findIndex((p) => p.id === project.id) : -1;
  const prevProject =
    currentProjectIndex > 0 ? allProjects[currentProjectIndex - 1] : allProjects[allProjects.length - 1];
  const nextProject =
    currentProjectIndex >= 0 && currentProjectIndex < allProjects.length - 1
      ? allProjects[currentProjectIndex + 1]
      : allProjects[0];

  // Shared animation state refs for 60fps Three.js loop
  const slidesRef = useRef(slides);
  slidesRef.current = slides;
  const pureViewRef = useRef<boolean>(isPureView);
  pureViewRef.current = isPureView;
  const artworkCenterRef = useRef<{ x: number; y: number }>({ x: 0.615, y: 0.48 });
  const activeSlideIdxRef = useRef<number>(0);
  const transitionRef = useRef<{
    active: boolean;
    fromIdx: number;
    toIdx: number;
    progress: number;
    duration: number;
    originX: number;
    originY: number;
    swappedMid: boolean;
  }>({
    active: false,
    fromIdx: 0,
    toIdx: 0,
    progress: 0,
    duration: 1.05,
    originX: 0.5,
    originY: 0.5,
    swappedMid: false,
  });

  const mouseTargetRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const mouseSmoothRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const lensHoverTargetRef = useRef<number>(0);
  const lensHoverSmoothRef = useRef<number>(0);
  const wheelAccumRef = useRef<number>(0);
  const lastWheelTriggerRef = useRef<number>(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const stagePointerDownRef = useRef<boolean>(false);
  const stagePointerMovedRef = useRef<boolean>(false);
  const stagePointerOriginRef = useRef<{ x: number; y: number } | null>(null);
  const modalOpenedAtRef = useRef<number>(0);
  const suppressNextClickUntilRef = useRef<number>(0);

  const texturesMapRef = useRef<Map<string, { tex: THREE.Texture; aspect: number; hasAlpha: boolean }>>(new Map());
  const applyPairRef = useRef<((fromIdx: number, toIdx: number) => void) | null>(null);

  // Trigger a refractive sphere-portal + glitch transition to a target slide index
  const goToSlide = useCallback(
    (targetIdx: number, origin?: { x: number; y: number }) => {
      const total = slidesRef.current.length;
      if (total <= 1) return;
      const wrapped = stepSlideIndex(targetIdx, 0, total);
      const current = activeSlideIdxRef.current;
      if (wrapped === current && !transitionRef.current.active) return;

      soundFX.playNextStage();

      const fromIdx = transitionRef.current.active ? transitionRef.current.toIdx : current;
      activeSlideIdxRef.current = wrapped;
      setActiveSlideIdx(wrapped);

      const defaultCenter = artworkCenterRef.current;
      transitionRef.current = {
        active: true,
        fromIdx,
        toIdx: wrapped,
        progress: 0.002,
        duration: 1.18,
        originX: origin ? clamp(origin.x, 0.12, 0.88) : defaultCenter.x,
        originY: origin ? clamp(origin.y, 0.12, 0.88) : defaultCenter.y,
        swappedMid: false,
      };
      applyPairRef.current?.(fromIdx, wrapped);
    },
    []
  );

  const stepSlide = useCallback(
    (delta: number, origin?: { x: number; y: number }) => {
      const total = slidesRef.current.length;
      // Touching or clicking an image strictly cycles images within the SAME project only.
      // Switching to the next/previous project only happens via the explicit PREV WORK / NEXT WORK buttons.
      if (total <= 1) {
        return;
      }
      const next = stepSlideIndex(activeSlideIdxRef.current, delta, total);
      goToSlide(next, origin);
    },
    [goToSlide]
  );

  // Reset slide index cleanly whenever the selected project changes
  useEffect(() => {
    if (!project) return;
    modalOpenedAtRef.current = performance.now();
    stagePointerDownRef.current = false;
    stagePointerMovedRef.current = false;
    stagePointerOriginRef.current = null;
    activeSlideIdxRef.current = 0;
    setActiveSlideIdx(0);
    setDisplaySlideIdx(0);
    setGlitchIntensity(0);
    setIsInfoOpen(false);
    transitionRef.current = {
      active: false,
      fromIdx: 0,
      toIdx: 0,
      progress: 0,
      duration: 1.05,
      originX: 0.5,
      originY: 0.5,
      swappedMid: false,
    };
  }, [project?.id]);

  // Keyboard navigation + body scroll lock while modal is open
  useEffect(() => {
    if (!project) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isInfoOpen) {
          setIsInfoOpen(false);
          return;
        }
        soundFX.playSelect();
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ') {
        e.preventDefault();
        stepSlide(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        stepSlide(-1);
      } else if (e.key === 'h' || e.key === 'H') {
        setIsPureView((v) => !v);
      } else if (e.key === 'i' || e.key === 'I') {
        setIsInfoOpen((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [project, isInfoOpen, onClose, stepSlide]);

  // ---------------- THREE.JS FULL-BLEED PORTAL + GLITCH RENDERER ----------------
  useEffect(() => {
    if (!project) return;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    const safeGl = createSafeWebGLRenderer({
      canvas,
      alpha: true,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
      onContextLost: () => {
        setWebglReady(false);
      },
    });
    if (!safeGl) {
      setWebglReady(false);
      return;
    }
    const { renderer, isSoftwareGl } = safeGl;
    setWebglReady(true);

    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.setClearColor(0x000000, 0);

    // Pass 1: Fitted Artwork + Expanding Sphere Portal + Glitch Scene (transparent RGBA canvas!)
    const portalScene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const fallbackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
    fallbackTex.colorSpace = THREE.NoColorSpace;
    fallbackTex.needsUpdate = true;

    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.ShaderMaterial({
      vertexShader: PORTAL_VS,
      fragmentShader: PORTAL_FS,
      transparent: true,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTexFrom: { value: fallbackTex },
        uTexTo: { value: fallbackTex },
        uFitFrom: { value: new THREE.Vector2(1, 1) },
        uCenterFrom: { value: new THREE.Vector2(0.615, 0.52) },
        uFitTo: { value: new THREE.Vector2(1, 1) },
        uCenterTo: { value: new THREE.Vector2(0.615, 0.52) },
        uReadyFrom: { value: 0 },
        uReadyTo: { value: 0 },
        uHasAlphaFrom: { value: 0 },
        uHasAlphaTo: { value: 0 },
        uProgress: { value: 0 },
        uOrigin: { value: new THREE.Vector2(0.615, 0.52) },
        uMouse: { value: new THREE.Vector2(0.5, 0.5) },
        uLensHover: { value: 0 },
        uRes: { value: new THREE.Vector2(1440, 900) },
        uTime: { value: 0 },
      },
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    portalScene.add(mesh);

    // Pass 2: VEKTOR LAB Vivid Glass Rim + Drifting Pastel RGB Edge Lights
    const rt = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
    });
    const glassScene = new THREE.Scene();
    const glassGeo = new THREE.PlaneGeometry(1, 1);
    const glassMat = new THREE.ShaderMaterial({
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
    glassScene.add(glassMesh);

    let W = window.innerWidth;
    let H = window.innerHeight;

    const syncUniformTextures = (fromIdx: number, toIdx: number) => {
      const pure = pureViewRef.current;
      const list = slidesRef.current;
      const fromUrl = list[fromIdx]?.image || '';
      const toUrl = list[toIdx]?.image || fromUrl;

      const fromEntry = texturesMapRef.current.get(fromUrl);
      if (fromEntry) {
        const pFrom = computeShowcaseImagePlacement(fromEntry.aspect, W, H, pure);
        mat.uniforms.uTexFrom.value = fromEntry.tex;
        mat.uniforms.uFitFrom.value.set(pFrom.scaleX, pFrom.scaleY);
        mat.uniforms.uCenterFrom.value.set(pFrom.centerX, pFrom.centerY);
        mat.uniforms.uReadyFrom.value = 1;
        mat.uniforms.uHasAlphaFrom.value = fromEntry.hasAlpha ? 1 : 0;
        artworkCenterRef.current = { x: pFrom.centerX, y: 1 - pFrom.centerY };
      } else {
        mat.uniforms.uTexFrom.value = fallbackTex;
        mat.uniforms.uReadyFrom.value = 0;
        mat.uniforms.uHasAlphaFrom.value = 0;
      }

      const toEntry = texturesMapRef.current.get(toUrl);
      if (toEntry) {
        const pTo = computeShowcaseImagePlacement(toEntry.aspect, W, H, pure);
        mat.uniforms.uTexTo.value = toEntry.tex;
        mat.uniforms.uFitTo.value.set(pTo.scaleX, pTo.scaleY);
        mat.uniforms.uCenterTo.value.set(pTo.centerX, pTo.centerY);
        mat.uniforms.uReadyTo.value = 1;
        mat.uniforms.uHasAlphaTo.value = toEntry.hasAlpha ? 1 : 0;
      } else {
        mat.uniforms.uTexTo.value = fallbackTex;
        mat.uniforms.uReadyTo.value = 0;
        mat.uniforms.uHasAlphaTo.value = 0;
      }
    };
    applyPairRef.current = syncUniformTextures;

    // Preload all slides of the current project into mipmapped, premultiplied-alpha WebGL textures
    let loadCancelled = false;
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());

    const currentSlides = slidesRef.current;
    currentSlides.forEach((slide) => {
      if (texturesMapRef.current.has(slide.image)) {
        syncUniformTextures(transitionRef.current.fromIdx, transitionRef.current.toIdx);
        return;
      }
      loader.load(
        slide.image,
        (loadedTex) => {
          if (loadCancelled) {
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
          loadedTex.anisotropy = maxAniso;
          loadedTex.needsUpdate = true;

          const img = loadedTex.image as HTMLImageElement | undefined;
          const aspect = (img?.naturalWidth || 16) / (img?.naturalHeight || 9);
          const hasAlpha = detectImageHasAlpha(img, slide.image);
          texturesMapRef.current.set(slide.image, { tex: loadedTex, aspect, hasAlpha });
          syncUniformTextures(transitionRef.current.fromIdx, transitionRef.current.toIdx);
        },
        undefined,
        () => {
          // Graceful fallback handled by shader uReady = 0
        }
      );
    });

    const resize = () => {
      const rect = stage.getBoundingClientRect();
      W = Math.max(rect.width || window.innerWidth, 1);
      H = Math.max(rect.height || window.innerHeight, 1);
      const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(W, H, false);
      rt.setSize(Math.max(1, Math.floor(W * dpr)), Math.max(1, Math.floor(H * dpr)));
      mat.uniforms.uRes.value.set(W, H);
      glassMat.uniforms.uRes.value.set(W * dpr, H * dpr);
      syncUniformTextures(transitionRef.current.fromIdx, transitionRef.current.toIdx);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let lastNow = performance.now();
    let lastUiGlitchMs = 0;
    let tickCounter = 0;

    const afterDraw = (cb: () => void) => {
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
            timerId = window.setTimeout(cb, 65);
          }
        };
        timerId = window.setTimeout(poll, 5);
      } else {
        timerId = window.setTimeout(cb, 65);
      }
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastNow) / 1000, 0.08);
      lastNow = now;
      tickCounter += 1;

      // Smooth pointer parallax & subtle press/hover lens
      const ptrAlpha = 1 - Math.pow(0.08, dt * 3);
      mouseSmoothRef.current.x += (mouseTargetRef.current.x - mouseSmoothRef.current.x) * ptrAlpha;
      mouseSmoothRef.current.y += (mouseTargetRef.current.y - mouseSmoothRef.current.y) * ptrAlpha;
      lensHoverSmoothRef.current +=
        (lensHoverTargetRef.current - lensHoverSmoothRef.current) * (1 - Math.pow(0.06, dt * 4));

      // Advance refractive portal transition
      const tr = transitionRef.current;
      if (tr.active) {
        const stepDt = isSoftwareGl ? Math.max(dt, 0.095) : dt;
        tr.progress = Math.min(1, tr.progress + stepDt / tr.duration);

        if (tr.progress >= 0.46 && !tr.swappedMid) {
          tr.swappedMid = true;
          setDisplaySlideIdx(tr.toIdx);
        }

        const env = computeGlitchEnvelope(tr.progress);
        if (now - lastUiGlitchMs > 45) {
          lastUiGlitchMs = now;
          setGlitchIntensity(env);
          setGlitchTick(tickCounter);
        }

        if (tr.progress >= 1) {
          tr.active = false;
          tr.fromIdx = tr.toIdx;
          tr.progress = 0;
          syncUniformTextures(tr.toIdx, tr.toIdx);
          setDisplaySlideIdx(tr.toIdx);
          setGlitchIntensity(0);
        }
      }

      // Update Pass 1 & Pass 2 uniforms
      const timeSec = now * 0.001;
      mat.uniforms.uProgress.value = tr.active ? tr.progress : 0;
      mat.uniforms.uOrigin.value.set(tr.originX, 1 - tr.originY);
      mat.uniforms.uMouse.value.set(mouseSmoothRef.current.x, 1 - mouseSmoothRef.current.y);
      mat.uniforms.uLensHover.value = lensHoverSmoothRef.current;
      mat.uniforms.uTime.value = timeSec;
      glassMat.uniforms.uTime.value = timeSec;

      // Keep contain-fit placement synchronized if Pure View toggles
      syncUniformTextures(tr.fromIdx, tr.toIdx);

      // Expose non-visible state for inspection
      stage.dataset.slideIndex = String(activeSlideIdxRef.current);
      stage.dataset.portalProgress = (tr.active ? tr.progress : 0).toFixed(3);

      // Pass 1 -> Render Target, Pass 2 -> Vivid Glass Rim + Pastel RGB Edge Lights
      renderer.setRenderTarget(rt);
      renderer.render(portalScene, camera);
      renderer.setRenderTarget(null);
      renderer.render(glassScene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      loadCancelled = true;
      applyPairRef.current = null;
      cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      window.removeEventListener('resize', resize);

      texturesMapRef.current.forEach((entry) => entry.tex.dispose());
      texturesMapRef.current.clear();
      fallbackTex.dispose();
      rt.dispose();
      geo.dispose();
      mat.dispose();
      glassGeo.dispose();
      glassMat.dispose();
      safeGl.dispose();
    };
  }, [project?.id]);

  // Interactive pointer, scroll-wheel, click-to-portal, and touch-swipe handlers
  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (isInfoOpen) return;
    e.preventDefault();
    const dominant = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    wheelAccumRef.current += dominant;
    const now = performance.now();
    if (Math.abs(wheelAccumRef.current) > 48 && now - lastWheelTriggerRef.current > 420) {
      const dir = wheelAccumRef.current > 0 ? 1 : -1;
      wheelAccumRef.current = 0;
      lastWheelTriggerRef.current = now;
      stepSlide(dir, { x: 0.5, y: 0.5 });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    if (stagePointerDownRef.current && stagePointerOriginRef.current) {
      const dist = Math.hypot(
        e.clientX - stagePointerOriginRef.current.x,
        e.clientY - stagePointerOriginRef.current.y
      );
      if (dist > 14) {
        stagePointerMovedRef.current = true;
      }
    }
    mouseTargetRef.current = {
      x: clamp((e.clientX - rect.left) / Math.max(rect.width, 1), 0, 1),
      y: clamp((e.clientY - rect.top) / Math.max(rect.height, 1), 0, 1),
    };
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement)?.closest('button, a, [data-showcase-ui="true"]')) return;

    const now = performance.now();
    // Require that this tap/click actually started inside the open modal (blocks mobile touch ghost-clicks
    // originating from the curved gallery tap that just opened this modal)
    const originatedInStage = stagePointerDownRef.current;
    const movedDuringPointer = stagePointerMovedRef.current;
    stagePointerDownRef.current = false;
    stagePointerMovedRef.current = false;
    stagePointerOriginRef.current = null;

    if (!originatedInStage || movedDuringPointer) return;
    if (now < suppressNextClickUntilRef.current || now - modalOpenedAtRef.current < 160) return;

    if (isInfoOpen) {
      setIsInfoOpen(false);
      return;
    }
    if (slidesRef.current.length <= 1) return;

    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const rx = (e.clientX - rect.left) / Math.max(rect.width, 1);
    const ry = (e.clientY - rect.top) / Math.max(rect.height, 1);
    // Clicking left third goes previous, center/right two-thirds advances within the SAME project
    const dir = rx < 0.28 ? -1 : 1;
    stepSlide(dir, { x: rx, y: ry });
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    if ((e.target as HTMLElement)?.closest('button, a, [data-showcase-ui="true"]')) return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy)) {
      suppressNextClickUntilRef.current = performance.now() + 450;
      stepSlide(dx < 0 ? 1 : -1, { x: 0.5, y: 0.5 });
    } else if (Math.abs(dy) > 54 && Math.abs(dy) > Math.abs(dx)) {
      suppressNextClickUntilRef.current = performance.now() + 450;
      stepSlide(dy < 0 ? 1 : -1, { x: 0.5, y: 0.5 });
    }
  };

  const glitchSlices: GlitchSliceStyle[] = useMemo(
    () => computeGlitchSlices(glitchTick, glitchIntensity),
    [glitchTick, glitchIntensity]
  );

  if (!project || typeof document === 'undefined') return null;

  const activeSlide = slides[displaySlideIdx] || slides[0];
  const totalSlides = slides.length;
  const paddedCur = String(activeSlideIdx + 1).padStart(2, '0');
  const paddedTotal = String(totalSlides).padStart(2, '0');

  return createPortal(
    <div
      ref={stageRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="showcase-project-title"
      data-testid="project-showcase-modal"
      data-project-id={project.id}
      onWheel={handleStageWheel}
      onPointerMove={handlePointerMove}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement)?.closest('button, a, [data-showcase-ui="true"]')) {
          stagePointerDownRef.current = false;
          return;
        }
        stagePointerDownRef.current = true;
        stagePointerMovedRef.current = false;
        stagePointerOriginRef.current = { x: e.clientX, y: e.clientY };
        lensHoverTargetRef.current = 1;
      }}
      onPointerUp={() => {
        lensHoverTargetRef.current = 0;
      }}
      onPointerCancel={() => {
        stagePointerDownRef.current = false;
        stagePointerMovedRef.current = false;
        stagePointerOriginRef.current = null;
        lensHoverTargetRef.current = 0;
      }}
      onPointerLeave={() => {
        lensHoverTargetRef.current = 0;
        mouseTargetRef.current = { x: 0.5, y: 0.5 };
      }}
      onClick={handleStageClick}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className={`fixed inset-0 z-[1000] w-screen h-screen overflow-hidden bg-[#0a0a0f]/75 backdrop-blur-xl text-[#fcfcfc] select-none ${
        totalSlides > 1 ? 'cursor-pointer' : 'cursor-default'
      }`}
    >
      {/* Graceful Uncropped Contain-Fit Image Fallback underneath WebGL Canvas (zero extra background) */}
      {activeSlide && (
        <img
          src={activeSlide.image}
          alt={project.title}
          referrerPolicy="no-referrer"
          className={`absolute inset-0 w-full h-full object-contain bg-transparent p-10 ${
            webglReady ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        />
      )}

      {/* Full-Viewport Three.js Always-Fit Portal + Glitch + Vivid Glass Rim WebGL Canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full block"
      />

      {/* TOP MINIMAL EDITORIAL BAR (Oscar Pico Sparse Corner Layout) */}
      <header
        data-showcase-ui="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between px-5 sm:px-8 py-5 sm:py-6 font-mono text-[10px] sm:text-[11px] uppercase tracking-[0.14em]"
      >
        <div className="pointer-events-auto flex items-center gap-2.5 text-[#fcfcfc]/90">
          <span className="w-1.5 h-1.5 bg-[#fe1e34] inline-block" />
          <span className="font-semibold tracking-[0.16em]">3D REQUESTS</span>
          <span className="hidden sm:inline text-[#fcfcfc]/40">/</span>
          <span className="hidden sm:inline text-[#fcfcfc]/70">{project.categoryLabel}</span>
        </div>

        <nav className="pointer-events-auto flex items-center gap-4 sm:gap-6">
          <button
            type="button"
            onClick={() => {
              soundFX.playHover();
              setIsInfoOpen((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 pb-0.5 border-b transition-colors ${
              isInfoOpen
                ? 'text-[#f5e625] border-[#f5e625]'
                : 'text-[#fcfcfc]/85 border-transparent hover:text-white hover:border-white/70'
            }`}
          >
            <Info className="w-3 h-3" />
            <span>INFO</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundFX.playSelect();
              onRequestCommission(project);
            }}
            className="hidden sm:inline-flex items-center gap-1 pb-0.5 border-b border-transparent text-[#fcfcfc]/85 hover:text-[#fe1e34] hover:border-[#fe1e34] transition-colors"
          >
            <span>COMMISSION</span>
            <ArrowUpRight className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={() => {
              soundFX.playSelect();
              onClose();
            }}
            aria-label="Close project showcase"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-white/20 bg-black/35 hover:border-[#fe1e34] hover:text-white text-[#fcfcfc] transition-colors"
          >
            <span>CLOSE</span>
            <X className="w-3 h-3" />
          </button>
        </nav>
      </header>

      {/* LEFT-ALIGNED MINIMAL TITLE + SUB TEXT (Positioned strictly clear of the fitted artwork) */}
      {activeSlide && (
        <div
          data-testid="showcase-text-panel"
          className={`pointer-events-none fixed z-20 left-6 right-6 bottom-24 md:right-auto md:left-10 lg:left-12 md:top-1/2 md:-translate-y-1/2 md:bottom-auto md:w-[23vw] md:min-w-[220px] md:max-w-[330px] text-left transition-opacity duration-500 ${
            isPureView ? 'opacity-0' : 'opacity-100'
          }`}
        >
          {/* Project Name Headline with Live Sliced Yellow/Crimson Glitch Effect During Portal Blooms */}
          <div className="relative inline-block max-w-full">
            <h2
              id="showcase-project-title"
              className="font-display font-medium uppercase tracking-[-0.025em] leading-[1.02] text-[#fcfcfc] drop-shadow-[0_4px_20px_rgba(0,0,0,0.65)]"
              style={{
                fontSize: 'clamp(24px, 3.1vw, 46px)',
                opacity: glitchIntensity > 0.35 ? 0.85 : 1,
                color: glitchIntensity > 0.42 ? '#f5e625' : '#fcfcfc',
                transform:
                  glitchIntensity > 0.05
                    ? `translate3d(${Math.sin(glitchTick * 2.1) * glitchIntensity * 5}px, 0, 0)`
                    : 'none',
              }}
            >
              {activeSlide.headline}
            </h2>

            {/* Horizontal Sliced Glitch Overlays */}
            {glitchSlices.map((slice, i) => (
              <span
                key={i}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 font-display font-medium uppercase tracking-[-0.025em] leading-[1.02]"
                style={{
                  fontSize: 'clamp(24px, 3.1vw, 46px)',
                  clipPath: `inset(${slice.clipTop}% 0 ${slice.clipBottom}% 0)`,
                  transform: `translate3d(${slice.offsetX}px, 0, 0)`,
                  color:
                    slice.accent === 'yellow'
                      ? '#f5e625'
                      : slice.accent === 'crimson'
                      ? '#fe1e34'
                      : '#fcfcfc',
                  opacity: clamp(glitchIntensity * 0.92, 0, 0.95),
                  mixBlendMode: 'screen',
                }}
              >
                {activeSlide.headline}
              </span>
            ))}
          </div>

          {/* Concise Project Sub Text Only */}
          <p className="mt-3 sm:mt-4 text-xs sm:text-[13px] leading-[1.6] text-[#e7e4ee]/85 font-light max-w-[34ch] drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)]">
            {activeSlide.caption}
          </p>
        </div>
      )}

      {/* OPTIONAL SLIDE-OVER SPECS DRAWER (Only shown when user explicitly clicks INFO — keeps default stage ultra-clean!) */}
      {isInfoOpen && (
        <aside
          aria-label="Technical brief"
          data-showcase-ui="true"
          className="fixed right-4 sm:right-8 top-16 sm:top-20 z-40 w-[calc(100vw-2rem)] sm:w-[360px] max-h-[calc(100vh-10rem)] overflow-y-auto bg-[#0a0a0d]/92 backdrop-blur-xl border border-white/15 p-5 sm:p-6 font-mono text-left space-y-4 shadow-[0_24px_60px_rgba(0,0,0,0.75)]"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <span className="text-[10px] uppercase tracking-[0.2em] text-[#fe1e34]">
              Technical Brief
            </span>
            <button
              type="button"
              onClick={() => setIsInfoOpen(false)}
              className="text-[10px] text-white/60 hover:text-white uppercase tracking-[0.14em]"
            >
              Hide
            </button>
          </div>

          <p className="font-sans text-xs text-white/85 leading-relaxed">{project.summary}</p>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/10 text-[10px]">
            <div>
              <span className="text-white/45 block uppercase">Polycount</span>
              <span className="text-white/95 mt-0.5 block">{project.technicalSpecs.polycount}</span>
            </div>
            <div>
              <span className="text-white/45 block uppercase">Topology</span>
              <span className="text-white/95 mt-0.5 block">{project.technicalSpecs.topologyType}</span>
            </div>
            <div>
              <span className="text-white/45 block uppercase">Textures</span>
              <span className="text-white/95 mt-0.5 block">{project.technicalSpecs.textureResolution}</span>
            </div>
            <div>
              <span className="text-white/45 block uppercase">Year</span>
              <span className="text-white/95 mt-0.5 block">{project.year}</span>
            </div>
          </div>

          {project.materials.length > 0 && (
            <div className="pt-2 border-t border-white/10">
              <span className="text-[10px] text-white/45 uppercase block mb-1.5">Materials</span>
              <div className="flex flex-wrap gap-1.5">
                {project.materials.map((m, idx) => (
                  <span key={idx} className="px-2 py-0.5 text-[10px] bg-white/[0.06] border border-white/10 text-white/85">
                    {m}
                  </span>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              soundFX.playSelect();
              onRequestCommission(project);
            }}
            className="w-full mt-2 py-2.5 px-4 bg-[#fcfcfc] text-[#08080a] hover:bg-[#fe1e34] hover:text-white text-[10px] uppercase tracking-[0.16em] font-semibold transition-colors flex items-center justify-center gap-2"
          >
            <span>Commission Similar Work</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </aside>
      )}

      {/* BOTTOM MINIMAL INTERACTIVE NAVIGATION RAIL (Oscar Pico Centered 01 [ 02 ] 04 Counter + Frame Strip) */}
      <footer
        data-showcase-ui="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex flex-col items-center gap-3 px-5 sm:px-8 pb-5 sm:pb-7 font-mono text-[10px] uppercase tracking-[0.16em]"
      >
        {/* Interactive Frame Thumbnail Dots (transparent contain-fit so cutouts integrate cleanly with canvas) */}
        {totalSlides > 1 && !isPureView && (
          <div className="pointer-events-auto flex items-center gap-2 bg-transparent backdrop-blur-sm px-2.5 py-1.5 border border-white/12">
            {slides.map((s, idx) => {
              const isCur = idx === activeSlideIdx;
              return (
                <button
                  key={s.image}
                  type="button"
                  onClick={() => goToSlide(idx)}
                  aria-label={`View frame ${idx + 1}: ${s.frameLabel}`}
                  className={`relative w-10 h-6 sm:w-12 sm:h-7 overflow-hidden bg-transparent border transition-all duration-300 ${
                    isCur
                      ? 'border-[#f5e625] scale-105 opacity-100'
                      : 'border-white/15 opacity-60 hover:opacity-95'
                  }`}
                >
                  <img
                    src={toCloudinaryThumbnailUrl(s.image)}
                    alt={s.frameLabel}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain bg-transparent p-0.5"
                  />
                </button>
              );
            })}
          </div>
        )}

        {/* Bottom Row: Adjacent Work Links | Centered Oscar Pico Counter | View Controls */}
        <div className="w-full flex items-center justify-between gap-3">
          {/* Left: Switch to Previous / Next Project */}
          <div className="pointer-events-auto flex items-center gap-3 text-[#fcfcfc]/70">
            <button
              type="button"
              onClick={() => {
                soundFX.playNextStage();
                if (prevProject) onSelectProject(prevProject);
              }}
              aria-label="Previous project"
              className="inline-flex items-center gap-1 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3 h-3 text-[#fe1e34]" />
              <span className="hidden md:inline">PREV WORK</span>
            </button>
            <span className="hidden md:inline text-white/25">/</span>
            <button
              type="button"
              onClick={() => {
                soundFX.playNextStage();
                if (nextProject) onSelectProject(nextProject);
              }}
              aria-label="Next project"
              className="inline-flex items-center gap-1 hover:text-white transition-colors"
            >
              <span className="hidden md:inline">NEXT WORK</span>
              <ArrowRight className="w-3 h-3 text-[#fe1e34]" />
            </button>
          </div>

          {/* Center: Oscar Pico Minimal Counter 01 [ 02 ] 04 with Direct Frame Arrows */}
          <div className="pointer-events-auto flex items-center gap-3 sm:gap-4 text-[#fcfcfc]">
            <button
              type="button"
              disabled={totalSlides <= 1}
              onClick={() => stepSlide(-1)}
              aria-label="Previous image"
              className="p-1 text-white/65 hover:text-[#f5e625] transition-colors disabled:opacity-25 disabled:cursor-default disabled:hover:text-white/65"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>

            <div className="flex items-center gap-2 text-[11px] tracking-[0.18em] tabular-nums">
              <span className="text-white/45">01</span>
              <span className="px-2 py-0.5 border-x border-white/40 text-white font-semibold">
                {paddedCur}
              </span>
              <span className="text-white/45">{paddedTotal}</span>
            </div>

            <button
              type="button"
              disabled={totalSlides <= 1}
              onClick={() => stepSlide(1)}
              aria-label="Next image"
              className="p-1 text-white/65 hover:text-[#f5e625] transition-colors disabled:opacity-25 disabled:cursor-default disabled:hover:text-white/65"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Right: Pure View (Hide Text) Toggle */}
          <div className="pointer-events-auto flex items-center gap-3 text-[#fcfcfc]/75">
            <button
              type="button"
              onClick={() => {
                soundFX.playHover();
                setIsPureView((v) => !v);
              }}
              title={isPureView ? 'Show title overlay' : 'Hide text to inspect artwork'}
              aria-label={isPureView ? 'Show text overlay' : 'Hide text overlay'}
              className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
            >
              {isPureView ? <Eye className="w-3.5 h-3.5 text-[#f5e625]" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isPureView ? 'SHOW UI' : 'PURE VIEW'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>,
    document.body
  );
};
