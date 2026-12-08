import { useState, useEffect, useMemo, lazy, Suspense, useRef, useCallback } from 'react';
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
import {
  decodeLocalShareHash,
  isCheckoutConfigured,
  subscribeToDigest,
  submitStartupClaim,
  type SharedRealityCheckSnapshot,
} from './lib/platformClient';
import { EASE_EXPO } from './lib/motionTokens';
import { RealityCheckView } from './components/RealityCheckView';
import { LiveFeedView } from './components/LiveFeedView';
import { SavedJobsView } from './components/SavedJobsView';
import type { StartupClaimInput } from './components/FounderPortalView';
import type { DigestSubscription } from './components/DigestCard';
import { JobDetailSheet } from './components/JobDetailSheet';
import { PrivacyModal } from './components/PrivacyModal';
import { BrandMark } from './components/BrandMark';
import { Button, Chip, ErrorState, LoadingState } from './components/ui';
import {
  ChevronDown,
  SlidersHorizontal,
  BookOpen,
  Scale,
  BarChart3,
  Building2,
  Menu,
  Moon,
  Sun,
  X,
} from 'lucide-react';

// Code-split secondary studios & screens for snappy initial paint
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

type ThemeMode = 'light' | 'dark';

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = localStorage.getItem(LS_THEME);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage errors
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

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
  const [feedReloadNonce, setFeedReloadNonce] = useState(0);

  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [candidate, setCandidate] = useState<CandidateResume | null>(() =>
    readJson<CandidateResume | null>(LS_RESUME, null),
  );
  const [savedEntries, setSavedEntries] = useState<SavedJobEntry[]>(() =>
    readJson<SavedJobEntry[]>(LS_SAVED, []),
  );

  const hasCheckout = isCheckoutConfigured();
  const [isPro, setIsPro] = useState<boolean>(() => readJson<boolean>(LS_PRO_PREVIEW, false));
  const effectiveIsPro = hasCheckout ? isPro : true;
  const [sharedSnapshot, setSharedSnapshot] = useState<SharedRealityCheckSnapshot | null>(() =>
    typeof window !== 'undefined' ? decodeLocalShareHash(window.location.hash) : null,
  );

  const [previousVisitIso] = useState<string | null>(() => localStorage.getItem(LS_LAST_VISIT));

  const [inspected, setInspected] = useState<{ jobId: string; initialView: 'post' | 'pitch' } | null>(null);
  const [studioJobId, setStudioJobId] = useState<string | null>(null);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isPricingOpen, setIsPricingOpen] = useState(false);
  const [isToolsOpen, setIsToolsOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [feedPresetQuery, setFeedPresetQuery] = useState<{ q: string; nonce: number }>({ q: '', nonce: 0 });
  const toolsRef = useRef<HTMLDivElement>(null);

  // Sync dark/light class & listen to system theme changes when user hasn't set a manual override
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => {
      try {
        if (!localStorage.getItem(LS_THEME)) {
          setTheme(e.matches ? 'dark' : 'light');
        }
      } catch {
        setTheme(e.matches ? 'dark' : 'light');
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const handleToggleTheme = () => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(LS_THEME, next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    captureReferralParam();
    const onHashChange = () => setSharedSnapshot(decodeLocalShareHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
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

  // Fetch real multi-source startup jobs JSON
  useEffect(() => {
    let cancelled = false;
    fetch('./jobs.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<JobsFeedPayload>;
      })
      .then((data) => {
        if (!cancelled) {
          setFeedError(null);
          setFeed(data);
        }
      })
      .catch(() => {
        if (!cancelled) setFeedError('Could not load public/jobs.json. Check your connection and retry.');
      });
    return () => {
      cancelled = true;
    };
  }, [feedReloadNonce]);

  const handleReloadFeed = useCallback(() => {
    setFeedError(null);
    setFeed(null);
    setFeedReloadNonce((n) => n + 1);
  }, []);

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
  };

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="min-h-screen flex flex-col"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        {/* FLAT HAIRLINE HEADER (NO GLASSMORPHISM, NO PILL BLOAT, ZERO 375px OVERFLOW) */}
        <header
          className="sticky top-0 z-40 border-b no-print"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-8 h-14 flex items-center justify-between gap-3">
            {/* Brand */}
            <button
              type="button"
              onClick={() => navigateTo('CHECK')}
              className="flex items-center gap-2 shrink-0 py-1"
            >
              <span style={{ color: 'var(--accent-text)' }}>
                <BrandMark size={22} />
              </span>
              <span
                className="font-editorial text-base font-bold tracking-tight"
                style={{ color: 'var(--text-primary)' }}
              >
                JobPilot
              </span>
            </button>

            {/* Desktop Navigation */}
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
                    className="px-3 py-1.5 rounded-md text-sm font-medium transition-colors inline-flex items-center gap-1.5 border"
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--bg-recessed)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                            fontWeight: 600,
                          }
                        : {
                            backgroundColor: 'transparent',
                            borderColor: 'transparent',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    <span>{item.label}</span>
                    {'count' in item && item.count > 0 && (
                      <span
                        className="font-mono-data text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {item.count.toLocaleString()}
                      </span>
                    )}
                    {'badge' in item && item.badge > 0 && (
                      <Chip variant="accent" className="!py-0 !px-1.5">
                        {item.badge}
                      </Chip>
                    )}
                  </button>
                );
              })}

              {/* Tools Popover */}
              <div ref={toolsRef} className="relative">
                <button
                  type="button"
                  onClick={() => setIsToolsOpen((v) => !v)}
                  aria-expanded={isToolsOpen}
                  className="px-3 py-1.5 rounded-md text-sm font-medium transition-colors inline-flex items-center gap-1 border"
                  style={
                    isToolActive || isToolsOpen
                      ? {
                          backgroundColor: 'var(--bg-recessed)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                          fontWeight: 600,
                        }
                      : {
                          backgroundColor: 'transparent',
                          borderColor: 'transparent',
                          color: 'var(--text-secondary)',
                        }
                  }
                >
                  <span>Tools</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${isToolsOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                <AnimatePresence>
                  {isToolsOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 3 }}
                      transition={{ duration: 0.14, ease: EASE_EXPO }}
                      className="absolute right-0 mt-1.5 w-64 origin-top-right jp-modal-surface p-1.5 z-50"
                    >
                      {(
                        [
                          {
                            id: 'TAILOR' as const,
                            label: 'ATS Resume Tailor',
                            desc: 'Fact-locked bullets & clean PDF',
                            icon: SlidersHorizontal,
                            pro: true,
                          },
                          {
                            id: 'PREP' as const,
                            label: 'Interview Prep',
                            desc: '62 technical drills across 28 domains',
                            icon: BookOpen,
                            pro: true,
                          },
                          {
                            id: 'OFFERS' as const,
                            label: 'Offer & ESOP Calculator',
                            desc: 'INR/USD cash vs diluted equity math',
                            icon: Scale,
                            pro: true,
                          },
                        ] as const
                      ).map((tool) => {
                        const Icon = tool.icon;
                        return (
                          <button
                            key={tool.id}
                            type="button"
                            onClick={() => navigateTo(tool.id)}
                            className="w-full text-left px-3 py-2 rounded-md flex items-start gap-2.5 transition-colors hover:bg-[var(--bg-hover)]"
                          >
                            <Icon
                              className="w-4 h-4 mt-0.5 shrink-0"
                              style={{ color: 'var(--text-secondary)' }}
                            />
                            <div className="min-w-0">
                              <div
                                className="text-xs font-semibold flex items-center gap-1.5"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                <span>{tool.label}</span>
                                {hasCheckout && tool.pro && <Chip variant="accent">Pro</Chip>}
                              </div>
                              <p
                                className="text-[11px] mt-0.5"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {tool.desc}
                              </p>
                            </div>
                          </button>
                        );
                      })}

                      <div
                        className="my-1.5 border-t"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      />

                      <button
                        type="button"
                        onClick={() => navigateTo('INDEX')}
                        className="w-full text-left px-3 py-2 rounded-md hover:bg-[var(--bg-hover)] flex items-center gap-2.5 text-xs font-medium"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Hiring Trends Index</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => navigateTo('FOUNDERS')}
                        className="w-full text-left px-3 py-2 rounded-md hover:bg-[var(--bg-hover)] flex items-center gap-2.5 text-xs font-medium"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        <span>For Founders (Preview)</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </nav>

            {/* Right Controls: Theme Toggle + Build/Pro Status + Mobile Menu */}
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
                className="!px-2.5"
              >
                {theme === 'dark' ? (
                  <Sun className="w-3.5 h-3.5" />
                ) : (
                  <Moon className="w-3.5 h-3.5" />
                )}
              </Button>

              <Button
                variant={hasCheckout && !isPro ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setIsPricingOpen(true)}
                className="hidden sm:inline-flex"
              >
                {hasCheckout ? (isPro ? 'Pro Active' : 'Get Pro') : 'Free Build'}
              </Button>

              <button
                type="button"
                onClick={() => setIsMobileMenuOpen((v) => !v)}
                aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={isMobileMenuOpen}
                className="md:hidden jp-btn jp-btn-secondary !p-0 w-10 h-10"
              >
                {isMobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </header>

        {/* Mobile Navigation Drawer */}
        <AnimatePresence>
          {isMobileMenuOpen && (
            <div className="fixed inset-0 z-50 md:hidden no-print">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setIsMobileMenuOpen(false)}
                className="fixed inset-0 jp-modal-backdrop"
                aria-hidden="true"
              />
              <motion.nav
                aria-label="Mobile navigation"
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: EASE_EXPO }}
                className="relative z-10 mx-3 mt-3 jp-modal-surface p-3 space-y-1"
              >
                <div
                  className="flex items-center justify-between pb-2 mb-1 border-b px-2"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <span className="font-mono-data text-xs uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Navigation
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsMobileMenuOpen(false)}
                    aria-label="Close navigation menu"
                    className="!px-2"
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>

                {(
                  [
                    { id: 'CHECK', label: 'Match CV' },
                    { id: 'FEED', label: `Jobs (${jobs.length.toLocaleString()})` },
                    { id: 'SAVED', label: `Saved (${savedEntries.length})` },
                    { id: 'TAILOR', label: hasCheckout ? 'ATS Resume Tailor (Pro)' : 'ATS Resume Tailor' },
                    { id: 'PREP', label: hasCheckout ? 'Interview Prep (Pro)' : 'Interview Prep' },
                    { id: 'OFFERS', label: hasCheckout ? 'Offer & ESOP Calculator (Pro)' : 'Offer & ESOP Calculator' },
                    { id: 'INDEX', label: 'Hiring Trends Index' },
                    { id: 'FOUNDERS', label: 'For Founders (Preview)' },
                  ] as { id: ActiveScreen; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className="w-full text-left px-3 py-2.5 rounded-md text-sm font-medium transition-colors"
                    style={
                      screen === item.id
                        ? {
                            backgroundColor: 'var(--bg-recessed)',
                            color: 'var(--text-primary)',
                            fontWeight: 600,
                          }
                        : { color: 'var(--text-secondary)' }
                    }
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
          {sharedSnapshot && (
            <div className="max-w-6xl mx-auto px-4 sm:px-8 pt-6 no-print">
              <section
                aria-label="Shared match snapshot"
                className="jp-card p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                style={{ borderColor: 'var(--accent-border)' }}
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Chip variant="accent">Shared · {sharedSnapshot.editionNumber}</Chip>
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {sharedSnapshot.role}
                    </span>
                    <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Anonymized snapshot
                    </span>
                  </div>
                  <h2
                    className="font-editorial text-lg font-bold leading-snug"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {sharedSnapshot.verdictHeadline}
                  </h2>
                  <p className="font-mono-data text-xs" style={{ color: 'var(--text-secondary)' }}>
                    <span style={{ color: 'var(--ok-fg)', fontWeight: 600 }}>
                      {sharedSnapshot.strongFitCount} strong
                    </span>{' '}
                    ·{' '}
                    <span style={{ color: 'var(--accent-text)', fontWeight: 600 }}>
                      {sharedSnapshot.goodFitCount} good
                    </span>{' '}
                    of {sharedSnapshot.totalJobsScanned.toLocaleString()} roles
                    {sharedSnapshot.topMissingSkills.length > 0
                      ? ` · gaps: ${sharedSnapshot.topMissingSkills.join(', ')}`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setSharedSnapshot(null);
                      if (window.location.hash.startsWith('#rc=')) {
                        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
                      }
                      setScreen('CHECK');
                    }}
                  >
                    Check your CV
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSharedSnapshot(null);
                      if (window.location.hash.startsWith('#rc=')) {
                        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
                      }
                    }}
                    aria-label="Dismiss shared snapshot"
                    className="!px-2"
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </section>
            </div>
          )}

          {feedError ? (
            <div className="px-4 sm:px-8 py-16">
              <ErrorState
                title="Unable to load job feed"
                description={feedError}
                onRetry={handleReloadFeed}
              />
            </div>
          ) : !feed ? (
            <div className="px-4 sm:px-8 py-20">
              <LoadingState />
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="px-4 sm:px-8 py-20">
                  <LoadingState label="Loading module…" detail="Preparing local workspace view." />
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
                  onSetCandidate={setCandidate}
                  onAddSkill={handleAddSkill}
                  onRemoveSkill={handleRemoveSkill}
                  onGoToFeed={() => setScreen('FEED')}
                  onFilterCompany={handleJumpToFeedWithQuery}
                  onInspectMatch={(m) => {
                    trackEvent('job_opened', { sourceType: m.job.sourceType ?? 'hn', from: 'check' });
                    setInspected({ jobId: m.job.id, initialView: 'post' });
                  }}
                  onOpenTailorForJob={handleOpenTailorForJob}
                  onOpenPrepForJob={handleOpenPrepForJob}
                  onOpenOfferLab={() => setScreen('OFFERS')}
                  onOpenPrivacy={() => setIsPrivacyOpen(true)}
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
                  isPro={effectiveIsPro}
                  onToggleSave={handleToggleSave}
                  onMarkPitched={handleMarkPitched}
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
                  isPro={effectiveIsPro}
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
                  isPro={effectiveIsPro}
                  onSelectJobId={setStudioJobId}
                  onOpenPricing={() => setIsPricingOpen(true)}
                />
              )}

              {screen === 'OFFERS' && (
                <CompNegotiatorView
                  jobs={jobs}
                  candidateName={candidate?.name}
                  isPro={effectiveIsPro}
                  onOpenPricing={() => setIsPricingOpen(true)}
                />
              )}

              {screen === 'SAVED' && (
                <SavedJobsView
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

        {/* HAIRLINE SPEC-SHEET FOOTER */}
        <footer
          className="border-t mt-12 no-print"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          <div
            className="max-w-6xl mx-auto px-4 sm:px-8 py-6 flex flex-wrap items-center justify-between gap-4 text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            <div className="flex items-center gap-2">
              <span style={{ color: 'var(--accent-text)' }}>
                <BrandMark size={16} />
              </span>
              <span className="font-editorial font-bold" style={{ color: 'var(--text-primary)' }}>
                JobPilot
              </span>
              <span>·</span>
              <span className="font-mono-data text-[11px]">
                Client-side PDF matching · 0 KB uploaded
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <button
                type="button"
                onClick={() => setIsPricingOpen(true)}
                className="hover:underline"
                style={{ color: 'var(--text-secondary)' }}
              >
                {hasCheckout ? 'Pricing' : 'Free Build'}
              </button>
              <button
                type="button"
                onClick={() => setScreen('INDEX')}
                className="hover:underline"
                style={{ color: 'var(--text-secondary)' }}
              >
                Hiring Trends
              </button>
              <button
                type="button"
                onClick={() => setScreen('FOUNDERS')}
                className="hover:underline"
                style={{ color: 'var(--text-secondary)' }}
              >
                For Founders
              </button>
              <a
                href="https://github.com/SAJAL-MALHOTRA/jobpilot/tree/master/extension"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
                style={{ color: 'var(--text-secondary)' }}
              >
                Chrome Extension (Load Unpacked)
              </a>
              <button
                type="button"
                onClick={() => setIsPrivacyOpen(true)}
                className="hover:underline"
                style={{ color: 'var(--text-secondary)' }}
              >
                Privacy &amp; Sources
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

        {/* Build / Pricing Modal */}
        <Suspense fallback={null}>
          <PricingModal
            isOpen={isPricingOpen}
            isPro={effectiveIsPro}
            onClose={() => setIsPricingOpen(false)}
            onToggleProPreview={setIsPro}
          />
        </Suspense>
      </div>
    </MotionConfig>
  );
}

export default App;
