// Bespoke Braun / Swiss Field Instrument SVG Radial Dial.
// Calibrated 180-degree signal gauge with 41 engraved tick marks,
// vermilion needle, and 4 sub-meters — replaces generic KPI stat cards.

import React from 'react';

export interface SignalAxis {
  code: string;
  label: string;
  value: number; // 0-100
  readout: string;
}

export interface SignalGaugeProps {
  score: number; // 0-100 composite readiness index
  label: string;
  editionNumber: string;
  axes: SignalAxis[];
}

export const SignalGauge: React.FC<SignalGaugeProps> = ({
  score,
  label,
  editionNumber,
  axes,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  // Map 0..100 -> -90deg..+90deg (left to right along upper semicircle)
  const needleAngleDeg = -90 + (clamped / 100) * 180;
  const cx = 140;
  const cy = 132;
  const outerR = 112;

  const ticks = Array.from({ length: 41 }, (_, i) => {
    const pct = i / 40;
    const rad = Math.PI + pct * Math.PI;
    const isMajor = i % 10 === 0;
    const isMid = i % 5 === 0 && !isMajor;
    const innerR = isMajor ? outerR - 14 : isMid ? outerR - 9 : outerR - 5;
    const active = pct * 100 <= clamped;
    return {
      i,
      x1: cx + Math.cos(rad) * innerR,
      y1: cy + Math.sin(rad) * innerR,
      x2: cx + Math.cos(rad) * outerR,
      y2: cy + Math.sin(rad) * outerR,
      isMajor,
      active,
    };
  });

  // Arc path for active portion
  const startRad = Math.PI;
  const endRad = Math.PI + (clamped / 100) * Math.PI;
  const arcR = outerR - 22;
  const sx = cx + Math.cos(startRad) * arcR;
  const sy = cy + Math.sin(startRad) * arcR;
  const ex = cx + Math.cos(endRad) * arcR;
  const ey = cy + Math.sin(endRad) * arcR;
  const activeArc =
    clamped > 0
      ? `M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${arcR} ${arcR} 0 0 1 ${ex.toFixed(1)} ${ey.toFixed(1)}`
      : '';

  return (
    <div className="bg-[#111110] text-[#F9F7F2] border border-[#111110] p-5 sm:p-6 space-y-5">
      {/* Instrument Header */}
      <div className="flex items-center justify-between text-[10px] font-mono-data uppercase tracking-[0.16em] text-[#9E988D] border-b border-[#2A2825] pb-3">
        <span className="inline-flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-[#D9381E]" />
          <span>MARKET READINESS DIAL</span>
        </span>
        <span>{editionNumber}</span>
      </div>

      {/* SVG Calibrated Dial */}
      <div className="flex flex-col items-center">
        <svg
          viewBox="0 0 280 156"
          className="w-full max-w-[270px] overflow-visible"
          role="img"
          aria-label={`Market readiness score ${clamped} out of 100: ${label}`}
        >
          {/* Base semicircle track */}
          <path
            d={`M ${cx - arcR} ${cy} A ${arcR} ${arcR} 0 0 1 ${cx + arcR} ${cy}`}
            fill="none"
            stroke="#262522"
            strokeWidth="5"
          />

          {/* Active calibrated sweep */}
          {activeArc && (
            <path
              d={activeArc}
              fill="none"
              stroke={clamped >= 70 ? '#27AE7A' : clamped >= 45 ? '#D9381E' : '#A8A29E'}
              strokeWidth="5"
              strokeLinecap="butt"
            />
          )}

          {/* 41 Engraved Ticks */}
          {ticks.map((t) => (
            <line
              key={t.i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={t.active ? '#F9F7F2' : t.isMajor ? '#5C5851' : '#33312D'}
              strokeWidth={t.isMajor ? 1.6 : 0.9}
            />
          ))}

          {/* Scale Labels */}
          <text x="20" y="149" fill="#767168" fontSize="9" fontFamily="JetBrains Mono, monospace">
            00
          </text>
          <text x="134" y="14" fill="#767168" fontSize="9" fontFamily="JetBrains Mono, monospace">
            50
          </text>
          <text x="244" y="149" fill="#767168" fontSize="9" fontFamily="JetBrains Mono, monospace">
            100
          </text>

          {/* Vermilion Calibration Needle */}
          <g transform={`rotate(${needleAngleDeg} ${cx} ${cy})`}>
            <line
              x1={cx}
              y1={cy + 6}
              x2={cx}
              y2={cy - (outerR - 26)}
              stroke="#D9381E"
              strokeWidth="2.2"
            />
            <circle cx={cx} cy={cy} r="5.5" fill="#111110" stroke="#D9381E" strokeWidth="2.2" />
            <circle cx={cx} cy={cy} r="2" fill="#F9F7F2" />
          </g>

          {/* Center Numeric Readout */}
          <text
            x={cx}
            y={cy - 22}
            textAnchor="middle"
            fill="#F9F7F2"
            fontSize="40"
            fontFamily="Fraunces, Georgia, serif"
            fontWeight="600"
          >
            {clamped}
          </text>
          <text
            x={cx}
            y={cy + 20}
            textAnchor="middle"
            fill="#9E988D"
            fontSize="9.5"
            letterSpacing="1.6"
            fontFamily="JetBrains Mono, monospace"
          >
            {label.toUpperCase()}
          </text>
        </svg>
      </div>

      {/* 4 Calibrated Sub-Meters */}
      <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[#2A2825]">
        {axes.map((ax) => (
          <div key={ax.code} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-1 text-[10px] font-mono-data">
              <span className="text-[#9E988D] truncate">
                {ax.code} {ax.label}
              </span>
              <span className="text-[#F9F7F2] font-semibold shrink-0">{ax.readout}</span>
            </div>
            <div className="w-full h-1 bg-[#262522]">
              <div
                className="h-full transition-all duration-500"
                style={{
                  width: `${Math.max(4, Math.min(100, ax.value))}%`,
                  backgroundColor: ax.value >= 70 ? '#27AE7A' : ax.value >= 40 ? '#D9381E' : '#767168',
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
