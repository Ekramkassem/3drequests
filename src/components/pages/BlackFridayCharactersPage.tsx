import React from 'react';
import { PageType } from '../../types.ts';
import { ArrowUpRight, ArrowLeft, Clock, Layers, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';

interface BlackFridayCharactersPageProps {
  onNavigate: (page: PageType) => void;
  onRequestClick?: (preselectedType?: string) => void;
}

export const BlackFridayCharactersPage: React.FC<BlackFridayCharactersPageProps> = ({
  onNavigate,
  onRequestClick,
}) => {
  const shouldReduceMotion = useReducedMotion();

  const handleStartCommission = () => {
    if (onRequestClick) {
      onRequestClick('Character Design & 3D Sculpting');
      return;
    }
    onNavigate('contact');
  };

  return (
    <div
      id="black-friday-characters-page"
      data-testid="black-friday-offer-expired"
      className="relative min-h-[82vh] pt-28 sm:pt-36 pb-24 px-4 sm:px-8 overflow-x-clip text-[#fcfcfc] flex items-center"
    >
      {/* Subtle Studio Radial Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[920px] h-[520px] bg-[radial-gradient(circle_at_50%_40%,rgba(254,30,52,0.12)_0%,rgba(23,22,23,0.4)_50%,transparent_75%)] blur-3xl z-0"
      />

      <div className="relative z-10 max-w-4xl mx-auto w-full space-y-10">
        <motion.section
          initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-[24px] bg-[#0c0b10]/80 backdrop-blur-2xl border border-white/15 p-8 sm:p-12 md:p-14 shadow-[0_28px_90px_rgba(0,0,0,0.65)] space-y-8"
        >
          {/* Clean Unboxed Metadata Kicker */}
          <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-mono uppercase tracking-[0.2em] text-[#b5b2b2]">
            <Clock className="w-3.5 h-3.5 text-[#fe1e34] shrink-0" />
            <span className="text-[#fe1e34] font-semibold">Black Friday Promotion</span>
            <span aria-hidden="true" className="text-white/25">
              ·
            </span>
            <span>Ended</span>
            <span aria-hidden="true" className="text-white/25">
              ·
            </span>
            <span>Code BF60 Closed</span>
          </div>

          <div className="space-y-4">
            <h1 className="font-display text-4xl sm:text-6xl md:text-7xl font-extrabold tracking-[-0.04em] leading-[0.96] text-[#fcfcfc]">
              Offer expired<span className="text-[#fe1e34]">.</span>
            </h1>

            <p className="text-sm sm:text-base text-[#d4d2d2] leading-relaxed max-w-2xl font-light">
              The Black Friday 60% off character design and 3D sculpting promotion has officially
              ended, and promotional code <span className="font-mono text-white">BF60</span> is no
              longer active. Custom 3D character modeling, collectible sculptures, and CAD
              commissions remain open at standard studio rates.
            </p>
          </div>

          {/* Primary & Secondary Actions */}
          <div className="flex flex-wrap items-center gap-3.5 pt-1">
            <button
              type="button"
              onClick={handleStartCommission}
              className="group glass-crimson inline-flex items-center gap-2.5 px-6 py-3.5 rounded-[12px] text-xs font-mono uppercase tracking-[0.14em] font-bold text-white transition-all cursor-pointer"
            >
              <span>Request a Custom Quote</span>
              <ArrowUpRight className="w-4 h-4 text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('portfolio')}
              className="group glass-button inline-flex items-center gap-2 px-6 py-3.5 rounded-[12px] text-xs font-mono uppercase tracking-[0.14em] text-[#e5e5e5] hover:text-white transition-all cursor-pointer"
            >
              <span>Explore Selected Work</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#d4d2d2] group-hover:text-[#fe1e34] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex items-center gap-2 px-4 py-3.5 text-xs font-mono uppercase tracking-[0.14em] text-[#b5b2b2] hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return Home</span>
            </button>
          </div>

          {/* Standard Studio Commission Summary */}
          <div className="pt-8 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#fcfcfc]">
                <Layers className="w-3.5 h-3.5 text-[#fe1e34] shrink-0" />
                <span>Production Files</span>
              </div>
              <p className="text-[#a3a3a3] leading-relaxed font-light">
                Watertight STL and 3MF assets for printing, or clean quad FBX and GLB character rigs.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#fcfcfc]">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#fe1e34] shrink-0" />
                <span>2 Free Revisions</span>
              </div>
              <p className="text-[#a3a3a3] leading-relaxed font-light">
                Structured visual checkpoints directly with senior 3D artists before final sign-off.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#fcfcfc]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#fe1e34] shrink-0" />
                <span>100% Commercial IP</span>
              </div>
              <p className="text-[#a3a3a3] leading-relaxed font-light">
                Full ownership rights and optional mutual NDA protection on every studio commission.
              </p>
            </div>
          </div>
        </motion.section>
      </div>
    </div>
  );
};
