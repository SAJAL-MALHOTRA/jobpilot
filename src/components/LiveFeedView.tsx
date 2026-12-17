// Engineer-built Split-Pane Job Browser.
// Left Pane: Scannable tabular job list with J/K keyboard support & consistent column alignment.
// Right Pane (Desktop): Persistent detail view with Apply/Save priority, MatchBreakdown, Tailor, Prep & Outreach.

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import type { CandidateResume, FeedStats, JobMatchResult, RealJob } from '../types';
import { buildHiringContactLinks } from '../lib/pitchBuilder';
import { compareJobMatches } from '../lib/realityCheck';
import {
  getEligibilityBadge,
  getFreshnessSignal,
  getVisaBadge,
  isUsOnlyRemote,
  type SignalTone,
} from '../lib/jobTruth';
import { DigestCard, type DigestSubscription } from './DigestCard';
import { MatchBreakdown } from './MatchBreakdown';
import { PitchComposer } from './PitchComposer';
import {
  Button,
  Chip,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Tabs,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from './ui';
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
  Check,
  Calendar,
  Users,
  ClipboardList,
  MoreHorizontal,
  HelpCircle,
  Rss,
} from 'lucide-react';

interface LiveFeedViewProps {
  matches: JobMatchResult[];
  candidate: CandidateResume | null;
  senderName?: string;
  onChangeSenderName?: (nextName: string) => void;
  feedStats?: FeedStats;
  fetchedAt: string;
  newSinceLastVisit: number;
  savedIds: Set<string>;
  confirmedPitchJobIds?: Set<string>;
  confirmedPortalJobIds?: Set<string>;
  initialQuery?: string;
  initialRegion?: RegionFilter;
  isPro: boolean;
  onToggleSave: (jobId: string) => void;
  onTrackJob?: (job: RealJob) => void;
  onMarkPitched: (jobId: string, opts?: { isFollowUp?: boolean }) => void;
  onOpenPortalLink?: (jobId: string) => void;
  onMarkPortalApplied?: (jobId: string) => void;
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
    return `${job.minYoe}–${job.maxYoe}y`;
  }
  return `${job.minYoe}+y`;
}

function formatRelativeDate(iso: string, refIso: string): string {
  const posted = Date.parse(iso);
  const ref = refIso ? Date.parse(refIso) : posted;
  if (Number.isNaN(posted) || Number.isNaN(ref)) return '';
  const days = Math.max(0, Math.floor((ref - posted) / 86_400_000));
  if (days === 0) return 'Today';
  if (days === 1) return '1d ago';
  if (days < 30) return `${days}d ago`;
  const d = new Date(posted);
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
      <p
        key={pIdx}
        className="text-sm leading-relaxed whitespace-pre-line max-w-[60ch]"
        style={{ color: 'var(--text-secondary)' }}
      >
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
                  className="underline underline-offset-2 break-all"
                  style={{ color: 'var(--accent-text)' }}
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

function detectDefaultRegion(candidate: CandidateResume | null, initialQuery: string): RegionFilter {
  if (initialQuery.trim()) return 'ALL';
  const locStr = (candidate?.locations ?? []).join(' ');
  if (/\b(india|bengaluru|bangalore|pune|mumbai|hyderabad|delhi|gurugram|gurgaon|noida|chennai|kolkata)\b/i.test(locStr)) {
    return 'INDIA_GLOBAL';
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta') return 'INDIA_GLOBAL';
  } catch {
    // ignore timezone detection errors
  }
  return 'ALL';
}

export const LiveFeedView: React.FC<LiveFeedViewProps> = ({
  matches,
  candidate,
  senderName = '',
  onChangeSenderName,
  feedStats,
  fetchedAt,
  newSinceLastVisit,
  savedIds,
  confirmedPitchJobIds,
  confirmedPortalJobIds,
  initialQuery = '',
  initialRegion,
  isPro,
  onToggleSave,
  onTrackJob,
  onMarkPitched,
  onOpenPortalLink,
  onMarkPortalApplied,
  onInspectMatch,
  onOpenTailorForJob,
  onOpenPrepForJob,
  onGoToCheck,
  onOpenPricing,
  onSubscribeDigest,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [region, setRegion] = useState<RegionFilter>(() => {
    if (initialQuery.trim()) return 'ALL';
    return initialRegion ?? detectDefaultRegion(candidate, initialQuery);
  });
  const hasRemoteApi = Boolean((import.meta.env.VITE_API_BASE_URL ?? '').trim());
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('ALL');
  const [expFilter, setExpFilter] = useState<ExperienceFilter>('ALL');
  const [directEmailOnly, setDirectEmailOnly] = useState(false);
  const [ycOnly, setYcOnly] = useState(false);
  const [onlyFresh, setOnlyFresh] = useState(false);
  const [hideUsOnly, setHideUsOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>(candidate ? 'BEST_FIT' : 'NEWEST');
  const [visibleCount, setVisibleCount] = useState(50);

  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [paneTab, setPaneTab] = useState<'dossier' | 'sequence'>('dossier');
  const [pitchFocusNonce, setPitchFocusNonce] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const detailTabpanelRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());

  const formattedFetch = fetchedAt
    ? new Date(fetchedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : '';

  const { regionScopedTotal, hnSourceCount, atsSourceCount, indiaOnSiteCount } = useMemo(() => {
    let hn = 0;
    let ats = 0;
    let india = 0;
    for (const m of matches) {
      if (m.job.indiaOnSite) india += 1;
      if (region === 'INDIA' && !m.job.indiaOnSite) continue;
      if (region === 'INDIA_GLOBAL' && !m.job.indiaFriendly) continue;
      if (region === 'REMOTE' && !m.job.remote) continue;
      if (m.job.sourceType === 'ats') ats += 1;
      else hn += 1;
    }
    return {
      regionScopedTotal: hn + ats,
      hnSourceCount: hn,
      atsSourceCount: ats,
      indiaOnSiteCount: india,
    };
  }, [matches, region]);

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
      if (onlyFresh && !getFreshnessSignal(job, fetchedAt).isFresh72h) return false;
      if (hideUsOnly && isUsOnlyRemote(job)) return false;

      if (q) {
        const hay = `${job.company} ${job.title} ${job.location} ${job.salary} ${m.jobSkills.join(' ')} ${job.text.slice(0, 600)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortMode === 'NEWEST' || !candidate) {
      return [...list].sort((a, b) => b.job.postedAt.localeCompare(a.job.postedAt));
    }
    return [...list].sort(compareJobMatches);
  }, [matches, query, region, sourceFilter, expFilter, directEmailOnly, ycOnly, onlyFresh, hideUsOnly, fetchedAt, sortMode, candidate]);

  const visible = filtered.slice(0, visibleCount);

  const activeSecondaryFilterCount =
    (sourceFilter !== 'ALL' ? 1 : 0) +
    (expFilter !== 'ALL' ? 1 : 0) +
    (directEmailOnly ? 1 : 0) +
    (ycOnly ? 1 : 0) +
    (onlyFresh ? 1 : 0) +
    (hideUsOnly ? 1 : 0);

  const activeFilterPills: { key: string; label: string; clear: () => void }[] = [];
  if (query.trim()) {
    activeFilterPills.push({ key: 'q', label: `Query: "${query.trim()}"`, clear: () => setQuery('') });
  }
  if (sourceFilter !== 'ALL') {
    activeFilterPills.push({
      key: 'src',
      label: `Source: ${sourceFilter === 'HN' ? 'HN Direct' : 'Public ATS'}`,
      clear: () => setSourceFilter('ALL'),
    });
  }
  if (expFilter !== 'ALL') {
    const eLabel = expFilter === 'EARLY' ? '0–2 yrs' : expFilter === 'MID' ? '2–5 yrs' : '5+ yrs';
    activeFilterPills.push({ key: 'exp', label: `Exp: ${eLabel}`, clear: () => setExpFilter('ALL') });
  }
  if (directEmailOnly) {
    activeFilterPills.push({ key: 'email', label: 'Direct email only', clear: () => setDirectEmailOnly(false) });
  }
  if (ycOnly) {
    activeFilterPills.push({ key: 'yc', label: 'YC-backed only', clear: () => setYcOnly(false) });
  }
  if (onlyFresh) {
    activeFilterPills.push({ key: 'fresh', label: 'Fresh <72h', clear: () => setOnlyFresh(false) });
  }
  if (hideUsOnly) {
    activeFilterPills.push({ key: 'us', label: 'Hide US-only', clear: () => setHideUsOnly(false) });
  }

  const resetAllFilters = () => {
    setQuery('');
    setRegion('ALL');
    setSourceFilter('ALL');
    setExpFilter('ALL');
    setDirectEmailOnly(false);
    setYcOnly(false);
    setOnlyFresh(false);
    setHideUsOnly(false);
    setVisibleCount(50);
  };

  const activeMatch = useMemo(() => {
    if (visible.length === 0) return null;
    if (selectedJobId) {
      const found = visible.find((m) => m.job.id === selectedJobId);
      if (found) return found;
    }
    return visible[0];
  }, [visible, selectedJobId]);

  const activeJobId = activeMatch?.job.id ?? null;

  useEffect(() => {
    if (asideRef.current) {
      asideRef.current.scrollTo({ top: 0 });
    }
  }, [activeJobId]);

  const handleJumpToOutreach = () => {
    setPaneTab('sequence');
    window.requestAnimationFrame(() => {
      const asideEl = asideRef.current;
      const panelEl = detailTabpanelRef.current;
      if (asideEl && panelEl) {
        asideEl.scrollTo({
          top: Math.max(0, panelEl.offsetTop - 16),
          behavior: 'smooth',
        });
      }
      setPitchFocusNonce((n) => n + 1);
    });
  };

  // J / K row navigation + '/' quick search focus
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (visible.length === 0) return;

      if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        const curIdx = visible.findIndex((m) => m.job.id === activeMatch?.job.id);
        const nextIdx = Math.min(visible.length - 1, curIdx + 1);
        const nextId = visible[nextIdx].job.id;
        setSelectedJobId(nextId);
        rowRefs.current.get(nextId)?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        const curIdx = visible.findIndex((m) => m.job.id === activeMatch?.job.id);
        const prevIdx = Math.max(0, curIdx - 1);
        const nextId = visible[prevIdx].job.id;
        setSelectedJobId(nextId);
        rowRefs.current.get(nextId)?.scrollIntoView({ block: 'nearest' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, activeMatch]);

  const handleCopyText = async (text: string, id: string, markJobId?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      if (markJobId) onMarkPitched(markJobId);
      toast.success(markJobId ? 'Outreach draft copied · marked Reached out' : 'Copied to clipboard');
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast.error('Clipboard unavailable in this browser');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-5 animate-paper-reveal">
      {/* Page Header */}
      <div
        className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="space-y-1">
          <div className="font-mono-data text-xs flex flex-wrap items-center gap-2" style={{ color: 'var(--text-muted)' }}>
            <span>{matches.length.toLocaleString()} roles</span>
            <span>·</span>
            <span>{feedStats?.atsBoardsActive ?? 160} public ATS boards + HN</span>
            {formattedFetch && (
              <>
                <span>·</span>
                <span>Updated {formattedFetch}</span>
              </>
            )}
            <span>·</span>
            <a
              href="./feed.xml"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:underline transition-colors"
              style={{ color: 'var(--text-secondary)' }}
              title="RSS 2.0 feed of the latest 60 roles"
            >
              <Rss className="w-3 h-3" />
              <span>RSS</span>
            </a>
          </div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-bold" style={{ color: 'var(--text-primary)' }}>
            Startup Engineering Roles
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {newSinceLastVisit > 0 && (
            <Chip variant="ok">{newSinceLastVisit} new since last visit</Chip>
          )}
          {!candidate && (
            <Button variant="primary" size="sm" onClick={onGoToCheck}>
              <Upload className="w-3.5 h-3.5" />
              <span>Load CV to rank fit</span>
            </Button>
          )}
        </div>
      </div>

      {/* Compact Filter Bar */}
      <div className="space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(50);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  if (query) setQuery('');
                  searchInputRef.current?.blur();
                }
              }}
              placeholder="Filter by company, role, skill, or city…"
              aria-label="Filter jobs"
              className="jp-input min-h-11 sm:min-h-9 !pl-9 !pr-9"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1"
                style={{ color: 'var(--text-muted)' }}
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="hidden sm:inline-flex items-center justify-center absolute right-2.5 top-1/2 -translate-y-1/2 h-5 w-5 rounded border font-mono-data text-[10px] pointer-events-none"
                style={{
                  backgroundColor: 'var(--bg-recessed)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                /
              </kbd>
            )}
          </div>

          <Tabs
            mode="filter"
            ariaLabel="Filter by region"
            value={region}
            onChange={(val) => {
              setRegion(val);
              setVisibleCount(50);
            }}
            options={[
              { id: 'ALL', label: 'All' },
              { id: 'INDIA', label: 'India', count: indiaOnSiteCount },
              { id: 'INDIA_GLOBAL', label: 'India & Global' },
              { id: 'REMOTE', label: 'Remote' },
            ]}
            className="self-start lg:self-auto flex-wrap"
          />
        </div>

        {/* Mobile compact toggle bar for secondary filters */}
        <div className="flex md:hidden items-center justify-between gap-2 text-xs">
          <button
            type="button"
            aria-expanded={mobileFiltersOpen}
            onClick={() => setMobileFiltersOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-11 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              borderColor:
                mobileFiltersOpen || activeSecondaryFilterCount > 0
                  ? 'var(--border-strong)'
                  : 'var(--border-default)',
              backgroundColor:
                mobileFiltersOpen || activeSecondaryFilterCount > 0
                  ? 'var(--bg-recessed)'
                  : 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filters</span>
            {activeSecondaryFilterCount > 0 && (
              <span
                className="font-mono-data text-[10px] px-1.5 py-0.5 rounded-full"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-ink)',
                }}
              >
                {activeSecondaryFilterCount}
              </span>
            )}
          </button>

          <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {visible.length} of {filtered.length.toLocaleString()} roles
          </span>
        </div>

        <div
          className={
            mobileFiltersOpen
              ? 'flex flex-wrap items-center justify-between gap-2.5 text-xs'
              : 'hidden md:flex flex-wrap items-center justify-between gap-2.5 text-xs'
          }
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as SourceFilter);
                setVisibleCount(50);
              }}
              aria-label="Filter by source"
              className="jp-input !w-auto !py-1.5 !px-2.5 !text-xs font-mono-data"
            >
              <option value="ALL">All sources ({regionScopedTotal})</option>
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
              className="jp-input !w-auto !py-1.5 !px-2.5 !text-xs font-mono-data"
            >
              <option value="ALL">Any experience</option>
              <option value="EARLY">0–2 yrs</option>
              <option value="MID">2–5 yrs</option>
              <option value="SENIOR">5+ yrs</option>
            </select>

            <label
              className="inline-flex items-center gap-1.5 cursor-pointer select-none px-2 py-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              <input
                type="checkbox"
                checked={directEmailOnly}
                onChange={(e) => {
                  setDirectEmailOnly(e.target.checked);
                  setVisibleCount(50);
                }}
                className="accent-[var(--accent)]"
              />
              <span>Direct email</span>
            </label>

            <label
              className="inline-flex items-center gap-1.5 cursor-pointer select-none px-2 py-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              <input
                type="checkbox"
                checked={ycOnly}
                onChange={(e) => {
                  setYcOnly(e.target.checked);
                  setVisibleCount(50);
                }}
                className="accent-[var(--accent)]"
              />
              <span>YC-backed</span>
            </label>

            <label
              className="inline-flex items-center gap-1.5 cursor-pointer select-none px-2 py-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              <input
                type="checkbox"
                checked={onlyFresh}
                onChange={(e) => {
                  setOnlyFresh(e.target.checked);
                  setVisibleCount(50);
                }}
                className="accent-[var(--accent)]"
              />
              <span>Fresh &lt;72h</span>
            </label>

            <label
              className="inline-flex items-center gap-1.5 cursor-pointer select-none px-2 py-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              <input
                type="checkbox"
                checked={hideUsOnly}
                onChange={(e) => {
                  setHideUsOnly(e.target.checked);
                  setVisibleCount(50);
                }}
                className="accent-[var(--accent)]"
              />
              <span>Hide US-only</span>
            </label>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline-flex items-center gap-1.5 font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
              <span>{visible.length} of {filtered.length.toLocaleString()} roles</span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Keyboard shortcuts"
                    className="hidden lg:inline-flex items-center justify-center p-1 rounded-full hover:text-[var(--text-primary)] transition-colors"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="text-xs font-mono-data">
                  / Search · J/K Next/Prev role · Esc Clear
                </TooltipContent>
              </Tooltip>
            </span>
            {candidate && (
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label="Sort roles"
                className="jp-input !w-auto !py-1.5 !px-2.5 !text-xs font-mono-data"
              >
                <option value="BEST_FIT">Sort: Best match</option>
                <option value="NEWEST">Sort: Newest</option>
              </select>
            )}
          </div>
        </div>

        {/* Active Individually Removable Filter Chips */}
        {activeFilterPills.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {activeFilterPills.map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={pill.clear}
                className="jp-chip jp-chip-accent hover:opacity-85 transition-opacity"
              >
                <span>{pill.label}</span>
                <X className="w-3 h-3" />
              </button>
            ))}
            <button
              type="button"
              onClick={resetAllFilters}
              className="font-mono-data text-[11px] px-2 py-0.5 hover:underline"
              style={{ color: 'var(--text-muted)' }}
            >
              Clear all
            </button>
          </div>
        )}
      </div>

      {/* SPLIT-PANE JOB DESK */}
      {filtered.length === 0 ? (
        <div className="py-6">
          <EmptyState
            code="0 MATCHING ROLES"
            title="No roles match your current filters"
            description="Clear one or more active filters, broaden your search keywords, or switch back to all regions."
            action={
              <Button variant="primary" size="sm" onClick={resetAllFilters}>
                Reset all filters
              </Button>
            }
          />
        </div>
      ) : (
        <div className="jp-card grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* LEFT LIST (5 cols) */}
          <div
            className="lg:col-span-5 lg:border-r lg:max-h-[76vh] lg:overflow-y-auto divide-y"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {visible.map((m) => {
              const { job, score, tier, matchedSkills, missingSkills } = m;
              const isSelected = activeMatch?.job.id === job.id;
              const isSaved = savedIds.has(job.id);
              const freshness = getFreshnessSignal(job, fetchedAt);
              const eligibility = getEligibilityBadge(job);
              const visa = getVisaBadge(job);

              const inlineSignals: { text: string; tone: SignalTone }[] = [];
              if (freshness.label) {
                inlineSignals.push({ text: freshness.label, tone: freshness.tone });
              }
              if (
                eligibility &&
                (eligibility.eligibility === 'us_only' ||
                  eligibility.eligibility === 'worldwide' ||
                  eligibility.eligibility === 'india_overlap')
              ) {
                inlineSignals.push({ text: eligibility.shortLabel, tone: eligibility.tone });
              } else if (visa && inlineSignals.length < 2) {
                inlineSignals.push({
                  text: visa.signal === 'sponsorship' ? 'Sponsors visa' : 'No sponsorship',
                  tone: visa.tone,
                });
              }

              return (
                <article
                  key={job.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(job.id, el);
                    else rowRefs.current.delete(job.id);
                  }}
                  onClick={() => {
                    setSelectedJobId(job.id);
                    if (window.innerWidth < 1024) {
                      onInspectMatch(m, 'post');
                    }
                  }}
                  className="p-4 cursor-pointer transition-colors border-l-[3px]"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    borderLeftColor: isSelected ? 'var(--accent)' : 'transparent',
                    backgroundColor: isSelected ? 'var(--bg-recessed)' : 'transparent',
                  }}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono-data text-xs font-semibold truncate" style={{ color: 'var(--text-secondary)' }}>
                          {job.company}
                        </span>
                        <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          · {getSourceTag(job)}
                        </span>
                        {job.ycBacked && <Chip variant="warn" className="!py-0 !px-1.5">YC</Chip>}
                        {job.contactEmail && <Chip variant="ok" className="!py-0 !px-1.5">Email</Chip>}
                      </div>
                      <h2
                        className="text-sm font-semibold leading-snug mt-0.5 line-clamp-2"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <button
                          type="button"
                          aria-current={isSelected ? 'true' : undefined}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedJobId(job.id);
                            if (window.innerWidth < 1024) {
                              onInspectMatch(m, 'post');
                            }
                          }}
                          className="text-left hover:underline"
                          style={{ color: 'inherit' }}
                        >
                          {job.title}
                        </button>
                      </h2>
                    </div>

                    <div className="shrink-0 flex flex-col items-end gap-1">
                      {candidate && (
                        m.unlistedStack || m.jobSkills.length === 0 ? (
                          <Chip variant="neutral">
                            {m.roleMatched ? 'Unlisted stack · Role fit' : 'Unlisted stack'}
                          </Chip>
                        ) : (
                          <Chip variant={tier === 'strong' ? 'ok' : tier === 'good' ? 'accent' : 'neutral'}>
                            {score}%
                          </Chip>
                        )
                      )}
                      <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {formatRelativeDate(job.postedAt, fetchedAt)}
                      </span>
                    </div>
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1.5 text-xs"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {job.location && (
                      <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span className="truncate">{job.location}</span>
                      </span>
                    )}
                    {job.salary && (
                      <span className="font-mono-data text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {job.salary}
                      </span>
                    )}
                    {formatYoeLabel(job) && (
                      <span className="font-mono-data text-[11px]">{formatYoeLabel(job)}</span>
                    )}
                    {inlineSignals.slice(0, 2).map((sig) => (
                      <span
                        key={sig.text}
                        className="font-mono-data text-[11px] font-medium"
                        style={{
                          color:
                            sig.tone === 'ok'
                              ? 'var(--ok-fg)'
                              : sig.tone === 'warn'
                                ? 'var(--warn-fg)'
                                : 'var(--text-muted)',
                        }}
                      >
                        {sig.text}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-2.5">
                    <div className="flex flex-wrap items-center gap-1 min-w-0">
                      {candidate ? (
                        <>
                          {matchedSkills.slice(0, 3).map((sk) => (
                            <Chip key={sk} variant="ok">{sk}</Chip>
                          ))}
                          {missingSkills.slice(0, 2).map((sk) => (
                            <Chip key={sk}>{sk}</Chip>
                          ))}
                        </>
                      ) : (
                        m.jobSkills.slice(0, 4).map((sk) => (
                          <Chip key={sk}>{sk}</Chip>
                        ))
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSave(job.id);
                      }}
                      className="min-h-11 min-w-11 md:min-h-8 md:min-w-8 flex items-center justify-center rounded-sm shrink-0 transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ color: isSaved ? 'var(--accent-text)' : 'var(--text-muted)' }}
                      aria-label={isSaved ? 'Remove from Tracker' : 'Track job'}
                    >
                      <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                </article>
              );
            })}

            {visibleCount < filtered.length && (
              <div className="p-3.5 text-center">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setVisibleCount((n) => n + 50)}
                  className="w-full"
                >
                  Show 50 more ({(filtered.length - visibleCount).toLocaleString()} remaining)
                </Button>
              </div>
            )}
          </div>

          {/* RIGHT DETAIL PANEL (7 cols, Desktop) */}
          {activeMatch && (
            <aside
              ref={asideRef}
              className="relative hidden lg:flex lg:col-span-7 flex-col lg:max-h-[76vh] overflow-y-auto"
              style={{ backgroundColor: 'var(--bg-surface)' }}
            >
              <div
                className="p-6 border-b space-y-4"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {activeMatch.job.company}
                    </span>
                    <span>·</span>
                    <span>{getSourceTag(activeMatch.job)}</span>
                    {activeMatch.job.ycBacked && <Chip variant="warn">YC-backed</Chip>}
                  </div>
                  <h2
                    className="font-editorial text-xl sm:text-2xl font-bold leading-snug"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {activeMatch.job.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs pt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {activeMatch.job.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        {activeMatch.job.location}
                      </span>
                    )}
                    {activeMatch.job.salary && <Chip>{activeMatch.job.salary}</Chip>}
                    {formatYoeLabel(activeMatch.job) && <Chip>{formatYoeLabel(activeMatch.job)} exp</Chip>}
                    <span className="inline-flex items-center gap-1 font-mono-data">
                      <Calendar className="w-3.5 h-3.5" />
                      Posted {formatFullDate(activeMatch.job.postedAt)}
                    </span>
                    {(() => {
                      const activeFreshness = getFreshnessSignal(activeMatch.job, fetchedAt);
                      const activeEligibility = getEligibilityBadge(activeMatch.job);
                      const activeVisa = getVisaBadge(activeMatch.job);
                      return (
                        <>
                          {activeFreshness.label && (
                            <Chip variant={activeFreshness.tone}>{activeFreshness.label}</Chip>
                          )}
                          {activeEligibility && (
                            <Chip variant={activeEligibility.tone}>{activeEligibility.label}</Chip>
                          )}
                          {activeVisa && (
                            <Chip variant={activeVisa.tone}>{activeVisa.label}</Chip>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Action Row: Apply / Cold Pitch & Track clearly prioritized */}
                <div className="flex flex-wrap items-center gap-2">
                  {(() => {
                    const preferColdPitch = Boolean(
                      activeMatch.job.contactEmail ||
                        activeMatch.job.sourceType === 'hn' ||
                        !activeMatch.job.link,
                    );
                    return (
                      <>
                        {preferColdPitch && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={handleJumpToOutreach}
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span>Cold Pitch</span>
                          </Button>
                        )}
                        {activeMatch.job.link && (
                          <Button
                            variant={preferColdPitch ? 'secondary' : 'primary'}
                            size="sm"
                            asChild
                          >
                            <a
                              href={activeMatch.job.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => onOpenPortalLink?.(activeMatch.job.id)}
                            >
                              <span>Apply on Portal</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </Button>
                        )}
                      </>
                    );
                  })()}

                  {savedIds.has(activeMatch.job.id) ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        onTrackJob ? onTrackJob(activeMatch.job) : onToggleSave(activeMatch.job.id)
                      }
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Tracked</span>
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        onTrackJob ? onTrackJob(activeMatch.job) : onToggleSave(activeMatch.job.id)
                      }
                    >
                      <ClipboardList className="w-3.5 h-3.5" />
                      <span>Track this</span>
                    </Button>
                  )}

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" aria-label="More role actions">
                        <MoreHorizontal className="w-4 h-4" />
                        <span>More</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      {activeMatch.job.link && onMarkPortalApplied && (
                        <DropdownMenuItem
                          onSelect={() => onMarkPortalApplied(activeMatch.job.id)}
                          className="items-center"
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {confirmedPortalJobIds?.has(activeMatch.job.id)
                              ? 'Portal application logged'
                              : 'Log portal application'}
                          </span>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        onSelect={() => onOpenTailorForJob(activeMatch.job.id)}
                        className="items-center"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                        <span>Tailor CV</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => onOpenPrepForJob(activeMatch.job.id)}
                        className="items-center"
                      >
                        <BookOpen className="w-3.5 h-3.5 shrink-0" />
                        <span>Interview Prep</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild className="items-center">
                        <a
                          href={activeMatch.job.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span>Original post</span>
                        </a>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {/* Shared Match Breakdown when resume is loaded */}
                {candidate && <MatchBreakdown match={activeMatch} />}

                {activeMatch.job.contactEmail ? (
                  <div
                    className="flex items-center justify-between gap-2 px-3.5 py-2 border-l-2 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-recessed)',
                      borderColor: 'var(--ok-fg)',
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Mail className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ok-fg)' }} />
                      <span className="font-mono-data font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                        {activeMatch.job.contactEmail}
                      </span>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleCopyText(activeMatch.job.contactEmail, `em-${activeMatch.job.id}`)}
                    >
                      {copiedId === `em-${activeMatch.job.id}` ? 'Copied' : 'Copy email'}
                    </Button>
                  </div>
                ) : (
                  (() => {
                    const links = buildHiringContactLinks(activeMatch.job);
                    return (
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-l-2 text-xs"
                        style={{
                          backgroundColor: 'var(--bg-recessed)',
                          borderColor: 'var(--accent)',
                        }}
                      >
                        <div className="flex items-center gap-2 min-w-0" style={{ color: 'var(--text-secondary)' }}>
                          <Users className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                          <span className="truncate">Find who&apos;s hiring at {activeMatch.job.company}:</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button variant="secondary" size="sm" asChild>
                            <a href={links.linkedinPeopleUrl} target="_blank" rel="noopener noreferrer">
                              <span>LinkedIn Managers</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </Button>
                          <Button variant="ghost" size="sm" asChild>
                            <a href={links.xSearchUrl} target="_blank" rel="noopener noreferrer">
                              <span>X</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </Button>
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>

              {/* Detail Sub-tabs */}
              <div
                className="px-6 py-3 border-b flex items-center justify-between"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <Tabs
                  ariaLabel="Role details or cold pitch"
                  panelId="feed-detail-tabpanel"
                  value={paneTab}
                  onChange={setPaneTab}
                  options={[
                    { id: 'dossier', label: 'Role & Fit' },
                    { id: 'sequence', label: 'Cold Pitch' },
                  ]}
                />
              </div>

              {/* Detail Body */}
              <div
                id="feed-detail-tabpanel"
                ref={detailTabpanelRef}
                role="tabpanel"
                className="p-6 space-y-4 scroll-mt-4"
              >
                {paneTab === 'dossier' ? (
                  renderTextWithLinks(activeMatch.job.text)
                ) : (
                  <PitchComposer
                    key={activeMatch.job.id}
                    idPrefix={`feed-${activeMatch.job.id}`}
                    match={activeMatch}
                    candidate={candidate}
                    senderName={senderName}
                    onChangeSenderName={onChangeSenderName}
                    isPro={isPro}
                    onOpenPricing={onOpenPricing}
                    onMarkPitched={onMarkPitched}
                    hasConfirmedPitch={confirmedPitchJobIds?.has(activeMatch.job.id) ?? false}
                    rows={10}
                    focusGuardNonce={pitchFocusNonce}
                  />
                )}
              </div>
            </aside>
          )}
        </div>
      )}

      {/* Email Digest Card — shown only when a real backend API is wired */}
      {hasRemoteApi && (
        <DigestCard
          candidate={candidate}
          topMatches={filtered.slice(0, 5)}
          onSubscribe={onSubscribeDigest}
        />
      )}
    </div>
  );
};
