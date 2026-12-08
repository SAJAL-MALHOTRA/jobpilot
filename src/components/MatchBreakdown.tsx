// Signature Match Breakdown shared across Match Report and Job Details.
// Uses monospace stack chips & tabular metrics; works natively in Light Spec-Sheet & Dark Terminal.

import React from 'react';
import { Check } from 'lucide-react';
import type { JobMatchResult } from '../types';

export interface MatchBreakdownProps {
  match: JobMatchResult;
  variant?: 'compact' | 'detail';
  onAddSkill?: (skill: string) => void;
}

export const MatchBreakdown: React.FC<MatchBreakdownProps> = ({
  match,
  variant = 'compact',
  onAddSkill,
}) => {
  const { job, score, tier, tierLabel, jobSkills, matchedSkills, missingSkills } = match;

  // Distinguish Required vs Preferred strictly when the listing provides both lists
  const hasListingSplit =
    Array.isArray(job.requiredSkills) &&
    job.requiredSkills.length > 0 &&
    Array.isArray(job.niceToHaveSkills) &&
    job.niceToHaveSkills.length > 0;

  const preferredSet = new Set(
    hasListingSplit ? (job.niceToHaveSkills ?? []).map((s) => s.toLowerCase()) : [],
  );

  const missingPreferred = hasListingSplit
    ? missingSkills.filter((s) => preferredSet.has(s.toLowerCase()))
    : [];
  const missingRequired = hasListingSplit
    ? missingSkills.filter((s) => !preferredSet.has(s.toLowerCase()))
    : missingSkills;

  const showRequiredPreferredSplit = hasListingSplit && missingPreferred.length > 0;

  const tierTone =
    tier === 'strong'
      ? {
          badge: 'bg-[var(--ok-bg)] text-[var(--ok-ink)] border-[var(--ok-border)]',
          score: 'text-[var(--ok-ink)]',
        }
      : tier === 'good'
        ? {
            badge: 'bg-[var(--cobalt-soft)] text-[var(--cobalt-ink)] border-[var(--cobalt-border)]',
            score: 'text-[var(--cobalt-ink)]',
          }
        : {
            badge: 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--rule-strong)]',
            score: 'text-[var(--ink-secondary)]',
          };

  const pad = variant === 'detail' ? 'p-3.5 sm:p-4' : 'p-3';

  return (
    <div
      className="rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-recessed)] overflow-hidden"
      aria-label={`Match breakdown: ${tierLabel} ${score}%`}
    >
      <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-[var(--rule-hairline)]">
        {/* 1. Fit Tier */}
        <div
          className={`md:col-span-3 ${pad} flex md:flex-col items-center md:items-start justify-between md:justify-center gap-2 bg-[var(--bg-surface)]`}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={`font-mono-data text-lg sm:text-xl font-semibold leading-none ${tierTone.score}`}>
              {score}%
            </span>
            <span
              className={`font-mono-data whitespace-nowrap px-2 py-0.5 rounded text-[11px] font-semibold border leading-tight ${tierTone.badge}`}
            >
              {tierLabel}
            </span>
          </div>
          <span className="font-mono-data text-[11px] text-[var(--ink-muted)]">
            {jobSkills.length > 0
              ? `${matchedSkills.length}/${jobSkills.length} stack matched`
              : 'stack-agnostic'}
          </span>
        </div>

        {/* 2. Matched Skills (Monospace chips) */}
        <div className={`md:col-span-4 ${pad} space-y-1.5`}>
          <div className="font-mono-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--ink-muted)]">
            Matched{matchedSkills.length > 0 ? ` [${matchedSkills.length}]` : ''}
          </div>
          {matchedSkills.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {matchedSkills.map((skill) => (
                <span
                  key={skill}
                  className="font-mono-data inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--ok-border)] text-[var(--ok-ink)] text-[11.5px] font-medium leading-snug"
                >
                  <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{skill}</span>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">
              {jobSkills.length > 0 ? 'No overlapping stack keywords' : 'No specific stack listed'}
            </p>
          )}
        </div>

        {/* 3. Missing Skills requested by the listing */}
        <div className={`md:col-span-5 ${pad} space-y-2`}>
          {showRequiredPreferredSplit ? (
            <div className="space-y-2">
              {missingRequired.length > 0 && (
                <div className="space-y-1">
                  <div className="font-mono-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                    Lacks · Required [{missingRequired.length}]
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {missingRequired.map((skill) =>
                      onAddSkill ? (
                        <button
                          key={skill}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddSkill(skill);
                          }}
                          title={`Add ${skill} to your skills`}
                          className="font-mono-data px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--rule-strong)] hover:border-[var(--cobalt)] hover:text-[var(--cobalt-ink)] text-[var(--ink-primary)] text-[11.5px] font-medium leading-snug transition-colors"
                        >
                          {skill}
                        </button>
                      ) : (
                        <span
                          key={skill}
                          className="font-mono-data px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--rule-strong)] text-[var(--ink-primary)] text-[11.5px] font-medium leading-snug"
                        >
                          {skill}
                        </span>
                      ),
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <div className="font-mono-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                  Lacks · Preferred [{missingPreferred.length}]
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {missingPreferred.map((skill) =>
                    onAddSkill ? (
                      <button
                        key={skill}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddSkill(skill);
                        }}
                        title={`Add ${skill} to your skills`}
                        className="font-mono-data px-2 py-0.5 rounded bg-transparent border border-dashed border-[var(--rule-strong)] hover:border-[var(--cobalt)] hover:text-[var(--cobalt-ink)] text-[var(--ink-secondary)] text-[11.5px] leading-snug transition-colors"
                      >
                        {skill}
                      </button>
                    ) : (
                      <span
                        key={skill}
                        className="font-mono-data px-2 py-0.5 rounded bg-transparent border border-dashed border-[var(--rule-strong)] text-[var(--ink-secondary)] text-[11.5px] leading-snug"
                      >
                        {skill}
                      </span>
                    ),
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="font-mono-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                Lacks{missingSkills.length > 0 ? ` [${missingSkills.length}]` : ''}
              </div>
              {missingSkills.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {missingSkills.map((skill) =>
                    onAddSkill ? (
                      <button
                        key={skill}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddSkill(skill);
                        }}
                        title={`Add ${skill} to your skills`}
                        className="font-mono-data px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--rule-strong)] hover:border-[var(--cobalt)] hover:text-[var(--cobalt-ink)] text-[var(--ink-primary)] text-[11.5px] font-medium leading-snug transition-colors"
                      >
                        {skill}
                      </button>
                    ) : (
                      <span
                        key={skill}
                        className="font-mono-data px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--rule-strong)] text-[var(--ink-primary)] text-[11.5px] font-medium leading-snug"
                      >
                        {skill}
                      </span>
                    ),
                  )}
                </div>
              ) : (
                <p className="font-mono-data text-[11.5px] text-[var(--ok-ink)] font-medium">
                  {jobSkills.length > 0 ? 'All listed skills matched' : 'No missing skills detected'}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
