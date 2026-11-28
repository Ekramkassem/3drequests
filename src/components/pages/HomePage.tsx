import React, { useState, useRef, useEffect, useMemo } from 'react';
import { PageType, PortfolioCategory, ProjectItem } from '../../types.ts';
import {
  ArrowUpRight,
  ArrowDown,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  Flame,
  Tag,
  Layers,
} from 'lucide-react';
import {
  motion,
  useScroll,
  useTransform,
  useSpring,
  useReducedMotion,
} from 'framer-motion';
import { PrecisionManifestoSection } from '../PrecisionManifestoSection.tsx';
import { PinnedDisciplinesDeck } from '../PinnedDisciplinesDeck.tsx';
import { EmblematicaIntegratedSections } from '../EmblematicaIntegratedSections.tsx';
import { usePortfolioCms } from '../../context/PortfolioCmsContext.tsx';
import { resolveCrmSectorHeroImage } from '../../utils/portfolioCmsMath.ts';

interface HomePageProps {
  onNavigate: (page: PageType) => void;
  onOpenPortfolioSector?: (sectorId: PortfolioCategory) => void;
  onRequestClick: (preselectedType?: string, preselectedBudget?: string) => void;
  onSelectProject: (project: ProjectItem) => void;
  on3dReady?: () => void;
  heroActive?: boolean;
}

const MARQUEE_ITEMS = [
  'BLACK FRIDAY SPECIAL · 60% OFF ($100)',
  'STARTS AT $100 FLAT PRICING',
  '100% WATERTIGHT 3D PRINT READY',
  'NO CAD SOFTWARE REQUIRED',
  'FREE 2-ROUND REVISION GUARANTEE',
  'MANIFOLD STL & HIGH-RES STEP',
  'PHOTOREALISTIC 4K KEY VISUALS',
  'FULL IP & COMMERCIAL RIGHTS TRANSFERRED',
];

const HERO_LINE_1 = 'BRING ANY 3D IDEA';
const HERO_LINE_2 = 'from sketch';
const HERO_LINE_3 = 'TO PRODUCTION READY';
const HERO_TOTAL_CHARS = HERO_LINE_1.length + HERO_LINE_2.length + HERO_LINE_3.length;

const HERO_PARAGRAPH_WORDS =
  'Turn rough concept sketches, reference photos, or product ideas into watertight 3D print STLs, custom sculpted characters, and photorealistic renders. Zero CAD software or 3D modeling experience required.'.split(
    ' '
  );

export const HomePage: React.FC<HomePageProps> = ({
  onNavigate,
  onOpenPortfolioSector,
  onRequestClick,
  on3dReady,
  heroActive = true,
}) => {
  const [, setCurrentScrollProgress] = useState<number>(0);

  const shouldReduceMotion = useReducedMotion();
  const { publishedSectors, publishedProjects, isLoadingPortfolio } = usePortfolioCms();

  const characterSectorHeroImg = useMemo(
    () =>
      resolveCrmSectorHeroImage(
        publishedSectors,
        publishedProjects,
        ['character'],
        '',
        1
      ),
    [publishedSectors, publishedProjects]
  );

  const sculptingSectorHeroImg = useMemo(
    () =>
      resolveCrmSectorHeroImage(
        publishedSectors,
        publishedProjects,
        ['sculpt', '3dprint', 'prototyping'],
        '',
        4,
        ['character']
      ),
    [publishedSectors, publishedProjects]
  );

  // Notify parent that assets are ready
  useEffect(() => {
    on3dReady?.();
  }, [on3dReady]);

  const heroRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 90,
    damping: 24,
    restDelta: 0.001,
  });

  useEffect(() => {
    return smoothProgress.on('change', (latest) => {
      setCurrentScrollProgress(shouldReduceMotion ? 0 : latest);
    });
  }, [smoothProgress, shouldReduceMotion]);

  // Layered Parallax Transformations (Stratum 0: Glow, Stratum 1: Headline)
  const heroTextY = useTransform(smoothProgress, [0, 1], shouldReduceMotion ? [0, 0] : [0, -65]);
  const heroTextOpacity = useTransform(smoothProgress, [0, 0.75, 1], shouldReduceMotion ? [1, 1, 1] : [1, 0.45, 0.08]);
  const bgGlowY = useTransform(smoothProgress, [0, 1], shouldReduceMotion ? ['0%', '0%'] : ['0%', '35%']);
  const bgGlowOpacity = useTransform(smoothProgress, [0, 0.8, 1], shouldReduceMotion ? [1, 1, 1] : [1, 0.6, 0.15]);

  // Sequential typing animation across all 3 hero headline segments (waits until splash finishes)
  const [typedChars, setTypedChars] = useState<number>(() =>
    shouldReduceMotion ? HERO_TOTAL_CHARS : 0
  );

  useEffect(() => {
    if (shouldReduceMotion) {
      setTypedChars(HERO_TOTAL_CHARS);
      return;
    }
    if (!heroActive) return;

    setTypedChars(0);
    let intervalId: number | undefined;
    const startTimer = window.setTimeout(() => {
      intervalId = window.setInterval(() => {
        setTypedChars((prev) => {
          if (prev >= HERO_TOTAL_CHARS) {
            if (intervalId) window.clearInterval(intervalId);
            return HERO_TOTAL_CHARS;
          }
          return prev + 1;
        });
      }, 32);
    }, 140);

    return () => {
      window.clearTimeout(startTimer);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [shouldReduceMotion, heroActive]);

  const typedLine1 = HERO_LINE_1.slice(0, Math.min(typedChars, HERO_LINE_1.length));
  const typedLine2 = HERO_LINE_2.slice(
    0,
    Math.max(0, Math.min(typedChars - HERO_LINE_1.length, HERO_LINE_2.length))
  );
  const typedLine3 = HERO_LINE_3.slice(
    0,
    Math.max(0, Math.min(typedChars - HERO_LINE_1.length - HERO_LINE_2.length, HERO_LINE_3.length))
  );
  const isTypingLine1 = typedChars < HERO_LINE_1.length;
  const isTypingLine2 =
    typedChars >= HERO_LINE_1.length && typedChars < HERO_LINE_1.length + HERO_LINE_2.length;
  const isTypingLine3 =
    typedChars >= HERO_LINE_1.length + HERO_LINE_2.length && typedChars < HERO_TOTAL_CHARS;
  const isTypingDone = typedChars >= HERO_TOTAL_CHARS;

  // Zero-rerender pointer tracking for both crimson Slide 9 Glow CTA buttons
  const bfSpotRef = useRef<HTMLSpanElement>(null);
  const reqSpotRef = useRef<HTMLSpanElement>(null);

  const handleGlowPointerMove = (
    e: React.MouseEvent<HTMLButtonElement>,
    spotRef: React.RefObject<HTMLSpanElement | null>
  ) => {
    const spot = spotRef.current;
    if (!spot) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(8, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(12, Math.min(88, ((e.clientY - rect.top) / rect.height) * 100));
    spot.style.left = `${x}%`;
    spot.style.top = `${y}%`;
  };

  const handleGlowPointerLeave = (spotRef: React.RefObject<HTMLSpanElement | null>) => {
    const spot = spotRef.current;
    if (!spot) return;
    spot.style.left = '50%';
    spot.style.top = '50%';
  };

  const showHeroButtons = isTypingDone || Boolean(shouldReduceMotion);

  return (
    <div className="space-y-28 md:space-y-36 pb-28">
      {/* ---------------- 01 — HERO: CINEMATIC OPENING EXPERIENCE ---------------- */}
      <section
        ref={heroRef}
        className="relative min-h-[90vh] flex flex-col justify-between pt-20 sm:pt-24 overflow-hidden"
      >
        {/* Ambient Atmospheric Caustic Glow (Arterial Red & Warm Light Sweep) */}
        <motion.div
          style={{ y: bgGlowY, opacity: bgGlowOpacity }}
          className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 w-[1100px] h-[750px] bg-[radial-gradient(circle_at_50%_45%,rgba(254,30,52,0.09)_0%,rgba(23,22,23,0.45)_45%,transparent_70%)] blur-3xl z-0"
        />

        <div className="relative z-10 max-w-7xl mx-auto px-6 sm:px-8 w-full flex-1 flex flex-col justify-between space-y-8">
          {/* Main Hero Header Presentation */}
          <div className="space-y-6 sm:space-y-8">
            {/* Studio Metadata Kicker with Arterial Red Dot */}
            <motion.div
              initial={{ opacity: 0, x: -15 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.6, delay: 0.1 }}
              className="flex items-center gap-2.5 text-[10px] font-mono tracking-[0.25em] text-[#b5b2b2] uppercase"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#fe1e34] animate-pulse" />
              <span>01 / BESPOKE 3D DESIGN &amp; DIGITAL SCULPTING</span>
              <span aria-hidden="true" className="text-[#525252]">/</span>
              <span>FOR MAKERS, INVENTORS &amp; STUDIOS</span>
            </motion.div>

            {/* Compact, Ultra-Refined Headline with Staggered Kinetic Word Reveal & Metallic Sheen */}
            <motion.div
              style={{ y: heroTextY, opacity: heroTextOpacity }}
              className="space-y-2 select-none"
            >
              <div className="overflow-visible py-1">
                <motion.h1
                  initial={shouldReduceMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.75, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
                  className="relative font-display text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-extrabold text-[#fcfcfc] tracking-[-0.04em] leading-[1.04] uppercase drop-shadow-[0_4px_24px_rgba(0,0,0,0.95)]"
                >
                  {/* Invisible full-text spacer to prevent any layout jump while typing */}
                  <span aria-hidden="true" className="invisible pointer-events-none select-none block">
                    <span className="inline-block">{HERO_LINE_1}</span>
                    <br />
                    <span className="font-serif italic font-normal tracking-tight normal-case lowercase text-5xl sm:text-6xl md:text-7xl lg:text-[88px] pr-3">
                      {HERO_LINE_2}
                    </span>
                    <br />
                    <span className="block max-w-full whitespace-normal text-[27px] sm:text-[38px] md:text-[48px] lg:text-[60px] leading-[1.08] pt-1 pb-1">
                      {HERO_LINE_3}.
                    </span>
                  </span>

                  {/* Live typing overlay */}
                  <span className="absolute inset-0 block">
                    <span className="inline-block bg-gradient-to-r from-white via-[#f3efef] to-[#a3a3a3] bg-clip-text text-transparent">
                      {typedLine1}
                    </span>
                    {isTypingLine1 && (
                      <span
                        aria-hidden="true"
                        className="inline-block w-[3px] h-[0.78em] bg-[#fe1e34] ml-1 align-baseline animate-pulse"
                      />
                    )}
                    <br />
                    <span className="font-serif italic font-normal tracking-tight text-[#e5e5e5] normal-case lowercase text-5xl sm:text-6xl md:text-7xl lg:text-[88px] pr-3">
                      {typedLine2}
                    </span>
                    {isTypingLine2 && (
                      <span
                        aria-hidden="true"
                        className="inline-block w-[3px] h-[0.74em] bg-[#fe1e34] mr-1 align-baseline animate-pulse"
                      />
                    )}
                    <br />
                    <motion.span
                      initial={shouldReduceMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 14 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.7, delay: 0.28, ease: [0.16, 1, 0.3, 1] }}
                      className="block max-w-full whitespace-normal text-[#ff0000] text-[27px] sm:text-[38px] md:text-[48px] lg:text-[60px] leading-[1.08] pt-1 pb-1"
                    >
                      {typedLine3}
                      {isTypingLine3 && (
                        <span
                          aria-hidden="true"
                          className="inline-block w-[3px] h-[0.82em] bg-[#ff0000] ml-1 align-baseline animate-pulse"
                        />
                      )}
                      {isTypingDone && (
                        <span className="text-[#fe1e34] inline-block animate-pulse">.</span>
                      )}
                    </motion.span>
                  </span>
                </motion.h1>
              </div>

              {/* Sub-headline Kicker Badge */}
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.35 }}
                className="flex flex-wrap items-center gap-2 pt-1"
              >
                <span className="text-[10px] font-mono text-[#fe1e34] bg-[#fe1e34]/15 backdrop-blur-md border border-[#fe1e34]/35 shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)] px-3 py-1 rounded-full uppercase tracking-wider font-semibold">
                  ENTRY TIERS FROM $100
                </span>
                <span className="text-[10px] font-mono text-[#b5b2b2] uppercase tracking-wider">
                  · DIRECT SENIOR 3D ARTIST COLLABORATION
                </span>
              </motion.div>
            </motion.div>

            {/* Asymmetrical Information & Action Strata */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-8 pt-5 items-end border-t border-white/12">
              {/* Left Column: Narrative Statement & CTAs */}
              <div className="lg:col-span-8 space-y-6">
                <p
                  className="relative overflow-hidden text-[#d4d2d2] font-mono font-bold text-[18px] max-w-2xl leading-relaxed drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)]"
                  style={{ perspective: '700px' }}
                >
                  {isTypingDone && !shouldReduceMotion && (
                    <span
                      aria-hidden="true"
                      className="hero-para-scanline pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-[#fe1e34]/35 to-transparent skew-x-[-18deg] blur-sm"
                    />
                  )}
                  {HERO_PARAGRAPH_WORDS.map((word, wIdx) => (
                    <motion.span
                      key={`${word}-${wIdx}`}
                      initial={
                        shouldReduceMotion
                          ? { opacity: 1, y: 0, rotateX: 0, scale: 1, filter: 'blur(0px)' }
                          : { opacity: 0, y: 20, rotateX: 42, scale: 0.92, filter: 'blur(8px)' }
                      }
                      animate={
                        isTypingDone || shouldReduceMotion
                          ? { opacity: 1, y: 0, rotateX: 0, scale: 1, filter: 'blur(0px)' }
                          : { opacity: 0, y: 20, rotateX: 42, scale: 0.92, filter: 'blur(8px)' }
                      }
                      transition={{
                        duration: 0.55,
                        delay: isTypingDone ? wIdx * 0.026 : 0,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      className="inline-block mr-[0.34em] origin-bottom"
                    >
                      {word}
                    </motion.span>
                  ))}
                </p>

                {/* CTA Trio: Collapsed-Point Bloom Intro -> Gentle Float (single row on desktop) */}
                <div className="flex flex-wrap lg:flex-nowrap items-center gap-3 xl:gap-3.5">
                  <button
                    type="button"
                    data-testid="home-hero-black-friday-btn"
                    onClick={() => onNavigate('black-friday')}
                    onMouseLeave={() => handleGlowPointerLeave(bfSpotRef)}
                    onMouseMove={(e) => handleGlowPointerMove(e, bfSpotRef)}
                    className={`group slide-9-glow-btn hero-cta-interactive relative inline-flex items-center justify-center gap-2 px-5 xl:px-6 py-3.5 text-[13px] xl:text-sm font-sans font-semibold tracking-[0.02em] whitespace-nowrap shrink-0 text-white rounded-[16px] overflow-visible cursor-pointer ${
                      showHeroButtons ? 'hero-btn-form-0' : 'opacity-0 pointer-events-none'
                    }`}
                  >
                    {/* Outer Slide-9 ambient radial crimson-magenta glow halo */}
                    <span
                      aria-hidden="true"
                      className="slide-9-glow-halo pointer-events-none absolute -inset-x-8 -inset-y-6 -z-10 opacity-75"
                    />

                    {/* Clipped luminous crimson-red surface with animated liquid red/rose/magenta orbs */}
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-0 rounded-[16px] overflow-hidden bg-[linear-gradient(135deg,#ff293f_0%,#d90d2d_52%,#9e0728_100%)] ${
                        showHeroButtons ? 'hero-btn-clip-0' : ''
                      }`}
                    >
                      <span
                        className="slide-9-blob-a absolute -left-[10%] -top-[35%] w-[68%] h-[175%] rounded-full blur-[15px] opacity-95"
                        style={{
                          background:
                            'radial-gradient(circle, #ff0a22 0%, #ff3b2f 48%, transparent 74%)',
                        }}
                      />
                      <span
                        className="slide-9-blob-b absolute left-[18%] -top-[38%] w-[64%] h-[180%] rounded-full blur-[15px] opacity-95"
                        style={{
                          background:
                            'radial-gradient(circle, #ff1668 0%, #c80f8a 52%, transparent 74%)',
                        }}
                      />
                      <span
                        className="slide-9-blob-c absolute right-[-6%] -top-[30%] w-[58%] h-[168%] rounded-full blur-[16px] opacity-95"
                        style={{
                          background:
                            'radial-gradient(circle, #ff2a55 0%, #b50f82 54%, transparent 74%)',
                        }}
                      />
                      <span
                        ref={bfSpotRef}
                        className="absolute left-1/2 top-1/2 w-32 h-32 -translate-x-1/2 -translate-y-1/2 rounded-full blur-[18px] opacity-55 scale-90 group-hover:opacity-100 group-hover:scale-125 transition-all duration-300 ease-out"
                        style={{
                          background:
                            'radial-gradient(circle, rgba(255,68,88,0.98) 0%, rgba(254,30,52,0.85) 45%, rgba(200,15,130,0.48) 75%, transparent 100%)',
                        }}
                      />
                      <span
                        className="absolute inset-0 rounded-[16px]"
                        style={{
                          boxShadow:
                            'inset 0 0 18px 3px rgba(255, 62, 78, 0.75), inset 0 1px 2px rgba(255, 224, 228, 0.58)',
                        }}
                      />
                    </span>

                    <span
                      className={`relative z-10 inline-flex items-center gap-2 text-white drop-shadow-[0_1px_10px_rgba(0,0,0,0.42)] ${
                        showHeroButtons ? 'hero-btn-label-0' : 'opacity-0'
                      }`}
                    >
                      <Flame className="w-4 h-4 text-white shrink-0" />
                      <span>Black Friday · 60% OFF</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRequestClick()}
                    onMouseLeave={() => handleGlowPointerLeave(reqSpotRef)}
                    onMouseMove={(e) => handleGlowPointerMove(e, reqSpotRef)}
                    className={`group slide-9-glow-btn hero-cta-interactive relative inline-flex items-center justify-center gap-2 px-5 xl:px-6 py-3.5 text-[13px] xl:text-sm font-sans font-semibold tracking-[0.02em] whitespace-nowrap shrink-0 text-white rounded-[16px] overflow-visible cursor-pointer ${
                      showHeroButtons ? 'hero-btn-form-1' : 'opacity-0 pointer-events-none'
                    }`}
                  >
                    {/* Outer Slide-9 ambient radial crimson-magenta glow halo */}
                    <span
                      aria-hidden="true"
                      className="slide-9-glow-halo pointer-events-none absolute -inset-x-8 -inset-y-6 -z-10 opacity-75"
                    />

                    {/* Clipped luminous crimson-red surface with animated liquid red/rose/magenta orbs */}
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-0 rounded-[16px] overflow-hidden bg-[linear-gradient(135deg,#ff293f_0%,#d90d2d_52%,#9e0728_100%)] ${
                        showHeroButtons ? 'hero-btn-clip-1' : ''
                      }`}
                    >
                      <span
                        className="slide-9-blob-a absolute -left-[10%] -top-[35%] w-[68%] h-[175%] rounded-full blur-[15px] opacity-95"
                        style={{
                          background:
                            'radial-gradient(circle, #ff0a22 0%, #ff3b2f 48%, transparent 74%)',
                        }}
                      />
                      <span
                        className="slide-9-blob-b absolute left-[18%] -top-[38%] w-[64%] h-[180%] rounded-full blur-[15px] opacity-95"
                        style={{
                          background:
                            'radial-gradient(circle, #ff1668 0%, #c80f8a 52%, transparent 74%)',
                        }}
                      />
                      <span
                        className="slide-9-blob-c absolute right-[-6%] -top-[30%] w-[58%] h-[168%] rounded-full blur-[16px] opacity-95"
                        style={{
                          background:
                            'radial-gradient(circle, #ff2a55 0%, #b50f82 54%, transparent 74%)',
                        }}
                      />
                      <span
                        ref={reqSpotRef}
                        className="absolute left-1/2 top-1/2 w-32 h-32 -translate-x-1/2 -translate-y-1/2 rounded-full blur-[18px] opacity-55 scale-90 group-hover:opacity-100 group-hover:scale-125 transition-all duration-300 ease-out"
                        style={{
                          background:
                            'radial-gradient(circle, rgba(255,68,88,0.98) 0%, rgba(254,30,52,0.85) 45%, rgba(200,15,130,0.48) 75%, transparent 100%)',
                        }}
                      />
                      <span
                        className="absolute inset-0 rounded-[16px]"
                        style={{
                          boxShadow:
                            'inset 0 0 18px 3px rgba(255, 62, 78, 0.75), inset 0 1px 2px rgba(255, 224, 228, 0.58)',
                        }}
                      />
                    </span>

                    <span
                      className={`relative z-10 inline-flex items-center gap-2 text-white drop-shadow-[0_1px_10px_rgba(0,0,0,0.42)] ${
                        showHeroButtons ? 'hero-btn-label-1' : 'opacity-0'
                      }`}
                    >
                      <span>Start Your 3D Request</span>
                      <ArrowUpRight className="w-4 h-4 text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform duration-300" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate('portfolio')}
                    className={`group relative glass-button explore-portfolio-glow-btn hero-cta-interactive inline-flex items-center justify-center gap-2 px-5 xl:px-6 py-3.5 text-[11px] font-mono uppercase tracking-[0.16em] whitespace-nowrap shrink-0 text-[#e5e5e5] hover:text-white rounded-[16px] overflow-hidden cursor-pointer ${
                      showHeroButtons
                        ? 'hero-btn-form-2-clipped'
                        : 'opacity-0 pointer-events-none'
                    }`}
                  >
                    {/* Luminous radial hover glow layer inside Explore Portfolio */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300 bg-[radial-gradient(circle_at_50%_50%,rgba(254,30,52,0.34)_0%,rgba(34,211,238,0.22)_58%,transparent_100%)]"
                    />
                    {!shouldReduceMotion && (
                      <motion.span
                        aria-hidden="true"
                        initial={{ x: '-140%', opacity: 0 }}
                        animate={
                          isTypingDone
                            ? { x: ['-140%', '240%'], opacity: [0.95, 0] }
                            : { x: '-140%', opacity: 0 }
                        }
                        transition={{
                          duration: 1.4,
                          delay: isTypingDone ? 0.8 : 0,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-[#22d3ee]/55 to-transparent skew-x-12"
                      />
                    )}
                    <span
                      className={`relative z-10 inline-flex items-center gap-2 ${
                        showHeroButtons ? 'hero-btn-label-2' : 'opacity-0'
                      }`}
                    >
                      <span>Explore Portfolio</span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#d4d2d2] group-hover:text-[#fe1e34] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform duration-300" />
                    </span>
                  </button>
                </div>

                {/* Trust Badges Bar */}
                <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-[#b5b2b2]">
                  <span className="flex items-center gap-1.5 text-[#fcfcfc]">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#fe1e34]" />
                    <span>Fixed Scope &amp; Price</span>
                  </span>
                  <span aria-hidden="true" className="text-[#525252]">·</span>
                  <span className="flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#d4d2d2]" />
                    <span>Clean Sub-D &amp; NURBS Topology</span>
                  </span>
                  <span aria-hidden="true" className="text-[#525252]">·</span>
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#d4d2d2]" />
                    <span>100% Watertight Print Guarantee</span>
                  </span>
                </div>
              </div>

              {/* Right Column: Studio Commercial Trust Quad Plate */}
              <div className="lg:col-span-4 grid grid-cols-2 gap-3.5">
                <div className="p-4 rounded-[14px] glass-panel glass-panel-hover space-y-1 transition-all duration-300">
                  <span className="text-[10px] font-mono text-[#fe1e34] uppercase tracking-wider block font-semibold">ENTRY TIER</span>
                  <span className="font-display text-lg font-bold text-[#fcfcfc] block">From $100</span>
                  <span className="text-[11px] text-[#d4d2d2] block font-light">Makers &amp; Collectibles</span>
                </div>

                <div className="p-4 rounded-[14px] glass-panel glass-panel-hover space-y-1 transition-all duration-300">
                  <span className="text-[10px] font-mono text-[#fe1e34] uppercase tracking-wider block font-semibold">TOPOLOGY</span>
                  <span className="font-display text-lg font-bold text-[#fcfcfc] block">Manifold Master</span>
                  <span className="text-[11px] text-[#d4d2d2] block font-light">Print &amp; Engine Ready</span>
                </div>

                <div className="p-4 rounded-[14px] glass-panel glass-panel-hover space-y-1 transition-all duration-300">
                  <span className="text-[10px] font-mono text-[#fe1e34] uppercase tracking-wider block font-semibold">REVISIONS</span>
                  <span className="font-display text-lg font-bold text-[#fcfcfc] block">2 Rounds Free</span>
                  <span className="text-[11px] text-[#d4d2d2] block font-light">Direct Modeler Collaboration</span>
                </div>

                <div className="p-4 rounded-[14px] glass-panel glass-panel-hover space-y-1 transition-all duration-300">
                  <span className="text-[10px] font-mono text-[#fe1e34] uppercase tracking-wider block font-semibold">OWNERSHIP</span>
                  <span className="font-display text-lg font-bold text-[#fcfcfc] block">100% IP Yours</span>
                  <span className="text-[11px] text-[#d4d2d2] block font-light">Commercial Rights Included</span>
                </div>
              </div>
            </div>

            {/* Disciplines Bar with Clean Unboxed Separators */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.8, delay: 0.55 }}
              className="pt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-[10px] font-mono text-[#737373]"
            >
              <span className="text-[#fcfcfc] font-semibold">WHAT WE BUILD:</span>
              <span className="hover:text-[#d4d2d2] transition-colors">3D Print Ready STLs</span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span className="hover:text-[#d4d2d2] transition-colors">Physical Product CAD</span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span className="hover:text-[#d4d2d2] transition-colors">Character Sculpting</span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span className="hover:text-[#d4d2d2] transition-colors">Photorealistic Visuals</span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span className="hover:text-[#d4d2d2] transition-colors">Interactive 3D Web</span>
            </motion.div>
          </div>

          {/* Bottom Technical Status & Indicator */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.8, delay: 0.6 }}
            className="pt-8 pb-4 flex items-center justify-between text-[10px] font-mono text-[#737373] border-t border-white/12"
          >
            <span className="uppercase tracking-[0.2em] text-[#d4d2d2]">
              ACCEPTING COMMISSIONS — LIMITED PRODUCTION SLOTS OPEN
            </span>
            <button
              type="button"
              onClick={() => {
                document.getElementById('black-friday-home-spotlight')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="flex items-center gap-2 text-[#b5b2b2] hover:text-[#fcfcfc] transition-colors cursor-pointer"
            >
              <span className="hidden sm:inline">EXPLORE BLACK FRIDAY OFFER &amp; DISCIPLINES</span>
              <ArrowDown className="w-3.5 h-3.5 text-[#fe1e34] animate-bounce" />
            </button>
          </motion.div>
        </div>
      </section>

      {/* ---------------- CONTINUOUS KINETIC MARQUEE TICKER ---------------- */}
      <div className="relative w-full overflow-hidden border-y border-white/10 py-4 bg-white/[0.015] backdrop-blur-lg shadow-[inset_0_1px_1px_rgba(255,255,255,0.1),0_10px_28px_rgba(0,0,0,0.3)] select-none">
        <motion.div
          animate={{ x: ['0%', '-50%'] }}
          transition={{ ease: 'linear', duration: 24, repeat: Infinity }}
          className="flex whitespace-nowrap items-center text-[10px] font-mono uppercase tracking-[0.25em] text-[#fcfcfc]"
        >
          {[...MARQUEE_ITEMS, ...MARQUEE_ITEMS].map((item, idx) => (
            <div key={idx} className="flex items-center gap-6 px-6">
              <span>{item}</span>
              <span className="w-1.5 h-1.5 rounded-full bg-[#fe1e34] shadow-[0_0_8px_#fe1e34]" />
            </div>
          ))}
        </motion.div>
      </div>

      {/* ---------------- BLACK FRIDAY 60% OFF ($100) FEATURED SHOWCASE BANNER & BIG CTA ---------------- */}
      <section id="black-friday-home-spotlight" className="max-w-7xl mx-auto px-6 sm:px-8 scroll-mt-24">
        <motion.div
          initial={{ opacity: 0, y: 35 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-50px' }}
          transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
          className="relative rounded-[26px] overflow-hidden bg-[#0c0b12]/80 bg-gradient-to-br from-[#fe1e34]/18 via-[#0e0d16]/85 to-[#22d3ee]/14 backdrop-blur-2xl border border-white/20 p-6 sm:p-10 lg:p-12 shadow-[0_32px_100px_rgba(0,0,0,0.7),inset_0_1px_1px_rgba(255,255,255,0.28)]"
        >
          {/* Neon Left Crimson & Right Cyan Specular Accent Bars */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-6 left-0 w-[3px] bg-gradient-to-b from-transparent via-[#fe1e34] to-transparent shadow-[0_0_24px_rgba(254,30,52,1)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-6 right-0 w-[3px] bg-gradient-to-b from-transparent via-[#22d3ee] to-transparent shadow-[0_0_24px_rgba(34,211,238,0.95)]"
          />

          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* Left 7 Columns: Catchy Offer Headline, Value Proposition & Big Animated Button */}
            <div className="lg:col-span-7 space-y-5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#fe1e34] text-white text-[10px] font-mono font-extrabold uppercase tracking-[0.18em] shadow-[0_0_20px_rgba(254,30,52,0.65)]">
                  <Flame className="w-3.5 h-3.5" />
                  <span>BLACK FRIDAY EVENT · 60% OFF</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#22d3ee]/15 border border-[#22d3ee]/50 text-[#22d3ee] text-[10px] font-mono font-bold uppercase tracking-[0.15em]">
                  <Tag className="w-3 h-3" />
                  <span>CODE: BF60 · ONLY 2 OF 5 SLOTS LEFT</span>
                </span>
              </div>

              <h2 className="font-display text-3xl sm:text-5xl lg:text-6xl font-extrabold text-[#fcfcfc] tracking-[-0.04em] leading-[0.95] uppercase">
                COMMISSION YOUR CUSTOM{' '}
                <span className="font-serif italic font-normal text-[#e5e5e5] normal-case lowercase">
                  3d character &amp; sculpt
                </span>{' '}
                FOR{' '}
                <span className="text-[#fe1e34] drop-shadow-[0_0_24px_rgba(254,30,52,0.7)]">
                  $100
                </span>{' '}
                <span className="text-[#7e7a8c] line-through text-2xl sm:text-4xl">$250</span>
              </h2>

              <p className="text-sm sm:text-base text-[#d4d2de] leading-relaxed font-light max-w-2xl">
                A rare opportunity to lock in a senior-level custom 3D character or collectible digital sculpture at <strong className="text-white font-semibold">60% off our standard $250 rate</strong>. Receive watertight <strong className="text-white font-semibold">.STL files ready for 3D printing</strong> or <strong className="text-white font-semibold">game-ready .FBX / .GLB assets</strong>, complete with 2 revision rounds and 100% commercial IP ownership.
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-4">
                <motion.button
                  whileHover={{ scale: 1.04, y: -2 }}
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  data-testid="home-spotlight-black-friday-btn"
                  onClick={() => onNavigate('black-friday')}
                  className="group relative inline-flex items-center gap-3 px-7 sm:px-9 py-4 rounded-[14px] bg-gradient-to-r from-[#fe1e34] via-[#ff2e44] to-[#e11d48] text-white font-display text-sm sm:text-base font-extrabold uppercase tracking-[0.06em] border border-white/35 shadow-[0_0_38px_rgba(254,30,52,0.75),0_0_18px_rgba(34,211,238,0.3)] hover:shadow-[0_0_54px_rgba(254,30,52,1)] transition-all cursor-pointer overflow-hidden"
                >
                  <motion.span
                    className="absolute inset-0 w-1/2 h-full bg-gradient-to-r from-transparent via-white/40 to-transparent skew-x-12 pointer-events-none"
                    animate={{ x: ['-150%', '300%'] }}
                    transition={{ duration: 2.0, repeat: Infinity, ease: 'easeInOut' }}
                  />
                  <Flame className="relative z-10 w-5 h-5 text-white shrink-0" />
                  <span className="relative z-10">Explore Black Friday $100 Offer</span>
                  <ArrowUpRight className="relative z-10 w-4 h-4 text-white group-hover:translate-x-1 group-hover:-translate-y-1 transition-transform shrink-0" />
                </motion.button>

                <span className="text-[11px] font-mono text-[#22d3ee] uppercase tracking-wider">
                  Ends November 30 · Instant PayPal Checkout
                </span>
              </div>
            </div>

            {/* Right 5 Columns: Visual Dual-Card Character & Sculpt Showcase Preview (Live CRM Sector Hero Images) */}
            <div className="lg:col-span-5 grid grid-cols-2 gap-3.5 sm:gap-4">
              <motion.div
                whileHover={{ y: -5, scale: 1.02 }}
                onClick={() => onNavigate('black-friday')}
                className="group relative rounded-[18px] overflow-hidden border border-white/20 bg-[#14121d] aspect-[4/5] shadow-2xl cursor-pointer"
              >
                {isLoadingPortfolio || !characterSectorHeroImg ? (
                  <div className="w-full h-full animate-pulse bg-gradient-to-br from-white/[0.1] via-white/[0.03] to-transparent" />
                ) : (
                  <img
                    src={characterSectorHeroImg}
                    alt="Custom 3D Character Design & Sculpting"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#fe1e34] text-white text-[9px] font-mono font-extrabold uppercase tracking-wider">
                  $100 · SAVE $150
                </div>
                <div className="absolute bottom-3.5 left-3.5 right-3.5">
                  <span className="text-[9px] font-mono uppercase tracking-widest text-[#22d3ee] block">
                    01 · CHARACTER DESIGN
                  </span>
                  <span className="font-display text-xs sm:text-sm font-bold text-white block mt-0.5">
                    Stylized &amp; Game-Ready 3D Characters
                  </span>
                </div>
              </motion.div>

              <motion.div
                whileHover={{ y: -5, scale: 1.02 }}
                onClick={() => onNavigate('black-friday')}
                className="group relative rounded-[18px] overflow-hidden border border-white/20 bg-[#14121d] aspect-[4/5] shadow-2xl cursor-pointer"
              >
                {isLoadingPortfolio || !sculptingSectorHeroImg ? (
                  <div className="w-full h-full animate-pulse bg-gradient-to-br from-white/[0.1] via-white/[0.03] to-transparent" />
                ) : (
                  <img
                    src={sculptingSectorHeroImg}
                    alt="High-Detail Collectible 3D Print Sculpting"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#22d3ee] text-[#041317] text-[9px] font-mono font-extrabold uppercase tracking-wider">
                  CODE: BF60
                </div>
                <div className="absolute bottom-3.5 left-3.5 right-3.5">
                  <span className="text-[9px] font-mono uppercase tracking-widest text-[#ff7b8a] block">
                    02 · 3D SCULPTING
                  </span>
                  <span className="font-display text-xs sm:text-sm font-bold text-white block mt-0.5">
                    Collectible Statues &amp; Watertight STLs
                  </span>
                </div>
              </motion.div>
            </div>
          </div>
        </motion.div>
      </section>

      {/* ---------------- PRECISION MANIFESTO: WORD-BY-WORD ILLUMINATION & EXPLODED RIG ---------------- */}
      <PrecisionManifestoSection
        onExploreDisciplines={() => {
          document.getElementById('disciplines-deck')?.scrollIntoView({ behavior: 'smooth' });
        }}
      />

      {/* ---------------- PINNED 8-CARD HORIZONTAL DISCIPLINES DECK ---------------- */}
      <PinnedDisciplinesDeck onRequestClick={onRequestClick} />

      {/* ---------------- EMBLEMATICA INTEGRATED SHOWCASE SECTIONS (20% OPACITY BG) ---------------- */}
      <EmblematicaIntegratedSections
        onNavigate={onNavigate}
        onOpenPortfolioSector={onOpenPortfolioSector}
        onRequestClick={onRequestClick}
      />

      {/* ---------------- 04 — THE STUDIO APPROACH: FAST 4-STEP DELIVERY (HIGH-CONTRAST LIGHT SHEET) ---------------- */}
      <section id="production-method" className="max-w-7xl mx-auto px-4 sm:px-6 scroll-mt-24">
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-60px' }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          className="bg-[#f3efef] text-[#080808] rounded-[24px] p-8 sm:p-14 md:p-16 border border-[#d4d2d2] shadow-[0_30px_80px_rgba(0,0,0,0.5)] space-y-12"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-[#d4d2d2]">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.25em] text-[#525252]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#fe1e34]" />
                <span>Section 04 — How We Deliver // Production Pipeline</span>
              </div>
              <h2 className="font-display text-3xl sm:text-5xl font-extrabold text-[#080808] tracking-[-0.04em]">
                Fast, Zero-BS Workflow<span className="text-[#fe1e34]">.</span>
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#525252] max-w-md font-light leading-relaxed">
              No endless discovery meetings or hidden milestone fees. A streamlined 4-step sprint from your initial idea to manufacturing-ready 3D files.
            </p>
          </div>

          {/* Emblematica-Inspired Editorial Method Statement with Animated Crimson Underlines */}
          <div className="p-6 sm:p-8 rounded-2xl bg-white border border-[#e5e2e2] shadow-sm space-y-4">
            <div className="text-[10px] font-mono uppercase tracking-[0.22em] text-[#fe1e34] font-semibold">
              METHODOLOGY // ZERO AMBIGUITY PIPELINE
            </div>
            <p className="font-display text-lg sm:text-2xl text-[#171617] leading-relaxed font-medium">
              Commissioning custom 3D work should never feel like a black box. When you submit a request—whether it is a rough pencil sketch, a CAD drawing, or a creative moodboard—we{' '}
              <span className="underline decoration-[#fe1e34] decoration-2 underline-offset-4 font-bold">
                lock the technical constraints
              </span>{' '}
              upfront and move through a{' '}
              <span className="underline decoration-[#fe1e34] decoration-2 underline-offset-4 font-bold">
                structured four-stage production pipeline
              </span>{' '}
              with clear visual checkpoints before delivering{' '}
              <span className="underline decoration-[#fe1e34] decoration-2 underline-offset-4 font-bold">
                final native files
              </span>
              .
            </p>
          </div>

          {/* 4 Connected Stages with Directional Horizontal Composition */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                number: '01',
                title: 'Send Any Sketch or Photo',
                description: 'Upload phone photos, napkin sketches, vector logos, or rough reference links. You don’t need any CAD software or technical files.',
                deliverableSummary: 'Clear Scope & Direct Artist Kickoff',
              },
              {
                number: '02',
                title: '3D Blockout & Sculpt Preview',
                description: 'Our senior artists build precision Sub-D quads, digital clay sculpts, and watertight manifold NURBS with interactive visual previews.',
                deliverableSummary: 'Interactive 3D Review Checkpoint',
              },
              {
                number: '03',
                title: 'Refining & Tolerancing',
                description: 'Test wall thicknesses, assembly snap-fits, and photorealistic lighting. Two complimentary revision rounds included with every tier.',
                deliverableSummary: '2 Complimentary Revision Rounds',
              },
              {
                number: '04',
                title: 'Production Files & Full IP',
                description: 'Receive production-grade STL, STEP, and 4K renders along with complete signed IP assignment. You own 100% of the commercial rights.',
                deliverableSummary: 'Watertight STL, STEP & Full Rights',
              },
            ].map((stage, idx) => (
              <motion.div
                key={stage.number}
                initial={{ opacity: 0, y: 25 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                whileHover={{ y: -6 }}
                transition={{ duration: 0.6, delay: idx * 0.12, ease: [0.16, 1, 0.3, 1] }}
                className="relative p-7 rounded-[16px] bg-white border border-[#e5e2e2] hover:border-[#fe1e34] shadow-sm hover:shadow-xl flex flex-col justify-between space-y-6 transition-all duration-300"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between border-b border-[#f3efef] pb-3">
                    <span className="font-display text-3xl font-extrabold text-[#fe1e34]">
                      {stage.number}
                    </span>
                    <span className="text-[10px] font-mono text-[#737373] uppercase tracking-widest">
                      Step 0{idx + 1}
                    </span>
                  </div>

                  <h3 className="font-display text-xl font-bold text-[#080808] tracking-tight">
                    {stage.title}
                  </h3>

                  <p className="text-xs text-[#525252] leading-relaxed font-light">
                    {stage.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#f3efef] text-[10px] font-mono text-[#171617] font-semibold tracking-wider">
                  {stage.deliverableSummary}
                </div>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </section>

      {/* ---------------- 05 — STUDIO MANIFESTO (TYPOGRAPHIC MOMENT) ---------------- */}
      <section className="max-w-7xl mx-auto px-6 sm:px-8 text-center py-12">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true, margin: '-60px' }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-4xl mx-auto space-y-4"
        >
          <div className="inline-flex items-center gap-2 text-[10px] font-mono tracking-[0.25em] text-[#b5b2b2] uppercase">
            <span className="w-1.5 h-1.5 rounded-full bg-[#fe1e34] animate-pulse" />
            <span>05 / THE 3D QUALITY STANDARD</span>
          </div>
          <h2 className="font-display text-4xl sm:text-6xl md:text-7xl font-extrabold text-[#fcfcfc] tracking-[-0.06em] leading-[0.95] uppercase">
            PRECISION WITHOUT CUTTING <br />
            <span className="font-serif italic font-normal text-[#d4d2d2] normal-case lowercase tracking-tight">
              a single geometric
            </span>{' '}
            CORNER<span className="text-[#fe1e34]">.</span>
          </h2>
          <p className="text-xs sm:text-sm font-mono text-[#737373] tracking-[0.18em] uppercase pt-2">
            WATERTIGHT 3D PRINTS · PRECISION PRODUCT CAD · BESPOKE CHARACTER SCULPTING
          </p>
        </motion.div>
      </section>

      {/* ---------------- 06 — FINAL HIGH-CONVERTING CTA SECTION ---------------- */}
      <section className="max-w-7xl mx-auto px-6 sm:px-8">
        <motion.div
          initial={{ opacity: 0, y: 35 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-60px' }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          className="relative rounded-[24px] overflow-hidden glass-panel p-10 sm:p-16 md:p-20 text-center space-y-8"
        >
          {/* Ambient radial glass glow */}
          <div
            className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[620px] h-[320px] bg-[radial-gradient(circle,rgba(254,30,52,0.18)_0%,transparent_70%)] blur-2xl"
            aria-hidden="true"
          />

          <div className="relative z-10 space-y-3 max-w-2xl mx-auto">
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#fe1e34]/15 backdrop-blur-md border border-[#fe1e34]/35 text-[#fe1e34] text-[10px] font-mono uppercase tracking-widest shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)]">
              <Sparkles className="w-3 h-3" />
              <span>LIMITED COMMISSION SLOTS THIS WEEK</span>
            </div>
            <h2 className="font-display text-4xl sm:text-5xl md:text-6xl font-extrabold text-[#fcfcfc] tracking-[-0.05em] leading-none uppercase">
              HAVE A 3D IDEA? <br />
              <span className="font-serif italic font-normal tracking-tight text-[#d4d2d2] normal-case lowercase text-5xl sm:text-6xl md:text-7xl">
                let&apos;s build it this week.
              </span>
            </h2>

            <p className="text-sm sm:text-base text-[#d4d2d2] font-light leading-relaxed">
              From individual 3D print prototypes to complete multi-part product launches. Transparent pricing starting at $100, two free revision rounds, and guaranteed watertight geometry.
            </p>
          </div>

          <div className="relative z-10 pt-2 flex flex-wrap items-center justify-center gap-4">
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={() => onRequestClick()}
              className="group glass-crimson inline-flex items-center gap-2.5 px-8 py-4 text-[11px] font-mono uppercase tracking-[0.18em] text-[#fcfcfc] rounded-[12px] transition-all duration-300 font-bold"
            >
              <span>Launch Your 3D Request</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
            </motion.button>

            <motion.button
              whileHover={{ x: 3 }}
              type="button"
              onClick={() => onNavigate('contact')}
              className="group glass-button inline-flex items-center gap-1.5 px-7 py-4 text-[11px] font-mono uppercase tracking-[0.18em] text-[#fcfcfc] rounded-[12px] transition-all"
            >
              <span>Direct Studio Inquiry</span>
              <span className="text-[#fe1e34] group-hover:translate-x-0.5 transition-transform">→</span>
            </motion.button>
          </div>
        </motion.div>
      </section>
    </div>
  );
};
