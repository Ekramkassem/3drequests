import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ClientRequestRecord,
  DesignRequestForm,
  PortfolioSectorItem,
  SectorIconKey,
  ValidationResult,
} from '../types.ts';
import { validateDesignRequest } from '../utils/calculator.ts';
import { usePortfolioCms } from '../context/PortfolioCmsContext.tsx';
import {
  X,
  Printer,
  Wrench,
  User,
  Film,
  Building,
  Sparkles,
  Zap,
  Clock,
  Check,
  Flame,
  Award,
  Layers,
  Box,
  Cpu,
  Disc,
  Gamepad2,
  Shapes,
  Shield,
  Upload,
  ArrowLeft,
  ArrowRight,
  Volume2,
  VolumeX,
  CheckCircle2,
  Paperclip,
} from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { soundFX } from '../utils/soundFX.ts';

interface DesignRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  preselectedType?: string;
  preselectedBudget?: string;
}

const SECTOR_ICON_MAP: Record<SectorIconKey, React.ComponentType<{ className?: string }>> = {
  sparkles: Sparkles,
  cpu: Cpu,
  flame: Flame,
  disc: Disc,
  gamepad: Gamepad2,
  box: Box,
  shapes: Shapes,
  building: Building,
  layers: Layers,
};

function resolveSectorIcon(sector: PortfolioSectorItem) {
  if (sector.id === '3dprint') return Printer;
  if (sector.id === 'character') return User;
  if (sector.id === 'animation') return Film;
  if (sector.id === 'product') return Wrench;
  return SECTOR_ICON_MAP[sector.iconKey] || Box;
}

/**
 * Showroom-inspired 60fps RGB Neon Perimeter Edge-Light Canvas.
 * Mirrors the drifting three-channel edge light shader from VektorSectorGallery
 * around the modal's left, right, top, and bottom glass rims while keeping the
 * interior clean and legible.
 */
const ShowroomEdgeGlowCanvas: React.FC<{
  pulseBoostRef: React.MutableRefObject<number>;
  reducedMotion: boolean;
}> = ({ pulseBoostRef, reducedMotion }) => {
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
    let startTime = performance.now();
    let lastTime = startTime;

    const renderFrame = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Decay interactive click/step pulse smoothly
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

          // Three independent drifting RGB showroom edge light waves
          const lr =
            0.5 + 0.5 * (0.62 * Math.sin(2.0 * ang + 0.65 * T) + 0.38 * Math.sin(3.0 * ang - 0.45 * T + 1.7));
          const lg =
            0.5 + 0.5 * (0.62 * Math.sin(2.0 * ang - 0.52 * T + 2.3) + 0.38 * Math.sin(ang - 0.36 * T + 4.1));
          const lb =
            0.5 + 0.5 * (0.62 * Math.sin(ang + 0.44 * T + 4.6) + 0.38 * Math.sin(3.0 * ang + 0.58 * T + 0.9));

          const smooth = (edge0: number, edge1: number, x: number) => {
            const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
            return t * t * (3 - 2 * t);
          };

          const R = smooth(0.28, 0.88, lr);
          const G = smooth(0.32, 0.9, lg) * (1 - 0.6 * R);
          const B = smooth(0.28, 0.9, lb);

          // Blend signature studio crimson with Vektor cyan/indigo edge dispersion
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
      className="pointer-events-none absolute inset-0 w-full h-full rounded-[22px] opacity-95 mix-blend-screen z-10"
    />
  );
};

/**
 * Scramble-Decode Animated Headline matching the Vektor showroom aesthetic.
 */
const SCRAMBLE_GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#';

const GlitchDecodeHeading: React.FC<{
  text: string;
  triggerKey: string | number;
  className?: string;
  id?: string;
  reducedMotion: boolean;
}> = ({ text, triggerKey, className = '', id, reducedMotion }) => {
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
    const totalFrames = 11;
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
          if (ch === ' ' || ch === '?' || ch === '!' || ch === '&') return ch;
          if (idx < lockedChars) return ch;
          if (idx < lockedChars + 5) {
            return SCRAMBLE_GLYPHS[(idx * 7 + frame * 5) % SCRAMBLE_GLYPHS.length];
          }
          return ch;
        })
        .join('');
      setDisplay(next);
    }, 24);

    return () => window.clearInterval(interval);
  }, [text, triggerKey, reducedMotion]);

  return (
    <h3
      id={id}
      className={`${className} ${glitching ? 'glitch-text-active' : ''}`}
      style={{ textWrap: 'balance' }}
    >
      {display}
    </h3>
  );
};

/**
 * Brief Showroom Block-Reveal & Chromatic Glitch Sweep flashed on step changes.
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
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden rounded-[22px]"
    >
      {/* Chromatic horizontal slice */}
      <div className="animate-showroom-glitch absolute inset-0 bg-gradient-to-r from-[#fe1e34]/22 via-[#22d3ee]/16 to-[#6366f1]/22 mix-blend-screen" />
      {/* Subtle 5x4 micro-grid flash echoing Vektor's block-reveal */}
      <motion.div
        initial={{ opacity: 0.45 }}
        animate={{ opacity: 0 }}
        transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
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

// Direct DOM CSS-variable cursor spotlight helper (zero React re-renders on pointer move)
const handleSpotlightMove = (e: React.PointerEvent<HTMLElement>) => {
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
  el.style.setProperty('--my', `${e.clientY - rect.top}px`);
};

// Direction-aware framer-motion variants for smooth in-and-out step animations
const stageVariants = {
  enter: (dir: number) => ({
    opacity: 0,
    x: dir > 0 ? 34 : -34,
    scale: 0.985,
    filter: 'blur(6px)',
  }),
  center: {
    opacity: 1,
    x: 0,
    scale: 1,
    filter: 'blur(0px)',
    transition: {
      duration: 0.32,
      ease: [0.16, 1, 0.3, 1] as const,
      staggerChildren: 0.04,
      delayChildren: 0.03,
    },
  },
  exit: (dir: number) => ({
    opacity: 0,
    x: dir > 0 ? -34 : 34,
    scale: 0.985,
    filter: 'blur(6px)',
    transition: {
      duration: 0.2,
      ease: [0.4, 0, 1, 1] as const,
    },
  }),
};

const itemRevealVariants = {
  enter: { opacity: 0, y: 12 },
  center: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.28, ease: [0.16, 1, 0.3, 1] as const },
  },
};

export const DesignRequestModal: React.FC<DesignRequestModalProps> = ({
  isOpen,
  onClose,
  preselectedType,
  preselectedBudget,
}) => {
  const shouldReduceMotion = !!useReducedMotion();
  const { publishedSectors, defaultRecipientEmail, submitClientRequest } = usePortfolioCms();

  // Effortless 3-Step High-Conversion Flow:
  // 1: What are we building? | 2: Pace, Extras & Budget | 3: Your Idea & Contact
  const [stage, setStage] = useState<number>(1);
  const [direction, setDirection] = useState<number>(1);
  const [glitchBurstKey, setGlitchBurstKey] = useState<number>(0);
  const [selectedTierIndex, setSelectedTierIndex] = useState<number>(1);
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [budgetCurrency, setBudgetCurrency] = useState<'USD' | 'EUR' | 'GBP'>('USD');
  const [budgetMode, setBudgetMode] = useState<'single' | 'range'>('single');
  const [budgetSingle, setBudgetSingle] = useState<string>('');
  const [budgetMin, setBudgetMin] = useState<string>('');
  const [budgetMax, setBudgetMax] = useState<string>('');
  const [budgetError, setBudgetError] = useState<string>('');
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(() => !soundFX.getMuted());
  const [failedThumbnails, setFailedThumbnails] = useState<Record<string, boolean>>({});
  const pulseBoostRef = useRef<number>(0);
  const budgetInputRef = useRef<HTMLInputElement>(null);

  const CURRENCY_SYMBOL: Record<'USD' | 'EUR' | 'GBP', string> = {
    USD: '$',
    EUR: '€',
    GBP: '£',
  };

  const defaultSector = publishedSectors[0] || {
    id: 'product',
    label: 'Product Design',
    subtitle: 'Consumer hardware & visuals',
    iconKey: 'cpu' as SectorIconKey,
    thumbnail: '',
    sortOrder: 0,
    isPublished: true,
  };

  const [formData, setFormData] = useState<DesignRequestForm>({
    projectType: preselectedType || defaultSector.label,
    sectorId: defaultSector.id,
    sectorLabel: defaultSector.label,
    projectDescription: '',
    referenceLinks: '',
    desiredOutcome: 'Ready-to-use 3D model and studio visuals',
    fileAttachmentName: '',
    budgetRange: '',
    desiredTimeline: 'Standard Sprint (2–4 Days)',
    additionalRequirements: '',
    name: '',
    email: '',
    preferredChannel: '',
    company: '',
    requiresNda: true,
  });

  const [validation, setValidation] = useState<ValidationResult>({ isValid: true, errors: {} });
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isSuccess, setIsSuccess] = useState<boolean>(false);
  const [referenceCode, setReferenceCode] = useState<string>('');
  const [submittedRecord, setSubmittedRecord] = useState<ClientRequestRecord | null>(null);

  // Plain-English, conversion-focused package options (zero heavy jargon!)
  const executionTiers = [
    {
      name: 'Fast 3D Model',
      backendName: 'Maker Sprint',
      timelineValue: 'Rush Sprint (24–48 Hours)',
      eta: '1–2 Days',
      tag: 'Fastest',
      icon: Zap,
      summary: 'Great for a quick prototype, 3D print, or testing your idea fast.',
    },
    {
      name: 'Launch-Ready 3D',
      backendName: 'Studio Benchmark',
      timelineValue: 'Standard Sprint (2–4 Days)',
      eta: '2–4 Days',
      tag: 'Most Popular',
      icon: Flame,
      summary: 'Detailed 3D model plus crisp photoreal studio images for pitches & stores.',
    },
    {
      name: 'Full 3D Showcase',
      backendName: 'Flagship Production',
      timelineValue: 'Flexible (1–2 Weeks)',
      eta: '4–7 Days',
      tag: 'Complete',
      icon: Award,
      summary: 'Multi-part build, smooth motion video, and an interactive web preview.',
    },
  ];

  // Plain-English 1-tap optional extras
  const optionalExtras = [
    {
      id: 'stl-slicing',
      label: '3D Print Ready Check',
      hint: 'Checked for smooth printing',
      backendLabel: 'Watertight Slicing & Wall-Thickness Audit',
      icon: Printer,
    },
    {
      id: 'turntable-video',
      label: '360° Spin Video',
      hint: 'Smooth showcase clip',
      backendLabel: '4K 360° Looping Turntable Video (60fps)',
      icon: Film,
    },
    {
      id: 'rush-delivery',
      label: '24h Express Rush',
      hint: 'Jump to front of queue',
      backendLabel: '24h Lightning Rush Delivery Guarantee',
      icon: Zap,
    },
    {
      id: 'source-step',
      label: 'Editable Source Files',
      hint: 'Tweak anytime later',
      backendLabel: 'Native SolidWorks / Parametric STEP Master',
      icon: Wrench,
    },
    {
      id: 'ar-preview',
      label: 'Web & AR Preview',
      hint: 'View on phone or site',
      backendLabel: 'AR Interactive glTF Web Asset',
      icon: Box,
    },
  ];

  // Format client-entered budget cleanly into formData.budgetRange (zero fixed studio prices)
  const syncClientBudget = useCallback(
    (
      nextMode: 'single' | 'range',
      nextCurrency: 'USD' | 'EUR' | 'GBP',
      nextSingle: string,
      nextMin: string,
      nextMax: string
    ) => {
      const sym = CURRENCY_SYMBOL[nextCurrency];
      const cleanNum = (raw: string) => raw.replace(/[^0-9.]/g, '');

      if (nextMode === 'single') {
        const cleaned = cleanNum(nextSingle);
        const formatted = cleaned ? `${sym}${Number(cleaned).toLocaleString()} ${nextCurrency}` : '';
        setFormData((prev) => ({ ...prev, budgetRange: formatted }));
        if (cleaned && Number(cleaned) > 0) setBudgetError('');
      } else {
        const cMin = cleanNum(nextMin);
        const cMax = cleanNum(nextMax);
        let formatted = '';
        if (cMin && cMax) {
          formatted = `${sym}${Number(cMin).toLocaleString()} – ${sym}${Number(cMax).toLocaleString()} ${nextCurrency}`;
        } else if (cMin) {
          formatted = `From ${sym}${Number(cMin).toLocaleString()} ${nextCurrency}`;
        } else if (cMax) {
          formatted = `Up to ${sym}${Number(cMax).toLocaleString()} ${nextCurrency}`;
        }
        setFormData((prev) => ({ ...prev, budgetRange: formatted }));
        if ((cMin && Number(cMin) > 0) || (cMax && Number(cMax) > 0)) setBudgetError('');
      }
    },
    []
  );

  const triggerNeonPulse = useCallback((strength = 0.85, withGlitch = false) => {
    pulseBoostRef.current = Math.min(1.2, Math.max(pulseBoostRef.current, strength));
    if (withGlitch) {
      setGlitchBurstKey((k) => k + 1);
    }
  }, []);

  // Sync global mute indicator
  useEffect(() => {
    return soundFX.subscribe((muted) => setSfxEnabled(!muted));
  }, []);

  // Play showroom boot sound & subtle edge pulse when opening
  useEffect(() => {
    if (isOpen) {
      soundFX.playModalOpen();
      triggerNeonPulse(1.0, true);
    }
  }, [isOpen, triggerNeonPulse]);

  // Preselect matching sector when invoked from a sector card or CTA (never inject a fixed price)
  useEffect(() => {
    if (publishedSectors.length === 0) return;
    setFormData((prev) => {
      if (preselectedType) {
        const lower = preselectedType.toLowerCase();
        const match = publishedSectors.find(
          (s) => s.id.toLowerCase() === lower || s.label.toLowerCase() === lower
        );
        if (match) {
          return {
            ...prev,
            sectorId: match.id,
            sectorLabel: match.label,
            projectType: match.label,
          };
        }
        return { ...prev, projectType: preselectedType };
      }
      if (prev.sectorId && publishedSectors.some((s) => s.id === prev.sectorId)) {
        return prev;
      }
      const first = publishedSectors[0];
      return {
        ...prev,
        sectorId: first.id,
        sectorLabel: first.label,
        projectType: first.label,
      };
    });
  }, [preselectedType, preselectedBudget, publishedSectors]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const goToStage = useCallback(
    (nextStage: number) => {
      if (nextStage === stage) return;
      const dir = nextStage > stage ? 1 : -1;
      setDirection(dir);
      setStage(nextStage);
      soundFX.playGlitchShift(dir);
      triggerNeonPulse(0.95, true);
    },
    [stage, triggerNeonPulse]
  );

  const handleNextStage = () => {
    if (stage === 1 && !formData.sectorId && !formData.projectType) return;
    if (stage === 2) {
      const hasBudget = formData.budgetRange.trim().length > 0;
      if (!hasBudget) {
        setBudgetError('Please set your budget before continuing.');
        soundFX.playStep(-1);
        triggerNeonPulse(0.7, true);
        budgetInputRef.current?.focus();
        return;
      }
    }
    goToStage(Math.min(stage + 1, 3));
  };

  const handlePrevStage = () => {
    goToStage(Math.max(stage - 1, 1));
  };

  const toggleAddon = (id: string) => {
    setSelectedAddons((prev) => {
      const willEquip = !prev.includes(id);
      soundFX.playPowerup(willEquip);
      triggerNeonPulse(0.55, false);
      return willEquip ? [...prev, id] : prev.filter((a) => a !== id);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = validateDesignRequest(formData);
    setValidation(v);
    if (!v.isValid) {
      soundFX.playStep(-1);
      triggerNeonPulse(0.65, true);
      return;
    }

    setIsSubmitting(true);
    triggerNeonPulse(1.0, false);

    const ref = `REQ-${Math.floor(100000 + Math.random() * 900000)}`;
    const matchedSector = publishedSectors.find(
      (s) => s.id === formData.sectorId || s.label === formData.projectType
    );
    const chosenTier = executionTiers[selectedTierIndex] || executionTiers[1];
    const equippedLabels = optionalExtras
      .filter((a) => selectedAddons.includes(a.id))
      .map((a) => a.backendLabel);

    const res = await submitClientRequest({
      referenceCode: ref,
      source: 'request-modal',
      sectorId: matchedSector?.id || formData.sectorId || 'product',
      sectorLabel: matchedSector?.label || formData.sectorLabel || formData.projectType,
      projectType: formData.projectType,
      executionTier: chosenTier.backendName,
      addons: equippedLabels,
      budgetRange: formData.budgetRange,
      desiredTimeline: formData.desiredTimeline || chosenTier.timelineValue,
      projectDescription: formData.projectDescription,
      fileAttachmentName: formData.fileAttachmentName,
      requiresNda: formData.requiresNda,
      name: formData.name,
      email: formData.email,
      company: formData.company,
      preferredChannel: formData.preferredChannel,
      recipientEmail: defaultRecipientEmail,
    });

    setIsSubmitting(false);
    soundFX.playLaunchSuccess();
    triggerNeonPulse(1.2, true);
    setReferenceCode(ref);
    if (res.record) {
      setSubmittedRecord(res.record);
    }
    setIsSuccess(true);
  };

  const handleCloseSuccess = () => {
    soundFX.playSelect();
    setIsSuccess(false);
    setSubmittedRecord(null);
    setStage(1);
    onClose();
  };

  const stepMeta = [
    { num: 1, label: 'Category' },
    { num: 2, label: 'Scope & Budget' },
    { num: 3, label: 'Your Idea' },
  ];

  const descRemaining = Math.max(0, 15 - formData.projectDescription.trim().length);
  const activeTier = executionTiers[selectedTierIndex] || executionTiers[1];

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="request-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="briefing-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          style={{ perspective: 1200 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-transparent overflow-y-auto"
          onClick={() => {
            soundFX.playHover();
            onClose();
          }}
        >
          {/* Ambient Outer Showroom Neon Aura Behind Frosted Glass Modal (No Dark Side Veil) */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 overflow-hidden"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.72 }}
              animate={{ opacity: 0.44, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(90vw,860px)] h-[min(82vh,680px)] rounded-[40px] blur-[88px] bg-[conic-gradient(from_120deg_at_50%_50%,rgba(254,30,52,0.45)_0deg,rgba(99,102,241,0.36)_120deg,rgba(34,211,238,0.34)_240deg,rgba(254,30,52,0.45)_360deg)]"
            />
          </div>

          <motion.div
            key="request-modal-shell"
            initial={
              shouldReduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.72, y: 56, rotateX: 11, filter: 'blur(10px)' }
            }
            animate={
              shouldReduceMotion
                ? { opacity: 1 }
                : { opacity: 1, scale: 1, y: 0, rotateX: 0, filter: 'blur(0px)' }
            }
            exit={
              shouldReduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.84, y: 36, rotateX: -7, filter: 'blur(8px)' }
            }
            transition={
              shouldReduceMotion
                ? { duration: 0.2 }
                : { type: 'spring', stiffness: 320, damping: 24, mass: 0.85 }
            }
            style={{ transformOrigin: 'center center' }}
            className="relative w-full max-w-[780px] rounded-[22px] bg-[#0b0a12]/38 bg-gradient-to-br from-white/[0.11] via-[#0c0b14]/32 to-[#07070c]/46 backdrop-blur-xl backdrop-saturate-150 border border-white/[0.22] shadow-[0_28px_90px_rgba(0,0,0,0.52),inset_0_1px_1px_rgba(255,255,255,0.32)] my-6 text-left text-[#fcfcfc] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Opening Pop-Up Holographic Neon Flare Ring */}
            {!shouldReduceMotion && (
              <motion.div
                aria-hidden="true"
                initial={{ opacity: 0.85, scale: 0.88 }}
                animate={{ opacity: 0, scale: 1.06 }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute inset-0 z-30 rounded-[22px] border-2 border-[#fe1e34]/80 shadow-[0_0_45px_rgba(254,30,52,0.75),inset_0_0_32px_rgba(34,211,238,0.45)]"
              />
            )}

            {/* 1. Showroom RGB Neon Perimeter Side Lights (Live 60fps Drifting Edge Glow) */}
            <ShowroomEdgeGlowCanvas
              pulseBoostRef={pulseBoostRef}
              reducedMotion={shouldReduceMotion}
            />

            {/* 2. Side Glass Rim Specular Lines (Echoing Showroom Canvas Left & Right Neon Bars) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-8 left-0 w-[2px] z-20 bg-gradient-to-b from-transparent via-[#fe1e34]/90 to-transparent shadow-[0_0_18px_rgba(254,30,52,0.95)]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-8 right-0 w-[2px] z-20 bg-gradient-to-b from-transparent via-[#22d3ee]/80 to-transparent shadow-[0_0_18px_rgba(34,211,238,0.9)]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-0 h-[1px] z-20 bg-gradient-to-r from-transparent via-white/55 to-transparent"
            />

            {/* 3. Subtle Frosted Micro-Grid */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-20 bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:32px_32px]"
            />

            {/* 4. Showroom Glitch & Block-Reveal Sweep on Transitions */}
            <GlitchTransitionSweep burstKey={glitchBurstKey} reducedMotion={shouldReduceMotion} />

            {/* Inner Content Frame */}
            <div className="relative z-20 p-5 sm:p-8 md:p-9">
              {/* Top Utility Controls: Sound Toggle + Close */}
              <div className="flex items-center justify-between gap-4 mb-5">
                <div className="flex items-center gap-2.5 text-xs font-mono text-[#a7a4ae]">
                  <span className="text-[#fcfcfc] font-semibold tracking-tight">3D Requests</span>
                  <span aria-hidden="true" className="text-white/25">/</span>
                  <span>Free Project Quote</span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const nextMuted = soundFX.toggleMute();
                      setSfxEnabled(!nextMuted);
                      if (!nextMuted) soundFX.playBlip(660, 0.055, 0.045);
                    }}
                    aria-pressed={sfxEnabled}
                    aria-label={sfxEnabled ? 'Mute sound effects' : 'Enable sound effects'}
                    className="h-9 px-2.5 rounded-[10px] border border-white/[0.12] bg-white/[0.04] hover:border-white/30 hover:bg-white/[0.08] text-[#d4d2d2] hover:text-[#fcfcfc] inline-flex items-center gap-1.5 text-[11px] font-mono transition-all cursor-pointer"
                  >
                    {sfxEnabled ? (
                      <Volume2 className="w-3.5 h-3.5 text-[#22d3ee]" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5 text-[#737373]" />
                    )}
                    <span className="hidden sm:inline">SFX</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playHover();
                      onClose();
                    }}
                    aria-label="Close request form"
                    className="w-9 h-9 rounded-[10px] border border-white/[0.12] bg-white/[0.04] hover:border-[#fe1e34]/70 hover:bg-[#fe1e34]/15 text-[#d4d2d2] hover:text-[#fcfcfc] inline-flex items-center justify-center transition-all cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {isSuccess && submittedRecord ? (
                /* ================= VICTORY / CONFIRMATION VIEW ================= */
                <motion.div
                  key="request-success-stage"
                  initial={{ opacity: 0, scale: 0.95, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
                  className="py-4 sm:py-6 text-center space-y-6"
                >
                  <motion.div
                    initial={{ scale: 0.7, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 280, damping: 20, delay: 0.06 }}
                    className="w-16 h-16 rounded-[16px] bg-gradient-to-br from-[#fe1e34]/20 via-[#15131a] to-[#22d3ee]/20 border border-white/25 flex items-center justify-center mx-auto shadow-[0_0_40px_rgba(254,30,52,0.38),0_0_24px_rgba(34,211,238,0.22)]"
                  >
                    <CheckCircle2 className="w-8 h-8 text-[#fcfcfc]" />
                  </motion.div>

                  <div className="space-y-2.5 max-w-lg mx-auto">
                    <div className="text-xs font-mono text-[#22d3ee] tracking-wide">
                      Request #{referenceCode}
                      <span aria-hidden="true" className="mx-2 text-white/25">·</span>
                      <span className="text-[#d4d2d2]">Reply within 12 hours</span>
                    </div>

                    <GlitchDecodeHeading
                      text="We've got your idea!"
                      triggerKey="success-title"
                      reducedMotion={shouldReduceMotion}
                      className="font-display text-2xl sm:text-4xl font-extrabold text-[#fcfcfc] tracking-tight"
                    />

                    <p className="text-sm sm:text-[15px] text-[#c4c1cb] leading-relaxed">
                      Thanks, <strong className="text-[#fcfcfc] font-semibold">{submittedRecord.name}</strong>. Our 3D team is reviewing your request and will send your custom quote to{' '}
                      <span className="text-[#fcfcfc] underline decoration-white/30 underline-offset-4">
                        {submittedRecord.email}
                      </span>{' '}
                      within 12 hours.
                    </p>
                  </div>

                  {/* Clean Summary Strip (Single Elevation, Zero Nested Card Clutter) */}
                  <div className="max-w-lg mx-auto rounded-[14px] bg-white/[0.03] border border-white/[0.1] divide-y divide-white/[0.07] text-xs text-left">
                    <div className="flex items-center justify-between px-4 py-3">
                      <span className="text-[#9e9aa8]">Category</span>
                      <span className="text-[#fcfcfc] font-semibold">{submittedRecord.sectorLabel}</span>
                    </div>
                    <div className="flex items-center justify-between px-4 py-3">
                      <span className="text-[#9e9aa8]">Package &amp; Pace</span>
                      <span className="text-[#fcfcfc] font-medium">
                        {activeTier.name} · {activeTier.eta}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-4 py-3">
                      <span className="text-[#9e9aa8]">Budget Range</span>
                      <span className="text-[#fe1e34] font-semibold tabular-nums">
                        {submittedRecord.budgetRange}
                      </span>
                    </div>
                    {selectedAddons.length > 0 && (
                      <div className="flex items-center justify-between px-4 py-3">
                        <span className="text-[#9e9aa8]">Extras Added</span>
                        <span className="text-[#fcfcfc]">{selectedAddons.length} selected</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2">
                    <motion.button
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      type="button"
                      onPointerMove={handleSpotlightMove}
                      onMouseEnter={() => soundFX.playHover()}
                      onClick={handleCloseSuccess}
                      className="relative overflow-hidden px-8 py-3.5 rounded-[12px] bg-[#fe1e34] hover:bg-[#ff2b40] text-white text-sm font-semibold tracking-tight transition-all shadow-[0_0_32px_rgba(254,30,52,0.45)] cursor-pointer"
                    >
                      <span
                        aria-hidden="true"
                        className="animate-neon-sweep pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent"
                      />
                      <span className="relative z-10">Back to 3D Studio</span>
                    </motion.button>
                  </div>
                </motion.div>
              ) : (
                /* ================= 3-STEP EFFORTLESS REQUEST FLOW ================= */
                <div className="space-y-6">
                  {/* Sleek 3-Step Interactive Progress Header */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      {stepMeta.map((item) => {
                        const isCurrent = stage === item.num;
                        const isCompleted = stage > item.num;
                        const isClickable = item.num < stage;
                        return (
                          <button
                            key={item.num}
                            type="button"
                            disabled={!isClickable}
                            onClick={() => isClickable && goToStage(item.num)}
                            onMouseEnter={() => isClickable && soundFX.playHover()}
                            className={`flex items-center gap-2 text-xs font-medium transition-colors whitespace-nowrap ${
                              isCurrent
                                ? 'text-[#fcfcfc]'
                                : isCompleted
                                  ? 'text-[#b8b4c2] hover:text-[#fcfcfc] cursor-pointer'
                                  : 'text-[#63606e] cursor-default'
                            }`}
                          >
                            <span
                              className={`w-6 h-6 rounded-[7px] text-[11px] font-mono font-bold tabular-nums flex items-center justify-center transition-all ${
                                isCurrent
                                  ? 'bg-[#fe1e34] text-white shadow-[0_0_16px_rgba(254,30,52,0.75)]'
                                  : isCompleted
                                    ? 'bg-[#22d3ee]/20 text-[#22d3ee] border border-[#22d3ee]/40'
                                    : 'bg-white/[0.04] text-[#6d6a78] border border-white/[0.08]'
                              }`}
                            >
                              {isCompleted ? <Check className="w-3.5 h-3.5" /> : item.num}
                            </span>
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Glowing Showroom Neon Progress Track */}
                    <div className="relative w-full h-[3px] rounded-full bg-white/[0.08] overflow-hidden">
                      <motion.div
                        className="h-full rounded-full bg-gradient-to-r from-[#fe1e34] via-[#ff4b6e] to-[#22d3ee] shadow-[0_0_14px_rgba(254,30,52,0.85)]"
                        initial={false}
                        animate={{ width: `${(stage / 3) * 100}%` }}
                        transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
                      />
                    </div>
                  </div>

                  {/* Animated Step Viewport (Smooth In & Out Transitions) */}
                  <AnimatePresence mode="wait" custom={direction}>
                    {/* ========== STEP 1: WHAT WOULD YOU LIKE US TO CREATE? ========== */}
                    {stage === 1 && (
                      <motion.div
                        key="step-1"
                        custom={direction}
                        variants={stageVariants}
                        initial="enter"
                        animate="center"
                        exit="exit"
                        className="space-y-5"
                      >
                        <div className="space-y-1.5">
                          <GlitchDecodeHeading
                            id="briefing-modal-title"
                            text="What would you like us to create?"
                            triggerKey="step-1-title"
                            reducedMotion={shouldReduceMotion}
                            className="font-display text-2xl sm:text-3xl font-extrabold text-[#fcfcfc] tracking-tight"
                          />
                          <p className="text-sm text-[#b0acb9]">
                            Choose the category closest to your idea — we&apos;ll handle all the 3D technical details for you.
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[370px] overflow-y-auto pr-1">
                          {publishedSectors.map((sector) => {
                            const Icon = resolveSectorIcon(sector);
                            const isSelected =
                              formData.sectorId === sector.id ||
                              (!formData.sectorId && formData.projectType === sector.label);
                            const thumbBroken = !sector.thumbnail || failedThumbnails[sector.id];

                            return (
                              <motion.button
                                key={sector.id}
                                type="button"
                                variants={itemRevealVariants}
                                whileHover={{ y: -2 }}
                                whileTap={{ scale: 0.985 }}
                                onPointerMove={handleSpotlightMove}
                                onMouseEnter={() => soundFX.playHover()}
                                onClick={() => {
                                  soundFX.playSelect();
                                  triggerNeonPulse(0.6, false);
                                  setFormData((prev) => ({
                                    ...prev,
                                    sectorId: sector.id,
                                    sectorLabel: sector.label,
                                    projectType: sector.label,
                                  }));
                                }}
                                onDoubleClick={() => {
                                  setFormData((prev) => ({
                                    ...prev,
                                    sectorId: sector.id,
                                    sectorLabel: sector.label,
                                    projectType: sector.label,
                                  }));
                                  goToStage(2);
                                }}
                                className={`group relative rounded-[14px] p-3.5 text-left transition-all duration-200 flex items-center gap-3.5 overflow-hidden border cursor-pointer focus-visible:outline-2 focus-visible:outline-[#fe1e34] backdrop-blur-md ${
                                  isSelected
                                    ? 'border-[#fe1e34] bg-[#1a1019]/55 shadow-[0_0_28px_rgba(254,30,52,0.32),inset_0_1px_1px_rgba(255,255,255,0.26)]'
                                    : 'border-white/[0.14] bg-white/[0.06] hover:border-white/30 hover:bg-white/[0.11]'
                                }`}
                              >
                                {/* Cursor-Following Neon Spotlight */}
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                                  style={{
                                    background:
                                      'radial-gradient(180px circle at var(--mx, 50%) var(--my, 50%), rgba(254,30,52,0.18), rgba(34,211,238,0.08) 55%, transparent 80%)',
                                  }}
                                />

                                {/* Crisp Sector Visual Thumbnail */}
                                <div className="relative w-12 h-12 rounded-[10px] overflow-hidden shrink-0 bg-[#121116] border border-white/[0.1] flex items-center justify-center">
                                  {!thumbBroken ? (
                                    <img
                                      src={sector.thumbnail}
                                      alt={sector.label}
                                      referrerPolicy="no-referrer"
                                      onError={() =>
                                        setFailedThumbnails((prev) => ({ ...prev, [sector.id]: true }))
                                      }
                                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
                                    />
                                  ) : (
                                    <Icon
                                      className={`w-5 h-5 ${
                                        isSelected ? 'text-[#fe1e34]' : 'text-[#8e8b99]'
                                      }`}
                                    />
                                  )}
                                  <div
                                    aria-hidden="true"
                                    className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-white/10"
                                  />
                                </div>

                                <div className="relative z-10 flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-display text-[15px] font-bold text-[#fcfcfc] truncate">
                                      {sector.label}
                                    </span>
                                    <span
                                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-all ${
                                        isSelected
                                          ? 'bg-[#fe1e34] text-white shadow-[0_0_12px_rgba(254,30,52,0.85)] scale-100'
                                          : 'border border-white/20 text-transparent scale-90 group-hover:border-white/40'
                                      }`}
                                    >
                                      <Check className="w-3 h-3 stroke-[3]" />
                                    </span>
                                  </div>
                                  <span className="text-xs text-[#a5a1b0] block mt-0.5 line-clamp-1">
                                    {sector.subtitle || sector.description || 'Custom 3D creation'}
                                  </span>
                                </div>
                              </motion.button>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}

                    {/* ========== STEP 2: PACE, EXTRAS & COMFORT BUDGET ========== */}
                    {stage === 2 && (
                      <motion.div
                        key="step-2"
                        custom={direction}
                        variants={stageVariants}
                        initial="enter"
                        animate="center"
                        exit="exit"
                        className="space-y-5 max-h-[60vh] overflow-y-auto pr-1"
                      >
                        <div className="space-y-1.5">
                          <GlitchDecodeHeading
                            id="briefing-modal-title"
                            text="Pick your pace & comfort budget"
                            triggerKey="step-2-title"
                            reducedMotion={shouldReduceMotion}
                            className="font-display text-2xl sm:text-3xl font-extrabold text-[#fcfcfc] tracking-tight"
                          />
                          <p className="text-sm text-[#b0acb9]">
                            No jargon needed — just pick what fits best. Every project includes 2 free revision rounds.
                          </p>
                        </div>

                        {/* A. Outcome / Pace Cards */}
                        <div className="space-y-2.5">
                          <div className="text-xs font-medium text-[#d4d2d9]">
                            1. How complete do you need it?
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            {executionTiers.map((tier, idx) => {
                              const isSelected = selectedTierIndex === idx;
                              const Icon = tier.icon;
                              return (
                                <motion.button
                                  key={tier.name}
                                  type="button"
                                  variants={itemRevealVariants}
                                  whileHover={{ y: -2 }}
                                  whileTap={{ scale: 0.985 }}
                                  onPointerMove={handleSpotlightMove}
                                  onMouseEnter={() => soundFX.playHover()}
                                  onClick={() => {
                                    soundFX.playSelect();
                                    triggerNeonPulse(0.55, false);
                                    setSelectedTierIndex(idx);
                                    setFormData((prev) => ({
                                      ...prev,
                                      desiredTimeline: tier.timelineValue,
                                    }));
                                  }}
                                  className={`group relative p-3.5 rounded-[14px] border text-left transition-all duration-200 overflow-hidden cursor-pointer backdrop-blur-md ${
                                    isSelected
                                      ? 'border-[#fe1e34] bg-[#1a1019]/55 shadow-[0_0_24px_rgba(254,30,52,0.3)]'
                                      : 'border-white/[0.14] bg-white/[0.06] hover:border-white/30 hover:bg-white/[0.11]'
                                  }`}
                                >
                                  <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                                    style={{
                                      background:
                                        'radial-gradient(150px circle at var(--mx, 50%) var(--my, 50%), rgba(254,30,52,0.16), transparent 75%)',
                                    }}
                                  />
                                  <div className="relative z-10 space-y-2">
                                    <div className="flex items-center justify-between text-[11px] font-mono">
                                      <span className={isSelected ? 'text-[#fe1e34] font-semibold' : 'text-[#9a96a6]'}>
                                        {tier.tag}
                                      </span>
                                      <span className="text-[#c8c4d2] inline-flex items-center gap-1 tabular-nums">
                                        <Clock className="w-3 h-3 text-[#22d3ee]" />
                                        {tier.eta}
                                      </span>
                                    </div>

                                    <div className="flex items-center gap-2">
                                      <Icon
                                        className={`w-4 h-4 shrink-0 ${
                                          isSelected ? 'text-[#fe1e34]' : 'text-[#8e8b99]'
                                        }`}
                                      />
                                      <span className="font-display text-sm font-bold text-[#fcfcfc]">
                                        {tier.name}
                                      </span>
                                    </div>

                                    <p className="text-xs text-[#a7a3b2] leading-relaxed">
                                      {tier.summary}
                                    </p>
                                  </div>
                                </motion.button>
                              );
                            })}
                          </div>
                        </div>

                        {/* B. Optional 1-Tap Helpful Extras */}
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-[#d4d2d9]">
                              2. Want any helpful extras? <span className="text-[#858191] font-normal">(Optional)</span>
                            </span>
                            {selectedAddons.length > 0 && (
                              <span className="font-mono text-[11px] text-[#22d3ee]">
                                {selectedAddons.length} added
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {optionalExtras.map((extra) => {
                              const isEquipped = selectedAddons.includes(extra.id);
                              const Icon = extra.icon;
                              return (
                                <motion.button
                                  key={extra.id}
                                  type="button"
                                  whileHover={{ scale: 1.02 }}
                                  whileTap={{ scale: 0.97 }}
                                  onMouseEnter={() => soundFX.playHover()}
                                  onClick={() => toggleAddon(extra.id)}
                                  className={`px-3.5 py-2 rounded-[10px] border text-xs font-medium inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                                    isEquipped
                                      ? 'border-[#22d3ee]/80 bg-[#22d3ee]/14 text-[#fcfcfc] shadow-[0_0_18px_rgba(34,211,238,0.24)]'
                                      : 'border-white/[0.1] bg-white/[0.03] text-[#bab6c4] hover:border-white/25 hover:text-[#fcfcfc]'
                                  }`}
                                >
                                  <Icon
                                    className={`w-3.5 h-3.5 ${
                                      isEquipped ? 'text-[#22d3ee]' : 'text-[#848090]'
                                    }`}
                                  />
                                  <span>{extra.label}</span>
                                  {isEquipped && <Check className="w-3.5 h-3.5 text-[#22d3ee]" />}
                                </motion.button>
                              );
                            })}
                          </div>
                        </div>

                        {/* C. Client-Set Budget (No Fixed Studio Prices) */}
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label
                              htmlFor="client-budget-input"
                              className="text-xs font-medium text-[#ece9f2]"
                            >
                              3. Set your budget *
                            </label>

                            <div className="flex items-center gap-2">
                              {/* Single vs Range Toggle */}
                              <div className="inline-flex rounded-[9px] border border-white/[0.14] bg-black/25 p-0.5 text-[11px] font-mono">
                                <button
                                  type="button"
                                  onClick={() => {
                                    soundFX.playSelect();
                                    setBudgetMode('single');
                                    syncClientBudget('single', budgetCurrency, budgetSingle, budgetMin, budgetMax);
                                  }}
                                  className={`px-2.5 py-1 rounded-[7px] transition-all cursor-pointer ${
                                    budgetMode === 'single'
                                      ? 'bg-[#fe1e34] text-white shadow-[0_0_12px_rgba(254,30,52,0.55)]'
                                      : 'text-[#b5b1c0] hover:text-white'
                                  }`}
                                >
                                  Target
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    soundFX.playSelect();
                                    setBudgetMode('range');
                                    syncClientBudget('range', budgetCurrency, budgetSingle, budgetMin, budgetMax);
                                  }}
                                  className={`px-2.5 py-1 rounded-[7px] transition-all cursor-pointer ${
                                    budgetMode === 'range'
                                      ? 'bg-[#22d3ee]/25 text-[#22d3ee] border border-[#22d3ee]/45'
                                      : 'text-[#b5b1c0] hover:text-white'
                                  }`}
                                >
                                  Min – Max
                                </button>
                              </div>

                              {/* Currency Switcher */}
                              <div className="inline-flex rounded-[9px] border border-white/[0.14] bg-black/25 p-0.5 text-[11px] font-mono">
                                {(['USD', 'EUR', 'GBP'] as const).map((cur) => (
                                  <button
                                    key={cur}
                                    type="button"
                                    onClick={() => {
                                      soundFX.playSelect();
                                      setBudgetCurrency(cur);
                                      syncClientBudget(budgetMode, cur, budgetSingle, budgetMin, budgetMax);
                                    }}
                                    className={`px-2 py-1 rounded-[7px] transition-all cursor-pointer ${
                                      budgetCurrency === cur
                                        ? 'bg-white/18 text-white font-semibold'
                                        : 'text-[#9e9aa8] hover:text-white'
                                    }`}
                                  >
                                    {CURRENCY_SYMBOL[cur]}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>

                          <div
                            className={`rounded-[14px] p-3.5 border backdrop-blur-md transition-all ${
                              budgetError
                                ? 'border-[#ff4b60] bg-[#2a0e16]/45 shadow-[0_0_22px_rgba(254,30,52,0.3)]'
                                : 'border-white/[0.16] bg-white/[0.06] focus-within:border-[#22d3ee]/80 focus-within:shadow-[0_0_24px_rgba(34,211,238,0.22)]'
                            }`}
                          >
                            {budgetMode === 'single' ? (
                              <div className="flex items-center gap-3">
                                <span className="font-display text-xl font-bold text-[#22d3ee] select-none">
                                  {CURRENCY_SYMBOL[budgetCurrency]}
                                </span>
                                <input
                                  ref={budgetInputRef}
                                  id="client-budget-input"
                                  type="number"
                                  min="1"
                                  step="any"
                                  inputMode="decimal"
                                  value={budgetSingle}
                                  onFocus={() => soundFX.playInputFocus()}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setBudgetSingle(val);
                                    syncClientBudget('single', budgetCurrency, val, budgetMin, budgetMax);
                                  }}
                                  placeholder="Enter your budget"
                                  className="w-full bg-transparent font-display text-lg font-bold text-[#fcfcfc] placeholder-[#8e8a9c] focus:outline-none tabular-nums"
                                />
                                <span className="text-xs font-mono text-[#b5b1c0] shrink-0">
                                  {budgetCurrency}
                                </span>
                              </div>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="flex items-center gap-2.5 px-3 py-2 rounded-[10px] bg-black/25 border border-white/[0.12] focus-within:border-[#fe1e34]/80">
                                  <span className="text-xs font-mono text-[#9e9aa8]">Min</span>
                                  <span className="font-display text-base font-bold text-[#22d3ee]">
                                    {CURRENCY_SYMBOL[budgetCurrency]}
                                  </span>
                                  <input
                                    ref={budgetInputRef}
                                    id="client-budget-input"
                                    type="number"
                                    min="1"
                                    step="any"
                                    inputMode="decimal"
                                    value={budgetMin}
                                    onFocus={() => soundFX.playInputFocus()}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setBudgetMin(val);
                                      syncClientBudget('range', budgetCurrency, budgetSingle, val, budgetMax);
                                    }}
                                    placeholder="From"
                                    className="w-full bg-transparent font-display text-base font-bold text-[#fcfcfc] placeholder-[#8e8a9c] focus:outline-none tabular-nums"
                                  />
                                </div>
                                <div className="flex items-center gap-2.5 px-3 py-2 rounded-[10px] bg-black/25 border border-white/[0.12] focus-within:border-[#22d3ee]/80">
                                  <span className="text-xs font-mono text-[#9e9aa8]">Max</span>
                                  <span className="font-display text-base font-bold text-[#22d3ee]">
                                    {CURRENCY_SYMBOL[budgetCurrency]}
                                  </span>
                                  <input
                                    type="number"
                                    min="1"
                                    step="any"
                                    inputMode="decimal"
                                    value={budgetMax}
                                    onFocus={() => soundFX.playInputFocus()}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setBudgetMax(val);
                                      syncClientBudget('range', budgetCurrency, budgetSingle, budgetMin, val);
                                    }}
                                    placeholder="To"
                                    className="w-full bg-transparent font-display text-base font-bold text-[#fcfcfc] placeholder-[#8e8a9c] focus:outline-none tabular-nums"
                                  />
                                </div>
                              </div>
                            )}

                            <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                              {budgetError ? (
                                <span className="text-[#ff6b7b] font-medium">{budgetError}</span>
                              ) : (
                                <span className="text-[#b8b4c4]">
                                  Tell us what you want to invest — we&apos;ll tailor the 3D plan to your budget.
                                </span>
                              )}
                              {formData.budgetRange && (
                                <span className="font-mono text-[#22d3ee] font-semibold shrink-0 tabular-nums">
                                  {formData.budgetRange}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    )}

                    {/* ========== STEP 3: TELL US YOUR IDEA & CONTACT ========== */}
                    {stage === 3 && (
                      <motion.form
                        id="studio-request-final-form"
                        key="step-3"
                        custom={direction}
                        variants={stageVariants}
                        initial="enter"
                        animate="center"
                        exit="exit"
                        onSubmit={handleSubmit}
                        className="space-y-4"
                      >
                        <div className="space-y-1.5">
                          <GlitchDecodeHeading
                            id="briefing-modal-title"
                            text="Tell us your idea & where to reply"
                            triggerKey="step-3-title"
                            reducedMotion={shouldReduceMotion}
                            className="font-display text-2xl sm:text-3xl font-extrabold text-[#fcfcfc] tracking-tight"
                          />
                          {/* Clean Unboxed Selection Recap */}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#a7a3b2]">
                            <button
                              type="button"
                              onClick={() => goToStage(1)}
                              className="text-[#fcfcfc] hover:text-[#fe1e34] underline decoration-white/25 underline-offset-4 transition-colors cursor-pointer"
                            >
                              {formData.sectorLabel || formData.projectType}
                            </button>
                            <span aria-hidden="true" className="text-white/25">·</span>
                            <button
                              type="button"
                              onClick={() => goToStage(2)}
                              className="text-[#d4d2d9] hover:text-[#22d3ee] underline decoration-white/25 underline-offset-4 transition-colors cursor-pointer"
                            >
                              {activeTier.name} ({activeTier.eta})
                            </button>
                            <span aria-hidden="true" className="text-white/25">·</span>
                            <button
                              type="button"
                              onClick={() => goToStage(2)}
                              className="text-[#fe1e34] font-medium hover:underline cursor-pointer tabular-nums"
                            >
                              {formData.budgetRange}
                            </button>
                          </div>
                        </div>

                        {/* Idea Description */}
                        <motion.div variants={itemRevealVariants} className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label
                              htmlFor="request-idea-input"
                              className="text-xs font-medium text-[#e0dde8]"
                            >
                              What are you imagining? *
                            </label>
                            {descRemaining > 0 && formData.projectDescription.length > 0 && (
                              <span className="text-[11px] font-mono text-[#a7a3b2]">
                                {descRemaining} more characters helpful
                              </span>
                            )}
                          </div>
                          <textarea
                            id="request-idea-input"
                            rows={3}
                            required
                            value={formData.projectDescription}
                            onFocus={() => soundFX.playInputFocus()}
                            onChange={(e) => {
                              setFormData((prev) => ({ ...prev, projectDescription: e.target.value }));
                              if (validation.errors.projectDescription) {
                                setValidation((prev) => ({
                                  ...prev,
                                  errors: { ...prev.errors, projectDescription: '' },
                                }));
                              }
                            }}
                            placeholder="Describe your idea in plain words — what it is, how you'll use it, rough size, or any links for inspiration..."
                            className="w-full px-4 py-3 rounded-[12px] bg-black/28 backdrop-blur-md border border-white/[0.16] focus:border-[#fe1e34] focus:shadow-[0_0_20px_rgba(254,30,52,0.26)] text-sm text-[#fcfcfc] placeholder-[#8e8a9c] focus:outline-none transition-all resize-none"
                          />
                          {validation.errors.projectDescription && (
                            <span className="text-[#ff596a] text-xs block">
                              {validation.errors.projectDescription}
                            </span>
                          )}
                        </motion.div>

                        {/* Name & Email */}
                        <motion.div
                          variants={itemRevealVariants}
                          className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                        >
                          <div className="space-y-1.5">
                            <label
                              htmlFor="request-name-input"
                              className="text-xs font-medium text-[#e0dde8] block"
                            >
                              Your Name *
                            </label>
                            <input
                              id="request-name-input"
                              type="text"
                              required
                              value={formData.name}
                              onFocus={() => soundFX.playInputFocus()}
                              onChange={(e) => {
                                setFormData((prev) => ({ ...prev, name: e.target.value }));
                                if (validation.errors.name) {
                                  setValidation((prev) => ({
                                    ...prev,
                                    errors: { ...prev.errors, name: '' },
                                  }));
                                }
                              }}
                              placeholder="Alex Morgan"
                              className="w-full h-11 px-4 rounded-[12px] bg-black/28 backdrop-blur-md border border-white/[0.16] focus:border-[#fe1e34] focus:shadow-[0_0_18px_rgba(254,30,52,0.24)] text-sm text-[#fcfcfc] placeholder-[#8e8a9c] focus:outline-none transition-all"
                            />
                            {validation.errors.name && (
                              <span className="text-[#ff596a] text-xs block">{validation.errors.name}</span>
                            )}
                          </div>

                          <div className="space-y-1.5">
                            <label
                              htmlFor="request-email-input"
                              className="text-xs font-medium text-[#e0dde8] block"
                            >
                              Email Address *
                            </label>
                            <input
                              id="request-email-input"
                              type="email"
                              required
                              value={formData.email}
                              onFocus={() => soundFX.playInputFocus()}
                              onChange={(e) => {
                                setFormData((prev) => ({ ...prev, email: e.target.value }));
                                if (validation.errors.email) {
                                  setValidation((prev) => ({
                                    ...prev,
                                    errors: { ...prev.errors, email: '' },
                                  }));
                                }
                              }}
                              placeholder="alex@company.com"
                              className="w-full h-11 px-4 rounded-[12px] bg-black/28 backdrop-blur-md border border-white/[0.16] focus:border-[#fe1e34] focus:shadow-[0_0_18px_rgba(254,30,52,0.24)] text-sm text-[#fcfcfc] placeholder-[#8e8a9c] focus:outline-none transition-all"
                            />
                            {validation.errors.email && (
                              <span className="text-[#ff596a] text-xs block">{validation.errors.email}</span>
                            )}
                          </div>
                        </motion.div>

                        {/* Optional Chat Handle + Optional Reference File Row */}
                        <motion.div
                          variants={itemRevealVariants}
                          className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                        >
                          <div className="space-y-1.5">
                            <label
                              htmlFor="request-channel-input"
                              className="text-xs font-medium text-[#c2becb] block"
                            >
                              WhatsApp, Telegram or Discord{' '}
                              <span className="text-[#8e8a9c] font-normal">(Optional)</span>
                            </label>
                            <input
                              id="request-channel-input"
                              type="text"
                              value={formData.preferredChannel || ''}
                              onFocus={() => soundFX.playInputFocus()}
                              onChange={(e) =>
                                setFormData((prev) => ({ ...prev, preferredChannel: e.target.value }))
                              }
                              placeholder="e.g. @alex or +1 555-0192"
                              className="w-full h-11 px-4 rounded-[12px] bg-black/28 backdrop-blur-md border border-white/[0.14] focus:border-[#22d3ee]/75 text-sm text-[#fcfcfc] placeholder-[#8e8a9c] focus:outline-none transition-all"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <span className="text-xs font-medium text-[#c2becb] block">
                              Sketch or reference photo{' '}
                              <span className="text-[#8e8a9c] font-normal">(Optional)</span>
                            </span>
                            <label
                              onMouseEnter={() => soundFX.playHover()}
                              className="h-11 px-3.5 rounded-[12px] border border-dashed border-white/[0.22] hover:border-[#22d3ee]/75 bg-black/24 backdrop-blur-md flex items-center gap-2.5 cursor-pointer transition-colors"
                            >
                              {formData.fileAttachmentName ? (
                                <Paperclip className="w-4 h-4 text-[#22d3ee] shrink-0" />
                              ) : (
                                <Upload className="w-4 h-4 text-[#fe1e34] shrink-0" />
                              )}
                              <span className="text-xs text-[#d4d2d9] truncate">
                                {formData.fileAttachmentName || 'Attach image, sketch, or 3D file'}
                              </span>
                              <input
                                type="file"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    soundFX.playPowerup(true);
                                    setFormData((prev) => ({ ...prev, fileAttachmentName: file.name }));
                                  }
                                }}
                              />
                            </label>
                          </div>
                        </motion.div>

                        {/* Friendly Privacy Toggle */}
                        <motion.label
                          variants={itemRevealVariants}
                          htmlFor="modal-nda-toggle"
                          className="flex items-center gap-2.5 pt-0.5 text-xs text-[#b5b1c0] cursor-pointer select-none"
                        >
                          <input
                            type="checkbox"
                            id="modal-nda-toggle"
                            checked={formData.requiresNda}
                            onChange={(e) => {
                              soundFX.playPowerup(e.target.checked);
                              setFormData((prev) => ({ ...prev, requiresNda: e.target.checked }));
                            }}
                            className="w-4 h-4 rounded-[4px] accent-[#fe1e34] cursor-pointer"
                          />
                          <Shield className="w-3.5 h-3.5 text-[#22d3ee] shrink-0" />
                          <span>Keep my idea private — send a simple NDA before reviewing files</span>
                        </motion.label>
                      </motion.form>
                    )}
                  </AnimatePresence>

                  {/* ================= PERSISTENT GLOWING ACTION FOOTER ================= */}
                  <div className="pt-4 border-t border-white/[0.09] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    {/* Left: Back Button or Quiet Trust Line */}
                    <div className="flex items-center gap-3">
                      {stage > 1 ? (
                        <motion.button
                          whileHover={{ x: -2 }}
                          whileTap={{ scale: 0.97 }}
                          type="button"
                          onMouseEnter={() => soundFX.playHover()}
                          onClick={handlePrevStage}
                          className="h-11 px-4 rounded-[11px] border border-white/[0.12] bg-white/[0.03] hover:border-white/30 hover:bg-white/[0.07] text-xs font-medium text-[#d4d2d9] hover:text-[#fcfcfc] inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Back</span>
                        </motion.button>
                      ) : (
                        <span className="text-xs text-[#9c98a8]">
                          Free quote · Reply within 12 hours
                        </span>
                      )}

                      {stage === 3 && (
                        <span className="hidden md:inline text-xs text-[#9c98a8]">
                          Free quote · Zero obligation
                        </span>
                      )}
                    </div>

                    {/* Right: Primary Interactive Glowing CTA */}
                    {stage < 3 ? (
                      <motion.button
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        type="button"
                        onPointerMove={handleSpotlightMove}
                        onMouseEnter={() => soundFX.playHover()}
                        onClick={handleNextStage}
                        className="group relative overflow-hidden h-12 px-7 rounded-[12px] bg-gradient-to-r from-[#fe1e34] via-[#ff2d47] to-[#e11d48] text-white text-sm font-semibold tracking-tight inline-flex items-center justify-center gap-2.5 shadow-[0_0_28px_rgba(254,30,52,0.45),inset_0_1px_1px_rgba(255,255,255,0.35)] hover:shadow-[0_0_40px_rgba(254,30,52,0.68),0_0_18px_rgba(34,211,238,0.28)] transition-all cursor-pointer whitespace-nowrap"
                      >
                        <span
                          aria-hidden="true"
                          className="animate-neon-sweep pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent"
                        />
                        <span className="relative z-10">
                          {stage === 1 ? 'Continue to Scope & Budget' : 'Almost Done — Add Your Idea'}
                        </span>
                        <ArrowRight className="relative z-10 w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                      </motion.button>
                    ) : (
                      <motion.button
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        type="submit"
                        form="studio-request-final-form"
                        disabled={isSubmitting}
                        onPointerMove={handleSpotlightMove}
                        onMouseEnter={() => soundFX.playHover()}
                        className="group relative overflow-hidden h-12 px-8 rounded-[12px] bg-gradient-to-r from-[#fe1e34] via-[#ff2d47] to-[#e11d48] text-white text-sm font-semibold tracking-tight inline-flex items-center justify-center gap-2.5 shadow-[0_0_32px_rgba(254,30,52,0.52),inset_0_1px_1px_rgba(255,255,255,0.38)] hover:shadow-[0_0_46px_rgba(254,30,52,0.75),0_0_24px_rgba(34,211,238,0.35)] transition-all disabled:opacity-55 cursor-pointer whitespace-nowrap"
                      >
                        <span
                          aria-hidden="true"
                          className="animate-neon-sweep pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent"
                        />
                        <span className="relative z-10">
                          {isSubmitting ? 'Sending Your Request...' : 'Get My Free 3D Quote'}
                        </span>
                        {!isSubmitting && (
                          <ArrowRight className="relative z-10 w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                        )}
                      </motion.button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
