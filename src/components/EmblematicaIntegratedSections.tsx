import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  motion,
  AnimatePresence,
  useReducedMotion,
  useScroll,
  useSpring,
  useMotionValueEvent,
} from 'framer-motion';
import { PageType, PortfolioCategory } from '../types.ts';
import { usePortfolioCms } from '../context/PortfolioCmsContext.tsx';
import { resolveCrmSectorHeroImage } from '../utils/portfolioCmsMath.ts';
import {
  computeHeroParallaxSplit,
  computeWordIllumination,
  computeWhatWeDoBestStack,
} from '../utils/emblematicaScrollMath.ts';
import { soundFX } from '../utils/soundFX.ts';
import { ArrowUpRight, X, Check, Sparkles, RotateCcw, ArrowLeft, Layers } from 'lucide-react';
import { ImageAttachmentUploader } from './ui/ImageAttachmentUploader.tsx';

const DESIGNER_LOGO_IMAGE =
  'https://cdn.prod.website-files.com/673baf427ea09334b3368b57/673bb65c24264ec64360f41f_logo%20%D9%81%D9%82%D8%B4.png';
const DESIGNER_PORTRAIT_IMAGE =
  'https://cdn.prod.website-files.com/673baf427ea09334b3368b57/673c8e79dd12d3fdfcb13c2d_Untitled%20design%20(7)-p-800.png';
const DESIGNER_NAME = 'YOUSSEF SHARMA';
const DESIGNER_ROLE_LINE_1 = 'INDUSTRIAL';
const DESIGNER_ROLE_LINE_2 = 'DESIGNER';

interface EmblematicaIntegratedSectionsProps {
  onNavigate: (page: PageType) => void;
  onOpenPortfolioSector?: (sectorId: PortfolioCategory) => void;
  onRequestClick: (preselectedType?: string, preselectedBudget?: string) => void;
}

interface HeroCollageSlot {
  hoverBg: string;
  side: 'left' | 'right';
  depthFactor: number;
  baseRotate: number;
  desktopPosClass: string;
  floatAmpY: number;
  floatAmpX: number;
  floatRot: number;
  floatDuration: number;
  floatDelay: number;
  tooltipPlacement: 'top' | 'bottom';
  tooltipAlign: 'left' | 'center' | 'right';
}

// Balanced, non-overlapping desktop amphitheater constellation around center headline & bottom caption
const HERO_COLLAGE_SLOTS: HeroCollageSlot[] = [
  {
    hoverBg: 'rgba(29, 20, 23, 0.10)',
    side: 'left',
    depthFactor: 0.9,
    baseRotate: -5,
    desktopPosClass: 'md:left-[3%] md:top-[15%] md:w-[195px] lg:w-[230px] z-20',
    floatAmpY: 11,
    floatAmpX: 4,
    floatRot: 1.8,
    floatDuration: 5.4,
    floatDelay: 0.0,
    tooltipPlacement: 'bottom',
    tooltipAlign: 'left',
  },
  {
    hoverBg: 'rgba(41, 9, 14, 0.10)',
    side: 'left',
    depthFactor: 0.72,
    baseRotate: 3,
    desktopPosClass: 'md:left-[21%] md:top-[35%] md:w-[190px] lg:w-[225px] z-30',
    floatAmpY: 13,
    floatAmpX: -5,
    floatRot: -2.0,
    floatDuration: 6.1,
    floatDelay: 0.6,
    tooltipPlacement: 'top',
    tooltipAlign: 'center',
  },
  {
    hoverBg: 'rgba(25, 21, 34, 0.10)',
    side: 'left',
    depthFactor: 0.85,
    baseRotate: -4,
    desktopPosClass: 'md:left-[4%] md:bottom-[15%] md:w-[205px] lg:w-[240px] z-20',
    floatAmpY: 10,
    floatAmpX: 5,
    floatRot: 1.6,
    floatDuration: 5.8,
    floatDelay: 1.1,
    tooltipPlacement: 'top',
    tooltipAlign: 'left',
  },
  {
    hoverBg: 'rgba(19, 24, 34, 0.10)',
    side: 'left',
    depthFactor: 0.58,
    baseRotate: 4,
    desktopPosClass: 'md:left-[27%] md:bottom-[13%] md:w-[195px] lg:w-[230px] z-30',
    floatAmpY: 12,
    floatAmpX: -4,
    floatRot: -1.5,
    floatDuration: 6.5,
    floatDelay: 0.3,
    tooltipPlacement: 'top',
    tooltipAlign: 'center',
  },
  {
    hoverBg: 'rgba(31, 24, 18, 0.10)',
    side: 'right',
    depthFactor: 0.58,
    baseRotate: -4,
    desktopPosClass: 'md:right-[27%] md:bottom-[13%] md:w-[195px] lg:w-[230px] z-30',
    floatAmpY: 12,
    floatAmpX: 4,
    floatRot: 1.7,
    floatDuration: 6.3,
    floatDelay: 0.8,
    tooltipPlacement: 'top',
    tooltipAlign: 'center',
  },
  {
    hoverBg: 'rgba(24, 20, 30, 0.10)',
    side: 'right',
    depthFactor: 0.72,
    baseRotate: -3,
    desktopPosClass: 'md:right-[21%] md:top-[35%] md:w-[190px] lg:w-[225px] z-30',
    floatAmpY: 13,
    floatAmpX: 5,
    floatRot: 2.1,
    floatDuration: 5.6,
    floatDelay: 1.4,
    tooltipPlacement: 'top',
    tooltipAlign: 'center',
  },
  {
    hoverBg: 'rgba(43, 8, 14, 0.10)',
    side: 'right',
    depthFactor: 0.9,
    baseRotate: 5,
    desktopPosClass: 'md:right-[3%] md:top-[15%] md:w-[195px] lg:w-[230px] z-20',
    floatAmpY: 11,
    floatAmpX: -4,
    floatRot: -1.8,
    floatDuration: 5.2,
    floatDelay: 0.4,
    tooltipPlacement: 'bottom',
    tooltipAlign: 'right',
  },
  {
    hoverBg: 'rgba(18, 28, 36, 0.10)',
    side: 'right',
    depthFactor: 0.85,
    baseRotate: 4,
    desktopPosClass: 'md:right-[4%] md:bottom-[15%] md:w-[205px] lg:w-[240px] z-20',
    floatAmpY: 10,
    floatAmpX: -5,
    floatRot: -1.6,
    floatDuration: 6.0,
    floatDelay: 1.0,
    tooltipPlacement: 'top',
    tooltipAlign: 'right',
  },
];

interface WhatWeDoCardData {
  num: string;
  category: string;
  title: string;
  description: string;
  specs: string;
  startingPrice: string;
  bgColor: string;
  textColor: string;
  mutedColor: string;
  borderColor: string;
  badgeBg: string;
  badgeText: string;
  image: string;
  sectorCandidates: string[];
  fallbackSectorIndex: number;
  imageAlt: string;
  hasSpecOverlay?: boolean;
}

const WHAT_WE_DO_CARDS: WhatWeDoCardData[] = [
  {
    num: '[01]',
    category: 'INDUSTRIAL & CONSUMER CAD',
    title: 'PRODUCT\nDESIGN & CAD',
    description:
      'MANUFACTURING-READY NURBS CAD, CMF MATERIAL EXPLORATION, AND EXPLODED MECHANICAL ASSEMBLIES FOR HARDWARE STARTUPS AND CONSUMER BRANDS.',
    specs: '.STEP · .IGES · .PARASOLID · KEYSHOT CMF',
    startingPrice: 'FROM $150',
    bgColor: '#F3EFEF',
    textColor: '#080808',
    mutedColor: '#4A4848',
    borderColor: '#D4D2D2',
    badgeBg: '#fe1e34',
    badgeText: '#FFFFFF',
    image: '',
    sectorCandidates: ['product', 'industrial'],
    fallbackSectorIndex: 0,
    imageAlt: 'Tactile hardware CAD and product visualization',
  },
  {
    num: '[02]',
    category: 'ADDITIVE MANUFACTURING',
    title: '3D PRINTING &\nPROTOTYPES',
    description:
      '100% WATERTIGHT, MANIFOLD MESHES ENGINEERED FOR SLA RESIN, SLS NYLON, AND FDM PRINTING—COMPLETE WITH WALL-THICKNESS AND KEYING CHECKS.',
    specs: '.STL · .3MF · .STEP · ZERO SLICING ERRORS',
    startingPrice: 'FROM $100',
    bgColor: '#fe1e34',
    textColor: '#FFFFFF',
    mutedColor: 'rgba(255,255,255,0.9)',
    borderColor: '#ff5263',
    badgeBg: '#080808',
    badgeText: '#FFFFFF',
    image: '',
    sectorCandidates: ['3dprint', 'prototyping', 'print'],
    fallbackSectorIndex: 4,
    imageAlt: 'Additive manufacturing 3D printed prototype',
  },
  {
    num: '[03]',
    category: 'DIGITAL SCULPTING & FIGURINES',
    title: 'CHARACTERS &\nCOLLECTIBLES',
    description:
      'HIGH-DETAIL ZBRUSH & BLENDER DIGITAL SCULPTING FOR STYLIZED CHARACTERS, GAMING MINIATURES, VINYL TOYS, AND ARTICULATED RESIN COLLECTIBLES.',
    specs: 'ZBRUSH · SUB-D QUADS · CUT & KEYED FOR PRINT',
    startingPrice: 'FROM $180',
    bgColor: '#12141A',
    textColor: '#FCFCFC',
    mutedColor: '#B5B2B2',
    borderColor: 'rgba(254, 30, 52, 0.45)',
    badgeBg: '#fe1e34',
    badgeText: '#FFFFFF',
    image: '',
    sectorCandidates: ['character', 'sculpt'],
    fallbackSectorIndex: 1,
    imageAlt: 'Custom sculpted character and collectible',
    hasSpecOverlay: true,
  },
  {
    num: '[04]',
    category: 'COMMERCIAL LOOKDEV & REAL-TIME',
    title: '8K RENDERS &\nGAME ASSETS',
    description:
      'CAMPAIGN-READY 8K PRODUCT PACKSHOTS, MACRO MATERIAL STUDIES, 360° E-COMMERCE TURNTABLES, AND NANITE-READY UNREAL ENGINE 5 HERO PROPS.',
    specs: '8K EXR · SUB-D FBX / GLB · UNREAL 5 & UNITY',
    startingPrice: 'FROM $150',
    bgColor: '#E4E5E9',
    textColor: '#080808',
    mutedColor: '#3E4149',
    borderColor: '#C5C7CF',
    badgeBg: '#080808',
    badgeText: '#FCFCFC',
    image: '',
    sectorCandidates: ['game-assets', 'architecture'],
    fallbackSectorIndex: 3,
    imageAlt: 'Commercial lookdev and real-time hero asset',
  },
  {
    num: '[05]',
    category: 'KINETIC STORYTELLING',
    title: '3D MOTION &\nANIMATION',
    description:
      '60FPS PRODUCT LAUNCH FILMS, EXPLODED-VIEW TECHNICAL ANIMATIONS, AND FLUID SIMULATIONS THAT EXPLAIN COMPLEX HARDWARE IN SECONDS.',
    specs: 'PRORES 4444 · 60FPS 4K · HOUDINI & OCTANE',
    startingPrice: 'FROM $320',
    bgColor: '#191B22',
    textColor: '#FCFCFC',
    mutedColor: '#B5B2B2',
    borderColor: 'rgba(226, 177, 122, 0.4)',
    badgeBg: '#e2b17a',
    badgeText: '#080808',
    image: '',
    sectorCandidates: ['animation', 'motion', 'cgi'],
    fallbackSectorIndex: 5,
    imageAlt: 'Kinetic liquid simulation and motion study',
  },
];

const MANIFESTO_TEXT =
  'In a world of generic stock meshes and automated generators, anyone can output a rough shape. But not everyone can engineer production-ready geometry that actually manufactures, prints, and renders flawlessly. Every commission starts with your exact tolerances, topology requirements, and commercial goals—delivering watertight STL prototypes, native STEP assemblies, and 8K visuals built to launch real products.';

interface CreativeMethodToken {
  word: string;
  highlightGroup?: 'project_vision' | 'creative_idea' | 'idea_and_mood';
}

const CREATIVE_METHOD_TOKENS: CreativeMethodToken[] = [
  { word: 'First' },
  { word: 'we' },
  { word: 'engineer' },
  { word: 'the' },
  { word: 'geometry.' },
  { word: 'Then' },
  { word: 'we' },
  { word: 'perfect' },
  { word: 'every' },
  { word: 'photon.' },
  { word: 'We' },
  { word: 'audit' },
  { word: 'your' },
  { word: 'brief' },
  { word: 'and' },
  { word: 'establish' },
  { word: 'a' },
  { word: 'technical blueprint:', highlightGroup: 'project_vision' },
  { word: 'exact' },
  { word: 'dimensional' },
  { word: 'tolerances,' },
  { word: 'polygon' },
  { word: 'budgets,' },
  { word: 'and' },
  { word: 'material' },
  { word: 'shaders.' },
  { word: 'Every' },
  { word: 'milestone' },
  { word: 'includes' },
  { word: 'an' },
  { word: 'interactive 3D turntable,', highlightGroup: 'creative_idea' },
  { word: 'wireframe' },
  { word: 'topology' },
  { word: 'check,' },
  { word: 'and' },
  { word: 'slicing' },
  { word: 'verification,' },
  { word: 'so' },
  { word: 'you' },
  { word: 'approve' },
  { word: 'the' },
  { word: 'watertight master files', highlightGroup: 'idea_and_mood' },
  { word: 'with' },
  { word: 'complete' },
  { word: 'confidence.' },
];

export const EmblematicaIntegratedSections: React.FC<EmblematicaIntegratedSectionsProps> = ({
  onNavigate,
  onOpenPortfolioSector,
  onRequestClick,
}) => {
  const shouldReduceMotion = !!useReducedMotion();
  const {
    publishedSectors,
    publishedProjects,
    isLoadingPortfolio,
    fetchError,
    retrySync,
    defaultRecipientEmail,
    submitClientRequest,
  } = usePortfolioCms();

  const [activeHeroSectorId, setActiveHeroSectorId] = useState<string | null>(null);
  const [isDesktopLayout, setIsDesktopLayout] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const hoverCloseTimerRef = useRef<number | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');

  const [briefModalOpen, setBriefModalOpen] = useState<boolean>(false);
  const [aboutModalOpen, setAboutModalOpen] = useState<boolean>(false);
  const [selectedServiceForBrief, setSelectedServiceForBrief] = useState<string>('Product Design & CAD');
  const [briefName, setBriefName] = useState<string>('');
  const [briefEmail, setBriefEmail] = useState<string>('');
  const [briefNotes, setBriefNotes] = useState<string>('');
  const [briefAttachmentName, setBriefAttachmentName] = useState<string>('');
  const [briefAttachmentDataUrl, setBriefAttachmentDataUrl] = useState<string>('');
  const [briefError, setBriefError] = useState<string>('');
  const [briefSubmitted, setBriefSubmitted] = useState<boolean>(false);

  // Track responsive breakpoint for desktop constellation vs mobile staggered floating grid
  useEffect(() => {
    const syncBreakpoint = () => setIsDesktopLayout(window.innerWidth >= 768);
    syncBreakpoint();
    window.addEventListener('resize', syncBreakpoint, { passive: true });
    return () => window.removeEventListener('resize', syncBreakpoint);
  }, []);

  // Build live floating collage items directly from Firestore-synced Portfolio CMS sectors
  const heroSectorCollage = useMemo(() => {
    return publishedSectors.slice(0, HERO_COLLAGE_SLOTS.length).map((sector, idx) => {
      const slot = HERO_COLLAGE_SLOTS[idx];
      const sectorProjects = publishedProjects.filter((p) => p.category === sector.id);
      const preferred =
        sectorProjects.find((p) => p.id === sector.preferredProjectId) ||
        sectorProjects.find((p) => p.featured) ||
        sectorProjects[0];
      // Strictly prioritize CRM-edited sector main thumbnail from database
      const image = sector.thumbnail || preferred?.heroImage || '';

      return {
        sectorId: sector.id as PortfolioCategory,
        label: sector.label,
        image,
        ...slot,
      };
    });
  }, [publishedSectors, publishedProjects]);

  const liveWhatWeDoCards = useMemo(
    () =>
      WHAT_WE_DO_CARDS.map((card) => ({
        ...card,
        image: resolveCrmSectorHeroImage(
          publishedSectors,
          publishedProjects,
          card.sectorCandidates,
          '',
          card.fallbackSectorIndex
        ),
      })),
    [publishedSectors, publishedProjects]
  );

  const cancelHoverClose = useCallback(() => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  const scheduleHoverClose = useCallback(() => {
    cancelHoverClose();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setActiveHeroSectorId(null);
      hoverCloseTimerRef.current = null;
    }, 180);
  }, [cancelHoverClose]);

  useEffect(() => {
    return () => cancelHoverClose();
  }, [cancelHoverClose]);

  const navigateToSectorShowcase = useCallback(
    (sectorId: PortfolioCategory) => {
      cancelHoverClose();
      soundFX.playSelect();
      setActiveHeroSectorId(null);
      if (onOpenPortfolioSector) {
        onOpenPortfolioSector(sectorId);
      } else {
        window.location.hash = `portfolio?sector=${encodeURIComponent(sectorId)}`;
        onNavigate('portfolio');
      }
    },
    [cancelHoverClose, onNavigate, onOpenPortfolioSector]
  );

  // Scroll tracking refs & state
  const heroSectionRef = useRef<HTMLElement>(null);
  const manifestoRef = useRef<HTMLElement>(null);
  const whatWeDoRef = useRef<HTMLElement>(null);
  const creativeMethodRef = useRef<HTMLElement>(null);
  const foundersRef = useRef<HTMLElement>(null);
  const designerStageRef = useRef<HTMLDivElement>(null);

  const [heroRect, setHeroRect] = useState<{ top: number; height: number }>({
    top: 0,
    height: 900,
  });
  const [viewportH, setViewportH] = useState<number>(900);
  const [manifestoRect, setManifestoRect] = useState<{ top: number; height: number }>({
    top: 900,
    height: 1100,
  });
  const [whatWeDoRect, setWhatWeDoRect] = useState<{ top: number; height: number }>({
    top: 2000,
    height: 4000,
  });
  const [creativeMethodRect, setCreativeMethodRect] = useState<{ top: number; height: number }>({
    top: 6000,
    height: 1100,
  });

  // Smooth spring-damped bidirectional scroll tracking for the Industrial Designer stage
  // Offset tuned so enter starts cleanly in view and scroll-out completes visibly before leaving screen
  const { scrollYProgress: rawDesignerScroll } = useScroll({
    target: designerStageRef,
    offset: ['start 88%', 'end 20%'],
  });
  const smoothDesignerScroll = useSpring(rawDesignerScroll, {
    stiffness: 185,
    damping: 25,
    mass: 0.25,
  });
  const [designerScrollPos, setDesignerScrollPos] = useState<number>(0);

  useMotionValueEvent(smoothDesignerScroll, 'change', (latest) => {
    setDesignerScrollPos(latest);
  });

  // Synchronize all scroll-scrubbed sections at 60fps relative to viewport
  useEffect(() => {
    const syncScroll = () => {
      const vh = window.innerHeight || 900;
      setViewportH(vh);

      if (heroSectionRef.current) {
        const r = heroSectionRef.current.getBoundingClientRect();
        setHeroRect({ top: r.top, height: r.height });
      }
      if (manifestoRef.current) {
        const r = manifestoRef.current.getBoundingClientRect();
        setManifestoRect({ top: r.top, height: r.height });
      }
      if (whatWeDoRef.current) {
        const r = whatWeDoRef.current.getBoundingClientRect();
        setWhatWeDoRect({ top: r.top, height: r.height });
      }
      if (creativeMethodRef.current) {
        const r = creativeMethodRef.current.getBoundingClientRect();
        setCreativeMethodRect({ top: r.top, height: r.height });
      }
    };

    syncScroll();
    let rafId: number | null = null;
    const onScroll = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncScroll);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', syncScroll);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', syncScroll);
    };
  }, []);

  // Bidirectional scroll-driven sequence for Industrial Designer stage:
  // Scrolling IN (p: 0 -> 0.44): Portrait fades in first (0 -> 0.38), then logo + name (0.28 -> 0.52), then "INDUSTRIAL DESIGNER" types behind portrait (0.38 -> 0.96).
  // Scrolling OUT (p: 0.56 -> 1.0): Begins early while still prominently in view — text untypes first, then portrait fades out smoothly.
  const designerScrollAnim = useMemo(() => {
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    const smoothstep = (edge0: number, edge1: number, x: number) => {
      const t = clamp01((x - edge0) / Math.max(edge1 - edge0, 0.0001));
      return t * t * (3 - 2 * t);
    };

    const p = clamp01(designerScrollPos);
    const enterProgress = clamp01(p / 0.44);
    const exitProgress = clamp01((1 - p) / 0.44);
    const visibility = shouldReduceMotion ? 1 : Math.min(enterProgress, exitProgress);

    const portraitProgress = shouldReduceMotion ? 1 : smoothstep(0.0, 0.38, visibility);
    const logoProgress = shouldReduceMotion ? 1 : smoothstep(0.26, 0.50, visibility);
    const nameTypeProgress = shouldReduceMotion ? 1 : clamp01((visibility - 0.30) / 0.26);
    const titleTypeProgress = shouldReduceMotion ? 1 : clamp01((visibility - 0.38) / 0.58);

    const totalTitleChars = DESIGNER_ROLE_LINE_1.length + DESIGNER_ROLE_LINE_2.length;
    const typedNameCount = Math.round(nameTypeProgress * DESIGNER_NAME.length);
    const typedTitleCount = Math.round(titleTypeProgress * totalTitleChars);

    // Subtle vertical parallax separation between background typography and foreground portrait
    const parallaxOffset = shouldReduceMotion ? 0 : (p - 0.5) * 28;

    return {
      visibility,
      portraitProgress,
      logoProgress,
      nameTypeProgress,
      titleTypeProgress,
      typedNameCount,
      typedTitleCount,
      totalTitleChars,
      parallaxOffset,
    };
  }, [designerScrollPos, shouldReduceMotion]);

  // Compute parallax split based on hero element's scroll through the viewport
  const heroSplit = useMemo(() => {
    // Distance the top of the hero section has scrolled past the top of the viewport
    const progressPx = Math.max(0, -heroRect.top);
    return computeHeroParallaxSplit(progressPx, viewportH);
  }, [heroRect.top, viewportH]);

  const manifestoWords = useMemo(() => MANIFESTO_TEXT.split(' '), []);

  const stackState = useMemo(
    () => computeWhatWeDoBestStack(whatWeDoRect.top, whatWeDoRect.height, viewportH, 5),
    [whatWeDoRect.top, whatWeDoRect.height, viewportH]
  );

  const activeHeroSector = useMemo(
    () => heroSectorCollage.find((item) => item.sectorId === activeHeroSectorId) || null,
    [heroSectorCollage, activeHeroSectorId]
  );

  const activeHeroBg = activeHeroSector ? activeHeroSector.hoverBg : 'rgba(14, 13, 15, 0.06)';

  const jumpToWhatWeDoCard = (cardIdx: number) => {
    if (!whatWeDoRef.current) return;
    const rect = whatWeDoRef.current.getBoundingClientRect();
    const topDoc = window.scrollY + rect.top;
    const scrollable = Math.max(whatWeDoRef.current.offsetHeight - viewportH, 1);
    const ratio = cardIdx === 0 ? 0.02 : (cardIdx / 4) * 0.9;
    window.scrollTo({
      top: topDoc + ratio * scrollable,
      behavior: 'smooth',
    });
  };

  const handleBriefSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!briefName.trim() || !briefEmail.trim() || !briefEmail.includes('@')) {
      setBriefError('Please enter your name and a valid email address.');
      return;
    }
    setBriefError('');
    const refCode = `REQ-${Math.floor(100000 + Math.random() * 900000)}`;
    const cleanDescription =
      briefNotes.trim().length >= 15
        ? briefNotes.trim()
        : `${briefNotes.trim() || 'Direct commission request'} — ${selectedServiceForBrief} inquiry submitted from studio showcase.`;

    await submitClientRequest({
      referenceCode: refCode,
      source: 'request-modal',
      sectorId: 'product',
      sectorLabel: selectedServiceForBrief,
      projectType: selectedServiceForBrief,
      budgetRange: 'Custom Studio Quote',
      desiredTimeline: 'Standard Sprint',
      projectDescription: cleanDescription,
      fileAttachmentName: briefAttachmentName || undefined,
      fileAttachmentDataUrl: briefAttachmentDataUrl || undefined,
      requiresNda: true,
      name: briefName.trim(),
      email: briefEmail.trim(),
      recipientEmail: defaultRecipientEmail,
    });
    setBriefSubmitted(true);
  };

  // Compute Production Method highlight progress for the 3 arterial-red SVG hand-drawn strokes
  const projectVisionDraw = computeWordIllumination(
    creativeMethodRect.top,
    creativeMethodRect.height,
    viewportH,
    17,
    CREATIVE_METHOD_TOKENS.length
  );
  const creativeIdeaDraw = computeWordIllumination(
    creativeMethodRect.top,
    creativeMethodRect.height,
    viewportH,
    30,
    CREATIVE_METHOD_TOKENS.length
  );
  const ideaAndMoodDraw = computeWordIllumination(
    creativeMethodRect.top,
    creativeMethodRect.height,
    viewportH,
    43,
    CREATIVE_METHOD_TOKENS.length
  );

  return (
    <div
      id="emblematica-integrated-showcase"
      className="relative w-full text-[#FCFCFC] font-sans selection:bg-[#fe1e34] selection:text-white overflow-x-clip"
    >
      {/* =====================================================================
          INTEGRATED SECTION 1 — 3D REQUESTS INTRO HERO & FLOATING SECTOR CUTOUTS
          (Uses live Portfolio Sector main pictures / cutout PNGs with animated
          hover & first-touch tooltip popups jumping directly to sector ribbon)
      ===================================================================== */}
      <section
        id="integrated-emblematica-hero"
        ref={heroSectionRef}
        onClick={() => {
          // Clicking or tapping empty hero space dismisses any open tooltip cleanly
          setActiveHeroSectorId(null);
        }}
        onMouseLeave={() => {
          if (lastPointerTypeRef.current === 'mouse') {
            scheduleHoverClose();
          }
        }}
        style={{ backgroundColor: activeHeroBg }}
        className="relative min-h-screen md:h-screen md:min-h-[760px] w-full overflow-x-clip md:overflow-hidden transition-colors duration-500 flex flex-col justify-between select-none border-t border-b border-white/[0.08] backdrop-blur-md shadow-[inset_0_1px_1px_rgba(255,255,255,0.1)]"
      >
        {/* Subtle Architectural CAD Grid & Radial Arterial Glow (Low-Opacity Integration) */}
        <div
          className="absolute inset-0 pointer-events-none opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(circle at 50% 42%, rgba(254, 30, 52, 0.18) 0%, transparent 62%), linear-gradient(to right, rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.04) 1px, transparent 1px)',
            backgroundSize: '100% 100%, 72px 72px, 72px 72px',
          }}
          aria-hidden="true"
        />

        {/* Center Architectural Studio Headline Backdrop inside Intro */}
        <div
          style={{
            opacity: Math.max(0, 1 - heroSplit.splitProgress * 2.4),
            transform: `translate3d(0, ${-heroSplit.splitProgress * 90}px, 0)`,
          }}
          className="relative z-30 pt-20 sm:pt-22 md:pt-20 px-4 sm:px-6 text-center pointer-events-none max-w-3xl mx-auto"
        >
          <div className="inline-flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 rounded-full bg-white/[0.02] backdrop-blur-md border border-white/[0.08] text-[9px] sm:text-[10px] font-mono uppercase tracking-[0.14em] sm:tracking-[0.2em] text-[#d4d2d2] mb-3 leading-snug">
            <span className="text-[#fe1e34] font-bold">00 //</span>
            <span>BESPOKE 3D MODELING · STEP CAD · WATERTIGHT STL · 8K LOOKDEV</span>
          </div>
          <h2 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold uppercase tracking-[-0.035em] leading-[0.98] text-[#FCFCFC] [text-wrap:balance] drop-shadow-[0_12px_32px_rgba(0,0,0,0.65)]">
            Precision 3D Assets<span className="text-[#fe1e34]">,</span> Engineered On Demand
            <span className="text-[#fe1e34]">.</span>
          </h2>
        </div>

        {/* Pure Frameless Floating Portfolio Sector Images (Live CRM Database Synced) */}
        {/* Mobile: clean 2-col staggered grid (zero overlap) | Desktop: balanced amphitheater constellation */}
        <div className="relative z-20 grid grid-cols-2 gap-x-5 gap-y-8 px-5 py-10 max-w-[520px] mx-auto w-full md:block md:max-w-[1520px] md:p-0 md:absolute md:inset-0 md:h-full">
          {isLoadingPortfolio && heroSectorCollage.length === 0 ? (
            HERO_COLLAGE_SLOTS.map((slot, idx) => (
              <div
                key={`skeleton-${idx}`}
                className={`relative md:absolute ${slot.desktopPosClass}`}
              >
                <div className="w-full aspect-[4/3] rounded-[18px] bg-white/[0.06] border border-white/[0.08] animate-pulse shadow-[0_16px_32px_rgba(0,0,0,0.45)]" />
              </div>
            ))
          ) : !isLoadingPortfolio && fetchError && heroSectorCollage.length === 0 ? (
            <div className="col-span-2 md:absolute md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:-translate-y-1/2 flex flex-col items-center gap-3 p-6 rounded-[18px] bg-[#121116]/90 border border-[#fe1e34]/45 text-center max-w-sm mx-auto">
              <p className="text-xs font-mono text-red-200">{fetchError}</p>
              <button
                type="button"
                onClick={retrySync}
                className="px-4 py-2 rounded-full bg-[#fe1e34] hover:bg-[#dc192c] text-white text-[11px] font-mono font-bold uppercase tracking-wider transition-colors"
              >
                Retry Live Sync
              </button>
            </div>
          ) : (
            heroSectorCollage.map((item, idx) => {
              const tf = heroSplit.getObjectTransform(item.side, item.depthFactor, item.baseRotate);
              const isActive = activeHeroSectorId === item.sectorId;
              const showTooltip = isActive && (!isDesktopLayout || heroSplit.splitProgress < 0.42);

              // On mobile, left column aligns tooltip left, right column aligns right so it never clips off-screen
              const mobileAlignClass = idx % 2 === 0 ? 'left-0' : 'right-0';
              const desktopAlignClass =
                item.tooltipAlign === 'left'
                  ? 'md:left-0 md:right-auto md:translate-x-0'
                  : item.tooltipAlign === 'right'
                    ? 'md:right-0 md:left-auto md:translate-x-0'
                    : 'md:left-1/2 md:right-auto md:-translate-x-1/2';

              const tooltipPositionClass =
                item.tooltipPlacement === 'bottom'
                  ? 'bottom-full mb-2.5 md:bottom-auto md:mb-0 md:top-full md:mt-3'
                  : 'bottom-full mb-2.5 md:mb-3';

              const scrollTransform = isDesktopLayout
                ? `translate3d(${tf.translateX}px, ${tf.translateY}px, 0) scale(${
                    isActive ? tf.scale * 1.07 : tf.scale
                  })`
                : `translate3d(${tf.translateX * 0.16}px, ${idx % 2 === 0 ? -6 : 8}px, 0) scale(${
                    isActive ? 1.06 : 1
                  })`;

              return (
                <div
                  key={item.sectorId}
                  style={{
                    transform: scrollTransform,
                    zIndex: isActive ? 60 : undefined,
                  }}
                  onPointerEnter={(e) => {
                    lastPointerTypeRef.current = e.pointerType || 'mouse';
                    if (e.pointerType !== 'mouse') return;
                    cancelHoverClose();
                    if (activeHeroSectorId !== item.sectorId) {
                      soundFX.playHover();
                    }
                    setActiveHeroSectorId(item.sectorId);
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === 'mouse') {
                      scheduleHoverClose();
                    }
                  }}
                  className={`group relative md:absolute ${item.desktopPosClass} transition-transform duration-300 ease-out`}
                >
                  {/* Continuous Organic Idle Floating Motion (Composes cleanly with scroll-parting) */}
                  <motion.div
                    animate={
                      shouldReduceMotion
                        ? undefined
                        : {
                            y: [-item.floatAmpY, item.floatAmpY, -item.floatAmpY],
                            x: [-item.floatAmpX, item.floatAmpX, -item.floatAmpX],
                            rotate: [
                              item.baseRotate - item.floatRot,
                              item.baseRotate + item.floatRot,
                              item.baseRotate - item.floatRot,
                            ],
                          }
                    }
                    transition={
                      shouldReduceMotion
                        ? undefined
                        : {
                            duration: item.floatDuration,
                            delay: item.floatDelay,
                            repeat: Infinity,
                            ease: 'easeInOut',
                          }
                    }
                    className="relative w-full"
                  >
                    {/* Pure Frameless Image Trigger — Touch/Click ONLY opens tooltip, NEVER redirects */}
                    <button
                      type="button"
                      data-hero-sector={item.sectorId}
                      aria-label={item.label}
                      aria-expanded={showTooltip}
                      onPointerDown={(e) => {
                        lastPointerTypeRef.current = e.pointerType || 'mouse';
                      }}
                      onFocus={() => {
                        cancelHoverClose();
                        setActiveHeroSectorId(item.sectorId);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        cancelHoverClose();
                        soundFX.playHover();
                        if (lastPointerTypeRef.current === 'mouse') {
                          setActiveHeroSectorId(item.sectorId);
                        } else {
                          setActiveHeroSectorId((prev) =>
                            prev === item.sectorId ? null : item.sectorId
                          );
                        }
                      }}
                      className="relative block w-full bg-transparent border-0 p-0 shadow-none cursor-pointer focus:outline-none"
                    >
                      {item.image ? (
                        <img
                          key={item.image}
                          src={item.image}
                          alt={item.label}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          draggable={false}
                          className={`block w-full aspect-[4/3] object-contain bg-transparent transition-all duration-500 ease-out will-change-transform ${
                            isActive
                              ? 'scale-[1.09] drop-shadow-[0_24px_38px_rgba(254,30,52,0.45)]'
                              : 'scale-100 drop-shadow-[0_18px_28px_rgba(0,0,0,0.75)]'
                          }`}
                        />
                      ) : (
                        <div className="block w-full aspect-[4/3] rounded-[16px] bg-white/[0.06] border border-white/10 animate-pulse" />
                      )}
                    </button>
                  </motion.div>

                {/* Ultra-Glassy Rounded Tooltip Popup — ONLY Sector Name + Smaller Interactive Glowing "Explore works" Button */}
                <AnimatePresence>
                  {showTooltip && (
                    <motion.div
                      key={`tooltip-${item.sectorId}`}
                      role="tooltip"
                      data-sector-tooltip={item.sectorId}
                      initial={{
                        opacity: 0,
                        y: item.tooltipPlacement === 'bottom' && isDesktopLayout ? -10 : 10,
                        scale: 0.88,
                        filter: 'blur(8px)',
                      }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        scale: 1,
                        filter: 'blur(0px)',
                      }}
                      exit={{
                        opacity: 0,
                        y: item.tooltipPlacement === 'bottom' && isDesktopLayout ? -6 : 6,
                        scale: 0.92,
                        filter: 'blur(6px)',
                      }}
                      transition={{ type: 'spring', stiffness: 440, damping: 28 }}
                      onMouseEnter={cancelHoverClose}
                      onMouseLeave={() => {
                        if (lastPointerTypeRef.current === 'mouse') {
                          scheduleHoverClose();
                        }
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className={`pointer-events-auto absolute ${tooltipPositionClass} ${mobileAlignClass} ${desktopAlignClass} z-50 min-w-[168px] max-w-[220px] rounded-[26px] bg-white/[0.1] bg-gradient-to-br from-white/[0.2] via-white/[0.06] to-[#0a0912]/38 backdrop-blur-2xl backdrop-saturate-200 border border-white/[0.32] shadow-[0_20px_55px_rgba(0,0,0,0.55),0_0_28px_rgba(254,30,52,0.22),inset_0_1px_1.5px_rgba(255,255,255,0.48)] px-4 py-3 text-center`}
                    >
                      {/* Subtle Specular Glass Edge Highlights */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 overflow-hidden rounded-[26px]"
                      >
                        <span className="absolute inset-x-4 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-white/80 to-transparent" />
                        <span className="absolute inset-y-4 left-0 w-[1.5px] bg-gradient-to-b from-transparent via-[#fe1e34]/80 to-transparent" />
                        <span className="absolute inset-y-4 right-0 w-[1.5px] bg-gradient-to-b from-transparent via-[#22d3ee]/75 to-transparent" />
                      </span>

                      <div className="relative z-10 flex flex-col items-center gap-2.5">
                        <div className="font-display text-sm font-extrabold text-[#fcfcfc] tracking-tight leading-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)] whitespace-nowrap">
                          {item.label}
                        </div>

                        <motion.button
                          type="button"
                          whileHover={{ scale: 1.07, y: -1 }}
                          whileTap={{ scale: 0.94 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            navigateToSectorShowcase(item.sectorId);
                          }}
                          onMouseEnter={() => soundFX.playHover()}
                          className="group/cta relative overflow-hidden h-7 px-3.5 rounded-full bg-gradient-to-r from-[#fe1e34] via-[#ff3352] to-[#e11d48] text-white text-[11px] font-semibold tracking-wide inline-flex items-center justify-center gap-1.5 border border-white/30 shadow-[0_0_18px_rgba(254,30,52,0.65),inset_0_1px_1px_rgba(255,255,255,0.5)] hover:shadow-[0_0_28px_rgba(254,30,52,0.92),0_0_18px_rgba(34,211,238,0.55)] transition-shadow duration-200 cursor-pointer whitespace-nowrap"
                        >
                          <span
                            aria-hidden="true"
                            className="animate-neon-sweep pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent"
                          />
                          <span className="relative z-10">Explore works</span>
                          <ArrowUpRight className="relative z-10 w-3 h-3 group-hover/cta:translate-x-0.5 group-hover/cta:-translate-y-0.5 transition-transform" />
                        </motion.button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })
          )}
        </div>

        {/* Bottom Center Studio Proposition Caption */}
        <div
          style={{
            opacity: Math.max(0, 1 - heroSplit.splitProgress * 2.2),
            transform: `translate3d(0, ${-heroSplit.splitProgress * 60}px, 0)`,
          }}
          className="relative z-30 pb-6 sm:pb-8 px-5 sm:px-6 text-center pointer-events-none"
        >
          <div className="inline-block px-5 sm:px-6 py-2.5 rounded-full bg-white/[0.02] backdrop-blur-md border border-white/[0.07]">
            <p className="max-w-2xl mx-auto text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-[0.12em] leading-[1.45] text-[#d4d2d2]">
              WE ENGINEER CUSTOM 3D MODELS, WATERTIGHT 3D PRINT PROTOTYPES, PRODUCT CAD &amp; 8K
              VISUALIZATIONS — BUILT FOR HARDWARE FOUNDERS, GAME STUDIOS &amp; BRANDS
            </p>
          </div>
        </div>
      </section>

      {/* =====================================================================
          INTEGRATED SECTION 2 — 3D REQUESTS MANIFESTO (SCROLL-LIT WORD BY WORD)
          (Low-opacity translucent backdrop for seamless integration into home)
      ===================================================================== */}
      <section
        id="integrated-emblematica-manifesto"
        ref={manifestoRef}
        className="relative z-20 bg-[#080808]/[0.08] backdrop-blur-sm pt-16 sm:pt-24 pb-28 sm:pb-36 px-6 sm:px-12 border-b border-white/[0.07]"
      >
        <div className="max-w-5xl mx-auto">
          {/* Top Micro Header Row */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start mb-10 sm:mb-14 text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-[0.16em] text-[#d4d2d2]">
            <div className="sm:col-span-4 text-[#fe1e34]">01 // STUDIO MANIFESTO</div>
            <div className="sm:col-span-8 sm:text-center max-w-md sm:mx-auto leading-[1.35]">
              AT 3D REQUESTS, WE BELIEVE EXTRAORDINARY 3D STARTS WITH ENGINEERING PRECISION
            </div>
          </div>

          {/* Giant Scroll-Scrubbed Word-by-Word Paragraph */}
          <h3 className="text-center font-display font-extrabold text-[clamp(1.95rem,4.5vw,4.25rem)] leading-[1.08] tracking-[-0.03em] [text-wrap:balance]">
            {manifestoWords.map((word, idx) => {
              const lit = computeWordIllumination(
                manifestoRect.top,
                manifestoRect.height,
                viewportH,
                idx,
                manifestoWords.length
              );
              // Interpolate brightness between muted dark (#454545) and bright white (#FCFCFC)
              const channel = Math.round(55 + lit * 197);
              return (
                <React.Fragment key={idx}>
                  <span
                    style={{ color: `rgb(${channel}, ${channel}, ${channel})` }}
                    className="transition-colors duration-75"
                  >
                    {word}
                  </span>{' '}
                </React.Fragment>
              );
            })}
          </h3>
        </div>
      </section>

      {/* =====================================================================
          INTEGRATED SECTION 3 — "WHAT WE DO BEST" PINNED 5-CARD TILTED STACK
          (Low-opacity translucent backdrop integrating into the home page flow)
      ===================================================================== */}
      <section
        id="integrated-emblematica-what-we-do"
        ref={whatWeDoRef}
        style={{ height: '420vh' }}
        className="relative z-20 bg-[#080808]/[0.06] backdrop-blur-sm w-full border-b border-white/[0.07]"
      >
        <div className="sticky top-0 h-screen w-full overflow-hidden flex flex-col justify-between pt-20 pb-8 px-4 sm:px-8">
          {/* Top Centered Kicker */}
          <div className="text-center z-30 pt-2">
            <span className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-white/[0.02] backdrop-blur-md border border-white/[0.08] text-[10px] sm:text-[11px] font-mono font-extrabold uppercase tracking-[0.2em] text-[#fe1e34]">
              02 // WHAT WE DO BEST — CORE 3D DISCIPLINES
            </span>
          </div>

          {/* Center Pinned Overlapping 3D Tilted Cards Stage */}
          <div className="relative flex-1 flex items-center justify-center my-auto w-full max-w-[1100px] mx-auto">
            {liveWhatWeDoCards.map((card, idx) => {
              const cardTf = stackState.cards[idx] || {
                translateXvw: 0,
                translateYpx: 0,
                rotateDeg: 0,
                scale: 1,
                opacity: 1,
              };

              return (
                <article
                  key={card.num}
                  style={{
                    backgroundColor: card.bgColor,
                    color: card.textColor,
                    borderColor: card.borderColor,
                    zIndex: 10 + idx * 10,
                    opacity: cardTf.opacity,
                    pointerEvents: cardTf.opacity > 0.05 ? 'auto' : 'none',
                    transform: `translate3d(${cardTf.translateXvw}vw, ${cardTf.translateYpx}px, 0) rotate(${cardTf.rotateDeg}deg) scale(${cardTf.scale})`,
                  }}
                  className="absolute w-full max-w-[1040px] h-[440px] sm:h-[470px] rounded-[24px] border p-6 sm:p-9 lg:p-10 flex flex-col justify-between shadow-[0_30px_80px_rgba(0,0,0,0.75)] will-change-transform select-none overflow-hidden"
                >
                  {/* Card Top Row */}
                  <div className="flex items-center justify-between gap-4 pb-4 border-b border-current/15 text-[10px] sm:text-[11px] font-mono font-extrabold uppercase tracking-[0.14em] z-20 shrink-0">
                    <div className="flex items-center gap-4 sm:gap-8 truncate">
                      <span>{card.num}</span>
                      <span className="truncate">{card.category}</span>
                    </div>
                    <span
                      style={{ backgroundColor: card.badgeBg, color: card.badgeText }}
                      className="px-3.5 py-1 rounded-full text-[10px] font-mono font-extrabold tracking-wider shrink-0"
                    >
                      {card.startingPrice}
                    </span>
                  </div>

                  {/* Card Main Content Grid: 7 Columns Typography & Action Left / 5 Columns 3D Render Right */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-8 items-stretch flex-1 pt-5 min-h-0">
                    {/* Left 7 Columns: Specs, Display Title, Description & CTA */}
                    <div className="md:col-span-7 flex flex-col justify-between z-20 min-w-0">
                      <div className="space-y-2.5">
                        <span className="block text-[9px] sm:text-[10px] font-mono uppercase tracking-[0.16em] opacity-75">
                          {card.specs}
                        </span>
                        <h4 className="font-display text-2xl sm:text-4xl lg:text-[42px] font-extrabold uppercase leading-[0.96] tracking-[-0.03em] whitespace-pre-line break-words">
                          {card.title}
                        </h4>
                      </div>

                      <div className="pt-4 mt-auto border-t border-current/15 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                        <p
                          style={{ color: card.mutedColor }}
                          className="text-[10px] sm:text-[11px] font-bold uppercase leading-[1.42] tracking-[0.01em] max-w-[340px]"
                        >
                          {card.description}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            onRequestClick(card.title.replace('\n', ' '), card.startingPrice);
                          }}
                          className="shrink-0 self-start sm:self-end inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-current/30 text-[10px] font-mono font-extrabold uppercase tracking-wider hover:bg-black/10 transition-colors"
                        >
                          <span>COMMISSION THIS SERVICE</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Right 5 Columns: Portfolio Render */}
                    <div className="hidden md:flex md:col-span-5 h-full relative items-center justify-end z-10 min-h-0">
                      <div className="relative w-full h-[320px] lg:h-[340px] rounded-[18px] overflow-hidden border border-black/15 bg-[#121118] shadow-2xl">
                        {isLoadingPortfolio || !card.image ? (
                          <div className="w-full h-full animate-pulse bg-gradient-to-br from-white/[0.08] via-white/[0.03] to-transparent" />
                        ) : (
                          <img
                            src={card.image}
                            alt={card.imageAlt}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />

                        {card.hasSpecOverlay && (
                          <div className="absolute bottom-3 left-3 right-3 rounded-[12px] glass-panel text-[#fcfcfc] p-3 flex items-center justify-between">
                            <span className="text-[9px] font-mono uppercase tracking-wider">
                              SUB-D QUAD TOPOLOGY · 8K UDIM
                            </span>
                            <span className="text-[9px] font-mono text-[#fe1e34] font-bold">
                              PRINT &amp; RIG READY
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Stepper Pills */}
          <div className="flex flex-wrap items-center justify-center gap-2 z-30">
            {liveWhatWeDoCards.map((c, idx) => (
              <button
                key={c.num}
                type="button"
                onClick={() => jumpToWhatWeDoCard(idx)}
                className={`px-3.5 py-1.5 rounded-full text-[10px] font-mono font-bold uppercase transition-all ${
                  stackState.activeCardIndex === idx
                    ? 'glass-crimson text-[#FFFFFF]'
                    : 'glass-button text-[#b5b2b2] hover:text-white'
                }`}
              >
                {c.num} {c.category}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
          INTEGRATED SECTION 4 — "4-STAGE PRODUCTION METHOD" + ARTERIAL RED MARKS
          (20% opacity translucent background integrating seamlessly)
      ===================================================================== */}
      <section
        id="integrated-emblematica-creative-method"
        ref={creativeMethodRef}
        className="relative z-20 bg-[#080808]/[0.08] backdrop-blur-sm pt-24 sm:pt-32 pb-32 sm:pb-44 px-6 sm:px-12 border-b border-white/[0.07]"
      >
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-12 sm:mb-16">
            <span className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-white/[0.02] backdrop-blur-md border border-white/[0.08] text-[10px] sm:text-[11px] font-mono font-extrabold uppercase tracking-[0.2em] text-[#fe1e34]">
              03 // 4-STAGE PRODUCTION METHOD
            </span>
          </div>

          <h3 className="text-center font-display font-extrabold text-[clamp(1.95rem,4.5vw,4.3rem)] leading-[1.08] tracking-[-0.03em] [text-wrap:balance]">
            {CREATIVE_METHOD_TOKENS.map((token, idx) => {
              const lit = computeWordIllumination(
                creativeMethodRect.top,
                creativeMethodRect.height,
                viewportH,
                idx,
                CREATIVE_METHOD_TOKENS.length
              );
              const channel = Math.round(55 + lit * 197);

              return (
                <React.Fragment key={idx}>
                  <span
                    style={{ color: `rgb(${channel}, ${channel}, ${channel})` }}
                    className="relative inline-block transition-colors duration-75"
                  >
                    {token.word}

                    {/* Arterial Red Hand-Drawn Double Underline */}
                    {token.highlightGroup === 'project_vision' && (
                      <svg
                        viewBox="0 0 180 24"
                        fill="none"
                        preserveAspectRatio="none"
                        className="absolute left-0 -bottom-2.5 w-full h-4 pointer-events-none overflow-visible"
                        aria-hidden="true"
                      >
                        <path
                          d="M2 10C48 6 118 6 178 11M8 18C58 14 126 14 174 17"
                          stroke="#fe1e34"
                          strokeWidth="4.5"
                          strokeLinecap="round"
                          strokeDasharray="360"
                          strokeDashoffset={Math.round((1 - projectVisionDraw) * 360)}
                        />
                      </svg>
                    )}

                    {/* Arterial Red Hand-Drawn Open Box Bracket */}
                    {token.highlightGroup === 'creative_idea' && (
                      <svg
                        viewBox="0 0 320 76"
                        fill="none"
                        preserveAspectRatio="none"
                        className="absolute -inset-x-3 -bottom-2.5 h-[112%] w-[calc(100%+24px)] pointer-events-none overflow-visible"
                        aria-hidden="true"
                      >
                        <path
                          d="M6 12V68H314V14"
                          stroke="#fe1e34"
                          strokeWidth="4.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeDasharray="480"
                          strokeDashoffset={Math.round((1 - creativeIdeaDraw) * 480)}
                        />
                      </svg>
                    )}

                    {/* Arterial Red Hand-Drawn Underline */}
                    {token.highlightGroup === 'idea_and_mood' && (
                      <svg
                        viewBox="0 0 280 20"
                        fill="none"
                        preserveAspectRatio="none"
                        className="absolute left-0 -bottom-2 w-full h-3.5 pointer-events-none overflow-visible"
                        aria-hidden="true"
                      >
                        <path
                          d="M2 12C80 7 200 7 278 12"
                          stroke="#fe1e34"
                          strokeWidth="4.5"
                          strokeLinecap="round"
                          strokeDasharray="300"
                          strokeDashoffset={Math.round((1 - ideaAndMoodDraw) * 300)}
                        />
                      </svg>
                    )}
                  </span>{' '}
                </React.Fragment>
              );
            })}
          </h3>
        </div>
      </section>

      {/* =====================================================================
          INTEGRATED SECTION 5 — OPTICAL GLASSMORPHIC ATELIER SHEET
      ===================================================================== */}
      <section
        id="integrated-emblematica-founders"
        ref={foundersRef}
        className="relative z-30 bg-gradient-to-b from-white/[0.03] via-[#151418]/18 to-[#0a0a0d]/24 backdrop-blur-xl saturate-150 text-[#FCFCFC] pt-10 sm:pt-14 pb-0 overflow-hidden border-t border-b border-white/12 shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.16),0_20px_60px_rgba(0,0,0,0.45)]"
      >
        {/* Curved Organic Top Edge */}
        <div className="absolute -top-10 left-0 right-0 h-12 overflow-hidden pointer-events-none opacity-20">
          <svg
            viewBox="0 0 1440 80"
            fill="none"
            preserveAspectRatio="none"
            className="w-full h-full"
            aria-hidden="true"
          >
            <path d="M0 80V36C360 -8 1080 -8 1440 36V80H0Z" fill="#F3EFEF" />
          </svg>
        </div>

        <div className="max-w-[1380px] mx-auto px-6 sm:px-12 pt-4 pb-16">
          <div className="text-center mb-3">
            <span className="inline-flex items-center gap-2 px-4 py-1 rounded-full glass-panel text-[10px] font-mono font-extrabold uppercase tracking-[0.22em] text-[#fe1e34]">
              04 // THE 3D REQUESTS ATELIER
            </span>
          </div>

          {/* Giant Centered Headline */}
          <h3 className="relative z-20 text-center font-display font-extrabold text-[clamp(2.1rem,4.6vw,4.25rem)] leading-[1.02] tracking-[-0.035em] text-[#FCFCFC] max-w-4xl mx-auto mb-10 [text-wrap:balance]">
            Built by senior 3D engineers, digital sculptors &amp; lookdev directors
            <span className="text-[#fe1e34]">.</span>
          </h3>

          {/* Editorial Designer Portrait Stage (replaces selected left + center columns) + Right Action Block */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Frameless Industrial Designer Hero Stage — No Box/BG, 1.5x Scaled Portrait & Typed Backdrop */}
            <div
              ref={designerStageRef}
              data-designer-stage="true"
              className="lg:col-span-9 [container-type:inline-size] relative w-full min-h-[320px] sm:min-h-[530px] md:min-h-[630px] lg:min-h-[700px] bg-transparent border-0 shadow-none rounded-none overflow-visible flex flex-col justify-between select-none"
            >
              {/* Top-Left Brand Monogram Logo + Typed Name (1.5x Scaled) */}
              <div className="relative z-30 pt-2">
                <div
                  data-designer-logo="true"
                  style={{
                    opacity: designerScrollAnim.logoProgress,
                    transform: `translate3d(0, ${(1 - designerScrollAnim.logoProgress) * 18}px, 0)`,
                  }}
                  className="inline-flex flex-col items-start"
                >
                  <img
                    src={DESIGNER_LOGO_IMAGE}
                    alt="Youssef Sharma monogram logo"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="h-[15.5cqi] min-h-[58px] max-h-[126px] w-auto object-contain ml-[6.5cqi] drop-shadow-[0_8px_22px_rgba(0,0,0,0.8)]"
                  />
                  <div
                    data-designer-name="true"
                    className="mt-[1.8cqi] text-[3.55cqi] font-bold tracking-[0.16em] text-[#FCFCFC]/95 uppercase whitespace-nowrap leading-none drop-shadow-[0_4px_14px_rgba(0,0,0,0.75)]"
                  >
                    {DESIGNER_NAME.split('').map((char, idx) => {
                      const isTyped = idx < designerScrollAnim.typedNameCount;
                      return (
                        <span
                          key={`name-ch-${idx}`}
                          style={{
                            opacity: isTyped ? 1 : 0,
                            transform: isTyped ? 'translateY(0px)' : 'translateY(6px)',
                          }}
                          className="inline-block font-bold transition-all duration-150 ease-out"
                        >
                          {char === ' ' ? '\u00A0' : char}
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Massive 1.5x Background "INDUSTRIAL DESIGNER" Typography — Typed Character-by-Character Behind Portrait */}
              <div
                data-designer-backdrop-text="true"
                style={{
                  transform: `translate3d(0, ${designerScrollAnim.parallaxOffset}px, 0)`,
                }}
                className="relative z-10 w-full pb-[9cqi] mt-auto flex flex-col justify-center pointer-events-none"
              >
                <div
                  aria-label="Industrial Designer"
                  className="font-sans font-extrabold uppercase text-[#FCFCFC] leading-[0.88] tracking-[-0.045em] text-[15.2cqi] scale-y-[1.24] origin-bottom whitespace-nowrap select-none drop-shadow-[0_14px_34px_rgba(0,0,0,0.7)]"
                >
                  {/* Line 1: INDUSTRIAL */}
                  <div className="block">
                    {DESIGNER_ROLE_LINE_1.split('').map((char, idx) => {
                      const isTyped = idx < designerScrollAnim.typedTitleCount;
                      const isCaretAfter =
                        designerScrollAnim.typedTitleCount === idx + 1 &&
                        designerScrollAnim.typedTitleCount > 0 &&
                        designerScrollAnim.typedTitleCount < designerScrollAnim.totalTitleChars;
                      return (
                        <span
                          key={`role1-${idx}`}
                          data-typed-char={isTyped ? '1' : '0'}
                          style={{
                            opacity: isTyped ? 1 : 0,
                            transform: isTyped
                              ? 'translate3d(0, 0, 0) scale(1)'
                              : 'translate3d(0, 12px, 0) scale(0.94)',
                            filter: isTyped ? 'blur(0px)' : 'blur(5px)',
                          }}
                          className="relative inline-block transition-all duration-150 ease-out"
                        >
                          {char}
                          {isCaretAfter && (
                            <span
                              aria-hidden="true"
                              className="inline-block w-[0.045em] h-[0.76em] bg-[#fe1e34] shadow-[0_0_16px_rgba(254,30,52,0.95)] ml-[0.04em] align-middle animate-pulse"
                            />
                          )}
                        </span>
                      );
                    })}
                  </div>

                  {/* Line 2: DESIGNER */}
                  <div className="block mt-[0.5cqi]">
                    {DESIGNER_ROLE_LINE_2.split('').map((char, idx) => {
                      const globalIdx = DESIGNER_ROLE_LINE_1.length + idx;
                      const isTyped = globalIdx < designerScrollAnim.typedTitleCount;
                      const isCaretAfter =
                        designerScrollAnim.typedTitleCount === globalIdx + 1 &&
                        designerScrollAnim.typedTitleCount < designerScrollAnim.totalTitleChars;
                      return (
                        <span
                          key={`role2-${idx}`}
                          data-typed-char={isTyped ? '1' : '0'}
                          style={{
                            opacity: isTyped ? 1 : 0,
                            transform: isTyped
                              ? 'translate3d(0, 0, 0) scale(1)'
                              : 'translate3d(0, 12px, 0) scale(0.94)',
                            filter: isTyped ? 'blur(0px)' : 'blur(5px)',
                          }}
                          className="relative inline-block transition-all duration-150 ease-out"
                        >
                          {char}
                          {isCaretAfter && (
                            <span
                              aria-hidden="true"
                              className="inline-block w-[0.045em] h-[0.76em] bg-[#fe1e34] shadow-[0_0_16px_rgba(254,30,52,0.95)] ml-[0.04em] align-middle animate-pulse"
                            />
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Foreground 1.5x Scaled Cutout Portrait — Fades In FIRST Before Text Types Behind */}
              <div
                data-designer-portrait="true"
                style={{
                  opacity: designerScrollAnim.portraitProgress,
                  transform: `translate3d(-50%, ${
                    (1 - designerScrollAnim.portraitProgress) * 42 -
                    designerScrollAnim.parallaxOffset * 0.4
                  }px, 0) scale(${0.93 + designerScrollAnim.portraitProgress * 0.07})`,
                  filter: `blur(${((1 - designerScrollAnim.portraitProgress) * 6).toFixed(2)}px)`,
                }}
                className="pointer-events-none absolute bottom-0 left-[51%] z-20 h-[92%] sm:h-[94%] md:h-[96%] flex items-end justify-center will-change-transform"
              >
                <img
                  src={DESIGNER_PORTRAIT_IMAGE}
                  alt="Youssef Sharma — Industrial Designer"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="h-full w-auto max-w-none object-contain object-bottom drop-shadow-[0_26px_52px_rgba(0,0,0,0.88)]"
                />
              </div>
            </div>

            {/* Right Editorial Block + Action Links */}
            <div className="lg:col-span-3 self-center glass-panel glass-panel-hover rounded-[20px] p-6 space-y-5 transition-all">
              <p className="text-[11px] font-mono font-bold uppercase leading-[1.45] tracking-[0.01em] text-[#d4d2d2]">
                WE WORK CLOSELY WITH EVERY CLIENT FROM ROUGH NAPKIN SKETCH OR 2D DRAWING TO FINAL
                WATERTIGHT STL PROTOTYPE, NATIVE STEP ASSEMBLY, OR 8K LAUNCH RENDER.
              </p>

              <div className="flex flex-col items-start gap-3 pt-2 border-t border-white/15">
                <button
                  type="button"
                  onClick={() => setAboutModalOpen(true)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-mono font-extrabold uppercase tracking-[0.08em] text-[#fcfcfc] border-b-2 border-[#fe1e34] pb-0.5 hover:text-[#fe1e34] transition-colors"
                >
                  <span>EXPLORE STUDIO STANDARDS</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('portfolio')}
                  className="inline-flex items-center gap-1.5 text-[11px] font-mono font-extrabold uppercase tracking-[0.08em] text-[#b5b2b2] hover:text-[#fcfcfc] transition-colors"
                >
                  <Layers className="w-3.5 h-3.5 text-[#fe1e34]" />
                  <span>VIEW FULL 3D PORTFOLIO STACK →</span>
                </button>
              </div>
            </div>
          </div>
        </div>

      </section>

      {/* Brief Modal */}
      {briefModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-xl flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-[28px] glass-panel text-[#FCFCFC] p-7 sm:p-10 relative">
            <button
              type="button"
              onClick={() => setBriefModalOpen(false)}
              className="absolute top-6 right-6 p-2 rounded-full bg-white/5 hover:bg-white/10 text-[#d4d2d2]"
            >
              <X className="w-4 h-4" />
            </button>

            {briefSubmitted ? (
              <div className="py-8 text-center space-y-4">
                <div className="w-14 h-14 rounded-full bg-[#fe1e34] mx-auto flex items-center justify-center">
                  <Check className="w-7 h-7 text-white" />
                </div>
                <h3 className="font-display text-2xl font-extrabold uppercase tracking-tight">
                  3D REQUEST RECEIVED
                </h3>
                <p className="text-xs font-medium text-[#d4d2d2] max-w-sm mx-auto leading-relaxed">
                  Thank you, {briefName}. Our principal 3D engineering lead will review your{' '}
                  <span className="font-bold text-white">{selectedServiceForBrief}</span> brief and
                  respond within 12 hours with a fixed milestone quote.
                </p>
                <button
                  type="button"
                  onClick={() => setBriefModalOpen(false)}
                  className="px-6 py-2.5 rounded-full bg-[#fe1e34] text-white text-xs font-mono font-extrabold uppercase tracking-wider"
                >
                  DONE
                </button>
              </div>
            ) : (
              <form onSubmit={handleBriefSubmit} className="space-y-4">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#fe1e34]/15 border border-[#fe1e34]/40 text-[#fe1e34] text-[10px] font-mono font-extrabold uppercase">
                  <Sparkles className="w-3 h-3" />
                  <span>3D REQUESTS // DIRECT COMMISSION BRIEF</span>
                </div>
                <h3 className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-tight leading-none">
                  START YOUR 3D PROJECT<span className="text-[#fe1e34]">.</span>
                </h3>

                <div>
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#b5b2b2] mb-1.5">
                    SELECT 3D DISCIPLINE
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      'Product Design & CAD',
                      '3D Printing & Prototypes',
                      'Characters & Collectibles',
                      '8K Renders & Game Assets',
                      '3D Motion & Animation',
                    ].map((pkg) => (
                      <button
                        key={pkg}
                        type="button"
                        onClick={() => setSelectedServiceForBrief(pkg)}
                        className={`px-3 py-1.5 rounded-full text-[10px] font-mono font-bold uppercase transition-colors ${
                          selectedServiceForBrief === pkg
                            ? 'bg-[#fe1e34] text-white'
                            : 'bg-[#1f1e20] text-[#d4d2d2] hover:bg-[#2a292b]'
                        }`}
                      >
                        {pkg}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#b5b2b2] mb-1">
                      YOUR NAME *
                    </label>
                    <input
                      type="text"
                      value={briefName}
                      onChange={(e) => setBriefName(e.target.value)}
                      placeholder="Alex Mercer"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#080808] border border-[#262525] text-xs font-medium text-white focus:outline-none focus:border-[#fe1e34]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#b5b2b2] mb-1">
                      WORK EMAIL *
                    </label>
                    <input
                      type="email"
                      value={briefEmail}
                      onChange={(e) => setBriefEmail(e.target.value)}
                      placeholder="alex@hardware.io"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#080808] border border-[#262525] text-xs font-medium text-white focus:outline-none focus:border-[#fe1e34]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#b5b2b2] mb-1">
                    PROJECT SPECIFICATIONS, TARGET FORMATS &amp; DIMENSIONS
                  </label>
                  <textarea
                    rows={3}
                    value={briefNotes}
                    onChange={(e) => setBriefNotes(e.target.value)}
                    placeholder="Describe your product, 3D print dimensions, target format (.STEP, .STL, .FBX)..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#080808] border border-[#262525] text-xs font-medium text-white focus:outline-none focus:border-[#fe1e34]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#b5b2b2] mb-1">
                    UPLOAD REFERENCE IMAGE OR SKETCH (OPTIONAL)
                  </label>
                  <ImageAttachmentUploader
                    value={briefAttachmentName}
                    compact={true}
                    accentColor="red"
                    label="Upload concept art, photo, or 3D file"
                    onChange={(summaryName, info) => {
                      setBriefAttachmentName(summaryName);
                      setBriefAttachmentDataUrl(info?.previewDataUrl || '');
                    }}
                  />
                </div>

                {briefError && <p className="text-xs font-bold text-[#fe1e34]">{briefError}</p>}

                <button
                  type="submit"
                  className="w-full py-3.5 rounded-full bg-[#fe1e34] hover:bg-[#e0192e] text-white text-xs font-mono font-extrabold uppercase tracking-wider shadow-[0_0_25px_rgba(254,30,52,0.4)] transition-transform active:scale-98"
                >
                  SUBMIT 3D REQUEST →
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Standards Modal */}
      {aboutModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[90] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl rounded-[28px] bg-[#141315] text-[#FCFCFC] border border-[#262525] p-8 sm:p-10 shadow-2xl relative space-y-5">
            <button
              type="button"
              onClick={() => setAboutModalOpen(false)}
              className="absolute top-6 right-6 p-2 rounded-full bg-white/5 hover:bg-white/10 text-[#d4d2d2]"
            >
              <X className="w-4 h-4" />
            </button>

            <span className="text-[10px] font-mono font-extrabold uppercase tracking-widest text-[#fe1e34]">
              3D REQUESTS // ENGINEERING DELIVERABLE STANDARDS
            </span>
            <h3 className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-tight leading-none">
              PRODUCTION-GRADE GEOMETRY, GUARANTEED<span className="text-[#fe1e34]">.</span>
            </h3>
            <p className="text-xs sm:text-sm leading-relaxed text-[#d4d2d2] font-medium">
              Every 3D Requests commission undergoes a multi-stage geometry and lookdev audit:
              100% watertight manifold verification for 3D printing (.STL / .3MF), precision G2
              surface continuity for industrial CAD (.STEP / .IGES), and clean Sub-D quad topology
              with 8K UDIM textures for real-time engines and commercial rendering.
            </p>
            <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[#262525] text-center">
              <div>
                <div className="font-display text-2xl font-extrabold text-[#fe1e34]">0.02mm</div>
                <div className="text-[10px] font-mono uppercase text-[#b5b2b2]">CAD TOLERANCE</div>
              </div>
              <div>
                <div className="font-display text-2xl font-extrabold text-[#fcfcfc]">100%</div>
                <div className="text-[10px] font-mono uppercase text-[#b5b2b2]">MANIFOLD MESHES</div>
              </div>
              <div>
                <div className="font-display text-2xl font-extrabold text-[#fcfcfc]">24–72h</div>
                <div className="text-[10px] font-mono uppercase text-[#b5b2b2]">FAST TURNAROUND</div>
              </div>
            </div>
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setAboutModalOpen(false);
                  setBriefSubmitted(false);
                  setBriefModalOpen(true);
                }}
                className="px-6 py-2.5 rounded-full bg-[#fe1e34] text-white text-xs font-mono font-extrabold uppercase tracking-wider"
              >
                COMMISSION A 3D PROJECT →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
