import { useState, useEffect, useMemo, lazy, Suspense } from 'react';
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
import { RealityCheckView } from './components/RealityCheckView';
import { LiveFeedView } from './components/LiveFeedView';
import { SavedJobsView } from './components/SavedJobsView';
import type { StartupClaimInput } from './components/FounderPortalView';
import type { DigestSubscription } from './components/DigestCard';
import { JobDetailSheet } from './components/JobDetailSheet';
import { PrivacyModal } from './components/PrivacyModal';
import { Lock } from 'lucide-react';

// Code-split heavy Pro studios & secondary screens so initial load stays <105 KB gzipped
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
  const [isPro, setIsPro] = useState<boolean>(() => readJson<boolean>(LS_PRO_PREVIEW, false));

  // Track last visit timestamp once on initial load for "new since last visit"
  const [previousVisitIso] = useState<string | null>(() => localStorage.getItem(LS_LAST_VISIT));

  const [inspected, setInspected] = useState<{ jobId: string; initialView: 'post' | 'pitch' } | null>(null);
  const [studioJobId, setStudioJobId] = useState<string | null>(null);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isPricingOpen, setIsPricingOpen] = useState(false);
  const [feedPresetQuery, setFeedPresetQuery] = useState<{ q: string; nonce: number }>({ q: '', nonce: 0 });

  // Capture ?ref=card referral visits once on initial load
  useEffect(() => {
    captureReferralParam();
  }, []);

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

  // Persist local state
  useEffect(() => {
    try {
      if (candidate) localStorage.setItem(LS_RESUME, JSON.stringify(candidate));
      else localStorage.removeItem(LS_RESUME);
    } catch {
      // ignore quota issues
    }
  }, [candidate]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_SAVED, JSON.stringify(savedEntries));
    } catch {
      // ignore quota issues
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

  const navItems: { id: ActiveScreen; num: string; label: string; badge?: string; pro?: boolean }[] = [
    { id: 'CHECK', num: '01', label: 'Reality Check' },
    { id: 'FEED', num: '02', label: 'Live Desk', badge: jobs.length > 0 ? String(jobs.length) : undefined },
    { id: 'TAILOR', num: '03', label: 'ATS Tailor', pro: true },
    { id: 'PREP', num: '04', label: 'Interview Prep', pro: true },
    { id: 'OFFERS', num: '05', label: 'Offer Lab', pro: true },
    { id: 'SAVED', num: '06', label: 'Shortlist', badge: savedEntries.length > 0 ? String(savedEntries.length) : undefined },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#EFECE4] text-[#111110]">
      {/* TIER 1: OBSIDIAN LIVE TELEMETRY TICKER */}
      <div className="bg-[#111110] text-[#F9F7F2] border-b border-[#2A2825] no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-9 flex items-center justify-between gap-4 text-[10px] font-mono-data uppercase tracking-[0.14em]">
          <div className="flex items-center gap-2.5 min-w-0 truncate text-[#B8B2A6]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#D9381E] shrink-0" />
            <span className="truncate">
              LIVE INDEX: {jobs.length || '—'} ROLES
              {feed?.stats
                ? ` · ${feed.stats.atsBoardsActive} ATS BOARDS · ${feed.stats.indiaCount} INDIA · ${feed.stats.remoteCount} REMOTE`
                : ''}
              <span className="hidden md:inline"> · LOCAL WEB WORKER ACTIVE</span>
            </span>
          </div>

          <div className="flex items-center gap-3.5 shrink-0">
            <button
              type="button"
              onClick={() => setScreen('INDEX')}
              className={`hidden sm:inline hover:text-[#F9F7F2] transition-colors ${
                screen === 'INDEX' ? 'text-[#D9381E] font-semibold' : 'text-[#9E988D]'
              }`}
            >
              Hiring Index
            </button>
            <button
              type="button"
              onClick={() => setScreen('FOUNDERS')}
              className={`hidden md:inline hover:text-[#F9F7F2] transition-colors ${
                screen === 'FOUNDERS' ? 'text-[#D9381E] font-semibold' : 'text-[#9E988D]'
              }`}
            >
              For Founders
            </button>
            <button
              type="button"
              onClick={() => setIsPrivacyOpen(true)}
              className="hidden sm:inline-flex items-center gap-1 text-[#9E988D] hover:text-[#F9F7F2] transition-colors"
            >
              <Lock className="w-2.5 h-2.5 text-[#27AE7A]" />
              <span>Privacy</span>
            </button>
            <button
              type="button"
              onClick={() => setIsPricingOpen(true)}
              className={`px-2 py-0.5 font-semibold transition-colors ${
                isPro
                  ? 'bg-[#0D6847] text-[#F9F7F2]'
                  : 'bg-[#D9381E] hover:bg-[#F9F7F2] hover:text-[#111110] text-[#F9F7F2]'
              }`}
            >
              {isPro ? 'PRO ACTIVE' : 'PRO · ₹499/MO'}
            </button>
          </div>
        </div>
      </div>

      {/* TIER 2: SWISS ARCHITECTURAL INSTRUMENT MASTHEAD */}
      <header className="sticky top-0 z-40 bg-[#F9F7F2]/95 backdrop-blur-xs border-b-2 border-[#111110] no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2.5 sm:py-0 sm:h-14">
          {/* Brand Mark */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setScreen('CHECK')}
              className="flex items-center gap-2.5 group"
            >
              <span className="w-6 h-6 bg-[#111110] text-[#F9F7F2] font-editorial font-semibold text-sm flex items-center justify-center relative">
                J
                <span className="w-1.5 h-1.5 bg-[#D9381E] absolute -top-0.5 -right-0.5" />
              </span>
              <span className="font-editorial text-2xl font-semibold text-[#111110] tracking-tight">
                JobPilot
              </span>
            </button>
          </div>

          {/* 6 Numbered Instrument Tabs */}
          <nav
            aria-label="Workspace navigation"
            className="flex items-center gap-0.5 sm:gap-1 overflow-x-auto pb-0.5 sm:pb-0"
          >
            {navItems.map((item) => {
              const active = screen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScreen(item.id)}
                  className={`px-2.5 py-1.5 text-[11px] font-mono-data uppercase tracking-wider font-semibold inline-flex items-center gap-1.5 whitespace-nowrap border transition-colors ${
                    active
                      ? 'bg-[#111110] text-[#F9F7F2] border-[#111110]'
                      : 'bg-transparent text-[#4A4741] border-transparent hover:border-[#111110] hover:text-[#111110]'
                  }`}
                >
                  <span className={active ? 'text-[#D9381E]' : 'text-[#767168]'}>{item.num}</span>
                  <span>{item.label}</span>
                  {item.pro && !isPro && (
                    <span
                      className={`text-[9px] px-1 py-0.2 ${
                        active ? 'bg-[#D9381E] text-white' : 'bg-[#FDECE8] text-[#D9381E]'
                      }`}
                    >
                      PRO
                    </span>
                  )}
                  {item.badge && (
                    <span
                      className={`text-[9.5px] px-1 ${
                        active ? 'bg-[#262522] text-[#F9F7F2]' : 'bg-[#EFECE4] text-[#111110]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* MAIN WORKSPACE */}
      <main className="flex-1">
        {feedError ? (
          <div className="max-w-xl mx-auto px-6 py-20 text-center space-y-3">
            <h1 className="font-editorial text-3xl text-[#111110]">Feed temporarily unavailable</h1>
            <p className="text-xs text-[#4A4741]">{feedError}</p>
          </div>
        ) : !feed ? (
          <div className="max-w-3xl mx-auto px-6 py-24 text-center">
            <p className="font-mono-data text-xs uppercase tracking-[0.16em] text-[#767168]">
              CALIBRATING LIVE STARTUP INDEX…
            </p>
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="max-w-3xl mx-auto px-6 py-24 text-center">
                <p className="font-mono-data text-xs uppercase tracking-[0.16em] text-[#767168]">
                  LOADING INSTRUMENT MODULE…
                </p>
              </div>
            }
          >
            {screen === 'CHECK' && (
              <RealityCheckView
                candidate={candidate}
                report={report}
                totalJobs={jobs.length}
                feedStats={feed.stats}
                fetchedAt={feed.fetchedAt}
                onSetCandidate={setCandidate}
                onAddSkill={handleAddSkill}
                onRemoveSkill={handleRemoveSkill}
                onGoToFeed={() => setScreen('FEED')}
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
                isPro={isPro}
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

      {/* SWISS ARCHITECTURAL FOOTER */}
      <footer className="border-t-2 border-[#111110] bg-[#F9F7F2] mt-12 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#4A4741]">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-editorial text-lg font-semibold text-[#111110]">JobPilot</span>
            <span className="font-mono-data text-[10px] uppercase tracking-wider text-[#767168]">
              // {jobs.length || 999} LIVE STARTUP ROLES · 100% LOCAL PDF PARSING
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono-data uppercase tracking-wider">
            <button
              type="button"
              onClick={() => setIsPricingOpen(true)}
              className="text-[#D9381E] font-semibold hover:underline"
            >
              Pricing &amp; Pro
            </button>
            <button
              type="button"
              onClick={() => setScreen('INDEX')}
              className="text-[#4A4741] hover:text-[#111110]"
            >
              Hiring Index
            </button>
            <button
              type="button"
              onClick={() => setScreen('FOUNDERS')}
              className="text-[#4A4741] hover:text-[#111110]"
            >
              For Founders
            </button>
            <a
              href="https://github.com/SAJAL-MALHOTRA/jobpilot/tree/master/extension"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#4A4741] hover:text-[#111110]"
            >
              Chrome Ext
            </a>
            <button
              type="button"
              onClick={() => setIsPrivacyOpen(true)}
              className="text-[#4A4741] hover:text-[#111110]"
            >
              Privacy
            </button>
          </div>
        </div>
      </footer>

      {/* Reading Sheet (Mobile / Quick Preview from Check & Shortlist) */}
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

      {/* Free vs Pro Pricing & Checkout Modal */}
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
  );
}

export default App;
