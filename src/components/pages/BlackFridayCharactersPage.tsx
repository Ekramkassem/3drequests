import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  ClientRequestRecord,
  PageType,
  PortfolioCategory,
  ProjectItem,
} from '../../types.ts';
import { usePortfolioCms } from '../../context/PortfolioCmsContext.tsx';
import {
  ImageAttachmentUploader,
  UploadedAttachmentInfo,
} from '../ui/ImageAttachmentUploader.tsx';
import { VektorSectorGallery } from '../portfolio/VektorSectorGallery.tsx';
import { soundFX } from '../../utils/soundFX.ts';
import {
  Flame,
  Check,
  CheckCircle2,
  Shield,
  ArrowRight,
  Tag,
  CreditCard,
  Lock,
  Award,
  X,
  Sparkles,
  Layers,
} from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';

interface BlackFridayCharactersPageProps {
  onNavigate: (page: PageType) => void;
  onSelectProject: (project: ProjectItem) => void;
  onOpenPortfolioSector?: (sectorId: PortfolioCategory) => void;
}

interface CountdownTimeLeft {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  targetLabel: string;
}

const PAYPAL_PUBLIC_CLIENT_ID =
  (import.meta.env.VITE_PAYPAL_CLIENT_ID as string | undefined)?.trim() ||
  'BAAd-nziQ99AhvqdT4IgV0IzAMUmoSCyb_J_PnzQfcj3avcX6BEa3ek2l3L_0MQWR_wzM_n2GSEmf6Bmtw';

interface PayPalJsButtonsInstance {
  render: (container: HTMLElement) => Promise<void>;
  close?: () => Promise<void>;
}

interface PayPalJsNamespace {
  Buttons?: (options: Record<string, unknown>) => PayPalJsButtonsInstance;
}

declare global {
  interface Window {
    paypal?: PayPalJsNamespace;
  }
}

function computeCountdownToNov30(): CountdownTimeLeft {
  const now = new Date();
  const currentYear = now.getFullYear();
  // Month 10 in JS Date is November (0-indexed: Jan=0 ... Nov=10)
  let target = new Date(currentYear, 10, 30, 23, 59, 59, 999);
  if (now.getTime() > target.getTime()) {
    target = new Date(currentYear + 1, 10, 30, 23, 59, 59, 999);
  }
  const diffMs = Math.max(0, target.getTime() - now.getTime());
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / (3600 * 24));
  const hours = Math.floor((totalSeconds % (3600 * 24)) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    days,
    hours,
    minutes,
    seconds,
    targetLabel: `NOVEMBER 30, ${target.getFullYear()} · 23:59`,
  };
}

const CHARACTER_DELIVERABLE_PRESETS = [
  {
    id: 'stl-figurine',
    title: '3D Printable Figurine / Statue',
    format: 'Watertight .STL / .3MF + Keyed Parts',
    discipline: '3D Sculpting & Print',
  },
  {
    id: 'game-ready',
    title: 'Game-Ready Character Asset',
    format: 'Clean Quad .FBX / .GLB + 4K/8K PBR',
    discipline: 'Character Design',
  },
  {
    id: 'collectible-toy',
    title: 'Collectible Vinyl / Designer Toy',
    format: 'High-Poly Sculpt + Turnaround Renders',
    discipline: '3D Sculpting',
  },
  {
    id: 'hero-bust',
    title: 'Character Bust & 8K Render',
    format: 'ZBrush Master + 8K Key Visuals',
    discipline: 'Character & Sculpt',
  },
];

const TOTAL_OFFER_SLOTS = 5;
const REMAINING_OFFER_SLOTS = 2;
const CLAIMED_OFFER_SLOTS = TOTAL_OFFER_SLOTS - REMAINING_OFFER_SLOTS;

const SLOT_STATUS_LIST = [
  { slotNum: '01', status: 'claimed' as const, label: 'TAKEN' },
  { slotNum: '02', status: 'claimed' as const, label: 'TAKEN' },
  { slotNum: '03', status: 'claimed' as const, label: 'TAKEN' },
  { slotNum: '04', status: 'open' as const, label: 'OPEN' },
  { slotNum: '05', status: 'open' as const, label: 'OPEN' },
];

interface PayPalReceiptData {
  orderId: string;
  captureId: string;
  amount: number;
  originalAmount: number;
  discountAmount: number;
  discountPercent: number;
  promoApplied: string | null;
  deliverableTitle: string;
  deliverableFormat: string;
  paymentMethod: string;
  paidAtMs: number;
}

const SECRET_99_PROMO_CODES = new Set(['TEST99']);

function formatDisplayPrice(val: number): string {
  return Number.isInteger(val) ? String(val) : val.toFixed(2);
}

function formatUsdFixed(val: number): string {
  return val.toFixed(2);
}

/**
 * Showroom-inspired 60fps RGB Neon Perimeter Edge-Light Canvas
 * (Matches DesignRequestModal glassmorphism & neon side lighting)
 */
const ShowroomEdgeGlowCanvas: React.FC<{
  pulseBoostRef: React.MutableRefObject<number>;
  reducedMotion: boolean;
  roundedClass?: string;
}> = ({ pulseBoostRef, reducedMotion, roundedClass = 'rounded-[24px]' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 128;
    const H = 96;
    canvas.width = W;
    canvas.height = H;
    const imgData = ctx.createImageData(W, H);
    const data = imgData.data;

    let rafId = 0;
    const startTime = performance.now();
    let lastTime = startTime;

    const renderFrame = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      pulseBoostRef.current = Math.max(0, pulseBoostRef.current * Math.pow(0.08, dt));
      const boost = 1 + pulseBoostRef.current * 0.95;
      const T = reducedMotion ? 1.4 : (now - startTime) * 0.0011;

      for (let py = 0; py < H; py++) {
        const ny = (py - H * 0.5) / H;
        const yEdge = Math.min(py, H - 1 - py);
        const yFactor = yEdge / (0.14 * H);

        for (let px = 0; px < W; px++) {
          const nx = (px - W * 0.5) / W;
          const xEdge = Math.min(px, W - 1 - px);
          const xFactor = xEdge / (0.15 * W);

          const k = Math.min(1, Math.max(0, Math.min(xFactor, yFactor)));
          const idx = (py * W + px) * 4;

          if (k >= 0.995) {
            data[idx] = 0;
            data[idx + 1] = 0;
            data[idx + 2] = 0;
            data[idx + 3] = 0;
            continue;
          }

          const mask = Math.pow(1 - k, 1.85);
          const ang = Math.atan2(ny, nx);

          const lr =
            0.5 +
            0.5 * (0.62 * Math.sin(2.0 * ang + 0.65 * T) + 0.38 * Math.sin(3.0 * ang - 0.45 * T + 1.7));
          const lg =
            0.5 +
            0.5 * (0.62 * Math.sin(2.0 * ang - 0.52 * T + 2.3) + 0.38 * Math.sin(ang - 0.36 * T + 4.1));
          const lb =
            0.5 +
            0.5 * (0.62 * Math.sin(ang + 0.44 * T + 4.6) + 0.38 * Math.sin(3.0 * ang + 0.58 * T + 0.9));

          const smooth = (edge0: number, edge1: number, x: number) => {
            const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
            return t * t * (3 - 2 * t);
          };

          const R = smooth(0.28, 0.88, lr);
          const G = smooth(0.32, 0.9, lg) * (1 - 0.6 * R);
          const B = smooth(0.28, 0.9, lb);

          const outR = Math.min(255, Math.round((R * 255 + 52) * mask * 0.72 * boost));
          const outG = Math.min(255, Math.round((G * 215 + 34) * mask * 0.58 * boost));
          const outB = Math.min(255, Math.round((B * 255 + 88) * mask * 0.68 * boost));
          const outA = Math.min(255, Math.round(mask * 195 * boost));

          data[idx] = outR;
          data[idx + 1] = outG;
          data[idx + 2] = outB;
          data[idx + 3] = outA;
        }
      }

      ctx.putImageData(imgData, 0, 0);
      if (!reducedMotion) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [pulseBoostRef, reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 w-full h-full ${roundedClass} opacity-95 mix-blend-screen z-10`}
    />
  );
};

/**
 * Scramble-Decode Animated Text Component for Dynamic Showroom Typography
 */
const SCRAMBLE_GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#';

const GlitchDecodeText: React.FC<{
  text: string;
  triggerKey?: string | number;
  className?: string;
  reducedMotion: boolean;
}> = ({ text, triggerKey = 0, className = '', reducedMotion }) => {
  const [display, setDisplay] = useState<string>(text);
  const [glitching, setGlitching] = useState<boolean>(false);

  useEffect(() => {
    if (reducedMotion) {
      setDisplay(text);
      setGlitching(false);
      return;
    }

    setGlitching(true);
    let frame = 0;
    const totalFrames = 12;
    const interval = window.setInterval(() => {
      frame += 1;
      const lockedChars = Math.floor((frame / totalFrames) * text.length);
      if (frame >= totalFrames) {
        setDisplay(text);
        setGlitching(false);
        window.clearInterval(interval);
        return;
      }
      const next = text
        .split('')
        .map((ch, idx) => {
          if (ch === ' ' || ch === '·' || ch === '&' || ch === '.' || ch === '$') return ch;
          if (idx < lockedChars) return ch;
          if (idx < lockedChars + 5) {
            return SCRAMBLE_GLYPHS[(idx * 7 + frame * 5) % SCRAMBLE_GLYPHS.length];
          }
          return ch;
        })
        .join('');
      setDisplay(next);
    }, 26);

    return () => window.clearInterval(interval);
  }, [text, triggerKey, reducedMotion]);

  return (
    <span className={`${className} ${glitching ? 'glitch-text-active' : ''}`}>
      {display}
    </span>
  );
};

/**
 * Brief Showroom Block-Reveal & Chromatic Glitch Sweep flashed on form interactions
 */
const GlitchTransitionSweep: React.FC<{ burstKey: number; reducedMotion: boolean }> = ({
  burstKey,
  reducedMotion,
}) => {
  if (reducedMotion || burstKey === 0) return null;
  return (
    <div
      key={burstKey}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden rounded-[26px]"
    >
      <div className="animate-showroom-glitch absolute inset-0 bg-gradient-to-r from-[#fe1e34]/22 via-[#22d3ee]/16 to-[#6366f1]/22 mix-blend-screen" />
      <motion.div
        initial={{ opacity: 0.42 }}
        animate={{ opacity: 0 }}
        transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
        className="absolute inset-0 grid grid-cols-5 grid-rows-4 gap-1 p-3"
      >
        {Array.from({ length: 20 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-[4px]"
            style={{
              backgroundColor:
                (idx + burstKey) % 5 === 0
                  ? 'rgba(254, 30, 52, 0.14)'
                  : (idx + burstKey) % 7 === 0
                    ? 'rgba(34, 211, 238, 0.12)'
                    : 'transparent',
            }}
          />
        ))}
      </motion.div>
    </div>
  );
};

export const BlackFridayCharactersPage: React.FC<BlackFridayCharactersPageProps> = ({
  onSelectProject,
}) => {
  const shouldReduceMotion = Boolean(useReducedMotion());
  const {
    publishedProjects,
    publishedSectors,
    isLoadingPortfolio,
    fetchError,
    retrySync,
    defaultRecipientEmail,
    submitClientRequest,
  } = usePortfolioCms();

  // 1. Live Character Design sector & projects synced directly with the CRM database
  const characterSector = useMemo(
    () =>
      publishedSectors.find((s) => s.id === 'character') || {
        id: 'character',
        label: 'Characters',
        subtitle: '3D Characters, Collectibles & Figurines',
      },
    [publishedSectors]
  );

  const characterProjects = useMemo(() => {
    const matches = publishedProjects.filter((p) => p.category === 'character');
    return matches.length > 0 ? matches : publishedProjects.slice(0, 8);
  }, [publishedProjects]);

  const characterGalleryCategories = useMemo(
    () => [
      {
        id: 'character' as PortfolioCategory,
        label: characterSector.label || 'Characters',
        count: characterProjects.length,
        subtitle: characterSector.subtitle || '3D Characters & Collectibles',
      },
    ],
    [characterSector, characterProjects.length]
  );

  // 2. Live 3D Sculpting sector & projects synced directly with the CRM database
  const sculptingSector = useMemo(
    () =>
      publishedSectors.find(
        (s) =>
          s.id !== 'character' &&
          (s.id.toLowerCase().includes('sculpt') || s.label.toLowerCase().includes('sculpt'))
      ) ||
      publishedSectors.find((s) => s.id === '3dprint') || {
        id: '3dprint',
        label: '3D Sculpting',
        subtitle: 'Digital Sculpting, Statues & Printable Collectibles',
      },
    [publishedSectors]
  );

  const sculptingProjects = useMemo(() => {
    const matches = publishedProjects.filter(
      (p) => p.category === sculptingSector.id || p.category === '3dprint'
    );
    return matches.length > 0 ? matches : publishedProjects.slice(0, 8);
  }, [publishedProjects, sculptingSector.id]);

  const sculptingGalleryCategories = useMemo(
    () => [
      {
        id: (sculptingSector.id || '3dprint') as PortfolioCategory,
        label: sculptingSector.label || '3D Sculpting',
        count: sculptingProjects.length,
        subtitle: sculptingSector.subtitle || 'Digital Sculpting & 3D Print Masters',
      },
    ],
    [sculptingSector, sculptingProjects.length]
  );

  const characterScrollDeltaRef = useRef<number>(0);
  const sculptingScrollDeltaRef = useRef<number>(0);

  // Interactive Neon Edge Pulse & Glitch Burst State (for Counter & Form)
  const counterPulseBoostRef = useRef<number>(0.4);
  const formPulseBoostRef = useRef<number>(0.6);
  const [glitchBurstKey, setGlitchBurstKey] = useState<number>(0);
  const [decodeCycle, setDecodeCycle] = useState<number>(1);

  const triggerFormNeonPulse = useCallback((strength = 0.85, withGlitch = false) => {
    formPulseBoostRef.current = Math.min(1.25, Math.max(formPulseBoostRef.current, strength));
    counterPulseBoostRef.current = Math.min(1.1, Math.max(counterPulseBoostRef.current, strength * 0.7));
    if (withGlitch) {
      setGlitchBurstKey((k) => k + 1);
      setDecodeCycle((c) => c + 1);
    }
  }, []);

  // Live Countdown Timer ending November 30
  const [countdown, setCountdown] = useState<CountdownTimeLeft>(() => computeCountdownToNov30());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setCountdown(computeCountdownToNov30());
      counterPulseBoostRef.current = Math.max(counterPulseBoostRef.current, 0.28);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Redeemable Code "BF60" (60% OFF -> $100) + Secret 99% OFF ("BF99" -> $2.50) state
  const [promoInput, setPromoInput] = useState<string>('BF60');
  const [appliedPromo, setAppliedPromo] = useState<string | null>('BF60');
  const [promoMessage, setPromoMessage] = useState<string>(
    'Code BF60 applied — 60% OFF ($100.00 instead of $250.00) active.'
  );
  const [promoError, setPromoError] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  const originalPrice = 250;
  const isBf60Active = appliedPromo === 'BF60';
  const isSecret99Active = Boolean(appliedPromo && SECRET_99_PROMO_CODES.has(appliedPromo));
  const isDiscountActive = isBf60Active || isSecret99Active;
  const discountPercent = isSecret99Active ? 99 : isBf60Active ? 60 : 0;
  const activePrice = isSecret99Active ? 0.5 : isBf60Active ? 100 : originalPrice;
  const savingsAmount = isSecret99Active ? 249.5 : isBf60Active ? 150 : 0;

  // Custom Design Request ("Your Idea & Info") State
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    CHARACTER_DELIVERABLE_PRESETS[0].id
  );
  const [characterIdea, setCharacterIdea] = useState<string>('');
  const [attachmentSummary, setAttachmentSummary] = useState<string>('');
  const [attachmentInfo, setAttachmentInfo] = useState<UploadedAttachmentInfo | null>(null);
  const [clientName, setClientName] = useState<string>('');
  const [clientEmail, setClientEmail] = useState<string>('');
  const [clientHandle, setClientHandle] = useState<string>('');
  const [requiresNda, setRequiresNda] = useState<boolean>(true);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // PayPal Official Checkout state
  const [paypalModalOpen, setPaypalModalOpen] = useState<boolean>(false);
  const [isCreatingOrder] = useState<boolean>(false);
  const [isCapturingOrder, setIsCapturingOrder] = useState<boolean>(false);
  const [activeOrderId, setActiveOrderId] = useState<string>('');
  const [paypalClientId, setPaypalClientId] = useState<string>(PAYPAL_PUBLIC_CLIENT_ID);
  const [paypalSdkReady, setPaypalSdkReady] = useState<boolean>(false);
  const [paypalSdkError, setPaypalSdkError] = useState<string>('');
  const [checkoutError, setCheckoutError] = useState<string>('');

  // Completed Order & Request Receipt
  const [completedRecord, setCompletedRecord] = useState<ClientRequestRecord | null>(null);
  const [paypalReceipt, setPaypalReceipt] = useState<PayPalReceiptData | null>(null);

  const checkoutSectionRef = useRef<HTMLElement>(null);
  const manifestoSectionRef = useRef<HTMLElement>(null);
  const [manifestoProgress, setManifestoProgress] = useState<number>(0);
  const ideaTextareaRef = useRef<HTMLTextAreaElement>(null);
  const paypalButtonsContainerRef = useRef<HTMLDivElement>(null);

  // Scroll-scrubbed word-by-word illumination progress for Section 1B (like Home Page PrecisionManifestoSection)
  useEffect(() => {
    if (shouldReduceMotion) {
      setManifestoProgress(1);
      return;
    }

    let rafId: number | null = null;
    const updateScroll = () => {
      if (!manifestoSectionRef.current) return;
      const rect = manifestoSectionRef.current.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const raw = (vh * 0.86 - rect.top) / (rect.height * 0.78);
      const clamped = Math.min(Math.max(raw, 0), 1);
      setManifestoProgress(clamped);
    };

    const onScroll = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(updateScroll);
    };

    updateScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [shouldReduceMotion]);

  useEffect(() => {
    fetch('/api/paypal/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (typeof data?.clientId === 'string' && data.clientId.trim().length > 20) {
          setPaypalClientId(data.clientId.trim());
        }
      })
      .catch(() => {});
  }, []);

  // Dynamically load the official PayPal JavaScript SDK
  useEffect(() => {
    if (!paypalClientId) return;
    const expectedSrc = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(
      paypalClientId
    )}&currency=USD&intent=capture&components=buttons`;

    const existingScript = document.getElementById('paypal-official-js-sdk') as HTMLScriptElement | null;
    if (existingScript) {
      if (existingScript.src === expectedSrc) {
        if (window.paypal?.Buttons) {
          setPaypalSdkReady(true);
          return;
        }
        const handleLoad = () => setPaypalSdkReady(Boolean(window.paypal?.Buttons));
        existingScript.addEventListener('load', handleLoad);
        return () => existingScript.removeEventListener('load', handleLoad);
      }
      existingScript.remove();
      delete window.paypal;
      setPaypalSdkReady(false);
    }

    const script = document.createElement('script');
    script.id = 'paypal-official-js-sdk';
    script.src = expectedSrc;
    script.async = true;
    script.onload = () => {
      setPaypalSdkReady(Boolean(window.paypal?.Buttons));
      setPaypalSdkError('');
    };
    script.onerror = () => {
      setPaypalSdkError('PayPal checkout script was blocked by browser extensions.');
    };
    document.body.appendChild(script);
  }, [paypalClientId]);

  const heroCtaRef = useRef<HTMLButtonElement | null>(null);
  const morphPortalBtnRef = useRef<HTMLButtonElement | null>(null);
  const morphInlineLabelRef = useRef<HTMLSpanElement | null>(null);
  const morphCircleLabelRef = useRef<HTMLSpanElement | null>(null);
  const morphRingRef = useRef<HTMLSpanElement | null>(null);
  const dismissedByClickRef = useRef(false);
  const clickScrollLockUntilRef = useRef(0);
  const [isMorphDetached, setIsMorphDetached] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let rafId = 0;
    let isFirstFrame = true;
    let isFloating = false;
    let currentP = 0;
    let animFromP = 0;
    let animToP = 0;
    let animStartTime = 0;
    let animDuration = 460;
    let visibilityP = 1;
    let detachedState = false;
    let isHovered = false;
    let lastScrollY = window.scrollY || window.pageYOffset || 0;
    let launchRect: { x: number; y: number; w: number; h: number } | null = null;
    const startTime = performance.now();

    const portalBtn = morphPortalBtnRef.current;
    const onEnter = () => {
      isHovered = true;
    };
    const onLeave = () => {
      isHovered = false;
    };
    portalBtn?.addEventListener('mouseenter', onEnter);
    portalBtn?.addEventListener('mouseleave', onLeave);

    const tick = (now: number) => {
      const btn = morphPortalBtnRef.current;
      const anchor = heroCtaRef.current;
      const inlineLabel = morphInlineLabelRef.current;
      const circleLabel = morphCircleLabelRef.current;
      const ringEl = morphRingRef.current;
      const anchorRect = anchor?.getBoundingClientRect();
      const checkoutRect = checkoutSectionRef.current?.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const currentScrollY = window.scrollY || window.pageYOffset || 0;

      // Once at or past the reservation form, the button has done its job and hides
      const isAtForm = checkoutRect ? checkoutRect.top < vh * 0.78 : false;

      // Only re-enable after a click once the user actively scrolls back UP away from the form
      if (
        dismissedByClickRef.current &&
        now > clickScrollLockUntilRef.current &&
        !isAtForm &&
        currentScrollY < lastScrollY - 2
      ) {
        dismissedByClickRef.current = false;
      }
      lastScrollY = currentScrollY;

      if (anchorRect) {
        // Binary threshold with hysteresis in the upper half of the viewport:
        // one scroll past the trigger plays the complete morph to circle,
        // one scroll back up plays the complete morph back to the inline button.
        const enterFloatY = vh * 0.30;
        const exitFloatY = vh * 0.36;
        const minLaunchY = Math.max(72, vh * 0.10);

        if (isFirstFrame) {
          isFirstFrame = false;
          if (anchorRect.top < enterFloatY) {
            isFloating = true;
            currentP = 1;
            animFromP = 1;
            animToP = 1;
          }
        } else if (!isFloating && anchorRect.top < enterFloatY) {
          isFloating = true;
          animFromP = currentP;
          animToP = 1;
          animStartTime = now;
          animDuration = 460;
          launchRect = {
            x: anchorRect.left,
            y: Math.max(anchorRect.top, minLaunchY),
            w: Math.max(anchorRect.width, 160),
            h: Math.max(anchorRect.height, 42),
          };
        } else if (isFloating && anchorRect.top > exitFloatY) {
          isFloating = false;
          dismissedByClickRef.current = false;
          animFromP = currentP;
          animToP = 0;
          animStartTime = now;
          animDuration = 400;
          launchRect = null;
        }
      }

      // Smooth time-based transition (never pauses halfway on partial scroll)
      if (shouldReduceMotion) {
        currentP = animToP;
      } else if (currentP !== animToP) {
        const rawT = Math.min(1, Math.max(0, (now - animStartTime) / animDuration));
        const easedT =
          rawT < 0.5
            ? 4 * rawT * rawT * rawT
            : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
        currentP = animFromP + (animToP - animFromP) * easedT;
        if (rawT >= 1) {
          currentP = animToP;
        }
      }

      const shouldHideFloating = paypalModalOpen || isAtForm || dismissedByClickRef.current;
      const targetVis = shouldHideFloating ? 0 : 1;
      if (shouldReduceMotion) {
        visibilityP = targetVis;
      } else {
        const visDiff = targetVis - visibilityP;
        if (Math.abs(visDiff) < 0.005) {
          visibilityP = targetVis;
        } else {
          visibilityP += visDiff * 0.18;
        }
      }

      const shouldDetach = currentP > 0.002 || isFloating;
      if (shouldDetach !== detachedState) {
        detachedState = shouldDetach;
        setIsMorphDetached(shouldDetach);
      }

      if (btn && anchorRect) {
        if (!shouldDetach || visibilityP <= 0.01) {
          btn.style.opacity = '0';
          btn.style.pointerEvents = 'none';
        } else {
          const isMobile = window.innerWidth < 640;
          const circleSize = isMobile ? 70 : 76;
          const margin = isMobile ? 20 : 28;
          const minLaunchY = Math.max(72, vh * 0.10);

          const e = currentP;

          // When launching into the circle, fly smoothly from the captured launch spot.
          // When returning back up, track the live inline anchor so it lands pixel-perfectly.
          const origin =
            isFloating && launchRect
              ? launchRect
              : {
                  x: anchorRect.left,
                  y: Math.max(anchorRect.top, minLaunchY),
                  w: Math.max(anchorRect.width, 160),
                  h: Math.max(anchorRect.height, 42),
                };

          const endX = margin;
          const endY = vh - circleSize - margin;

          const floatBob =
            !shouldReduceMotion && currentP > 0.95
              ? Math.sin((now - startTime) * 0.0026) * 3.5 * ((currentP - 0.95) / 0.05)
              : 0;

          const x = origin.x + (endX - origin.x) * e;
          const y = origin.y + (endY - origin.y) * e + floatBob;
          const w = origin.w + (circleSize - origin.w) * e;
          const h = origin.h + (circleSize - origin.h) * e;
          const r = 14 + (circleSize / 2 - 14) * e;
          const hoverScale = isHovered ? 1.07 : 1;
          const appearScale = 0.78 + 0.22 * visibilityP;

          btn.style.opacity = visibilityP.toFixed(3);
          btn.style.pointerEvents = visibilityP > 0.5 ? 'auto' : 'none';
          btn.style.width = `${w.toFixed(2)}px`;
          btn.style.height = `${h.toFixed(2)}px`;
          btn.style.borderRadius = `${r.toFixed(2)}px`;
          btn.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${(hoverScale * appearScale).toFixed(3)})`;

          if (ringEl) {
            ringEl.style.borderRadius = `${r.toFixed(2)}px`;
          }

          // Cross-fade labels smoothly across the midpoint of the morph
          if (inlineLabel) {
            const inlineAlpha = Math.max(0, 1 - e / 0.42);
            inlineLabel.style.opacity = inlineAlpha.toFixed(3);
            inlineLabel.style.transform = `scale(${(0.86 + 0.14 * inlineAlpha).toFixed(3)})`;
          }
          if (circleLabel) {
            const circleAlpha = Math.max(0, Math.min(1, (e - 0.38) / 0.44));
            circleLabel.style.opacity = circleAlpha.toFixed(3);
            circleLabel.style.transform = `scale(${(0.78 + 0.22 * circleAlpha).toFixed(3)})`;
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      portalBtn?.removeEventListener('mouseenter', onEnter);
      portalBtn?.removeEventListener('mouseleave', onLeave);
    };
  }, [paypalModalOpen, shouldReduceMotion]);

  const scrollToCheckout = useCallback(() => {
    soundFX.playSelect();
    dismissedByClickRef.current = true;
    clickScrollLockUntilRef.current = performance.now() + 900;
    triggerFormNeonPulse(1.0, true);
    checkoutSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => {
      ideaTextareaRef.current?.focus();
    }, 650);
  }, [triggerFormNeonPulse]);

  const handlePromoInputChange = (rawVal: string) => {
    const nextVal = rawVal.toUpperCase();
    setPromoInput(nextVal);
    const trimmed = nextVal.trim();

    if (!trimmed) {
      if (appliedPromo !== null) {
        soundFX.playStep(-1);
      }
      setAppliedPromo(null);
      setPromoError('');
      setPromoMessage('No code applied — standard $250.00 rate active.');
      return;
    }

    // If user edits the input away from the currently applied code, revert to normal $250 price until a valid code is applied
    if (appliedPromo && trimmed !== appliedPromo) {
      setAppliedPromo(null);
      setPromoError('');
      setPromoMessage('Standard $250.00 rate active — click Apply to validate code.');
    }
  };

  const handleClearPromoCode = () => {
    soundFX.playStep(-1);
    triggerFormNeonPulse(0.55, false);
    setPromoInput('');
    setAppliedPromo(null);
    setPromoError('');
    setPromoMessage('Code removed — standard $250.00 rate active.');
  };

  const handleApplyPromoCode = (codeToApply?: string) => {
    const raw = (codeToApply ?? promoInput).trim().toUpperCase();
    setPromoInput(raw);
    if (raw === 'BF60') {
      soundFX.playPowerup(true);
      triggerFormNeonPulse(0.95, true);
      setAppliedPromo('BF60');
      setPromoError('');
      setPromoMessage('Code BF60 applied — 60% OFF ($100.00 instead of $250.00) active.');
    } else if (SECRET_99_PROMO_CODES.has(raw)) {
      soundFX.playPowerup(true);
      triggerFormNeonPulse(1.05, true);
      setAppliedPromo(raw);
      setPromoError('');
      setPromoMessage(`Code ${raw} applied — $0.50 test price (instead of $250.00) active.`);
    } else if (!raw) {
      soundFX.playStep(-1);
      triggerFormNeonPulse(0.6, false);
      setAppliedPromo(null);
      setPromoError('');
      setPromoMessage('Standard $250.00 rate active. Enter BF60 for 60% OFF ($100.00).');
    } else {
      soundFX.playStep(-1);
      triggerFormNeonPulse(0.7, true);
      setAppliedPromo(null);
      setPromoMessage('');
      setPromoError(`Invalid code "${raw}" — price reverted to standard $250.00.`);
    }
  };

  const handleCopyAndRedeemCode = () => {
    soundFX.playPowerup(true);
    navigator.clipboard?.writeText('BF60');
    setCopiedCode(true);
    handleApplyPromoCode('BF60');
    window.setTimeout(() => setCopiedCode(false), 2400);
  };

  const validateBeforeCheckout = (): boolean => {
    const errs: Record<string, string> = {};
    if (characterIdea.trim().length < 15) {
      errs.characterIdea = 'Please describe your character or 3D sculpting idea (at least 15 characters).';
    }
    if (clientName.trim().length < 2) {
      errs.clientName = 'Please enter your name.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail.trim())) {
      errs.clientEmail = 'Please enter a valid email address.';
    }
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) {
      soundFX.playStep(-1);
      triggerFormNeonPulse(0.8, true);
      return false;
    }
    return true;
  };

  const handleInitiatePayPalCheckout = () => {
    if (!validateBeforeCheckout()) {
      checkoutSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    soundFX.playSelect();
    triggerFormNeonPulse(1.0, true);
    setCheckoutError('');
    setActiveOrderId('');
    setPaypalModalOpen(true);
  };

  const finalizeCommissionOrder = useCallback(
    async (params: {
      orderId: string;
      captureId: string;
      paidAmount: number;
      paymentMethodLabel: string;
      paidAtMs?: number;
    }) => {
      const activePreset =
        CHARACTER_DELIVERABLE_PRESETS.find((p) => p.id === selectedPresetId) ||
        CHARACTER_DELIVERABLE_PRESETS[0];

      const refCode = `BF60-${Math.floor(100000 + Math.random() * 900000)}`;
      const promoSummaryLabel = isDiscountActive
        ? `CODE ${appliedPromo} APPLIED ($${formatUsdFixed(params.paidAmount)} / ${discountPercent}% OFF)`
        : 'STANDARD ($250.00)';
      const detailedDescription = `[BLACK FRIDAY CHARACTER & 3D SCULPTING COMMISSION · ${promoSummaryLabel} · PAYPAL TXN ${params.captureId}]\nDeliverable Style: ${activePreset.title} (${
        activePreset.format
      })\n\nProject Idea & Brief:\n${characterIdea.trim()}`.slice(0, 3900);

      const submitRes = await submitClientRequest({
        referenceCode: refCode,
        source: 'request-modal',
        sectorId: 'character',
        sectorLabel: `${characterSector.label || 'Characters'} & ${
          sculptingSector.label || '3D Sculpting'
        }`,
        projectType: `Black Friday Character & 3D Sculpt — ${activePreset.title}`,
        executionTier: isDiscountActive
          ? `Black Friday Special ($${formatUsdFixed(params.paidAmount)} · Code ${appliedPromo} · ${discountPercent}% OFF)`
          : 'Standard Character Sculpt ($250.00)',
        addons: [
          activePreset.format,
          '2 Free Sculpt Revision Rounds',
          '100% Commercial IP Ownership',
          `PayPal Order ${params.orderId}`,
        ],
        budgetRange: `$${formatUsdFixed(params.paidAmount)} USD (Paid via PayPal${
          isDiscountActive ? ` · Code ${appliedPromo} ${discountPercent}% OFF from $250.00` : ''
        })`,
        desiredTimeline: 'Priority Black Friday Production Slot',
        projectDescription: detailedDescription,
        fileAttachmentName: attachmentSummary || undefined,
        fileAttachmentDataUrl: attachmentInfo?.previewDataUrl || undefined,
        requiresNda,
        name: clientName.trim(),
        email: clientEmail.trim(),
        company: 'Black Friday Commission',
        preferredChannel: clientHandle.trim() || 'Email Direct',
        recipientEmail: defaultRecipientEmail,
      });

      soundFX.playLaunchSuccess();
      triggerFormNeonPulse(1.2, true);
      setPaypalReceipt({
        orderId: params.orderId,
        captureId: params.captureId,
        amount: params.paidAmount,
        originalAmount: originalPrice,
        discountAmount: savingsAmount,
        discountPercent,
        promoApplied: appliedPromo,
        deliverableTitle: activePreset.title,
        deliverableFormat: activePreset.format,
        paymentMethod: params.paymentMethodLabel,
        paidAtMs: params.paidAtMs || Date.now(),
      });
      if (submitRes.record) {
        setCompletedRecord(submitRes.record);
      }
      setPaypalModalOpen(false);
    },
    [
      selectedPresetId,
      isDiscountActive,
      appliedPromo,
      discountPercent,
      savingsAmount,
      characterIdea,
      submitClientRequest,
      characterSector.label,
      sculptingSector.label,
      attachmentSummary,
      attachmentInfo,
      requiresNda,
      clientName,
      clientEmail,
      clientHandle,
      defaultRecipientEmail,
      triggerFormNeonPulse,
      originalPrice,
    ]
  );

  // Lock background page scroll while PayPal Checkout popup is open
  useEffect(() => {
    if (!paypalModalOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [paypalModalOpen]);

  const latestOrderIdRef = useRef<string>('');
  const checkoutPayloadRef = useRef({
    selectedPresetId,
    appliedPromo,
    characterIdea,
    clientName,
    clientEmail,
    activePrice,
    finalizeCommissionOrder,
  });

  useEffect(() => {
    checkoutPayloadRef.current = {
      selectedPresetId,
      appliedPromo,
      characterIdea,
      clientName,
      clientEmail,
      activePrice,
      finalizeCommissionOrder,
    };
  }, [
    selectedPresetId,
    appliedPromo,
    characterIdea,
    clientName,
    clientEmail,
    activePrice,
    finalizeCommissionOrder,
  ]);

  // Render official PayPal JS SDK Buttons ONCE when the checkout modal opens
  useEffect(() => {
    if (!paypalModalOpen || !paypalSdkReady || !window.paypal?.Buttons) {
      return;
    }
    const container = paypalButtonsContainerRef.current;
    if (!container) return;

    container.innerHTML = '';

    let buttonsInstance: PayPalJsButtonsInstance | null = null;
    try {
      buttonsInstance = window.paypal.Buttons({
        style: {
          layout: 'vertical',
          color: 'gold',
          shape: 'rect',
          label: 'pay',
          height: 45,
        },
        createOrder: async () => {
          const ctx = checkoutPayloadRef.current;
          const activePreset =
            CHARACTER_DELIVERABLE_PRESETS.find((p) => p.id === ctx.selectedPresetId) ||
            CHARACTER_DELIVERABLE_PRESETS[0];

          setCheckoutError('');
          try {
            const res = await fetch('/api/paypal/create-order', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                promoCode: ctx.appliedPromo || '',
                characterIdea: ctx.characterIdea.trim(),
                deliverableStyle: activePreset.title,
                buyerName: ctx.clientName.trim(),
                buyerEmail: ctx.clientEmail.trim(),
              }),
            });
            const data = await res.json();
            if (!res.ok || !data?.ok || !data?.orderId) {
              throw new Error(data?.error || 'Could not initialize PayPal order.');
            }
            latestOrderIdRef.current = data.orderId;
            setActiveOrderId(data.orderId);
            return data.orderId as string;
          } catch (err) {
            const msg =
              err instanceof Error ? err.message : 'Failed to create PayPal order.';
            setCheckoutError(msg);
            throw err;
          }
        },
        onApprove: async (data: { orderID?: string; paymentSource?: string }) => {
          const ctx = checkoutPayloadRef.current;
          const approvedOrderId = data.orderID || latestOrderIdRef.current;
          setIsCapturingOrder(true);
          setCheckoutError('');
          try {
            const capRes = await fetch('/api/paypal/capture-order', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                orderId: approvedOrderId,
                promoCode: ctx.appliedPromo || '',
                payerEmail: ctx.clientEmail.trim(),
                paymentMethod:
                  data.paymentSource === 'card'
                    ? 'PayPal Debit or Credit Card'
                    : 'PayPal Official Checkout',
              }),
            });
            const capData = await capRes.json();
            if (!capRes.ok || !capData?.ok) {
              throw new Error(
                capData?.error || 'PayPal could not complete payment capture.'
              );
            }

            await ctx.finalizeCommissionOrder({
              orderId: capData.orderId || approvedOrderId,
              captureId: capData.captureId,
              paidAmount: capData.amount ?? ctx.activePrice,
              paymentMethodLabel:
                data.paymentSource === 'card'
                  ? 'PayPal Debit or Credit Card'
                  : 'PayPal Official Checkout',
              paidAtMs: capData.paidAtMs || Date.now(),
            });
          } catch (err) {
            setCheckoutError(
              err instanceof Error
                ? err.message
                : 'Payment capture could not be completed. Please try again.'
            );
          } finally {
            setIsCapturingOrder(false);
          }
        },
        onError: (err: unknown) => {
          const rawMsg = err instanceof Error ? err.message : String(err || '');
          setCheckoutError(
            rawMsg || 'PayPal checkout could not be completed. Please try again.'
          );
        },
      });

      if (buttonsInstance && container) {
        buttonsInstance.render(container).catch(() => {});
      }
    } catch {
      // Handled by SDK error state
    }

    return () => {
      if (buttonsInstance?.close) {
        buttonsInstance.close().catch(() => {});
      }
    };
  }, [paypalModalOpen, paypalSdkReady]);

  const heroTitleWords = ['CUSTOM', '3D', 'CHARACTER', '&', 'SCULPT', 'FOR'];

  return (
    <div
      id="black-friday-characters-page"
      className="relative min-h-screen pt-20 sm:pt-28 pb-24 overflow-x-clip text-[#fcfcfc]"
    >
      {/* Ambient Showroom Neon Side Light Rails (Left Crimson, Right Cyan) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-y-0 left-0 w-20 sm:w-40 z-0 opacity-75"
        style={{
          background:
            'radial-gradient(ellipse at 0% 50%, rgba(254,30,52,0.28) 0%, rgba(254,30,52,0.06) 52%, transparent 82%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-y-0 right-0 w-20 sm:w-40 z-0 opacity-70"
        style={{
          background:
            'radial-gradient(ellipse at 100% 50%, rgba(34,211,238,0.24) 0%, rgba(34,211,238,0.05) 52%, transparent 82%)',
        }}
      />

      {/* =====================================================================
          SECTION 1 — ANIMATED BLACK FRIDAY HERO, GLASSMORPHIC NOVEMBER 30 COUNTER
          & GLOWING 2/5 SLOTS AVAILABILITY TRACKER
      ===================================================================== */}
      <motion.section
        initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 36, scale: 0.985 }}
        whileInView={{ opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: false, amount: 0.14, margin: '-40px 0px -40px 0px' }}
        transition={{ duration: 0.68, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-7xl mx-auto px-4 sm:px-8 relative z-10 pt-2 sm:pt-4"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-9 items-stretch">
          {/* Left 7 Columns: Animated Headline, Frosted Glass Price Card & Compact Selected CTA */}
          <motion.div
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, x: -28, y: 20, filter: 'blur(6px)' }}
            whileInView={{ opacity: 1, x: 0, y: 0, filter: 'blur(0px)' }}
            viewport={{ once: false, amount: 0.2 }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-7 flex flex-col justify-between space-y-6"
          >
            <div className="space-y-4 sm:space-y-5">
              {/* Animated Kicker Row */}
              <motion.div
                initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, x: -18 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: false, amount: 0.5 }}
                transition={{ duration: 0.5, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-wrap items-center gap-2 text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.2em] text-[#d4d2d9]"
              >
                <span className="text-[#fe1e34] font-extrabold">
                  <GlitchDecodeText
                    text="BLACK FRIDAY · CHARACTER DESIGN & 3D SCULPTING"
                    triggerKey={decodeCycle}
                    reducedMotion={shouldReduceMotion}
                  />
                </span>
                <span className="text-white/30">·</span>
                <span className="text-[#22d3ee] font-bold">60% OFF SPECIAL</span>
              </motion.div>

              {/* Staggered Word-by-Word Animated Display Headline */}
              <h1 className="font-display text-[clamp(1.75rem,4.4vw,4.1rem)] font-extrabold tracking-[-0.04em] leading-[0.94] uppercase text-[#fcfcfc] [text-wrap:balance]">
                {heroTitleWords.map((word, idx) => (
                  <motion.span
                    key={word}
                    initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 18, filter: 'blur(6px)' }}
                    whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    viewport={{ once: false, amount: 0.4 }}
                    transition={{
                      duration: 0.5,
                      delay: 0.05 * idx,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className="inline-block mr-[0.24em]"
                  >
                    {word}
                  </motion.span>
                ))}
                <motion.span
                  key={`hero-title-price-${activePrice}`}
                  initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.82 }}
                  whileInView={{ opacity: 1, scale: 1 }}
                  viewport={{ once: false, amount: 0.4 }}
                  transition={{ duration: 0.55, delay: 0.32, type: 'spring', stiffness: 320 }}
                  className="inline-block text-[#fe1e34] drop-shadow-[0_0_28px_rgba(254,30,52,0.65)] mr-[0.22em]"
                >
                  ${formatDisplayPrice(activePrice)}
                </motion.span>
                {isDiscountActive && (
                  <motion.span
                    initial={{ opacity: 0 }}
                    whileInView={{ opacity: 1 }}
                    viewport={{ once: false, amount: 0.4 }}
                    transition={{ duration: 0.5, delay: 0.4 }}
                    className="inline-block text-[#7e7a8c] line-through font-bold text-xl sm:text-4xl xl:text-5xl align-middle"
                  >
                    $250
                  </motion.span>
                )}
              </h1>

              <motion.p
                initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 16, filter: 'blur(4px)' }}
                whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                viewport={{ once: false, amount: 0.35 }}
                transition={{ duration: 0.58, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
                className="text-sm sm:text-base text-[#d4d1de] leading-relaxed max-w-2xl"
              >
                A custom, production-grade 3D character or collectible sculpt typically starts at{' '}
                <span className="text-white/70 line-through">$250+</span>. For Black Friday, we are
                opening{' '}
                <strong className="text-[#22d3ee] font-semibold">
                  5 dedicated studio slots at $100 flat (60% OFF with code BF60)
                </strong>
                . Receive a bespoke, sculpted-from-scratch{' '}
                <strong className="text-white font-semibold">watertight .STL for 3D printing</strong>
                , rig-ready{' '}
                <strong className="text-white font-semibold">.FBX / .GLB for games</strong>, or{' '}
                <strong className="text-white font-semibold">collectible statue &amp; bust</strong>{' '}
                — complete with 2 revision rounds and 100% commercial IP ownership.
              </motion.p>
            </div>

            {/* Frosted Glassmorphism Price Monument + Redeemable Code BF60 + Compact CTA Button */}
            <motion.div
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 24, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={{ once: false, amount: 0.25 }}
              transition={{ duration: 0.62, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="relative rounded-[22px] bg-[#0b0a12]/38 bg-gradient-to-br from-white/[0.12] via-[#0c0b14]/32 to-[#07070c]/46 backdrop-blur-2xl backdrop-saturate-150 border border-white/[0.22] p-5 sm:p-7 shadow-[0_28px_80px_rgba(0,0,0,0.55),inset_0_1px_1px_rgba(255,255,255,0.32)] space-y-5 overflow-hidden"
            >
              {/* Neon Side Specular Rims */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-5 left-0 w-[2px] bg-gradient-to-b from-transparent via-[#fe1e34]/95 to-transparent shadow-[0_0_16px_rgba(254,30,52,0.95)]"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-5 right-0 w-[2px] bg-gradient-to-b from-transparent via-[#22d3ee]/85 to-transparent shadow-[0_0_16px_rgba(34,211,238,0.9)]"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-8 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/55 to-transparent"
              />

              <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/15">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#b8b4c7] block">
                    {isDiscountActive
                      ? `BLACK FRIDAY RATE · ${discountPercent}% OFF (${appliedPromo})`
                      : 'STANDARD RATE · APPLY CODE BF60 FOR 60% OFF'}
                  </span>
                  <div className="mt-1 flex items-baseline gap-3">
                    <motion.span
                      key={activePrice}
                      initial={{ scale: 0.88, opacity: 0.5 }}
                      animate={{ scale: 1, opacity: 1 }}
                      data-testid="bf-hero-price"
                      className="font-display text-5xl sm:text-6xl font-normal text-[#fcfcfc] tracking-tight tabular-nums drop-shadow-[0_4px_24px_rgba(254,30,52,0.4)]"
                    >
                      ${formatDisplayPrice(activePrice)}
                    </motion.span>
                    {isDiscountActive ? (
                      <>
                        <span className="font-display text-2xl sm:text-3xl font-bold text-[#7e7a8c] line-through tabular-nums">
                          $250
                        </span>
                        <span className="text-xs font-mono font-extrabold uppercase tracking-wider text-[#ff7b8a]">
                          · SAVE ${formatDisplayPrice(savingsAmount)}
                        </span>
                      </>
                    ) : (
                      <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#9e9ab0]">
                        · NO CODE APPLIED
                      </span>
                    )}
                  </div>
                </div>

                {/* Redeemable Code BF60 Interactive Glass Voucher */}
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.03, y: -1 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={handleCopyAndRedeemCode}
                  className="group relative overflow-hidden rounded-[16px] bg-white/[0.06] hover:bg-[#22d3ee]/15 backdrop-blur-xl border border-dashed border-[#22d3ee]/65 px-4 py-3 text-left sm:text-right transition-all cursor-pointer shrink-0 shadow-[0_0_24px_rgba(34,211,238,0.18),inset_0_1px_1px_rgba(255,255,255,0.25)]"
                >
                  <span
                    aria-hidden="true"
                    className="animate-neon-sweep pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/25 to-transparent"
                  />
                  <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#b8b4c7] block">
                    REDEEMABLE CODE
                  </span>
                  <div className="flex items-center sm:justify-end gap-2.5 mt-1">
                    <Tag className="w-4 h-4 text-[#22d3ee]" />
                    <span className="font-mono text-2xl font-extrabold tracking-[0.14em] text-[#22d3ee] drop-shadow-[0_0_12px_rgba(34,211,238,0.6)]">
                      BF60
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#22d3ee] text-[#051317] text-[10px] font-mono font-extrabold uppercase">
                      {copiedCode ? 'COPIED ✓' : isBf60Active ? 'ACTIVE ✓' : 'APPLY'}
                    </span>
                  </div>
                </motion.button>
              </div>

              {/* Selected CTA Button — seamlessly hands off to the real-time scroll-morphing portal button */}
              <motion.button
                ref={heroCtaRef}
                type="button"
                animate={
                  shouldReduceMotion || isMorphDetached
                    ? undefined
                    : {
                        y: [0, -2.5, 0],
                        scale: [1, 1.02, 1],
                      }
                }
                transition={
                  shouldReduceMotion
                    ? undefined
                    : {
                        duration: 2.4,
                        repeat: Infinity,
                        ease: 'easeInOut',
                      }
                }
                whileHover={isMorphDetached ? undefined : { scale: 1.06, y: -3 }}
                whileTap={isMorphDetached ? undefined : { scale: 0.95 }}
                onMouseEnter={() => {
                  if (!isMorphDetached) soundFX.playHover();
                }}
                onClick={scrollToCheckout}
                tabIndex={isMorphDetached ? -1 : 0}
                aria-hidden={isMorphDetached}
                className={`group relative overflow-hidden w-fit self-start py-3 px-5 rounded-[14px] bg-gradient-to-r from-[#fe1e34] via-[#ff2e44] to-[#e11d48] text-white font-display text-xs sm:text-sm font-extrabold uppercase tracking-[0.04em] border border-white/35 shadow-[0_0_28px_rgba(254,30,52,0.65),0_0_14px_rgba(34,211,238,0.28),inset_0_1px_1px_rgba(255,255,255,0.5)] hover:shadow-[0_0_46px_rgba(254,30,52,0.95),0_0_24px_rgba(34,211,238,0.55)] inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                  isMorphDetached ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
              >
                {/* Continuous sweeping holographic sheen */}
                <span
                  aria-hidden="true"
                  className="animate-neon-sweep pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent"
                />
                {/* Pulsing inner neon rim ring */}
                <motion.span
                  aria-hidden="true"
                  animate={
                    shouldReduceMotion
                      ? undefined
                      : { opacity: [0.25, 0.75, 0.25] }
                  }
                  transition={
                    shouldReduceMotion
                      ? undefined
                      : { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
                  }
                  className="pointer-events-none absolute inset-0 rounded-[14px] ring-1 ring-inset ring-[#22d3ee]/60"
                />
                <motion.span
                  animate={
                    shouldReduceMotion
                      ? undefined
                      : { rotate: [-6, 6, -6], scale: [1, 1.14, 1] }
                  }
                  transition={
                    shouldReduceMotion
                      ? undefined
                      : { duration: 1.6, repeat: Infinity, ease: 'easeInOut' }
                  }
                  className="relative z-10 inline-flex"
                >
                  <Flame className="w-3.5 h-3.5 shrink-0" />
                </motion.span>
                <span className="relative z-10">Claim Your Slot</span>
                <motion.span
                  animate={
                    shouldReduceMotion
                      ? undefined
                      : { x: [0, 3.5, 0] }
                  }
                  transition={
                    shouldReduceMotion
                      ? undefined
                      : { duration: 1.4, repeat: Infinity, ease: 'easeInOut' }
                  }
                  className="relative z-10 inline-flex"
                >
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform shrink-0" />
                </motion.span>
              </motion.button>
            </motion.div>
          </motion.div>

          {/* Right 5 Columns: GLASSMORPHIC & ANIMATED NOVEMBER 30 COUNTDOWN + 2/5 SLOTS MODULE */}
          <motion.div
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, x: 28, y: 22, scale: 0.97, filter: 'blur(6px)' }}
            whileInView={{ opacity: 1, x: 0, y: 0, scale: 1, filter: 'blur(0px)' }}
            viewport={{ once: false, amount: 0.2 }}
            transition={{ duration: 0.68, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5 relative flex flex-col justify-center rounded-[24px] bg-[#0b0a12]/38 bg-gradient-to-br from-white/[0.12] via-[#0c0b14]/32 to-[#07070c]/46 backdrop-blur-2xl backdrop-saturate-150 border border-white/[0.24] p-5 sm:p-7 shadow-[0_28px_90px_rgba(0,0,0,0.58),inset_0_1px_1px_rgba(255,255,255,0.32)] gap-6 overflow-hidden"
          >
            {/* Live 60fps Showroom RGB Perimeter Glow on Counter Card */}
            <ShowroomEdgeGlowCanvas
              pulseBoostRef={counterPulseBoostRef}
              reducedMotion={shouldReduceMotion}
              roundedClass="rounded-[24px]"
            />

            {/* Side Glass Rim Specular Neon Bars */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-7 left-0 w-[2px] z-20 bg-gradient-to-b from-transparent via-[#fe1e34]/95 to-transparent shadow-[0_0_18px_rgba(254,30,52,0.95)]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-7 right-0 w-[2px] z-20 bg-gradient-to-b from-transparent via-[#22d3ee]/85 to-transparent shadow-[0_0_18px_rgba(34,211,238,0.9)]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-0 h-[1px] z-20 bg-gradient-to-r from-transparent via-white/60 to-transparent"
            />

            {/* 1. GLASSMORPHIC & ANIMATED NOVEMBER 30 COUNTDOWN COUNTER */}
            <div data-testid="bf-countdown-timer" className="relative z-20 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono font-extrabold uppercase tracking-[0.18em] text-[#ff7b8a]">
                  <GlitchDecodeText
                    text="OFFER ENDS NOVEMBER 30"
                    triggerKey={decodeCycle}
                    reducedMotion={shouldReduceMotion}
                  />
                </span>
                <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#22d3ee]">
                  23:59 DEADLINE
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2.5 sm:gap-3">
                {[
                  { value: countdown.days, label: 'DAYS', accent: false },
                  { value: countdown.hours, label: 'HOURS', accent: false },
                  { value: countdown.minutes, label: 'MINS', accent: false },
                  { value: countdown.seconds, label: 'SECS', accent: true },
                ].map((unit) => {
                  const formattedVal = String(unit.value).padStart(2, '0');
                  return (
                    <motion.div
                      key={unit.label}
                      whileHover={{ y: -3, scale: 1.03 }}
                      className={`relative overflow-hidden rounded-[16px] p-3 sm:p-4 text-center backdrop-blur-xl border transition-all ${
                        unit.accent
                          ? 'bg-gradient-to-b from-[#fe1e34]/28 via-[#fe1e34]/12 to-white/[0.05] border-[#fe1e34]/70 shadow-[0_0_28px_rgba(254,30,52,0.38),inset_0_1px_1px_rgba(255,255,255,0.45)]'
                          : 'bg-gradient-to-b from-white/[0.14] via-white/[0.05] to-black/25 border-white/[0.24] shadow-[0_12px_30px_rgba(0,0,0,0.4),inset_0_1px_1px_rgba(255,255,255,0.35)]'
                      }`}
                    >
                      {/* Top Glass Specular Highlight */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-3 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/70 to-transparent"
                      />

                      <div className="relative h-9 sm:h-11 xl:h-12 flex items-center justify-center overflow-hidden">
                        <AnimatePresence mode="popLayout">
                          <motion.span
                            key={`${unit.label}-${formattedVal}`}
                            initial={
                              shouldReduceMotion
                                ? { opacity: 1 }
                                : { y: 18, opacity: 0, scale: 0.86, filter: 'blur(4px)' }
                            }
                            animate={{ y: 0, opacity: 1, scale: 1, filter: 'blur(0px)' }}
                            exit={
                              shouldReduceMotion
                                ? { opacity: 0 }
                                : { y: -18, opacity: 0, scale: 0.86, filter: 'blur(4px)' }
                            }
                            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                            className={`font-mono text-3xl sm:text-4xl xl:text-5xl font-extrabold tracking-tight tabular-nums leading-none block ${
                              unit.accent
                                ? 'text-[#ff7b8a] drop-shadow-[0_0_16px_rgba(254,30,52,0.8)]'
                                : 'text-[#fcfcfc] drop-shadow-[0_4px_14px_rgba(0,0,0,0.65)]'
                            }`}
                          >
                            {formattedVal}
                          </motion.span>
                        </AnimatePresence>
                      </div>

                      <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#c7c3d4] mt-1.5">
                        {unit.label}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </div>

            {/* 2. GLASSMORPHIC & ANIMATED 2/5 SLOTS LEFT AVAILABILITY TRACKER */}
            <div
              data-testid="bf-slots-availability"
              className="relative z-20 rounded-[18px] bg-white/[0.06] bg-gradient-to-br from-white/[0.12] via-[#12101b]/45 to-black/45 backdrop-blur-xl border border-white/[0.22] p-4 sm:p-5 space-y-4 shadow-[0_16px_40px_rgba(0,0,0,0.45),inset_0_1px_1px_rgba(255,255,255,0.28)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#b8b4c7] block">
                    STRICT 5-CLIENT ALLOCATION
                  </span>
                  <div className="text-sm sm:text-base font-display font-extrabold uppercase text-[#fcfcfc] mt-0.5">
                    ONLY{' '}
                    <span className="text-[#22d3ee] drop-shadow-[0_0_12px_rgba(34,211,238,0.55)]">
                      {REMAINING_OFFER_SLOTS} OF {TOTAL_OFFER_SLOTS} SLOTS LEFT
                    </span>{' '}
                    <span className="text-xs font-mono text-[#ff7b8a]">
                      ({REMAINING_OFFER_SLOTS}/{TOTAL_OFFER_SLOTS} SLOTS LEFT)
                    </span>
                  </div>
                </div>

                <span className="text-[10px] font-mono font-extrabold uppercase tracking-wider text-[#ff7b8a] shrink-0">
                  {CLAIMED_OFFER_SLOTS} CLAIMED
                </span>
              </div>

              {/* Animated Glowing Progress Bar (3/5 Claimed = 60% Filled, 2/5 Glowing Open) */}
              <div className="relative h-3.5 w-full rounded-full bg-black/55 border border-white/20 overflow-hidden p-0.5">
                <motion.div
                  initial={{ width: '0%' }}
                  whileInView={{ width: '60%' }}
                  viewport={{ once: false }}
                  transition={{ duration: 1.25, ease: [0.16, 1, 0.3, 1] }}
                  className="relative h-full rounded-full bg-gradient-to-r from-[#fe1e34] via-[#ff4757] to-[#22d3ee] shadow-[0_0_22px_rgba(254,30,52,0.9)]"
                >
                  <motion.div
                    animate={{ x: ['-100%', '220%'] }}
                    transition={{ duration: 2.1, repeat: Infinity, ease: 'linear' }}
                    className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/70 to-transparent"
                  />
                </motion.div>
              </div>

              {/* 5 Discrete Slot Nodes (3 Claimed, 2 Open & Glowing) */}
              <div className="grid grid-cols-5 gap-1.5 sm:gap-2 pt-0.5">
                {SLOT_STATUS_LIST.map((slot, idx) => {
                  const isOpen = slot.status === 'open';
                  return (
                    <motion.button
                      key={slot.slotNum}
                      type="button"
                      initial={{ opacity: 0, y: 10 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: false }}
                      transition={{ duration: 0.4, delay: 0.1 + idx * 0.05 }}
                      whileHover={isOpen ? { scale: 1.06, y: -2 } : undefined}
                      whileTap={isOpen ? { scale: 0.95 } : undefined}
                      onClick={() => isOpen && scrollToCheckout()}
                      className={`rounded-[11px] py-2 px-1 text-center backdrop-blur-md border font-mono transition-all ${
                        isOpen
                          ? 'bg-[#22d3ee]/18 border-[#22d3ee] text-[#fcfcfc] shadow-[0_0_18px_rgba(34,211,238,0.45),inset_0_1px_1px_rgba(255,255,255,0.4)] hover:bg-[#22d3ee]/28 cursor-pointer'
                          : 'bg-white/[0.04] border-white/12 text-[#7c788a] opacity-70 cursor-default'
                      }`}
                    >
                      <div className="text-[10px] font-bold">#{slot.slotNum}</div>
                      <div
                        className={`text-[8px] sm:text-[9px] uppercase tracking-tight font-extrabold mt-0.5 ${
                          isOpen ? 'text-[#22d3ee]' : 'text-[#7c788a] line-through'
                        }`}
                      >
                        {slot.label}
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </div>
      </motion.section>

      {/* =====================================================================
          SECTION 1B — FRAMELESS SCROLL-ILLUMINATED MANIFESTO & ANIMATED CARDS
          (No outer background frame, no top 2 kicker texts, full word-by-word
          & card in/out scroll animations)
      ===================================================================== */}
      <motion.section
        ref={manifestoSectionRef}
        initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 40 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: false, amount: 0.14, margin: '-40px 0px -40px 0px' }}
        transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-7xl mx-auto px-4 sm:px-8 mt-16 sm:mt-24 relative z-10"
      >
        <div className="relative space-y-10">
          {/* Animated Kinetic Manifesto Statement & Scroll-Illuminated Copywriting */}
          <div className="space-y-6 max-w-5xl">
            <h2 className="font-display text-2xl sm:text-4xl lg:text-5xl font-extrabold tracking-[-0.035em] leading-[1.08] uppercase text-[#fcfcfc]">
              {[
                'STOP',
                'SETTLING',
                'FOR',
                'GENERIC',
                'ASSET-STORE',
                'MESHES.',
              ].map((word, idx) => (
                <motion.span
                  key={word}
                  initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0.12, y: 18, filter: 'blur(6px)' }}
                  whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  viewport={{ once: false, amount: 0.5 }}
                  transition={{ duration: 0.48, delay: idx * 0.055, ease: [0.16, 1, 0.3, 1] }}
                  className="inline-block mr-[0.25em]"
                >
                  {word}
                </motion.span>
              ))}{' '}
              <motion.span
                initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, x: -14, filter: 'blur(5px)' }}
                whileInView={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
                viewport={{ once: false, amount: 0.5 }}
                transition={{ duration: 0.6, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="font-serif italic font-normal normal-case lowercase text-[#22d3ee] text-3xl sm:text-5xl lg:text-6xl pr-2 inline-block drop-shadow-[0_0_18px_rgba(34,211,238,0.35)]"
              >
                own a signature
              </motion.span>{' '}
              <motion.span
                initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.9 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: false, amount: 0.5 }}
                transition={{ duration: 0.55, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
                className="relative inline-block text-[#fe1e34] mr-[0.25em] drop-shadow-[0_0_24px_rgba(254,30,52,0.5)]"
              >
                3D MASTERPIECE
                <motion.svg
                  viewBox="0 0 280 14"
                  fill="none"
                  className="absolute -bottom-2 left-0 w-full h-3 pointer-events-none"
                  initial={{ pathLength: 0, opacity: 0 }}
                  whileInView={{ pathLength: 1, opacity: 1 }}
                  viewport={{ once: false }}
                  transition={{ duration: 1.05, delay: 0.32, ease: 'easeOut' }}
                >
                  <motion.path
                    d="M3 10C72 3 198 3 277 9"
                    stroke="#fe1e34"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                </motion.svg>
              </motion.span>{' '}
              {['SCULPTED', 'EXCLUSIVELY', 'FROM', 'YOUR', 'VISION.'].map((word, idx) => (
                <motion.span
                  key={word}
                  initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0.14, y: 16, filter: 'blur(5px)' }}
                  whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  viewport={{ once: false, amount: 0.5 }}
                  transition={{ duration: 0.48, delay: 0.34 + idx * 0.055, ease: [0.16, 1, 0.3, 1] }}
                  className="inline-block mr-[0.25em]"
                >
                  {word}
                </motion.span>
              ))}
            </h2>

            {/* Scroll-Illuminated Word-by-Word Persuasive Pitch (Matches Home Page PrecisionManifestoSection) */}
            <motion.p
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: false, amount: 0.25 }}
              transition={{ duration: 0.6, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
              className="font-display text-base sm:text-xl md:text-2xl leading-[1.48] tracking-[-0.01em] max-w-4xl pt-2 select-none"
            >
              {[
                { text: 'Whether' },
                { text: 'you' },
                { text: 'are' },
                { text: 'launching' },
                { text: 'an' },
                { text: 'indie', highlight: 'white' },
                { text: 'game', highlight: 'white' },
                { text: 'hero,', highlight: 'white' },
                { text: 'producing' },
                { text: 'a' },
                { text: 'limited-edition', highlight: 'white' },
                { text: 'resin', highlight: 'white' },
                { text: 'collectible,', highlight: 'white', underline: 'red' },
                { text: 'or' },
                { text: 'bringing' },
                { text: 'an' },
                { text: 'original' },
                { text: 'brand', highlight: 'white' },
                { text: 'mascot', highlight: 'white' },
                { text: 'or' },
                { text: 'tabletop', highlight: 'white' },
                { text: 'miniature', highlight: 'white' },
                { text: 'to' },
                { text: 'life' },
                { text: '—' },
                { text: 'you' },
                { text: 'get' },
                { text: 'direct' },
                { text: 'senior' },
                { text: 'artist' },
                { text: 'execution' },
                { text: 'for' },
                { text: '$100', highlight: 'cyan', underline: 'cyan' },
                { text: 'instead', highlight: 'cyan' },
                { text: 'of', highlight: 'cyan' },
                { text: '$250.', highlight: 'cyan' },
                { text: 'Every' },
                { text: 'commission' },
                { text: 'is' },
                { text: 'sculpted', underline: 'red' },
                { text: 'from', underline: 'red' },
                { text: 'scratch', underline: 'red' },
                { text: 'to' },
                { text: 'your' },
                { text: 'exact' },
                { text: 'proportions,' },
                { text: 'verified' },
                { text: 'for' },
                { text: 'watertight', highlight: 'white' },
                { text: 'manifold', highlight: 'white' },
                { text: 'integrity', highlight: 'white' },
                { text: 'or' },
                { text: 'clean' },
                { text: 'deformation' },
                { text: 'topology,' },
                { text: 'and' },
                { text: 'delivered' },
                { text: 'with' },
                { text: '100%', highlight: 'white', underline: 'red' },
                { text: 'commercial', highlight: 'white', underline: 'red' },
                { text: 'rights.', highlight: 'white', underline: 'red' },
              ].map((token, idx, arr) => {
                const threshold = (idx / arr.length) * 0.88;
                const revealed = manifestoProgress >= threshold;
                const colorClass =
                  token.highlight === 'cyan'
                    ? 'text-[#22d3ee] font-bold'
                    : token.highlight === 'white'
                      ? 'text-[#fcfcfc] font-semibold'
                      : 'text-[#d8d5e4] font-normal';
                return (
                  <React.Fragment key={idx}>
                    <span
                      className={`relative inline-block transition-all duration-200 ${colorClass} ${
                        revealed
                          ? 'opacity-100 translate-y-0'
                          : 'opacity-[0.18] translate-y-[2px]'
                      }`}
                    >
                      {token.text}
                      {token.underline && (
                        <span
                          className={`absolute left-0 right-0 -bottom-1 h-[2.5px] rounded-full transition-transform duration-500 origin-left ${
                            token.underline === 'cyan' ? 'bg-[#22d3ee]' : 'bg-[#fe1e34]'
                          }`}
                          style={{
                            transform: revealed ? 'scaleX(1)' : 'scaleX(0)',
                          }}
                        />
                      )}
                    </span>{' '}
                  </React.Fragment>
                );
              })}
            </motion.p>
          </div>

          {/* 3 Persuasive Value Pillar Cards with Staggered Scroll In/Out & Continuous Neon Shimmer */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6 pt-2">
            {[
              {
                num: '01',
                tag: 'BUILT FROM SCRATCH',
                title: 'Your Sketch or Idea → 3D Master',
                desc: 'No kitbashed templates or recycled base meshes. Upload a rough sketch, moodboard, or written brief and our senior sculptor builds your character around your exact silhouette and style.',
                accent: 'text-[#fe1e34]',
                borderGlow: 'hover:border-[#fe1e34]/75 hover:shadow-[0_18px_50px_rgba(254,30,52,0.28)]',
                topLine: 'via-[#fe1e34]',
              },
              {
                num: '02',
                tag: 'PRODUCTION-GRADE GEOMETRY',
                title: 'Watertight .STL or Clean .FBX / .GLB',
                desc: 'Choose 100% manifold, slice-ready .STL/.3MF geometry engineered for resin & FDM 3D printers, or clean quad-topology .FBX/.GLB ready for Unreal, Unity, Blender, and WebGL.',
                accent: 'text-[#22d3ee]',
                borderGlow: 'hover:border-[#22d3ee]/75 hover:shadow-[0_18px_50px_rgba(34,211,238,0.25)]',
                topLine: 'via-[#22d3ee]',
              },
              {
                num: '03',
                tag: 'ZERO RISK · FULL OWNERSHIP',
                title: '2 Revision Rounds + 100% Commercial IP',
                desc: 'Refine proportions, pose, and surface details across two dedicated revision rounds. Once approved, you receive the native source files and full commercial rights with zero royalties.',
                accent: 'text-emerald-400',
                borderGlow: 'hover:border-emerald-400/75 hover:shadow-[0_18px_50px_rgba(16,185,129,0.25)]',
                topLine: 'via-emerald-400',
              },
            ].map((pillar, idx) => (
              <motion.div
                key={pillar.num}
                initial={
                  shouldReduceMotion
                    ? { opacity: 1 }
                    : { opacity: 0, y: 34, scale: 0.94, filter: 'blur(6px)' }
                }
                whileInView={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
                viewport={{ once: false, amount: 0.22, margin: '-30px 0px -30px 0px' }}
                whileHover={{ y: -8, scale: 1.02 }}
                transition={{
                  duration: 0.58,
                  delay: idx * 0.12,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className={`group relative overflow-hidden rounded-[20px] bg-[#0b0a12]/45 bg-gradient-to-br from-white/[0.09] via-[#0e0c18]/45 to-black/50 backdrop-blur-xl border border-white/[0.18] ${pillar.borderGlow} p-6 sm:p-7 space-y-3 transition-all duration-300 shadow-[0_20px_50px_rgba(0,0,0,0.45),inset_0_1px_1px_rgba(255,255,255,0.25)]`}
              >
                {/* Top animated specular light line */}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-6 top-0 h-[1.5px] bg-gradient-to-r from-transparent ${pillar.topLine} to-transparent opacity-75 group-hover:opacity-100 transition-opacity`}
                />
                {/* Sweeping glass shimmer on hover */}
                <span
                  aria-hidden="true"
                  className="animate-neon-sweep pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/[0.09] to-transparent opacity-0 group-hover:opacity-100 transition-opacity"
                />

                <div className="relative z-10 flex items-center justify-between text-[10px] font-mono uppercase tracking-widest">
                  <span className={`${pillar.accent} font-extrabold`}>
                    {pillar.num} // {pillar.tag}
                  </span>
                  <motion.span
                    animate={
                      shouldReduceMotion
                        ? undefined
                        : { y: [0, -2.5, 0], scale: [1, 1.12, 1] }
                    }
                    transition={
                      shouldReduceMotion
                        ? undefined
                        : { duration: 2.2, delay: idx * 0.3, repeat: Infinity, ease: 'easeInOut' }
                    }
                  >
                    <Award className={`w-4 h-4 ${pillar.accent}`} />
                  </motion.span>
                </div>

                <h3 className="relative z-10 font-display text-lg sm:text-xl font-extrabold text-[#fcfcfc] tracking-tight group-hover:text-white transition-colors">
                  {pillar.title}
                </h3>

                <p className="relative z-10 text-xs sm:text-sm text-[#c7c3d4] leading-relaxed font-light">
                  {pillar.desc}
                </p>
              </motion.div>
            ))}
          </div>
        </div>
      </motion.section>

      {/* =====================================================================
          SECTION 2A — SHOWROOM 01: CHARACTER DESIGN CURVED GALLERY SHOWROOM
      ===================================================================== */}
      <motion.section
        id="bf-curved-gallery-showroom"
        initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 42, scale: 0.98 }}
        whileInView={{ opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: false, amount: 0.12, margin: '-40px 0px -40px 0px' }}
        transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[1600px] mx-auto px-3 sm:px-6 mt-14 sm:mt-20 relative z-10 space-y-4"
      >
        {/* Animated Glassmorphic Showroom Header Bar */}
        <motion.div
          initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: false, amount: 0.4 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-7xl mx-auto px-2 sm:px-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3"
        >
          <div>
            <span className="text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.22em] text-[#fe1e34] font-bold block">
              01 · CHARACTER DESIGN SHOWROOM
            </span>
            <h2 className="font-display text-2xl sm:text-4xl font-extrabold uppercase tracking-tight text-[#fcfcfc]">
              <GlitchDecodeText
                text={`${characterSector.label || 'Character Design'} Showroom`}
                triggerKey={decodeCycle}
                reducedMotion={shouldReduceMotion}
              />
              <span className="text-[#fe1e34]">.</span>
            </h2>
          </div>
          <p className="text-xs sm:text-sm font-mono text-[#c4c0cf]">
            Drag or swipe the curved glass strip · Click any character work to inspect full specs
          </p>
        </motion.div>

        <div className="relative w-full h-[74vh] sm:h-[84vh] min-h-[540px] max-h-[860px] rounded-[24px] sm:rounded-[32px] overflow-hidden border border-white/[0.22] bg-[#0b0a0f]/65 backdrop-blur-xl shadow-[0_30px_100px_rgba(0,0,0,0.85),inset_0_1px_1px_rgba(255,255,255,0.25)]">
          {isLoadingPortfolio && characterProjects.length === 0 ? (
            <div className="h-full w-full p-6 sm:p-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 items-center">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={`char-skeleton-${idx}`}
                  className="h-[360px] sm:h-[440px] rounded-[20px] bg-white/[0.05] border border-white/10 p-4 flex flex-col justify-between animate-pulse"
                >
                  <div className="flex-1 rounded-[14px] bg-white/[0.06]" />
                  <div className="pt-4 space-y-2">
                    <div className="h-4 w-2/3 rounded bg-white/10" />
                    <div className="h-3 w-1/2 rounded bg-white/[0.06]" />
                  </div>
                </div>
              ))}
            </div>
          ) : !isLoadingPortfolio && fetchError && characterProjects.length === 0 ? (
            <div className="h-full w-full flex flex-col items-center justify-center p-8 text-center space-y-4">
              <p className="text-sm font-mono text-red-200 max-w-md">{fetchError}</p>
              <button
                type="button"
                onClick={retrySync}
                className="px-5 py-2.5 rounded-[10px] bg-[#fe1e34] hover:bg-[#dc192c] text-white text-xs font-mono font-bold uppercase tracking-wider transition-colors"
              >
                Retry Live Sync
              </button>
            </div>
          ) : (
            <VektorSectorGallery
              sectorId="character"
              sectorName={characterSector.label || 'Characters'}
              sectorSubtitle={characterSector.subtitle || '3D Characters & Collectibles'}
              projects={characterProjects}
              categories={characterGalleryCategories}
              visibility={1}
              externalScrollDeltaRef={characterScrollDeltaRef}
              revealNonce={1}
              embeddedOfferMode={true}
              defaultPalette="RED"
              onSelectCategory={() => {}}
              onSelectProject={onSelectProject}
              onRequestClick={scrollToCheckout}
              onReplayRibbon={() => {}}
            />
          )}
        </div>
      </motion.section>

      {/* =====================================================================
          SECTION 2B — SHOWROOM 02: 3D SCULPTING SECTOR CURVED GALLERY SHOWROOM
      ===================================================================== */}
      <motion.section
        id="bf-sculpting-gallery-showroom"
        initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 42, scale: 0.98 }}
        whileInView={{ opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: false, amount: 0.12, margin: '-40px 0px -40px 0px' }}
        transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[1600px] mx-auto px-3 sm:px-6 mt-14 sm:mt-20 relative z-10 space-y-4"
      >
        {/* Animated Glassmorphic Showroom Header Bar */}
        <motion.div
          initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: false, amount: 0.4 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-7xl mx-auto px-2 sm:px-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3"
        >
          <div>
            <span className="text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.22em] text-[#22d3ee] font-bold block">
              02 · 3D SCULPTING SHOWROOM
            </span>
            <h2 className="font-display text-2xl sm:text-4xl font-extrabold uppercase tracking-tight text-[#fcfcfc]">
              <GlitchDecodeText
                text={`${sculptingSector.label || '3D Sculpting'} Showroom`}
                triggerKey={decodeCycle}
                reducedMotion={shouldReduceMotion}
              />
              <span className="text-[#22d3ee]">.</span>
            </h2>
          </div>
          <p className="text-xs sm:text-sm font-mono text-[#c4c0cf]">
            High-detail digital sculptures, collectible statues &amp; watertight 3D print masters
          </p>
        </motion.div>

        <div className="relative w-full h-[74vh] sm:h-[84vh] min-h-[540px] max-h-[860px] rounded-[24px] sm:rounded-[32px] overflow-hidden border border-white/[0.22] bg-[#0b0a0f]/65 backdrop-blur-xl shadow-[0_30px_100px_rgba(0,0,0,0.85),inset_0_1px_1px_rgba(255,255,255,0.25)]">
          {isLoadingPortfolio && sculptingProjects.length === 0 ? (
            <div className="h-full w-full p-6 sm:p-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 items-center">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={`sculpt-skeleton-${idx}`}
                  className="h-[360px] sm:h-[440px] rounded-[20px] bg-white/[0.05] border border-white/10 p-4 flex flex-col justify-between animate-pulse"
                >
                  <div className="flex-1 rounded-[14px] bg-white/[0.06]" />
                  <div className="pt-4 space-y-2">
                    <div className="h-4 w-2/3 rounded bg-white/10" />
                    <div className="h-3 w-1/2 rounded bg-white/[0.06]" />
                  </div>
                </div>
              ))}
            </div>
          ) : !isLoadingPortfolio && fetchError && sculptingProjects.length === 0 ? (
            <div className="h-full w-full flex flex-col items-center justify-center p-8 text-center space-y-4">
              <p className="text-sm font-mono text-red-200 max-w-md">{fetchError}</p>
              <button
                type="button"
                onClick={retrySync}
                className="px-5 py-2.5 rounded-[10px] bg-[#22d3ee] hover:bg-[#3ce0f7] text-[#051317] text-xs font-mono font-bold uppercase tracking-wider transition-colors"
              >
                Retry Live Sync
              </button>
            </div>
          ) : (
            <VektorSectorGallery
              sectorId={(sculptingSector.id || '3dprint') as PortfolioCategory}
              sectorName={sculptingSector.label || '3D Sculpting'}
              sectorSubtitle={sculptingSector.subtitle || 'Digital Sculpting & 3D Print Masters'}
              projects={sculptingProjects}
              categories={sculptingGalleryCategories}
              visibility={1}
              externalScrollDeltaRef={sculptingScrollDeltaRef}
              revealNonce={2}
              embeddedOfferMode={true}
              defaultPalette="BLUE"
              onSelectCategory={() => {}}
              onSelectProject={onSelectProject}
              onRequestClick={scrollToCheckout}
              onReplayRibbon={() => {}}
            />
          )}
        </div>
      </motion.section>

      {/* =====================================================================
          SECTION 3 — GLASSMORPHIC & NEON-LIT CUSTOM DESIGN REQUEST FORM
          (Matches DesignRequestModal Frosted Glass + 60fps RGB Neon Side Lights)
      ===================================================================== */}
      <motion.section
        ref={checkoutSectionRef}
        id="bf-custom-request-checkout"
        initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 44, scale: 0.98 }}
        whileInView={{ opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: false, amount: 0.1, margin: '-40px 0px -40px 0px' }}
        transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-7xl mx-auto px-4 sm:px-8 mt-16 sm:mt-24 relative z-10 scroll-mt-24"
      >
        {/* Ambient Outer Showroom Neon Aura Behind Frosted Glass Form */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-6 -z-10 overflow-hidden rounded-[44px] opacity-45 blur-[80px] bg-[conic-gradient(from_120deg_at_50%_50%,rgba(254,30,52,0.48)_0deg,rgba(99,102,241,0.34)_120deg,rgba(34,211,238,0.42)_240deg,rgba(254,30,52,0.48)_360deg)]"
        />

        <div className="relative rounded-[26px] bg-[#0b0a12]/20 bg-gradient-to-br from-white/[0.08] via-[#0c0b14]/15 to-[#07070c]/24 backdrop-blur-md backdrop-saturate-125 border border-white/[0.24] shadow-[0_32px_100px_rgba(0,0,0,0.52),inset_0_1px_1px_rgba(255,255,255,0.34)] p-5 sm:p-9 lg:p-11 overflow-hidden">
          {/* 1. Showroom RGB Neon Perimeter Side Lights (Live 60fps Drifting Edge Glow) */}
          <ShowroomEdgeGlowCanvas
            pulseBoostRef={formPulseBoostRef}
            reducedMotion={shouldReduceMotion}
            roundedClass="rounded-[26px]"
          />

          {/* 2. Side Glass Rim Specular Lines (Left Crimson & Right Cyan Neon Bars) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-8 left-0 w-[2.5px] z-20 bg-gradient-to-b from-transparent via-[#fe1e34] to-transparent shadow-[0_0_22px_rgba(254,30,52,1)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-8 right-0 w-[2.5px] z-20 bg-gradient-to-b from-transparent via-[#22d3ee] to-transparent shadow-[0_0_22px_rgba(34,211,238,0.95)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-0 h-[1.5px] z-20 bg-gradient-to-r from-transparent via-white/70 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-12 bottom-0 h-[1px] z-20 bg-gradient-to-r from-transparent via-[#22d3ee]/60 to-transparent"
          />

          {/* 3. Subtle Frosted Micro-Grid */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-20 bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:32px_32px]"
          />

          {/* 4. Showroom Glitch & Block-Reveal Sweep on Transitions */}
          <GlitchTransitionSweep burstKey={glitchBurstKey} reducedMotion={shouldReduceMotion} />

          {paypalReceipt ? (
            /* ================= ORDER & COMMISSION RECEIPT (CLEAN PRODUCTION VERSION) ================= */
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              className="relative z-20 max-w-3xl mx-auto py-6 space-y-6 text-center"
            >
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 border border-emerald-400/60 flex items-center justify-center mx-auto shadow-[0_0_35px_rgba(16,185,129,0.4)]">
                <CheckCircle2 className="w-9 h-9 text-emerald-400" />
              </div>

              <div className="space-y-2">
                <span className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#22d3ee] font-bold block">
                  PAYMENT CONFIRMED · COMMISSION RESERVED
                </span>
                <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-[#fcfcfc] uppercase">
                  YOUR ${formatDisplayPrice(paypalReceipt.amount)} CHARACTER &amp; SCULPT IS LOCKED IN!
                </h2>
                <p className="text-sm text-[#d4d1de] max-w-xl mx-auto leading-relaxed">
                  Thank you, <strong className="text-white">{clientName}</strong>. Your character
                  &amp; 3D sculpting brief and payment have been received. Our team will review your
                  project specifications and follow up at{' '}
                  <strong className="text-[#22d3ee]">{clientEmail}</strong> with your initial 3D
                  blockout and production schedule.
                </p>
              </div>

              <div className="rounded-[18px] bg-white/[0.06] backdrop-blur-xl border border-white/20 p-5 sm:p-6 text-left font-mono text-xs space-y-3 shadow-[inset_0_1px_1px_rgba(255,255,255,0.25)]">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/15 text-[#22d3ee]">
                  <span>OFFICIAL PAYMENT &amp; STUDIO RECEIPT</span>
                  <span className="text-[#fcfcfc] font-bold">
                    REF #{completedRecord?.referenceCode || 'BF60-CONFIRMED'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="text-[#b8b4c7] block text-[10px]">PAYPAL ORDER / TRANSACTION ID</span>
                    <span className="text-[#fcfcfc] font-bold">
                      {paypalReceipt.orderId} / {paypalReceipt.captureId}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#b8b4c7] block text-[10px]">SELECTED DELIVERABLE</span>
                    <span className="text-[#22d3ee] font-bold">
                      {paypalReceipt.deliverableTitle} ({paypalReceipt.deliverableFormat})
                    </span>
                  </div>
                  <div>
                    <span className="text-[#b8b4c7] block text-[10px]">AMOUNT PAID</span>
                    <span className="text-emerald-400 font-bold text-sm">
                      ${formatUsdFixed(paypalReceipt.amount)} USD{' '}
                      {paypalReceipt.promoApplied && (
                        <span className="text-xs text-[#22d3ee]">
                          (Saved ${formatUsdFixed(paypalReceipt.discountAmount)} with {paypalReceipt.promoApplied})
                        </span>
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#b8b4c7] block text-[10px]">REFERENCE UPLOAD</span>
                    <span className="text-[#fcfcfc]">
                      {attachmentSummary || 'Text brief provided'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setPaypalReceipt(null);
                    setCompletedRecord(null);
                    setCharacterIdea('');
                    triggerFormNeonPulse(1.0, true);
                  }}
                  className="px-6 py-3 rounded-[12px] bg-[#fe1e34] hover:bg-[#e0192e] text-white text-xs font-mono font-extrabold uppercase tracking-wider shadow-[0_0_28px_rgba(254,30,52,0.5)] cursor-pointer"
                >
                  Commission Another Sculpt (${formatDisplayPrice(activePrice)})
                </button>
              </div>
            </motion.div>
          ) : (
            /* ================= SINGLE-PAGE GLASSMORPHIC "YOUR IDEA & INFO" + PAYPAL CHECKOUT ================= */
            <div className="relative z-20 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10">
              {/* Left 7 Columns: Frosted Glass & Neon "Your Idea & Info" Brief */}
              <div className="lg:col-span-7 space-y-6">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em] text-[#ff7b8a]">
                    <Sparkles className="w-3.5 h-3.5 text-[#fe1e34]" />
                    <span>DIRECT CHARACTER &amp; 3D SCULPTING BRIEF</span>
                    <span className="text-white/30">·</span>
                    <span className="text-[#22d3ee]">NO SIGN-UP REQUIRED</span>
                  </div>
                  <h2 className="font-display text-2xl sm:text-4xl font-extrabold uppercase tracking-tight text-[#fcfcfc]">
                    <GlitchDecodeText
                      text="YOUR CHARACTER & SCULPT IDEA"
                      triggerKey={decodeCycle}
                      reducedMotion={shouldReduceMotion}
                    />
                    <span className="text-[#fe1e34]">.</span>
                  </h2>
                </div>

                {/* 1. Target Character / 3D Sculpting Deliverable */}
                <div className="space-y-2.5">
                  <label className="block text-xs font-mono uppercase tracking-wider text-[#e2dfec]">
                    1. Select Character or 3D Sculpting Deliverable *
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {CHARACTER_DELIVERABLE_PRESETS.map((preset) => {
                      const active = selectedPresetId === preset.id;
                      return (
                        <motion.button
                          key={preset.id}
                          type="button"
                          whileHover={{ scale: 1.015, y: -1 }}
                          whileTap={{ scale: 0.985 }}
                          onClick={() => {
                            soundFX.playSelect();
                            setSelectedPresetId(preset.id);
                            triggerFormNeonPulse(0.75, true);
                          }}
                          className={`group relative overflow-hidden p-4 rounded-[16px] backdrop-blur-xl border text-left transition-all cursor-pointer ${
                            active
                              ? 'bg-gradient-to-br from-[#fe1e34]/25 via-[#fe1e34]/12 to-[#22d3ee]/10 border-[#fe1e34] shadow-[0_0_28px_rgba(254,30,52,0.32),inset_0_1px_1px_rgba(255,255,255,0.35)]'
                              : 'bg-white/[0.05] hover:bg-white/[0.09] border-white/[0.16] hover:border-white/[0.32] shadow-[inset_0_1px_1px_rgba(255,255,255,0.16)]'
                          }`}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="animate-neon-sweep pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/25 to-transparent"
                            />
                          )}
                          <div className="relative z-10 flex items-center justify-between gap-2">
                            <span className="font-display text-sm font-bold text-[#fcfcfc]">
                              {preset.title}
                            </span>
                            {active && (
                              <span className="w-4 h-4 rounded-full bg-[#fe1e34] shadow-[0_0_12px_#fe1e34] flex items-center justify-center shrink-0">
                                <Check className="w-2.5 h-2.5 text-white" />
                              </span>
                            )}
                          </div>
                          <div className="relative z-10 flex items-center justify-between gap-2 mt-1.5">
                            <span className="text-[10px] font-mono text-[#22d3ee]">
                              {preset.format}
                            </span>
                            <span className="text-[9px] font-mono uppercase tracking-wider text-[#b8b4c7]">
                              {preset.discipline}
                            </span>
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Your Character / Sculpt Idea (Frosted Glass Textarea with Neon Focus Ring) */}
                <div className="space-y-2">
                  <label
                    htmlFor="bf-character-idea-input"
                    className="block text-xs font-mono uppercase tracking-wider text-[#e2dfec]"
                  >
                    2. Describe Your Character or 3D Sculpt Idea *
                  </label>
                  <textarea
                    ref={ideaTextareaRef}
                    id="bf-character-idea-input"
                    rows={4}
                    value={characterIdea}
                    onFocus={() => triggerFormNeonPulse(0.55, false)}
                    onChange={(e) => {
                      setCharacterIdea(e.target.value);
                      if (formErrors.characterIdea) {
                        setFormErrors((prev) => ({ ...prev, characterIdea: '' }));
                      }
                    }}
                    placeholder="Describe your character or sculpture concept, pose, outfit, scale, or target use..."
                    className="w-full px-4 py-3.5 rounded-[14px] bg-white/[0.06] backdrop-blur-xl border border-white/[0.2] focus:border-[#fe1e34] focus:bg-white/[0.09] focus:shadow-[0_0_26px_rgba(254,30,52,0.35),inset_0_1px_1px_rgba(255,255,255,0.28)] text-sm text-[#fcfcfc] placeholder-[#9e9ab0] focus:outline-none transition-all"
                  />
                  {formErrors.characterIdea && (
                    <span className="text-xs text-[#ff6b7b] block">
                      {formErrors.characterIdea}
                    </span>
                  )}
                </div>

                {/* 3. Upload Reference Images / Sketches (Images Only, Multiple Supported) */}
                <div className="space-y-2">
                  <label className="block text-xs font-mono uppercase tracking-wider text-[#e2dfec]">
                    3. Upload Reference Images or Sketches{' '}
                    <span className="text-[#a8a4b8] normal-case">(Optional · Multiple Images)</span>
                  </label>
                  <ImageAttachmentUploader
                    inputId="bf-image-upload-input"
                    value={attachmentSummary}
                    accentColor="cyan"
                    multiple
                    imagesOnly
                    maxFiles={6}
                    label="Upload character reference images or sketches"
                    sublabel="PNG, JPG, WEBP, or GIF only · Up to 6 images"
                    onChange={(summary, info) => {
                      setAttachmentSummary(summary);
                      setAttachmentInfo(info);
                      triggerFormNeonPulse(0.85, false);
                    }}
                  />
                </div>

                {/* 4. Your Contact Info (Frosted Glass Inputs) */}
                <div className="space-y-3">
                  <span className="block text-xs font-mono uppercase tracking-wider text-[#e2dfec]">
                    4. Your Contact Info *
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="bf-client-name"
                        className="text-[11px] text-[#c7c3d4] block mb-1"
                      >
                        Your Name *
                      </label>
                      <input
                        id="bf-client-name"
                        type="text"
                        value={clientName}
                        onFocus={() => triggerFormNeonPulse(0.45, false)}
                        onChange={(e) => {
                          setClientName(e.target.value);
                          if (formErrors.clientName) {
                            setFormErrors((prev) => ({ ...prev, clientName: '' }));
                          }
                        }}
                        placeholder="Your Name"
                        className="w-full h-11 px-3.5 rounded-[12px] bg-white/[0.06] backdrop-blur-xl border border-white/[0.2] focus:border-[#fe1e34] focus:shadow-[0_0_20px_rgba(254,30,52,0.3)] text-sm text-[#fcfcfc] placeholder-[#9e9ab0] focus:outline-none transition-all"
                      />
                      {formErrors.clientName && (
                        <span className="text-[11px] text-[#ff6b7b] mt-1 block">
                          {formErrors.clientName}
                        </span>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="bf-client-email"
                        className="text-[11px] text-[#c7c3d4] block mb-1"
                      >
                        Email Address *
                      </label>
                      <input
                        id="bf-client-email"
                        type="email"
                        value={clientEmail}
                        onFocus={() => triggerFormNeonPulse(0.45, false)}
                        onChange={(e) => {
                          setClientEmail(e.target.value);
                          if (formErrors.clientEmail) {
                            setFormErrors((prev) => ({ ...prev, clientEmail: '' }));
                          }
                        }}
                        placeholder="you@domain.com"
                        className="w-full h-11 px-3.5 rounded-[12px] bg-white/[0.06] backdrop-blur-xl border border-white/[0.2] focus:border-[#fe1e34] focus:shadow-[0_0_20px_rgba(254,30,52,0.3)] text-sm text-[#fcfcfc] placeholder-[#9e9ab0] focus:outline-none transition-all"
                      />
                      {formErrors.clientEmail && (
                        <span className="text-[11px] text-[#ff6b7b] mt-1 block">
                          {formErrors.clientEmail}
                        </span>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="bf-client-handle"
                        className="text-[11px] text-[#c7c3d4] block mb-1"
                      >
                        Discord / WhatsApp (Optional)
                      </label>
                      <input
                        id="bf-client-handle"
                        type="text"
                        value={clientHandle}
                        onFocus={() => triggerFormNeonPulse(0.45, false)}
                        onChange={(e) => setClientHandle(e.target.value)}
                        placeholder="@handle or phone"
                        className="w-full h-11 px-3.5 rounded-[12px] bg-white/[0.06] backdrop-blur-xl border border-white/[0.2] focus:border-[#22d3ee] focus:shadow-[0_0_20px_rgba(34,211,238,0.3)] text-sm text-[#fcfcfc] placeholder-[#9e9ab0] focus:outline-none transition-all"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 text-xs text-[#d4d1de] cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={requiresNda}
                      onChange={(e) => setRequiresNda(e.target.checked)}
                      className="w-4 h-4 rounded accent-[#fe1e34]"
                    />
                    <Shield className="w-3.5 h-3.5 text-[#22d3ee] shrink-0" />
                    <span>Keep my character &amp; 3D sculpting project private under mutual NDA</span>
                  </label>
                </div>
              </div>

              {/* Right 5 Columns: Frosted Glass Checkout Summary + Code BF60 + PayPal Sandbox Guest Checkout */}
              <div className="lg:col-span-5 relative flex flex-col justify-between rounded-[22px] bg-white/[0.04] bg-gradient-to-b from-white/[0.09] via-[#0e0d18]/22 to-black/28 backdrop-blur-md border border-white/[0.22] p-5 sm:p-7 space-y-6 shadow-[0_20px_60px_rgba(0,0,0,0.45),inset_0_1px_1px_rgba(255,255,255,0.3)]">
                <div className="space-y-5">
                  {/* Live 2/5 Slots Left Urgency Header inside Checkout */}
                  <div className="rounded-[14px] bg-[#fe1e34]/15 backdrop-blur-md border border-[#fe1e34]/50 p-3.5 space-y-2 shadow-[0_0_24px_rgba(254,30,52,0.2)]">
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="text-[#ff8593] font-extrabold uppercase">
                        ⚡ {REMAINING_OFFER_SLOTS}/{TOTAL_OFFER_SLOTS} SLOTS LEFT
                      </span>
                      <span className="text-[#22d3ee] font-bold">ENDS NOV 30</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-black/60 overflow-hidden">
                      <motion.div
                        initial={{ width: '0%' }}
                        whileInView={{ width: '60%' }}
                        viewport={{ once: true }}
                        transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
                        className="h-full rounded-full bg-gradient-to-r from-[#fe1e34] to-[#22d3ee] shadow-[0_0_12px_#fe1e34]"
                      />
                    </div>
                  </div>

                  {/* Redeemable Code BF60 Input */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor="bf-promo-code-input"
                        className="font-mono uppercase tracking-wider text-[#e2dfec]"
                      >
                        Redeemable Code
                      </label>
                      {appliedPromo ? (
                        <button
                          type="button"
                          onClick={handleClearPromoCode}
                          className="text-[11px] font-mono text-[#ff7b8a] hover:underline cursor-pointer"
                        >
                          Remove Code ({appliedPromo})
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleApplyPromoCode('BF60')}
                          className="text-[11px] font-mono text-[#22d3ee] hover:underline cursor-pointer"
                        >
                          Apply BF60 (60% OFF)
                        </button>
                      )}
                    </div>

                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          id="bf-promo-code-input"
                          type="text"
                          value={promoInput}
                          onChange={(e) => handlePromoInputChange(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleApplyPromoCode();
                            }
                          }}
                          placeholder="Enter code (e.g. BF60)"
                          className="w-full h-11 pl-3.5 pr-9 rounded-[12px] bg-white/[0.07] backdrop-blur-xl border border-white/25 font-mono text-sm font-bold uppercase tracking-widest text-[#22d3ee] focus:outline-none focus:border-[#22d3ee] focus:shadow-[0_0_18px_rgba(34,211,238,0.35)]"
                        />
                        {promoInput.length > 0 && (
                          <button
                            type="button"
                            aria-label="Remove promo code"
                            data-testid="bf-clear-promo-btn"
                            onClick={handleClearPromoCode}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-[#9e9ab0] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.03 }}
                        whileTap={{ scale: 0.96 }}
                        data-testid="bf-apply-promo-btn"
                        onClick={() => handleApplyPromoCode()}
                        className="px-4 h-11 rounded-[12px] bg-[#22d3ee] hover:bg-[#3ce0f7] text-[#061317] font-mono text-xs font-extrabold uppercase tracking-wider shadow-[0_0_20px_rgba(34,211,238,0.4)] transition-all cursor-pointer"
                      >
                        Apply
                      </motion.button>
                    </div>

                    {promoError ? (
                      <p className="text-xs text-[#ff6b7b] font-medium">{promoError}</p>
                    ) : (
                      <p
                        className={`text-xs flex items-center gap-1.5 ${
                          isDiscountActive ? 'text-emerald-300' : 'text-[#b8b4c7]'
                        }`}
                      >
                        {isDiscountActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                        <span>{promoMessage}</span>
                      </p>
                    )}
                  </div>

                  {/* Frosted Price Breakdown */}
                  <div className="rounded-[16px] bg-white/[0.05] backdrop-blur-md border border-white/15 p-4 space-y-2.5 text-xs font-mono shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)]">
                    <div className="flex justify-between text-[#d4d1de]">
                      <span>Custom 3D Character / Sculpt</span>
                      <span className="tabular-nums">${formatUsdFixed(originalPrice)}</span>
                    </div>
                    <div className="flex justify-between text-[#d4d1de]">
                      <span>2 Revision Rounds + Commercial Rights</span>
                      <span className="text-emerald-300">INCLUDED</span>
                    </div>
                    {isDiscountActive && appliedPromo && (
                      <div className="flex justify-between text-[#22d3ee] font-bold">
                        <span>
                          Discount Code ({appliedPromo} · {discountPercent}% OFF)
                        </span>
                        <span className="tabular-nums">-${formatUsdFixed(savingsAmount)}</span>
                      </div>
                    )}
                    <div className="pt-3 border-t border-white/15 flex items-baseline justify-between">
                      <span className="text-sm font-bold text-[#fcfcfc]">TOTAL</span>
                      <div className="text-right">
                        <span
                          data-testid="bf-checkout-total"
                          className="font-display text-3xl font-normal px-0 ml-0 mr-[33px] text-[#fcfcfc] tabular-nums"
                        >
                          ${formatUsdFixed(activePrice)}
                        </span>
                        <span className="text-[10px] text-[#b8b4c7] block">USD</span>
                      </div>
                    </div>
                  </div>

                  {attachmentInfo?.previewDataUrl && (
                    <div className="flex items-center gap-3 p-2.5 rounded-[12px] bg-white/[0.06] border border-white/15">
                      {attachmentInfo.items && attachmentInfo.items.length > 1 ? (
                        <div className="flex -space-x-2 shrink-0">
                          {attachmentInfo.items.slice(0, 3).map((item) => (
                            <img
                              key={item.id}
                              src={item.previewDataUrl}
                              alt={item.fileName}
                              loading="lazy"
                              decoding="async"
                              className="w-9 h-9 rounded-lg object-cover border border-white/30 bg-[#0c0b12]"
                            />
                          ))}
                        </div>
                      ) : (
                        <img
                          src={attachmentInfo.previewDataUrl}
                          alt={attachmentInfo.fileName}
                          loading="lazy"
                          decoding="async"
                          className="w-10 h-10 rounded-lg object-cover border border-white/20 shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] font-mono uppercase text-emerald-300 block">
                          {attachmentInfo.items && attachmentInfo.items.length > 1
                            ? `${attachmentInfo.items.length} Reference Images Attached`
                            : 'Reference Image Attached'}
                        </span>
                        <span className="text-xs text-[#fcfcfc] truncate block">
                          {attachmentInfo.items && attachmentInfo.items.length > 1
                            ? attachmentInfo.items.map((i) => i.fileName).join(', ')
                            : attachmentInfo.fileName}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* PayPal Official Checkout Button */}
                <div className="space-y-3 pt-2 flex flex-col items-center">
                  {checkoutError && (
                    <div className="w-full p-3 rounded-[10px] bg-[#fe1e34]/20 border border-[#fe1e34]/60 text-xs text-[#ff8593]">
                      {checkoutError}
                    </div>
                  )}

                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.02, y: -1 }}
                    whileTap={{ scale: 0.98 }}
                    data-testid="bf-paypal-checkout-btn"
                    disabled={isCreatingOrder}
                    onClick={handleInitiatePayPalCheckout}
                    className="w-full sm:w-auto sm:min-w-[250px] sm:max-w-[290px] py-3 px-6 rounded-[12px] bg-[#FFC439] hover:bg-[#f7bb2b] text-[#003087] font-display text-sm sm:text-[15px] font-extrabold tracking-tight shadow-[0_12px_34px_rgba(255,196,57,0.35)] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <span className="italic font-black text-lg tracking-tighter">
                      <span className="text-[#003087]">Pay</span>
                      <span className="text-[#0079C1]">Pal</span>
                    </span>
                    <span className="text-sm font-bold text-[#001c64]">
                      {isCreatingOrder
                        ? 'Connecting PayPal...'
                        : `Checkout · $${formatUsdFixed(activePrice)} USD`}
                    </span>
                  </motion.button>

                  <div className="pt-1 flex items-center justify-center gap-1.5 text-[10px] font-mono text-[#c4c0cf] text-center">
                    <Lock className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span className="truncate">
                      Secure PayPal &amp; Debit/Credit Card Checkout
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </motion.section>

      {/* =====================================================================
          PAYPAL OFFICIAL CHECKOUT MODAL (CLEAN PRODUCTION VERSION)
      ===================================================================== */}
      <AnimatePresence>
        {paypalModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="PayPal Official Checkout"
            onWheel={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            className="fixed inset-0 z-[95] bg-black/70 backdrop-blur-xl flex items-center justify-center p-3 sm:p-5 overflow-y-auto overscroll-contain"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              className="w-full max-w-md max-h-[88vh] flex flex-col rounded-[24px] bg-[#0e0d16]/92 backdrop-blur-2xl border border-white/25 text-[#fcfcfc] shadow-[0_30px_90px_rgba(0,0,0,0.95),inset_0_1px_1px_rgba(255,255,255,0.3)] overflow-hidden my-auto"
            >
              <div className="bg-gradient-to-r from-[#003087] to-[#0070ba] px-5 sm:px-6 py-3.5 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <span className="italic font-black text-xl tracking-tight text-white">
                    Pay<span className="text-[#7fd3ff]">Pal</span>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-black/30 text-[10px] font-mono uppercase text-white/95">
                    Official Checkout
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPaypalModalOpen(false)}
                  className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto overscroll-contain flex-1 min-h-0">
                <div className="flex items-center justify-between pb-4 border-b border-white/15">
                  <div className="min-w-0 pr-2">
                    <span className="text-[10px] font-mono uppercase text-[#b8b4c7] block">
                      3D Character &amp; Sculpting Commission
                    </span>
                    <span className="text-xs font-mono text-[#22d3ee] font-bold truncate block">
                      {
                        (
                          CHARACTER_DELIVERABLE_PRESETS.find((p) => p.id === selectedPresetId) ||
                          CHARACTER_DELIVERABLE_PRESETS[0]
                        ).title
                      }
                    </span>
                    {activeOrderId && (
                      <span className="text-[10px] font-mono text-[#9e9ab0] block mt-0.5">
                        Order ID: {activeOrderId}
                      </span>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-display text-2xl font-extrabold text-[#fcfcfc] tabular-nums">
                      ${formatUsdFixed(activePrice)}
                    </span>
                    {isDiscountActive && appliedPromo && (
                      <span className="text-[10px] font-mono text-emerald-300 block">
                        {appliedPromo} (-${formatUsdFixed(savingsAmount)})
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-[14px] bg-white/[0.06] border border-white/15 p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#b8b4c7]">Client Email</span>
                    <span className="text-[#fcfcfc] font-semibold truncate max-w-[200px]">
                      {clientEmail}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#b8b4c7]">Commission</span>
                    <span className="text-[#fcfcfc]">
                      Character &amp; 3D Sculpt (
                      {isDiscountActive
                        ? `${discountPercent}% OFF · $${formatUsdFixed(activePrice)}`
                        : `$${formatUsdFixed(activePrice)}`}
                      )
                    </span>
                  </div>
                </div>

                {/* Official Live PayPal Buttons (PayPal Wallet + Debit/Credit Card) */}
                <div className="rounded-[14px] bg-white/[0.06] border border-white/15 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider">
                    <span className="text-[#22d3ee] font-bold">
                      Pay with PayPal or Debit / Credit Card
                    </span>
                    <span className="text-emerald-300">
                      {isCapturingOrder
                        ? 'Processing Payment...'
                        : paypalSdkReady
                          ? 'PayPal Ready ✓'
                          : 'Loading PayPal...'}
                    </span>
                  </div>

                  <div
                    ref={paypalButtonsContainerRef}
                    data-testid="bf-official-paypal-buttons"
                    className="min-h-[110px] rounded-[10px] bg-white/95 p-3 text-black"
                  />

                  {paypalSdkError && (
                    <p className="text-[10px] font-mono text-[#ff8593]">{paypalSdkError}</p>
                  )}
                </div>

                {checkoutError && (
                  <div className="p-3 rounded-[10px] bg-[#fe1e34]/20 border border-[#fe1e34]/60 text-[11px] text-[#ff8593] leading-relaxed">
                    {checkoutError}
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Persistent Real-Time Scroll-Morphing Floating Circular 'Claim Now' Button */}
      {typeof document !== 'undefined' &&
        createPortal(
          <button
            ref={morphPortalBtnRef}
            type="button"
            aria-label="Claim Now"
            onMouseEnter={() => soundFX.playHover()}
            onClick={scrollToCheckout}
            style={{
              opacity: 0,
              pointerEvents: 'none',
              borderRadius: '14px',
              willChange: 'transform, width, height, border-radius',
            }}
            className="fixed top-0 left-0 z-[120] group overflow-hidden bg-gradient-to-br from-[#fe1e34] via-[#ff2e44] to-[#c8143b] text-white font-display font-extrabold uppercase border border-white/40 shadow-[0_10px_32px_rgba(254,30,52,0.68),0_0_18px_rgba(34,211,238,0.32),inset_0_1px_1px_rgba(255,255,255,0.55)] hover:shadow-[0_12px_46px_rgba(254,30,52,0.95),0_0_24px_rgba(34,211,238,0.58)] flex items-center justify-center text-center cursor-pointer select-none"
          >
            {/* Continuous sweeping holographic sheen */}
            <span
              aria-hidden="true"
              className="animate-neon-sweep pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent"
            />
            {/* Inner neon rim ring that morphs border-radius in lockstep */}
            <span
              ref={morphRingRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-[#22d3ee]/65"
              style={{ borderRadius: '14px' }}
            />
            {/* Outgoing Hero Pill Content (fades smoothly during first half of morph) */}
            <span
              ref={morphInlineLabelRef}
              className="pointer-events-none absolute inset-0 z-10 inline-flex items-center justify-center gap-2 text-xs sm:text-sm tracking-[0.04em] whitespace-nowrap"
              style={{ opacity: 1 }}
            >
              <Flame className="w-3.5 h-3.5 shrink-0" />
              <span>Claim Your Slot</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </span>
            {/* Incoming Circular Floating Content — ONLY 'Claim Now' text */}
            <span
              ref={morphCircleLabelRef}
              className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-2 text-[11px] sm:text-xs tracking-[0.06em] leading-[1.12] text-center"
              style={{ opacity: 0 }}
            >
              Claim
              <br />
              Now
            </span>
          </button>,
          document.body
        )}
    </div>
  );
};
