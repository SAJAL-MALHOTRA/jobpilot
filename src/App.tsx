import { useState, useEffect, useMemo } from 'react';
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
import { MarketIndexView } from './components/MarketIndexView';
import { FounderPortalView, type StartupClaimInput } from './components/FounderPortalView';
import type { DigestSubscription } from './components/DigestCard';
import { JobDetailSheet } from './components/JobDetailSheet';
import { PrivacyModal } from './components/PrivacyModal';
import { Lock } from 'lucide-react';

const LS_RESUME = 'jobpilot_v3_resume';
const LS_SAVED = 'jobpilot_v3_saved';
const LS_LAST_VISIT = 'jobpilot_v3_last_visit';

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

  // Track last visit timestamp once on initial load for "new since last visit"
  const [previousVisitIso] = useState<string | null>(() => localStorage.getItem(LS_LAST_VISIT));

  const [inspected, setInspected] = useState<{ jobId: string; initialView: 'post' | 'pitch' } | null>(null);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [feedPresetQuery, setFeedPresetQuery] = useState<{ q: string; nonce: number }>({ q: '', nonce: 0 });

  // Capture ?ref=card referral visits once on initial load
  useEffect(() => {
    captureReferralParam();
  }, []);

  // Fetch real daily startup jobs JSON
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

  // Persist candidate & saved list locally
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

  // Update last-visit stamp once feed loads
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

  // Count how many posts are newer than user's previous session
  const newSinceLastVisit = useMemo(() => {
    if (!previousVisitIso || jobs.length === 0) return 0;
    const prevMs = new Date(previousVisitIso).getTime();
    if (Number.isNaN(prevMs)) return 0;
    return jobs.filter((j) => new Date(j.postedAt).getTime() > prevMs).length;
  }, [jobs, previousVisitIso]);

  // Reality Check report & live job match results
  const report = useMemo(() => {
    if (!candidate || jobs.length === 0) return null;
    return generateRealityCheck(candidate, jobs);
  }, [candidate, jobs]);

  // Unified JobMatchResult list (scored when resume exists; neutral preview when not)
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
    try {
      localStorage.removeItem(LS_RESUME);
      localStorage.removeItem(LS_SAVED);
      localStorage.removeItem(LS_LAST_VISIT);
      localStorage.removeItem('jobpilot_v3_digest');
      localStorage.removeItem('jobpilot_v3_digest_subscription');
      localStorage.removeItem('jobpilot_v3_claims');
    } catch {
      // ignore
    }
  };

  const handleJumpToFeedWithQuery = (q: string) => {
    setFeedPresetQuery((prev) => ({ q, nonce: prev.nonce + 1 }));
    setScreen('FEED');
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

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F5F0] text-[#141413]">
      {/* Minimal Editorial Masthead Navigation (3 screens only) */}
      <header className="sticky top-0 z-40 bg-[#F7F5F0]/95 backdrop-blur-xs border-b border-[#E2DDD3]">
        <div className="max-w-5xl mx-auto px-5 sm:px-8 h-14 flex items-center justify-between gap-4">
          {/* Brand */}
          <button
            type="button"
            onClick={() => setScreen('CHECK')}
            className="flex items-baseline gap-2 group"
          >
            <span className="font-editorial text-2xl text-[#141413] tracking-tight">JobPilot</span>
            <span className="hidden sm:inline text-[10px] font-mono-data uppercase tracking-widest text-[#78716C]">
              Honest Edition
            </span>
          </button>

          {/* Primary Navigation */}
          <nav aria-label="Main navigation" className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setScreen('CHECK')}
              className={`px-2.5 sm:px-3 py-1.5 rounded text-xs font-semibold transition-colors whitespace-nowrap ${
                screen === 'CHECK'
                  ? 'bg-[#141413] text-[#F7F5F0]'
                  : 'text-[#57534E] hover:text-[#141413] hover:bg-[#EFECE5]'
              }`}
            >
              Reality Check
            </button>

            <button
              type="button"
              onClick={() => setScreen('FEED')}
              className={`px-2.5 sm:px-3 py-1.5 rounded text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                screen === 'FEED'
                  ? 'bg-[#141413] text-[#F7F5F0]'
                  : 'text-[#57534E] hover:text-[#141413] hover:bg-[#EFECE5]'
              }`}
            >
              <span>Feed</span>
              {jobs.length > 0 && (
                <span
                  className={`font-mono-data text-[10px] ${
                    screen === 'FEED' ? 'text-[#D6D0C4]' : 'text-[#78716C]'
                  }`}
                >
                  {jobs.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setScreen('SAVED')}
              className={`px-2.5 sm:px-3 py-1.5 rounded text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                screen === 'SAVED'
                  ? 'bg-[#141413] text-[#F7F5F0]'
                  : 'text-[#57534E] hover:text-[#141413] hover:bg-[#EFECE5]'
              }`}
            >
              <span>Saved</span>
              {savedEntries.length > 0 && (
                <span
                  className={`font-mono-data text-[10px] px-1.5 py-0.2 rounded-full ${
                    screen === 'SAVED'
                      ? 'bg-[#0F5132] text-white'
                      : 'bg-[#E8F3EC] text-[#0F5132]'
                  }`}
                >
                  {savedEntries.length}
                </span>
              )}
            </button>

            <span className="hidden md:inline-block w-px h-4 bg-[#D6D0C4] mx-1" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setScreen('INDEX')}
              className={`hidden sm:inline-block px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                screen === 'INDEX'
                  ? 'bg-[#141413] text-[#F7F5F0]'
                  : 'text-[#57534E] hover:text-[#141413] hover:bg-[#EFECE5]'
              }`}
            >
              Hiring Index
            </button>

            <button
              type="button"
              onClick={() => setScreen('FOUNDERS')}
              className={`hidden md:inline-block px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                screen === 'FOUNDERS'
                  ? 'bg-[#141413] text-[#F7F5F0]'
                  : 'text-[#57534E] hover:text-[#141413] hover:bg-[#EFECE5]'
              }`}
            >
              For Founders
            </button>
          </nav>

          {/* Privacy Trigger */}
          <button
            type="button"
            onClick={() => setIsPrivacyOpen(true)}
            className="text-xs text-[#57534E] hover:text-[#141413] inline-flex items-center gap-1.5 transition-colors"
            title="Privacy & Data Sources"
          >
            <Lock className="w-3.5 h-3.5 text-[#0F5132]" />
            <span className="hidden sm:inline font-medium">Privacy</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {feedError ? (
          <div className="max-w-xl mx-auto px-6 py-20 text-center space-y-3">
            <h1 className="font-editorial text-3xl text-[#141413]">Feed temporarily unavailable</h1>
            <p className="text-xs text-[#57534E]">{feedError}</p>
          </div>
        ) : !feed ? (
          <div className="max-w-3xl mx-auto px-6 py-24 text-center">
            <p className="font-mono-data text-xs uppercase tracking-widest text-[#78716C]">
              Loading live HN startup feed…
            </p>
          </div>
        ) : (
          <>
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
                onToggleSave={handleToggleSave}
                onInspectMatch={(m, initialView = 'post') => {
                  trackEvent('job_opened', { sourceType: m.job.sourceType ?? 'hn', from: 'feed' });
                  setInspected({ jobId: m.job.id, initialView });
                }}
                onGoToCheck={() => setScreen('CHECK')}
                onSubscribeDigest={handleSubscribeDigest}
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
          </>
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#E2DDD3] mt-12">
        <div className="max-w-5xl mx-auto px-5 sm:px-8 py-6 flex flex-wrap items-center justify-between gap-3 text-xs text-[#78716C]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-editorial text-base text-[#141413]">JobPilot</span>
            <span>·</span>
            <span>Real jobs from 30 startup ATS boards &amp; HN Who’s Hiring · Parsed 100% in browser</span>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => setScreen('INDEX')}
              className="text-[#57534E] hover:text-[#141413] underline underline-offset-4 decoration-[#D6D0C4]"
            >
              Hiring Index
            </button>
            <button
              type="button"
              onClick={() => setScreen('FOUNDERS')}
              className="text-[#57534E] hover:text-[#141413] underline underline-offset-4 decoration-[#D6D0C4]"
            >
              For Founders
            </button>
            <a
              href="https://github.com/SAJAL-MALHOTRA/jobpilot/tree/master/extension"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#57534E] hover:text-[#141413] underline underline-offset-4 decoration-[#D6D0C4]"
            >
              Chrome Extension
            </a>
            <button
              type="button"
              onClick={() => setIsPrivacyOpen(true)}
              className="text-[#57534E] hover:text-[#141413] underline underline-offset-4 decoration-[#D6D0C4]"
            >
              Privacy &amp; sources
            </button>
          </div>
        </div>
      </footer>

      {/* Reading Sheet & Pitch Composer */}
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
    </div>
  );
}

export default App;
