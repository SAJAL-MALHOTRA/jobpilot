import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import { ArrowRight, Check, Copy, FileText, GitCompare, Mail, Sparkles } from 'lucide-react';
import type { CandidateResume, RealJob } from '../types';
import { buildCandidateResume } from '../lib/resumeDetector';
import { SAMPLE_RESUMES, scoreJobAgainstResume } from '../lib/realityCheck';
import { isCleanRoleTitle } from '../lib/feedHygiene';
import { TactileButton } from './ui';

interface LiveProductStageProps {
  jobs: RealJob[];
  onLoadFullSample: (candidate: CandidateResume) => void;
  onFilterCompany?: (company: string) => void;
  onOpenTailorForJob?: (jobId: string) => void;
}

type ArtifactTab = 'fit' | 'diff' | 'pitch';

const EXCLUDED_SHOWCASE_LEVEL_RE =
  /\b(intern|internship|co-op|student|trainee|staff|principal|director|manager|vp)\b/i;

const SPECIALIST_TITLE_TOKENS: { re: RegExp; skillKeys: string[] }[] = [
  { re: /\brust\b/i, skillKeys: ['rust'] },
  { re: /\b(?:go|golang)\b/i, skillKeys: ['go'] },
  { re: /\b(?:ios|swift)\b/i, skillKeys: ['swift'] },
  { re: /\b(?:android|kotlin)\b/i, skillKeys: ['kotlin'] },
  { re: /\bc\+\+/i, skillKeys: ['c++'] },
  { re: /\b(?:embedded|systems)\b/i, skillKeys: ['distributed systems', 'c++', 'rust'] },
  { re: /\b(?:ml|ai)\b(?!-first\b)/i, skillKeys: ['llm / ai', 'machine learning', 'pytorch', 'tensorflow'] },
  { re: /\b(?:devops|sre)\b/i, skillKeys: ['kubernetes', 'terraform', 'docker'] },
  { re: /\bsecurity\b/i, skillKeys: ['security'] },
  { re: /\bsalesforce\b/i, skillKeys: ['salesforce'] },
  { re: /\b(?:qa|testing|test)\b/i, skillKeys: ['playwright'] },
];

function hasTitleSkillMismatch(
  title: string,
  candidateSkillsLower: Set<string>,
  missingSkills: string[],
): boolean {
  const titleLower = title.toLowerCase();
  for (const sk of missingSkills) {
    const tokens = sk
      .toLowerCase()
      .split(/\s*\/\s*/)
      .filter((t) => t.length >= 2);
    for (const tok of tokens) {
      const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundaryEnd = /\w$/.test(tok) ? '\\b' : '(?!\\w)';
      if (new RegExp(`\\b${escaped}${boundaryEnd}`, 'i').test(titleLower)) {
        return true;
      }
    }
  }
  for (const { re, skillKeys } of SPECIALIST_TITLE_TOKENS) {
    if (re.test(title) && !skillKeys.some((k) => candidateSkillsLower.has(k))) {
      return true;
    }
  }
  return false;
}

const FEATURED_COMPANIES = [
  'Vercel',
  'Stripe',
  'Notion',
  'Supabase',
  'Cloudflare',
  'Figma',
  'Databricks',
  'Anthropic',
  'ClickHouse',
  'Ramp',
  'Replit',
  'Linear',
];

const RESUME_EXCERPT = {
  name: 'Rohan Kulkarni',
  headline: 'Full-Stack Engineer · Bengaluru / Remote',
  skills: ['TypeScript', 'React', 'Next.js', 'Node.js', 'PostgreSQL', 'Redis', 'GraphQL'],
  originalBullet:
    'Worked on web dashboard and helped optimize backend database queries for finance users.',
  rewrittenBullet:
    'Cut p95 invoice dashboard latency 58% across 14,000 finance teams by indexing PostgreSQL queries and adding Redis caching in TypeScript and Node.js.',
  proofHighlight: '58% p95 latency drop across 14,000 teams · $4.2M monthly Stripe webhook pipeline',
};

/**
 * Zero-score Product Output Showcase (#examples).
 * Demonstrates the three concrete artifacts JobPilot produces for any live startup role:
 * 1) Exact skill fit (matched vs. missing — no arbitrary percentages)
 * 2) Fact-locked resume bullet diff (red/green code-review style)
 * 3) Concise direct outreach note grounded in real shipped work
 */
export const LiveProductStage: React.FC<LiveProductStageProps> = ({
  jobs,
  onLoadFullSample,
  onFilterCompany,
  onOpenTailorForJob,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [activeTab, setActiveTab] = useState<ArtifactTab>('pitch');
  const [copiedPitch, setCopiedPitch] = useState(false);
  const tabRefs = useRef<Partial<Record<ArtifactTab, HTMLButtonElement | null>>>({});

  const sampleCandidate = useMemo(() => {
    const preset = SAMPLE_RESUMES[0];
    return buildCandidateResume(preset.text, preset.label);
  }, []);

  // Pick one real startup role from public/jobs.json that genuinely matches the sample Full-Stack CV
  const featuredMatch = useMemo(() => {
    if (jobs.length === 0) return null;

    const preferredSet = new Set(FEATURED_COMPANIES.map((c) => c.toLowerCase()));
    const candidateSkillsLower = new Set(sampleCandidate.skills.map((s) => s.toLowerCase()));
    const primaryRoleTitleRe = /\b(?:full[\s-]?stack|front[\s-]?end|product\s+engineer)\b/i;
    const isCleanCompany = (c: string) => c.length > 0 && c.length <= 28 && !/[*:]|\bis hiring\b/i.test(c);

    let bestMatch = null as ReturnType<typeof scoreJobAgainstResume> | null;
    let bestRank = -1;

    const rankCandidate = (scored: ReturnType<typeof scoreJobAgainstResume>): number => {
      const { job, tier, score, matchedSkills, missingSkills } = scored;
      const hasGap = missingSkills.length >= 1;
      const hasRichGap = missingSkills.length >= 1 && missingSkills.length <= 5;
      const singleRoleClean = !job.title.includes(',');
      return (
        (job.contactEmail ? 900 : 0) +
        (hasGap ? 350 : 0) +
        (tier === 'strong' ? 500 : tier === 'good' ? 300 : 0) +
        (matchedSkills.length >= 2 ? 200 : 0) +
        (primaryRoleTitleRe.test(job.title) ? 80 : 0) +
        (singleRoleClean ? 20 : 0) +
        (preferredSet.has(job.company.toLowerCase()) ? 15 : 0) +
        (hasRichGap ? 25 : 0) +
        score
      );
    };

    for (const job of jobs) {
      if (!job.indiaFriendly) continue;
      if (!job.skills || job.skills.length < 3) continue;
      if (!isCleanCompany(job.company)) continue;
      if (!isCleanRoleTitle(job.title)) continue;
      if (EXCLUDED_SHOWCASE_LEVEL_RE.test(job.title)) continue;

      const scored = scoreJobAgainstResume(job, sampleCandidate, job.skills);
      if (!scored.roleMatched) continue;
      if (scored.matchedSkills.length < 2) continue;
      if (hasTitleSkillMismatch(job.title, candidateSkillsLower, scored.missingSkills)) continue;

      const rank = rankCandidate(scored);
      if (rank > bestRank) {
        bestRank = rank;
        bestMatch = scored;
      }
    }

    if (bestMatch) return bestMatch;

    // Fallback: relax skill count to >= 2 while still preferring indiaFriendly + enforcing roleMatched & no title mismatch
    for (const job of jobs) {
      if (!isCleanCompany(job.company) || !isCleanRoleTitle(job.title)) continue;
      if (EXCLUDED_SHOWCASE_LEVEL_RE.test(job.title)) continue;
      const scored = scoreJobAgainstResume(job, sampleCandidate, job.skills);
      if (!scored.roleMatched) continue;
      if (hasTitleSkillMismatch(job.title, candidateSkillsLower, scored.missingSkills)) continue;
      const rank = rankCandidate(scored) + (job.indiaFriendly ? 500 : 0);
      if (rank > bestRank) {
        bestRank = rank;
        bestMatch = scored;
      }
    }

    if (bestMatch) return bestMatch;

    const firstClean =
      jobs.find((j) => j.indiaFriendly && isCleanRoleTitle(j.title) && (j.skills?.length ?? 0) >= 2) ??
      jobs.find((j) => isCleanRoleTitle(j.title) && (j.skills?.length ?? 0) >= 2) ??
      jobs[0];
    return firstClean ? scoreJobAgainstResume(firstClean, sampleCandidate, firstClean.skills) : null;
  }, [jobs, sampleCandidate]);

  if (!featuredMatch) return null;

  const { job, matchedSkills, missingSkills } = featuredMatch;
  const pitchEmail = job.contactEmail || `Hiring Manager (${job.company} · via LinkedIn / Careers)`;
  const pitchSubject = `${job.title} — ${matchedSkills.slice(0, 2).join(' & ')} latency work`;
  const pitchBody = [
    `Hi ${job.company} team,`,
    '',
    `Saw you're hiring for ${job.title}. Over the past 3 years I built a ${matchedSkills.slice(0, 3).join(', ')} reconciliation workspace used by 14,000 teams and cut p95 query latency by 58%.`,
    '',
    missingSkills.length > 0
      ? `I noticed ${missingSkills[0]} on the posting — happy to share a quick repo walkthrough alongside my resume if helpful.`
      : `Happy to send a 2-minute walkthrough of the architecture alongside my resume if helpful.`,
    '',
    `Best,\nRohan`,
  ].join('\n');

  const handleCopyPitch = async () => {
    try {
      await navigator.clipboard.writeText(`Subject: ${pitchSubject}\n\n${pitchBody}`);
      setCopiedPitch(true);
      window.setTimeout(() => setCopiedPitch(false), 2000);
    } catch {
      toast.error('Clipboard unavailable in this browser');
    }
  };

  const tabs: { id: ArtifactTab; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'pitch', label: 'Cold Pitch', icon: Mail },
    { id: 'diff', label: 'Bullet Diff', icon: GitCompare },
    { id: 'fit', label: 'Skill Fit', icon: Sparkles },
  ];

  const matchedLower = new Set(matchedSkills.map((s) => s.toLowerCase()));

  return (
    <section
      id="examples"
      className="scroll-mt-20 max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-24 pb-20 sm:pt-32 sm:pb-28"
      aria-label="Example output artifacts from JobPilot"
    >
      {/* Sharp, outcome-driven section header */}
      <div className="max-w-2xl space-y-3 mb-10 sm:mb-12">
        <h2
          className="font-editorial text-[clamp(26px,3vw,40px)] font-bold leading-[1.1] tracking-[-0.03em] text-balance"
          style={{ color: 'var(--text-primary)' }}
        >
          Skip the portal. Reach the team directly.
        </h2>
        <p className="text-sm sm:text-base leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Turn your resume into a sharp hiring-manager note, a tailored bullet rewrite, and an exact skill
          check for any open startup role — ready in seconds.
        </p>
      </div>

      {/* Unified zero-score product artifact frame */}
      <div
        className="rounded-2xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-default)',
          boxShadow: '0 20px 50px -24px rgba(15, 23, 42, 0.14)',
        }}
      >
        {/* Top bar: Live ATS role context + 3 Artifact Mode Tabs */}
        <div
          className="px-4 py-3.5 sm:px-6 border-b flex flex-col md:flex-row md:items-center justify-between gap-3.5"
          style={{
            backgroundColor: 'var(--bg-recessed)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: 'var(--ok-fg)' }} />
            <span className="font-editorial text-sm font-bold shrink-0" style={{ color: 'var(--text-primary)' }}>
              {job.company}
            </span>
            <span style={{ color: 'var(--border-strong)' }}>/</span>
            <span className="text-xs sm:text-sm truncate" style={{ color: 'var(--text-secondary)' }}>
              {job.title}
            </span>
          </div>

          <div
            role="tablist"
            aria-label="Output artifact views"
            className="inline-flex items-center gap-1 p-1 rounded-xl border self-start md:self-auto"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {tabs.map((tab, idx) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  id={`artifact-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls="artifact-tabpanel"
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(e) => {
                    let nextIdx: number | null = null;
                    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
                    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
                    else if (e.key === 'Home') nextIdx = 0;
                    else if (e.key === 'End') nextIdx = tabs.length - 1;
                    if (nextIdx !== null) {
                      e.preventDefault();
                      const nextId = tabs[nextIdx].id;
                      setActiveTab(nextId);
                      tabRefs.current[nextId]?.focus();
                    }
                  }}
                  className="relative inline-flex items-center gap-1.5 px-3 py-1.5 min-h-11 sm:min-h-8 rounded-lg text-xs font-medium transition-colors"
                  style={{
                    color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="artifact-tab-pill"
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
                  <Icon className="relative z-10 w-3.5 h-3.5" />
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Asymmetric 12-col hairline-divided artifact workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* LEFT 5 COLS on desktop, SECOND on mobile so tab switches update visible output right below tabs */}
          <div className="order-2 lg:order-1 lg:col-span-5 p-5 sm:p-7 flex flex-col justify-between gap-6 border-t lg:border-t-0 lg:border-r border-[var(--border-subtle)]">
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  <FileText className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                  <span>Source CV excerpt</span>
                </span>
                <span className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
                  Parsed locally
                </span>
              </div>

              <div className="space-y-1">
                <div className="font-editorial text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                  {RESUME_EXCERPT.name}
                </div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {RESUME_EXCERPT.headline}
                </div>
              </div>

              {/* Highlighted resume bullet responding contextually to the active right-hand tab */}
              <div className="space-y-2.5 text-xs sm:text-[13px] leading-relaxed">
                <div
                  className="border-l-2 px-3.5 py-2.5 transition-colors"
                  style={
                    activeTab === 'diff'
                      ? {
                          backgroundColor: 'var(--warn-bg)',
                          borderColor: 'var(--warn-fg)',
                          color: 'var(--text-primary)',
                        }
                      : {
                          backgroundColor: 'var(--bg-recessed)',
                          borderColor: 'var(--border-default)',
                          color: 'var(--text-secondary)',
                        }
                  }
                >
                  &ldquo;{RESUME_EXCERPT.originalBullet}&rdquo;
                </div>
                <div
                  className="border-l-2 px-3.5 py-2.5 transition-colors"
                  style={
                    activeTab === 'pitch'
                      ? {
                          backgroundColor: 'var(--accent-soft)',
                          borderColor: 'var(--accent)',
                          color: 'var(--text-primary)',
                        }
                      : {
                          backgroundColor: 'var(--bg-recessed)',
                          borderColor: 'var(--border-default)',
                          color: 'var(--text-secondary)',
                        }
                  }
                >
                  Verified metrics: {RESUME_EXCERPT.proofHighlight}
                </div>
              </div>

              {/* Extracted stack tags — matched tags illuminate cleanly on Skill Fit */}
              <div className="space-y-2">
                <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                  Extracted stack
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {RESUME_EXCERPT.skills.map((skill) => {
                    const isMatched = activeTab === 'fit' && matchedLower.has(skill.toLowerCase());
                    return (
                      <span
                        key={skill}
                        className="font-mono-data text-xs px-2 py-0.5 rounded-[5px] border transition-colors"
                        style={
                          isMatched
                            ? {
                                backgroundColor: 'var(--ok-bg)',
                                borderColor: 'var(--ok-border)',
                                color: 'var(--ok-fg)',
                              }
                            : {
                                backgroundColor: 'var(--bg-recessed)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }
                        }
                      >
                        {skill}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-4 border-t flex items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Want to test this sample live?
              </span>
              <button
                type="button"
                onClick={() => onLoadFullSample(sampleCandidate)}
                className="inline-flex items-center gap-1 min-h-11 sm:min-h-0 text-xs font-semibold hover:underline underline-offset-4"
                style={{ color: 'var(--accent-text)' }}
              >
                <span>Run sample CV</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* RIGHT 7 COLS on desktop, FIRST on mobile right below the tablist */}
          <div
            id="artifact-tabpanel"
            role="tabpanel"
            aria-labelledby={`artifact-tab-${activeTab}`}
            className="order-1 lg:order-2 lg:col-span-7 p-5 sm:p-7 flex flex-col justify-between"
          >
            <AnimatePresence mode="wait">
              {activeTab === 'fit' && (
                <motion.div
                  key="fit"
                  initial={prefersReducedMotion ? false : { opacity: 0, filter: 'blur(4px)', y: 4 }}
                  animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, filter: 'blur(4px)', y: -4 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-6 flex-1 flex flex-col justify-between"
                >
                  <div className="space-y-5">
                    <div className="space-y-1">
                      <h3 className="font-editorial text-lg sm:text-xl font-bold tracking-[-0.02em]" style={{ color: 'var(--text-primary)' }}>
                        Exact skill overlap for {job.company}
                      </h3>
                      <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                        {job.location || 'Remote'} · Pulled directly from {job.company}&apos;s{' '}
                        {job.sourceType === 'hn' ? 'HN hiring post' : 'public ATS posting'}.
                      </p>
                    </div>

                    <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                      <div className="py-4 space-y-2.5">
                        <div className="text-xs font-semibold" style={{ color: 'var(--ok-fg)' }}>
                          Already on your CV
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {matchedSkills.map((sk) => (
                            <span
                              key={sk}
                              className="inline-flex items-center gap-1 font-mono-data text-xs px-2.5 py-1 rounded-md border"
                              style={{
                                backgroundColor: 'var(--ok-bg)',
                                borderColor: 'var(--ok-border)',
                                color: 'var(--ok-fg)',
                              }}
                            >
                              <Check className="w-3 h-3" />
                              <span>{sk}</span>
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="py-4 space-y-2.5">
                        <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                          Asked in the role, missing from your CV
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {missingSkills.length > 0 ? (
                            missingSkills.map((sk) => (
                              <span
                                key={sk}
                                className="font-mono-data text-xs px-2.5 py-1 rounded-md border"
                                style={{
                                  backgroundColor: 'var(--warn-bg)',
                                  borderColor: 'var(--warn-border)',
                                  color: 'var(--warn-fg)',
                                }}
                              >
                                {sk}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                              Every listed requirement is already covered on this CV.
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <p className="text-xs sm:text-[13.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      <strong style={{ color: 'var(--text-primary)' }}>Takeaway:</strong>{' '}
                      Lead with your shipped {matchedSkills.slice(0, 2).join(' and ')} production metrics
                      {missingSkills.length > 0
                        ? `, and address ${missingSkills[0]} directly in your application note rather than leaving it unmentioned.`
                        : ' — your stack maps cleanly to the posting.'}
                    </p>
                  </div>

                  <div className="pt-4 border-t flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
                    <button
                      type="button"
                      onClick={() => onFilterCompany?.(job.company)}
                      className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-0 text-xs font-semibold hover:underline underline-offset-4"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>See all open roles at {job.company}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <TactileButton size="sm" onClick={() => setActiveTab('pitch')}>
                      <span>Back to cold pitch</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </TactileButton>
                  </div>
                </motion.div>
              )}

              {activeTab === 'diff' && (
                <motion.div
                  key="diff"
                  initial={prefersReducedMotion ? false : { opacity: 0, filter: 'blur(4px)', y: 4 }}
                  animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, filter: 'blur(4px)', y: -4 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-6 flex-1 flex flex-col justify-between"
                >
                  <div className="space-y-5">
                    <div className="space-y-1">
                      <h3 className="font-editorial text-lg sm:text-xl font-bold tracking-[-0.02em]" style={{ color: 'var(--text-primary)' }}>
                        Fact-locked ATS bullet tailoring &amp; rewrite
                      </h3>
                      <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                        Reorders your strongest bullets to the top and tightens vague phrasing with an X-Y-Z diff using only metrics already in your source CV.
                      </p>
                    </div>

                    {/* Code-review style red/green diff */}
                    <div
                      className="border-y overflow-hidden divide-y divide-[var(--border-subtle)] text-xs sm:text-[13.5px] leading-relaxed"
                      style={{ borderColor: 'var(--border-default)' }}
                    >
                      <div
                        className="px-4 py-3.5 flex items-start gap-3"
                        style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
                      >
                        <span className="font-mono-data font-bold select-none shrink-0">−</span>
                        <span className="line-through opacity-85">{RESUME_EXCERPT.originalBullet}</span>
                      </div>
                      <div
                        className="px-4 py-4 flex items-start gap-3"
                        style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--text-primary)' }}
                      >
                        <span className="font-mono-data font-bold select-none shrink-0" style={{ color: 'var(--ok-fg)' }}>
                          +
                        </span>
                        <span className="font-medium">{RESUME_EXCERPT.rewrittenBullet}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span className="inline-flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5" style={{ color: 'var(--ok-fg)' }} />
                        <span>Zero invented skills or inflated numbers</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5" style={{ color: 'var(--ok-fg)' }} />
                        <span>Exports as single-column ATS PDF</span>
                      </span>
                    </div>
                  </div>

                  <div className="pt-4 border-t flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
                    <button
                      type="button"
                      onClick={() => onOpenTailorForJob?.(job.id)}
                      className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-0 text-xs font-semibold hover:underline underline-offset-4"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>Open ATS Resume Tailor</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <TactileButton size="sm" onClick={() => setActiveTab('fit')}>
                      <span>Check skill fit</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </TactileButton>
                  </div>
                </motion.div>
              )}

              {activeTab === 'pitch' && (
                <motion.div
                  key="pitch"
                  initial={prefersReducedMotion ? false : { opacity: 0, filter: 'blur(4px)', y: 4 }}
                  animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, filter: 'blur(4px)', y: -4 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-6 flex-1 flex flex-col justify-between"
                >
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <h3 className="font-editorial text-lg sm:text-xl font-bold tracking-[-0.02em]" style={{ color: 'var(--text-primary)' }}>
                        Direct outreach draft
                      </h3>
                      <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                        Short enough for a hiring manager to read in ten seconds, anchored in real work.
                      </p>
                    </div>

                    <div
                      className="border-y overflow-hidden"
                      style={{
                        backgroundColor: 'var(--bg-recessed)',
                        borderColor: 'var(--border-default)',
                      }}
                    >
                      <div
                        className="px-4 py-2.5 border-b font-mono-data text-xs space-y-1"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                      >
                        <div>
                          To: <span style={{ color: 'var(--text-primary)' }}>{pitchEmail}</span>
                        </div>
                        <div className="break-words">
                          Subject: <span style={{ color: 'var(--text-primary)' }}>{pitchSubject}</span>
                        </div>
                      </div>
                      <pre
                        className="px-4 py-4 font-sans text-xs sm:text-[13.5px] leading-relaxed whitespace-pre-wrap"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {pitchBody}
                      </pre>
                    </div>
                  </div>

                  <div className="pt-4 border-t flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
                    <button
                      type="button"
                      onClick={() => setActiveTab('diff')}
                      className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-0 text-xs font-semibold hover:underline underline-offset-4"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>Inspect bullet diff</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <TactileButton size="sm" onClick={handleCopyPitch}>
                      {copiedPitch ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedPitch ? 'Copied draft' : 'Copy outreach draft'}</span>
                    </TactileButton>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
};
