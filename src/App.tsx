import { useState, useEffect, useMemo, lazy, Suspense, useRef } from 'react';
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
import {
  ChevronDown,
  SlidersHorizontal,
  BookOpen,
  Scale,
  BarChart3,
  Building2,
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
  const [isPro, setIsPro] = useState<boolean>(() => readJson<boolean>(LS_PRO_PREVIEW, false));

  const [previousVisitIso] = useState<string | null>(() => localStorage.getItem(LS_LAST_VISIT));

  const [inspected, setInspected] = useState<{ jobId: string; initialView: 'post' | 'pitch' } | null>(null);
  const [studioJobId, setStudioJobId] = useState<string | null>(null);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isPricingOpen, setIsPricingOpen] = useState(false);
  const [isToolsOpen, setIsToolsOpen] = useState(false);
  const [feedPresetQuery, setFeedPresetQuery] = useState<{ q: string; nonce: number }>({ q: '', nonce: 0 });
  const toolsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    captureReferralParam();
  }, []);

  // Close Tools popover on outside click
  useEffect(() => {
    if (!isToolsOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) {
        setIsToolsOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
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

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      {/* SINGLE ULTRA-CLEAN APPLE / STRIPE / CAREERLIFT HEADER */}
      <header className="sticky top-0 z-40 bg-white/85 backdrop-blur-md border-b border-slate-200/70 no-print">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          {/* Brand */}
          <button
            type="button"
            onClick={() => setScreen('CHECK')}
            className="flex items-center gap-2.5 group"
          >
            <span className="w-8 h-8 rounded-xl bg-blue-600 text-white font-editorial font-bold text-sm flex items-center justify-center shadow-xs shadow-blue-600/25">
              J
            </span>
            <span className="font-editorial text-lg font-bold text-slate-900 tracking-tight">
              JobPilot
            </span>
          </button>

          {/* Minimal 3 Primary Links + Clean Tools Popover */}
          <nav aria-label="Primary navigation" className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => setScreen('CHECK')}
              className={`px-3.5 py-2 rounded-full text-sm font-medium transition-colors ${
                screen === 'CHECK'
                  ? 'bg-slate-100 text-slate-900 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              Match
            </button>

            <button
              type="button"
              onClick={() => setScreen('FEED')}
              className={`px-3.5 py-2 rounded-full text-sm font-medium transition-colors inline-flex items-center gap-1.5 ${
                screen === 'FEED'
                  ? 'bg-slate-100 text-slate-900 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span>Jobs</span>
              {jobs.length > 0 && (
                <span className="text-xs text-slate-400 tabular-nums hidden sm:inline">
                  {jobs.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setScreen('SAVED')}
              className={`px-3.5 py-2 rounded-full text-sm font-medium transition-colors inline-flex items-center gap-1.5 ${
                screen === 'SAVED'
                  ? 'bg-slate-100 text-slate-900 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span>Saved</span>
              {savedEntries.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-blue-50 text-blue-700 text-[11px] font-semibold tabular-nums">
                  {savedEntries.length}
                </span>
              )}
            </button>

            {/* Clean Tools Dropdown */}
            <div ref={toolsRef} className="relative">
              <button
                type="button"
                onClick={() => setIsToolsOpen((v) => !v)}
                className={`px-3.5 py-2 rounded-full text-sm font-medium transition-colors inline-flex items-center gap-1 ${
                  isToolActive || isToolsOpen
                    ? 'bg-slate-100 text-slate-900 font-semibold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <span>Tools</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                    isToolsOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isToolsOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-white border border-slate-200/90 shadow-xl shadow-slate-900/10 p-2 z-50 animate-paper-reveal">
                  <button
                    type="button"
                    onClick={() => {
                      setScreen('TAILOR');
                      setIsToolsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 flex items-start gap-3 transition-colors"
                  >
                    <SlidersHorizontal className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        <span>ATS Resume Tailor</span>
                        <span className="px-1.5 py-0.2 rounded-full bg-blue-50 text-blue-700 text-[10px] font-semibold">
                          Pro
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">Tailor bullets &amp; export clean PDF</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setScreen('PREP');
                      setIsToolsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 flex items-start gap-3 transition-colors"
                  >
                    <BookOpen className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        <span>Interview Prep</span>
                        <span className="px-1.5 py-0.2 rounded-full bg-blue-50 text-blue-700 text-[10px] font-semibold">
                          Pro
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">Drill your exact skill gaps &amp; rubrics</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setScreen('OFFERS');
                      setIsToolsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 flex items-start gap-3 transition-colors"
                  >
                    <Scale className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        <span>Offer &amp; ESOP Calculator</span>
                        <span className="px-1.5 py-0.2 rounded-full bg-blue-50 text-blue-700 text-[10px] font-semibold">
                          Pro
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">Compare cash vs equity + counter scripts</p>
                    </div>
                  </button>

                  <div className="my-1.5 border-t border-slate-100" />

                  <button
                    type="button"
                    onClick={() => {
                      setScreen('INDEX');
                      setIsToolsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-50 flex items-center gap-2.5 text-xs font-medium text-slate-700 transition-colors"
                  >
                    <BarChart3 className="w-3.5 h-3.5 text-slate-400" />
                    <span>Hiring Trends Index</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setScreen('FOUNDERS');
                      setIsToolsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-50 flex items-center gap-2.5 text-xs font-medium text-slate-700 transition-colors"
                  >
                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                    <span>For Founders</span>
                  </button>
                </div>
              )}
            </div>
          </nav>

          {/* Right CTA: Clean Single Pro Pill */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPricingOpen(true)}
              className={`px-3.5 py-2 rounded-full text-xs font-semibold transition-colors ${
                isPro
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                  : 'bg-slate-900 hover:bg-slate-800 text-white'
              }`}
            >
              {isPro ? 'Pro Active' : 'Get Pro'}
            </button>
          </div>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="flex-1">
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
              Pricing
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
              Chrome Extension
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
  );
}

export default App;
