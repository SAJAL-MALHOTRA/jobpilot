import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { FeedStats, RealJob } from '../types';
import { extractSkillsFromText } from '../lib/resumeDetector';
import {
  ArrowRight,
  Building2,
  Check,
  Copy,
  Globe,
  MapPin,
  TrendingUp,
} from 'lucide-react';

export interface MarketIndexViewProps {
  jobs: RealJob[];
  feedStats?: FeedStats;
  fetchedAt: string;
  candidateSkills: string[];
  onFilterBySkill: (skill: string) => void;
  onFilterByCompany: (company: string) => void;
}

interface SkillDemandRow {
  skill: string;
  count: number;
  pct: number;
}

interface ActiveCompanyRow {
  company: string;
  openCount: number;
  locationLabel: string;
  sourceLabel: string;
  ycBacked: boolean;
  hasRemote: boolean;
}

const INDIA_LOCATION_RE =
  /\bindia\b|bengaluru|bangalore|mumbai|pune|hyderabad|delhi|gurugram|gurgaon|noida|chennai|kolkata/i;

function getJobSkills(job: RealJob): string[] {
  if (job.skills && job.skills.length > 0) return job.skills;
  return extractSkillsFromText(`${job.title} ${job.text}`);
}

function computeTopSkills(subset: RealJob[], limit: number): SkillDemandRow[] {
  if (subset.length === 0) return [];
  const counts = new Map<string, number>();

  for (const job of subset) {
    const uniqueForJob = new Set(getJobSkills(job));
    for (const skill of uniqueForJob) {
      counts.set(skill, (counts.get(skill) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .map(([skill, count]) => ({
      skill,
      count,
      pct: Math.round((count / subset.length) * 100),
    }))
    .sort((a, b) => b.count - a.count || a.skill.localeCompare(b.skill))
    .slice(0, limit);
}

function formatEditionDate(iso: string): string {
  if (!iso) return 'Latest update';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return 'Latest update';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed);
}

export const MarketIndexView: React.FC<MarketIndexViewProps> = ({
  jobs,
  feedStats,
  fetchedAt,
  candidateSkills,
  onFilterBySkill,
  onFilterByCompany,
}) => {
  const [copiedSummary, setCopiedSummary] = useState(false);

  const candidateSkillSet = useMemo(
    () => new Set(candidateSkills.map((s) => s.toLowerCase())),
    [candidateSkills],
  );

  const analytics = useMemo(() => {
    const indiaJobs = jobs.filter(
      (j) => j.indiaOnSite || INDIA_LOCATION_RE.test(j.location),
    );
    const globalRemoteJobs = jobs.filter((j) => j.remote && !j.indiaOnSite);

    const topSkills = computeTopSkills(jobs, 15);
    const indiaSkills = computeTopSkills(indiaJobs, 8);
    const globalRemoteSkills = computeTopSkills(globalRemoteJobs, 8);

    const companyMap = new Map<
      string,
      {
        displayName: string;
        count: number;
        locations: Set<string>;
        sources: Set<string>;
        ycBacked: boolean;
        hasRemote: boolean;
      }
    >();

    for (const job of jobs) {
      const display = job.company.trim();
      if (!display) continue;
      const key = display.toLowerCase();
      const existing = companyMap.get(key);
      const sourceTag = job.sourceType === 'ats' ? 'ATS Board' : job.sourceType === 'hn' ? 'HN Who’s Hiring' : job.source;

      if (existing) {
        existing.count += 1;
        if (job.location.trim()) existing.locations.add(job.location.trim());
        if (sourceTag) existing.sources.add(sourceTag);
        if (job.ycBacked) existing.ycBacked = true;
        if (job.remote) existing.hasRemote = true;
      } else {
        companyMap.set(key, {
          displayName: display,
          count: 1,
          locations: new Set(job.location.trim() ? [job.location.trim()] : []),
          sources: new Set(sourceTag ? [sourceTag] : []),
          ycBacked: job.ycBacked,
          hasRemote: job.remote,
        });
      }
    }

    const topCompanies: ActiveCompanyRow[] = Array.from(companyMap.values())
      .map((entry) => {
        const locList = Array.from(entry.locations);
        const locationLabel =
          locList.length === 0
            ? entry.hasRemote
              ? 'Remote'
              : 'Multiple hubs'
            : locList.length === 1
              ? locList[0]
              : `${locList[0]} +${locList.length - 1}`;
        return {
          company: entry.displayName,
          openCount: entry.count,
          locationLabel,
          sourceLabel: Array.from(entry.sources)[0] ?? 'Live board',
          ycBacked: entry.ycBacked,
          hasRemote: entry.hasRemote,
        };
      })
      .sort((a, b) => b.openCount - a.openCount || a.company.localeCompare(b.company))
      .slice(0, 12);

    const parsedFetchedMs = fetchedAt ? Date.parse(fetchedAt) : Number.NaN;
    const validRefMs = Number.isNaN(parsedFetchedMs)
      ? jobs.reduce((maxMs, j) => {
          const ts = Date.parse(j.postedAt);
          return !Number.isNaN(ts) && ts > maxMs ? ts : maxMs;
        }, 0)
      : parsedFetchedMs;
    const staleOver30Count =
      validRefMs > 0
        ? jobs.filter((j) => {
            const postedMs = Date.parse(j.postedAt);
            return !Number.isNaN(postedMs) && validRefMs - postedMs > 30 * 86_400_000;
          }).length
        : 0;

    return {
      totalRoles: jobs.length,
      uniqueCompanies: companyMap.size,
      indiaRolesCount: indiaJobs.length,
      globalRemoteCount: globalRemoteJobs.length,
      staleOver30Count,
      topSkills,
      indiaSkills,
      globalRemoteSkills,
      topCompanies,
    };
  }, [jobs, fetchedAt]);

  const formattedUpdated = formatEditionDate(fetchedAt);

  const handleCopySummary = async () => {
    const top3 = analytics.topSkills
      .slice(0, 3)
      .map((s) => `${s.skill} (${s.pct}%)`)
      .join(', ');
    const topIndia = analytics.indiaSkills[0]
      ? `${analytics.indiaSkills[0].skill} (${analytics.indiaSkills[0].pct}%)`
      : 'N/A';
    const topRemote = analytics.globalRemoteSkills[0]
      ? `${analytics.globalRemoteSkills[0].skill} (${analytics.globalRemoteSkills[0].pct}%)`
      : 'N/A';
    const topHirer = analytics.topCompanies[0]
      ? `${analytics.topCompanies[0].company} (${analytics.topCompanies[0].openCount} open roles)`
      : 'N/A';

    const summary = [
      `State of Startup Hiring (${formattedUpdated}) — n=${analytics.totalRoles} roles across ${analytics.uniqueCompanies} startups:`,
      `1. Most-requested skills overall (n=${analytics.totalRoles}): ${top3 || 'N/A'}.`,
      `2. India roles (n=${analytics.indiaRolesCount}) lead with ${topIndia}; Global Remote (n=${analytics.globalRemoteCount}) leads with ${topRemote}.`,
      `3. Most listings in feed snapshot (capped at 24–30/board): ${topHirer}.`,
      `Computed directly from public/jobs.json: https://sajal-malhotra.github.io/jobpilot/?ref=index`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      setCopiedSummary(true);
      toast.success('Hiring snapshot summary copied');
      window.setTimeout(() => setCopiedSummary(false), 2400);
    } catch {
      // Clipboard API unavailable
    }
  };

  const maxOverallPct = Math.max(1, analytics.topSkills[0]?.pct ?? 1);

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-10 sm:py-14 space-y-12 animate-paper-reveal">
      {/* Header & Summary Stats */}
      <section className="space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-3">
            <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-medium">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>
                Live market index · {analytics.totalRoles} real roles
                {feedStats ? ` · ${feedStats.atsBoardsActive} ATS boards + HN` : ''} · Updated {formattedUpdated}
              </span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight text-[var(--text-primary)] leading-[1.08]">
              State of Startup Hiring
            </h1>

            <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed max-w-2xl">
              Every percentage below is counted directly from the {analytics.totalRoles.toLocaleString()} job posts in
              the {formattedUpdated} snapshot ({analytics.staleOver30Count.toLocaleString()} posted &gt;30 days ago;
              public ATS boards are sampled at up to 24–30 roles per board). Click any skill or company to filter.
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopySummary}
            className="self-start md:self-end px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 transition-colors shrink-0"
          >
            {copiedSummary ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Index summary copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy index summary</span>
              </>
            )}
          </button>
        </div>

        {/* 4-Column Stat Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm">
            <div className="text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums leading-none">
              {analytics.totalRoles}
            </div>
            <div className="text-xs sm:text-sm text-[var(--text-muted)] mt-2 font-medium">Real roles analyzed</div>
          </div>
          <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm">
            <div className="text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums leading-none">
              {analytics.uniqueCompanies}
            </div>
            <div className="text-xs sm:text-sm text-[var(--text-muted)] mt-2 font-medium">Hiring startups</div>
          </div>
          <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm">
            <div className="text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--accent-text)] tabular-nums leading-none">
              {analytics.indiaRolesCount}
            </div>
            <div className="text-xs sm:text-sm text-[var(--text-muted)] mt-2 font-medium">India roles</div>
          </div>
          <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm">
            <div className="text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums leading-none">
              {analytics.globalRemoteCount}
            </div>
            <div className="text-xs sm:text-sm text-[var(--text-muted)] mt-2 font-medium">Global remote roles</div>
          </div>
        </div>
      </section>

      {/* Section 1: Top 15 Most-Requested Skills Right Now */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Top 15 most-requested skills right now
          </h2>
          <span className="text-xs text-[var(--text-muted)] tabular-nums">
            n = {analytics.totalRoles.toLocaleString()} roles ·{' '}
            {candidateSkills.length > 0
              ? 'Matched against your CV · click any bar to filter'
              : 'Click any skill to inspect matching roles'}
          </span>
        </div>

        {analytics.topSkills.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">No live roles loaded yet to compute skill demand.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-sm p-5 sm:p-6">
            {analytics.topSkills.map((row, idx) => {
              const hasResume = candidateSkills.length > 0;
              const onCv = candidateSkillSet.has(row.skill.toLowerCase());
              const barWidth = Math.max(6, Math.round((row.pct / maxOverallPct) * 100));

              return (
                <button
                  key={row.skill}
                  type="button"
                  onClick={() => onFilterBySkill(row.skill)}
                  className="text-left group py-2 px-2.5 -mx-2.5 space-y-2 rounded-xl hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums w-5 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-text)] truncate transition-colors">
                        {row.skill}
                      </span>
                      {hasResume && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                            onCv
                              ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)] border border-[var(--ok-border)]'
                              : 'bg-[var(--bg-recessed)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {onCv && <Check className="w-3 h-3" />}
                          <span>{onCv ? 'On your CV' : 'Missing'}</span>
                        </span>
                      )}
                    </div>

                    <span className="text-xs text-[var(--text-muted)] tabular-nums shrink-0">
                      <strong className="text-[var(--text-primary)] font-semibold">{row.pct}%</strong>{' '}
                      <span className="text-[var(--text-muted)]">({row.count})</span>
                    </span>
                  </div>

                  <div className="w-full h-2 bg-[var(--bg-recessed)] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        hasResume
                          ? onCv
                            ? 'bg-emerald-500'
                            : 'bg-amber-400'
                          : idx < 3
                            ? 'bg-[var(--accent)]'
                            : 'bg-[var(--accent-text)]'
                      }`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: India On-Site vs Global Remote Skill Demand */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            India roles vs Global Remote skill demand
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            Side-by-side top 8
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* India Column */}
          <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
                  <MapPin className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">India On-Site &amp; Hybrid</h3>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[var(--bg-recessed)] text-[var(--text-secondary)] text-xs font-medium tabular-nums">
                n = {analytics.indiaRolesCount}
              </span>
            </div>

            {analytics.indiaSkills.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No India-specific roles in the current snapshot.</p>
            ) : (
              <div className="space-y-3">
                {analytics.indiaSkills.map((row) => {
                  const onCv = candidateSkillSet.has(row.skill.toLowerCase());
                  return (
                    <button
                      key={`india-${row.skill}`}
                      type="button"
                      onClick={() => onFilterBySkill(row.skill)}
                      className="w-full text-left group space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-text)] transition-colors inline-flex items-center gap-1.5">
                          <span>{row.skill}</span>
                          {candidateSkills.length > 0 && onCv && (
                            <Check className="w-3.5 h-3.5 text-[var(--ok-fg)]" />
                          )}
                        </span>
                        <span className="text-[var(--text-muted)] tabular-nums">
                          {row.pct}% ({row.count})
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-[var(--bg-recessed)] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[var(--accent)] rounded-full"
                          style={{ width: `${Math.max(8, Math.min(100, row.pct))}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Global Remote Column */}
          <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[var(--bg-recessed)] text-[var(--text-secondary)]">
                  <Globe className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Global Remote</h3>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[var(--bg-recessed)] text-[var(--text-secondary)] text-xs font-medium tabular-nums">
                n = {analytics.globalRemoteCount}
              </span>
            </div>

            {analytics.globalRemoteSkills.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No global remote roles in the current snapshot.</p>
            ) : (
              <div className="space-y-3">
                {analytics.globalRemoteSkills.map((row) => {
                  const onCv = candidateSkillSet.has(row.skill.toLowerCase());
                  return (
                    <button
                      key={`remote-${row.skill}`}
                      type="button"
                      onClick={() => onFilterBySkill(row.skill)}
                      className="w-full text-left group space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-text)] transition-colors inline-flex items-center gap-1.5">
                          <span>{row.skill}</span>
                          {candidateSkills.length > 0 && onCv && (
                            <Check className="w-3.5 h-3.5 text-[var(--ok-fg)]" />
                          )}
                        </span>
                        <span className="text-[var(--text-muted)] tabular-nums">
                          {row.pct}% ({row.count})
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-[var(--bg-recessed)] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-sky-500 rounded-full"
                          style={{ width: `${Math.max(8, Math.min(100, row.pct))}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 3: Most Listings in Feed Snapshot (Per-Board Capped) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Most listings in current feed snapshot
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            Top 12 in feed · each public ATS board is capped at 24–30 sampled roles, not total company headcount
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {analytics.topCompanies.map((item, idx) => (
            <button
              key={item.company}
              type="button"
              onClick={() => onFilterByCompany(item.company)}
              className="text-left p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent-border)] hover:shadow-md shadow-sm transition-all group flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {item.ycBacked && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--warn-bg)] text-[var(--warn-fg)] border border-[var(--warn-border)] text-[11px] font-medium">
                        YC
                      </span>
                    )}
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-medium tabular-nums">
                      {item.openCount} {item.openCount === 1 ? 'role' : 'roles'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent-text)] shrink-0 transition-colors" />
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-text)] truncate transition-colors">
                    {item.company}
                  </h3>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                <span className="truncate">
                  {item.locationLabel} · {item.sourceLabel}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--accent-text)] group-hover:translate-x-0.5 shrink-0 transition-all" />
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
