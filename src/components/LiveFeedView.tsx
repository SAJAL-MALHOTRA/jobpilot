// Clean White & Electric Blue (Apple / Stripe / Careerlift) Split-Pane Job Browser.
// Left Pane: Airy scannable job list with J/K keyboard support.
// Right Pane (Desktop): Persistent clean detail view with Apply, Tailor CV, Prep Interview, and Outreach Sequence.

import React, { useState, useMemo, useEffect } from 'react';
import type { CandidateResume, FeedStats, JobMatchResult, RealJob } from '../types';
import { buildOutreachSequence } from '../lib/pitchBuilder';
import { DigestCard, type DigestSubscription } from './DigestCard';
import {
  Search,
  Bookmark,
  ExternalLink,
  Mail,
  MapPin,
  Upload,
  X,
  SlidersHorizontal,
  BookOpen,
  Copy,
  Check,
  FileText,
  Send,
  Calendar,
} from 'lucide-react';

interface LiveFeedViewProps {
  matches: JobMatchResult[];
  candidate: CandidateResume | null;
  feedStats?: FeedStats;
  fetchedAt: string;
  newSinceLastVisit: number;
  savedIds: Set<string>;
  initialQuery?: string;
  isPro: boolean;
  onToggleSave: (jobId: string) => void;
  onMarkPitched: (jobId: string) => void;
  onInspectMatch: (match: JobMatchResult, initialView?: 'post' | 'pitch') => void;
  onOpenTailorForJob: (jobId: string) => void;
  onOpenPrepForJob: (jobId: string) => void;
  onGoToCheck: () => void;
  onOpenPricing: () => void;
  onSubscribeDigest?: (
    sub: DigestSubscription,
  ) => Promise<{ ok: boolean; mode: 'api' | 'local'; message?: string }>;
}

type RegionFilter = 'ALL' | 'INDIA' | 'INDIA_GLOBAL' | 'REMOTE';
type SourceFilter = 'ALL' | 'HN' | 'ATS';
type ExperienceFilter = 'ALL' | 'EARLY' | 'MID' | 'SENIOR';
type SortMode = 'BEST_FIT' | 'NEWEST';

function formatYoeLabel(job: RealJob): string {
  if (typeof job.minYoe !== 'number') return '';
  if (typeof job.maxYoe === 'number' && job.maxYoe > job.minYoe) {
    return `${job.minYoe}–${job.maxYoe} yrs`;
  }
  return `${job.minYoe}+ yrs`;
}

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

function formatFullDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function renderTextWithLinks(text: string): React.ReactNode {
  const paragraphs = text.split(/\n{2,}/);
  const urlSplit = /(https?:\/\/[^\s)>,]+)/g;

  return paragraphs.map((para, pIdx) => {
    const parts = para.split(urlSplit);
    return (
      <p key={pIdx} className="text-sm leading-relaxed text-slate-600 whitespace-pre-line">
        {parts.map((part, idx) => {
          if (/^https?:\/\//.test(part)) {
            const clean = part.replace(/[.,;:!?]+$/, '');
            const trailing = part.slice(clean.length);
            return (
              <React.Fragment key={idx}>
                <a
                  href={clean}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:text-blue-700 underline underline-offset-2 decoration-blue-600/30 hover:decoration-blue-600 break-all"
                >
                  {clean}
                </a>
                {trailing}
              </React.Fragment>
            );
          }
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        })}
      </p>
    );
  });
}

function getSourceTag(job: RealJob): string {
  if (job.sourceType === 'ats') return job.source.replace(' ATS', '');
  return 'HN Direct';
}

export const LiveFeedView: React.FC<LiveFeedViewProps> = ({
  matches,
  candidate,
  feedStats,
  fetchedAt,
  newSinceLastVisit,
  savedIds,
  initialQuery = '',
  isPro,
  onToggleSave,
  onMarkPitched,
  onInspectMatch,
  onOpenTailorForJob,
  onOpenPrepForJob,
  onGoToCheck,
  onOpenPricing,
  onSubscribeDigest,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [region, setRegion] = useState<RegionFilter>('ALL');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('ALL');
  const [expFilter, setExpFilter] = useState<ExperienceFilter>('ALL');
  const [directEmailOnly, setDirectEmailOnly] = useState(false);
  const [ycOnly, setYcOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>(candidate ? 'BEST_FIT' : 'NEWEST');
  const [visibleCount, setVisibleCount] = useState(50);

  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [paneTab, setPaneTab] = useState<'dossier' | 'sequence'>('dossier');
  const [activeTouchIdx, setActiveTouchIdx] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const formattedFetch = fetchedAt
    ? new Date(fetchedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : '';

  const { hnSourceCount, atsSourceCount } = useMemo(() => {
    let hn = 0;
    let ats = 0;
    for (const m of matches) {
      if (m.job.sourceType === 'ats') ats += 1;
      else hn += 1;
    }
    return { hnSourceCount: hn, atsSourceCount: ats };
  }, [matches]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = matches.filter((m) => {
      const { job } = m;
      if (region === 'INDIA' && !job.indiaOnSite) return false;
      if (region === 'INDIA_GLOBAL' && !job.indiaFriendly) return false;
      if (region === 'REMOTE' && !job.remote) return false;
      if (sourceFilter === 'HN' && job.sourceType === 'ats') return false;
      if (sourceFilter === 'ATS' && job.sourceType !== 'ats') return false;
      if (expFilter === 'EARLY' && !(typeof job.minYoe === 'number' && job.minYoe <= 2)) return false;
      if (expFilter === 'MID' && !(typeof job.minYoe === 'number' && job.minYoe >= 2 && job.minYoe <= 5)) return false;
      if (expFilter === 'SENIOR' && !(typeof job.minYoe === 'number' && job.minYoe >= 5)) return false;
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
  }, [matches, query, region, sourceFilter, expFilter, directEmailOnly, ycOnly, sortMode, candidate]);

  const visible = filtered.slice(0, visibleCount);
  const hasFilters = Boolean(
    query.trim() ||
      region !== 'ALL' ||
      sourceFilter !== 'ALL' ||
      expFilter !== 'ALL' ||
      directEmailOnly ||
      ycOnly,
  );

  const activeMatch = useMemo(() => {
    if (visible.length === 0) return null;
    if (selectedJobId) {
      const found = visible.find((m) => m.job.id === selectedJobId);
      if (found) return found;
    }
    return visible[0];
  }, [visible, selectedJobId]);

  const outreachTouches = useMemo(
    () => (activeMatch ? buildOutreachSequence(activeMatch, candidate) : []),
    [activeMatch, candidate],
  );

  // J / K keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (visible.length === 0) return;

      if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        const curIdx = visible.findIndex((m) => m.job.id === activeMatch?.job.id);
        const nextIdx = Math.min(visible.length - 1, curIdx + 1);
        setSelectedJobId(visible[nextIdx].job.id);
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        const curIdx = visible.findIndex((m) => m.job.id === activeMatch?.job.id);
        const prevIdx = Math.max(0, curIdx - 1);
        setSelectedJobId(visible[prevIdx].job.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, activeMatch]);

  const handleCopyText = async (text: string, id: string, markJobId?: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    if (markJobId) onMarkPitched(markJobId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 space-y-6 animate-paper-reveal">
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>
              {matches.length} live roles · {feedStats?.atsBoardsActive ?? 30} startup boards &amp; HN
            </span>
            {formattedFetch && <span>· Updated {formattedFetch}</span>}
          </div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-slate-900">
            Find your next role
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          {newSinceLastVisit > 0 && (
            <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold">
              {newSinceLastVisit} new since last visit
            </span>
          )}
          {!candidate && (
            <button
              type="button"
              onClick={onGoToCheck}
              className="px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload CV to rank</span>
            </button>
          )}
        </div>
      </div>

      {/* Airy Search & Filter Controls */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(50);
              }}
              placeholder="Search companies, roles, skills, or cities…"
              className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-slate-100/80 text-xs self-start lg:self-auto">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'INDIA', label: `India (${feedStats?.indiaCount ?? '—'})` },
                { id: 'INDIA_GLOBAL', label: 'India & Global' },
                { id: 'REMOTE', label: 'Remote' },
              ] as { id: RegionFilter; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setRegion(opt.id);
                  setVisibleCount(50);
                }}
                className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
                  region === opt.id
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as SourceFilter);
                setVisibleCount(50);
              }}
              aria-label="Filter by source"
              className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none cursor-pointer"
            >
              <option value="ALL">All sources ({matches.length})</option>
              <option value="HN">HN Direct ({hnSourceCount})</option>
              <option value="ATS">Public ATS boards ({atsSourceCount})</option>
            </select>

            <select
              value={expFilter}
              onChange={(e) => {
                setExpFilter(e.target.value as ExperienceFilter);
                setVisibleCount(50);
              }}
              aria-label="Filter by experience"
              className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none cursor-pointer"
            >
              <option value="ALL">Any experience</option>
              <option value="EARLY">0–2 yrs</option>
              <option value="MID">2–5 yrs</option>
              <option value="SENIOR">5+ yrs</option>
            </select>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-slate-900">
              <input
                type="checkbox"
                checked={directEmailOnly}
                onChange={(e) => {
                  setDirectEmailOnly(e.target.checked);
                  setVisibleCount(50);
                }}
                className="accent-blue-600 rounded"
              />
              <span>Direct email</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-slate-900">
              <input
                type="checkbox"
                checked={ycOnly}
                onChange={(e) => {
                  setYcOnly(e.target.checked);
                  setVisibleCount(50);
                }}
                className="accent-blue-600 rounded"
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
                  setExpFilter('ALL');
                  setDirectEmailOnly(false);
                  setYcOnly(false);
                }}
                className="text-blue-600 hover:text-blue-700 font-medium"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="text-slate-400 tabular-nums">
              {visible.length} of {filtered.length} roles
            </span>
            {candidate && (
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label="Sort roles"
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none cursor-pointer"
              >
                <option value="BEST_FIT">Sort: Best match</option>
                <option value="NEWEST">Sort: Newest</option>
              </select>
            )}
          </div>
        </div>
      </div>

      {/* CLEAN SPLIT-PANE JOB DESK */}
      {filtered.length === 0 ? (
        <div className="py-16 text-center rounded-3xl border border-slate-200/80 bg-slate-50/50 space-y-2">
          <p className="font-editorial text-xl font-bold text-slate-900">No jobs match your filters</p>
          <p className="text-sm text-slate-500">Try clearing a filter or broadening your search.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-slate-200/90 bg-white shadow-[0_2px_8px_rgba(15,23,42,0.03)] overflow-hidden">
          {/* LEFT LIST (5 cols) */}
          <div className="lg:col-span-5 lg:border-r border-slate-200/80 lg:max-h-[76vh] lg:overflow-y-auto divide-y divide-slate-100">
            {visible.map((m) => {
              const { job, score, tier, matchedSkills, missingSkills } = m;
              const isSelected = activeMatch?.job.id === job.id;
              const isSaved = savedIds.has(job.id);

              return (
                <article
                  key={job.id}
                  onClick={() => {
                    setSelectedJobId(job.id);
                    if (window.innerWidth < 1024) {
                      onInspectMatch(m, 'post');
                    }
                  }}
                  className={`p-4 sm:p-5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-blue-50/60 border-l-[3px] border-l-blue-600'
                      : 'hover:bg-slate-50/80 border-l-[3px] border-l-transparent'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-500 truncate">{job.company}</span>
                        {job.ycBacked && (
                          <span className="px-1.5 py-0.2 rounded-full bg-amber-50 text-amber-700 text-[10px] font-semibold">
                            YC
                          </span>
                        )}
                        {job.contactEmail && (
                          <span className="px-1.5 py-0.2 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                            Direct email
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 leading-snug mt-0.5 line-clamp-2">
                        {job.title}
                      </h3>
                    </div>

                    <div className="shrink-0 flex flex-col items-end gap-1">
                      {candidate && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                            tier === 'strong'
                              ? 'bg-emerald-50 text-emerald-700'
                              : tier === 'good'
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {score}%
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400">
                        {formatRelativeDate(job.postedAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-2 text-xs text-slate-500">
                    {job.salary && (
                      <span className="font-semibold text-slate-900">{job.salary}</span>
                    )}
                    {formatYoeLabel(job) && (
                      <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-medium">
                        {formatYoeLabel(job)}
                      </span>
                    )}
                    {job.location && (
                      <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
                        <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="truncate">{job.location}</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-3">
                    <div className="flex flex-wrap items-center gap-1 min-w-0">
                      {candidate ? (
                        <>
                          {matchedSkills.slice(0, 3).map((sk) => (
                            <span
                              key={sk}
                              className="px-2 py-0.5 rounded-md text-[11px] bg-emerald-50 text-emerald-700 font-medium"
                            >
                              {sk}
                            </span>
                          ))}
                          {missingSkills.slice(0, 2).map((sk) => (
                            <span
                              key={sk}
                              className="px-2 py-0.5 rounded-md text-[11px] text-slate-400 bg-slate-100/80"
                            >
                              {sk}
                            </span>
                          ))}
                        </>
                      ) : (
                        m.jobSkills.slice(0, 4).map((sk) => (
                          <span
                            key={sk}
                            className="px-2 py-0.5 rounded-md text-[11px] bg-slate-100 text-slate-600"
                          >
                            {sk}
                          </span>
                        ))
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSave(job.id);
                      }}
                      className={`p-1 rounded-lg shrink-0 transition-colors ${
                        isSaved ? 'text-blue-600' : 'text-slate-300 hover:text-slate-600'
                      }`}
                      aria-label={isSaved ? 'Remove from saved' : 'Save job'}
                    >
                      <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                </article>
              );
            })}

            {visibleCount < filtered.length && (
              <div className="p-4 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((n) => n + 50)}
                  className="w-full py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
                >
                  Show 50 more ({filtered.length - visibleCount} remaining)
                </button>
              </div>
            )}
          </div>

          {/* RIGHT DETAIL PANEL (7 cols, Desktop) */}
          {activeMatch && (
            <aside className="hidden lg:flex lg:col-span-7 flex-col bg-white lg:max-h-[76vh] overflow-y-auto">
              <div className="p-6 sm:p-7 border-b border-slate-100 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900">{activeMatch.job.company}</span>
                      <span>·</span>
                      <span>{getSourceTag(activeMatch.job)}</span>
                      {activeMatch.job.ycBacked && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[11px] font-semibold">
                          YC-backed
                        </span>
                      )}
                    </div>
                    <h2 className="font-editorial text-2xl font-bold text-slate-900 leading-snug">
                      {activeMatch.job.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1">
                      {activeMatch.job.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          {activeMatch.job.location}
                        </span>
                      )}
                      {activeMatch.job.salary && (
                        <span className="font-semibold text-slate-900">{activeMatch.job.salary}</span>
                      )}
                      {formatYoeLabel(activeMatch.job) && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
                          {formatYoeLabel(activeMatch.job)} exp
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <Calendar className="w-3.5 h-3.5" />
                        Posted {formatFullDate(activeMatch.job.postedAt)}
                      </span>
                    </div>
                  </div>

                  {candidate && (
                    <div
                      className={`shrink-0 px-3.5 py-2 rounded-2xl text-center ${
                        activeMatch.tier === 'strong'
                          ? 'bg-emerald-50 text-emerald-700'
                          : activeMatch.tier === 'good'
                            ? 'bg-blue-50 text-blue-700'
                            : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <div className="text-xl font-bold leading-none tabular-nums">
                        {activeMatch.score}%
                      </div>
                      <div className="text-[11px] font-medium mt-0.5">{activeMatch.tierLabel}</div>
                    </div>
                  )}
                </div>

                {/* Clean Action Row */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {activeMatch.job.link && (
                    <a
                      href={activeMatch.job.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                    >
                      <span>Apply now</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenTailorForJob(activeMatch.job.id)}
                    className="px-3.5 py-2 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600" />
                    <span>Tailor CV</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenPrepForJob(activeMatch.job.id)}
                    className="px-3.5 py-2 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                    <span>Interview Prep</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleSave(activeMatch.job.id)}
                    className={`px-3.5 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      savedIds.has(activeMatch.job.id)
                        ? 'bg-blue-50 border-blue-200 text-blue-700'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Bookmark
                      className={`w-3.5 h-3.5 ${savedIds.has(activeMatch.job.id) ? 'fill-current' : ''}`}
                    />
                    <span>{savedIds.has(activeMatch.job.id) ? 'Saved' : 'Save'}</span>
                  </button>

                  <a
                    href={activeMatch.job.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ml-auto text-xs text-slate-400 hover:text-slate-700 inline-flex items-center gap-1"
                  >
                    <span>Source</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              {/* Match Summary & Direct Email */}
              {(candidate || activeMatch.job.contactEmail) && (
                <div className="px-6 sm:px-7 py-4 border-b border-slate-100 bg-slate-50/60 space-y-3">
                  {candidate && (
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-slate-700">{activeMatch.reasonLine}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {activeMatch.matchedSkills.map((sk) => (
                          <span
                            key={sk}
                            className="px-2.5 py-0.5 rounded-full text-xs bg-emerald-50 text-emerald-700 font-medium"
                          >
                            ✓ {sk}
                          </span>
                        ))}
                        {activeMatch.missingSkills.map((sk) => (
                          <span
                            key={sk}
                            className="px-2.5 py-0.5 rounded-full text-xs text-slate-500 bg-white border border-dashed border-slate-300"
                          >
                            Missing: {sk}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeMatch.job.contactEmail && (
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200/80 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Mail className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="font-mono-data font-medium text-slate-900 truncate">
                          {activeMatch.job.contactEmail}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyText(activeMatch.job.contactEmail, `em-${activeMatch.job.id}`)}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-700 shrink-0"
                      >
                        {copiedId === `em-${activeMatch.job.id}` ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Sub-tabs */}
              <div className="px-6 sm:px-7 pt-3 border-b border-slate-100 flex items-center gap-6">
                <button
                  type="button"
                  onClick={() => setPaneTab('dossier')}
                  className={`pb-3 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                    paneTab === 'dossier'
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Job description</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaneTab('sequence')}
                  className={`pb-3 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                    paneTab === 'sequence'
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Outreach pitch</span>
                </button>
              </div>

              {/* Detail Body */}
              <div className="p-6 sm:p-7 space-y-4">
                {paneTab === 'dossier' ? (
                  renderTextWithLinks(activeMatch.job.text)
                ) : (
                  <div className="space-y-4">
                    <div className="inline-flex p-1 rounded-xl bg-slate-100 text-xs">
                      {outreachTouches.map((t, idx) => (
                        <button
                          key={t.day}
                          type="button"
                          onClick={() => setActiveTouchIdx(idx)}
                          className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
                            activeTouchIdx === idx
                              ? 'bg-white text-slate-900 shadow-xs font-semibold'
                              : 'text-slate-500 hover:text-slate-900'
                          }`}
                        >
                          Day {t.day} · {idx === 0 ? 'Initial pitch' : idx === 1 ? 'Follow-up' : 'Final bump'}
                        </button>
                      ))}
                    </div>

                    {activeTouchIdx > 0 && !isPro ? (
                      <div className="p-5 rounded-2xl bg-blue-50/70 border border-blue-100 space-y-3">
                        <div className="text-xs font-semibold text-blue-700">JobPilot Pro</div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          Most startup replies happen on Day 4 or Day 9. Unlock Pro to generate short, non-pushy
                          follow-ups tailored to this opening.
                        </p>
                        <button
                          type="button"
                          onClick={onOpenPricing}
                          className="px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                        >
                          Try Pro preview
                        </button>
                      </div>
                    ) : (
                      outreachTouches[activeTouchIdx] && (
                        <div className="space-y-3">
                          <div className="px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                            <span className="text-slate-400 mr-2">Subject:</span>
                            <span className="text-slate-900 font-semibold">
                              {outreachTouches[activeTouchIdx].subject}
                            </span>
                          </div>

                          <pre className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 text-sm font-sans leading-relaxed text-slate-800 whitespace-pre-wrap">
                            {outreachTouches[activeTouchIdx].body}
                          </pre>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText(
                                  `Subject: ${outreachTouches[activeTouchIdx].subject}\n\n${outreachTouches[activeTouchIdx].body}`,
                                  `seq-${activeMatch.job.id}-${activeTouchIdx}`,
                                  activeMatch.job.id,
                                )
                              }
                              className="px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              {copiedId === `seq-${activeMatch.job.id}-${activeTouchIdx}` ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {copiedId === `seq-${activeMatch.job.id}-${activeTouchIdx}`
                                  ? 'Copied'
                                  : `Copy Day-${outreachTouches[activeTouchIdx].day} email`}
                              </span>
                            </button>

                            {activeMatch.job.contactEmail && (
                              <a
                                href={`mailto:${encodeURIComponent(activeMatch.job.contactEmail)}?subject=${encodeURIComponent(outreachTouches[activeTouchIdx].subject)}&body=${encodeURIComponent(outreachTouches[activeTouchIdx].body)}`}
                                onClick={() => onMarkPitched(activeMatch.job.id)}
                                className="px-4 py-2 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                              >
                                <Mail className="w-3.5 h-3.5 text-slate-400" />
                                <span>Open in Mail</span>
                              </a>
                            )}
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      )}

      {/* Daily Match Digest */}
      <div className="pt-2">
        <DigestCard
          candidate={candidate}
          topMatches={filtered.slice(0, 5)}
          onSubscribe={onSubscribeDigest}
        />
      </div>
    </div>
  );
};
