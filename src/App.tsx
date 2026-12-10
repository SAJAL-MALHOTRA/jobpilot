import { useState, useEffect, useMemo, lazy, Suspense, useCallback } from 'react';
import { MotionConfig } from 'motion/react';
import { Toaster, toast } from 'sonner';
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
import { RealityCheckView } from './components/RealityCheckView';
import type { StartupClaimInput } from './components/FounderPortalView';
import type { DigestSubscription } from './components/DigestCard';
import { JobDetailSheet, type JobDetailViewTab } from './components/JobDetailSheet';
import { PrivacyModal } from './components/PrivacyModal';
import { BrandMark } from './components/BrandMark';
import {
  Button,
  Chip,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  ErrorState,
  LoadingState,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from './components/ui';
import {
  ChevronDown,
  SlidersHorizontal,
  BookOpen,
  Scale,
  BarChart3,
  Menu,
  Moon,
  Sun,
  X,
} from 'lucide-react';

// Code-split secondary studios & screens for snappy initial paint
const LiveFeedView = lazy(() =>
  import('./components/LiveFeedView').then((m) => ({ default: m.LiveFeedView })),
);
const SavedJobsView = lazy(() =>
  import('./components/SavedJobsView').then((m) => ({ default: m.SavedJobsView })),
);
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

const SCREEN_TO_HASH: Record<ActiveScreen, string> = {
  CHECK: '',
  FEED: '#/jobs',
  SAVED: '#/saved',
  TAILOR: '#/tailor',
  PREP: '#/prep',
  OFFERS: '#/offers',
  INDEX: '#/index',
  FOUNDERS: '#/founders',
};

function screenFromHash(hash: string): ActiveScreen | null {
  if (!hash || hash === '#' || hash === '#/') return 'CHECK';
  if (hash.startsWith('#rc=')) return 'CHECK';
  const normalized = hash.replace(/^#\/?/, '').split('?')[0].toLowerCase();
  switch (normalized) {
    case 'jobs':
    case 'feed':
      return 'FEED';
    case 'saved':
      return 'SAVED';
    case 'tailor':
      return 'TAILOR';
    case 'prep':
      return 'PREP';
    case 'offers':
      return 'OFFERS';
    case 'index':
      return 'INDEX';
    case 'founders':
      return 'FOUNDERS';
    default:
      return null;
  }
}

export function App() {
  const [screen, setScreen] = useState<ActiveScreen>(() =>
    typeof window !== 'undefined' ? (screenFromHash(window.location.hash) ?? 'CHECK') : 'CHECK',
  );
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

  const [inspected, setInspected] = useState<{ jobId: string; initialView: JobDetailViewTab } | null>(null);
  const [studioJobId, setStudioJobId] = useState<string | null>(null);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isPricingOpen, setIsPricingOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [feedPresetQuery, setFeedPresetQuery] = useState<{ q: string; nonce: number }>({ q: '', nonce: 0 });

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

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
    const syncFromUrl = () => {
      const h = window.location.hash;
      setSharedSnapshot(decodeLocalShareHash(h));
      const matched = screenFromHash(h);
      if (matched) setScreen(matched);
    };
    window.addEventListener('hashchange', syncFromUrl);
    window.addEventListener('popstate', syncFromUrl);
    return () => {
      window.removeEventListener('hashchange', syncFromUrl);
      window.removeEventListener('popstate', syncFromUrl);
    };
  }, []);

  // Close mobile Sheet automatically if viewport grows to desktop
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onResize = () => {
      if (window.innerWidth >= 768) setIsMobileMenuOpen(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isMobileMenuOpen]);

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
    const job = matchById.get(jobId)?.job;
    const alreadySaved = savedEntries.some((e) => e.jobId === jobId);
    setSavedEntries((prev) => {
      if (prev.some((e) => e.jobId === jobId)) {
        return prev.filter((e) => e.jobId !== jobId);
      }
      return [{ jobId, savedAt: new Date().toISOString(), status: 'saved', notes: '' }, ...prev];
    });
    if (alreadySaved) {
      toast(job ? `Removed ${job.company} from Saved` : 'Removed from Saved');
    } else {
      toast.success(job ? `Saved ${job.company} — ${job.title}` : 'Saved to local pipeline');
    }
  };

  const handleMarkPitched = (jobId: string) => {
    const nowIso = new Date().toISOString();
    setSavedEntries((prev) => {
      const existing = prev.find((e) => e.jobId === jobId);
      if (existing) {
        return prev.map((e) => {
          if (e.jobId !== jobId) return e;
          const nextChannel = e.channel === 'portal' || e.channel === 'both' ? 'both' : 'cold_pitch';
          const nextStatus: SavedStatus = e.status === 'saved' || e.status === 'applied' ? 'pitched' : e.status;
          return { ...e, status: nextStatus, channel: nextChannel, sentAt: e.sentAt ?? nowIso };
        });
      }
      return [
        { jobId, savedAt: nowIso, sentAt: nowIso, status: 'pitched', channel: 'cold_pitch', followUpCount: 0, notes: '' },
        ...prev,
      ];
    });
  };

  const handleMarkPortalApplied = (jobId: string) => {
    const nowIso = new Date().toISOString();
    setSavedEntries((prev) => {
      const existing = prev.find((e) => e.jobId === jobId);
      if (existing) {
        return prev.map((e) => {
          if (e.jobId !== jobId) return e;
          const nextChannel = e.channel === 'cold_pitch' || e.channel === 'both' ? 'both' : 'portal';
          const nextStatus: SavedStatus = e.status === 'saved' ? 'applied' : e.status;
          return { ...e, status: nextStatus, channel: nextChannel, sentAt: e.sentAt ?? nowIso };
        });
      }
      return [
        { jobId, savedAt: nowIso, sentAt: nowIso, status: 'applied', channel: 'portal', notes: '' },
        ...prev,
      ];
    });
  };

  const handleMarkFollowUpSent = (jobId: string) => {
    setSavedEntries((prev) =>
      prev.map((e) =>
        e.jobId === jobId ? { ...e, followUpCount: (e.followUpCount ?? 0) + 1 } : e,
      ),
    );
  };

  const handleLogManualPortalApp = (company: string, title: string, replied: boolean) => {
    const nowIso = new Date().toISOString();
    const id = `manual-portal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setSavedEntries((prev) => [
      {
        jobId: id,
        savedAt: nowIso,
        sentAt: nowIso,
        repliedAt: replied ? nowIso : undefined,
        status: replied ? 'replied' : 'applied',
        channel: 'portal',
        manualCompany: company,
        manualTitle: title,
        notes: '',
      },
      ...prev,
    ]);
  };

  const handleUpdateStatus = (jobId: string, status: SavedStatus) => {
    const nowIso = new Date().toISOString();
    setSavedEntries((prev) =>
      prev.map((e) => {
        if (e.jobId !== jobId) return e;
        const repliedAt =
          status === 'replied' || status === 'interviewing' ? (e.repliedAt ?? nowIso) : e.repliedAt;
        const sentAt =
          status === 'pitched' || status === 'applied' ? (e.sentAt ?? nowIso) : e.sentAt;
        return { ...e, status, sentAt, repliedAt };
      }),
    );
  };

  const handleUpdateNotes = (jobId: string, notes: string) => {
    setSavedEntries((prev) => prev.map((e) => (e.jobId === jobId ? { ...e, notes } : e)));
  };

  const handleRemoveSaved = (jobId: string) => {
    const job = matchById.get(jobId)?.job;
    setSavedEntries((prev) => prev.filter((e) => e.jobId !== jobId));
    toast(job ? `Removed ${job.company} from Saved` : 'Removed from Saved');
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
    toast.success('Cleared all local browser data');
  };

  const navigateTo = useCallback((next: ActiveScreen) => {
    setScreen(next);
    setIsMobileMenuOpen(false);
    const targetHash = SCREEN_TO_HASH[next];
    if (typeof window !== 'undefined' && !window.location.hash.startsWith('#rc=')) {
      if (targetHash) {
        if (window.location.hash !== targetHash) {
          window.history.pushState(null, '', targetHash);
        }
      } else if (window.location.hash) {
        window.history.pushState(null, '', `${window.location.pathname}${window.location.search}`);
      }
    }
  }, []);

  const handleJumpToFeedWithQuery = (q: string) => {
    setFeedPresetQuery((prev) => ({ q, nonce: prev.nonce + 1 }));
    navigateTo('FEED');
  };

  const handleOpenTailorForJob = (jobId: string) => {
    setStudioJobId(jobId);
    navigateTo('TAILOR');
  };

  const handleOpenPrepForJob = (jobId: string) => {
    setStudioJobId(jobId);
    navigateTo('PREP');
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
  const isHeroLanding = screen === 'CHECK' && !candidate && !sharedSnapshot;
  const isHeroOverlayHeader = isHeroLanding && !isScrolled;

  // Match root <html> background to dark hero top so there is never a white edge or overscroll seam
  useEffect(() => {
    document.documentElement.classList.toggle('jp-hero-top', isHeroOverlayHeader);
    return () => {
      document.documentElement.classList.remove('jp-hero-top');
    };
  }, [isHeroOverlayHeader]);
  const scrollToLandingSection = (sectionId: 'examples' | 'how-it-works') => {
    setIsMobileMenuOpen(false);
    if (screen !== 'CHECK' || candidate) {
      setCandidate(null);
      navigateTo('CHECK');
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={250}>
        <div
          className="min-h-screen flex flex-col"
          style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
        >
          {/* FLAT HAIRLINE HEADER POWERED BY RADIX DROPDOWN + TOOLTIP + SHEET */}
          <header
            className={`${isHeroLanding ? 'fixed top-0 inset-x-0' : 'sticky top-0'} z-40 ${
              isHeroOverlayHeader ? 'border-b-0' : 'border-b'
            } no-print transition-colors duration-200`}
            style={
              isHeroOverlayHeader
                ? {
                    backgroundColor: 'transparent',
                  }
                : {
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }
            }
          >
            <div className="max-w-[1600px] mx-auto px-4 sm:px-8 lg:px-12 h-14 flex md:grid md:grid-cols-[1fr_auto_1fr] items-center justify-between gap-3">
              {/* Brand (Left Rail) */}
              <div className="flex items-center justify-start">
                <button
                  type="button"
                  onClick={() => {
                    navigateTo('CHECK');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="flex items-center gap-2 shrink-0 py-1"
                >
                  <span style={{ color: isHeroOverlayHeader ? '#60A5FA' : 'var(--accent-text)' }}>
                    <BrandMark size={24} />
                  </span>
                  <span
                    className="font-editorial text-[17px] font-bold tracking-[-0.025em]"
                    style={{ color: isHeroOverlayHeader ? '#FFFFFF' : 'var(--text-primary)' }}
                  >
                    JobPilot
                  </span>
                </button>
              </div>

              {/* Dead-Center Desktop Navigation: Jobs · Examples · How it works · Pricing · Tools */}
              <nav aria-label="Primary navigation" className="hidden md:flex items-center justify-center gap-1">
                <button
                  type="button"
                  onClick={() => navigateTo('FEED')}
                  className="px-3 py-1.5 rounded-md text-sm font-medium transition-colors inline-flex items-center gap-1.5 border"
                  style={
                    isHeroOverlayHeader
                      ? {
                          backgroundColor: 'transparent',
                          borderColor: 'transparent',
                          color: 'rgba(255, 255, 255, 0.82)',
                        }
                      : screen === 'FEED'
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
                  <span>Jobs</span>
                  {jobs.length > 0 && (
                    <span
                      className="font-mono-data text-[11px]"
                      style={{ color: isHeroOverlayHeader ? 'rgba(255, 255, 255, 0.55)' : 'var(--text-muted)' }}
                    >
                      {jobs.length.toLocaleString()}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => scrollToLandingSection('examples')}
                  className="px-3 py-1.5 rounded-md text-sm font-medium transition-colors border border-transparent hover:opacity-100"
                  style={{
                    color: isHeroOverlayHeader ? 'rgba(255, 255, 255, 0.82)' : 'var(--text-secondary)',
                  }}
                >
                  Examples
                </button>

                <button
                  type="button"
                  onClick={() => scrollToLandingSection('how-it-works')}
                  className="px-3 py-1.5 rounded-md text-sm font-medium transition-colors border border-transparent hover:opacity-100"
                  style={{
                    color: isHeroOverlayHeader ? 'rgba(255, 255, 255, 0.82)' : 'var(--text-secondary)',
                  }}
                >
                  How it works
                </button>

                {hasCheckout && (
                  <button
                    type="button"
                    onClick={() => setIsPricingOpen(true)}
                    className="px-3 py-1.5 rounded-md text-sm font-medium transition-colors border border-transparent hover:opacity-100"
                    style={{
                      color: isHeroOverlayHeader ? 'rgba(255, 255, 255, 0.82)' : 'var(--text-secondary)',
                    }}
                  >
                    Pricing
                  </button>
                )}

                {/* Radix DropdownMenu for Tools (full arrow-key nav, Esc, outside-click) */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="px-3 py-1.5 rounded-md text-sm font-medium transition-colors inline-flex items-center gap-1 border"
                      style={
                        isHeroOverlayHeader
                          ? {
                              backgroundColor: 'transparent',
                              borderColor: 'transparent',
                              color: 'rgba(255, 255, 255, 0.82)',
                            }
                          : isToolActive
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
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </DropdownMenuTrigger>

                  <DropdownMenuContent className="w-64">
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
                        <DropdownMenuItem
                          key={tool.id}
                          onSelect={() => navigateTo(tool.id)}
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
                        </DropdownMenuItem>
                      );
                    })}

                    <DropdownMenuSeparator />

                    <DropdownMenuItem
                      onSelect={() => navigateTo('INDEX')}
                      className="items-center font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                      <span>Hiring Trends Index</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </nav>

              {/* Right Controls (Right Rail): Saved + Theme Toggle + Mobile Sheet Trigger */}
              <div className="flex items-center justify-end gap-2 shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigateTo('SAVED')}
                  className="hidden sm:inline-flex"
                  style={
                    isHeroOverlayHeader
                      ? {
                          backgroundColor: 'rgba(255, 255, 255, 0.08)',
                          borderColor: 'rgba(255, 255, 255, 0.14)',
                          color: '#FFFFFF',
                        }
                      : undefined
                  }
                >
                  <span>Saved</span>
                  {savedEntries.length > 0 && (
                    <span className="font-mono-data text-[11px] opacity-80">
                      {savedEntries.length}
                    </span>
                  )}
                </Button>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleToggleTheme}
                      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                      className="!px-2.5"
                      style={
                        isHeroOverlayHeader
                          ? {
                              backgroundColor: 'rgba(255, 255, 255, 0.08)',
                              borderColor: 'rgba(255, 255, 255, 0.14)',
                              color: '#FFFFFF',
                            }
                          : undefined
                      }
                    >
                      {theme === 'dark' ? (
                        <Sun className="w-3.5 h-3.5" />
                      ) : (
                        <Moon className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                  </TooltipContent>
                </Tooltip>

                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen((v) => !v)}
                  aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                  aria-expanded={isMobileMenuOpen}
                  className="md:hidden jp-btn jp-btn-secondary !p-0 w-10 h-10"
                  style={
                    isHeroOverlayHeader
                      ? {
                          backgroundColor: 'rgba(255, 255, 255, 0.08)',
                          borderColor: 'rgba(255, 255, 255, 0.14)',
                          color: '#FFFFFF',
                        }
                      : undefined
                  }
                >
                  {isMobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </header>

          {/* Accessible Mobile Navigation Sheet (Radix Dialog) */}
          <Sheet open={isMobileMenuOpen} onOpenChange={setIsMobileMenuOpen}>
            <SheetContent side="top" className="md:hidden p-3 space-y-1">
              <div
                className="flex items-center justify-between pb-2 mb-1 border-b px-2"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <SheetTitle
                  className="font-mono-data text-xs uppercase tracking-wider"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Navigation
                </SheetTitle>
                <SheetDescription className="sr-only">
                  Primary JobPilot mobile navigation
                </SheetDescription>
                <SheetClose asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Close navigation menu"
                    className="!px-2"
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </SheetClose>
              </div>

              <nav aria-label="Mobile navigation" className="space-y-0.5">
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
              </nav>
            </SheetContent>
          </Sheet>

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

            {feedError && screen !== 'CHECK' ? (
              <div className="px-4 sm:px-8 py-16">
                <ErrorState
                  title="Unable to load job feed"
                  description={feedError}
                  onRetry={handleReloadFeed}
                />
              </div>
            ) : !feed && !(screen === 'CHECK' && !candidate) ? (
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
                    feedStats={feed?.stats}
                    fetchedAt={feed?.fetchedAt ?? ''}
                    onSetCandidate={setCandidate}
                    onAddSkill={handleAddSkill}
                    onRemoveSkill={handleRemoveSkill}
                    onGoToFeed={() => navigateTo('FEED')}
                    onFilterCompany={handleJumpToFeedWithQuery}
                    onInspectMatch={(m, initialView = 'post') => {
                      trackEvent('job_opened', { sourceType: m.job.sourceType ?? 'hn', from: 'check' });
                      setInspected({ jobId: m.job.id, initialView });
                    }}
                    onOpenTailorForJob={handleOpenTailorForJob}
                    onOpenPrepForJob={handleOpenPrepForJob}
                    onOpenOfferLab={() => navigateTo('OFFERS')}
                    onOpenSaved={() => navigateTo('SAVED')}
                    onOpenPrivacy={() => setIsPrivacyOpen(true)}
                  />
                )}

                {screen === 'FEED' && feed && (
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
                    onMarkPortalApplied={handleMarkPortalApplied}
                    onInspectMatch={(m, initialView = 'post') => {
                      trackEvent('job_opened', { sourceType: m.job.sourceType ?? 'hn', from: 'feed' });
                      setInspected({ jobId: m.job.id, initialView });
                    }}
                    onOpenTailorForJob={handleOpenTailorForJob}
                    onOpenPrepForJob={handleOpenPrepForJob}
                    onGoToCheck={() => navigateTo('CHECK')}
                    onOpenPricing={() => setIsPricingOpen(true)}
                    onSubscribeDigest={handleSubscribeDigest}
                  />
                )}

                {screen === 'TAILOR' && feed && (
                  <ResumeTailorView
                    candidate={candidate}
                    jobs={jobs}
                    selectedJobId={studioJobId ?? report?.matches[0]?.job.id ?? jobs[0]?.id ?? null}
                    isPro={effectiveIsPro}
                    onSelectJobId={setStudioJobId}
                    onGoToCheck={() => navigateTo('CHECK')}
                    onOpenPricing={() => setIsPricingOpen(true)}
                  />
                )}

                {screen === 'PREP' && feed && (
                  <InterviewPrepView
                    candidate={candidate}
                    jobs={jobs}
                    selectedJobId={studioJobId ?? report?.matches[0]?.job.id ?? jobs[0]?.id ?? null}
                    isPro={effectiveIsPro}
                    onSelectJobId={setStudioJobId}
                    onOpenPricing={() => setIsPricingOpen(true)}
                  />
                )}

                {screen === 'OFFERS' && feed && (
                  <CompNegotiatorView
                    jobs={jobs}
                    candidateName={candidate?.name}
                    isPro={effectiveIsPro}
                    onOpenPricing={() => setIsPricingOpen(true)}
                  />
                )}

                {screen === 'SAVED' && feed && (
                  <SavedJobsView
                    savedEntries={savedEntries}
                    matchById={matchById}
                    candidate={candidate}
                    onUpdateStatus={handleUpdateStatus}
                    onUpdateNotes={handleUpdateNotes}
                    onMarkFollowUpSent={handleMarkFollowUpSent}
                    onLogManualPortalApp={handleLogManualPortalApp}
                    onRemoveSaved={handleRemoveSaved}
                    onInspectMatch={(m, initialView = 'post') =>
                      setInspected({ jobId: m.job.id, initialView })
                    }
                    onOpenTailorForJob={handleOpenTailorForJob}
                    onOpenPrepForJob={handleOpenPrepForJob}
                    onGoToFeed={() => navigateTo('FEED')}
                  />
                )}

                {screen === 'INDEX' && feed && (
                  <MarketIndexView
                    jobs={jobs}
                    feedStats={feed.stats}
                    fetchedAt={feed.fetchedAt}
                    candidateSkills={candidate?.skills ?? []}
                    onFilterBySkill={handleJumpToFeedWithQuery}
                    onFilterByCompany={handleJumpToFeedWithQuery}
                  />
                )}

                {screen === 'FOUNDERS' && feed && (
                  <FounderPortalView
                    jobs={jobs}
                    onSubmitClaim={handleSubmitStartupClaim}
                  />
                )}
              </Suspense>
            )}
          </main>

          {/* STRUCTURED ARCHITECTURAL FOOTER */}
          <footer
            className={`border-t no-print ${isHeroLanding ? 'mt-0' : 'mt-12'}`}
            style={{
              borderColor: isHeroLanding ? 'rgba(255, 255, 255, 0.08)' : 'var(--border-subtle)',
              backgroundColor: isHeroLanding ? '#05070C' : 'var(--bg-surface)',
              color: isHeroLanding ? 'rgba(255, 255, 255, 0.65)' : 'var(--text-muted)',
            }}
          >
            <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-12 sm:py-14">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-10 border-b" style={{ borderColor: isHeroLanding ? 'rgba(255, 255, 255, 0.08)' : 'var(--border-subtle)' }}>
                {/* Brand Column */}
                <div className="md:col-span-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <span style={{ color: isHeroLanding ? '#60A5FA' : 'var(--accent-text)' }}>
                      <BrandMark size={20} />
                    </span>
                    <span
                      className="font-editorial text-base font-bold tracking-[-0.02em]"
                      style={{ color: isHeroLanding ? '#FFFFFF' : 'var(--text-primary)' }}
                    >
                      JobPilot
                    </span>
                  </div>
                  <p className="text-xs sm:text-[13px] leading-relaxed max-w-xs">
                    Private startup job matching for engineers. Resume parsing and role scoring run locally in your browser with zero server uploads.
                  </p>
                </div>

                {/* Product Links */}
                <div className="md:col-span-2 space-y-2.5 text-xs">
                  <div
                    className="font-semibold"
                    style={{ color: isHeroLanding ? '#FFFFFF' : 'var(--text-primary)' }}
                  >
                    Product
                  </div>
                  <ul className="space-y-2">
                    <li>
                      <button
                        type="button"
                        onClick={() => {
                          navigateTo('CHECK');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="hover:underline"
                      >
                        Match CV
                      </button>
                    </li>
                    <li>
                      <button type="button" onClick={() => navigateTo('FEED')} className="hover:underline">
                        Live Roles
                      </button>
                    </li>
                    <li>
                      <button type="button" onClick={() => navigateTo('INDEX')} className="hover:underline">
                        Hiring Trends
                      </button>
                    </li>
                    <li>
                      <button type="button" onClick={() => setIsPricingOpen(true)} className="hover:underline">
                        {hasCheckout ? 'Pricing' : 'Free Build'}
                      </button>
                    </li>
                  </ul>
                </div>

                {/* Studios Links */}
                <div className="md:col-span-2 space-y-2.5 text-xs">
                  <div
                    className="font-semibold"
                    style={{ color: isHeroLanding ? '#FFFFFF' : 'var(--text-primary)' }}
                  >
                    Studios
                  </div>
                  <ul className="space-y-2">
                    <li>
                      <button type="button" onClick={() => navigateTo('TAILOR')} className="hover:underline">
                        ATS Resume Tailor
                      </button>
                    </li>
                    <li>
                      <button type="button" onClick={() => navigateTo('PREP')} className="hover:underline">
                        Interview Prep
                      </button>
                    </li>
                    <li>
                      <button type="button" onClick={() => navigateTo('OFFERS')} className="hover:underline">
                        Offer &amp; ESOP Math
                      </button>
                    </li>
                  </ul>
                </div>

                {/* Resources Links */}
                <div className="md:col-span-3 space-y-2.5 text-xs">
                  <div
                    className="font-semibold"
                    style={{ color: isHeroLanding ? '#FFFFFF' : 'var(--text-primary)' }}
                  >
                    Resources
                  </div>
                  <ul className="space-y-2">
                    <li>
                      <a
                        href="https://github.com/SAJAL-MALHOTRA/jobpilot/issues/new?title=Add+startup+ATS+board"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline"
                      >
                        Submit a startup board
                      </a>
                    </li>
                    <li>
                      <a
                        href="https://github.com/SAJAL-MALHOTRA/jobpilot/tree/master/extension"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline"
                      >
                        Chrome Extension
                      </a>
                    </li>
                    <li>
                      <button type="button" onClick={() => setIsPrivacyOpen(true)} className="hover:underline">
                        Privacy &amp; Sources
                      </button>
                    </li>
                  </ul>
                </div>
              </div>

              <div className="pt-6 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono-data">
                <span>Client-side PDF parsing · 0 KB uploaded</span>
                <span>Direct Greenhouse · Lever · Ashby · HN feeds</span>
              </div>
            </div>
          </footer>

          {/* Accessible Job Detail Slide-Over Sheet (Radix Dialog) */}
          {inspectedMatch && (
            <JobDetailSheet
              key={`${inspectedMatch.job.id}-${inspected?.initialView ?? 'post'}-${candidate?.skills.length ?? 0}`}
              match={inspectedMatch}
              candidate={candidate}
              isSaved={savedIds.has(inspectedMatch.job.id)}
              onToggleSave={handleToggleSave}
              onMarkPitched={handleMarkPitched}
              onMarkPortalApplied={handleMarkPortalApplied}
              onOpenTailorForJob={handleOpenTailorForJob}
              onClose={() => setInspected(null)}
              initialView={inspected?.initialView ?? 'post'}
            />
          )}

          {/* Privacy & Data Sources Dialog (Radix Dialog) */}
          <PrivacyModal
            isOpen={isPrivacyOpen}
            onClose={() => setIsPrivacyOpen(false)}
            sources={feed?.sources ?? []}
            fetchedAt={feed?.fetchedAt ?? ''}
            onClearLocalData={handleClearLocalData}
          />

          {/* Build / Pricing Dialog (Radix Dialog) */}
          <Suspense fallback={null}>
            <PricingModal
              isOpen={isPricingOpen}
              isPro={effectiveIsPro}
              onClose={() => setIsPricingOpen(false)}
              onToggleProPreview={setIsPro}
            />
          </Suspense>

          {/* Theme-synced Sonner Toasts */}
          <Toaster
            theme={theme}
            position="bottom-right"
            toastOptions={{
              style: {
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-default)',
                borderRadius: '8px',
                fontFamily: 'var(--font-sans)',
                fontSize: '13px',
              },
            }}
          />
        </div>
      </TooltipProvider>
    </MotionConfig>
  );
}

export default App;
