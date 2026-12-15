import React from 'react';
import type { JobMatchResult } from '../types';
import { Chip } from './ui';
import { Check, Minus } from 'lucide-react';

export interface MatchBreakdownProps {
  match: JobMatchResult;
  compact?: boolean;
}

/**
 * Shared signature Match Breakdown used across the Match Report and Job Details.
 * Displays fit tier + numeric score, matched stack chips, and missing stack chips together.
 */
export const MatchBreakdown: React.FC<MatchBreakdownProps> = ({ match, compact = false }) => {
  const tierVariant =
    match.tier === 'strong' ? 'ok' : match.tier === 'good' ? 'accent' : 'neutral';

  const maxMatched = compact ? 5 : 10;
  const maxMissing = compact ? 4 : 8;
  const shownMatched = match.matchedSkills.slice(0, maxMatched);
  const shownMissing = match.missingSkills.slice(0, maxMissing);

  return (
    <div
      className="rounded-md border p-3 space-y-2.5"
      style={{
        backgroundColor: 'var(--bg-recessed)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 min-w-0">
          {match.unlistedStack || match.jobSkills.length === 0 ? (
            <Chip variant="neutral" className="whitespace-nowrap shrink-0">
              {match.roleMatched ? 'Unlisted stack · Role fit' : 'Unlisted stack'}
            </Chip>
          ) : (
            <>
              <Chip variant={tierVariant} className="whitespace-nowrap shrink-0">
                {match.score}% · {match.tierLabel}
              </Chip>
              <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {match.matchedSkills.length}/{match.jobSkills.length} stack matched
                {match.roleMatched ? ' · Role fit' : ''}
              </span>
            </>
          )}
        </div>
      </div>

      {match.jobSkills.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="space-y-1.5 min-w-0">
            <div className="font-mono-data text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Matched ({match.matchedSkills.length})
            </div>
            <div className="flex flex-wrap gap-1">
              {shownMatched.length > 0 ? (
                <>
                  {shownMatched.map((sk) => (
                    <Chip key={sk} variant="ok">
                      <Check className="w-2.5 h-2.5" />
                      <span>{sk}</span>
                    </Chip>
                  ))}
                  {match.matchedSkills.length > maxMatched && (
                    <Chip>+{match.matchedSkills.length - maxMatched}</Chip>
                  )}
                </>
              ) : (
                <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  None detected
                </span>
              )}
            </div>
          </div>

          <div className="space-y-1.5 min-w-0">
            <div className="font-mono-data text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Missing ({match.missingSkills.length})
            </div>
            <div className="flex flex-wrap gap-1">
              {shownMissing.length > 0 ? (
                <>
                  {shownMissing.map((sk) => (
                    <Chip key={sk} variant="warn">
                      <Minus className="w-2.5 h-2.5" />
                      <span>{sk}</span>
                    </Chip>
                  ))}
                  {match.missingSkills.length > maxMissing && (
                    <Chip>+{match.missingSkills.length - maxMissing}</Chip>
                  )}
                </>
              ) : (
                <span className="font-mono-data text-[11px]" style={{ color: 'var(--ok-fg)' }}>
                  0 missing
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
