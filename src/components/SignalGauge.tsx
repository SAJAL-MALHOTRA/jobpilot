// Clean Apple / Stripe Circular Fit Score Ring on pure white.

import React from 'react';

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
  const r = 56;
  const circumference = 2 * Math.PI * r;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  const ringColor = clamped >= 70 ? '#059669' : clamped >= 45 ? '#2563EB' : '#64748B';
  const badgeClasses =
    clamped >= 70
      ? 'bg-emerald-50 text-emerald-700'
      : clamped >= 45
        ? 'bg-blue-50 text-blue-700'
        : 'bg-slate-100 text-slate-600';

  return (
    <div className="bg-slate-50/70 rounded-2xl border border-slate-200/80 p-6 flex flex-col justify-between gap-6 h-full">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-500">Market Readiness</span>
        <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${badgeClasses}`}>
          {label}
        </span>
      </div>

      {/* Crisp Apple-style circular ring */}
      <div className="flex flex-col items-center justify-center py-2">
        <div className="relative w-36 h-36 flex items-center justify-center">
          <svg className="w-36 h-36 -rotate-90" viewBox="0 0 132 132" role="img" aria-label={`Market readiness ${clamped} out of 100`}>
            <circle
              cx="66"
              cy="66"
              r={r}
              fill="none"
              stroke="#E2E8F0"
              strokeWidth="10"
            />
            <circle
              cx="66"
              cy="66"
              r={r}
              fill="none"
              stroke={ringColor}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              className="transition-all duration-700 ease-out"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-editorial text-4xl font-bold text-slate-900 leading-none">
              {clamped}
            </span>
            <span className="text-[11px] text-slate-400 font-medium mt-1">out of 100</span>
          </div>
        </div>
      </div>

      {/* 4 Clean Mini Progress Bars */}
      <div className="grid grid-cols-2 gap-3.5 pt-4 border-t border-slate-200/80">
        {axes.map((ax) => (
          <div key={ax.label} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-1 text-xs">
              <span className="text-slate-500 truncate">{ax.label}</span>
              <span className="font-semibold text-slate-900 tabular-nums shrink-0">{ax.readout}</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${Math.max(6, Math.min(100, ax.value))}%`,
                  backgroundColor: ax.value >= 70 ? '#059669' : '#2563EB',
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
