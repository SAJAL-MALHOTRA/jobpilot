import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CandidateResume, RealJob } from '../types';
import {
  buildInterviewDossier,
  getJobSkillBreakdown,
  type PrepQuestion,
} from '../lib/interviewEngine';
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
        groups.push({ label: 'HIGH CV OVERLAP', items: strongOverlap });
      }
    }

    const founderDirect = filtered
      .filter((item) => !usedIds.has(item.job.id) && (item.job.ycBacked || item.job.sourceType === 'hn'))
      .slice(0, q ? 40 : 30);
    if (founderDirect.length > 0) {
      for (const item of founderDirect) usedIds.add(item.job.id);
      groups.push({ label: 'YC-BACKED & FOUNDER-DIRECT (HN)', items: founderDirect });
    }

    const atsBoards = filtered
      .filter((item) => !usedIds.has(item.job.id))
      .slice(0, q ? 40 : 35);
    if (atsBoards.length > 0) {
      groups.push({ label: 'STARTUP ATS BOARDS', items: atsBoards });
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
      <div className="max-w-5xl mx-auto px-5 sm:px-8 py-12 animate-paper-reveal">
        <div className="bg-[#111110] text-[#F9F7F2] border border-[#111110] p-6 sm:p-8 space-y-3 rounded-[2px]">
          <div className="font-mono-data text-[11px] uppercase tracking-[0.16em] text-[#CFC9BC]">
            04 // INTERVIEW PREP DOSSIER · PRO STUDIO
          </div>
          <h1 className="font-editorial text-3xl sm:text-4xl text-[#F9F7F2]">
            Waiting for live roles to index
          </h1>
          <p className="text-sm text-[#CFC9BC] max-w-xl leading-relaxed">
            Once the startup hiring feed loads, select any live role to generate a gap-targeted technical grill sheet,
            core stack defense rubrics, and founder questions derived directly from the posting.
          </p>
        </div>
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

  // Readiness counts across all questions in this dossier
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
      ? 'bg-[#FDECE8] text-[#D9381E] border-[#D9381E]/40'
      : 'bg-[#E2F1EA] text-[#0D6847] border-[#0D6847]/40';

    const categoryLabel =
      question.category === 'gap_grill'
        ? 'GAP GRILL'
        : question.category === 'system_design'
          ? 'SYSTEM DESIGN'
          : 'CORE DEFENSE';

    const statusLeftStripe =
      confidence === 'sharp'
        ? 'border-l-[#0D6847]'
        : confidence === 'reviewing'
          ? 'border-l-[#B45309]'
          : isGapAccent
            ? 'border-l-[#D9381E]'
            : 'border-l-[#111110]';

    return (
      <article
        key={question.id}
        className={`bg-[#F9F7F2] border border-[#CFC9BC] border-l-[3px] ${statusLeftStripe} rounded-[2px] transition-colors break-inside-avoid`}
      >
        {/* Question Header + Prompt */}
        <div className="p-4 sm:p-5 space-y-3.5">
          {/* Metadata & Confidence Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`font-mono-data text-[11px] font-semibold px-2 py-0.5 border rounded-[2px] tracking-wider ${codeClasses}`}
              >
                {question.code}
              </span>
              <span className="font-mono-data text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 bg-[#EFECE4] border border-[#CFC9BC] text-[#111110] rounded-[2px]">
                {question.skill}
              </span>
              <span className="font-mono-data text-[10px] uppercase tracking-widest text-[#767168]">
                {categoryLabel} · {question.difficulty}
              </span>
            </div>

            {/* Confidence Self-Check Segmented Control */}
            <div
              className="inline-flex items-center border border-[#CFC9BC] bg-[#EFECE4] rounded-[2px] divide-x divide-[#CFC9BC] no-print"
              role="group"
              aria-label={`Self-check confidence for ${question.code}`}
            >
              {CONFIDENCE_OPTIONS.map((opt) => {
                const active = confidence === opt.value;
                const activeStyle =
                  opt.value === 'sharp'
                    ? 'bg-[#0D6847] text-[#F9F7F2]'
                    : opt.value === 'reviewing'
                      ? 'bg-[#111110] text-[#F9F7F2]'
                      : 'bg-[#D9381E] text-[#F9F7F2]';

                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => setConfidence(question.id, opt.value)}
                    className={`px-2.5 py-1 font-mono-data text-[10px] uppercase tracking-wider font-medium transition-colors ${
                      active
                        ? activeStyle
                        : unlocked
                          ? 'text-[#4A4741] hover:bg-[#F9F7F2] hover:text-[#111110]'
                          : 'text-[#767168]/60 cursor-not-allowed'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scenario Prompt */}
          <p className="text-[15px] sm:text-base font-medium text-[#111110] leading-relaxed">
            {question.prompt}
          </p>

          {/* Accordion Toggle / Locked Trigger */}
          <div className="pt-1 flex flex-wrap items-center justify-between gap-2 no-print">
            {unlocked ? (
              <button
                type="button"
                onClick={() => toggleRubric(question.id)}
                aria-expanded={expanded}
                className="inline-flex items-center gap-2 font-mono-data text-[11px] uppercase tracking-widest font-semibold text-[#111110] hover:text-[#D9381E] transition-colors"
              >
                {expanded ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Hide Grading Rubric</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Test Yourself First · Reveal Rubric</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenPricing}
                className="inline-flex items-center gap-2 font-mono-data text-[11px] uppercase tracking-widest font-semibold text-[#D9381E] hover:text-[#111110] transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Grading Rubric Locked · Unlock Pro</span>
              </button>
            )}

            <span className="font-mono-data text-[10px] uppercase tracking-wider text-[#767168]">
              {unlocked
                ? confidence === 'sharp'
                  ? 'STATUS // SHARP'
                  : confidence === 'reviewing'
                    ? 'STATUS // IN REVIEW'
                    : 'STATUS // UNTESTED'
                : 'PRO DOSSIER RUBRIC'}
            </span>
          </div>
        </div>

        {/* Expandable Grading Rubric (always visible on print for unlocked questions) */}
        {unlocked && (
          <div
            className={`${
              expanded ? 'block' : 'hidden print:block'
            } border-t border-[#CFC9BC] bg-[#FFFFFF] p-4 sm:p-5 space-y-4`}
          >
            {/* What They're Actually Testing */}
            <div className="border-l-2 border-[#111110] pl-3.5 space-y-1">
              <div className="font-mono-data text-[10px] uppercase tracking-[0.14em] text-[#767168] font-semibold">
                What They’re Actually Testing
              </div>
              <p className="text-[13px] sm:text-sm text-[#4A4741] leading-relaxed">
                {question.whatTheyTest}
              </p>
            </div>

            {/* Strong-Answer Rubric (3 Concrete Bullets) */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 font-mono-data text-[10px] uppercase tracking-[0.14em] text-[#0D6847] font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Strong-Answer Rubric (Hit All 3 Signals)</span>
              </div>
              <ol className="space-y-2">
                {question.strongAnswerPoints.map((point, idx) => (
                  <li
                    key={point}
                    className="flex items-start gap-2.5 text-[13px] sm:text-sm text-[#111110] leading-relaxed bg-[#F9F7F2] border border-[#CFC9BC]/70 px-3 py-2 rounded-[2px]"
                  >
                    <span className="font-mono-data text-[11px] font-semibold text-[#0D6847] pt-0.5 shrink-0">
                      0{idx + 1}
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Instant Red Flag to Avoid */}
            <div className="bg-[#FDECE8] border border-[#D9381E]/35 border-l-2 border-l-[#D9381E] p-3 sm:p-3.5 rounded-[2px] space-y-1">
              <div className="flex items-center gap-1.5 font-mono-data text-[10px] uppercase tracking-[0.14em] text-[#D9381E] font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Instant Red Flag to Avoid</span>
              </div>
              <p className="text-[13px] sm:text-sm text-[#111110] leading-relaxed">
                {question.redFlag}
              </p>
            </div>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-9 space-y-8 animate-paper-reveal print-only-sheet">
      {/* =====================================================================
          OBSIDIAN INSTRUMENT HEADER · JOB SELECTOR · LIVE READINESS METER
         ===================================================================== */}
      <section className="bg-[#111110] text-[#F9F7F2] border border-[#111110] rounded-[2px] overflow-visible">
        {/* Top Coordinate Strip */}
        <div className="px-4 sm:px-6 py-3 border-b border-[#2C2A27] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono-data text-[11px] uppercase tracking-[0.16em] text-[#F9F7F2] font-semibold">
              04 // INTERVIEW PREP DOSSIER · PRO STUDIO
            </span>
            <span
              className={`font-mono-data text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-[2px] ${
                isPro
                  ? 'bg-[#0D6847]/25 text-[#86EFAC] border-[#0D6847]'
                  : 'bg-[#D9381E]/20 text-[#FCA5A5] border-[#D9381E]/60'
              }`}
            >
              {isPro ? 'PRO ACTIVE' : 'PREVIEW · 2 GAP RUBRICS FREE'}
            </span>
          </div>

          <button
            type="button"
            onClick={handlePrintSheet}
            className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1B1A18] hover:bg-[#F9F7F2] text-[#F9F7F2] hover:text-[#111110] border border-[#4A4741] rounded-[2px] font-mono-data text-[11px] uppercase tracking-wider font-medium transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Study Sheet</span>
          </button>
        </div>

        {/* Main Instrument Grid: Job Selector + Live Readiness Meter */}
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#2C2A27]">
          {/* Left 7 Cols: Role Selector + Role Meta */}
          <div className="lg:col-span-7 p-4 sm:p-6 space-y-4">
            <div className="space-y-1.5">
              <div className="font-mono-data text-[10px] uppercase tracking-[0.16em] text-[#9E988E]">
                TARGET ROLE DOSSIER
              </div>

              {/* Searchable & Grouped Architectural Dropdown */}
              <div ref={dropdownRef} className="relative no-print">
                <button
                  type="button"
                  onClick={handleOpenDropdown}
                  aria-haspopup="listbox"
                  aria-expanded={dropdownOpen}
                  className="w-full text-left bg-[#1B1A18] hover:bg-[#242320] border border-[#4A4741] px-3.5 py-2.5 rounded-[2px] flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-editorial text-lg sm:text-xl text-[#F9F7F2] truncate leading-snug">
                      {activeJob.company}{' '}
                      <span className="text-[#9E988E] font-normal">—</span>{' '}
                      <span>{activeJob.title}</span>
                    </div>
                    <div className="font-mono-data text-[11px] text-[#9E988E] truncate mt-0.5">
                      {activeJob.location || (activeJob.remote ? 'Remote' : 'Location unspecified')}
                      {activeJob.salary ? ` · ${activeJob.salary}` : ''}
                      {activeJob.ycBacked ? ' · YC-BACKED' : ''}
                    </div>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-[#CFC9BC] shrink-0 transition-transform ${
                      dropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {dropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-[#F9F7F2] text-[#111110] border-2 border-[#111110] shadow-xl rounded-[2px] overflow-hidden">
                    <div className="p-2.5 border-b border-[#CFC9BC] bg-[#EFECE4] flex items-center gap-2">
                      <Search className="w-4 h-4 text-[#767168] shrink-0" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={jobQuery}
                        onChange={(e) => setJobQuery(e.target.value)}
                        placeholder={`Search ${jobs.length} live roles by company, title, or skill...`}
                        className="w-full bg-transparent text-xs text-[#111110] placeholder:text-[#767168] focus:outline-none font-mono-data"
                      />
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-[#CFC9BC]/60">
                      {groupedJobOptions.length === 0 ? (
                        <div className="p-4 text-xs font-mono-data text-[#767168] text-center">
                          No roles matched “{jobQuery}”.
                        </div>
                      ) : (
                        groupedJobOptions.map((group) => (
                          <div key={group.label}>
                            <div className="px-3 py-1.5 bg-[#EFECE4] border-b border-[#CFC9BC] font-mono-data text-[10px] uppercase tracking-[0.14em] text-[#4A4741] font-semibold sticky top-0">
                              {group.label} ({group.items.length})
                            </div>
                            <ul role="listbox" className="divide-y divide-[#CFC9BC]/50">
                              {group.items.map(({ job, matchedCount, totalSkills }) => {
                                const isSelected = job.id === activeJob.id;
                                return (
                                  <li key={job.id}>
                                    <button
                                      type="button"
                                      onClick={() => handleSelectJob(job.id)}
                                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                                        isSelected
                                          ? 'bg-[#111110] text-[#F9F7F2]'
                                          : 'hover:bg-[#EFECE4] text-[#111110]'
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <div className="text-xs font-semibold truncate">
                                          {job.company} ·{' '}
                                          <span className="font-normal">{job.title}</span>
                                        </div>
                                        <div
                                          className={`font-mono-data text-[10px] truncate mt-0.5 ${
                                            isSelected ? 'text-[#CFC9BC]' : 'text-[#767168]'
                                          }`}
                                        >
                                          {job.location || (job.remote ? 'Remote' : 'Global')}
                                          {job.ycBacked ? ' · YC' : ''}
                                          {job.sourceType === 'hn' ? ' · HN Direct' : ''}
                                        </div>
                                      </div>

                                      {candidate && totalSkills > 0 && (
                                        <span
                                          className={`font-mono-data text-[10px] px-1.5 py-0.5 rounded-[2px] border shrink-0 ${
                                            isSelected
                                              ? 'border-[#CFC9BC]/40 text-[#F9F7F2]'
                                              : matchedCount >= 2
                                                ? 'bg-[#E2F1EA] text-[#0D6847] border-[#0D6847]/30'
                                                : 'bg-[#FDECE8] text-[#D9381E] border-[#D9381E]/30'
                                          }`}
                                        >
                                          {matchedCount}/{totalSkills} STACK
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
                <h1 className="font-editorial text-2xl font-semibold">
                  {activeJob.company} — {activeJob.title}
                </h1>
                <div className="font-mono-data text-xs text-[#4A4741]">
                  {activeJob.location || 'Remote'}
                  {activeJob.salary ? ` · ${activeJob.salary}` : ''}
                </div>
              </div>
            </div>

            {/* Source & Direct Link Metadata */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-mono-data text-[#9E988E]">
              <span>
                SOURCE:{' '}
                <strong className="text-[#F9F7F2] font-medium">
                  {activeJob.sourceType === 'hn' ? 'HN FOUNDER-DIRECT' : activeJob.source || 'ATS BOARD'}
                </strong>
              </span>
              <span>
                EST. STUDY TIME:{' '}
                <strong className="text-[#F9F7F2] font-medium">
                  ~{dossier.estimatedPrepHours} HRS
                </strong>
              </span>
              {(activeJob.link || activeJob.sourceUrl) && (
                <a
                  href={activeJob.link || activeJob.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="no-print inline-flex items-center gap-1 text-[#CFC9BC] hover:text-[#F9F7F2] underline underline-offset-4"
                >
                  <span>Original Posting</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          {/* Right 5 Cols: Live Readiness Meter */}
          <div className="lg:col-span-5 p-4 sm:p-6 flex flex-col justify-between gap-4 bg-[#161513]">
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="font-mono-data text-[10px] uppercase tracking-[0.16em] text-[#9E988E]">
                  LIVE READINESS METER
                </div>
                <div className="font-mono-data text-xs text-[#F9F7F2] mt-1">
                  <strong className="text-[#86EFAC]">{sharpCount}</strong> / {totalQuestions} questions marked Sharp
                </div>
              </div>

              <div className="text-right">
                <span className="font-editorial text-4xl leading-none text-[#F9F7F2]">
                  {sharpPct}%
                </span>
              </div>
            </div>

            {/* Precision Segmented Bar */}
            <div className="space-y-2">
              <div className="w-full h-2.5 bg-[#2A2825] border border-[#3E3B36] flex overflow-hidden rounded-[1px]">
                {sharpPct > 0 && (
                  <div
                    className="h-full bg-[#0D6847] transition-all duration-300"
                    style={{ width: `${sharpPct}%` }}
                  />
                )}
                {reviewingPct > 0 && (
                  <div
                    className="h-full bg-[#D99B26] transition-all duration-300"
                    style={{ width: `${reviewingPct}%` }}
                  />
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 font-mono-data text-[10px] uppercase tracking-wider">
                <div className="flex items-center gap-1.5 text-[#86EFAC]">
                  <span className="w-2 h-2 bg-[#0D6847] inline-block shrink-0" />
                  <span>{sharpCount} Sharp</span>
                </div>
                <div className="flex items-center gap-1.5 text-[#FCD34D]">
                  <span className="w-2 h-2 bg-[#D99B26] inline-block shrink-0" />
                  <span>{reviewingCount} Review</span>
                </div>
                <div className="flex items-center gap-1.5 text-[#9E988E] justify-end">
                  <span className="w-2 h-2 bg-[#4A4741] inline-block shrink-0" />
                  <span>{notReadyCount} Unready</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SKILL ALIGNMENT TELEMETRY PLATE & DRILL CONTROLS
         ===================================================================== */}
      <section className="bg-[#F9F7F2] border border-[#CFC9BC] rounded-[2px] divide-y divide-[#CFC9BC]">
        <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Missing / Will Be Grilled */}
          <div className="space-y-2">
            <div className="font-mono-data text-[10px] uppercase tracking-[0.15em] text-[#D9381E] font-semibold">
              {candidate
                ? `MISSING FROM YOUR CV (${skillBreakdown.missingSkills.length}) · HIGH GRILL RISK`
                : `DETECTED ROLE STACK (${skillBreakdown.jobSkills.length})`}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(candidate ? skillBreakdown.missingSkills : skillBreakdown.jobSkills).length === 0 ? (
                <span className="text-xs text-[#0D6847] font-mono-data">
                  Zero listed stack gaps — dossier emphasizes Staff-level system design & edge cases.
                </span>
              ) : (
                (candidate ? skillBreakdown.missingSkills : skillBreakdown.jobSkills).map((sk) => (
                  <span
                    key={sk}
                    className="font-mono-data text-[11px] px-2 py-0.5 bg-[#FDECE8] text-[#D9381E] border border-[#D9381E]/35 rounded-[2px]"
                  >
                    {sk}
                  </span>
                ))
              )}
            </div>
          </div>

          {/* Matched / Will Defend */}
          <div className="space-y-2 md:border-l md:border-[#CFC9BC] md:pl-4">
            <div className="font-mono-data text-[10px] uppercase tracking-[0.15em] text-[#0D6847] font-semibold">
              {candidate
                ? `MATCHED ON YOUR CV (${skillBreakdown.matchedSkills.length}) · EXPECT DEEP INTERNALS`
                : 'UPLOAD CV FOR PERSONALIZED GAP SPLIT'}
            </div>
            {candidate ? (
              <div className="flex flex-wrap gap-1.5">
                {skillBreakdown.matchedSkills.length === 0 ? (
                  <span className="text-xs text-[#767168] font-mono-data">
                    No direct keyword overlap on this posting — core defense pulls from your resume & role fundamentals.
                  </span>
                ) : (
                  skillBreakdown.matchedSkills.map((sk) => (
                    <span
                      key={sk}
                      className="font-mono-data text-[11px] px-2 py-0.5 bg-[#E2F1EA] text-[#0D6847] border border-[#0D6847]/35 rounded-[2px]"
                    >
                      {sk}
                    </span>
                  ))
                )}
              </div>
            ) : (
              <p className="text-xs text-[#4A4741] leading-relaxed">
                Drop your resume in <strong className="text-[#111110]">Reality Check</strong> to separate this role’s
                stack into your exact blind spots vs. claimed core strengths.
              </p>
            )}
          </div>
        </div>

        {/* Drill Filter & Self-Test Controls */}
        <div className="px-4 sm:px-5 py-2.5 bg-[#EFECE4]/60 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono-data text-[10px] uppercase tracking-widest text-[#767168] mr-1">
              FILTER:
            </span>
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
                className={`px-2.5 py-1 font-mono-data text-[10px] uppercase tracking-wider rounded-[2px] border transition-colors ${
                  statusFilter === tab.id
                    ? 'bg-[#111110] text-[#F9F7F2] border-[#111110]'
                    : 'bg-[#F9F7F2] text-[#4A4741] border-[#CFC9BC] hover:border-[#111110]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleToggleAllRubrics}
            className="inline-flex items-center gap-1.5 font-mono-data text-[11px] uppercase tracking-wider text-[#111110] hover:text-[#D9381E] transition-colors font-medium"
          >
            {allUnlockedExpanded ? (
              <>
                <EyeOff className="w-3.5 h-3.5" />
                <span>Hide All Rubrics (Self-Test)</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" />
                <span>Expand Unlocked Rubrics</span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* =====================================================================
          01 // GAP-TARGETED GRILL QUESTIONS
         ===================================================================== */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-[#111110] pb-2">
          <div className="flex items-center gap-2.5">
            <Target className="w-4 h-4 text-[#D9381E] shrink-0" />
            <h2 className="font-editorial text-2xl sm:text-3xl text-[#111110] tracking-tight">
              <span className="font-mono-data text-sm text-[#D9381E] mr-2 align-middle">01 //</span>
              Gap-Targeted Grill Questions
            </h2>
          </div>
          <span className="font-mono-data text-[11px] uppercase tracking-wider text-[#767168]">
            {dossier.gapQuestions.length} HIGH-LEVERAGE PROBES · ANSWER OUT LOUD FIRST
          </span>
        </div>

        {visibleGapQuestions.length === 0 ? (
          <div className="bg-[#F9F7F2] border border-[#CFC9BC] p-5 text-xs font-mono-data text-[#767168] rounded-[2px]">
            No gap questions match the current confidence filter.
          </div>
        ) : (
          <div className="space-y-3.5">
            {visibleGapQuestions.map((q) => {
              const originalIndex = dossier.gapQuestions.findIndex((item) => item.id === q.id);
              const unlocked = isPro || originalIndex < 2;
              return renderQuestionCard(q, unlocked, 'gap');
            })}
          </div>
        )}
      </section>

      {/* =====================================================================
          SWISS EDITORIAL PRO GATE BANNER (WHEN !isPro)
         ===================================================================== */}
      {!isPro && totalLockedRubrics > 0 && (
        <section className="no-print bg-[#111110] text-[#F9F7F2] border-2 border-[#111110] rounded-[2px] overflow-hidden">
          <div className="h-1 bg-[#D9381E] w-full" />
          <div className="p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2.5 max-w-2xl">
              <div className="inline-flex items-center gap-2 font-mono-data text-[10px] uppercase tracking-[0.16em] text-[#FCA5A5]">
                <Lock className="w-3.5 h-3.5 text-[#D9381E]" />
                <span>PRO INTERVIEW STUDIO · {totalLockedRubrics} GRADING RUBRICS LOCKED</span>
              </div>
              <h3 className="font-editorial text-2xl sm:text-3xl text-[#F9F7F2] leading-tight">
                Unlock the remaining {lockedGapCount} gap rubrics &amp; {lockedCoreCount} core stack defense drills for{' '}
                {activeJob.company}.
              </h3>
              <p className="text-sm text-[#CFC9BC] leading-relaxed">
                Free preview unlocks your first 2 gap rubrics and all 4 founder questions below. Upgrade to unlock every
                strong-answer checklist, instant red-flag warning, confidence tracking, and full print-ready study sheets
                across all {jobs.length} live roles.
              </p>
            </div>

            <div className="shrink-0 flex flex-col items-stretch sm:items-end gap-2">
              <button
                type="button"
                onClick={onOpenPricing}
                className="px-5 py-3 bg-[#D9381E] hover:bg-[#B82D16] text-[#F9F7F2] font-mono-data text-xs uppercase tracking-[0.14em] font-semibold rounded-[2px] transition-colors"
              >
                Unlock Full Prep Dossier
              </button>
              <span className="font-mono-data text-[10px] uppercase tracking-wider text-[#9E988E] text-center sm:text-right">
                Instant access · All live roles
              </span>
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          02 // CORE STACK DEFENSE & INTERNALS
         ===================================================================== */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-[#111110] pb-2">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#0D6847] shrink-0" />
            <h2 className="font-editorial text-2xl sm:text-3xl text-[#111110] tracking-tight">
              <span className="font-mono-data text-sm text-[#0D6847] mr-2 align-middle">02 //</span>
              Core Stack Defense &amp; Internals
            </h2>
          </div>
          <span className="font-mono-data text-[11px] uppercase tracking-wider text-[#767168]">
            {dossier.coreQuestions.length} FAILURE-MODE &amp; TRADEOFF DRILLS
          </span>
        </div>

        {visibleCoreQuestions.length === 0 ? (
          <div className="bg-[#F9F7F2] border border-[#CFC9BC] p-5 text-xs font-mono-data text-[#767168] rounded-[2px]">
            No core defense questions match the current confidence filter.
          </div>
        ) : (
          <div className="space-y-3.5">
            {visibleCoreQuestions.map((q) => renderQuestionCard(q, isPro, 'core'))}
          </div>
        )}
      </section>

      {/* =====================================================================
          03 // QUESTIONS TO ASK THE FOUNDER / INTERVIEWER (ALWAYS UNLOCKED)
         ===================================================================== */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-[#111110] pb-2">
          <div>
            <h2 className="font-editorial text-2xl sm:text-3xl text-[#111110] tracking-tight">
              <span className="font-mono-data text-sm text-[#111110] mr-2 align-middle">03 //</span>
              Questions to Ask the Founder / Interviewer
            </h2>
            <p className="text-xs sm:text-[13px] text-[#4A4741] mt-1">
              Derived directly from {activeJob.company}’s posting signals (stage, workload, team setup, and scope).
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopyAllFounderQuestions}
            className="no-print inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#111110] hover:bg-[#D9381E] text-[#F9F7F2] font-mono-data text-[11px] uppercase tracking-wider font-medium rounded-[2px] transition-colors shrink-0"
          >
            {copiedFounderAll ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#86EFAC]" />
                <span>Copied All {dossier.founderQuestions.length}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy All Questions</span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {dossier.founderQuestions.map((fq, idx) => (
            <div
              key={fq.topic}
              className="bg-[#F9F7F2] border border-[#CFC9BC] rounded-[2px] p-4 sm:p-5 flex flex-col justify-between gap-4 break-inside-avoid"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-data text-[11px] font-semibold px-1.5 py-0.5 bg-[#111110] text-[#F9F7F2] rounded-[2px]">
                      F-0{idx + 1}
                    </span>
                    <span className="font-mono-data text-[10px] uppercase tracking-[0.14em] text-[#D9381E] font-semibold">
                      {fq.topic}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopySingleFounderQuestion(idx, fq.question)}
                    aria-label={`Copy question ${idx + 1}`}
                    className="no-print p-1 text-[#767168] hover:text-[#111110] transition-colors"
                  >
                    {copiedFounderIndex === idx ? (
                      <Check className="w-3.5 h-3.5 text-[#0D6847]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <p className="font-editorial text-base sm:text-[17px] text-[#111110] leading-snug">
                  “{fq.question}”
                </p>
              </div>

              <div className="pt-3 border-t border-[#CFC9BC]/80 space-y-1">
                <div className="font-mono-data text-[10px] uppercase tracking-[0.14em] text-[#0D6847] font-semibold">
                  Why This Lands
                </div>
                <p className="text-xs text-[#4A4741] leading-relaxed">{fq.whyItWorks}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
