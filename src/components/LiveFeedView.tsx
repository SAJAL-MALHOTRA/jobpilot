// Bloomberg / Swiss Field Instrument Split-Pane Master-Detail Live Career Desk.
// Left Pane: High-density architectural job ticker with J/K keyboard navigation.
// Right Pane (Desktop): Persistent live Role Dossier with Original Post, 3-Touch Pitch Sequence,
// and 1-click launchers into ATS Resume Tailor & Gap Interview Prep.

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
type SortMode = 'BEST_FIT' | 'NEWEST';

function formatRelativeDate(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs)) return '';
  const days = Math.floor(diffMs / 86_400_000);
  if (days <= 0) return 'TODAY';
  if (days === 1) return '1D AGO';
  if (days < 30) return `${days}D AGO`;
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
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
      <p key={pIdx} className="text-[13.5px] leading-[1.68] text-[#2A2825] whitespace-pre-line">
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
                  className="text-[#0D6847] underline underline-offset-2 decoration-[#0D6847]/40 hover:decoration-[#0D6847] break-all"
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
  if (job.sourceType === 'ats') return job.source.replace(' ATS', '').toUpperCase();
  return 'HN DIRECT';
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
  const [directEmailOnly, setDirectEmailOnly] = useState(false);
  const [ycOnly, setYcOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>(candidate ? 'BEST_FIT' : 'NEWEST');
  const [visibleCount, setVisibleCount] = useState(50);

  // Split-pane active selection (desktop right pane)
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [paneTab, setPaneTab] = useState<'dossier' | 'sequence'>('dossier');
  const [activeTouchIdx, setActiveTouchIdx] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const formattedFetch = fetchedAt
    ? new Date(fetchedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase()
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
  const hasFilters = Boolean(
    query.trim() || region !== 'ALL' || sourceFilter !== 'ALL' || directEmailOnly || ycOnly,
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

  // J / K keyboard navigation across the live ticker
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
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-5 animate-paper-reveal">
      {/* Obsidian Top Desk Header */}
      <div className="bg-[#111110] text-[#F9F7F2] border border-[#111110] p-5 sm:p-6 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono-data uppercase tracking-[0.16em] text-[#9E988D]">
            <span className="w-1.5 h-1.5 bg-[#D9381E] inline-block" />
            <span>
              02 // LIVE STARTUP DESK · {matches.length} REAL ROLES
              {feedStats ? ` · ${feedStats.atsBoardsActive} ATS BOARDS + HN` : ''}
            </span>
            {formattedFetch && <span>// {formattedFetch}</span>}
          </div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-medium leading-tight">
            Verified hiring ticker
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {newSinceLastVisit > 0 && (
            <span className="px-2.5 py-1 bg-[#27AE7A]/20 border border-[#27AE7A]/50 text-[#27AE7A] font-mono-data text-[10px] uppercase tracking-wider font-semibold">
              +{newSinceLastVisit} NEW SINCE LAST VISIT
            </span>
          )}
          <span className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#2A2825] text-[10px] font-mono-data text-[#9E988D]">
            <kbd className="px-1 bg-[#262522] text-[#F9F7F2]">J</kbd>
            <kbd className="px-1 bg-[#262522] text-[#F9F7F2]">K</kbd>
            <span>NAVIGATE</span>
          </span>
        </div>
      </div>

      {/* Quiet calibration banner if no resume uploaded yet */}
      {!candidate && (
        <div className="px-4 py-3 border border-[#111110] bg-[#F9F7F2] flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-[#4A4741]">
            Drop your PDF in <strong className="text-[#111110]">Reality Check</strong> to calibrate all{' '}
            {matches.length} roles by stack overlap and unlock missing-skill diffs on every listing.
          </span>
          <button
            type="button"
            onClick={onGoToCheck}
            className="px-3.5 py-1.5 bg-[#D9381E] hover:bg-[#111110] text-[#F9F7F2] text-[11px] font-mono-data uppercase tracking-wider font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Drop Resume PDF</span>
          </button>
        </div>
      )}

      {/* Architectural Control Toolbar */}
      <div className="border border-[#111110] bg-[#F9F7F2] p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#767168] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(50);
              }}
              placeholder="Filter company, role, Python, Rust, Bengaluru…"
              className="w-full pl-9 pr-8 py-2 bg-white border border-[#111110] text-xs font-mono-data text-[#111110] placeholder-[#767168] outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#767168] hover:text-[#111110]"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex flex-wrap border border-[#111110] bg-[#EFECE4] text-[11px] font-mono-data uppercase self-start lg:self-auto">
            {(
              [
                { id: 'ALL', label: 'All Global' },
                { id: 'INDIA', label: `India (${feedStats?.indiaCount ?? '—'})` },
                { id: 'INDIA_GLOBAL', label: 'India / Worldwide' },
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
                className={`px-3 py-1.5 font-semibold transition-colors ${
                  region === opt.id
                    ? 'bg-[#111110] text-[#F9F7F2]'
                    : 'text-[#4A4741] hover:text-[#111110]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#CFC9BC] text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <select
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as SourceFilter);
                setVisibleCount(50);
              }}
              aria-label="Filter by source"
              className="bg-white border border-[#111110] px-2.5 py-1 text-[11px] font-mono-data uppercase font-semibold text-[#111110] outline-none cursor-pointer"
            >
              <option value="ALL">SOURCE: ALL ({matches.length})</option>
              <option value="HN">HN DIRECT ({feedStats?.hnCount ?? '—'})</option>
              <option value="ATS">ATS BOARDS ({feedStats?.atsCount ?? '—'})</option>
            </select>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[11px] font-mono-data uppercase text-[#4A4741] hover:text-[#111110]">
              <input
                type="checkbox"
                checked={directEmailOnly}
                onChange={(e) => {
                  setDirectEmailOnly(e.target.checked);
                  setVisibleCount(50);
                }}
                className="accent-[#D9381E]"
              />
              <span>Direct email</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[11px] font-mono-data uppercase text-[#4A4741] hover:text-[#111110]">
              <input
                type="checkbox"
                checked={ycOnly}
                onChange={(e) => {
                  setYcOnly(e.target.checked);
                  setVisibleCount(50);
                }}
                className="accent-[#D9381E]"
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
                className="text-[11px] font-mono-data uppercase font-semibold text-[#D9381E] hover:underline"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono-data text-[11px] text-[#767168]">
              {visible.length} / {filtered.length} SHOWN
            </span>
            {candidate && (
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label="Sort roles"
                className="bg-white border border-[#111110] px-2.5 py-1 text-[11px] font-mono-data uppercase font-semibold text-[#111110] outline-none cursor-pointer"
              >
                <option value="BEST_FIT">SORT: BEST FIT</option>
                <option value="NEWEST">SORT: NEWEST</option>
              </select>
            )}
          </div>
        </div>
      </div>

      {/* SPLIT-PANE MASTER-DETAIL WORKBENCH */}
      {filtered.length === 0 ? (
        <div className="py-16 text-center border border-[#111110] bg-[#F9F7F2] space-y-2">
          <p className="font-editorial text-2xl text-[#111110]">No roles match those filters.</p>
          <p className="text-xs text-[#4A4741]">Broaden your search or switch region back to All Global.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 border border-[#111110] bg-[#F9F7F2]">
          {/* LEFT PANE (5 cols): High-Density Ticker List */}
          <div className="lg:col-span-5 lg:border-r border-[#111110] lg:max-h-[78vh] lg:overflow-y-auto divide-y divide-[#CFC9BC]">
            {visible.map((m) => {
              const { job, score, tier, tierLabel, matchedSkills, missingSkills } = m;
              const isSelected = activeMatch?.job.id === job.id;
              const isSaved = savedIds.has(job.id);

              return (
                <article
                  key={job.id}
                  onClick={() => {
                    setSelectedJobId(job.id);
                    // On narrow screens, open the full slide-in sheet immediately
                    if (window.innerWidth < 1024) {
                      onInspectMatch(m, 'post');
                    }
                  }}
                  className={`p-4 cursor-pointer transition-colors relative ${
                    isSelected
                      ? 'bg-[#FFFFFF] border-l-4 border-l-[#D9381E]'
                      : 'hover:bg-[#EFECE4]/60 border-l-4 border-l-transparent'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-[#111110] truncate">{job.company}</span>
                        {job.ycBacked && (
                          <span className="text-[9.5px] font-mono-data px-1 bg-[#D9381E] text-white font-semibold">
                            YC
                          </span>
                        )}
                        {job.contactEmail && (
                          <span className="text-[9.5px] font-mono-data px-1 bg-[#E2F1EA] text-[#0D6847] font-semibold">
                            EMAIL
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] font-medium text-[#2A2825] leading-snug mt-0.5 line-clamp-2">
                        {job.title}
                      </p>
                    </div>

                    <div className="shrink-0 flex flex-col items-end gap-1">
                      {candidate && (
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-mono-data font-semibold border ${
                            tier === 'strong'
                              ? 'bg-[#E2F1EA] border-[#0D6847] text-[#0D6847]'
                              : tier === 'good'
                                ? 'bg-[#EFECE4] border-[#111110] text-[#111110]'
                                : 'bg-white border-[#CFC9BC] text-[#767168]'
                          }`}
                        >
                          {score}% {tierLabel.split(' ')[0].toUpperCase()}
                        </span>
                      )}
                      <span className="text-[10px] font-mono-data text-[#767168]">
                        {getSourceTag(job)} · {formatRelativeDate(job.postedAt)}
                      </span>
                    </div>
                  </div>

                  {/* Location + Salary Row */}
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-2 text-[11px] text-[#4A4741]">
                    {job.salary && (
                      <span className="font-mono-data font-semibold text-[#111110] bg-[#EFECE4] px-1.5 py-0.5 border border-[#CFC9BC]">
                        {job.salary}
                      </span>
                    )}
                    {job.location && (
                      <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
                        <MapPin className="w-3 h-3 text-[#767168] shrink-0" />
                        <span className="truncate">{job.location}</span>
                      </span>
                    )}
                  </div>

                  {/* Compact Skill Chips */}
                  <div className="flex items-center justify-between gap-2 mt-2.5">
                    <div className="flex flex-wrap items-center gap-1 min-w-0">
                      {candidate ? (
                        <>
                          {matchedSkills.slice(0, 3).map((sk) => (
                            <span
                              key={sk}
                              className="px-1.5 py-0.5 text-[10px] font-mono-data bg-[#E2F1EA] text-[#0D6847] font-medium"
                            >
                              ✓ {sk}
                            </span>
                          ))}
                          {missingSkills.slice(0, 2).map((sk) => (
                            <span
                              key={sk}
                              className="px-1.5 py-0.5 text-[10px] font-mono-data text-[#767168] border border-dashed border-[#BEB7A7]"
                            >
                              {sk}
                            </span>
                          ))}
                        </>
                      ) : (
                        m.jobSkills.slice(0, 4).map((sk) => (
                          <span
                            key={sk}
                            className="px-1.5 py-0.5 text-[10px] font-mono-data bg-[#EFECE4] text-[#4A4741]"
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
                      className={`p-1 shrink-0 transition-colors ${
                        isSaved ? 'text-[#0D6847]' : 'text-[#A8A29E] hover:text-[#111110]'
                      }`}
                      aria-label={isSaved ? 'Remove from shortlist' : 'Save to shortlist'}
                    >
                      <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                </article>
              );
            })}

            {visibleCount < filtered.length && (
              <div className="p-4 text-center bg-[#EFECE4]/50">
                <button
                  type="button"
                  onClick={() => setVisibleCount((n) => n + 50)}
                  className="w-full py-2 border border-[#111110] bg-white hover:bg-[#111110] hover:text-[#F9F7F2] text-xs font-mono-data uppercase font-semibold transition-colors"
                >
                  Load 50 more ({filtered.length - visibleCount} remaining)
                </button>
              </div>
            )}
          </div>

          {/* RIGHT PANE (7 cols, Desktop Only): Persistent Live Role Dossier & Pro Workbench */}
          {activeMatch && (
            <aside className="hidden lg:flex lg:col-span-7 flex-col bg-[#FFFFFF] lg:max-h-[78vh] overflow-y-auto">
              {/* Role Masthead */}
              <div className="p-6 border-b border-[#111110] bg-[#F9F7F2] space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono-data uppercase tracking-[0.14em] text-[#4A4741]">
                      <span className="font-semibold text-[#111110]">{activeMatch.job.company}</span>
                      <span>//</span>
                      <span>{activeMatch.job.source}</span>
                      {activeMatch.job.ycBacked && (
                        <span className="text-[#D9381E] font-semibold">// YC-BACKED</span>
                      )}
                    </div>
                    <h2 className="font-editorial text-3xl font-medium text-[#111110] leading-tight">
                      {activeMatch.job.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#4A4741] pt-1">
                      {activeMatch.job.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#767168]" />
                          {activeMatch.job.location}
                        </span>
                      )}
                      {activeMatch.job.salary && (
                        <span className="font-mono-data font-semibold text-[#111110]">
                          {activeMatch.job.salary}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 font-mono-data text-[11px] text-[#767168]">
                        <Calendar className="w-3 h-3" />
                        {formatFullDate(activeMatch.job.postedAt)}
                      </span>
                    </div>
                  </div>

                  {candidate && (
                    <div
                      className={`shrink-0 px-3 py-2 border text-right font-mono-data ${
                        activeMatch.tier === 'strong'
                          ? 'bg-[#E2F1EA] border-[#0D6847] text-[#0D6847]'
                          : activeMatch.tier === 'good'
                            ? 'bg-[#EFECE4] border-[#111110] text-[#111110]'
                            : 'bg-[#FDECE8] border-[#D9381E] text-[#D9381E]'
                      }`}
                    >
                      <div className="font-editorial text-2xl font-semibold leading-none">
                        {activeMatch.score}%
                      </div>
                      <div className="text-[9.5px] uppercase tracking-wider mt-1">
                        {activeMatch.tierLabel}
                      </div>
                    </div>
                  )}
                </div>

                {/* Action Strip: Direct Apply + Pro Studios */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {activeMatch.job.link && (
                    <a
                      href={activeMatch.job.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 bg-[#111110] hover:bg-[#D9381E] text-[#F9F7F2] text-[11px] font-mono-data uppercase tracking-wider font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <span>Apply / Careers</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenTailorForJob(activeMatch.job.id)}
                    className="px-3.5 py-2 border border-[#111110] bg-white hover:bg-[#111110] hover:text-[#F9F7F2] text-[#111110] text-[11px] font-mono-data uppercase tracking-wider font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#D9381E]" />
                    <span>Tailor CV</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenPrepForJob(activeMatch.job.id)}
                    className="px-3.5 py-2 border border-[#111110] bg-white hover:bg-[#111110] hover:text-[#F9F7F2] text-[#111110] text-[11px] font-mono-data uppercase tracking-wider font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-[#D9381E]" />
                    <span>Prep Interview</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleSave(activeMatch.job.id)}
                    className={`px-3 py-2 border text-[11px] font-mono-data uppercase font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      savedIds.has(activeMatch.job.id)
                        ? 'bg-[#E2F1EA] border-[#0D6847] text-[#0D6847]'
                        : 'bg-white border-[#CFC9BC] text-[#111110] hover:border-[#111110]'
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
                    className="ml-auto text-[11px] font-mono-data text-[#767168] hover:text-[#111110] inline-flex items-center gap-1"
                  >
                    <span>Source</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              {/* Match Breakdown + Public Email */}
              <div className="px-6 py-4 border-b border-[#CFC9BC] bg-[#EFECE4]/40 space-y-3">
                {candidate && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-[#111110]">{activeMatch.reasonLine}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {activeMatch.matchedSkills.map((sk) => (
                        <span
                          key={sk}
                          className="px-2 py-0.5 text-[11px] font-mono-data bg-[#E2F1EA] text-[#0D6847] font-medium border border-[#0D6847]/20"
                        >
                          ✓ {sk}
                        </span>
                      ))}
                      {activeMatch.missingSkills.map((sk) => (
                        <span
                          key={sk}
                          className="px-2 py-0.5 text-[11px] font-mono-data text-[#D9381E] bg-[#FDECE8]/60 border border-dashed border-[#D9381E]/40"
                        >
                          Missing: {sk}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {activeMatch.job.contactEmail && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white border border-[#111110] text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Mail className="w-3.5 h-3.5 text-[#0D6847] shrink-0" />
                      <span className="font-mono-data font-semibold text-[#111110] truncate">
                        {activeMatch.job.contactEmail}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyText(activeMatch.job.contactEmail, `em-${activeMatch.job.id}`)}
                      className="text-[11px] font-mono-data uppercase font-semibold text-[#0D6847] hover:underline shrink-0"
                    >
                      {copiedId === `em-${activeMatch.job.id}` ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                )}
              </div>

              {/* Inspector Sub-Tabs: Original Post vs 3-Touch Pitch Sequence */}
              <div className="px-6 pt-3 border-b border-[#CFC9BC] flex items-center gap-6">
                <button
                  type="button"
                  onClick={() => setPaneTab('dossier')}
                  className={`pb-2.5 text-[11px] font-mono-data uppercase tracking-wider font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                    paneTab === 'dossier'
                      ? 'border-[#D9381E] text-[#111110]'
                      : 'border-transparent text-[#767168] hover:text-[#111110]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Original Post</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaneTab('sequence')}
                  className={`pb-2.5 text-[11px] font-mono-data uppercase tracking-wider font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                    paneTab === 'sequence'
                      ? 'border-[#D9381E] text-[#111110]'
                      : 'border-transparent text-[#767168] hover:text-[#111110]'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>3-Touch Founder Sequence</span>
                </button>
              </div>

              {/* Right Pane Body */}
              <div className="p-6 space-y-4">
                {paneTab === 'dossier' ? (
                  renderTextWithLinks(activeMatch.job.text)
                ) : (
                  <div className="space-y-4">
                    {/* Touch selector */}
                    <div className="inline-flex border border-[#111110] bg-[#EFECE4]">
                      {outreachTouches.map((t, idx) => (
                        <button
                          key={t.day}
                          type="button"
                          onClick={() => setActiveTouchIdx(idx)}
                          className={`px-3 py-1.5 text-[11px] font-mono-data uppercase font-semibold transition-colors ${
                            activeTouchIdx === idx
                              ? 'bg-[#111110] text-[#F9F7F2]'
                              : 'text-[#4A4741] hover:text-[#111110]'
                          }`}
                        >
                          Day {t.day} · {idx === 0 ? 'Opening' : idx === 1 ? 'Pro Bump' : 'Pro Close'}
                        </button>
                      ))}
                    </div>

                    {activeTouchIdx > 0 && !isPro ? (
                      <div className="p-5 border border-[#111110] bg-[#F9F7F2] space-y-3">
                        <div className="text-[10px] font-mono-data uppercase tracking-wider text-[#D9381E] font-semibold">
                          PRO FEATURE // 3-TOUCH FOLLOW-UP SEQUENCER
                        </div>
                        <p className="text-xs text-[#4A4741] leading-relaxed">
                          Most founder replies arrive on Day 4 or Day 9 — not Day 0. Unlock Pro to generate non-pushy
                          technical follow-ups tailored to this exact post.
                        </p>
                        <button
                          type="button"
                          onClick={onOpenPricing}
                          className="px-4 py-2 bg-[#D9381E] hover:bg-[#111110] text-[#F9F7F2] text-[11px] font-mono-data uppercase font-semibold transition-colors"
                        >
                          Unlock Pro Preview
                        </button>
                      </div>
                    ) : (
                      outreachTouches[activeTouchIdx] && (
                        <div className="space-y-3">
                          <div className="p-3 bg-[#F9F7F2] border border-[#CFC9BC] text-xs font-mono-data">
                            <span className="text-[#767168] mr-2">SUBJECT:</span>
                            <span className="text-[#111110] font-semibold">
                              {outreachTouches[activeTouchIdx].subject}
                            </span>
                          </div>

                          <pre className="p-4 bg-[#F9F7F2] border border-[#111110] text-[13px] font-sans leading-relaxed text-[#111110] whitespace-pre-wrap">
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
                              className="px-4 py-2 bg-[#111110] hover:bg-[#D9381E] text-[#F9F7F2] text-[11px] font-mono-data uppercase font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              {copiedId === `seq-${activeMatch.job.id}-${activeTouchIdx}` ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {copiedId === `seq-${activeMatch.job.id}-${activeTouchIdx}`
                                  ? 'Copied & logged'
                                  : `Copy Day-${outreachTouches[activeTouchIdx].day} note`}
                              </span>
                            </button>

                            {activeMatch.job.contactEmail && (
                              <a
                                href={`mailto:${encodeURIComponent(activeMatch.job.contactEmail)}?subject=${encodeURIComponent(outreachTouches[activeTouchIdx].subject)}&body=${encodeURIComponent(outreachTouches[activeTouchIdx].body)}`}
                                onClick={() => onMarkPitched(activeMatch.job.id)}
                                className="px-4 py-2 border border-[#0D6847] bg-[#E2F1EA] text-[#0D6847] hover:bg-[#d2e9de] text-[11px] font-mono-data uppercase font-semibold inline-flex items-center gap-1.5 transition-colors"
                              >
                                <Mail className="w-3.5 h-3.5" />
                                <span>Open Mail</span>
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

      {/* Daily Match Digest Opt-in */}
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
