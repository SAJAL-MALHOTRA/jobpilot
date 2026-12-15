import React from 'react';
import { SCORING_WEIGHTS_LABEL } from '../lib/realityCheck';

interface LocalPipelineDiagramProps {
  totalJobs: number;
  atsBoards: number;
}

/**
 * Precision geometric architecture schematic showing how JobPilot stays 100% client-side:
 * One input (Resume PDF/Text) -> Browser Worker processor -> Zero-upload firewall -> Three parallel live outputs.
 * Pure geometric vector traces with animated data pulses along orthogonal lanes.
 */
export const LocalPipelineDiagram: React.FC<LocalPipelineDiagramProps> = ({
  totalJobs,
  atsBoards,
}) => {
  return (
    <div
      className="relative rounded-2xl border p-5 sm:p-7 overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-default)',
      }}
      aria-label="Client-side local processing pipeline diagram"
    >
      {/* Top schematic status bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-5 border-b font-mono-data text-[11px]"
        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
      >
        <span className="inline-flex items-center gap-2 font-medium" style={{ color: 'var(--text-primary)' }}>
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--ok-fg)' }} />
          browser-sandbox://local-worker
        </span>
        <span style={{ color: 'var(--ok-fg)' }}>outbound_resume_bytes = 0</span>
      </div>

      {/* Mobile crisp vertical flow (readable without horizontal scrolling on 375px screens) */}
      <div className="sm:hidden space-y-2.5 font-mono-data text-xs">
        <div className="rounded-xl border p-3.5" style={{ backgroundColor: 'var(--bg-recessed)', borderColor: 'var(--border-default)' }}>
          <div className="font-sans text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>Your CV</div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>PDF / TXT / Chat prompt</div>
        </div>
        <div className="flex justify-center" aria-hidden="true">
          <div className="h-4 w-px" style={{ backgroundColor: 'var(--accent)' }} />
        </div>
        <div className="rounded-xl border p-3.5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--accent)' }}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-sans text-xs font-bold" style={{ color: 'var(--text-primary)' }}>Local Engine</span>
            <span className="text-[11px] font-semibold" style={{ color: 'var(--ok-fg)' }}>0 KB uploaded</span>
          </div>
          <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
            Scores locally against {atsBoards} ATS boards{totalJobs > 0 ? ` · ${totalJobs.toLocaleString()} roles` : ''}
          </div>
        </div>
        <div className="flex justify-center" aria-hidden="true">
          <div className="h-4 w-px" style={{ backgroundColor: 'var(--accent)' }} />
        </div>
        <div className="grid grid-cols-1 gap-2">
          {[
            ['Ranked Matches', SCORING_WEIGHTS_LABEL],
            ['Missing Skill Gaps', 'Ranked by live role demand'],
            ['Tailor & Outreach', 'Fact-locked PDF + cold pitch'],
          ].map(([title, desc]) => (
            <div
              key={title}
              className="rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5"
              style={{ backgroundColor: 'var(--bg-recessed)', borderColor: 'var(--border-subtle)' }}
            >
              <span className="font-sans text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</span>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{desc}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Desktop geometric hub-and-lanes SVG schematic */}
      <div className="hidden sm:block w-full">
        <svg
          viewBox="0 0 760 264"
          className="w-full h-auto block"
          role="img"
          aria-label="Resume flows into local browser worker, joins public ATS feed locally, and outputs ranked matches, skill gaps, and tailored bullets with zero bytes uploaded."
        >
          {/* Orthogonal circuit traces */}
          <g fill="none" stroke="var(--border-default)" strokeWidth="1.5">
            {/* Input -> Processor */}
            <path d="M 140 132 H 224" />
            {/* Public ATS Feed -> Processor (top feed) */}
            <path d="M 302 46 V 91" strokeDasharray="3 3" />
            {/* Processor -> 3 parallel output lanes */}
            <path d="M 380 132 H 424 V 56 H 462" />
            <path d="M 380 132 H 462" />
            <path d="M 380 132 H 424 V 208 H 462" />
          </g>

          {/* Animated data pulses along the traces */}
          <g fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round">
            <path d="M 140 132 H 224" className="jp-trace-pulse" />
            <path d="M 380 132 H 424 V 56 H 462" className="jp-trace-pulse jp-trace-pulse-d1" />
            <path d="M 380 132 H 462" className="jp-trace-pulse jp-trace-pulse-d2" />
            <path d="M 380 132 H 424 V 208 H 462" className="jp-trace-pulse jp-trace-pulse-d3" />
          </g>

          {/* Top node: Public ATS Snapshot (Read-only static JSON) */}
          <g transform="translate(198, 10)">
            <rect
              width="208"
              height="36"
              rx="8"
              fill="var(--bg-recessed)"
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />
            <text
              x="104"
              y="22"
              textAnchor="middle"
              fill="var(--text-secondary)"
              fontSize="10.5"
              fontFamily="var(--font-mono)"
            >
              {atsBoards} ATS boards{totalJobs > 0 ? ` · ${totalJobs.toLocaleString()} roles` : ''}
            </text>
          </g>

          {/* Left node: Resume Input */}
          <g transform="translate(12, 100)">
            <rect
              width="128"
              height="64"
              rx="10"
              fill="var(--bg-recessed)"
              stroke="var(--border-default)"
              strokeWidth="1.2"
            />
            <text
              x="14"
              y="27"
              fill="var(--text-primary)"
              fontSize="12"
              fontWeight="600"
              fontFamily="var(--font-sans)"
            >
              Your CV
            </text>
            <text
              x="14"
              y="46"
              fill="var(--text-muted)"
              fontSize="10.5"
              fontFamily="var(--font-mono)"
            >
              PDF / TXT / Chat
            </text>
          </g>

          {/* Center node: Local Browser Worker */}
          <g transform="translate(224, 91)">
            <rect
              width="156"
              height="82"
              rx="12"
              fill="var(--bg-surface)"
              stroke="var(--accent)"
              strokeWidth="1.5"
            />
            <circle cx="22" cy="24" r="4" fill="var(--accent)" />
            <text
              x="34"
              y="28"
              fill="var(--text-primary)"
              fontSize="12"
              fontWeight="700"
              fontFamily="var(--font-sans)"
            >
              Local Engine
            </text>
            <text
              x="16"
              y="50"
              fill="var(--text-secondary)"
              fontSize="10.5"
              fontFamily="var(--font-mono)"
            >
              Browser Web Worker
            </text>
            <text
              x="16"
              y="67"
              fill="var(--ok-fg)"
              fontSize="10.5"
              fontWeight="600"
              fontFamily="var(--font-mono)"
            >
              0 KB sent to server
            </text>
          </g>

          {/* Right Lane 1: Ranked Matches */}
          <g transform="translate(462, 28)">
            <rect
              width="286"
              height="56"
              rx="10"
              fill="var(--bg-recessed)"
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />
            <text x="14" y="25" fill="var(--text-primary)" fontSize="11.5" fontWeight="600" fontFamily="var(--font-sans)">
              Ranked Matches
            </text>
            <text x="14" y="42" fill="var(--text-muted)" fontSize="10.5" fontFamily="var(--font-mono)">
              {SCORING_WEIGHTS_LABEL}
            </text>
          </g>

          {/* Right Lane 2: Missing Skill Demand */}
          <g transform="translate(462, 104)">
            <rect
              width="286"
              height="56"
              rx="10"
              fill="var(--bg-recessed)"
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />
            <text x="14" y="25" fill="var(--text-primary)" fontSize="11.5" fontWeight="600" fontFamily="var(--font-sans)">
              Missing Skill Gaps
            </text>
            <text x="14" y="42" fill="var(--text-muted)" fontSize="10.5" fontFamily="var(--font-mono)">
              Ranked by live role count
            </text>
          </g>

          {/* Right Lane 3: Direct Action */}
          <g transform="translate(462, 180)">
            <rect
              width="286"
              height="56"
              rx="10"
              fill="var(--bg-recessed)"
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />
            <text x="14" y="25" fill="var(--text-primary)" fontSize="11.5" fontWeight="600" fontFamily="var(--font-sans)">
              Tailor &amp; Outreach
            </text>
            <text x="14" y="42" fill="var(--text-muted)" fontSize="10.5" fontFamily="var(--font-mono)">
              Fact-locked PDF + cold pitch
            </text>
          </g>

          {/* Junction dots */}
          <g fill="var(--accent)">
            <circle cx="224" cy="132" r="3" />
            <circle cx="380" cy="132" r="3" />
            <circle cx="424" cy="132" r="2.5" />
          </g>
        </svg>
      </div>
    </div>
  );
};
