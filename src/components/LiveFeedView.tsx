import React, { useState, useMemo } from 'react';
import type { CandidateResume, FeedStats, JobMatchResult, RealJob } from '../types';
import { DigestCard, type DigestSubscription } from './DigestCard';
import {
  Search,
  Bookmark,
  ExternalLink,
  Mail,
  ArrowRight,
  MapPin,
  Upload,
  X,
} from 'lucide-react';

interface LiveFeedViewProps {
  matches: JobMatchResult[];
  candidate: CandidateResume | null;
  feedStats?: FeedStats;
  fetchedAt: string;
  newSinceLastVisit: number;
  savedIds: Set<string>;
  initialQuery?: string;
  onToggleSave: (jobId: string) => void;
  onInspectMatch: (match: JobMatchResult, initialView?: 'post' | 'pitch') => void;
  onGoToCheck: () => void;
  onSubscribeDigest?: (sub: DigestSubscription) => Promise<{ ok: boolean; mode: 'api' | 'local'; message?: string }>;
}

type RegionFilter = 'ALL' | 'INDIA' | 'INDIA_GLOBAL' | 'REMOTE';
type SourceFilter = 'ALL' | 'HN' | 'ATS';
type SortMode = 'BEST_FIT' | 'NEWEST';

function formatRelativeDate(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs)) return '';
  const days = Math.floor(diffMs / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return '1d ago';
  if (days < 30) return `${days}d ago`;
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getJobSnippet(job: RealJob): string {
  const lines = job.text
    .split('\n')
    .slice(1)
    .map((l) => l.trim())
    .filter((l) => l.length > 25 && !/^https?:\/\//.test(l));
  return lines[0]?.slice(0, 170) ?? '';
}

export const LiveFeedView: React.FC<LiveFeedViewProps> = ({
  matches,
  candidate,
  feedStats,
  fetchedAt,
  newSinceLastVisit,
  savedIds,
  initialQuery = '',
  onToggleSave,
  onInspectMatch,
  onGoToCheck,
  onSubscribeDigest,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [region, setRegion] = useState<RegionFilter>('ALL');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('ALL');
  const [directEmailOnly, setDirectEmailOnly] = useState(false);
  const [ycOnly, setYcOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>(candidate ? 'BEST_FIT' : 'NEWEST');
  const [visibleCount, setVisibleCount] = useState(40);

  const formattedFetch = fetchedAt
    ? new Date(fetchedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : '';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = matches.filter((m) => {
      const { job } = m;
      if (region === 'INDIA' && !job.indiaOnSite) return false;
      if (region === 'INDIA_GLOBAL' && !job.indiaFriendly) return false;
      if (region === 'REMOTE' && !job.remote) return false;
      if (sourceFilter === 'HN' && job.sourceType === 'ats') return false;
      if (sourceFilter === 'ATS' && job.sourceType !== 'ats') return false;
      if (directEmailOnly && !job.contactEmail) return false;
      if (ycOnly && !job.ycBacked) return false;

      if (q) {
        const hay = `${job.company} ${job.title} ${job.location} ${job.salary} ${m.jobSkills.join(' ')} ${job.text.slice(0, 600)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortMode === 'NEWEST' || !candidate) {
      return [...list].sort((a, b) => b.job.postedAt.localeCompare(a.job.postedAt));
    }
    return [...list].sort(
      (a, b) => b.score - a.score || b.job.postedAt.localeCompare(a.job.postedAt),
    );
  }, [matches, query, region, sourceFilter, directEmailOnly, ycOnly, sortMode, candidate]);

  const visible = filtered.slice(0, visibleCount);
  const hasFilters = Boolean(query.trim() || region !== 'ALL' || sourceFilter !== 'ALL' || directEmailOnly || ycOnly);

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-6 animate-paper-reveal">
      {/* Editorial Header */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-data uppercase tracking-wider text-[#57534E]">
            <span>
              {matches.length} real startup roles
              {feedStats ? ` · ${feedStats.atsBoardsActive} ATS boards + HN Who’s Hiring` : ''}
            </span>
            {formattedFetch && (
              <>
                <span>·</span>
                <span>refreshed {formattedFetch}</span>
              </>
            )}
          </div>
          {newSinceLastVisit > 0 && (
            <span className="px-2.5 py-0.5 rounded bg-[#E8F3EC] text-[#0F5132] font-mono-data text-[11px] font-semibold">
              {newSinceLastVisit} new since your last visit
            </span>
          )}
        </div>

        <h1 className="font-editorial text-4xl sm:text-5xl text-[#141413] leading-tight">
          Today’s live startup feed
        </h1>
      </div>

      {/* Quiet prompt if no resume uploaded yet */}
      {!candidate && (
        <div className="px-4 py-3 rounded bg-[#FDFBF7] border border-[#E2DDD3] flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-[#44403C]">
            Drop your resume PDF to rank all {matches.length} posts by stack overlap and see your exact missing skills on every row.
          </span>
          <button
            type="button"
            onClick={onGoToCheck}
            className="px-3 py-1.5 rounded bg-[#141413] text-[#F7F5F0] hover:bg-[#292524] font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Run Reality Check</span>
          </button>
        </div>
      )}

      {/* Clean Single-Zone Filter Bar */}
      <div className="space-y-3 pb-4 border-b border-[#141413]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Underlined Search */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#78716C] absolute left-0 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(40);
              }}
              placeholder="Search company, role, Python, Rust, London…"
              className="w-full pl-6 pr-7 py-2 bg-transparent border-b border-[#C9C2B5] focus:border-[#141413] text-sm text-[#141413] placeholder-[#A8A29E] outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-0 top-1/2 -translate-y-1/2 p-1 text-[#78716C] hover:text-[#141413]"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Region Segmented Control */}
          <div className="inline-flex flex-wrap items-center rounded border border-[#D6D0C4] bg-[#FDFBF7] p-0.5 text-xs self-start md:self-auto">
            {(
              [
                { id: 'ALL', label: 'All global' },
                { id: 'INDIA', label: 'India' },
                { id: 'INDIA_GLOBAL', label: 'India / Worldwide' },
                { id: 'REMOTE', label: 'Remote' },
              ] as { id: RegionFilter; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setRegion(opt.id);
                  setVisibleCount(40);
                }}
                className={`px-3 py-1.5 rounded-xs font-medium transition-colors ${
                  region === opt.id
                    ? 'bg-[#141413] text-[#F7F5F0]'
                    : 'text-[#57534E] hover:text-[#141413]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Secondary Checkboxes & Sort */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#57534E]">
          <div className="flex flex-wrap items-center gap-4">
            <select
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as SourceFilter);
                setVisibleCount(40);
              }}
              aria-label="Filter by source"
              className="bg-transparent border border-[#D6D0C4] rounded px-2 py-1 text-xs font-medium text-[#141413] outline-none cursor-pointer"
            >
              <option value="ALL">Source: All ({matches.length})</option>
              <option value="HN">HN Direct ({feedStats?.hnCount ?? '—'})</option>
              <option value="ATS">Startup ATS Boards ({feedStats?.atsCount ?? '—'})</option>
            </select>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-[#141413]">
              <input
                type="checkbox"
                checked={directEmailOnly}
                onChange={(e) => {
                  setDirectEmailOnly(e.target.checked);
                  setVisibleCount(40);
                }}
                className="accent-[#141413] rounded"
              />
              <span>Direct email</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-[#141413]">
              <input
                type="checkbox"
                checked={ycOnly}
                onChange={(e) => {
                  setYcOnly(e.target.checked);
                  setVisibleCount(40);
                }}
                className="accent-[#141413] rounded"
              />
              <span>YC-backed</span>
            </label>

            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setRegion('ALL');
                  setSourceFilter('ALL');
                  setDirectEmailOnly(false);
                  setYcOnly(false);
                }}
                className="text-[#9A3412] hover:underline font-medium"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono-data text-[11px] text-[#78716C]">
              Showing {visible.length} of {filtered.length}
            </span>
            {candidate && (
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label="Sort jobs"
                className="bg-transparent border border-[#D6D0C4] rounded px-2.5 py-1 text-xs font-medium text-[#141413] outline-none cursor-pointer"
              >
                <option value="BEST_FIT">Sort: Best fit</option>
                <option value="NEWEST">Sort: Newest</option>
              </select>
            )}
          </div>
        </div>
      </div>

      {/* Editorial Job Rows */}
      {filtered.length === 0 ? (
        <div className="py-16 text-center space-y-2">
          <p className="font-editorial text-2xl text-[#141413]">No posts match those filters.</p>
          <p className="text-xs text-[#57534E]">Try broadening your search or switching back to All global.</p>
        </div>
      ) : (
        <div className="divide-y divide-[#E2DDD3] border-b border-[#E2DDD3]">
          {visible.map((m) => {
            const { job, matchedSkills, missingSkills, score, tier, tierLabel, reasonLine } = m;
            const isSaved = savedIds.has(job.id);
            const snippet = getJobSnippet(job);

            return (
              <article
                key={job.id}
                onClick={() => onInspectMatch(m, 'post')}
                className="py-5 px-2 -mx-2 rounded hover:bg-[#EFECE5]/60 transition-colors cursor-pointer group"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  {/* Left & Middle Content */}
                  <div className="space-y-2 min-w-0 flex-1">
                    {/* Row 1: Company, Salary (bold visual anchor), Meta */}
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <h2 className="text-[15px] font-bold text-[#141413] group-hover:text-[#0F5132] transition-colors">
                        {job.company}
                      </h2>
                      {job.ycBacked && (
                        <span className="text-[10px] font-mono-data uppercase tracking-wider font-semibold text-[#9A3412]">
                          YC
                        </span>
                      )}
                      {job.salary && (
                        <span className="font-mono-data text-xs font-semibold text-[#141413] bg-[#EFECE5] px-2 py-0.5 rounded-xs">
                          {job.salary}
                        </span>
                      )}
                      {job.location && (
                        <span className="text-xs text-[#57534E] inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-[#78716C]" />
                          {job.location}
                        </span>
                      )}
                    </div>

                    {/* Row 2: Role Title */}
                    <p className="text-sm font-medium text-[#292524] leading-snug">{job.title}</p>

                    {/* Row 3: Honest Match Reason OR Post Snippet */}
                    {candidate ? (
                      <p className="text-xs text-[#57534E] leading-relaxed">{reasonLine}</p>
                    ) : (
                      snippet && (
                        <p className="text-xs text-[#57534E] leading-relaxed line-clamp-2">{snippet}</p>
                      )
                    )}

                    {/* Row 4: Skills — Matched (green) vs Missing (dashed muted) */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {candidate ? (
                        <>
                          {matchedSkills.slice(0, 4).map((sk) => (
                            <span
                              key={sk}
                              className="px-2 py-0.5 rounded-xs text-[11px] font-medium bg-[#E8F3EC] text-[#0F5132]"
                            >
                              ✓ {sk}
                            </span>
                          ))}
                          {missingSkills.slice(0, 3).map((sk) => (
                            <span
                              key={sk}
                              className="px-2 py-0.5 rounded-xs text-[11px] text-[#78716C] border border-dashed border-[#C9C2B5]"
                              title="Missing from your resume"
                            >
                              {sk}
                            </span>
                          ))}
                          {missingSkills.length > 3 && (
                            <span className="text-[11px] font-mono-data text-[#78716C]">
                              +{missingSkills.length - 3} more
                            </span>
                          )}
                        </>
                      ) : (
                        m.jobSkills.slice(0, 6).map((sk) => (
                          <span
                            key={sk}
                            className="px-2 py-0.5 rounded-xs text-[11px] bg-[#FDFBF7] border border-[#E2DDD3] text-[#44403C]"
                          >
                            {sk}
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Right Column: Fit Score + Date + Focused Actions */}
                  <div
                    className="flex md:flex-col items-center md:items-end justify-between gap-2.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center gap-2">
                      {candidate && (
                        <span
                          className={`px-2.5 py-1 rounded text-xs font-mono-data font-semibold ${
                            tier === 'strong'
                              ? 'bg-[#E8F3EC] text-[#0F5132]'
                              : tier === 'good'
                                ? 'bg-[#FDFBF7] border border-[#D6D0C4] text-[#141413]'
                                : 'text-[#78716C] border border-[#E2DDD3]'
                          }`}
                        >
                          {score}% · {tierLabel}
                        </span>
                      )}
                      <span className="text-[11px] font-mono-data text-[#78716C]">
                        {job.sourceType === 'ats' ? job.source.replace(' ATS', '') : 'HN'} · {formatRelativeDate(job.postedAt)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onInspectMatch(m, 'pitch')}
                        className="px-3 py-1.5 rounded bg-[#141413] text-[#F7F5F0] hover:bg-[#292524] text-xs font-medium inline-flex items-center gap-1 transition-colors"
                      >
                        {job.contactEmail ? (
                          <Mail className="w-3 h-3" />
                        ) : (
                          <ArrowRight className="w-3 h-3" />
                        )}
                        <span>Draft pitch</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleSave(job.id)}
                        className={`p-1.5 rounded border transition-colors ${
                          isSaved
                            ? 'bg-[#E8F3EC] border-[#0F5132]/30 text-[#0F5132]'
                            : 'bg-white border-[#D6D0C4] text-[#57534E] hover:text-[#141413] hover:border-[#141413]'
                        }`}
                        title={isSaved ? 'Remove from Saved' : 'Save job'}
                        aria-label={isSaved ? 'Remove from Saved' : 'Save job'}
                      >
                        <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                      </button>

                      <a
                        href={job.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 rounded border border-[#D6D0C4] bg-white text-[#57534E] hover:text-[#141413] hover:border-[#141413] transition-colors"
                        title="Open original Hacker News post"
                        aria-label="Open original Hacker News post"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Load More */}
      {visibleCount < filtered.length && (
        <div className="pt-2 text-center">
          <button
            type="button"
            onClick={() => setVisibleCount((n) => n + 40)}
            className="px-5 py-2.5 rounded border border-[#141413] bg-[#FDFBF7] hover:bg-[#141413] hover:text-[#F7F5F0] text-xs font-semibold text-[#141413] transition-colors"
          >
            Load 40 more ({filtered.length - visibleCount} remaining)
          </button>
        </div>
      )}

      {/* Daily Match Digest Opt-in (Phase 5 Retention Loop) */}
      <div className="pt-4">
        <DigestCard
          candidate={candidate}
          topMatches={filtered.slice(0, 5)}
          onSubscribe={onSubscribeDigest}
        />
      </div>
    </div>
  );
};
