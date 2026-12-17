import { useState, useEffect, useMemo, useRef, lazy, Suspense, useCallback } from 'react';
import { MotionConfig } from 'motion/react';
import { Toaster, toast } from 'sonner';
import type {
  ActiveScreen,
  ApplicationChannel,
  ApplicationRecord,
  ApplicationStatus,
  ApplicationStore,
  CandidateResume,
  JobMatchResult,
  JobsFeedPayload,
  RealJob,
  StartupLead,
  StartupLeadOpening,
  StartupLeadStore,
  TrackerPrefill,
} from './types';
import {
  APPLICATION_STORE_KEY,
  APPLICATION_STORE_VERSION,
  createAttemptId,
  getRecordConfirmation,
  getTodayDateString,
  inferApplicationKind,
  migrateApplicationStore,
  readApplicationStore,
  writeApplicationStore,
} from './lib/applicationStore';
import {
  STARTUP_LEAD_STORE_KEY,
  STARTUP_LEAD_STORE_VERSION,
  mergeStartupLeads,
  migrateStartupLeadStore,
  readStartupLeadStore,
  writeStartupLeadStore,
} from './lib/startupLeadStore';
import {
  mergeImportedContactsIntoLeads,
  type ContactImportPreview,
} from './lib/startupLeadContacts';
import { GITHUB_PROFILE_STORAGE_KEY } from './lib/githubProof';
import {
  AI_CONFIG_CHANGED_EVENT,
  AI_CONFIG_STORAGE_KEY,
  clearAiConfig,
  describeAiMode,
  OPEN_AI_SETTINGS_EVENT,
  readAiConfig,
  type AiConfig,
} from './lib/aiProvider';
import {
  clearInterviewSchedule,
  INTERVIEW_SCHEDULE_STORAGE_KEY,
  readInterviewSchedule,
  writeInterviewSchedule,
  type ScheduledInterview,
} from './lib/interviewScheduleStore';
import { addDaysToDateString, SUGGESTED_FOLLOW_UP_DAYS } from './lib/trackerRules';
import { sanitizeFeedJobs } from './lib/feedHygiene';
import {
  compareJobMatches,
  generateRealityCheck,
  isIndiaCandidate,
  scoreJobAgainstResume,
} from './lib/realityCheck';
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
import type { JobDetailViewTab } from './components/JobDetailSheet';
import { BrandMark } from './components/BrandMark';
import {
  Button,
  Chip,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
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
  Building2,
  Menu,
  Moon,
  Sun,
  X,
  ExternalLink,
  Sparkles,
} from 'lucide-react';

// Code-split secondary studios & screens for snappy initial paint
const LiveFeedView = lazy(() =>
  import('./components/LiveFeedView').then((m) => ({ default: m.LiveFeedView })),
);
const ApplicationTrackerView = lazy(() =>
  import('./components/ApplicationTrackerView').then((m) => ({
    default: m.ApplicationTrackerView,
  })),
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
const JobDetailSheet = lazy(() =>
  import('./components/JobDetailSheet').then((m) => ({ default: m.JobDetailSheet })),
);
const PrivacyModal = lazy(() =>
  import('./components/PrivacyModal').then((m) => ({ default: m.PrivacyModal })),
);
const AiSettingsModal = lazy(() =>
  import('./components/AiSettingsModal').then((m) => ({ default: m.AiSettingsModal })),
);

const LS_RESUME = 'jobpilot_v3_resume';
const LS_SAVED = APPLICATION_STORE_KEY;
const LS_LAST_VISIT = 'jobpilot_v3_last_visit';
const LS_PRO_PREVIEW = 'jobpilot_v3_pro_preview';
const LS_THEME = 'jobpilot_v3_theme';
const LS_SENDER_NAME = 'jobpilot_v3_sender_name';

function inferTrackChannel(job?: RealJob): ApplicationChannel {
  if (!job) return 'portal';
  return job.contactEmail || job.sourceType === 'hn' ? 'cold pitch' : 'portal';
}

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
  SAVED: '#/tracker',
  TRACKER: '#/tracker',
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
    case 'tracker':
      return 'TRACKER';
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

function parseTrackerPrefillFromHash(hash: string): TrackerPrefill | null {
  const qIndex = hash.indexOf('?');
  if (qIndex === -1) return null;
  const route = hash.slice(0, qIndex).replace(/^#\/?/, '').toLowerCase();
  if (route !== 'tracker' && route !== 'saved') return null;

  const params = new URLSearchParams(hash.slice(qIndex + 1));
  const company = (params.get('addCompany') ?? '').trim().slice(0, 120);
  const role = (params.get('addRole') ?? '').trim().slice(0, 140);
  if (!company && !role) return null;

  const rawLink = (params.get('addLink') ?? '').trim();
  let safeLink: string | undefined;
  if (rawLink) {
    try {
      const parsed = new URL(rawLink);
      if (parsed.protocol === 'https:') safeLink = parsed.toString();
    } catch {
      // ignore invalid deep-link URLs
    }
  }

  const rawChannel = (params.get('addChannel') ?? '').trim().toLowerCase();
  const channel: ApplicationChannel =
    rawChannel === 'cold pitch' ||
    rawChannel === 'referral' ||
    rawChannel === 'campus' ||
    rawChannel === 'portal'
      ? rawChannel
      : 'portal';

  return {
    company: company || 'Startup',
    role: role || 'Software Engineer',
    kind: inferApplicationKind(role),
    link: safeLink,
    channel,
    nonce: Date.now(),
  };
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
  const hadCandidateRef = useRef<boolean>(Boolean(candidate));
  const [senderNameOverride, setSenderNameOverride] = useState<string>(() => {
    try {
      return localStorage.getItem(LS_SENDER_NAME) ?? '';
    } catch {
      return '';
    }
  });
  const [matchRegionScope, setMatchRegionScope] = useState<'INDIA_GLOBAL' | 'ALL'>(() =>
    isIndiaCandidate(readJson<CandidateResume | null>(LS_RESUME, null)) ? 'INDIA_GLOBAL' : 'ALL',
  );
  const [applicationStore, setApplicationStore] = useState<ApplicationStore>(() =>
    readApplicationStore(),
  );
  const [startupLeadStore, setStartupLeadStore] = useState<StartupLeadStore>(() =>
    readStartupLeadStore(),
  );
  const [scheduleEvents, setScheduleEvents] = useState<ScheduledInterview[]>(() =>
    readInterviewSchedule(),
  );

  const handleChangeScheduleEvents = useCallback(
    (updater: (prev: ScheduledInterview[]) => ScheduledInterview[]) => {
      setScheduleEvents((prev) => {
        const next = updater(prev);
        writeInterviewSchedule(next);
        return next;
      });
    },
    [],
  );
  const [trackerPrefill, setTrackerPrefill] = useState<TrackerPrefill | null>(() => {
    if (typeof window === 'undefined') return null;
    const prefill = parseTrackerPrefillFromHash(window.location.hash);
    if (prefill) {
      window.history.replaceState(null, '', '#/tracker');
    }
    return prefill;
  });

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
  const [isAiSettingsOpen, setIsAiSettingsOpen] = useState(false);
  const [aiConfig, setAiConfig] = useState<AiConfig>(() => readAiConfig());
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  useEffect(() => {
    const onOpenAi = () => setIsAiSettingsOpen(true);
    const onAiChanged = () => setAiConfig(readAiConfig());
    window.addEventListener(OPEN_AI_SETTINGS_EVENT, onOpenAi);
    window.addEventListener(AI_CONFIG_CHANGED_EVENT, onAiChanged);
    return () => {
      window.removeEventListener(OPEN_AI_SETTINGS_EVENT, onOpenAi);
      window.removeEventListener(AI_CONFIG_CHANGED_EVENT, onAiChanged);
    };
  }, []);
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
      const extPrefill = parseTrackerPrefillFromHash(h);
      if (extPrefill) {
        setTrackerPrefill(extPrefill);
        window.history.replaceState(null, '', '#/tracker');
      }
      const matched = screenFromHash(h);
      if (matched) {
        setInspected(null);
        setScreen(matched);
      }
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
          const cleanJobs = sanitizeFeedJobs(data.jobs ?? []);
          setFeedError(null);
          setFeed({ ...data, jobs: cleanJobs, count: cleanJobs.length });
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
    writeApplicationStore(applicationStore);
  }, [applicationStore]);

  useEffect(() => {
    writeStartupLeadStore(startupLeadStore);
  }, [startupLeadStore]);

  // Multi-tab sync (F23): keep localStorage-backed state aligned across open JobPilot tabs
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (!e.key) return;
      if (e.key === APPLICATION_STORE_KEY && e.newValue) {
        try {
          setApplicationStore(migrateApplicationStore(JSON.parse(e.newValue)));
        } catch {
          // ignore malformed external writes
        }
      } else if (e.key === STARTUP_LEAD_STORE_KEY) {
        if (!e.newValue) {
          setStartupLeadStore({ version: STARTUP_LEAD_STORE_VERSION, items: [] });
        } else {
          try {
            setStartupLeadStore(migrateStartupLeadStore(JSON.parse(e.newValue)));
          } catch {
            // ignore malformed external writes
          }
        }
      } else if (e.key === LS_RESUME) {
        if (!e.newValue) {
          hadCandidateRef.current = false;
          setCandidate(null);
        } else {
          try {
            const parsed = JSON.parse(e.newValue) as CandidateResume;
            hadCandidateRef.current = Boolean(parsed);
            setCandidate(parsed);
          } catch {
            // ignore
          }
        }
      } else if (e.key === LS_SENDER_NAME) {
        setSenderNameOverride(e.newValue ?? '');
      } else if (e.key === LS_THEME && (e.newValue === 'light' || e.newValue === 'dark')) {
        setTheme(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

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
    const reportJobs =
      matchRegionScope === 'INDIA_GLOBAL' ? jobs.filter((j) => j.indiaFriendly) : jobs;
    return generateRealityCheck(candidate, reportJobs.length > 0 ? reportJobs : jobs);
  }, [candidate, jobs, matchRegionScope]);

  const allMatches = useMemo<JobMatchResult[]>(() => {
    if (!candidate) {
      return jobs.map((job) => {
        const jobSkills = job.skills ?? extractSkillsFromText(`${job.title} ${job.text}`);
        return {
          job,
          score: 0,
          tier: 'stretch',
          tierLabel: 'Stretch',
          unlistedStack: jobSkills.length === 0,
          jobSkills,
          matchedSkills: [],
          missingSkills: jobSkills,
          roleMatched: false,
          reasonLine: '',
        };
      });
    }
    if (report && report.matches.length === jobs.length) return report.matches;
    const scoredById = new Map<string, JobMatchResult>();
    if (report) {
      for (const m of report.matches) scoredById.set(m.job.id, m);
    }
    return jobs
      .map((job) => scoredById.get(job.id) ?? scoreJobAgainstResume(job, candidate))
      .sort(compareJobMatches);
  }, [candidate, report, jobs]);

  const matchById = useMemo(() => {
    const map = new Map<string, JobMatchResult>();
    for (const m of allMatches) map.set(m.job.id, m);
    return map;
  }, [allMatches]);

  const savedIds = useMemo(
    () => new Set(applicationStore.items.map((item) => item.sourceJobId ?? item.id)),
    [applicationStore.items],
  );

  const confirmedPitchJobIds = useMemo(
    () =>
      new Set(
        applicationStore.items
          .filter(
            (item) =>
              item.channel === 'cold pitch' &&
              item.status !== 'saved' &&
              getRecordConfirmation(item) === 'confirmed',
          )
          .map((item) => item.sourceJobId ?? item.id),
      ),
    [applicationStore.items],
  );

  const confirmedPortalJobIds = useMemo(
    () =>
      new Set(
        applicationStore.items
          .filter(
            (item) =>
              item.channel === 'portal' &&
              item.status !== 'saved' &&
              getRecordConfirmation(item) === 'confirmed',
          )
          .map((item) => item.sourceJobId ?? item.id),
      ),
    [applicationStore.items],
  );

  const updateStoreItems = useCallback(
    (updater: (items: ApplicationRecord[]) => ApplicationRecord[]) => {
      setApplicationStore((prev) => {
        const nowIso = new Date().toISOString();
        const nextItems = updater(prev.items);
        const nextIds = new Set(nextItems.map((i) => i.id));
        const nextDeleted: Record<string, string> = { ...(prev.deletedIds ?? {}) };
        for (const oldItem of prev.items) {
          if (!nextIds.has(oldItem.id)) {
            nextDeleted[oldItem.id] = nowIso;
          }
        }
        for (const id of nextIds) {
          if (nextDeleted[id]) delete nextDeleted[id];
        }
        const prevMap = new Map(prev.items.map((i) => [i.id, i]));
        const stamped = nextItems.map((item) => {
          const old = prevMap.get(item.id);
          if (!old || old !== item) {
            return item.updatedAt && item.updatedAt !== old?.updatedAt
              ? item
              : { ...item, updatedAt: nowIso };
          }
          return item;
        });
        return {
          version: APPLICATION_STORE_VERSION,
          items: stamped,
          deletedIds: nextDeleted,
        };
      });
    },
    [],
  );

  const effectiveSenderName = useMemo(() => {
    const generic = /^(candidate|engineer|anonymous|user)$/i;
    const override = senderNameOverride.trim();
    if (override && !generic.test(override)) return override;
    const saved = candidate?.senderName?.trim() ?? '';
    if (saved && !generic.test(saved)) return saved;
    const parsed = candidate?.name?.trim() ?? '';
    if (parsed && !generic.test(parsed)) return parsed;
    return '';
  }, [senderNameOverride, candidate]);

  const handleChangeSenderName = useCallback((nextName: string) => {
    const trimmed = nextName.trim();
    setSenderNameOverride(trimmed);
    try {
      if (trimmed) localStorage.setItem(LS_SENDER_NAME, trimmed);
      else localStorage.removeItem(LS_SENDER_NAME);
    } catch {
      // ignore storage errors
    }
    setCandidate((prev) => (prev ? { ...prev, senderName: trimmed || undefined } : prev));
  }, []);

  const handleSetCandidate = useCallback((next: CandidateResume | null) => {
    const wasEmpty = !hadCandidateRef.current;
    hadCandidateRef.current = Boolean(next);
    setCandidate(next);
    if (next) {
      setMatchRegionScope(isIndiaCandidate(next) ? 'INDIA_GLOBAL' : 'ALL');
      if (wasEmpty && typeof window !== 'undefined') {
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
        });
      }
    }
  }, []);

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

  const navigateTo = useCallback((next: ActiveScreen) => {
    setScreen(next);
    setInspected(null);
    setIsMobileMenuOpen(false);
    const targetHash = SCREEN_TO_HASH[next];
    if (typeof window !== 'undefined') {
      if (!window.location.hash.startsWith('#rc=')) {
        if (targetHash) {
          if (window.location.hash !== targetHash) {
            window.history.pushState(null, '', targetHash);
          }
        } else if (window.location.hash) {
          window.history.pushState(null, '', `${window.location.pathname}${window.location.search}`);
        }
      }
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, []);

  const removeTrackedJob = (jobId: string, companyLabel?: string) => {
    const idx = applicationStore.items.findIndex(
      (e) => e.id === jobId || e.sourceJobId === jobId,
    );
    const removed = idx >= 0 ? applicationStore.items[idx] : undefined;
    updateStoreItems((prev) => prev.filter((e) => e.id !== jobId && e.sourceJobId !== jobId));
    toast(companyLabel ? `Removed ${companyLabel} from Tracker` : 'Removed from Tracker', {
      action: removed
        ? {
            label: 'Undo',
            onClick: () => {
              updateStoreItems((prev) => {
                if (prev.some((e) => e.id === removed.id)) return prev;
                const copy = [...prev];
                copy.splice(Math.min(idx, copy.length), 0, removed);
                return copy;
              });
            },
          }
        : undefined,
    });
  };

  const addTrackedJob = (job: RealJob) => {
    const nowIso = new Date().toISOString();
    const today = getTodayDateString();
    const channel = inferTrackChannel(job);
    const attemptId = createAttemptId(channel);
    const newRecord: ApplicationRecord = {
      id: attemptId,
      company: job.company,
      role: job.title,
      kind: inferApplicationKind(job.title),
      link: job.link || job.sourceUrl || undefined,
      sourceJobId: job.id,
      channel,
      appliedOn: today,
      status: 'saved',
      statusChangedOn: today,
      confirmation: 'confirmed',
      updatedAt: nowIso,
      legacyStatus: 'saved',
      savedAt: nowIso,
    };

    updateStoreItems((prev) => {
      if (prev.some((e) => e.id === job.id || e.sourceJobId === job.id)) return prev;
      return [newRecord, ...prev];
    });

    toast.success(`Tracked ${job.company} — ${job.title}`, {
      action: {
        label: 'Open Tracker',
        onClick: () => {
          setInspected(null);
          navigateTo('TRACKER');
        },
      },
      cancel: {
        label: 'Undo',
        onClick: () =>
          updateStoreItems((prev) => prev.filter((e) => e.id !== attemptId)),
      },
    });
  };

  const handleToggleSave = (jobId: string) => {
    const job = matchById.get(jobId)?.job;
    const alreadyTracked = applicationStore.items.some(
      (e) => e.id === jobId || e.sourceJobId === jobId,
    );
    if (alreadyTracked) {
      removeTrackedJob(jobId, job?.company);
      return;
    }
    if (job) {
      addTrackedJob(job);
      return;
    }
    const nowIso = new Date().toISOString();
    const today = getTodayDateString();
    const attemptId = createAttemptId('portal');
    updateStoreItems((prev) => [
      {
        id: attemptId,
        company: '',
        role: '',
        kind: 'job',
        sourceJobId: jobId,
        channel: 'portal',
        appliedOn: today,
        status: 'saved',
        statusChangedOn: today,
        confirmation: 'confirmed',
        updatedAt: nowIso,
        legacyStatus: 'saved',
        savedAt: nowIso,
      },
      ...prev,
    ]);
    toast.success('Tracked in Application Tracker', {
      action: {
        label: 'Open Tracker',
        onClick: () => navigateTo('TRACKER'),
      },
    });
  };

  /**
   * Explicitly confirms a sent cold pitch (or follow-up on an existing cold pitch).
   * Gives each channel attempt its own stable ID so pitching and applying via portal
   * on the same role never overwrite each other.
   */
  const handleMarkPitched = (jobId: string, opts?: { isFollowUp?: boolean }) => {
    const job = matchById.get(jobId)?.job;
    const nowIso = new Date().toISOString();
    const today = getTodayDateString();
    const nextSuggestedFollowUp = addDaysToDateString(today, SUGGESTED_FOLLOW_UP_DAYS);

    const existingPitchBefore = applicationStore.items.find(
      (e) => (e.sourceJobId === jobId || e.id === jobId) && e.channel === 'cold pitch',
    );
    const existingSavedBefore = !existingPitchBefore
      ? applicationStore.items.find(
          (e) => (e.sourceJobId === jobId || e.id === jobId) && e.status === 'saved',
        )
      : undefined;
    const targetBefore = existingPitchBefore ?? existingSavedBefore;
    const createdAttemptId = createAttemptId('cold pitch');
    const isFollowUpOnExisting = Boolean(
      opts?.isFollowUp && existingPitchBefore && existingPitchBefore.status !== 'saved',
    );

    updateStoreItems((prev) => {
      const existingPitch = prev.find(
        (e) => (e.sourceJobId === jobId || e.id === jobId) && e.channel === 'cold pitch',
      );
      if (existingPitch) {
        return prev.map((e) => {
          if (e.id !== existingPitch.id) return e;
          const nextStatus: ApplicationStatus = e.status === 'saved' ? 'applied' : e.status;
          const isFollowUp = Boolean(opts?.isFollowUp && e.status !== 'saved');
          return {
            ...e,
            company: e.company || job?.company || '',
            role: e.role || job?.title || '',
            link: e.link || job?.link || job?.sourceUrl || undefined,
            channel: 'cold pitch',
            status: nextStatus,
            appliedOn: e.status === 'saved' ? today : e.appliedOn,
            statusChangedOn: nextStatus !== e.status ? today : e.statusChangedOn,
            confirmation: 'confirmed',
            updatedAt: nowIso,
            nextFollowUpOn: isFollowUp ? nextSuggestedFollowUp : e.nextFollowUpOn,
            followUpCount: isFollowUp ? (e.followUpCount ?? 0) + 1 : (e.followUpCount ?? 0),
            legacyStatus: e.legacyStatus === 'saved' || !e.legacyStatus ? 'pitched' : e.legacyStatus,
            legacyChannel: 'cold_pitch',
            sentAt: e.sentAt ?? nowIso,
          };
        });
      }

      // Upgrade a pure 'saved' bookmark (not yet applied via portal) into a confirmed cold-pitch attempt
      const savedBookmark = prev.find(
        (e) => (e.sourceJobId === jobId || e.id === jobId) && e.status === 'saved',
      );
      if (savedBookmark) {
        return prev.map((e) =>
          e.id !== savedBookmark.id
            ? e
            : {
                ...e,
                company: e.company || job?.company || '',
                role: e.role || job?.title || '',
                link: e.link || job?.link || job?.sourceUrl || undefined,
                channel: 'cold pitch',
                appliedOn: today,
                status: 'applied',
                statusChangedOn: today,
                confirmation: 'confirmed',
                updatedAt: nowIso,
                legacyStatus: 'pitched',
                legacyChannel: 'cold_pitch',
                sentAt: nowIso,
                followUpCount: 0,
              },
        );
      }

      // Otherwise create a brand-new independent cold-pitch attempt (preserves any existing portal attempt)
      return [
        {
          id: createdAttemptId,
          company: job?.company ?? '',
          role: job?.title ?? '',
          kind: inferApplicationKind(job?.title ?? ''),
          link: job?.link || job?.sourceUrl || undefined,
          sourceJobId: jobId,
          channel: 'cold pitch',
          appliedOn: today,
          status: 'applied',
          statusChangedOn: today,
          confirmation: 'confirmed',
          updatedAt: nowIso,
          legacyStatus: 'pitched',
          legacyChannel: 'cold_pitch',
          savedAt: nowIso,
          sentAt: nowIso,
          followUpCount: 0,
        },
        ...prev,
      ];
    });

    toast.success(
      isFollowUpOnExisting
        ? `Logged follow-up for ${job?.company ?? 'role'} — next reminder +${SUGGESTED_FOLLOW_UP_DAYS}d`
        : `Marked cold pitch sent to ${job?.company ?? 'startup'}`,
      {
        action: {
          label: 'Undo',
          onClick: () => {
            if (targetBefore) {
              updateStoreItems((prev) =>
                prev.map((e) => (e.id === targetBefore.id ? targetBefore : e)),
              );
            } else {
              updateStoreItems((prev) => prev.filter((e) => e.id !== createdAttemptId));
            }
          },
        },
      },
    );
  };

  /**
   * Explicitly confirms a submitted portal application.
   * Keeps its own attempt ID separate from any cold-pitch attempt for the same role.
   */
  const handleMarkPortalApplied = (jobId: string) => {
    const job = matchById.get(jobId)?.job;
    const existingPortalBefore = applicationStore.items.find(
      (e) => (e.sourceJobId === jobId || e.id === jobId) && e.channel === 'portal',
    );
    const existingSavedBefore = !existingPortalBefore
      ? applicationStore.items.find(
          (e) => (e.sourceJobId === jobId || e.id === jobId) && e.status === 'saved',
        )
      : undefined;
    const targetBefore = existingPortalBefore ?? existingSavedBefore;
    const createdAttemptId = createAttemptId('portal');
    const nowIso = new Date().toISOString();
    const today = getTodayDateString();

    updateStoreItems((prev) => {
      const existingPortal = prev.find(
        (e) => (e.sourceJobId === jobId || e.id === jobId) && e.channel === 'portal',
      );
      if (existingPortal) {
        return prev.map((e) => {
          if (e.id !== existingPortal.id) return e;
          const nextStatus: ApplicationStatus = e.status === 'saved' ? 'applied' : e.status;
          return {
            ...e,
            company: e.company || job?.company || '',
            role: e.role || job?.title || '',
            link: e.link || job?.link || job?.sourceUrl || undefined,
            channel: 'portal',
            status: nextStatus,
            appliedOn: e.status === 'saved' ? today : e.appliedOn,
            statusChangedOn: nextStatus !== e.status ? today : e.statusChangedOn,
            confirmation: 'confirmed',
            updatedAt: nowIso,
            legacyStatus: e.legacyStatus === 'saved' || !e.legacyStatus ? 'applied' : e.legacyStatus,
            legacyChannel: 'portal',
            sentAt: e.sentAt ?? nowIso,
          };
        });
      }

      const savedBookmark = prev.find(
        (e) => (e.sourceJobId === jobId || e.id === jobId) && e.status === 'saved',
      );
      if (savedBookmark) {
        return prev.map((e) =>
          e.id !== savedBookmark.id
            ? e
            : {
                ...e,
                company: e.company || job?.company || '',
                role: e.role || job?.title || '',
                link: e.link || job?.link || job?.sourceUrl || undefined,
                channel: 'portal',
                appliedOn: today,
                status: 'applied',
                statusChangedOn: today,
                confirmation: 'confirmed',
                updatedAt: nowIso,
                legacyStatus: 'applied',
                legacyChannel: 'portal',
                sentAt: nowIso,
              },
        );
      }

      return [
        {
          id: createdAttemptId,
          company: job?.company ?? '',
          role: job?.title ?? '',
          kind: inferApplicationKind(job?.title ?? ''),
          link: job?.link || job?.sourceUrl || undefined,
          sourceJobId: jobId,
          channel: 'portal',
          appliedOn: today,
          status: 'applied',
          statusChangedOn: today,
          confirmation: 'confirmed',
          updatedAt: nowIso,
          legacyStatus: 'applied',
          legacyChannel: 'portal',
          savedAt: nowIso,
          sentAt: nowIso,
        },
        ...prev,
      ];
    });

    toast.success(`Logged portal application for ${job?.company ?? 'role'}`, {
      action: {
        label: 'Undo',
        onClick: () => {
          if (targetBefore) {
            updateStoreItems((prev) =>
              prev.map((e) => (e.id === targetBefore.id ? targetBefore : e)),
            );
          } else {
            updateStoreItems((prev) => prev.filter((e) => e.id !== createdAttemptId));
          }
        },
      },
    });
  };

  /**
   * Clicking "Apply on Portal" opens the external form without assuming submission.
   * Prompts the user with a 1-click confirmation action once they finish submitting.
   */
  const handleOpenPortalLink = (jobId: string) => {
    if (confirmedPortalJobIds.has(jobId)) return;
    const job = matchById.get(jobId)?.job;
    toast(`Opened ${job?.company ?? 'portal'} — log it once you submit`, {
      action: {
        label: 'Log portal application',
        onClick: () => handleMarkPortalApplied(jobId),
      },
    });
  };

  const handleImportStartupLeads = useCallback((validLeads: StartupLead[]) => {
    setStartupLeadStore((prev) => {
      const merged = mergeStartupLeads(prev.items, validLeads);
      return {
        version: STARTUP_LEAD_STORE_VERSION,
        items: merged.items,
      };
    });
  }, []);

  const handleUpdateStartupLead = useCallback(
    (leadId: string, patch: Partial<StartupLead>) => {
      const nowIso = new Date().toISOString();
      setStartupLeadStore((prev) => ({
        version: STARTUP_LEAD_STORE_VERSION,
        items: prev.items.map((item) =>
          item.id === leadId ? { ...item, ...patch, updatedAt: nowIso } : item,
        ),
      }));
    },
    [],
  );

  const handleDeleteStartupLead = useCallback((lead: StartupLead) => {
    setStartupLeadStore((prev) => ({
      version: STARTUP_LEAD_STORE_VERSION,
      items: prev.items.filter((item) => item.id !== lead.id),
    }));
  }, []);

  const handleImportStartupLeadContacts = useCallback((preview: ContactImportPreview) => {
    setStartupLeadStore((prev) => ({
      version: STARTUP_LEAD_STORE_VERSION,
      items: mergeImportedContactsIntoLeads(prev.items, preview),
    }));
  }, []);

  /**
   * Explicitly confirms an internship inquiry sent to a StartupLead (or follow-up on an existing one).
   * Reuses the Tracker's confirmation and +7d follow-up behavior, recording at most one attempt per lead.
   */
  const handleMarkLeadPitched = (
    lead: StartupLead,
    details: {
      targetRole: string;
      contactEmail: string;
      highlight: string;
      isFollowUp?: boolean;
    },
  ) => {
    const nowIso = new Date().toISOString();
    const today = getTodayDateString();
    const nextSuggestedFollowUp = addDaysToDateString(today, SUGGESTED_FOLLOW_UP_DAYS);
    const cleanRole = details.targetRole.trim() || 'Software Engineering Intern';

    const existingBefore = applicationStore.items.find(
      (e) =>
        e.channel === 'cold pitch' &&
        ((lead.linkedAttemptId && e.id === lead.linkedAttemptId) || e.sourceLeadId === lead.id),
    );
    const leadBefore = startupLeadStore.items.find((l) => l.id === lead.id) ?? lead;
    const createdAttemptId = existingBefore?.id ?? createAttemptId('cold pitch');
    const isFollowUpOnExisting = Boolean(
      details.isFollowUp && existingBefore && existingBefore.status !== 'saved',
    );

    updateStoreItems((prev) => {
      const existing = prev.find(
        (e) =>
          e.channel === 'cold pitch' &&
          ((lead.linkedAttemptId && e.id === lead.linkedAttemptId) || e.sourceLeadId === lead.id),
      );
      if (existing) {
        return prev.map((e) => {
          if (e.id !== existing.id) return e;
          const nextStatus: ApplicationStatus = e.status === 'saved' ? 'applied' : e.status;
          const isFollowUp = Boolean(details.isFollowUp && e.status !== 'saved');
          return {
            ...e,
            company: lead.companyName || e.company,
            role: cleanRole || e.role,
            kind: 'internship',
            link: lead.website || lead.wellfoundProfileUrl || e.link,
            sourceLeadId: lead.id,
            channel: 'cold pitch',
            status: nextStatus,
            appliedOn: e.status === 'saved' ? today : e.appliedOn,
            statusChangedOn: nextStatus !== e.status ? today : e.statusChangedOn,
            confirmation: 'confirmed',
            updatedAt: nowIso,
            nextFollowUpOn: isFollowUp ? nextSuggestedFollowUp : e.nextFollowUpOn,
            followUpCount: isFollowUp ? (e.followUpCount ?? 0) + 1 : (e.followUpCount ?? 0),
            legacyStatus: e.legacyStatus === 'saved' || !e.legacyStatus ? 'pitched' : e.legacyStatus,
            legacyChannel: 'cold_pitch',
            sentAt: e.sentAt ?? nowIso,
          };
        });
      }

      return [
        {
          id: createdAttemptId,
          company: lead.companyName,
          role: cleanRole,
          kind: 'internship',
          link: lead.website || lead.wellfoundProfileUrl || undefined,
          sourceLeadId: lead.id,
          channel: 'cold pitch',
          appliedOn: today,
          status: 'applied',
          statusChangedOn: today,
          confirmation: 'confirmed',
          updatedAt: nowIso,
          note: lead.note,
          legacyStatus: 'pitched',
          legacyChannel: 'cold_pitch',
          savedAt: nowIso,
          sentAt: nowIso,
          followUpCount: 0,
        },
        ...prev,
      ];
    });

    setStartupLeadStore((prev) => ({
      version: STARTUP_LEAD_STORE_VERSION,
      items: prev.items.map((item) =>
        item.id === lead.id
          ? {
              ...item,
              targetRole: cleanRole,
              contactEmail: details.contactEmail.trim() || item.contactEmail,
              highlight: details.highlight.trim() || item.highlight,
              linkedAttemptId: createdAttemptId,
              updatedAt: nowIso,
            }
          : item,
      ),
    }));

    toast.success(
      isFollowUpOnExisting
        ? `Logged follow-up for ${lead.companyName} — next reminder +${SUGGESTED_FOLLOW_UP_DAYS}d`
        : `Marked internship pitch sent to ${lead.companyName}`,
      {
        action: {
          label: 'Undo',
          onClick: () => {
            if (existingBefore) {
              updateStoreItems((prev) =>
                prev.map((e) => (e.id === existingBefore.id ? existingBefore : e)),
              );
            } else {
              updateStoreItems((prev) => prev.filter((e) => e.id !== createdAttemptId));
            }
            setStartupLeadStore((prev) => ({
              version: STARTUP_LEAD_STORE_VERSION,
              items: prev.items.map((item) => (item.id === leadBefore.id ? leadBefore : item)),
            }));
          },
        },
      },
    );
  };

  const handleLogLeadOpeningApplied = (lead: StartupLead, opening: StartupLeadOpening) => {
    const nowIso = new Date().toISOString();
    const today = getTodayDateString();

    const existing = applicationStore.items.find(
      (e) =>
        e.channel === 'portal' &&
        e.status !== 'saved' &&
        ((e.link && e.link === opening.url) ||
          (e.sourceLeadId === lead.id &&
            e.role.trim().toLowerCase() === opening.title.trim().toLowerCase())),
    );
    if (existing) {
      toast(`${lead.companyName} — ${opening.title} is already logged in Applications`);
      return;
    }

    const createdAttemptId = createAttemptId('portal');
    updateStoreItems((prev) => [
      {
        id: createdAttemptId,
        company: lead.companyName,
        role: opening.title,
        kind: opening.isInternship ? 'internship' : 'job',
        link: opening.url,
        sourceLeadId: lead.id,
        channel: 'portal',
        appliedOn: today,
        status: 'applied',
        statusChangedOn: today,
        confirmation: 'confirmed',
        updatedAt: nowIso,
        legacyStatus: 'applied',
        legacyChannel: 'portal',
        savedAt: nowIso,
        sentAt: nowIso,
      },
      ...prev,
    ]);

    toast.success(`Logged portal application for ${lead.companyName} — ${opening.title}`, {
      action: {
        label: 'Undo',
        onClick: () =>
          updateStoreItems((prev) => prev.filter((e) => e.id !== createdAttemptId)),
      },
    });
  };

  const handleClearLocalData = () => {
    hadCandidateRef.current = false;
    setCandidate(null);
    setSenderNameOverride('');
    setApplicationStore({ version: APPLICATION_STORE_VERSION, items: [] });
    setStartupLeadStore({ version: STARTUP_LEAD_STORE_VERSION, items: [] });
    setScheduleEvents([]);
    setIsPro(false);
    try {
      localStorage.removeItem(LS_RESUME);
      localStorage.removeItem(LS_SAVED);
      localStorage.removeItem(STARTUP_LEAD_STORE_KEY);
      localStorage.removeItem(INTERVIEW_SCHEDULE_STORAGE_KEY);
      clearInterviewSchedule();
      localStorage.removeItem(GITHUB_PROFILE_STORAGE_KEY);
      localStorage.removeItem(AI_CONFIG_STORAGE_KEY);
      clearAiConfig();
      localStorage.removeItem(LS_LAST_VISIT);
      localStorage.removeItem(LS_PRO_PREVIEW);
      localStorage.removeItem(LS_SENDER_NAME);
      localStorage.removeItem('jobpilot_v3_digest');
      localStorage.removeItem('jobpilot_v3_digest_subscription');
      localStorage.removeItem('jobpilot_v3_claims');
      localStorage.removeItem('jobpilot_v3_prep_state');
    } catch {
      // ignore
    }
    toast.success('Cleared all local browser data');
  };

  const handleJumpToFeedWithQuery = (q: string) => {
    setFeedPresetQuery((prev) => ({ q, nonce: prev.nonce + 1 }));
    navigateTo('FEED');
  };

  const handleOpenTailorForJob = (jobId: string) => {
    setStudioJobId(jobId || null);
    navigateTo('TAILOR');
  };

  const handleOpenPrepForJob = (jobId: string) => {
    setStudioJobId(jobId || null);
    navigateTo('PREP');
  };

  const handleTrackFromJobDetail = (job: RealJob) => {
    const alreadyTracked = applicationStore.items.some(
      (e) => e.id === job.id || e.sourceJobId === job.id,
    );
    if (alreadyTracked) {
      toast(`${job.company} is in your Tracker`, {
        action: {
          label: 'Open Tracker',
          onClick: () => {
            setInspected(null);
            navigateTo('TRACKER');
          },
        },
        cancel: {
          label: 'Remove',
          onClick: () => removeTrackedJob(job.id, job.company),
        },
      });
      return;
    }

    addTrackedJob(job);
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
    if (screen !== 'CHECK') {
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
          <a href="#main-content" className="jp-skip-link">
            Skip to main content
          </a>

          {/* FLAT HAIRLINE HEADER POWERED BY RADIX DROPDOWN + TOOLTIP + SHEET */}
          <header
            className={`${isHeroLanding ? 'fixed top-0 inset-x-0' : 'sticky top-0'} z-40 ${
              isHeroOverlayHeader
                ? 'border-b-0 bg-transparent'
                : 'border-b backdrop-blur-md bg-[var(--bg-surface)]/90 border-[var(--border-subtle)]'
            } no-print transition-[background-color,border-color,backdrop-filter] duration-200`}
          >
            <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 h-16 flex md:grid md:grid-cols-[1fr_auto_1fr] items-center justify-between gap-4">
              {/* Brand (Left Rail) */}
              <div className="flex items-center justify-start">
                <button
                  type="button"
                  onClick={() => {
                    navigateTo('CHECK');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="flex items-center gap-2 shrink-0 min-h-11 sm:min-h-8 py-1 rounded-md transition-opacity hover:opacity-90"
                >
                  <span style={{ color: isHeroOverlayHeader ? '#60A5FA' : 'var(--accent-text)' }}>
                    <BrandMark size={22} />
                  </span>
                  <span
                    className="font-editorial text-[16px] font-bold tracking-[-0.025em]"
                    style={{ color: isHeroOverlayHeader ? '#FFFFFF' : 'var(--text-primary)' }}
                  >
                    JobPilot
                  </span>
                </button>
              </div>

              {/* Dead-Center Desktop Navigation: Landing anchors on State A, workspace links inside app */}
              <nav aria-label="Primary navigation" className="hidden md:flex items-center justify-center gap-1">
                {!isHeroLanding && (
                  <button
                    type="button"
                    onClick={() => navigateTo('CHECK')}
                    aria-current={screen === 'CHECK' ? 'page' : undefined}
                    className={`px-3.5 py-1.5 rounded-full text-[13.5px] font-medium transition-colors inline-flex items-center ${
                      screen === 'CHECK'
                        ? 'bg-[var(--bg-recessed)] text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span>{candidate ? 'Matches' : 'Match CV'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => navigateTo('FEED')}
                  aria-current={screen === 'FEED' ? 'page' : undefined}
                  className={`px-3.5 py-1.5 rounded-full text-[13.5px] font-medium transition-colors inline-flex items-center ${
                    isHeroOverlayHeader
                      ? 'text-white/80 hover:text-white hover:bg-white/[0.08]'
                      : screen === 'FEED'
                        ? 'bg-[var(--bg-recessed)] text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span>Jobs</span>
                </button>

                {isHeroLanding && (
                  <>
                    <button
                      type="button"
                      onClick={() => scrollToLandingSection('examples')}
                      className={`px-3.5 py-1.5 rounded-full text-[13.5px] font-medium transition-colors ${
                        isHeroOverlayHeader
                          ? 'text-white/80 hover:text-white hover:bg-white/[0.08]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      Examples
                    </button>

                    <button
                      type="button"
                      onClick={() => scrollToLandingSection('how-it-works')}
                      className={`px-3.5 py-1.5 rounded-full text-[13.5px] font-medium transition-colors ${
                        isHeroOverlayHeader
                          ? 'text-white/80 hover:text-white hover:bg-white/[0.08]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      How it works
                    </button>
                  </>
                )}

                {hasCheckout && (
                  <button
                    type="button"
                    onClick={() => setIsPricingOpen(true)}
                    className={`px-3.5 py-1.5 rounded-full text-[13.5px] font-medium transition-colors ${
                      isHeroOverlayHeader
                        ? 'text-white/80 hover:text-white hover:bg-white/[0.08]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    Pricing
                  </button>
                )}

                {/* Radix DropdownMenu for Tools (full arrow-key nav, Esc, outside-click) */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-current={isToolActive ? 'page' : undefined}
                      className={`px-3.5 py-1.5 rounded-full text-[13.5px] font-medium transition-colors inline-flex items-center gap-1 ${
                        isHeroOverlayHeader
                          ? 'text-white/80 hover:text-white hover:bg-white/[0.08]'
                          : isToolActive
                            ? 'bg-[var(--bg-recessed)] text-[var(--text-primary)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>Tools</span>
                      <ChevronDown className="w-3.5 h-3.5 opacity-75" />
                    </button>
                  </DropdownMenuTrigger>

                  <DropdownMenuContent className="w-72">
                    <DropdownMenuLabel>Career tools</DropdownMenuLabel>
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
                              className="text-xs mt-0.5"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {tool.desc}
                            </p>
                          </div>
                        </DropdownMenuItem>
                      );
                    })}

                    <DropdownMenuSeparator />

                    <DropdownMenuLabel>Reference</DropdownMenuLabel>
                    <DropdownMenuItem
                      onSelect={() => navigateTo('INDEX')}
                      className="items-center font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                      <span>Hiring Trends Index</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => navigateTo('FOUNDERS')}
                      className="items-center font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Building2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Submit a startup board</span>
                    </DropdownMenuItem>

                    <DropdownMenuSeparator />

                    <DropdownMenuItem
                      onSelect={() => setIsAiSettingsOpen(true)}
                      className="items-center justify-between font-medium"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                        <span>AI Assist (Optional)</span>
                      </span>
                      <span
                        className="font-mono-data text-xs"
                        style={{
                          color: aiConfig.mode === 'off' ? 'var(--text-muted)' : 'var(--ok-fg)',
                        }}
                      >
                        {describeAiMode(aiConfig).shortLabel}
                      </span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </nav>

              {/* Right Controls (Right Rail): Sleek Tracker Pill + Ghost Theme Toggle + Mobile Sheet Trigger */}
              <div className="flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => navigateTo('TRACKER')}
                  aria-current={screen === 'TRACKER' || screen === 'SAVED' ? 'page' : undefined}
                  className={`inline-flex items-center gap-1.5 h-11 sm:h-8 px-3.5 rounded-full text-[13px] font-medium border transition-colors ${
                    isHeroOverlayHeader
                      ? 'bg-white/[0.08] hover:bg-white/[0.15] border-white/[0.14] text-white'
                      : screen === 'TRACKER'
                        ? 'bg-[var(--text-primary)] border-[var(--text-primary)] text-[var(--bg-canvas)]'
                        : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border-[var(--border-default)] text-[var(--text-primary)]'
                  }`}
                >
                  <span>Tracker</span>
                  {applicationStore.items.length > 0 && (
                    <span className="font-mono-data text-xs opacity-85">
                      {applicationStore.items.length}
                    </span>
                  )}
                </button>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={handleToggleTheme}
                      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                      className={`inline-flex items-center justify-center h-11 w-11 sm:h-8 sm:w-8 rounded-full transition-colors ${
                        isHeroOverlayHeader
                          ? 'text-white/75 hover:text-white hover:bg-white/[0.1]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {theme === 'dark' ? (
                        <Sun className="w-4 h-4" />
                      ) : (
                        <Moon className="w-4 h-4" />
                      )}
                    </button>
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
                  className={`md:hidden inline-flex items-center justify-center h-11 w-11 sm:h-8 sm:w-8 rounded-full border transition-colors ${
                    isHeroOverlayHeader
                      ? 'bg-white/[0.08] border-white/[0.14] text-white'
                      : 'bg-[var(--bg-surface)] border-[var(--border-default)] text-[var(--text-primary)]'
                  }`}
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

              <nav aria-label="Mobile navigation" className="space-y-3">
                <div className="space-y-0.5">
                  <div
                    className="px-3 pt-1 pb-1 font-mono-data text-[11px] uppercase tracking-wider"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Workspace
                  </div>
                  {(
                    [
                      { id: 'CHECK', label: candidate ? 'Matches' : 'Match CV' },
                      { id: 'FEED', label: `Jobs (${jobs.length.toLocaleString()})` },
                      {
                        id: 'TRACKER',
                        label:
                          applicationStore.items.length > 0
                            ? `Tracker (${applicationStore.items.length})`
                            : 'Tracker',
                      },
                    ] as { id: ActiveScreen; label: string }[]
                  ).map((item) => {
                    const isActive =
                      screen === item.id || (item.id === 'TRACKER' && screen === 'SAVED');
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigateTo(item.id)}
                        aria-current={isActive ? 'page' : undefined}
                        className="w-full text-left px-3 py-2.5 rounded-md text-sm font-medium transition-colors"
                        style={
                          isActive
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
                    );
                  })}
                </div>

                <div className="space-y-0.5 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div
                    className="px-3 pb-1 font-mono-data text-[11px] uppercase tracking-wider"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Tools
                  </div>
                  {(
                    [
                      { id: 'TAILOR', label: hasCheckout ? 'ATS Resume Tailor (Pro)' : 'ATS Resume Tailor' },
                      { id: 'PREP', label: hasCheckout ? 'Interview Prep (Pro)' : 'Interview Prep' },
                      { id: 'OFFERS', label: hasCheckout ? 'Offer & ESOP Calculator (Pro)' : 'Offer & ESOP Calculator' },
                      { id: 'INDEX', label: 'Hiring Trends Index' },
                    ] as { id: ActiveScreen; label: string }[]
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      aria-current={screen === item.id ? 'page' : undefined}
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
                </div>

                <div className="space-y-0.5 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setIsPrivacyOpen(true);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-md text-sm font-medium transition-colors"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Privacy &amp; Sources
                  </button>
                </div>
              </nav>
            </SheetContent>
          </Sheet>

          {/* MAIN CONTENT */}
          <main id="main-content" className="flex-1">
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

            {feedError && screen !== 'CHECK' && screen !== 'TRACKER' ? (
              <div className="px-4 sm:px-8 py-16">
                <ErrorState
                  title="Unable to load job feed"
                  description={feedError}
                  onRetry={handleReloadFeed}
                />
              </div>
            ) : !feed && screen !== 'TRACKER' && !(screen === 'CHECK' && !candidate) ? (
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
                    matchRegionScope={matchRegionScope}
                    onChangeMatchRegionScope={setMatchRegionScope}
                    onTrackJob={handleTrackFromJobDetail}
                    savedIds={savedIds}
                    onSetCandidate={handleSetCandidate}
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
                    onOpenSaved={() => navigateTo('TRACKER')}
                    onOpenPrivacy={() => setIsPrivacyOpen(true)}
                  />
                )}

                {screen === 'FEED' && feed && (
                  <LiveFeedView
                    key={feedPresetQuery.nonce}
                    matches={allMatches}
                    candidate={candidate}
                    senderName={effectiveSenderName}
                    onChangeSenderName={handleChangeSenderName}
                    feedStats={feed.stats}
                    fetchedAt={feed.fetchedAt}
                    newSinceLastVisit={newSinceLastVisit}
                    savedIds={savedIds}
                    confirmedPitchJobIds={confirmedPitchJobIds}
                    confirmedPortalJobIds={confirmedPortalJobIds}
                    initialQuery={feedPresetQuery.q}
                    initialRegion={candidate ? matchRegionScope : undefined}
                    isPro={effectiveIsPro}
                    onToggleSave={handleToggleSave}
                    onTrackJob={handleTrackFromJobDetail}
                    onMarkPitched={handleMarkPitched}
                    onOpenPortalLink={handleOpenPortalLink}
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

                {(screen === 'TRACKER' || screen === 'SAVED') && (
                  <ApplicationTrackerView
                    key={trackerPrefill?.nonce ?? 0}
                    items={applicationStore.items}
                    store={applicationStore}
                    jobs={jobs}
                    startupLeads={startupLeadStore.items}
                    onImportStartupLeads={handleImportStartupLeads}
                    onImportStartupLeadContacts={handleImportStartupLeadContacts}
                    onUpdateStartupLead={handleUpdateStartupLead}
                    onDeleteStartupLead={handleDeleteStartupLead}
                    onMarkLeadPitched={handleMarkLeadPitched}
                    onLogLeadOpeningApplied={handleLogLeadOpeningApplied}
                    onFilterCompanyInFeed={handleJumpToFeedWithQuery}
                    matchById={matchById}
                    candidate={candidate}
                    senderName={effectiveSenderName}
                    onChangeSenderName={handleChangeSenderName}
                    prefill={trackerPrefill}
                    onClearPrefill={() => setTrackerPrefill(null)}
                    onChangeItems={updateStoreItems}
                    onReplaceStore={setApplicationStore}
                    onInspectMatch={(m, initialView = 'post') =>
                      setInspected({ jobId: m.job.id, initialView })
                    }
                    onOpenTailorForJob={handleOpenTailorForJob}
                    onOpenPrepForJob={handleOpenPrepForJob}
                    scheduleEvents={scheduleEvents}
                    onChangeScheduleEvents={handleChangeScheduleEvents}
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
                  <p className="text-xs sm:text-[13px] leading-relaxed max-w-xs text-pretty">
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
                  <ul className="space-y-0.5 sm:space-y-2">
                    <li>
                      <button
                        type="button"
                        onClick={() => {
                          navigateTo('CHECK');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="inline-flex items-center min-h-11 sm:min-h-0 hover:underline"
                      >
                        Match CV
                      </button>
                    </li>
                    <li>
                      <button type="button" onClick={() => navigateTo('FEED')} className="inline-flex items-center min-h-11 sm:min-h-0 hover:underline">
                        Jobs
                      </button>
                    </li>
                    <li>
                      <button type="button" onClick={() => navigateTo('TRACKER')} className="inline-flex items-center min-h-11 sm:min-h-0 hover:underline">
                        Tracker
                      </button>
                    </li>
                    <li>
                      <button type="button" onClick={() => navigateTo('INDEX')} className="inline-flex items-center min-h-11 sm:min-h-0 hover:underline">
                        Hiring Trends
                      </button>
                    </li>
                    <li>
                      <button type="button" onClick={() => setIsPricingOpen(true)} className="inline-flex items-center min-h-11 sm:min-h-0 hover:underline">
                        {hasCheckout ? 'Pricing' : 'What’s Free & Local'}
                      </button>
                    </li>
                  </ul>
                </div>

                {/* Tools Links */}
                <div className="md:col-span-2 space-y-2.5 text-xs">
                  <div
                    className="font-semibold"
                    style={{ color: isHeroLanding ? '#FFFFFF' : 'var(--text-primary)' }}
                  >
                    Tools
                  </div>
                  <ul className="space-y-0.5 sm:space-y-2">
                    <li>
                      <button type="button" onClick={() => navigateTo('TAILOR')} className="inline-flex items-center min-h-11 sm:min-h-0 hover:underline">
                        ATS Resume Tailor
                      </button>
                    </li>
                    <li>
                      <button type="button" onClick={() => navigateTo('PREP')} className="inline-flex items-center min-h-11 sm:min-h-0 hover:underline">
                        Interview Prep
                      </button>
                    </li>
                    <li>
                      <button type="button" onClick={() => navigateTo('OFFERS')} className="inline-flex items-center min-h-11 sm:min-h-0 hover:underline">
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
                  <ul className="space-y-0.5 sm:space-y-2">
                    <li>
                      <a
                        href="https://github.com/SAJAL-MALHOTRA/jobpilot/issues/new?title=Add+startup+ATS+board"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 min-h-11 sm:min-h-0 hover:underline"
                      >
                        <span>Submit a startup board</span>
                        <ExternalLink className="w-3 h-3 opacity-70 shrink-0" aria-hidden="true" />
                      </a>
                    </li>
                    <li>
                      <a
                        href="https://github.com/SAJAL-MALHOTRA/jobpilot/tree/master/extension"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 min-h-11 sm:min-h-0 hover:underline"
                      >
                        <span>Chrome Extension</span>
                        <ExternalLink className="w-3 h-3 opacity-70 shrink-0" aria-hidden="true" />
                      </a>
                    </li>
                    <li>
                      <button type="button" onClick={() => setIsPrivacyOpen(true)} className="inline-flex items-center min-h-11 sm:min-h-0 hover:underline">
                        Privacy &amp; Sources
                      </button>
                    </li>
                  </ul>
                </div>
              </div>

              <div className="pt-6 flex flex-wrap items-center justify-between gap-3 text-xs font-mono-data">
                <span>Client-side PDF parsing · 0 KB uploaded</span>
                <span>Direct Greenhouse · Lever · Ashby · HN feeds</span>
              </div>
            </div>
          </footer>

          {/* Accessible Job Detail Slide-Over Sheet (Radix Dialog) */}
          {inspectedMatch && (
            <Suspense fallback={null}>
              <JobDetailSheet
                key={`${inspectedMatch.job.id}-${inspected?.initialView ?? 'post'}-${candidate?.skills.length ?? 0}`}
                match={inspectedMatch}
                candidate={candidate}
                senderName={effectiveSenderName}
                onChangeSenderName={handleChangeSenderName}
                isPro={effectiveIsPro}
                onOpenPricing={() => setIsPricingOpen(true)}
                isSaved={savedIds.has(inspectedMatch.job.id)}
                hasConfirmedPitch={confirmedPitchJobIds.has(inspectedMatch.job.id)}
                hasConfirmedPortal={confirmedPortalJobIds.has(inspectedMatch.job.id)}
                onToggleSave={handleToggleSave}
                onTrackJob={handleTrackFromJobDetail}
                onMarkPitched={handleMarkPitched}
                onOpenPortalLink={handleOpenPortalLink}
                onMarkPortalApplied={handleMarkPortalApplied}
                onOpenTailorForJob={handleOpenTailorForJob}
                onClose={() => setInspected(null)}
                initialView={inspected?.initialView ?? 'post'}
              />
            </Suspense>
          )}

          {/* Privacy & Data Sources Dialog (Radix Dialog) */}
          {isPrivacyOpen && (
            <Suspense fallback={null}>
              <PrivacyModal
                isOpen={isPrivacyOpen}
                onClose={() => setIsPrivacyOpen(false)}
                sources={feed?.sources ?? []}
                fetchedAt={feed?.fetchedAt ?? ''}
                onClearLocalData={handleClearLocalData}
              />
            </Suspense>
          )}

          {/* Optional AI Assist Settings Dialog (Radix Dialog) */}
          {isAiSettingsOpen && (
            <Suspense fallback={null}>
              <AiSettingsModal
                isOpen={isAiSettingsOpen}
                onClose={() => setIsAiSettingsOpen(false)}
              />
            </Suspense>
          )}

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
