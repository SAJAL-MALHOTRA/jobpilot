import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { CandidateResume, RealJob } from '../types';
import { isCheckoutConfigured } from '../lib/platformClient';
import { EmptyState } from './ui';
import {
  buildInterviewDossier,
  getJobSkillBreakdown,
  type PrepQuestion,
} from '../lib/interviewEngine';
import {
  AI_CONFIG_CHANGED_EVENT,
  critiqueInterviewAnswerWithAi,
  isAiReady,
  readAiConfig,
  requestOpenAiSettings,
  type AiConfig,
  type InterviewCritiqueResult,
} from '../lib/aiProvider';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  Printer,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';

export interface InterviewPrepViewProps {
  candidate: CandidateResume | null;
  jobs: RealJob[];
  selectedJobId: string | null;
  isPro: boolean;
  onSelectJobId: (jobId: string) => void;
  onOpenPricing: () => void;
}

type PrepConfidence = 'not_ready' | 'reviewing' | 'sharp';
type StatusFilter = 'all' | PrepConfidence;

const LS_PREP_STATE = 'jobpilot_v3_prep_state';

function readPrepState(): Record<string, PrepConfidence> {
  try {
    const raw = localStorage.getItem(LS_PREP_STATE);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const safe: Record<string, PrepConfidence> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v === 'not_ready' || v === 'reviewing' || v === 'sharp') {
        safe[k] = v;
      }
    }
    return safe;
  } catch {
    return {};
  }
}

function makeQuestionKey(jobId: string, questionId: string): string {
  return `${jobId}::${questionId}`;
}

interface IndexedJobOption {
  job: RealJob;
  matchedCount: number;
  totalSkills: number;
  searchHaystack: string;
}

interface GroupedJobOptions {
  label: string;
  items: IndexedJobOption[];
}

const CONFIDENCE_OPTIONS: {
  value: PrepConfidence;
  label: string;
  shortLabel: string;
}[] = [
  { value: 'not_ready', label: 'Not Ready', shortLabel: 'Not Ready' },
  { value: 'reviewing', label: 'Reviewing', shortLabel: 'Reviewing' },
  { value: 'sharp', label: 'Sharp', shortLabel: 'Sharp' },
];

export const InterviewPrepView: React.FC<InterviewPrepViewProps> = ({
  candidate,
  jobs,
  selectedJobId,
  isPro,
  onSelectJobId,
  onOpenPricing,
}) => {
  const [prepState, setPrepState] = useState<Record<string, PrepConfidence>>(() => readPrepState());
  const [expandedRubrics, setExpandedRubrics] = useState<Record<string, boolean>>({});
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [jobQuery, setJobQuery] = useState('');
  const [copiedFounderAll, setCopiedFounderAll] = useState(false);
  const [copiedFounderIndex, setCopiedFounderIndex] = useState<number | null>(null);
  const [aiConfig, setAiConfig] = useState<AiConfig>(() => readAiConfig());
  const [practiceOpenById, setPracticeOpenById] = useState<Record<string, boolean>>({});
  const [practiceDraftById, setPracticeDraftById] = useState<Record<string, string>>({});
  const [critiqueLoadingById, setCritiqueLoadingById] = useState<Record<string, boolean>>({});
  const [critiqueResultById, setCritiqueResultById] = useState<Record<string, InterviewCritiqueResult>>({});

  useEffect(() => {
    const onConfigChanged = () => setAiConfig(readAiConfig());
    window.addEventListener(AI_CONFIG_CHANGED_EVENT, onConfigChanged);
    return () => window.removeEventListener(AI_CONFIG_CHANGED_EVENT, onConfigChanged);
  }, []);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  // Persist confidence state to localStorage (write-only effect, no setState)
  useEffect(() => {
    try {
      localStorage.setItem(LS_PREP_STATE, JSON.stringify(prepState));
    } catch {
      // Ignore storage quota errors
    }
  }, [prepState]);

  // Close job selector dropdown on outside click or Escape key
  useEffect(() => {
    if (!dropdownOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [dropdownOpen]);

  // Clean up clipboard feedback timer on unmount
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Index jobs once per jobs/candidate change for fast grouped dropdown & smart default selection
  const indexedJobs = useMemo<IndexedJobOption[]>(() => {
    const candSet = candidate ? new Set(candidate.skills.map((s) => s.toLowerCase())) : null;
    return jobs.map((job) => {
      const skillList = job.skills ?? [];
      let matchedCount = 0;
      if (candSet && skillList.length > 0) {
        for (const sk of skillList) {
          if (candSet.has(sk.toLowerCase())) matchedCount += 1;
        }
      }
      return {
        job,
        matchedCount,
        totalSkills: skillList.length,
        searchHaystack: `${job.company} ${job.title} ${job.location} ${skillList.join(' ')}`.toLowerCase(),
      };
    });
  }, [jobs, candidate]);

  // Resolve active job cleanly without triggering effects
  const activeJob = useMemo<RealJob | null>(() => {
    if (jobs.length === 0) return null;
    if (selectedJobId) {
      const exact = jobs.find((j) => j.id === selectedJobId);
      if (exact) return exact;
    }
    if (candidate && indexedJobs.length > 0) {
      let best = indexedJobs[0];
      for (const item of indexedJobs) {
        if (
          item.matchedCount > best.matchedCount ||
          (item.matchedCount === best.matchedCount && item.totalSkills > best.totalSkills)
        ) {
          best = item;
        }
      }
      return best.job;
    }
    return jobs[0];
  }, [jobs, selectedJobId, candidate, indexedJobs]);

  // Grouped & searchable dropdown options
  const groupedJobOptions = useMemo<GroupedJobOptions[]>(() => {
    const q = jobQuery.trim().toLowerCase();
    const filtered = q
      ? indexedJobs.filter((item) => item.searchHaystack.includes(q))
      : indexedJobs;

    const groups: GroupedJobOptions[] = [];
    const usedIds = new Set<string>();

    if (candidate) {
      const strongOverlap = filtered
        .filter((item) => item.matchedCount >= 2)
        .sort(
          (a, b) =>
            b.matchedCount - a.matchedCount ||
            (b.totalSkills > 0 ? b.matchedCount / b.totalSkills : 0) -
              (a.totalSkills > 0 ? a.matchedCount / a.totalSkills : 0),
        )
        .slice(0, q ? 40 : 25);

      if (strongOverlap.length > 0) {
        for (const item of strongOverlap) usedIds.add(item.job.id);
        groups.push({ label: 'Strong resume match', items: strongOverlap });
      }
    }

    const founderDirect = filtered
      .filter((item) => !usedIds.has(item.job.id) && (item.job.ycBacked || item.job.sourceType === 'hn'))
      .slice(0, q ? 40 : 30);
    if (founderDirect.length > 0) {
      for (const item of founderDirect) usedIds.add(item.job.id);
      groups.push({ label: 'YC-backed & founder-direct', items: founderDirect });
    }

    const atsBoards = filtered
      .filter((item) => !usedIds.has(item.job.id))
      .slice(0, q ? 40 : 35);
    if (atsBoards.length > 0) {
      groups.push({ label: 'Startup job boards', items: atsBoards });
    }

    return groups;
  }, [indexedJobs, jobQuery, candidate]);

  const dossier = useMemo(
    () => (activeJob ? buildInterviewDossier(activeJob, candidate) : null),
    [activeJob, candidate],
  );

  const skillBreakdown = useMemo(
    () => (activeJob ? getJobSkillBreakdown(activeJob, candidate) : null),
    [activeJob, candidate],
  );

  if (!activeJob || !dossier || !skillBreakdown) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-14 animate-paper-reveal">
        <EmptyState
          code="INTERVIEW PREP"
          title="No role selected yet"
          description="Once the startup feed finishes loading, select any role to generate targeted technical questions, grading rubrics, and founder questions derived directly from the listing."
        />
      </div>
    );
  }

  const allQuestions: PrepQuestion[] = [...dossier.gapQuestions, ...dossier.coreQuestions];
  const unlockedGapCount = isPro ? dossier.gapQuestions.length : Math.min(2, dossier.gapQuestions.length);

  const getConfidence = (questionId: string): PrepConfidence =>
    prepState[makeQuestionKey(activeJob.id, questionId)] ?? 'not_ready';

  const setConfidence = (questionId: string, next: PrepConfidence) => {
    const key = makeQuestionKey(activeJob.id, questionId);
    setPrepState((prev) => ({ ...prev, [key]: next }));
  };

  const isExpanded = (questionId: string): boolean =>
    Boolean(expandedRubrics[makeQuestionKey(activeJob.id, questionId)]);

  const toggleRubric = (questionId: string) => {
    const key = makeQuestionKey(activeJob.id, questionId);
    setExpandedRubrics((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const unlockedQuestions = isPro
    ? allQuestions
    : dossier.gapQuestions.slice(0, unlockedGapCount);

  const allUnlockedExpanded =
    unlockedQuestions.length > 0 && unlockedQuestions.every((q) => isExpanded(q.id));

  const handleToggleAllRubrics = () => {
    const nextValue = !allUnlockedExpanded;
    setExpandedRubrics((prev) => {
      const updated = { ...prev };
      for (const q of unlockedQuestions) {
        updated[makeQuestionKey(activeJob.id, q.id)] = nextValue;
      }
      return updated;
    });
  };

  // Readiness counts across all questions for this role
  let sharpCount = 0;
  let reviewingCount = 0;
  let notReadyCount = 0;
  for (const q of allQuestions) {
    const status = getConfidence(q.id);
    if (status === 'sharp') sharpCount += 1;
    else if (status === 'reviewing') reviewingCount += 1;
    else notReadyCount += 1;
  }

  const totalQuestions = allQuestions.length;
  const sharpPct = totalQuestions > 0 ? Math.round((sharpCount / totalQuestions) * 100) : 0;
  const reviewingPct = totalQuestions > 0 ? Math.round((reviewingCount / totalQuestions) * 100) : 0;

  const filterByConfidence = (items: PrepQuestion[]): PrepQuestion[] => {
    if (statusFilter === 'all') return items;
    return items.filter((q) => getConfidence(q.id) === statusFilter);
  };

  const visibleGapQuestions = filterByConfidence(dossier.gapQuestions);
  const visibleCoreQuestions = filterByConfidence(dossier.coreQuestions);

  const lockedGapCount = isPro ? 0 : Math.max(0, dossier.gapQuestions.length - unlockedGapCount);
  const lockedCoreCount = isPro ? 0 : dossier.coreQuestions.length;
  const totalLockedRubrics = lockedGapCount + lockedCoreCount;

  const handleSelectJob = (jobId: string) => {
    onSelectJobId(jobId);
    setDropdownOpen(false);
    setJobQuery('');
    setStatusFilter('all');
  };

  const handleOpenDropdown = () => {
    setDropdownOpen((open) => {
      const next = !open;
      if (next) {
        window.setTimeout(() => {
          searchInputRef.current?.focus();
        }, 20);
      }
      return next;
    });
  };

  const handlePrintSheet = () => {
    window.print();
  };

  const handleCopyAllFounderQuestions = async () => {
    const formatted = [
      `INTERVIEW QUESTIONS FOR ${activeJob.company.toUpperCase()} — ${activeJob.title}`,
      '',
      ...dossier.founderQuestions.map(
        (fq, idx) => `${idx + 1}. [${fq.topic}] ${fq.question}`,
      ),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(formatted);
      setCopiedFounderAll(true);
      toast.success('All founder interview questions copied');
      setCopiedFounderIndex(null);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedFounderAll(false), 2400);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleCopySingleFounderQuestion = async (idx: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFounderIndex(idx);
      toast.success('Founder question copied');
      setCopiedFounderAll(false);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedFounderIndex(null), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const renderQuestionCard = (
    question: PrepQuestion,
    unlocked: boolean,
    sectionAccent: 'gap' | 'core',
  ) => {
    const confidence = getConfidence(question.id);
    const expanded = unlocked && isExpanded(question.id);
    const isGapAccent = sectionAccent === 'gap';

    const codeClasses = isGapAccent
      ? 'bg-[var(--warn-bg)] text-[var(--warn-fg)] border-[var(--warn-border)]'
      : 'bg-[var(--ok-bg)] text-[var(--ok-fg)] border-[var(--ok-border)]';

    const categoryLabel =
      question.category === 'gap_grill'
        ? 'Skill gap'
        : question.category === 'system_design'
          ? 'System design'
          : 'Core stack';

    const statusBorder =
      confidence === 'sharp'
        ? 'border-[var(--ok-border)]'
        : confidence === 'reviewing'
          ? 'border-[var(--warn-border)]'
          : isGapAccent
            ? 'border-[var(--accent-border)]'
            : 'border-[var(--border-subtle)]';

    return (
      <article
        key={question.id}
        className={`bg-[var(--bg-surface)] border ${statusBorder} rounded-lg overflow-hidden transition-colors break-inside-avoid`}
      >
        {/* Question Header + Prompt */}
        <div className="p-5 sm:p-6 space-y-4">
          {/* Metadata & Confidence Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`font-mono-data text-xs font-semibold px-2.5 py-0.5 border rounded-full ${codeClasses}`}
              >
                {question.code}
              </span>
              <span className="text-xs font-semibold px-2.5 py-0.5 bg-[var(--bg-recessed)] text-[var(--text-secondary)] rounded-full">
                {question.skill}
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                {categoryLabel} · {question.difficulty}
              </span>
            </div>

            {/* Confidence Self-Check Segmented Control */}
            <div
              className="inline-flex items-center bg-[var(--bg-recessed)] p-0.5 rounded-full border border-[var(--border-subtle)] no-print"
              role="group"
              aria-label={`Self-check confidence for ${question.code}`}
            >
              {CONFIDENCE_OPTIONS.map((opt) => {
                const active = confidence === opt.value;
                const activeStyle =
                  opt.value === 'sharp'
                    ? 'bg-[var(--ok-fg)] text-[var(--bg-canvas)] shadow-xs'
                    : opt.value === 'reviewing'
                      ? 'bg-[var(--warn-fg)] text-[var(--bg-canvas)] shadow-xs'
                      : 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs';

                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => setConfidence(question.id, opt.value)}
                    className={`px-3 py-1 text-xs font-medium rounded-full transition-all ${
                      active
                        ? activeStyle
                        : unlocked
                          ? 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer'
                          : 'text-[var(--text-muted)] cursor-not-allowed'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scenario Prompt */}
          <p className="text-[15px] sm:text-base font-medium text-[var(--text-primary)] leading-relaxed">
            {question.prompt}
          </p>

          {/* Accordion Toggle / Locked Trigger */}
          <div className="pt-1 flex flex-wrap items-center justify-between gap-2 no-print">
            {unlocked ? (
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => toggleRubric(question.id)}
                  aria-expanded={expanded}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-text)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
                >
                  {expanded ? (
                    <>
                      <ChevronUp className="w-4 h-4" />
                      <span>Hide grading rubric</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-4 h-4" />
                      <span>Test yourself first · Reveal rubric</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  aria-expanded={Boolean(practiceOpenById[question.id])}
                  onClick={() =>
                    setPracticeOpenById((prev) => ({
                      ...prev,
                      [question.id]: !prev[question.id],
                    }))
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {practiceOpenById[question.id] ? 'Hide practice box' : 'Practice & AI critique'}
                  </span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenPricing}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-text)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Grading rubric locked · Unlock Pro</span>
              </button>
            )}

            <span className="text-xs text-[var(--text-muted)]">
              {unlocked
                ? confidence === 'sharp'
                  ? 'Marked sharp'
                  : confidence === 'reviewing'
                    ? 'In review'
                    : 'Not tested yet'
                : 'Pro rubric'}
            </span>
          </div>

          {unlocked && practiceOpenById[question.id] && (
            <div className="pt-3 mt-2 border-t border-[var(--border-subtle)] space-y-3 no-print">
              <label
                htmlFor={`prep-practice-${question.id}`}
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Type your 3–5 sentence answer before revealing the rubric:
              </label>
              <textarea
                id={`prep-practice-${question.id}`}
                rows={3}
                value={practiceDraftById[question.id] ?? ''}
                onChange={(e) =>
                  setPracticeDraftById((prev) => ({
                    ...prev,
                    [question.id]: e.target.value,
                  }))
                }
                placeholder="Explain the root cause, tradeoffs, and exact mechanism you would use…"
                className="jp-input text-xs sm:text-sm resize-y"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={Boolean(critiqueLoadingById[question.id])}
                  onClick={async () => {
                    const currentConfig = readAiConfig();
                    if (!isAiReady(currentConfig)) {
                      requestOpenAiSettings();
                      return;
                    }
                    const draftAnswer = (practiceDraftById[question.id] ?? '').trim();
                    if (draftAnswer.length < 15) {
                      toast.warning('Write at least a couple of sentences before running AI critique.');
                      return;
                    }
                    setCritiqueLoadingById((prev) => ({ ...prev, [question.id]: true }));
                    try {
                      const critique = await critiqueInterviewAnswerWithAi(currentConfig, {
                        question,
                        userAnswer: draftAnswer,
                        companyName: activeJob?.company ?? 'the startup',
                      });
                      setCritiqueResultById((prev) => ({ ...prev, [question.id]: critique }));
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Could not critique answer');
                    } finally {
                      setCritiqueLoadingById((prev) => ({ ...prev, [question.id]: false }));
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>
                    {critiqueLoadingById[question.id]
                      ? 'Grading against rubric…'
                      : isAiReady(aiConfig)
                        ? 'Critique against rubric'
                        : 'Set up AI Assist to grade'}
                  </span>
                </button>
                <span className="text-xs text-[var(--text-muted)]">
                  Graded strictly against this question&apos;s 3-point rubric
                </span>
              </div>

              {critiqueResultById[question.id] && (
                <div className="p-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      AI Rubric Critique
                    </span>
                    <span
                      className="font-semibold"
                      style={{
                        color:
                          critiqueResultById[question.id].verdict === 'Strong'
                            ? 'var(--ok-fg)'
                            : 'var(--warn-fg)',
                      }}
                    >
                      {critiqueResultById[question.id].verdict}
                    </span>
                  </div>
                  {critiqueResultById[question.id].hitSignals.length > 0 && (
                    <div className="space-y-1">
                      <div className="font-medium text-[var(--ok-fg)]">What you nailed</div>
                      <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-secondary)]">
                        {critiqueResultById[question.id].hitSignals.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {critiqueResultById[question.id].missedSignals.length > 0 && (
                    <div className="space-y-1">
                      <div className="font-medium text-[var(--warn-fg)]">Missing from rubric</div>
                      <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-secondary)]">
                        {critiqueResultById[question.id].missedSignals.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {critiqueResultById[question.id].strongerOpening && (
                    <div className="pt-2 border-t border-[var(--border-subtle)] text-[var(--text-secondary)]">
                      <span className="font-medium text-[var(--text-primary)]">Stronger opening: </span>
                      {critiqueResultById[question.id].strongerOpening}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Expandable Grading Rubric (always visible on print for unlocked questions) */}
        {unlocked && (
          <div
            className={`${
              expanded ? 'block' : 'hidden print:block'
            } border-t border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-5 sm:p-6 space-y-4`}
          >
            {/* What They're Actually Testing */}
            <div className="border-l-2 border-[var(--accent)] pl-3.5 space-y-1">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                What they&apos;re actually testing
              </div>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{question.whatTheyTest}</p>
            </div>

            {/* Strong-Answer Rubric (3 Concrete Bullets) */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ok-fg)]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Strong-answer rubric (hit all 3 signals)</span>
              </div>
              <ol className="space-y-2">
                {question.strongAnswerPoints.map((point, idx) => (
                  <li
                    key={point}
                    className="flex items-start gap-3 text-sm text-[var(--text-primary)] leading-relaxed bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-4 py-3 rounded-xl"
                  >
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[var(--ok-bg)] text-[var(--ok-fg)] font-mono-data text-[11px] font-semibold shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Common Pitfall to Avoid */}
            <div className="bg-[var(--warn-bg)] border border-[var(--warn-border)] p-4 rounded-xl space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--warn-fg)]">
                <AlertTriangle className="w-4 h-4 text-[var(--warn-fg)] shrink-0" />
                <span>Common mistake to avoid</span>
              </div>
              <p className="text-sm text-[var(--text-primary)] leading-relaxed">{question.redFlag}</p>
            </div>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-8 animate-paper-reveal print-only-sheet">
      {/* =====================================================================
          CLEAN WHITE HEADER · ROLE SELECTOR · LIVE READINESS METER
         ===================================================================== */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-visible">
        {/* Top Strip */}
        <div className="px-5 sm:px-6 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-editorial text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
              Interview Prep
            </h1>
            <span
              className={`text-xs font-medium px-3 py-1 border rounded-full ${
                isPro
                  ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)] border-[var(--ok-border)]'
                  : 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent-border)]'
              }`}
            >
              {isPro
                ? isCheckoutConfigured()
                  ? 'Pro active'
                  : 'All 62 rubrics · Local & free'
                : 'Free preview · 2 gap rubrics unlocked'}
            </span>
          </div>

          <button
            type="button"
            onClick={handlePrintSheet}
            className="no-print inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-subtle)] rounded-full text-xs font-medium transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>Print study sheet</span>
          </button>
        </div>

        {/* Main Header Grid: Role Selector + Live Readiness Meter */}
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-subtle)]">
          {/* Left 7 Cols: Role Selector + Role Meta */}
          <div className="lg:col-span-7 p-5 sm:p-6 space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--text-muted)]">Target role</div>

              {/* Searchable & Grouped Dropdown */}
              <div ref={dropdownRef} className="relative no-print">
                <button
                  type="button"
                  onClick={handleOpenDropdown}
                  aria-haspopup="listbox"
                  aria-expanded={dropdownOpen}
                  className="w-full text-left bg-[var(--bg-recessed)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[var(--accent-text)] px-4 py-3 rounded-xl flex items-center justify-between gap-3 transition-all cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-editorial text-lg font-bold text-[var(--text-primary)] truncate leading-snug">
                      {activeJob.company}{' '}
                      <span className="text-[var(--text-muted)] font-normal">—</span>{' '}
                      <span>{activeJob.title}</span>
                    </div>
                    <div className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                      {activeJob.location || (activeJob.remote ? 'Remote' : 'Location unspecified')}
                      {activeJob.salary ? ` · ${activeJob.salary}` : ''}
                      {activeJob.ycBacked ? ' · YC-backed' : ''}
                    </div>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform ${
                      dropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {dropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-2 z-40 bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] shadow-xl rounded-lg overflow-hidden">
                    <div className="p-3 border-b border-[var(--border-subtle)] bg-[var(--bg-recessed)] flex items-center gap-2.5">
                      <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={jobQuery}
                        onChange={(e) => setJobQuery(e.target.value)}
                        placeholder={`Search ${jobs.length} live roles by company, title, or skill...`}
                        className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                      />
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                      {groupedJobOptions.length === 0 ? (
                        <div className="p-5 text-sm text-[var(--text-muted)] text-center">
                          No roles matched “{jobQuery}”.
                        </div>
                      ) : (
                        groupedJobOptions.map((group) => (
                          <div key={group.label}>
                            <div className="px-4 py-2 bg-[var(--bg-recessed)] border-b border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-muted)] sticky top-0">
                              {group.label} ({group.items.length})
                            </div>
                            <ul role="listbox" className="divide-y divide-[var(--border-subtle)]">
                              {group.items.map(({ job, matchedCount, totalSkills }) => {
                                const isSelected = job.id === activeJob.id;
                                return (
                                  <li key={job.id}>
                                    <button
                                      type="button"
                                      onClick={() => handleSelectJob(job.id)}
                                      className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                                        isSelected
                                          ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                                          : 'hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <div className="text-sm font-semibold truncate">
                                          <span className={isSelected ? 'text-[var(--accent-text)]' : ''}>
                                            {job.company}
                                          </span>{' '}
                                          ·{' '}
                                          <span className="font-normal text-[var(--text-secondary)]">
                                            {job.title}
                                          </span>
                                        </div>
                                        <div className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                                          {job.location || (job.remote ? 'Remote' : 'Global')}
                                          {job.ycBacked ? ' · YC' : ''}
                                          {job.sourceType === 'hn' ? ' · HN Direct' : ''}
                                        </div>
                                      </div>

                                      {candidate && totalSkills > 0 && (
                                        <span
                                          className={`font-mono-data text-[11px] font-medium px-2.5 py-0.5 rounded-full border shrink-0 ${
                                            isSelected
                                              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                                              : matchedCount >= 2
                                                ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)] border-[var(--ok-border)]'
                                                : 'bg-[var(--warn-bg)] text-[var(--warn-fg)] border-[var(--warn-border)]'
                                          }`}
                                        >
                                          {matchedCount}/{totalSkills} skills
                                        </span>
                                      )}
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Print-only role title */}
              <div className="hidden print:block pt-1">
                <h1 className="font-editorial text-2xl font-bold text-[var(--text-primary)]">
                  {activeJob.company} — {activeJob.title}
                </h1>
                <div className="text-xs text-[var(--text-secondary)]">
                  {activeJob.location || 'Remote'}
                  {activeJob.salary ? ` · ${activeJob.salary}` : ''}
                </div>
              </div>
            </div>

            {/* Source & Direct Link Metadata */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-muted)]">
              <span>
                Source:{' '}
                <strong className="text-[var(--text-primary)] font-medium">
                  {activeJob.sourceType === 'hn'
                    ? 'HN founder-direct'
                    : activeJob.source || 'Job board'}
                </strong>
              </span>
              <span>
                Est. prep time:{' '}
                <strong className="font-mono-data text-[var(--text-primary)] font-medium">
                  ~{dossier.estimatedPrepHours} hrs
                </strong>
              </span>
              {(activeJob.link || activeJob.sourceUrl) && (
                <a
                  href={activeJob.link || activeJob.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="no-print inline-flex items-center gap-1 text-[var(--accent-text)] hover:text-[var(--accent-text)] font-medium"
                >
                  <span>Original posting</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          {/* Right 5 Cols: Live Readiness Progress */}
          <div className="lg:col-span-5 p-5 sm:p-6 flex flex-col justify-between gap-4 bg-[var(--bg-recessed)] rounded-b-lg lg:rounded-bl-none lg:rounded-br-2xl">
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-[var(--text-muted)]">Interview readiness</div>
                <div className="text-sm text-[var(--text-secondary)] mt-1">
                  <strong className="font-mono-data text-[var(--ok-fg)]">{sharpCount}</strong> of{' '}
                  <span className="font-mono-data">{totalQuestions}</span> questions marked sharp
                </div>
              </div>

              <div className="text-right">
                <span className="font-mono-data text-4xl font-bold leading-none text-[var(--text-primary)]">
                  {sharpPct}%
                </span>
              </div>
            </div>

            {/* Segmented Progress Bar */}
            <div className="space-y-2.5">
              <div className="w-full h-2.5 bg-[var(--border-subtle)] flex overflow-hidden rounded-full">
                {sharpPct > 0 && (
                  <div
                    className="h-full bg-[var(--ok-fg)] transition-all duration-300"
                    style={{ width: `${sharpPct}%` }}
                  />
                )}
                {reviewingPct > 0 && (
                  <div
                    className="h-full bg-[var(--warn-fg)] transition-all duration-300"
                    style={{ width: `${reviewingPct}%` }}
                  />
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="flex items-center gap-1.5 text-[var(--ok-fg)] font-medium">
                  <span className="w-2 h-2 rounded-full bg-[var(--ok-fg)] inline-block shrink-0" />
                  <span className="font-mono-data">{sharpCount}</span>
                  <span>Sharp</span>
                </div>
                <div className="flex items-center gap-1.5 text-[var(--warn-fg)] font-medium">
                  <span className="w-2 h-2 rounded-full bg-[var(--warn-fg)] inline-block shrink-0" />
                  <span className="font-mono-data">{reviewingCount}</span>
                  <span>Review</span>
                </div>
                <div className="flex items-center gap-1.5 text-[var(--text-muted)] justify-end">
                  <span className="w-2 h-2 rounded-full bg-[var(--border-default)] inline-block shrink-0" />
                  <span className="font-mono-data">{notReadyCount}</span>
                  <span>Not ready</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SKILL ALIGNMENT BREAKDOWN & PRACTICE FILTERS
         ===================================================================== */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg divide-y divide-[var(--border-subtle)] overflow-hidden">
        <div className="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Missing / Focus Areas */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[var(--warn-fg)]">
              {candidate
                ? `Missing from your resume (${skillBreakdown.missingSkills.length}) · high interview focus`
                : `Role tech stack (${skillBreakdown.jobSkills.length})`}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(candidate ? skillBreakdown.missingSkills : skillBreakdown.jobSkills).length === 0 ? (
                <span className="text-xs text-[var(--ok-fg)] font-medium">
                  No listed stack gaps — questions focus on system design and production tradeoffs.
                </span>
              ) : (
                (candidate ? skillBreakdown.missingSkills : skillBreakdown.jobSkills).map((sk) => (
                  <span
                    key={sk}
                    className="text-xs font-medium px-2.5 py-1 bg-[var(--warn-bg)] text-[var(--warn-fg)] border border-[var(--warn-border)] rounded-full"
                  >
                    {sk}
                  </span>
                ))
              )}
            </div>
          </div>

          {/* Matched / Strengths to Defend */}
          <div className="space-y-2.5 md:border-l md:border-[var(--border-subtle)] md:pl-5">
            <div className="text-xs font-semibold text-[var(--ok-fg)]">
              {candidate
                ? `Matched on your resume (${skillBreakdown.matchedSkills.length}) · expect deep dives`
                : 'Upload your resume for a personalized gap split'}
            </div>
            {candidate ? (
              <div className="flex flex-wrap gap-1.5">
                {skillBreakdown.matchedSkills.length === 0 ? (
                  <span className="text-xs text-[var(--text-muted)]">
                    No direct keyword overlap on this posting — questions draw from your resume and
                    role fundamentals.
                  </span>
                ) : (
                  skillBreakdown.matchedSkills.map((sk) => (
                    <span
                      key={sk}
                      className="text-xs font-medium px-2.5 py-1 bg-[var(--ok-bg)] text-[var(--ok-fg)] border border-[var(--ok-border)] rounded-full"
                    >
                      {sk}
                    </span>
                  ))
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Drop your resume in <strong className="text-[var(--text-primary)]">Match CV</strong> to
                split this role&apos;s stack into your exact blind spots vs. core strengths.
              </p>
            )}
          </div>
        </div>

        {/* Drill Filter & Self-Test Controls */}
        <div className="px-5 sm:px-6 py-3.5 bg-[var(--bg-recessed)] flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-[var(--text-muted)] mr-1">Filter:</span>
            {(
              [
                { id: 'all', label: `All (${totalQuestions})` },
                { id: 'not_ready', label: `Not Ready (${notReadyCount})` },
                { id: 'reviewing', label: `Reviewing (${reviewingCount})` },
                { id: 'sharp', label: `Sharp (${sharpCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-colors cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)] border-[var(--text-primary)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleToggleAllRubrics}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-text)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
          >
            {allUnlockedExpanded ? (
              <>
                <EyeOff className="w-3.5 h-3.5" />
                <span>Hide all rubrics (self-test)</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" />
                <span>Expand unlocked rubrics</span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* =====================================================================
          SKILL-GAP QUESTIONS
         ===================================================================== */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--warn-bg)] text-[var(--warn-fg)] flex items-center justify-center shrink-0">
              <Target className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-editorial text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                Skill-gap questions
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {dossier.gapQuestions.length} targeted probes · answer out loud before revealing the
                rubric
              </p>
            </div>
          </div>
        </div>

        {visibleGapQuestions.length === 0 ? (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg p-6 text-sm text-[var(--text-muted)]">
            No gap questions match the current readiness filter.
          </div>
        ) : (
          <div className="space-y-4">
            {visibleGapQuestions.map((q) => {
              const originalIndex = dossier.gapQuestions.findIndex((item) => item.id === q.id);
              const unlocked = isPro || originalIndex < 2;
              return renderQuestionCard(q, unlocked, 'gap');
            })}
          </div>
        )}
      </section>

      {/* =====================================================================
          PRO UPGRADE CALLOUT (WHEN !isPro)
         ===================================================================== */}
      {!isPro && totalLockedRubrics > 0 && (
        <section className="no-print bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg p-6 sm:p-7">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2.5 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-medium">
                <Lock className="w-3.5 h-3.5" />
                <span>{totalLockedRubrics} grading rubrics locked</span>
              </div>
              <h3 className="font-editorial text-2xl font-bold text-[var(--text-primary)] leading-tight">
                Unlock {lockedGapCount} more gap rubrics and {lockedCoreCount} core stack questions
                for {activeJob.company}.
              </h3>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                Free preview includes your first 2 gap rubrics and all 4 interviewer questions
                below. Upgrade to unlock every strong-answer checklist, pitfall warning, readiness
                tracking, and print-ready study sheet across all {jobs.length} live roles.
              </p>
            </div>

            <div className="shrink-0 flex flex-col items-stretch sm:items-end gap-2">
              <button
                type="button"
                onClick={onOpenPricing}
                className="px-5 py-2.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-sm font-medium rounded-md transition-colors cursor-pointer"
              >
                Unlock full Interview Prep
              </button>
              <span className="text-xs text-[var(--text-muted)] text-center sm:text-right">
                Instant access · All live roles
              </span>
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          CORE STACK & ARCHITECTURE QUESTIONS
         ===================================================================== */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--ok-bg)] text-[var(--ok-fg)] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-editorial text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                Core stack &amp; tradeoffs
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {dossier.coreQuestions.length} architecture and failure-mode questions
              </p>
            </div>
          </div>
        </div>

        {visibleCoreQuestions.length === 0 ? (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg p-6 text-sm text-[var(--text-muted)]">
            No core stack questions match the current readiness filter.
          </div>
        ) : (
          <div className="space-y-4">
            {visibleCoreQuestions.map((q) => renderQuestionCard(q, isPro, 'core'))}
          </div>
        )}
      </section>

      {/* =====================================================================
          QUESTIONS TO ASK THE FOUNDER / INTERVIEWER (ALWAYS UNLOCKED)
         ===================================================================== */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-editorial text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
              Questions to ask the founder or interviewer
            </h2>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              Derived directly from {activeJob.company}&apos;s posting signals (stage, workload,
              team setup, and scope).
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopyAllFounderQuestions}
            className="no-print inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--text-primary)] hover:opacity-90 text-[var(--bg-canvas)] text-xs font-medium rounded-full transition-colors shrink-0 cursor-pointer"
          >
            {copiedFounderAll ? (
              <>
                <Check className="w-3.5 h-3.5 text-[var(--ok-fg)]" />
                <span>Copied all {dossier.founderQuestions.length}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy all questions</span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {dossier.founderQuestions.map((fq, idx) => (
            <div
              key={fq.topic}
              className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg p-5 flex flex-col justify-between gap-4 break-inside-avoid"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-data text-xs font-semibold px-2.5 py-0.5 bg-[var(--accent-soft)] text-[var(--accent-text)] rounded-full">
                      0{idx + 1}
                    </span>
                    <span className="text-xs font-semibold text-[var(--text-secondary)]">{fq.topic}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopySingleFounderQuestion(idx, fq.question)}
                    aria-label={`Copy question ${idx + 1}`}
                    className="no-print p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                  >
                    {copiedFounderIndex === idx ? (
                      <Check className="w-3.5 h-3.5 text-[var(--ok-fg)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <p className="font-editorial text-base sm:text-[17px] font-semibold text-[var(--text-primary)] leading-snug">
                  “{fq.question}”
                </p>
              </div>

              <div className="pt-3 border-t border-[var(--border-subtle)] space-y-1">
                <div className="text-xs font-semibold text-[var(--ok-fg)]">Why this works</div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{fq.whyItWorks}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
