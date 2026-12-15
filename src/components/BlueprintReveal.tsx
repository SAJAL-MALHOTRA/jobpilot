import React, { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

export interface BlueprintRevealProps {
  children: React.ReactNode;
  /** Total blueprint drafting duration before materializing into solid UI (ms) */
  draftDurationMs?: number;
  className?: string;
}

const SPARKLE_COORDS: { x: number; y: number; delay: number }[] = [
  { x: 14, y: 24, delay: 0.05 },
  { x: 16, y: 39, delay: 0.14 },
  { x: 25, y: 32, delay: 0.22 },
  { x: 35, y: 45, delay: 0.1 },
  { x: 45, y: 42, delay: 0.28 },
  { x: 50, y: 31, delay: 0.18 },
  { x: 50, y: 42, delay: 0.34 },
  { x: 66, y: 38, delay: 0.12 },
  { x: 66, y: 48, delay: 0.26 },
  { x: 73, y: 58, delay: 0.31 },
  { x: 79, y: 39, delay: 0.08 },
  { x: 31, y: 74, delay: 0.24 },
  { x: 68, y: 69, delay: 0.19 },
];

/**
 * Architectural CAD / Blueprint-to-Solid Materialization transition.
 * Renders a measured wireframe blueprint (dashed border, axis extension hairlines,
 * corner anchor handles, live WxH + timer readout, dotted baseline, control slot
 * frames, and micro blueprint dots) over the exact geometry of the wrapped chatbox,
 * then smoothly materializes into the real interactive surface with zero layout shift.
 */
export const BlueprintReveal: React.FC<BlueprintRevealProps> = ({
  children,
  draftDurationMs = 950,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const hostRef = useRef<HTMLDivElement>(null);
  const timersRef = useRef<{ rafId: number; tMat: number | null; tDone: number | null }>({
    rafId: 0,
    tMat: null,
    tDone: null,
  });

  const [phase, setPhase] = useState<'draft' | 'materialize' | 'done'>('draft');
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 768, h: 162 });
  const [elapsedSec, setElapsedSec] = useState<number>(0);

  const effectivePhase = prefersReducedMotion ? 'done' : phase;

  useEffect(() => {
    if (prefersReducedMotion) return;

    const start = performance.now();
    const timers = timersRef.current;

    const tick = (now: number) => {
      const el = hostRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const rw = Math.round(rect.width);
        const rh = Math.round(rect.height);
        if (rw > 0 && rh > 0) {
          setDims((prev) => (prev.w === rw && prev.h === rh ? prev : { w: rw, h: rh }));
        }
      }
      const sec = Math.min(draftDurationMs / 1000 + 0.25, (now - start) / 1000);
      setElapsedSec(sec);
      if (now - start < draftDurationMs + 280) {
        timers.rafId = window.requestAnimationFrame(tick);
      }
    };
    timers.rafId = window.requestAnimationFrame(tick);

    timers.tMat = window.setTimeout(() => setPhase('materialize'), draftDurationMs);
    timers.tDone = window.setTimeout(() => setPhase('done'), draftDurationMs + 380);

    return () => {
      window.cancelAnimationFrame(timers.rafId);
      if (timers.tMat !== null) window.clearTimeout(timers.tMat);
      if (timers.tDone !== null) window.clearTimeout(timers.tDone);
    };
  }, [draftDurationMs, prefersReducedMotion]);

  const handleInterrupt = () => {
    if (effectivePhase !== 'draft') return;
    const timers = timersRef.current;
    window.cancelAnimationFrame(timers.rafId);
    if (timers.tMat !== null) window.clearTimeout(timers.tMat);
    if (timers.tDone !== null) window.clearTimeout(timers.tDone);
    setPhase('materialize');
    timers.tDone = window.setTimeout(() => setPhase('done'), 360);
  };

  const innerW = Math.max(0, dims.w - 34);
  const innerH = Math.max(0, dims.h - 74);

  return (
    <div
      ref={hostRef}
      onPointerDown={handleInterrupt}
      onFocusCapture={handleInterrupt}
      className={`relative ${className}`}
    >
      {/* Real interactive child — always mounted at full geometry for CLS = 0 */}
      <div className="jp-blueprint-solid" data-phase={effectivePhase}>
        {children}
      </div>

      {/* Architectural CAD Blueprint Wireframe Overlay */}
      {effectivePhase !== 'done' && (
        <div
          aria-hidden="true"
          className={`jp-blueprint-overlay pointer-events-none absolute inset-0 z-30 ${
            effectivePhase === 'materialize' ? 'is-resolving' : ''
          }`}
        >
          {/* Top-left live dimension & elapsed timer readout */}
          <div className="absolute -top-5 left-1 font-mono-data text-[10.5px] tracking-tight text-white/80 select-none">
            {dims.w} × {dims.h} · t={elapsedSec.toFixed(2)}s
          </div>

          {/* Faint architectural crosshair axis extensions past corners */}
          <span className="jp-bp-axis-x top-0" />
          <span className="jp-bp-axis-x bottom-0" />
          <span className="jp-bp-axis-y left-0" />
          <span className="jp-bp-axis-y right-0" />

          {/* Faint micro dot matrix inside blueprint frame */}
          <div className="jp-blueprint-dots absolute inset-0 rounded-2xl overflow-hidden" />

          {/* Dashed outer rounded perimeter */}
          <div className="jp-blueprint-frame absolute inset-0 rounded-2xl" />

          {/* 4 CAD hollow square corner anchor handles */}
          <span className="jp-bp-handle -top-[3px] -left-[3px]" />
          <span className="jp-bp-handle -top-[3px] -right-[3px]" />
          <span className="jp-bp-handle -bottom-[3px] -left-[3px]" />
          <span className="jp-bp-handle -bottom-[3px] -right-[3px]" />

          {/* Inner textarea wireframe box + dimension tag + animated dotted baseline */}
          <div className="absolute inset-x-4 top-3 bottom-[58px] rounded-lg border border-dashed border-white/50">
            <span className="absolute top-1 left-2 font-mono-data text-[9.5px] text-white/70">
              {innerW} × {innerH}
            </span>
            {/* Animated dotted prompt drawing guide */}
            <div className="jp-bp-line absolute left-3 top-7 h-[1.5px]" />
            {/* Faint horizontal guide divider */}
            <div className="absolute inset-x-0 bottom-0 border-t border-dotted border-white/35" />
          </div>

          {/* Twinkling coordinate registration sparkles */}
          {SPARKLE_COORDS.map((pt, idx) => (
            <span
              key={idx}
              className="jp-bp-spark"
              style={{
                left: `${pt.x}%`,
                top: `${pt.y}%`,
                animationDelay: `${pt.delay}s`,
              }}
            />
          ))}

          {/* Bottom-left 36x36 attachment icon wireframe slot */}
          <div className="absolute bottom-[10px] left-4 h-9 w-9">
            <span className="absolute -top-3.5 left-0 font-mono-data text-[9px] text-white/70 whitespace-nowrap">
              36 × 36
            </span>
            <div className="h-full w-full rounded-full border border-dashed border-white/75 flex items-center justify-center">
              <span className="h-3.5 w-2.5 rounded-full border border-dotted border-white/80" />
            </div>
            <span className="jp-bp-node -top-[2px] -left-[2px]" />
            <span className="jp-bp-node -top-[2px] -right-[2px]" />
            <span className="jp-bp-node -bottom-[2px] -left-[2px]" />
            <span className="jp-bp-node -bottom-[2px] -right-[2px]" />
          </div>

          {/* Bottom-right Match roles button wireframe slot */}
          <div className="absolute bottom-[10px] right-4 h-9 w-[120px]">
            <span className="absolute -top-3.5 right-0 font-mono-data text-[9px] text-white/70 whitespace-nowrap">
              120 × 36
            </span>
            <div className="h-full w-full rounded-xl border border-dashed border-white/80 flex items-center justify-center gap-1.5">
              <span className="h-[1.5px] w-12 border-t border-dotted border-white/75" />
              <span className="h-3 w-3 rounded-full border border-dashed border-white/85" />
            </div>
            <span className="jp-bp-node -top-[2px] -left-[2px]" />
            <span className="jp-bp-node -top-[2px] -right-[2px]" />
            <span className="jp-bp-node -bottom-[2px] -left-[2px]" />
            <span className="jp-bp-node -bottom-[2px] -right-[2px]" />
          </div>
        </div>
      )}
    </div>
  );
};
