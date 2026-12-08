import React, { useMemo, useState } from 'react';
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
  if (!iso) return 'Latest Edition';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return 'Latest Edition';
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

    return {
      totalRoles: jobs.length,
      uniqueCompanies: companyMap.size,
      indiaRolesCount: indiaJobs.length,
      globalRemoteCount: globalRemoteJobs.length,
      topSkills,
      indiaSkills,
      globalRemoteSkills,
      topCompanies,
    };
  }, [jobs]);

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
      `State of Startup Hiring (${formattedUpdated}) — ${analytics.totalRoles} live roles across ${analytics.uniqueCompanies} startups:`,
      `1. Most-requested skills overall: ${top3 || 'N/A'}.`,
      `2. India roles (${analytics.indiaRolesCount}) lead with ${topIndia}; Global Remote (${analytics.globalRemoteCount}) leads with ${topRemote}.`,
      `3. Most actively hiring startup right now: ${topHirer}.`,
      `Live verifiable index (no black-box estimates): https://sajal-malhotra.github.io/jobpilot/?ref=index`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2400);
    } catch {
      // Clipboard API unavailable
    }
  };

  const maxOverallPct = Math.max(1, analytics.topSkills[0]?.pct ?? 1);

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-10 animate-paper-reveal">
      {/* Broadsheet Masthead */}
      <section className="space-y-6">
        <div className="editorial-double-rule" />

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div className="space-y-2.5">
            <div className="inline-flex flex-wrap items-center gap-2 text-[11px] font-mono-data uppercase tracking-widest text-[#0F5132] font-semibold">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>
                Live Market Index · {analytics.totalRoles} real roles
                {feedStats ? ` · ${feedStats.atsBoardsActive} ATS boards + HN` : ''} · Updated {formattedUpdated}
              </span>
            </div>

            <h1 className="font-editorial text-4xl sm:text-5xl md:text-[56px] text-[#141413] leading-[1.04] tracking-[-0.015em]">
              State of Startup Hiring
            </h1>

            <p className="text-sm sm:text-[15px] text-[#57534E] leading-relaxed max-w-2xl">
              Every percentage below is counted directly from live startup engineering job posts — zero surveys, zero
              estimates. Click any skill or company to jump straight into the matching roles.
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopySummary}
            className="self-start md:self-end px-4 py-2 rounded bg-[#141413] text-[#F7F5F0] hover:bg-[#292524] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
          >
            {copiedSummary ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#86EFAC]" />
                <span>Index summary copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Index Summary</span>
              </>
            )}
          </button>
        </div>

        {/* 4-Column Stat Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 border-y border-[#E2DDD3] divide-y sm:divide-y-0 sm:divide-x divide-[#E2DDD3] bg-[#FDFBF7]">
          <div className="p-4 sm:p-5">
            <div className="font-editorial text-4xl text-[#141413] leading-none">
              {analytics.totalRoles}
            </div>
            <div className="text-xs text-[#57534E] mt-1.5 font-medium">Real roles analyzed</div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="font-editorial text-4xl text-[#141413] leading-none">
              {analytics.uniqueCompanies}
            </div>
            <div className="text-xs text-[#57534E] mt-1.5 font-medium">Hiring startups</div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="font-editorial text-4xl text-[#0F5132] leading-none">
              {analytics.indiaRolesCount}
            </div>
            <div className="text-xs text-[#57534E] mt-1.5 font-medium">India roles</div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="font-editorial text-4xl text-[#141413] leading-none">
              {analytics.globalRemoteCount}
            </div>
            <div className="text-xs text-[#57534E] mt-1.5 font-medium">Global remote roles</div>
          </div>
        </div>
      </section>

      {/* Section 1: Top 15 Most-Requested Skills Right Now */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#141413] pb-2">
          <h2 className="font-editorial text-2xl sm:text-3xl text-[#141413]">
            Top 15 most-requested skills right now
          </h2>
          <span className="text-[11px] font-mono-data text-[#78716C] uppercase">
            {candidateSkills.length > 0
              ? 'Matched against your CV · click any bar to filter'
              : 'Click any skill to inspect matching roles'}
          </span>
        </div>

        {analytics.topSkills.length === 0 ? (
          <p className="text-xs text-[#57534E]">No live roles loaded yet to compute skill demand.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3 bg-[#FDFBF7] border border-[#E2DDD3] rounded p-4 sm:p-6">
            {analytics.topSkills.map((row, idx) => {
              const hasResume = candidateSkills.length > 0;
              const onCv = candidateSkillSet.has(row.skill.toLowerCase());
              const barWidth = Math.max(6, Math.round((row.pct / maxOverallPct) * 100));

              return (
                <button
                  key={row.skill}
                  type="button"
                  onClick={() => onFilterBySkill(row.skill)}
                  className="text-left group py-1.5 space-y-1.5 rounded hover:bg-[#EFECE5]/60 px-2 -mx-2 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono-data text-[11px] text-[#78716C] w-5 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="text-sm font-semibold text-[#141413] group-hover:text-[#0F5132] truncate transition-colors">
                        {row.skill}
                      </span>
                      {hasResume && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono-data font-medium shrink-0 ${
                            onCv
                              ? 'bg-[#E8F3EC] text-[#0F5132]'
                              : 'bg-[#FEF3EC] text-[#9A3412]'
                          }`}
                        >
                          {onCv ? '✓ on your CV' : 'missing'}
                        </span>
                      )}
                    </div>

                    <span className="font-mono-data text-xs text-[#57534E] shrink-0">
                      <strong className="text-[#141413] font-semibold">{row.pct}%</strong>{' '}
                      <span className="text-[#78716C]">({row.count})</span>
                    </span>
                  </div>

                  <div className="w-full h-2 bg-[#E8E3D8] rounded-xs overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 ${
                        hasResume
                          ? onCv
                            ? 'bg-[#0F5132]'
                            : 'bg-[#9A3412]/80'
                          : idx < 3
                            ? 'bg-[#141413]'
                            : 'bg-[#57534E]'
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
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#141413] pb-2">
          <h2 className="font-editorial text-2xl sm:text-3xl text-[#141413]">
            India roles vs Global Remote skill demand
          </h2>
          <span className="text-[11px] font-mono-data text-[#78716C] uppercase">
            Side-by-side top 8
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* India Column */}
          <div className="rounded bg-[#FDFBF7] border border-[#E2DDD3] p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2DDD3] pb-3">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#0F5132]" />
                <h3 className="text-sm font-semibold text-[#141413]">India On-Site & Hybrid</h3>
              </div>
              <span className="text-[11px] font-mono-data text-[#57534E]">
                {analytics.indiaRolesCount} roles
              </span>
            </div>

            {analytics.indiaSkills.length === 0 ? (
              <p className="text-xs text-[#78716C]">No India-specific roles in the current snapshot.</p>
            ) : (
              <div className="space-y-2.5">
                {analytics.indiaSkills.map((row) => {
                  const onCv = candidateSkillSet.has(row.skill.toLowerCase());
                  return (
                    <button
                      key={`india-${row.skill}`}
                      type="button"
                      onClick={() => onFilterBySkill(row.skill)}
                      className="w-full text-left group space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#141413] group-hover:text-[#0F5132] transition-colors">
                          {row.skill}
                          {candidateSkills.length > 0 && onCv && (
                            <span className="ml-1.5 text-[10px] font-mono-data text-[#0F5132]">✓</span>
                          )}
                        </span>
                        <span className="font-mono-data text-[#57534E]">
                          {row.pct}% ({row.count})
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-[#E8E3D8] rounded-xs overflow-hidden">
                        <div
                          className="h-full bg-[#0F5132]"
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
          <div className="rounded bg-[#FDFBF7] border border-[#E2DDD3] p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2DDD3] pb-3">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#141413]" />
                <h3 className="text-sm font-semibold text-[#141413]">Global Remote</h3>
              </div>
              <span className="text-[11px] font-mono-data text-[#57534E]">
                {analytics.globalRemoteCount} roles
              </span>
            </div>

            {analytics.globalRemoteSkills.length === 0 ? (
              <p className="text-xs text-[#78716C]">No global remote roles in the current snapshot.</p>
            ) : (
              <div className="space-y-2.5">
                {analytics.globalRemoteSkills.map((row) => {
                  const onCv = candidateSkillSet.has(row.skill.toLowerCase());
                  return (
                    <button
                      key={`remote-${row.skill}`}
                      type="button"
                      onClick={() => onFilterBySkill(row.skill)}
                      className="w-full text-left group space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#141413] group-hover:text-[#0F5132] transition-colors">
                          {row.skill}
                          {candidateSkills.length > 0 && onCv && (
                            <span className="ml-1.5 text-[10px] font-mono-data text-[#0F5132]">✓</span>
                          )}
                        </span>
                        <span className="font-mono-data text-[#57534E]">
                          {row.pct}% ({row.count})
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-[#E8E3D8] rounded-xs overflow-hidden">
                        <div
                          className="h-full bg-[#141413]"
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

      {/* Section 3: Most Actively Hiring Startups Today */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#141413] pb-2">
          <h2 className="font-editorial text-2xl sm:text-3xl text-[#141413]">
            Most actively hiring startups today
          </h2>
          <span className="text-[11px] font-mono-data text-[#78716C] uppercase">
            Top 12 by live engineering openings
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {analytics.topCompanies.map((item, idx) => (
            <button
              key={item.company}
              type="button"
              onClick={() => onFilterByCompany(item.company)}
              className="text-left p-4 rounded bg-[#FDFBF7] border border-[#E2DDD3] hover:border-[#141413] hover:bg-white transition-all group flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-data text-[11px] text-[#78716C]">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {item.ycBacked && (
                      <span className="px-1.5 py-0.5 rounded bg-[#FEF3EC] text-[#9A3412] text-[10px] font-mono-data font-semibold">
                        YC
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-[#E8F3EC] text-[#0F5132] text-[11px] font-mono-data font-semibold">
                      {item.openCount} {item.openCount === 1 ? 'role' : 'roles'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-[#78716C] shrink-0" />
                  <h3 className="text-sm font-semibold text-[#141413] group-hover:text-[#0F5132] truncate transition-colors">
                    {item.company}
                  </h3>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EFECE5] text-[11px] text-[#57534E]">
                <span className="truncate">
                  {item.locationLabel} · {item.sourceLabel}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[#78716C] group-hover:text-[#141413] group-hover:translate-x-0.5 shrink-0 transition-all" />
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
