// Editorial Split-Pane Live Startup Job Board.
// Compact, scannable left list with consistent field alignment + unmistakable cobalt selection.
// Right pane (desktop) leads with Apply & Save and carries the signature MatchBreakdown.

import React, { useState, useMemo, useEffect } from 'react';
import type { CandidateResume, FeedStats, JobMatchResult, RealJob } from '../types';
import { buildOutreachSequence } from '../lib/pitchBuilder';
import { DigestCard, type DigestSubscription } from './DigestCard';
import { MatchBreakdown } from './MatchBreakdown';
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
  onAddSkill?: (skill: string) => void;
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
  if (days === 1) return '1d';
  if (days < 30) return `${days}d`;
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
      <p key={pIdx} className="text-[14px] leading-[1.68] text-[var(--ink-secondary)] whitespace-pre-line">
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
                  className="text-[var(--cobalt-ink)] underline underline-offset-2 decoration-[var(--cobalt-border)] hover:decoration-[var(--cobalt-ink)] break-all"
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

const REGION_LABELS: Record<Exclude<RegionFilter, 'ALL'>, string> = {
  INDIA: 'India on-site',
  INDIA_GLOBAL: 'India & Global',
  REMOTE: 'Remote',
};

const SOURCE_LABELS: Record<Exclude<SourceFilter, 'ALL'>, string> = {
  HN: 'HN Direct',
  ATS: 'ATS boards',
};

const EXP_LABELS: Record<Exclude<ExperienceFilter, 'ALL'>, string> = {
  EARLY: '0–2 yrs',
  MID: '2–5 yrs',
  SENIOR: '5+ yrs',
};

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
  onAddSkill,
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

  const clearAllFilters = () => {
    setQuery('');
    setRegion('ALL');
    setSourceFilter('ALL');
    setExpFilter('ALL');
    setDirectEmailOnly(false);
    setYcOnly(false);
    setVisibleCount(50);
  };

  // Build individually removable active filter chips
  const activeFilterChips: { id: string; label: string; onRemove: () => void }[] = [];
  if (query.trim()) {
    activeFilterChips.push({
      id: 'query',
      label: `Search: "${query.trim()}"`,
      onRemove: () => {
        setQuery('');
        setVisibleCount(50);
      },
    });
  }
  if (region !== 'ALL') {
    activeFilterChips.push({
      id: 'region',
      label: REGION_LABELS[region],
      onRemove: () => {
        setRegion('ALL');
        setVisibleCount(50);
      },
    });
  }
  if (sourceFilter !== 'ALL') {
    activeFilterChips.push({
      id: 'source',
      label: SOURCE_LABELS[sourceFilter],
      onRemove: () => {
        setSourceFilter('ALL');
        setVisibleCount(50);
      },
    });
  }
  if (expFilter !== 'ALL') {
    activeFilterChips.push({
      id: 'exp',
      label: `Exp: ${EXP_LABELS[expFilter]}`,
      onRemove: () => {
        setExpFilter('ALL');
        setVisibleCount(50);
      },
    });
  }
  if (directEmailOnly) {
    activeFilterChips.push({
      id: 'email',
      label: 'Direct email',
      onRemove: () => {
        setDirectEmailOnly(false);
        setVisibleCount(50);
      },
    });
  }
  if (ycOnly) {
    activeFilterChips.push({
      id: 'yc',
      label: 'YC-backed',
      onRemove: () => {
        setYcOnly(false);
        setVisibleCount(50);
      },
    });
  }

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

  // J / K keyboard navigation across the desktop list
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
    <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-5 animate-paper-reveal">
      {/* Compact Spec-Sheet Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--rule-hairline)]">
        <div className="space-y-1">
          <h1 className="font-editorial text-2xl sm:text-3xl font-bold text-[var(--ink-primary)]">
            Startup jobs
          </h1>
          <p className="font-mono-data text-xs text-[var(--ink-muted)]">
            {matches.length.toLocaleString()} live openings · {feedStats?.atsBoardsActive ?? 160} ATS boards &amp; HN
            {formattedFetch ? ` · Synced ${formattedFetch}` : ''}
            {newSinceLastVisit > 0 ? ` · ${newSinceLastVisit} new` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!candidate && (
            <button
              type="button"
              onClick={onGoToCheck}
              className="min-h-[38px] px-3.5 py-2 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Load resume for fit scores</span>
            </button>
          )}
        </div>
      </div>

      {/* Compact Filter Bar */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(50);
              }}
              placeholder="Search company, title, skill, or city…"
              aria-label="Search startup jobs"
              className="w-full min-h-[40px] pl-9 pr-9 py-2 rounded-md bg-[var(--bg-surface)] border border-[var(--rule-strong)] focus:border-[var(--cobalt)] text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setVisibleCount(50);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                aria-label="Clear search query"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div
            className="inline-flex flex-wrap items-center p-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--rule-hairline)] text-xs self-start lg:self-auto"
            role="group"
            aria-label="Filter by region"
          >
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
                aria-pressed={region === opt.id}
                className={`min-h-[34px] px-3 py-1 rounded text-xs transition-colors font-mono-data ${
                  region === opt.id
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] font-semibold'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--ink-secondary)]">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as SourceFilter);
                setVisibleCount(50);
              }}
              aria-label="Filter by source"
              className="min-h-[36px] bg-[var(--bg-surface)] border border-[var(--rule-strong)] rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] outline-none cursor-pointer"
            >
              <option value="ALL" className="bg-[var(--bg-surface)] text-[var(--ink-primary)]">
                All sources ({matches.length.toLocaleString()})
              </option>
              <option value="HN" className="bg-[var(--bg-surface)] text-[var(--ink-primary)]">
                HN Direct ({feedStats?.hnCount ?? '—'})
              </option>
              <option value="ATS" className="bg-[var(--bg-surface)] text-[var(--ink-primary)]">
                ATS boards ({feedStats?.atsCount ?? '—'})
              </option>
            </select>

            <select
              value={expFilter}
              onChange={(e) => {
                setExpFilter(e.target.value as ExperienceFilter);
                setVisibleCount(50);
              }}
              aria-label="Filter by experience"
              className="min-h-[36px] bg-[var(--bg-surface)] border border-[var(--rule-strong)] rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] outline-none cursor-pointer"
            >
              <option value="ALL" className="bg-[var(--bg-surface)] text-[var(--ink-primary)]">Any experience</option>
              <option value="EARLY" className="bg-[var(--bg-surface)] text-[var(--ink-primary)]">0–2 yrs</option>
              <option value="MID" className="bg-[var(--bg-surface)] text-[var(--ink-primary)]">2–5 yrs</option>
              <option value="SENIOR" className="bg-[var(--bg-surface)] text-[var(--ink-primary)]">5+ yrs</option>
            </select>

            <label className="min-h-[36px] px-2 inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-[var(--ink-primary)]">
              <input
                type="checkbox"
                checked={directEmailOnly}
                onChange={(e) => {
                  setDirectEmailOnly(e.target.checked);
                  setVisibleCount(50);
                }}
                className="accent-[var(--cobalt)] rounded"
              />
              <span>Direct email</span>
            </label>

            <label className="min-h-[36px] px-2 inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-[var(--ink-primary)]">
              <input
                type="checkbox"
                checked={ycOnly}
                onChange={(e) => {
                  setYcOnly(e.target.checked);
                  setVisibleCount(50);
                }}
                className="accent-[var(--cobalt)] rounded"
              />
              <span>YC-backed</span>
            </label>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono-data text-[var(--ink-muted)]">
              Showing {visible.length.toLocaleString()} of {filtered.length.toLocaleString()}
            </span>
            {candidate && (
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label="Sort roles"
                className="min-h-[36px] bg-[var(--bg-surface)] border border-[var(--rule-strong)] rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] outline-none cursor-pointer"
              >
                <option value="BEST_FIT" className="bg-[var(--bg-surface)] text-[var(--ink-primary)]">
                  Sort: Best fit
                </option>
                <option value="NEWEST" className="bg-[var(--bg-surface)] text-[var(--ink-primary)]">
                  Sort: Newest
                </option>
              </select>
            )}
          </div>
        </div>

        {/* Visible, individually removable Active Filters bar */}
        {activeFilterChips.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--rule-hairline)]"
            aria-label="Active filters"
          >
            <span className="font-mono-data text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)] mr-1">
              Active filters:
            </span>
            {activeFilterChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={chip.onRemove}
                aria-label={`Remove filter ${chip.label}`}
                className="min-h-[30px] pl-2.5 pr-2 py-1 rounded bg-[var(--cobalt-soft)] border border-[var(--cobalt-border)] text-[var(--cobalt-ink)] hover:border-[var(--cobalt)] font-mono-data text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <span>{chip.label}</span>
                <X className="w-3 h-3 shrink-0" aria-hidden="true" />
              </button>
            ))}
            <button
              type="button"
              onClick={clearAllFilters}
              className="min-h-[30px] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] underline underline-offset-2"
            >
              Clear all
            </button>
          </div>
        )}
      </div>

      {/* SPLIT-PANE JOB WORKBENCH OR ZERO-RESULTS RECOVERY */}
      {filtered.length === 0 ? (
        <div className="card-clean py-14 px-6 text-center space-y-4">
          <div className="space-y-1.5 max-w-md mx-auto">
            <div className="font-mono-data text-[11px] uppercase tracking-[0.06em] text-[var(--ink-muted)]">
              0 matching listings
            </div>
            <h2 className="font-editorial text-xl font-bold text-[var(--ink-primary)]">
              No openings match these filters
            </h2>
            <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
              Remove one of the active filters below or reset to browse all{' '}
              <span className="font-mono-data font-medium text-[var(--ink-primary)]">
                {matches.length.toLocaleString()}
              </span>{' '}
              live startup roles.
            </p>
          </div>

          {activeFilterChips.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {activeFilterChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={chip.onRemove}
                  className="min-h-[34px] px-3 py-1.5 rounded-md border border-[var(--rule-strong)] bg-[var(--bg-recessed)] hover:border-[var(--cobalt)] hover:text-[var(--cobalt-ink)] font-mono-data text-xs font-medium text-[var(--ink-primary)] inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>Remove {chip.label}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={clearAllFilters}
              className="min-h-[42px] px-4 py-2 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs font-semibold transition-colors"
            >
              Clear all filters
            </button>
            {!candidate && (
              <button
                type="button"
                onClick={onGoToCheck}
                className="min-h-[42px] px-4 py-2 rounded-md border border-[var(--rule-strong)] bg-[var(--bg-surface)] hover:border-[var(--ink-primary)] text-[var(--ink-primary)] text-xs font-semibold transition-colors"
              >
                Choose resume to rank roles
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="card-clean grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* LEFT COMPACT LIST (5 cols) — consistent positions for company, source, fit, title, location */}
          <div
            className="lg:col-span-5 lg:border-r border-[var(--rule-hairline)] lg:max-h-[76vh] lg:overflow-y-auto divide-y divide-[var(--rule-hairline)]"
            role="list"
            aria-label="Job listings"
          >
            {visible.map((m) => {
              const { job, score, tier, tierLabel } = m;
              const isSelected = activeMatch?.job.id === job.id;
              const isSaved = savedIds.has(job.id);
              const yoeLabel = formatYoeLabel(job);

              return (
                <article
                  key={job.id}
                  role="listitem"
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => {
                    setSelectedJobId(job.id);
                    if (window.innerWidth < 1024) {
                      onInspectMatch(m, 'post');
                    }
                  }}
                  className={`px-4 py-3.5 cursor-pointer transition-colors border-l-[3px] ${
                    isSelected
                      ? 'bg-[var(--cobalt-soft)] border-l-[var(--cobalt)]'
                      : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-recessed)] border-l-transparent'
                  }`}
                >
                  {/* Row 1 (Consistent slot): Company + Source (left) | Fit (only if resume loaded) + Age (right) */}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-[var(--ink-primary)] truncate">{job.company}</span>
                      <span className="text-[var(--rule-strong)] shrink-0" aria-hidden="true">·</span>
                      <span className="font-mono-data text-[11px] text-[var(--ink-muted)] shrink-0">
                        {getSourceTag(job)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {candidate && (
                        <span
                          className={`font-mono-data px-1.5 py-0.5 rounded text-[11px] font-semibold border leading-none ${
                            tier === 'strong'
                              ? 'bg-[var(--ok-bg)] text-[var(--ok-ink)] border-[var(--ok-border)]'
                              : tier === 'good'
                                ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-ink)] border-[var(--cobalt-border)]'
                                : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--rule-strong)]'
                          }`}
                          title={`${tierLabel} (${score}%)`}
                        >
                          {tierLabel.replace(' fit', '')} · {score}%
                        </span>
                      )}
                      <span className="font-mono-data text-[11px] text-[var(--ink-muted)]">
                        {formatRelativeDate(job.postedAt)}
                      </span>
                    </div>
                  </div>

                  {/* Row 2 (Consistent slot): Title */}
                  <h3
                    className={`text-[14.5px] leading-snug mt-1 line-clamp-2 text-[var(--ink-primary)] ${
                      isSelected ? 'font-bold' : 'font-semibold'
                    }`}
                  >
                    {job.title}
                  </h3>

                  {/* Row 3 (Consistent slot): Location + Salary/YOE (left) | Save button (right) */}
                  <div className="flex items-center justify-between gap-2 mt-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--ink-secondary)] min-w-0">
                      <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
                        <MapPin className="w-3 h-3 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
                        <span className="truncate">{job.location || (job.remote ? 'Remote' : 'Location unlisted')}</span>
                      </span>
                      {job.salary && (
                        <span className="font-mono-data font-medium text-[var(--ink-primary)] shrink-0">
                          {job.salary}
                        </span>
                      )}
                      {yoeLabel && (
                        <span className="font-mono-data text-[11px] text-[var(--ink-muted)] shrink-0">
                          {yoeLabel}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSave(job.id);
                      }}
                      className={`w-8 h-8 rounded flex items-center justify-center shrink-0 transition-colors ${
                        isSaved
                          ? 'text-[var(--cobalt-ink)] bg-[var(--cobalt-soft)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
                      }`}
                      aria-label={isSaved ? `Remove ${job.company} from saved` : `Save ${job.company}`}
                      aria-pressed={isSaved}
                    >
                      <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                </article>
              );
            })}

            {visibleCount < filtered.length && (
              <div className="p-3.5 bg-[var(--bg-recessed)]">
                <button
                  type="button"
                  onClick={() => setVisibleCount((n) => n + 50)}
                  className="w-full min-h-[40px] py-2 rounded-md border border-[var(--rule-strong)] bg-[var(--bg-surface)] hover:border-[var(--ink-primary)] font-mono-data text-xs font-semibold text-[var(--ink-primary)] transition-colors"
                >
                  Load 50 more ({(filtered.length - visibleCount).toLocaleString()} remaining)
                </button>
              </div>
            )}
          </div>

          {/* RIGHT DETAIL PANEL (7 cols, Desktop) */}
          {activeMatch && (
            <aside
              aria-label={`${activeMatch.job.company} — ${activeMatch.job.title}`}
              className="hidden lg:flex lg:col-span-7 flex-col bg-[var(--bg-surface)] lg:max-h-[76vh] overflow-y-auto"
            >
              {/* Header + Priority Apply & Save Bar */}
              <div className="p-6 border-b border-[var(--rule-hairline)] space-y-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
                    <span className="font-semibold text-[var(--ink-primary)]">{activeMatch.job.company}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-data text-[11px]">{getSourceTag(activeMatch.job)}</span>
                    {activeMatch.job.ycBacked && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-data text-[11px] font-medium text-[var(--ink-secondary)]">
                          YC-backed
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-mono-data text-[11px]">
                      <Calendar className="w-3 h-3" aria-hidden="true" />
                      {formatFullDate(activeMatch.job.postedAt)}
                    </span>
                  </div>

                  <h2 className="font-editorial text-2xl font-bold text-[var(--ink-primary)] leading-snug">
                    {activeMatch.job.title}
                  </h2>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-secondary)] pt-0.5">
                    {activeMatch.job.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
                        {activeMatch.job.location}
                      </span>
                    )}
                    {activeMatch.job.salary && (
                      <span className="font-mono-data font-semibold text-[var(--ink-primary)]">
                        {activeMatch.job.salary}
                      </span>
                    )}
                    {formatYoeLabel(activeMatch.job) && (
                      <span className="font-mono-data text-[var(--ink-secondary)]">
                        {formatYoeLabel(activeMatch.job)} experience
                      </span>
                    )}
                  </div>
                </div>

                {/* Primary Actions: Apply & Save take clear priority */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <a
                      href={activeMatch.job.link || activeMatch.job.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] px-5 py-2 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <span>{activeMatch.job.link ? 'Apply' : 'View posting'}</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>

                    <button
                      type="button"
                      onClick={() => onToggleSave(activeMatch.job.id)}
                      aria-pressed={savedIds.has(activeMatch.job.id)}
                      className={`min-h-[42px] px-4 py-2 rounded-md border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors ${
                        savedIds.has(activeMatch.job.id)
                          ? 'bg-[var(--cobalt-soft)] border-[var(--cobalt)] text-[var(--cobalt-ink)]'
                          : 'bg-[var(--bg-surface)] border-[var(--rule-strong)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
                      }`}
                    >
                      <Bookmark
                        className={`w-3.5 h-3.5 ${savedIds.has(activeMatch.job.id) ? 'fill-current' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{savedIds.has(activeMatch.job.id) ? 'Saved' : 'Save'}</span>
                    </button>
                  </div>

                  {/* Subordinate workflow links */}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => onOpenTailorForJob(activeMatch.job.id)}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-recessed)] hover:bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium inline-flex items-center gap-1.5 transition-colors"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--cobalt-ink)]" aria-hidden="true" />
                      <span>Tailor CV</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenPrepForJob(activeMatch.job.id)}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-recessed)] hover:bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium inline-flex items-center gap-1.5 transition-colors"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-[var(--cobalt-ink)]" aria-hidden="true" />
                      <span>Prep</span>
                    </button>

                    <a
                      href={activeMatch.job.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-2 py-1.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] inline-flex items-center gap-1 transition-colors"
                    >
                      <span>Source</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>

              {/* Signature Match Breakdown (strictly when a resume is loaded) + Direct Email */}
              {(candidate || activeMatch.job.contactEmail) && (
                <div className="px-6 py-4 border-b border-[var(--rule-hairline)] space-y-3">
                  {candidate && (
                    <div className="space-y-2">
                      <p className="text-xs text-[var(--ink-secondary)]">{activeMatch.reasonLine}</p>
                      <MatchBreakdown
                        match={activeMatch}
                        variant="detail"
                        onAddSkill={onAddSkill}
                      />
                    </div>
                  )}

                  {activeMatch.job.contactEmail && (
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-md bg-[var(--bg-recessed)] border border-[var(--rule-hairline)] text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Mail className="w-3.5 h-3.5 text-[var(--ok-ink)] shrink-0" aria-hidden="true" />
                        <span className="text-[var(--ink-muted)] shrink-0">Public email:</span>
                        <span className="font-mono-data font-medium text-[var(--ink-primary)] truncate">
                          {activeMatch.job.contactEmail}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyText(activeMatch.job.contactEmail, `em-${activeMatch.job.id}`)}
                        className="text-xs font-semibold text-[var(--cobalt-ink)] hover:underline shrink-0"
                      >
                        {copiedId === `em-${activeMatch.job.id}` ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Sub-tabs */}
              <div className="px-6 pt-3 border-b border-[var(--rule-hairline)] flex items-center gap-6">
                <button
                  type="button"
                  onClick={() => setPaneTab('dossier')}
                  className={`pb-3 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                    paneTab === 'dossier'
                      ? 'border-[var(--cobalt)] text-[var(--ink-primary)]'
                      : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Listing details</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaneTab('sequence')}
                  className={`pb-3 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                    paneTab === 'sequence'
                      ? 'border-[var(--cobalt)] text-[var(--ink-primary)]'
                      : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Direct note</span>
                </button>
              </div>

              {/* Detail Body */}
              <div className="p-6 space-y-4">
                {paneTab === 'dossier' ? (
                  <>
                    {!candidate && activeMatch.jobSkills.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-[var(--rule-hairline)]">
                        <span className="font-mono-data text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)] mr-1">
                          Listed stack:
                        </span>
                        {activeMatch.jobSkills.map((sk) => (
                          <span
                            key={sk}
                            className="font-mono-data px-2 py-0.5 rounded bg-[var(--bg-recessed)] border border-[var(--rule-hairline)] text-[11px] text-[var(--ink-primary)]"
                          >
                            {sk}
                          </span>
                        ))}
                      </div>
                    )}
                    {renderTextWithLinks(activeMatch.job.text)}
                  </>
                ) : (
                  <div className="space-y-4">
                    <div className="inline-flex p-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--rule-hairline)] text-xs">
                      {outreachTouches.map((t, idx) => (
                        <button
                          key={t.day}
                          type="button"
                          onClick={() => setActiveTouchIdx(idx)}
                          className={`px-3 py-1.5 rounded font-mono-data text-[11px] transition-colors ${
                            activeTouchIdx === idx
                              ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] font-semibold'
                              : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium'
                          }`}
                        >
                          Day {t.day} · {idx === 0 ? 'Initial' : idx === 1 ? 'Follow-up' : 'Final'}
                        </button>
                      ))}
                    </div>

                    {activeTouchIdx > 0 && !isPro ? (
                      <div className="p-5 rounded-md bg-[var(--bg-recessed)] border border-[var(--rule-hairline)] space-y-3">
                        <div className="text-xs font-semibold text-[var(--ink-primary)]">Follow-up drafts (Pro)</div>
                        <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                          Unlock Day-4 and Day-9 short follow-up notes tailored to this role with a
                          non-renewing Job Hunt Pass or free Pro Preview.
                        </p>
                        <button
                          type="button"
                          onClick={onOpenPricing}
                          className="min-h-[38px] px-4 py-2 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs font-semibold transition-colors"
                        >
                          View passes &amp; preview
                        </button>
                      </div>
                    ) : (
                      outreachTouches[activeTouchIdx] && (
                        <div className="space-y-3">
                          <div className="px-3.5 py-2.5 rounded-md bg-[var(--bg-recessed)] border border-[var(--rule-hairline)] text-xs">
                            <span className="text-[var(--ink-muted)] mr-2">Subject:</span>
                            <span className="text-[var(--ink-primary)] font-semibold">
                              {outreachTouches[activeTouchIdx].subject}
                            </span>
                          </div>

                          <pre className="p-4 rounded-md bg-[var(--bg-recessed)] border border-[var(--rule-hairline)] text-sm font-sans leading-relaxed text-[var(--ink-primary)] whitespace-pre-wrap">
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
                              className="min-h-[38px] px-4 py-2 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              {copiedId === `seq-${activeMatch.job.id}-${activeTouchIdx}` ? (
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              <span>
                                {copiedId === `seq-${activeMatch.job.id}-${activeTouchIdx}`
                                  ? 'Copied'
                                  : `Copy Day-${outreachTouches[activeTouchIdx].day} note`}
                              </span>
                            </button>

                            {activeMatch.job.contactEmail && (
                              <a
                                href={`mailto:${encodeURIComponent(activeMatch.job.contactEmail)}?subject=${encodeURIComponent(outreachTouches[activeTouchIdx].subject)}&body=${encodeURIComponent(outreachTouches[activeTouchIdx].body)}`}
                                onClick={() => onMarkPitched(activeMatch.job.id)}
                                className="min-h-[38px] px-4 py-2 rounded-md border border-[var(--rule-strong)] bg-[var(--bg-surface)] hover:border-[var(--ink-primary)] text-[var(--ink-primary)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                              >
                                <Mail className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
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

      {/* Quiet Match Digest */}
      <DigestCard
        candidate={candidate}
        topMatches={filtered.slice(0, 5)}
        onSubscribe={onSubscribeDigest}
      />
    </div>
  );
};
