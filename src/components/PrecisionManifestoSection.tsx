import React, { useRef, useState, useEffect } from 'react';
import { ArrowDown } from 'lucide-react';

interface PrecisionManifestoSectionProps {
  onExploreDisciplines?: () => void;
}

const MANIFESTO_TEXT =
  'Anyone can generate a passable image from a prompt or download a stock mesh. Very few can engineer a model that manufactures cleanly, animates without deformation artifacts, and holds up under macro 8K studio lighting. Every request we take on—whether a single 3D-printable prototype, a mechanical assembly, a collectible character, or a full product launch film—is built with clean topology, accurate scale, and deliberate art direction.';

const WORDS = MANIFESTO_TEXT.split(' ');

export const PrecisionManifestoSection: React.FC<PrecisionManifestoSectionProps> = ({
  onExploreDisciplines,
}) => {
  const sectionRef = useRef<HTMLElement>(null);
  const [scrollProgress, setScrollProgress] = useState<number>(0);
  const [hoveredPin, setHoveredPin] = useState<number | null>(null);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setScrollProgress(1);
      return;
    }

    let rafId: number | null = null;

    const updateScroll = () => {
      if (!sectionRef.current) return;
      const rect = sectionRef.current.getBoundingClientRect();
      const vh = window.innerHeight || 800;

      // Normalized progress t in [0, 1] as section scrolls through active reading zone
      const raw = (vh * 0.85 - rect.top) / (rect.height * 0.68);
      const clamped = Math.min(Math.max(raw, 0), 1);
      setScrollProgress(clamped);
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
  }, []);

  const calloutPins = [
    {
      id: 1,
      threshold: 0.25,
      code: 'PIN 01 // MANIFOLD & PRINT-READY GEOMETRY',
      desc: 'Watertight meshes, verified wall thickness, and zero non-manifold edges.',
      formats: '.STL / .3MF / .STEP',
    },
    {
      id: 2,
      threshold: 0.55,
      code: 'PIN 02 // SUBDIVISION & DEFORMATION TOPOLOGY',
      desc: 'Clean quad flow engineered for smooth rigging, animation, and close-up bevels.',
      formats: '.FBX / .OBJ / .BLEND',
    },
    {
      id: 3,
      threshold: 0.8,
      code: 'PIN 03 // PHYSICALLY BASED LOOKDEV',
      desc: 'Calibrated IOR, subsurface scattering, and studio HDRI lighting that sells material truth.',
      formats: '8K EXR / PRORES 4444 / USDZ',
    },
  ];

  // Check if phrase underline should draw
  const isWordRevealed = (idx: number) => {
    const threshold = idx / WORDS.length;
    return scrollProgress >= threshold;
  };

  return (
    <section
      id="manifesto-precision"
      ref={sectionRef}
      className="relative max-w-7xl mx-auto px-6 sm:px-8 py-12 sm:py-20 scroll-mt-24"
    >
      {/* Top Convex SVG Membrane Divider */}
      <div className="mb-10 flex items-center justify-between border-b border-[#262525] pb-4 text-[10px] font-mono uppercase tracking-[0.25em] text-[#fe1e34]">
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-[#fe1e34] animate-pulse" />
          <span>[01 // STUDIO PHILOSOPHY & TECHNICAL STANDARD]</span>
        </div>
        <span className="text-[#737373]">SCROLL-SCRUBBED PRECISION MANIFESTO</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        {/* Full-Width Word-by-Word Scroll-Illuminated Manifesto (Emblematica M-05 + M-07) */}
        <div className="lg:col-span-12 space-y-6">
          <div className="text-xs sm:text-sm font-mono uppercase tracking-[0.2em] text-[#b5b2b2] font-semibold">
            AT 3DREQUESTS, WE BELIEVE GREAT 3D IS BUILT FROM THE GEOMETRY UP.
          </div>

          <p className="font-display text-2xl sm:text-3xl md:text-4xl font-bold leading-[1.24] tracking-[-0.02em] select-none">
            {WORDS.map((word, idx) => {
              const revealed = isWordRevealed(idx);
              // Identify key highlighted engineering phrases near the end
              const cleanWord = word.replace(/[.,—]/g, '').toLowerCase();
              const isTopologyTerm =
                (cleanWord === 'clean' && WORDS[idx + 1]?.startsWith('topology')) ||
                cleanWord === 'topology';
              const isScaleTerm =
                (cleanWord === 'accurate' && WORDS[idx + 1]?.startsWith('scale')) ||
                cleanWord === 'scale';
              const isArtDirTerm =
                cleanWord === 'deliberate' ||
                (cleanWord === 'art' && WORDS[idx + 1]?.startsWith('direction')) ||
                cleanWord === 'direction';

              const isUnderlined = isTopologyTerm || isScaleTerm || isArtDirTerm;

              return (
                <React.Fragment key={idx}>
                  <span
                    className={`relative inline-block transition-opacity duration-200 ${
                      revealed ? 'text-[#fcfcfc] opacity-100' : 'text-[#fcfcfc] opacity-[0.16]'
                    }`}
                  >
                    {word}
                    {isUnderlined && (
                      <span
                        className="absolute left-0 right-0 -bottom-1 h-[3px] bg-[#fe1e34] rounded-full transition-transform duration-500 origin-left"
                        style={{
                          transform: revealed ? 'scaleX(1)' : 'scaleX(0)',
                        }}
                      />
                    )}
                  </span>{' '}
                </React.Fragment>
              );
            })}
          </p>

          {/* Callout Pins (Animated Leader Lines M-07) */}
          <div className="pt-6 space-y-3">
            {calloutPins.map((pin) => {
              const active = scrollProgress >= pin.threshold;
              const isHovered = hoveredPin === pin.id;
              return (
                <div
                  key={pin.id}
                  onMouseEnter={() => setHoveredPin(pin.id)}
                  onMouseLeave={() => setHoveredPin(null)}
                  className={`p-4 rounded-[14px] transition-all duration-500 cursor-pointer ${
                    active
                      ? 'glass-panel glass-panel-hover'
                      : 'bg-white/[0.015] backdrop-blur-md border border-white/[0.06] shadow-[inset_0_1px_1px_rgba(255,255,255,0.08)] opacity-60 hover:opacity-90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2 text-[10px] font-mono text-[#fe1e34] font-bold uppercase tracking-wider">
                      <span
                        className={`w-2 h-2 rounded-full transition-transform duration-300 ${
                          active ? 'bg-[#fe1e34] scale-110' : 'bg-[#525252]'
                        }`}
                      />
                      <span>{pin.code}</span>
                    </div>
                    <span className="text-[10px] font-mono text-[#d4d2d2] px-2.5 py-0.5 rounded-full bg-white/[0.03] backdrop-blur-md border border-white/10">
                      {pin.formats}
                    </span>
                  </div>
                  <p className="text-xs text-[#d4d2d2] font-light pl-4">{pin.desc}</p>
                  {/* Animated Leader Line */}
                  <div className="mt-2.5 pl-4">
                    <div className="w-full h-[1.5px] bg-white/10 overflow-hidden rounded-full">
                      <div
                        className="h-full bg-gradient-to-r from-[#fe1e34] to-[#ff6b7b] transition-transform duration-500 origin-left"
                        style={{
                          transform: active || isHovered ? 'scaleX(1)' : 'scaleX(0)',
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {onExploreDisciplines && (
            <div className="pt-2">
              <button
                type="button"
                onClick={onExploreDisciplines}
                className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.2em] text-[#fe1e34] hover:text-[#fcfcfc] transition-colors font-semibold"
              >
                <span>EXPLORE OUR 8 CORE DISCIPLINES</span>
                <ArrowDown className="w-3.5 h-3.5 animate-bounce" />
              </button>
            </div>
          )}
        </div>

      </div>
    </section>
  );
};
