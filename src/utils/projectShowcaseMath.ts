import { ProjectItem } from '../types.ts';

export interface ProjectSlide {
  index: number;
  image: string;
  frameLabel: string;
  headline: string;
  caption: string;
  metaRows: { label: string; value: string }[];
}

export interface GlitchSliceStyle {
  clipTop: number;
  clipBottom: number;
  offsetX: number;
  accent: 'yellow' | 'crimson' | 'white';
}

export const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));

/**
 * Smooth quartic in-out easing helper.
 */
export function easeInOutQuart(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2;
}

/**
 * Balanced cubic-blended bloom curve so the refractive crystal sphere expands
 * visibly across the full mid-transition window before flattening corner-to-corner.
 */
export function easePortalBloom(t: number): number {
  const x = clamp(t, 0, 1);
  const cubic = x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  return x * 0.35 + cubic * 0.65;
}

/**
 * Computes the expanding portal radius in aspect-normalized viewport coordinates.
 * Guarantees full corner-to-corner coverage at progress === 1 regardless of origin inside [0,1]^2.
 */
export function computePortalRadius(progress: number, aspect: number): number {
  const safeAspect = Math.max(aspect, 0.35);
  const maxDiag = Math.hypot(safeAspect, 1.0) * 1.18;
  return maxDiag * easePortalBloom(progress);
}

/**
 * Computes transition glitch intensity envelope: 0 at rest (0 or 1), peaking smoothly mid-transition.
 */
export function computeGlitchEnvelope(progress: number): number {
  const x = clamp(progress, 0, 1);
  if (x <= 0.01 || x >= 0.99) return 0;
  return Math.pow(Math.sin(x * Math.PI), 0.75);
}

/**
 * Extracts a concise, high-impact uppercase display headline from a full project title.
 */
export function formatShortProjectTitle(title: string): string {
  const primary = title.split(/[—–|]/)[0]?.trim() || title.trim();
  const cleaned = primary.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'STUDIO STUDY';
  return cleaned.toUpperCase();
}

/**
 * Trims a verbose summary down to a crisp Oscar Pico–style 1-sentence caption (~12-16 words max).
 */
export function trimMinimalCaption(text: string, maxWords = 15): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const words = cleaned.split(' ');
  if (words.length <= maxWords) return cleaned;
  return `${words.slice(0, maxWords).join(' ').replace(/[,;:\-]+$/, '')}.`;
}

/**
 * Derives a clean editorial frame label from an asset path filename.
 * Example: "/portfolio_assets/PRJ-01.../PRJ-01b_Macro_Hinge.jpg" -> "MACRO HINGE"
 */
export function parseFrameLabelFromUrl(url: string, index: number): string {
  const filename = url.split('/').pop()?.split('?')[0] || '';
  const withoutExt = filename.replace(/\.[a-z0-9]+$/i, '');
  // Strip common prefix tokens like PRJ-01b_, CH-02_View1_View_1___, etc.
  const stripped = withoutExt
    .replace(/^(?:PRJ|CH|IND|ARC|ANI|GAM|PRT|CST)[-_]?\d+[a-z]?[-_]*/i, '')
    .replace(/^View\s*\d+[-_\s]*/gi, '')
    .replace(/^View[_-]?\d+[-_\s]*/gi, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripped || /^hero$/i.test(stripped)) {
    return index === 0 ? 'HERO FRAME' : `STUDY 0${index + 1}`;
  }
  return stripped.toUpperCase().slice(0, 26);
}

/**
 * Builds deduplicated full-bleed showcase slides for every image in a project.
 */
export function buildProjectSlides(project: ProjectItem): ProjectSlide[] {
  const rawUrls = [project.heroImage, ...(project.galleryImages || [])].filter(Boolean);
  const uniqueUrls: string[] = [];
  const seen = new Set<string>();
  for (const url of rawUrls) {
    if (!seen.has(url)) {
      seen.add(url);
      uniqueUrls.push(url);
    }
  }

  const shortHeadline = formatShortProjectTitle(project.title);
  const minimalSummary = trimMinimalCaption(project.summary, 15);
  const shortPoly = project.technicalSpecs.polycount.split('(')[0].trim();

  return uniqueUrls.map((image, index) => {
    const frameLabel = parseFrameLabelFromUrl(image, index);
    const materialNote = project.materials[index % Math.max(project.materials.length, 1)] || project.categoryLabel;
    const deliverableNote =
      project.deliverables[index % Math.max(project.deliverables.length, 1)] || project.technicalSpecs.topologyType;

    const caption =
      index === 0
        ? minimalSummary
        : `${frameLabel.charAt(0) + frameLabel.slice(1).toLowerCase()} — ${materialNote}.`;

    return {
      index,
      image,
      frameLabel,
      headline: index === 0 ? shortHeadline : `${shortHeadline}`,
      caption,
      metaRows: [
        { label: 'TYPE', value: project.categoryLabel.split('&')[0].trim().toUpperCase() },
        { label: 'CLIENT', value: project.client.toUpperCase() },
        {
          label: index === 0 ? 'MESH' : 'SPEC',
          value: (index === 0 ? shortPoly : deliverableNote).toUpperCase().slice(0, 24),
        },
      ],
    };
  });
}

/**
 * Wraps slide index forward or backward safely across any positive count.
 */
export function stepSlideIndex(current: number, delta: number, total: number): number {
  if (total <= 1) return 0;
  return (((current + delta) % total) + total) % total;
}

/**
 * Computes deterministic sliced horizontal glitch strips for the center title during portal transitions.
 */
export function computeGlitchSlices(stepTick: number, intensity: number): GlitchSliceStyle[] {
  const amp = clamp(intensity, 0, 1);
  if (amp <= 0.02) return [];

  const hash = (n: number) => {
    const s = Math.sin(n * 127.1 + stepTick * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  const bands = [
    { top: 0, bottom: 64 },
    { top: 34, bottom: 30 },
    { top: 68, bottom: 0 },
  ];

  return bands.map((b, i) => {
    const dir = hash(i + 1) > 0.5 ? 1 : -1;
    const offsetX = Math.round(dir * (6 + hash(i + 11) * 28) * amp);
    const accent: GlitchSliceStyle['accent'] =
      i === 1 ? 'yellow' : hash(i + 23) > 0.55 ? 'yellow' : 'crimson';
    return {
      clipTop: b.top,
      clipBottom: b.bottom,
      offsetX,
      accent,
    };
  });
}

export interface ShowcaseImagePlacement {
  scaleX: number;
  scaleY: number;
  /** Image box center in WebGL UV space (0..1 left-to-right, 0..1 bottom-to-top) */
  centerX: number;
  centerY: number;
  /** Rendered image bounds in normalized viewport UV space (0..1) */
  bounds: { left: number; right: number; bottom: number; top: number };
}

/**
 * Computes exact uncropped contain-fit shader scale & UV center so project images always fit
 * completely inside the viewport with zero cropping and stay clear of the left-side title/sub-text
 * and top/bottom HUD chrome (and expand centered when Pure View hides text).
 */
export function computeShowcaseImagePlacement(
  texAspect: number,
  viewWidth: number,
  viewHeight: number,
  pureView = false
): ShowcaseImagePlacement {
  const safeTexAspect = Math.max(texAspect || 1, 0.2);
  const W = Math.max(viewWidth || 1440, 1);
  const H = Math.max(viewHeight || 900, 1);
  const viewAspect = W / H;
  const isMobile = W < 768;

  // Define safe normalized box (in WebGL bottom-up UV coordinates) where the uncropped image lives
  let boxLeft: number;
  let boxRight: number;
  let boxBottom: number;
  let boxTop: number;

  if (pureView) {
    boxLeft = isMobile ? 0.05 : 0.07;
    boxRight = isMobile ? 0.95 : 0.93;
    boxBottom = isMobile ? 0.14 : 0.13;
    boxTop = isMobile ? 0.90 : 0.91;
  } else if (isMobile) {
    // Mobile: full-width uncropped image in upper-middle frame, leaving lower-left strictly for title + sub-text
    boxLeft = 0.06;
    boxRight = 0.94;
    boxBottom = 0.36;
    boxTop = 0.89;
  } else {
    // Desktop: clean editorial split — left 28% reserved for project title + sub-text, right 66% for uncropped artwork
    boxLeft = 0.29;
    boxRight = 0.94;
    boxBottom = 0.16;
    boxTop = 0.88;
  }

  const boxW = boxRight - boxLeft;
  const boxH = boxTop - boxBottom;
  const boxCenterX = (boxLeft + boxRight) * 0.5;
  const boxCenterY = (boxBottom + boxTop) * 0.5;
  const boxPixelAspect = (boxW * W) / (boxH * H);

  // Contain-fit inside [boxW x boxH] preserving exact image aspect ratio
  let imgW: number;
  let imgH: number;
  if (safeTexAspect > boxPixelAspect) {
    imgW = boxW;
    imgH = (boxW * viewAspect) / safeTexAspect;
  } else {
    imgH = boxH;
    imgW = (boxH * safeTexAspect) / viewAspect;
  }

  return {
    scaleX: 1 / Math.max(imgW, 0.001),
    scaleY: 1 / Math.max(imgH, 0.001),
    centerX: boxCenterX,
    centerY: boxCenterY,
    bounds: {
      left: boxCenterX - imgW * 0.5,
      right: boxCenterX + imgW * 0.5,
      bottom: boxCenterY - imgH * 0.5,
      top: boxCenterY + imgH * 0.5,
    },
  };
}

