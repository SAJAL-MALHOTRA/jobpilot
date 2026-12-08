import { useState, useEffect, useMemo, lazy, Suspense, useRef } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import type {
  ActiveScreen,
  CandidateResume,
  JobMatchResult,
  JobsFeedPayload,
  SavedJobEntry,
  SavedStatus,
} from './types';
import { generateRealityCheck } from './lib/realityCheck';
import { extractSkillsFromText } from './lib/resumeDetector';
import { captureReferralParam, trackEvent } from './lib/analytics';
import { subscribeToDigest, submitStartupClaim } from './lib/platformClient';
import { EASE_EXPO } from './lib/motionTokens';
import { RealityCheckView } from './components/RealityCheckView';
import { LiveFeedView } from './components/LiveFeedView';
import { SavedJobsView } from './components/SavedJobsView';
import type { StartupClaimInput } from './components/FounderPortalView';
import type { DigestSubscription } from './components/DigestCard';
import { JobDetailSheet } from './components/JobDetailSheet';
import { PrivacyModal } from './components/PrivacyModal';
import {
  ChevronDown,
  SlidersHorizontal,
  BookOpen,
  Scale,
  BarChart3,
  Building2,
  Menu,
  X,
  RefreshCw,
  AlertCircle,
  Sun,
  Moon,
} from 'lucide-react';

// Code-split Pro studios & secondary screens for snappy initial paint
const ResumeTailorView = lazy(() =>
  import('./components/ResumeTailorView').then((m) => ({ default: m.ResumeTailorView })),
);
const InterviewPrepView = lazy(() =>
  import('./components/InterviewPrepView').then((m) => ({ default: m.InterviewPrepView })),
);
const CompNegotiatorView = lazy(() =>
  import('./components/CompNegotiatorView').then((m) => ({ default: m.CompNegotiatorView })),
);
const MarketIndexView = lazy(() =>
  import('./components/MarketIndexView').then((m) => ({ default: m.MarketIndexView })),
);
const FounderPortalView = lazy(() =>
  import('./components/FounderPortalView').then((m) => ({ default: m.FounderPortalView })),
);
const PricingModal = lazy(() =>
  import('./components/PricingModal').then((m) => ({ default: m.PricingModal })),
);

const LS_RESUME = 'jobpilot_v3_resume';
const LS_SAVED = 'jobpilot_v3_saved';
const LS_LAST_VISIT = 'jobpilot_v3_last_visit';
const LS_PRO_PREVIEW = 'jobpilot_v3_pro_preview';
const LS_THEME = 'jobpilot_v3_theme';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function App() {
  const [screen, setScreen] = useState<ActiveScreen>('CHECK');
  const [feed, setFeed] = useState<JobsFeedPayload | null>(null);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [feedAttempt, setFeedAttempt] = useState(0);

  const [candidate, setCandidate] = useState<CandidateResume | null>(() =>
    readJson<CandidateResume | null>(LS_RESUME, null),
  );
  const [savedEntries, setSavedEntries] = useState<SavedJobEntry[]>(() =>
    readJson<SavedJobEntry[]>(LS_SAVED, []),
  );
  const [isPro, setIsPro] = useState<boolean>(() => readJson<boolean>(LS_PRO_PREVIEW, false));
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem(LS_THEME);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignore
    }
    return typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light';
  });

  const [previousVisitIso] = useState<string | null>(() => localStorage.getItem(LS_LAST_VISIT));

  const [inspected, setInspected] = useState<{ jobId: string; initialView: 'post' | 'pitch' } | null>(null);
  const [studioJobId, setStudioJobId] = useState<string | null>(null);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isPricingOpen, setIsPricingOpen] = useState(false);
  const [isToolsOpen, setIsToolsOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [feedPresetQuery, setFeedPresetQuery] = useState<{ q: string; nonce: number }>({ q: '', nonce: 0 });
  const toolsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark ? '#0B0D11' : '#F8F7F4');
    try {
      localStorage.setItem(LS_THEME, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    captureReferralParam();
  }, []);

  // Close mobile drawer on Esc / desktop resize & lock body scroll while open
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileMenuOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth >= 768) setIsMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [isMobileMenuOpen]);

  // Close Tools popover on outside click or Esc
  useEffect(() => {
    if (!isToolsOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) {
        setIsToolsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsToolsOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [isToolsOpen]);

  // Fetch real multi-source startup jobs JSON (supports manual retry via feedAttempt)
  useEffect(() => {
    let cancelled = false;
    fetch('./jobs.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<JobsFeedPayload>;
      })
      .then((data) => {
        if (!cancelled) {
          setFeed(data);
          setFeedError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFeedError('Could not load today’s startup feed. Check your connection and try again.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [feedAttempt]);

  const handleRetryFeed = () => {
    setFeedError(null);
    setFeed(null);
    setFeedAttempt((n) => n + 1);
  };

  useEffect(() => {
    try {
      if (candidate) localStorage.setItem(LS_RESUME, JSON.stringify(candidate));
      else localStorage.removeItem(LS_RESUME);
    } catch {
      // ignore
    }
  }, [candidate]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_SAVED, JSON.stringify(savedEntries));
    } catch {
      // ignore
    }
  }, [savedEntries]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_PRO_PREVIEW, JSON.stringify(isPro));
    } catch {
      // ignore
    }
  }, [isPro]);

  useEffect(() => {
    if (feed?.fetchedAt) {
      try {
        localStorage.setItem(LS_LAST_VISIT, new Date().toISOString());
      } catch {
        // ignore
      }
    }
  }, [feed?.fetchedAt]);

  const jobs = useMemo(() => feed?.jobs ?? [], [feed]);

  const newSinceLastVisit = useMemo(() => {
    if (!previousVisitIso || jobs.length === 0) return 0;
    const prevMs = new Date(previousVisitIso).getTime();
    if (Number.isNaN(prevMs)) return 0;
    return jobs.filter((j) => new Date(j.postedAt).getTime() > prevMs).length;
  }, [jobs, previousVisitIso]);

  const report = useMemo(() => {
    if (!candidate || jobs.length === 0) return null;
    return generateRealityCheck(candidate, jobs);
  }, [candidate, jobs]);

  const allMatches = useMemo<JobMatchResult[]>(() => {
    if (report) return report.matches;
    return jobs.map((job) => {
      const jobSkills = job.skills ?? extractSkillsFromText(`${job.title} ${job.text}`);
      return {
        job,
        score: 0,
        tier: 'stretch',
        tierLabel: 'Stretch',
        jobSkills,
        matchedSkills: [],
        missingSkills: jobSkills,
        roleMatched: false,
        reasonLine: '',
      };
    });
  }, [report, jobs]);

  const matchById = useMemo(() => {
    const map = new Map<string, JobMatchResult>();
    for (const m of allMatches) map.set(m.job.id, m);
    return map;
  }, [allMatches]);

  const savedIds = useMemo(() => new Set(savedEntries.map((s) => s.jobId)), [savedEntries]);

  const handleAddSkill = (skill: string) => {
    setCandidate((prev) => {
      if (!prev) return prev;
      if (prev.skills.some((s) => s.toLowerCase() === skill.toLowerCase())) return prev;
      return { ...prev, skills: [...prev.skills, skill] };
    });
  };

  const handleRemoveSkill = (skill: string) => {
    setCandidate((prev) => {
      if (!prev) return prev;
      return { ...prev, skills: prev.skills.filter((s) => s !== skill) };
    });
  };

  const handleToggleSave = (jobId: string) => {
    setSavedEntries((prev) => {
      if (prev.some((e) => e.jobId === jobId)) {
        return prev.filter((e) => e.jobId !== jobId);
      }
      return [{ jobId, savedAt: new Date().toISOString(), status: 'saved', notes: '' }, ...prev];
    });
  };

  const handleMarkPitched = (jobId: string) => {
    setSavedEntries((prev) => {
      const existing = prev.find((e) => e.jobId === jobId);
      if (existing) {
        return prev.map((e) => (e.jobId === jobId && e.status === 'saved' ? { ...e, status: 'pitched' } : e));
      }
      return [{ jobId, savedAt: new Date().toISOString(), status: 'pitched', notes: '' }, ...prev];
    });
  };

  const handleUpdateStatus = (jobId: string, status: SavedStatus) => {
    setSavedEntries((prev) => prev.map((e) => (e.jobId === jobId ? { ...e, status } : e)));
  };

  const handleUpdateNotes = (jobId: string, notes: string) => {
    setSavedEntries((prev) => prev.map((e) => (e.jobId === jobId ? { ...e, notes } : e)));
  };

  const handleRemoveSaved = (jobId: string) => {
    setSavedEntries((prev) => prev.filter((e) => e.jobId !== jobId));
  };

  const handleClearLocalData = () => {
    setCandidate(null);
    setSavedEntries([]);
    setIsPro(false);
    try {
      localStorage.removeItem(LS_RESUME);
      localStorage.removeItem(LS_SAVED);
      localStorage.removeItem(LS_LAST_VISIT);
      localStorage.removeItem(LS_PRO_PREVIEW);
      localStorage.removeItem('jobpilot_v3_digest');
      localStorage.removeItem('jobpilot_v3_digest_subscription');
      localStorage.removeItem('jobpilot_v3_claims');
      localStorage.removeItem('jobpilot_v3_prep_state');
    } catch {
      // ignore
    }
  };

  const handleJumpToFeedWithQuery = (q: string) => {
    setFeedPresetQuery((prev) => ({ q, nonce: prev.nonce + 1 }));
    setScreen('FEED');
  };

  const handleOpenTailorForJob = (jobId: string) => {
    setStudioJobId(jobId);
    setScreen('TAILOR');
  };

  const handleOpenPrepForJob = (jobId: string) => {
    setStudioJobId(jobId);
    setScreen('PREP');
  };

  const handleSubscribeDigest = async (
    sub: DigestSubscription,
  ): Promise<{ ok: boolean; mode: 'api' | 'local'; message?: string }> => {
    const res = await subscribeToDigest({
      email: sub.email,
      region: sub.region,
      frequency: sub.frequency,
      skills: sub.skills,
      roles: candidate?.roles ?? [],
    });
    return {
      ok: res.ok,
      mode: res.mode === 'remote' ? 'api' : 'local',
      message: res.error,
    };
  };

  const handleSubmitStartupClaim = async (
    claim: StartupClaimInput,
  ): Promise<{ ok: boolean; mode: 'api' | 'local'; error?: string }> => {
    const res = await submitStartupClaim({
      companyName: claim.companyName,
      founderEmail: claim.workEmail,
      websiteUrl: claim.website,
      atsProvider: claim.atsProvider === 'direct' ? 'none' : claim.atsProvider,
      atsSlug: claim.atsSlug,
      roleSalary: claim.salaryBand,
      roleTitle: claim.mustHaveSkills.length > 0 ? `Must-have: ${claim.mustHaveSkills.join(', ')}` : undefined,
    });
    return {
      ok: res.ok,
      mode: res.mode === 'remote' ? 'api' : 'local',
      error: res.error,
    };
  };

  const inspectedMatch = inspected ? (matchById.get(inspected.jobId) ?? null) : null;
  const isToolActive = ['TAILOR', 'PREP', 'OFFERS', 'INDEX', 'FOUNDERS'].includes(screen);
  const navigateTo = (next: ActiveScreen) => {
    setScreen(next);
    setIsToolsOpen(false);
    setIsMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)] transition-colors duration-150">
      {/* SPEC-SHEET / TERMINAL HEADER ALIGNED TO SHARED 1200px GRID */}
      <header className="sticky top-0 z-40 bg-[var(--bg-surface)] border-b border-[var(--rule-hairline)] no-print">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 h-15 flex items-center justify-between gap-4">
          {/* Brand */}
          <button
            type="button"
            onClick={() => navigateTo('CHECK')}
            className="flex items-center gap-2.5 group shrink-0 min-h-[44px]"
          >
            <span className="w-7 h-7 rounded bg-[var(--cobalt)] text-white font-editorial font-bold text-sm flex items-center justify-center">
              J
            </span>
            <span className="font-editorial text-[17px] font-bold text-[var(--ink-primary)] tracking-tight">
              JobPilot
            </span>
          </button>

          {/* Desktop Navigation: Match, Jobs, Saved, Tools */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1">
            {(
              [
                { id: 'CHECK', label: 'Match' },
                { id: 'FEED', label: 'Jobs', count: jobs.length },
                { id: 'SAVED', label: 'Saved', badge: savedEntries.length },
              ] as const
            ).map((item) => {
              const active = screen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`min-h-[38px] px-3 py-1.5 rounded-md text-sm transition-colors inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-ink)] font-semibold'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] font-medium'
                  }`}
                >
                  <span>{item.label}</span>
                  {'count' in item && item.count > 0 && (
                    <span className="font-mono-data text-xs text-[var(--ink-muted)]">
                      {item.count.toLocaleString()}
                    </span>
                  )}
                  {'badge' in item && item.badge > 0 && (
                    <span className="font-mono-data px-1.5 py-0.5 rounded bg-[var(--cobalt-soft)] border border-[var(--cobalt-border)] text-[var(--cobalt-ink)] text-[11px] font-semibold leading-none">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Tools Dropdown (floating surface carries shadow) */}
            <div ref={toolsRef} className="relative">
              <button
                type="button"
                onClick={() => setIsToolsOpen((v) => !v)}
                aria-expanded={isToolsOpen}
                className={`min-h-[38px] px-3 py-1.5 rounded-md text-sm transition-colors inline-flex items-center gap-1 ${
                  isToolActive || isToolsOpen
                    ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-ink)] font-semibold'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] font-medium'
                }`}
              >
                <span>Tools</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    isToolsOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              <AnimatePresence>
                {isToolsOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 3 }}
                    transition={{ duration: 0.14, ease: EASE_EXPO }}
                    className="absolute right-0 mt-2 w-64 origin-top-right rounded-lg surface-float p-1.5 z-50"
                  >
                    <button
                      type="button"
                      onClick={() => navigateTo('TAILOR')}
                      className="w-full text-left px-3 py-2.5 rounded-md hover:bg-[var(--bg-recessed)] flex items-start gap-2.5 transition-colors"
                    >
                      <SlidersHorizontal className="w-4 h-4 text-[var(--cobalt-ink)] mt-0.5 shrink-0" aria-hidden="true" />
                      <div>
                        <div className="text-xs font-semibold text-[var(--ink-primary)]">ATS Resume Tailor</div>
                        <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">Reorder bullets &amp; export clean PDF</p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => navigateTo('PREP')}
                      className="w-full text-left px-3 py-2.5 rounded-md hover:bg-[var(--bg-recessed)] flex items-start gap-2.5 transition-colors"
                    >
                      <BookOpen className="w-4 h-4 text-[var(--cobalt-ink)] mt-0.5 shrink-0" aria-hidden="true" />
                      <div>
                        <div className="text-xs font-semibold text-[var(--ink-primary)]">Interview Prep</div>
                        <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">Drill missing skills &amp; rubrics</p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => navigateTo('OFFERS')}
                      className="w-full text-left px-3 py-2.5 rounded-md hover:bg-[var(--bg-recessed)] flex items-start gap-2.5 transition-colors"
                    >
                      <Scale className="w-4 h-4 text-[var(--cobalt-ink)] mt-0.5 shrink-0" aria-hidden="true" />
                      <div>
                        <div className="text-xs font-semibold text-[var(--ink-primary)]">Offer &amp; ESOP Calculator</div>
                        <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">Compare cash vs equity scenarios</p>
                      </div>
                    </button>

                    <div className="my-1.5 border-t border-[var(--rule-hairline)]" />

                    <button
                      type="button"
                      onClick={() => navigateTo('INDEX')}
                      className="w-full text-left px-3 py-2 rounded-md hover:bg-[var(--bg-recessed)] flex items-center gap-2.5 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors"
                    >
                      <BarChart3 className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
                      <span>Hiring Trends Index</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => navigateTo('FOUNDERS')}
                      className="w-full text-left px-3 py-2 rounded-md hover:bg-[var(--bg-recessed)] flex items-center gap-2.5 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors"
                    >
                      <Building2 className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
                      <span>For Founders</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </nav>

          {/* Right Controls: Theme Toggle + Passes + Mobile Menu */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Switch to light spec-sheet theme' : 'Switch to dark terminal theme'}
              title={theme === 'dark' ? 'Light theme' : 'Dark terminal theme'}
              className="min-h-[38px] min-w-[38px] sm:px-2.5 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-recessed)] hover:border-[var(--rule-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
              <span className="hidden sm:inline font-mono-data text-[11px] font-medium">
                {theme === 'dark' ? 'Light' : 'Dark'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsPricingOpen(true)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                isPro
                  ? 'bg-[var(--ok-bg)] text-[var(--ok-ink)] border border-[var(--ok-border)]'
                  : 'border border-[var(--rule-strong)] bg-[var(--bg-surface)] hover:border-[var(--ink-primary)] text-[var(--ink-primary)]'
              }`}
            >
              {isPro ? 'Pro active' : 'Passes'}
            </button>

            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((v) => !v)}
              aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={isMobileMenuOpen}
              className="md:hidden w-11 h-11 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] inline-flex items-center justify-center transition-colors"
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer (Floating surface, >=44px touch targets) */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden no-print">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setIsMobileMenuOpen(false)}
              className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
              aria-hidden="true"
            />
            <motion.nav
              aria-label="Mobile navigation"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: EASE_EXPO }}
              className="relative z-10 mx-4 mt-3 rounded-lg surface-float p-3 space-y-1"
            >
              <div className="flex items-center justify-between px-2 pb-2 mb-1 border-b border-[var(--rule-hairline)]">
                <span className="font-editorial text-sm font-bold text-[var(--ink-primary)]">Navigation</span>
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="w-11 h-11 -mr-1 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink-primary)] inline-flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {(
                [
                  { id: 'CHECK', label: 'Match' },
                  { id: 'FEED', label: `Jobs (${jobs.length.toLocaleString()})` },
                  { id: 'SAVED', label: `Saved (${savedEntries.length})` },
                  { id: 'TAILOR', label: 'ATS Resume Tailor' },
                  { id: 'PREP', label: 'Interview Prep' },
                  { id: 'OFFERS', label: 'Offer & ESOP Calculator' },
                  { id: 'INDEX', label: 'Hiring Trends Index' },
                  { id: 'FOUNDERS', label: 'For Founders' },
                ] as { id: ActiveScreen; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`w-full min-h-[44px] text-left px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                    screen === item.id
                      ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-ink)] font-semibold'
                      : 'text-[var(--ink-primary)] hover:bg-[var(--bg-recessed)]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </motion.nav>
          </div>
        )}
      </AnimatePresence>

      {/* MAIN CONTENT */}
      <main className="flex-1">
        {feedError ? (
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-16">
            <div className="card-clean max-w-lg mx-auto p-6 sm:p-8 space-y-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-[var(--danger-ink)] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1.5">
                  <h1 className="font-editorial text-xl font-bold text-[var(--ink-primary)]">
                    Unable to load startup feed
                  </h1>
                  <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">{feedError}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleRetryFeed}
                  className="min-h-[42px] px-4 py-2 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry loading feed</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsPrivacyOpen(true)}
                  className="min-h-[42px] px-4 py-2 rounded-md border border-[var(--rule-strong)] bg-[var(--bg-surface)] hover:border-[var(--ink-primary)] text-[var(--ink-primary)] text-xs font-semibold transition-colors"
                >
                  Inspect data sources
                </button>
              </div>
            </div>
          </div>
        ) : !feed ? (
          <div
            className="max-w-[1200px] mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-6"
            aria-busy="true"
            aria-label="Loading startup job feed"
          >
            <div className="pb-5 border-b border-[var(--rule-hairline)] space-y-3">
              <div className="h-9 sm:h-11 w-4/5 max-w-2xl rounded bg-[var(--bg-subtle)]" />
              <div className="h-4 w-full max-w-xl rounded bg-[var(--bg-subtle)]" />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 card-clean p-6 space-y-4">
                <div className="h-4 w-40 rounded bg-[var(--bg-subtle)]" />
                <div className="h-44 rounded-md bg-[var(--bg-recessed)] border border-dashed border-[var(--rule-strong)]" />
                <div className="h-4 w-2/3 rounded bg-[var(--bg-subtle)]" />
              </div>
              <div className="lg:col-span-5 card-clean p-6 space-y-4">
                <div className="h-4 w-36 rounded bg-[var(--bg-subtle)]" />
                <div className="h-20 rounded bg-[var(--bg-recessed)]" />
                <div className="h-16 rounded bg-[var(--bg-recessed)]" />
                <p className="font-mono-data text-xs text-[var(--ink-muted)] pt-1">
                  Loading live startup roles…
                </p>
              </div>
            </div>
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-16">
                <div className="card-clean p-8 text-center">
                  <p className="font-mono-data text-xs text-[var(--ink-muted)]">Loading workspace…</p>
                </div>
              </div>
            }
          >
            {screen === 'CHECK' && (
              <RealityCheckView
                candidate={candidate}
                report={report}
                jobs={jobs}
                totalJobs={jobs.length}
                feedStats={feed.stats}
                fetchedAt={feed.fetchedAt}
                savedIds={savedIds}
                onToggleSave={handleToggleSave}
                onSetCandidate={setCandidate}
                onAddSkill={handleAddSkill}
                onRemoveSkill={handleRemoveSkill}
                onGoToFeed={() => setScreen('FEED')}
                onOpenPrivacy={() => setIsPrivacyOpen(true)}
                onInspectMatch={(m) => {
                  trackEvent('job_opened', { sourceType: m.job.sourceType ?? 'hn', from: 'check' });
                  setInspected({ jobId: m.job.id, initialView: 'post' });
                }}
                onInspectRawJob={(job) => {
                  trackEvent('job_opened', { sourceType: job.sourceType ?? 'hn', from: 'hero_ticker' });
                  setInspected({ jobId: job.id, initialView: 'post' });
                }}
                onOpenTailorForJob={handleOpenTailorForJob}
                onOpenPrepForJob={handleOpenPrepForJob}
                onOpenOfferLab={() => setScreen('OFFERS')}
              />
            )}

            {screen === 'FEED' && (
              <LiveFeedView
                key={feedPresetQuery.nonce}
                matches={allMatches}
                candidate={candidate}
                feedStats={feed.stats}
                fetchedAt={feed.fetchedAt}
                newSinceLastVisit={newSinceLastVisit}
                savedIds={savedIds}
                initialQuery={feedPresetQuery.q}
                isPro={isPro}
                onToggleSave={handleToggleSave}
                onMarkPitched={handleMarkPitched}
                onAddSkill={handleAddSkill}
                onInspectMatch={(m, initialView = 'post') => {
                  trackEvent('job_opened', { sourceType: m.job.sourceType ?? 'hn', from: 'feed' });
                  setInspected({ jobId: m.job.id, initialView });
                }}
                onOpenTailorForJob={handleOpenTailorForJob}
                onOpenPrepForJob={handleOpenPrepForJob}
                onGoToCheck={() => setScreen('CHECK')}
                onOpenPricing={() => setIsPricingOpen(true)}
                onSubscribeDigest={handleSubscribeDigest}
              />
            )}

            {screen === 'TAILOR' && (
              <ResumeTailorView
                candidate={candidate}
                jobs={jobs}
                selectedJobId={studioJobId ?? report?.matches[0]?.job.id ?? jobs[0]?.id ?? null}
                isPro={isPro}
                onSelectJobId={setStudioJobId}
                onGoToCheck={() => setScreen('CHECK')}
                onOpenPricing={() => setIsPricingOpen(true)}
              />
            )}

            {screen === 'PREP' && (
              <InterviewPrepView
                candidate={candidate}
                jobs={jobs}
                selectedJobId={studioJobId ?? report?.matches[0]?.job.id ?? jobs[0]?.id ?? null}
                isPro={isPro}
                onSelectJobId={setStudioJobId}
                onOpenPricing={() => setIsPricingOpen(true)}
              />
            )}

            {screen === 'OFFERS' && (
              <CompNegotiatorView
                jobs={jobs}
                candidateName={candidate?.name}
                isPro={isPro}
                onOpenPricing={() => setIsPricingOpen(true)}
              />
            )}

            {screen === 'SAVED' && (
              <SavedJobsView
                candidate={candidate}
                savedEntries={savedEntries}
                matchById={matchById}
                onUpdateStatus={handleUpdateStatus}
                onUpdateNotes={handleUpdateNotes}
                onRemoveSaved={handleRemoveSaved}
                onInspectMatch={(m, initialView = 'post') =>
                  setInspected({ jobId: m.job.id, initialView })
                }
                onOpenTailorForJob={handleOpenTailorForJob}
                onOpenPrepForJob={handleOpenPrepForJob}
                onGoToFeed={() => setScreen('FEED')}
              />
            )}

            {screen === 'INDEX' && (
              <MarketIndexView
                jobs={jobs}
                feedStats={feed.stats}
                fetchedAt={feed.fetchedAt}
                candidateSkills={candidate?.skills ?? []}
                onFilterBySkill={handleJumpToFeedWithQuery}
                onFilterByCompany={handleJumpToFeedWithQuery}
              />
            )}

            {screen === 'FOUNDERS' && (
              <FounderPortalView
                jobs={jobs}
                onSubmitClaim={handleSubmitStartupClaim}
              />
            )}
          </Suspense>
        )}
      </main>

      {/* QUIET SPEC-SHEET FOOTER */}
      <footer className="border-t border-[var(--rule-hairline)] bg-[var(--bg-canvas)] mt-12 no-print">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[var(--ink-muted)]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-editorial font-bold text-[var(--ink-primary)]">JobPilot</span>
            <span aria-hidden="true">·</span>
            <span>No signup. Your PDF never uploads.</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => setIsPricingOpen(true)}
              className="hover:text-[var(--ink-primary)] transition-colors"
            >
              Passes
            </button>
            <button
              type="button"
              onClick={() => navigateTo('INDEX')}
              className="hover:text-[var(--ink-primary)] transition-colors"
            >
              Hiring Trends
            </button>
            <button
              type="button"
              onClick={() => navigateTo('FOUNDERS')}
              className="hover:text-[var(--ink-primary)] transition-colors"
            >
              For Founders
            </button>
            <a
              href="https://github.com/SAJAL-MALHOTRA/jobpilot/tree/master/extension"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--ink-primary)] transition-colors"
            >
              Chrome Extension
            </a>
            <button
              type="button"
              onClick={() => setIsPrivacyOpen(true)}
              className="hover:text-[var(--ink-primary)] transition-colors"
            >
              Privacy &amp; Network Proof
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile / Quick Preview Reading Sheet */}
      {inspectedMatch && (
        <JobDetailSheet
          key={`${inspectedMatch.job.id}-${inspected?.initialView ?? 'post'}-${candidate?.skills.length ?? 0}`}
          match={inspectedMatch}
          candidate={candidate}
          isSaved={savedIds.has(inspectedMatch.job.id)}
          onToggleSave={handleToggleSave}
          onMarkPitched={handleMarkPitched}
          onAddSkill={handleAddSkill}
          onClose={() => setInspected(null)}
          initialView={inspected?.initialView ?? 'post'}
        />
      )}

      {/* Privacy & Data Sources Modal */}
      <PrivacyModal
        isOpen={isPrivacyOpen}
        onClose={() => setIsPrivacyOpen(false)}
        sources={feed?.sources ?? []}
        fetchedAt={feed?.fetchedAt ?? ''}
        onClearLocalData={handleClearLocalData}
      />

      {/* Free vs Pro Pricing Modal */}
      {isPricingOpen && (
        <Suspense fallback={null}>
          <PricingModal
            isOpen={isPricingOpen}
            isPro={isPro}
            onClose={() => setIsPricingOpen(false)}
            onToggleProPreview={(enabled) => setIsPro(enabled)}
          />
        </Suspense>
      )}
    </div>
    </MotionConfig>
  );
}

export default App;
