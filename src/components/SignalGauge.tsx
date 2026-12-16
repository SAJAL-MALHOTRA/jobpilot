import React from 'react';
import { motion } from 'motion/react';
import { EASE_EXPO } from '../lib/motionTokens';
import { Chip } from './ui';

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
  formulaNote?: string;
  axes: SignalAxis[];
}

function formatAxisReadout(readout: string): string {
  return readout.replace(/^(\d+)S\s*·\s*(\d+)G$/, '$1 strong · $2 good');
}

export const SignalGauge: React.FC<SignalGaugeProps> = ({
  score,
  label,
  formulaNote,
  axes,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const r = 52;
  const circumference = 2 * Math.PI * r;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  const ringStroke = clamped >= 70 ? 'var(--ok-fg)' : clamped >= 45 ? 'var(--accent)' : 'var(--text-muted)';
  const chipVariant = clamped >= 70 ? 'ok' : clamped >= 45 ? 'accent' : 'neutral';

  return (
    <div
      className="jp-card p-5 flex flex-col justify-between gap-5 h-full"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono-data text-xs uppercase tracking-wider font-medium" style={{ color: 'var(--text-muted)' }}>
          Market Readiness
        </span>
        <Chip variant={chipVariant}>{label}</Chip>
      </div>

      <div className="flex flex-col items-center justify-center py-1">
        <div className="relative w-32 h-32 flex items-center justify-center">
          <svg
            className="w-32 h-32 -rotate-90"
            viewBox="0 0 124 124"
            role="img"
            aria-label={`Market readiness ${clamped} out of 100`}
          >
            <circle
              cx="62"
              cy="62"
              r={r}
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth="8"
            />
            <motion.circle
              cx="62"
              cy="62"
              r={r}
              fill="none"
              stroke={ringStroke}
              strokeWidth="8"
              strokeLinecap="butt"
              strokeDasharray={circumference}
              initial={{ strokeDashoffset: circumference }}
              animate={{ strokeDashoffset }}
              transition={{ duration: 0.7, ease: EASE_EXPO }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span
              className="font-mono-data text-3xl font-bold leading-none tabular-nums"
              style={{ color: 'var(--text-primary)' }}
            >
              {clamped}
            </span>
            <span className="font-mono-data text-xs mt-1 tabular-nums" style={{ color: 'var(--text-muted)' }}>
              / 100
            </span>
          </div>
        </div>
      </div>

      <div
        className="grid grid-cols-2 gap-3.5 pt-4 border-t"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {axes.map((ax, idx) => (
          <div key={ax.label} className="flex flex-col justify-between gap-1.5 min-w-0">
            <div className="space-y-0.5">
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {ax.label}
              </div>
              <div className="font-mono-data text-xs font-semibold leading-snug tabular-nums" style={{ color: 'var(--text-primary)' }}>
                {formatAxisReadout(ax.readout)}
              </div>
            </div>
            <div className="w-full h-1.5 rounded-xs overflow-hidden" style={{ backgroundColor: 'var(--bg-recessed)' }}>
              <motion.div
                className="h-full origin-left"
                initial={{ scaleX: 0 }}
                animate={{ scaleX: Math.max(0.06, Math.min(1, ax.value / 100)) }}
                transition={{ duration: 0.5, delay: 0.08 + idx * 0.05, ease: EASE_EXPO }}
                style={{
                  backgroundColor: ax.value >= 70 ? 'var(--ok-fg)' : 'var(--accent)',
                }}
              />
            </div>
          </div>
        ))}
      </div>

      {formulaNote && (
        <p
          className="font-mono-data text-xs leading-relaxed text-pretty pt-2.5 border-t"
          style={{ color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }}
        >
          {formulaNote}
        </p>
      )}
    </div>
  );
};
