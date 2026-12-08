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
import {
  decodeLocalShareHash,
  isCheckoutConfigured,
  subscribeToDigest,
  submitStartupClaim,
  type SharedRealityCheckSnapshot,
} from './lib/platformClient';
import { EASE_EXPO, SPRING_SNAPPY } from './lib/motionTokens';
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
  const [isScrolled, setIsScrolled] = useState(false);
  const [feedPresetQuery, setFeedPresetQuery] = useState<{ q: string; nonce: number }>({ q: '', nonce: 0 });
  const toolsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    captureReferralParam();
    const onHashChange = () => setSharedSnapshot(decodeLocalShareHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Scroll-reactive subtle header elevation
  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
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
        if (!cancelled) setFeed(data);
      })
      .catch(() => {
        if (!cancelled) setFeedError('Could not load today’s startup feed. Refresh to try again.');
      });
    return () => {
      cancelled = true;
    };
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
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      {/* SINGLE ULTRA-CLEAN APPLE / STRIPE / MOTIONSITES HEADER (ZERO MOBILE OVERFLOW) */}
      <header
        className={`sticky top-0 z-40 transition-all duration-300 no-print ${
          isScrolled
            ? 'bg-white/90 backdrop-blur-lg border-b border-slate-200/80 shadow-[0_4px_20px_rgba(15,23,42,0.04)]'
            : 'bg-white/80 backdrop-blur-md border-b border-slate-200/50'
        }`}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
          {/* Brand */}
          <button
            type="button"
            onClick={() => navigateTo('CHECK')}
            className="flex items-center gap-2.5 group shrink-0"
          >
            <span className="w-8 h-8 rounded-xl bg-blue-600 text-white font-editorial font-bold text-sm flex items-center justify-center shadow-xs shadow-blue-600/25 transition-transform duration-200 group-hover:scale-105">
              J
            </span>
            <span className="font-editorial text-lg font-bold text-slate-900 tracking-tight">
              JobPilot
            </span>
          </button>

          {/* Desktop Navigation: 3 Primary Links + Tools Popover with Spring Sliding Pill */}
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
                  className={`relative px-3.5 py-2 rounded-full text-sm font-medium transition-colors inline-flex items-center gap-1.5 ${
                    active ? 'text-slate-900 font-semibold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="jp-nav-pill"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-full bg-slate-100"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                  {'count' in item && item.count > 0 && (
                    <span className="relative z-10 text-xs text-slate-400 tabular-nums">
                      {item.count.toLocaleString()}
                    </span>
                  )}
                  {'badge' in item && item.badge > 0 && (
                    <span className="relative z-10 px-1.5 py-0.2 rounded-full bg-blue-50 text-blue-700 text-[11px] font-semibold tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Clean Tools Dropdown */}
            <div ref={toolsRef} className="relative">
              <button
                type="button"
                onClick={() => setIsToolsOpen((v) => !v)}
                aria-expanded={isToolsOpen}
                className={`relative px-3.5 py-2 rounded-full text-sm font-medium transition-colors inline-flex items-center gap-1 ${
                  isToolActive || isToolsOpen
                    ? 'text-slate-900 font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {(isToolActive || isToolsOpen) && (
                  <motion.span
                    layoutId="jp-nav-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-full bg-slate-100"
                  />
                )}
                <span className="relative z-10">Tools</span>
                <ChevronDown
                  className={`relative z-10 w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                    isToolsOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <AnimatePresence>
                {isToolsOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={{ duration: 0.18, ease: EASE_EXPO }}
                    className="absolute right-0 mt-2 w-64 origin-top-right rounded-2xl bg-white border border-slate-200/90 shadow-xl shadow-slate-900/10 p-2 z-50"
                  >
                    <button
                      type="button"
                      onClick={() => navigateTo('TAILOR')}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 flex items-start gap-3 transition-colors"
                    >
                      <SlidersHorizontal className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                          <span>ATS Resume Tailor</span>
                          {hasCheckout && (
                            <span className="px-1.5 py-0.2 rounded-full bg-blue-50 text-blue-700 text-[10px] font-semibold">
                              Pro
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">Tailor bullets &amp; export clean PDF</p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => navigateTo('PREP')}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 flex items-start gap-3 transition-colors"
                    >
                      <BookOpen className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                          <span>Interview Prep</span>
                          {hasCheckout && (
                            <span className="px-1.5 py-0.2 rounded-full bg-blue-50 text-blue-700 text-[10px] font-semibold">
                              Pro
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">Drill your exact skill gaps &amp; rubrics</p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => navigateTo('OFFERS')}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 flex items-start gap-3 transition-colors"
                    >
                      <Scale className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                          <span>Offer &amp; ESOP Calculator</span>
                          {hasCheckout && (
                            <span className="px-1.5 py-0.2 rounded-full bg-blue-50 text-blue-700 text-[10px] font-semibold">
                              Pro
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">Compare cash vs equity + counter scripts</p>
                      </div>
                    </button>

                    <div className="my-1.5 border-t border-slate-100" />

                    <button
                      type="button"
                      onClick={() => navigateTo('INDEX')}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-50 flex items-center gap-2.5 text-xs font-medium text-slate-700 transition-colors"
                    >
                      <BarChart3 className="w-3.5 h-3.5 text-slate-400" />
                      <span>Hiring Trends Index</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => navigateTo('FOUNDERS')}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-50 flex items-center gap-2.5 text-xs font-medium text-slate-700 transition-colors"
                    >
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      <span>For Founders</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </nav>

          {/* Right CTA + Mobile Menu Trigger (zero overflow on 390px screens) */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsPricingOpen(true)}
              className={`px-3.5 py-2 rounded-full text-xs font-semibold transition-all active:scale-[0.97] ${
                hasCheckout
                  ? isPro
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                    : 'bg-slate-900 hover:bg-slate-800 text-white'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/80'
              }`}
            >
              {hasCheckout ? (isPro ? 'Pro Active' : 'Get Pro') : 'Free Static Build'}
            </button>

            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((v) => !v)}
              aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={isMobileMenuOpen}
              className="md:hidden w-11 h-11 rounded-full border border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center transition-colors"
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer (Spring Animated, ≥44px touch targets) */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden no-print">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setIsMobileMenuOpen(false)}
              className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
              aria-hidden="true"
            />
            <motion.nav
              aria-label="Mobile navigation"
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.24, ease: EASE_EXPO }}
              className="relative z-10 mx-4 mt-3 rounded-3xl bg-white border border-slate-200/90 shadow-2xl p-4 space-y-2"
            >
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="font-editorial text-base font-bold text-slate-900">Navigate</span>
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="w-10 h-10 rounded-full bg-slate-100 text-slate-600 inline-flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {(
                [
                  { id: 'CHECK', label: 'Match CV' },
                  { id: 'FEED', label: `Live Jobs (${jobs.length.toLocaleString()})` },
                  { id: 'SAVED', label: `Saved (${savedEntries.length})` },
                  { id: 'TAILOR', label: hasCheckout ? 'ATS Resume Tailor (Pro)' : 'ATS Resume Tailor' },
                  { id: 'PREP', label: hasCheckout ? 'Interview Prep (Pro)' : 'Interview Prep' },
                  { id: 'OFFERS', label: hasCheckout ? 'Offer & ESOP Calculator (Pro)' : 'Offer & ESOP Calculator' },
                  { id: 'INDEX', label: 'Hiring Trends Index' },
                  { id: 'FOUNDERS', label: 'For Founders' },
                ] as { id: ActiveScreen; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`w-full text-left px-4 py-3 rounded-2xl text-sm font-medium transition-colors ${
                    screen === item.id
                      ? 'bg-blue-50 text-blue-700 font-semibold'
                      : 'text-slate-700 hover:bg-slate-50'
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
        {sharedSnapshot && (
          <div className="max-w-5xl mx-auto px-5 sm:px-8 pt-6 no-print">
            <section
              aria-label="Shared match snapshot"
              className="rounded-2xl bg-white border border-blue-200 p-5 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold">
                    Shared Match Card · {sharedSnapshot.editionNumber}
                  </span>
                  <span className="font-medium text-slate-600">{sharedSnapshot.role}</span>
                  <span className="text-slate-400">· Anonymized (no personal info)</span>
                </div>
                <h2 className="font-editorial text-lg sm:text-xl font-bold text-slate-900 leading-snug">
                  {sharedSnapshot.verdictHeadline}
                </h2>
                <p className="text-xs text-slate-600 tabular-nums">
                  <strong className="text-emerald-700 font-semibold">{sharedSnapshot.strongFitCount} strong</strong> ·{' '}
                  <strong className="text-blue-700 font-semibold">{sharedSnapshot.goodFitCount} good</strong> out of{' '}
                  {sharedSnapshot.totalJobsScanned.toLocaleString()} scanned roles
                  {sharedSnapshot.topMissingSkills.length > 0
                    ? ` · Top gaps: ${sharedSnapshot.topMissingSkills.join(', ')}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSharedSnapshot(null);
                    if (window.location.hash.startsWith('#rc=')) {
                      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
                    }
                    setScreen('CHECK');
                  }}
                  className="px-3.5 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                >
                  Check your own CV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSharedSnapshot(null);
                    if (window.location.hash.startsWith('#rc=')) {
                      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
                    }
                  }}
                  aria-label="Dismiss shared snapshot"
                  className="p-2 rounded-full border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </section>
          </div>
        )}
        {feedError ? (
          <div className="max-w-xl mx-auto px-6 py-24 text-center space-y-2">
            <h1 className="font-editorial text-2xl font-bold text-slate-900">Unable to load jobs</h1>
            <p className="text-sm text-slate-500">{feedError}</p>
          </div>
        ) : !feed ? (
          <div className="max-w-3xl mx-auto px-6 py-28 text-center">
            <p className="text-sm text-slate-400">Loading live startup roles…</p>
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="max-w-3xl mx-auto px-6 py-24 text-center">
                <p className="text-sm text-slate-400">Loading…</p>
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

      {/* QUIET, CLEAN FOOTER */}
      <footer className="border-t border-slate-100 mt-16 no-print">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <span className="font-editorial font-bold text-slate-900">JobPilot</span>
            <span>·</span>
            <span>Real startup roles · Resume parsed locally in browser</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => setIsPricingOpen(true)}
              className="hover:text-slate-900 transition-colors"
            >
              {hasCheckout ? 'Pricing' : 'Free Build'}
            </button>
            <button
              type="button"
              onClick={() => setScreen('INDEX')}
              className="hover:text-slate-900 transition-colors"
            >
              Hiring Trends
            </button>
            <button
              type="button"
              onClick={() => setScreen('FOUNDERS')}
              className="hover:text-slate-900 transition-colors"
            >
              For Founders
            </button>
            <a
              href="https://github.com/SAJAL-MALHOTRA/jobpilot/tree/master/extension"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-900 transition-colors"
            >
              Chrome Extension (Load Unpacked)
            </a>
            <button
              type="button"
              onClick={() => setIsPrivacyOpen(true)}
              className="hover:text-slate-900 transition-colors"
            >
              Privacy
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
