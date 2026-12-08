// Spec-Sheet / Terminal Composite Readiness Gauge with animated arc & tabular counter.

import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { EASE_EXPO } from '../lib/motionTokens';

export interface SignalAxis {
  code: string;
  label: string;
  value: number; // 0-100
  readout: string;
}

export interface SignalGaugeProps {
  score: number;
  label: string;
  editionNumber: string;
  axes: SignalAxis[];
}

export const SignalGauge: React.FC<SignalGaugeProps> = ({
  score,
  label,
  axes,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const prefersReduced = useReducedMotion();
  const [animatedScore, setAnimatedScore] = useState(clamped);

  useEffect(() => {
    if (prefersReduced) return;
    let raf = 0;
    const duration = 680;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      setAnimatedScore(Math.round(clamped * eased));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [clamped, prefersReduced]);

  const r = 52;
  const circumference = 2 * Math.PI * r;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  const ringStrokeVar =
    clamped >= 70 ? 'var(--ok-ink)' : clamped >= 45 ? 'var(--cobalt)' : 'var(--ink-secondary)';
  const badgeClasses =
    clamped >= 70
      ? 'bg-[var(--ok-bg)] text-[var(--ok-ink)] border-[var(--ok-border)]'
      : clamped >= 45
        ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-ink)] border-[var(--cobalt-border)]'
        : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--rule-strong)]';

  return (
    <div className="card-clean p-5 sm:p-6 flex flex-col justify-between gap-5 h-full">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--rule-hairline)]">
        <span className="font-mono-data text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
          Composite readiness
        </span>
        <span className={`font-mono-data px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeClasses}`}>
          {label}
        </span>
      </div>

      {/* Animated SVG ring + tabular counter */}
      <div className="flex items-center gap-5 py-1">
        <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
          <svg
            className="w-28 h-28 -rotate-90"
            viewBox="0 0 124 124"
            role="img"
            aria-label={`Composite readiness ${clamped} out of 100`}
          >
            <circle
              cx="62"
              cy="62"
              r={r}
              fill="none"
              stroke="var(--ring-track)"
              strokeWidth="8"
            />
            <motion.circle
              cx="62"
              cy="62"
              r={r}
              fill="none"
              stroke={ringStrokeVar}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={circumference}
              initial={{ strokeDashoffset: circumference }}
              animate={{ strokeDashoffset }}
              transition={{ duration: 0.72, ease: EASE_EXPO }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono-data text-3xl font-bold text-[var(--ink-primary)] leading-none">
              {prefersReduced ? clamped : animatedScore}
            </span>
            <span className="font-mono-data text-[10px] text-[var(--ink-muted)] mt-1">/ 100</span>
          </div>
        </div>

        <div className="space-y-1 text-xs text-[var(--ink-secondary)] leading-relaxed">
          <p className="font-semibold text-[var(--ink-primary)]">Weighted standing across live openings</p>
          <p>Combines strong &amp; good fit count, resume proof signals, stack depth, and direct-email roles.</p>
        </div>
      </div>

      {/* 4 aligned tabular metric rows */}
      <div className="grid grid-cols-2 gap-x-5 gap-y-3.5 pt-4 border-t border-[var(--rule-hairline)]">
        {axes.map((ax, idx) => (
          <div key={ax.label} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-1 text-xs">
              <span className="text-[var(--ink-secondary)] truncate">{ax.label}</span>
              <span className="font-mono-data font-semibold text-[var(--ink-primary)] shrink-0">
                {ax.readout}
              </span>
            </div>
            <div className="w-full h-1.5 rounded-sm bg-[var(--ring-track)] overflow-hidden">
              <motion.div
                className="h-full rounded-sm origin-left"
                initial={{ scaleX: 0 }}
                animate={{ scaleX: Math.max(0.06, Math.min(1, ax.value / 100)) }}
                transition={{ duration: 0.5, delay: 0.06 + idx * 0.05, ease: EASE_EXPO }}
                style={{
                  backgroundColor: ax.value >= 70 ? 'var(--ok-ink)' : 'var(--cobalt)',
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
