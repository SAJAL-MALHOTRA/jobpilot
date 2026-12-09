import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Check, Plus, RotateCcw } from 'lucide-react';
import type { CandidateResume, RealJob } from '../types';
import { buildCandidateResume } from '../lib/resumeDetector';
import { generateRealityCheck, SAMPLE_RESUMES } from '../lib/realityCheck';
import { TactileButton } from './ui';

interface LiveProductStageProps {
  jobs: RealJob[];
  onLoadFullSample: (candidate: CandidateResume) => void;
  onFilterCompany?: (company: string) => void;
}

function computeReadiness(candidate: CandidateResume, jobs: RealJob[]) {
  const report = generateRealityCheck(candidate, jobs);
  const passed = report.signalAudit.filter((s) => s.passed).length;
  const relevantPool = Math.max(1, report.relevantPoolCount);
  const directEmailPool = Math.max(1, report.matches.filter((m) => Boolean(m.job.contactEmail)).length);
  const reach = Math.min(
    100,
    Math.round(((report.strongFitCount + report.goodFitCount * 0.5) / Math.max(1, relevantPool * 0.25)) * 100),
  );
  const proof = Math.round((passed / report.signalAudit.length) * 100);
  const stack = Math.min(100, Math.round((candidate.skills.length / 10) * 100));
  const access = Math.min(
    100,
    Math.round((report.directEmailFitCount / Math.max(1, directEmailPool * 0.35)) * 100),
  );
  const readiness = Math.round(reach * 0.4 + proof * 0.3 + stack * 0.2 + access * 0.1);
  return { report, readiness };
}

/**
 * Live interactive product stage powered directly by public/jobs.json and generateRealityCheck().
 * Visitors switch between real sample engineering profiles and toggle missing skills live
 * to see readiness scores, ranked startup matches, and demand gaps recalculate instantaneously.
 */
export const LiveProductStage: React.FC<LiveProductStageProps> = ({
  jobs,
  onLoadFullSample,
  onFilterCompany,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [addedSkills, setAddedSkills] = useState<string[]>([]);

  const preset = SAMPLE_RESUMES[selectedIdx] ?? SAMPLE_RESUMES[0];

  // Baseline evaluation (used to surface top missing skills & compute live delta)
  const baseline = useMemo(() => {
    if (!preset || jobs.length === 0) return null;
    const parsed = buildCandidateResume(preset.text, preset.label);
    return { parsed, ...computeReadiness(parsed, jobs) };
  }, [preset, jobs]);

  // Active evaluation including any visitor-toggled what-if skills
  const active = useMemo(() => {
    if (!baseline) return null;
    if (addedSkills.length === 0) return baseline;
    const mergedSkills = Array.from(new Set([...baseline.parsed.skills, ...addedSkills]));
    const augmented: CandidateResume = {
      ...baseline.parsed,
      skills: mergedSkills,
    };
    return { parsed: augmented, ...computeReadiness(augmented, jobs) };
  }, [baseline, addedSkills, jobs]);

  if (!baseline || !active) return null;

  const toggleableSkills = baseline.report.topMissingSkills.slice(0, 3).map((g) => g.skill);
  const readinessDelta = active.readiness - baseline.readiness;
  const strongDelta = active.report.strongFitCount - baseline.report.strongFitCount;
  const topMatches = active.report.matches.slice(0, 3);

  const handleSelectProfile = (idx: number) => {
    setSelectedIdx(idx);
    setAddedSkills([]);
  };

  const handleToggleSkill = (skill: string) => {
    setAddedSkills((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill],
    );
  };

  return (
    <section
      id="examples"
      className="scroll-mt-20 max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-24 pb-20 sm:pt-32 sm:pb-28"
      aria-label="Live interactive match preview"
    >
      {/* Clean editorial section header — zero eyebrow kicker */}
      <div className="max-w-2xl space-y-3 mb-10 sm:mb-12">
        <h2
          className="font-editorial text-[clamp(26px,3vw,40px)] font-bold leading-[1.1] tracking-[-0.03em] text-balance"
          style={{ color: 'var(--text-primary)' }}
        >
          See your real standing in two seconds.
        </h2>
        <p className="text-sm sm:text-base leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Switch profiles or toggle a missing skill below. Every match score, company rank, and demand bar
          recalculates live in your tab against today&apos;s {jobs.length.toLocaleString()} open roles.
        </p>
      </div>

      {/* Single unified app-frame — crisp hairline dividers, zero nested floating boxes */}
      <div
        className="rounded-2xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-default)',
          boxShadow: '0 20px 50px -24px rgba(15, 23, 42, 0.14)',
        }}
      >
        {/* App-frame top control bar: Profile Switcher + Live What-If Skill Toggles */}
        <div
          className="px-4 py-3.5 sm:px-6 border-b flex flex-col lg:flex-row lg:items-center justify-between gap-3.5"
          style={{
            backgroundColor: 'var(--bg-recessed)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {/* Segmented profile switcher */}
          <div
            role="tablist"
            aria-label="Sample candidate profiles"
            className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border self-start"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {SAMPLE_RESUMES.map((sample, idx) => {
              const isSelected = idx === selectedIdx;
              return (
                <button
                  key={sample.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleSelectProfile(idx)}
                  className="relative px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
                  style={{
                    color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="live-stage-profile-pill"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 460, damping: 34 }
                      }
                      className="absolute inset-0 rounded-lg border"
                      style={{
                        backgroundColor: 'var(--bg-recessed)',
                        borderColor: 'var(--border-default)',
                      }}
                    />
                  )}
                  <span className="relative z-10">{sample.label}</span>
                </button>
              );
            })}
          </div>

          {/* Interactive what-if skill toggles */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium mr-0.5" style={{ color: 'var(--text-muted)' }}>
              Test adding a skill:
            </span>
            {toggleableSkills.map((skill) => {
              const activeChip = addedSkills.includes(skill);
              return (
                <button
                  key={skill}
                  type="button"
                  onClick={() => handleToggleSkill(skill)}
                  aria-pressed={activeChip}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-mono-data text-[11.5px] font-medium transition-all active:scale-[0.97]"
                  style={
                    activeChip
                      ? {
                          backgroundColor: 'var(--accent)',
                          borderColor: 'var(--accent)',
                          color: '#FFFFFF',
                        }
                      : {
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-default)',
                          color: 'var(--text-primary)',
                        }
                  }
                >
                  {activeChip ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                  <span>{skill}</span>
                </button>
              );
            })}
            {addedSkills.length > 0 && (
              <button
                type="button"
                onClick={() => setAddedSkills([])}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium hover:underline"
                style={{ color: 'var(--text-muted)' }}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* App-frame main workspace: 12-col hairline-divided split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-subtle)]">
          {/* LEFT 7 COLS: Ranked Live Matches */}
          <div className="lg:col-span-7 flex flex-col justify-between">
            <div>
              <div
                className="px-5 py-3.5 sm:px-6 border-b flex items-center justify-between gap-3"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Top ranked startup matches
                </span>
                <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {active.report.strongFitCount.toLocaleString()} strong · {active.report.goodFitCount.toLocaleString()} good
                  {strongDelta > 0 && (
                    <span className="ml-1.5 font-semibold" style={{ color: 'var(--ok-fg)' }}>
                      (+{strongDelta} strong)
                    </span>
                  )}
                </span>
              </div>

              <div className="divide-y divide-[var(--border-subtle)]">
                {topMatches.map((match, idx) => (
                  <button
                    key={`${match.job.id}-${idx}`}
                    type="button"
                    onClick={() => onFilterCompany?.(match.job.company)}
                    className="w-full text-left px-5 py-4 sm:px-6 transition-colors hover:bg-[var(--bg-hover)] flex items-start justify-between gap-4 group"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="font-editorial text-sm sm:text-[15px] font-bold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {match.job.company}
                        </span>
                        <span style={{ color: 'var(--border-strong)' }}>·</span>
                        <span
                          className="text-xs sm:text-sm font-medium truncate"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {match.job.title}
                        </span>
                      </div>

                      <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                        {match.reasonLine}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {match.matchedSkills.slice(0, 4).map((sk) => (
                          <span
                            key={sk}
                            className="font-mono-data text-[10.5px] px-1.5 py-0.5 rounded-[4px]"
                            style={{
                              backgroundColor: 'var(--ok-bg)',
                              color: 'var(--ok-fg)',
                            }}
                          >
                            {sk}
                          </span>
                        ))}
                        {match.missingSkills.slice(0, 2).map((sk) => (
                          <span
                            key={sk}
                            className="font-mono-data text-[10.5px] px-1.5 py-0.5 rounded-[4px]"
                            style={{
                              backgroundColor: 'var(--bg-recessed)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            Missing: {sk}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="shrink-0 flex flex-col items-end gap-1">
                      <span
                        className="font-mono-data text-base sm:text-lg font-bold tabular-nums"
                        style={{ color: match.score >= 70 ? 'var(--ok-fg)' : 'var(--text-primary)' }}
                      >
                        {match.score}%
                      </span>
                      <span
                        className="text-[11px] font-medium inline-flex items-center gap-0.5 opacity-70 group-hover:opacity-100 transition-opacity"
                        style={{ color: 'var(--accent-text)' }}
                      >
                        <span>Filter</span>
                        <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Bottom bar inside left pane */}
            <div
              className="px-5 py-3.5 sm:px-6 border-t flex flex-wrap items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--bg-recessed)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Stack parsed: <strong style={{ color: 'var(--text-primary)' }}>{active.parsed.skills.length} skills</strong>
                {' · '}
                {preset.subtitle}
              </span>
              <TactileButton
                size="sm"
                flashSuccessMs={360}
                successLabel="Opening…"
                onClick={() => {
                  window.setTimeout(() => onLoadFullSample(active.parsed), 180);
                }}
              >
                <span>Open full report</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </TactileButton>
            </div>
          </div>

          {/* RIGHT 5 COLS: Live Readiness + Ranked Missing Skill Demand */}
          <div className="lg:col-span-5 p-5 sm:p-6 flex flex-col justify-between gap-6">
            {/* Clean inline metrics strip — no nested cards */}
            <div
              className="pb-5 border-b flex items-end justify-between gap-4"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                  Market readiness
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span
                    className="font-mono-data text-4xl font-bold tracking-tight tabular-nums"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {active.readiness}
                  </span>
                  <span className="font-mono-data text-sm" style={{ color: 'var(--text-muted)' }}>
                    /100
                  </span>
                  {readinessDelta > 0 && (
                    <span
                      className="font-mono-data text-xs font-semibold px-1.5 py-0.5 rounded-[4px]"
                      style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--ok-fg)' }}
                    >
                      +{readinessDelta} pts
                    </span>
                  )}
                </div>
              </div>

              <div className="text-right">
                <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                  Relevant pool
                </div>
                <div
                  className="font-mono-data text-xl font-bold tabular-nums mt-1"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {active.report.relevantPoolCount.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Ranked Missing Skills Demand Bars */}
            <div className="space-y-4 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Highest-leverage missing skills
                </span>
                <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Live ATS demand
                </span>
              </div>

              <div className="space-y-3.5">
                {active.report.topMissingSkills.slice(0, 4).map((gap, idx) => (
                  <div key={gap.skill} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-mono-data font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {gap.skill}
                      </span>
                      <span className="font-mono-data text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {gap.demandPct}% · {gap.demandCount.toLocaleString()} roles
                      </span>
                    </div>
                    <div
                      className="w-full h-2 rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--bg-recessed)' }}
                    >
                      <motion.div
                        layout
                        initial={prefersReducedMotion ? false : { width: 0 }}
                        animate={{ width: `${Math.max(8, Math.min(100, gap.demandPct))}%` }}
                        transition={
                          prefersReducedMotion
                            ? { duration: 0 }
                            : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }
                        }
                        className="h-full rounded-full"
                        style={{
                          backgroundColor: idx === 0 ? 'var(--accent)' : 'var(--text-primary)',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Transparent scoring formula line */}
            <div
              className="pt-4 border-t font-mono-data text-[11px] leading-relaxed"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
            >
              Formula: 72 pts skill overlap + 18 pts role match + 8 pts stack depth. Zero black-box weights.
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
