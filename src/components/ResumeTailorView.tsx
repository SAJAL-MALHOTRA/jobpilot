import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CandidateResume, RealJob } from '../types';
import { scoreJobAgainstResume } from '../lib/realityCheck';
import { SKILL_DICTIONARY } from '../lib/resumeDetector';
import {
  buildDefaultHeadline,
  buildTailoredResume,
  extractResumeEducation,
  extractResumeRoles,
} from '../lib/tailorEngine';
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Lock,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';

export interface ResumeTailorViewProps {
  candidate: CandidateResume | null;
  jobs: RealJob[];
  selectedJobId: string | null;
  isPro: boolean;
  onSelectJobId: (jobId: string) => void;
  onGoToCheck: () => void;
  onOpenPricing: () => void;
}

interface ScoredJobOption {
  job: RealJob;
  score: number;
  matchedCount: number;
  totalSkillCount: number;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function slugifyFilename(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
}

function buildHighlightRegex(keywords: string[]): RegExp | null {
  if (keywords.length === 0) return null;
  const patterns: string[] = [];
  for (const kw of keywords) {
    const trimmed = kw.trim();
    if (!trimmed) continue;
    if (trimmed === 'Go') {
      patterns.push('(?:\\bgolang\\b|\\bgo\\b(?=\\s*[,/&+)]|\\s+(?:and|with|developer|engineer|backend|services?|microservices?|pipelines?|apis?|workers?|lang|programming|runtime|sdk|cli)\\b))');
      continue;
    }
    const dictRe = SKILL_DICTIONARY[trimmed];
    if (dictRe) {
      patterns.push(`(?:${dictRe.source})`);
    } else {
      patterns.push(`\\b${escapeRegex(trimmed)}\\b`);
    }
  }
  if (patterns.length === 0) return null;
  try {
    return new RegExp(`(${patterns.join('|')})`, 'gi');
  } catch {
    const safePatterns = keywords
      .map((k) => k.trim())
      .filter(Boolean)
      .map((k) => `\\b${escapeRegex(k)}\\b`);
    return safePatterns.length > 0 ? new RegExp(`(${safePatterns.join('|')})`, 'gi') : null;
  }
}

function renderHighlightedText(text: string, keywords: string[]): React.ReactNode {
  const re = buildHighlightRegex(keywords);
  if (!re) return text;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = re.exec(text);
  let keyCounter = 0;

  while (match !== null) {
    const matchedStr = match[0];
    if (!matchedStr) break;
    const start = match.index;
    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }
    nodes.push(
      <mark
        key={`hl-${keyCounter}`}
        className="bg-emerald-50 text-emerald-700 font-semibold px-1 py-0.5 rounded-md"
      >
        {matchedStr}
      </mark>,
    );
    keyCounter += 1;
    lastIndex = start + matchedStr.length;
    if (lastIndex === re.lastIndex) {
      re.lastIndex += 1;
    }
    match = re.exec(text);
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : text;
}

export const ResumeTailorView: React.FC<ResumeTailorViewProps> = ({
  candidate,
  jobs,
  selectedJobId,
  isPro,
  onSelectJobId,
  onGoToCheck,
  onOpenPricing,
}) => {
  const [confirmedByJob, setConfirmedByJob] = useState<Record<string, string[]>>({});
  const [headlineByJob, setHeadlineByJob] = useState<Record<string, string>>({});
  const [autoRankBullets, setAutoRankBullets] = useState<boolean>(true);
  const [previewMode, setPreviewMode] = useState<'redline' | 'clean'>('redline');
  const [isPickerOpen, setIsPickerOpen] = useState<boolean>(false);
  const [pickerQuery, setPickerQuery] = useState<string>('');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const pickerContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  // Close searchable job picker on outside click or Escape
  useEffect(() => {
    if (!isPickerOpen) return;

    const handleMouseDown = (event: MouseEvent) => {
      if (
        pickerContainerRef.current &&
        !pickerContainerRef.current.contains(event.target as Node)
      ) {
        setIsPickerOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPickerOpen(false);
      }
    };

    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPickerOpen]);

  // Clear pending UI toast timer on unmount
  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Score all jobs once per candidate/jobs change so picker defaults to top matching role
  const scoredJobs = useMemo<ScoredJobOption[]>(() => {
    if (jobs.length === 0) return [];
    if (!candidate) {
      return jobs.map((job) => ({
        job,
        score: 0,
        matchedCount: 0,
        totalSkillCount: (job.requiredSkills ?? job.skills ?? []).length,
      }));
    }

    return jobs
      .map((job) => {
        const jobSkills =
          job.requiredSkills && job.requiredSkills.length > 0
            ? job.requiredSkills
            : job.skills;
        const result = scoreJobAgainstResume(job, candidate, jobSkills);
        return {
          job,
          score: result.score,
          matchedCount: result.matchedSkills.length,
          totalSkillCount: result.jobSkills.length,
        };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.matchedCount - a.matchedCount ||
          a.job.company.localeCompare(b.job.company),
      );
  }, [candidate, jobs]);

  // Resolve active job: selectedJobId if present, else highest-matching job
  const activeJobOption = useMemo<ScoredJobOption | null>(() => {
    if (scoredJobs.length === 0) return null;
    if (selectedJobId) {
      const explicit = scoredJobs.find((item) => item.job.id === selectedJobId);
      if (explicit) return explicit;
    }
    return scoredJobs[0];
  }, [scoredJobs, selectedJobId]);

  const activeJob = activeJobOption?.job ?? null;

  const filteredJobOptions = useMemo<ScoredJobOption[]>(() => {
    const query = pickerQuery.trim().toLowerCase();
    if (!query) return scoredJobs.slice(0, 40);
    return scoredJobs
      .filter(({ job }) => {
        const skillsText = (job.requiredSkills ?? job.skills ?? []).join(' ').toLowerCase();
        return (
          job.company.toLowerCase().includes(query) ||
          job.title.toLowerCase().includes(query) ||
          job.location.toLowerCase().includes(query) ||
          skillsText.includes(query)
        );
      })
      .slice(0, 45);
  }, [scoredJobs, pickerQuery]);

  const activeConfirmedSkills = useMemo<string[]>(() => {
    if (!activeJob) return [];
    return confirmedByJob[activeJob.id] ?? [];
  }, [activeJob, confirmedByJob]);

  const activeCustomHeadline = activeJob ? (headlineByJob[activeJob.id] ?? '') : '';

  const analysis = useMemo(() => {
    if (!candidate || !activeJob) return null;
    return buildTailoredResume(
      candidate,
      activeJob,
      activeConfirmedSkills,
      autoRankBullets,
      activeCustomHeadline,
    );
  }, [candidate, activeJob, activeConfirmedSkills, autoRankBullets, activeCustomHeadline]);

  const roleTimeline = useMemo(
    () => (candidate ? extractResumeRoles(candidate.rawText) : []),
    [candidate],
  );

  const educationLines = useMemo(
    () => (candidate ? extractResumeEducation(candidate.rawText) : []),
    [candidate],
  );

  // Calculate marginal score delta for each confirmable skill toggle so users see exact weight
  const skillMarginalDelta = useMemo(() => {
    const map = new Map<string, number>();
    if (!candidate || !activeJob || !analysis) return map;

    const jobSkills = [...analysis.matchedKeywords, ...analysis.confirmableKeywords];
    for (const skill of analysis.confirmableKeywords) {
      const isCurrentlyConfirmed = analysis.confirmedKeywords.some(
        (k) => k.toLowerCase() === skill.toLowerCase(),
      );
      const toggledConfirmed = isCurrentlyConfirmed
        ? analysis.confirmedKeywords.filter((k) => k.toLowerCase() !== skill.toLowerCase())
        : [...analysis.confirmedKeywords, skill];

      const simulatedCandidate: CandidateResume =
        toggledConfirmed.length > 0
          ? { ...candidate, skills: [...candidate.skills, ...toggledConfirmed] }
          : candidate;
      const simulatedScore = scoreJobAgainstResume(activeJob, simulatedCandidate, jobSkills).score;
      const diff = isCurrentlyConfirmed
        ? analysis.afterScore - simulatedScore
        : simulatedScore - analysis.afterScore;
      map.set(skill, Math.max(0, diff));
    }
    return map;
  }, [candidate, activeJob, analysis]);

  // =========================================================================
  // EMPTY STATE A: NO CANDIDATE RESUME LOADED YET
  // =========================================================================
  if (!candidate) {
    return (
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6 animate-paper-reveal">
        <div className="pb-4 border-b border-[var(--rule-hairline)] flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-editorial text-2xl sm:text-3xl font-bold text-[var(--ink-primary)]">
              ATS Resume Tailor
            </h1>
            <p className="font-mono-data text-xs text-[var(--ink-muted)]">
              0 fabrication · local browser tailoring · clean single-column PDF export
            </p>
          </div>
        </div>

        <div className="card-clean overflow-hidden">
          <div className="px-5 sm:px-6 py-3 border-b border-[var(--rule-hairline)] bg-[var(--bg-recessed)] flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono-data text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-primary)]">
              Resume required
            </span>
            <span className="font-mono-data text-[11px] text-[var(--ink-muted)]">
              No signup · PDF stays in this tab
            </span>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <div className="max-w-2xl space-y-2">
              <h2 className="font-editorial text-xl sm:text-2xl font-bold text-[var(--ink-primary)] leading-snug">
                Load your resume first to tailor it for a live role.
              </h2>
              <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
                ATS Resume Tailor reads your resume locally, lists missing keywords from any live
                listing so you can confirm only what you have actually shipped with, promotes
                matching bullets first, and prints a clean single-column PDF.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 border border-[var(--rule-hairline)] rounded-md divide-y sm:divide-y-0 sm:divide-x divide-[var(--rule-hairline)] bg-[var(--bg-recessed)]">
              <div className="p-4 space-y-1">
                <div className="font-mono-data text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cobalt-ink)]">
                  01 · Fact-checked
                </div>
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                  Missing skills stay excluded unless you explicitly confirm you have used them.
                </p>
              </div>
              <div className="p-4 space-y-1">
                <div className="font-mono-data text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ink-primary)]">
                  02 · Side-by-side diff
                </div>
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                  Inspect every confirmed keyword and reordered bullet before exporting.
                </p>
              </div>
              <div className="p-4 space-y-1">
                <div className="font-mono-data text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ok-ink)]">
                  03 · Clean ATS PDF
                </div>
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                  Single-column Print-to-PDF, Markdown, and plaintext built for Greenhouse, Ashby,
                  and Lever.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={onGoToCheck}
                className="min-h-[44px] px-5 py-2.5 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <span>Choose resume in Match</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="font-mono-data text-xs text-[var(--ink-muted)] inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[var(--ok-ink)]" aria-hidden="true" />
                <span>Parsed locally · 0 bytes uploaded</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // EMPTY STATE B: JOBS STILL LOADING OR UNAVAILABLE
  // =========================================================================
  if (!activeJob || !analysis) {
    return (
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-12 animate-paper-reveal">
        <div className="card-clean max-w-xl mx-auto p-6 sm:p-8 text-center space-y-3">
          <div className="font-mono-data text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--cobalt-ink)]">
            ATS Resume Tailor
          </div>
          <p className="font-editorial text-xl font-bold text-[var(--ink-primary)]">
            No live roles loaded yet.
          </p>
          <p className="text-sm text-[var(--ink-secondary)]">
            Return to Match or refresh the startup feed to pick a role to tailor against.
          </p>
        </div>
      </div>
    );
  }

  // Derived display values for active tailoring session
  const scoreDelta = analysis.afterScore - analysis.beforeScore;
  const totalJdSkills = analysis.matchedKeywords.length + analysis.confirmableKeywords.length;
  const coveredJdSkills = analysis.matchedKeywords.length + analysis.confirmedKeywords.length;
  const promotedCount = analysis.rankedBullets.filter((b) => b.promoted).length;
  const alignedKeywords = [...analysis.matchedKeywords, ...analysis.confirmedKeywords];
  const alignedSet = new Set(alignedKeywords.map((s) => s.toLowerCase()));
  const remainingVerifiedSkills = candidate.skills.filter((s) => !alignedSet.has(s.toLowerCase()));
  const defaultHeadline = buildDefaultHeadline(candidate, activeJob, alignedKeywords);
  const resolvedHeadline = activeCustomHeadline.trim() || defaultHeadline;

  const contactParts = [
    candidate.locations.length > 0 ? candidate.locations.join(', ') : null,
    candidate.email,
    candidate.githubUrl,
  ].filter((part): part is string => Boolean(part));

  const matchedPct = totalJdSkills > 0 ? Math.round((analysis.matchedKeywords.length / totalJdSkills) * 100) : 100;
  const confirmedPct = totalJdSkills > 0 ? Math.round((analysis.confirmedKeywords.length / totalJdSkills) * 100) : 0;

  const flashNotice = (message: string) => {
    setExportNotice(message);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setExportNotice(null);
      setCopyStatus('idle');
    }, 2600);
  };

  const handleToggleSkill = (skill: string) => {
    const jobId = activeJob.id;
    setConfirmedByJob((prev) => {
      const current = prev[jobId] ?? [];
      const exists = current.some((s) => s.toLowerCase() === skill.toLowerCase());
      const next = exists
        ? current.filter((s) => s.toLowerCase() !== skill.toLowerCase())
        : [...current, skill];
      return { ...prev, [jobId]: next };
    });
  };

  const handleResetConfirmations = () => {
    setConfirmedByJob((prev) => ({ ...prev, [activeJob.id]: [] }));
  };

  const handleHeadlineChange = (value: string) => {
    setHeadlineByJob((prev) => ({ ...prev, [activeJob.id]: value }));
  };

  const handleChooseJob = (jobId: string) => {
    onSelectJobId(jobId);
    setIsPickerOpen(false);
    setPickerQuery('');
  };

  const handlePrintPdf = () => {
    if (!isPro) {
      onOpenPricing();
      return;
    }
    window.print();
  };

  const handleDownloadMarkdown = () => {
    if (!isPro) {
      onOpenPricing();
      return;
    }
    const nameSlug = slugifyFilename(candidate.name) || 'candidate';
    const companySlug = slugifyFilename(activeJob.company) || 'role';
    const filename = `${nameSlug}-${companySlug}-ats-resume.md`;
    const blob = new Blob([analysis.tailoredMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    flashNotice(`Downloaded ${filename}`);
  };

  const handleCopyPlaintext = async () => {
    if (!isPro) {
      onOpenPricing();
      return;
    }
    try {
      await navigator.clipboard.writeText(analysis.tailoredPlainText);
      setCopyStatus('copied');
      flashNotice('Single-column plaintext copied to clipboard');
    } catch {
      setCopyStatus('error');
      flashNotice('Clipboard unavailable in this browser context');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/70 print:min-h-0 print:bg-white">
      {/* ================================================================= */}
      {/* CLEAN WHITE TOP HEADER BAR (HIDDEN ON PRINT)                      */}
      {/* ================================================================= */}
      <div className="no-print bg-white border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-5">
          {/* Title Row + Pro Status Pill */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-editorial text-2xl font-bold text-slate-900 tracking-tight">
                ATS Resume Tailor
              </h1>
              <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs font-medium">
                {candidate.name}
              </span>
            </div>

            {isPro ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-emerald-200/70 bg-emerald-50 text-emerald-700 text-xs font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                <span>Pro active</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={onOpenPricing}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-blue-200/80 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-medium transition-colors cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Free preview · Upgrade to export</span>
              </button>
            )}
          </div>

          {/* Target Role Picker + Live ATS Match Score */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Searchable Role Picker Dropdown */}
            <div className="lg:col-span-7 flex flex-col justify-between space-y-2" ref={pickerContainerRef}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Target role ({jobs.length.toLocaleString('en-US')} live roles)
                </span>
                {activeJob.link && (
                  <a
                    href={activeJob.link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 transition-colors"
                  >
                    <span>View original posting</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setIsPickerOpen((prev) => {
                      const next = !prev;
                      if (next) {
                        window.setTimeout(() => searchInputRef.current?.focus(), 20);
                      }
                      return next;
                    });
                  }}
                  aria-expanded={isPickerOpen}
                  aria-haspopup="listbox"
                  className="w-full text-left px-4 py-3 rounded-xl bg-white border border-slate-200 hover:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 shadow-2xs transition-all flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {activeJob.company}
                      </span>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {activeJob.remote ? 'Remote' : activeJob.location || 'Onsite'}
                      </span>
                      {activeJob.salary && (
                        <span className="text-xs font-medium text-emerald-700 truncate max-w-[180px]">
                          {activeJob.salary}
                        </span>
                      )}
                    </div>
                    <div className="text-sm text-slate-600 truncate mt-0.5">{activeJob.title}</div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="hidden sm:inline-block font-mono-data text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
                      Baseline {analysis.beforeScore}%
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 transition-transform ${
                        isPickerOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </div>
                </button>

                {/* Dropdown Panel */}
                {isPickerOpen && (
                  <div
                    role="listbox"
                    aria-label="Select target startup role"
                    className="absolute left-0 right-0 top-full mt-2 z-50 bg-white text-slate-900 border border-slate-200 shadow-xl rounded-2xl overflow-hidden"
                  >
                    <div className="p-3 bg-slate-50/70 border-b border-slate-200/80 flex items-center gap-2.5">
                      <Search className="w-4 h-4 text-slate-400 shrink-0" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={pickerQuery}
                        onChange={(e) => setPickerQuery(e.target.value)}
                        placeholder="Search by company, title, location, or stack (e.g. LangChain, Go, Remote)..."
                        className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 outline-none"
                      />
                      {pickerQuery && (
                        <button
                          type="button"
                          onClick={() => setPickerQuery('')}
                          className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                      {filteredJobOptions.length === 0 ? (
                        <div className="p-5 text-sm text-slate-500 text-center">
                          No live roles match “{pickerQuery}”.
                        </div>
                      ) : (
                        filteredJobOptions.map(({ job, score, matchedCount, totalSkillCount }) => {
                          const isSelected = job.id === activeJob.id;
                          return (
                            <button
                              key={job.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => handleChooseJob(job.id)}
                              className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-blue-50/80 text-slate-900'
                                  : 'bg-white hover:bg-slate-50 text-slate-900'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`text-sm font-semibold truncate ${
                                      isSelected ? 'text-blue-700' : 'text-slate-900'
                                    }`}
                                  >
                                    {job.company}
                                  </span>
                                  <span className="text-xs text-slate-500 truncate max-w-[160px]">
                                    {job.remote ? 'Remote' : job.location}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-600 truncate mt-0.5">
                                  {job.title}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-xs font-mono-data text-slate-500">
                                  {matchedCount}/{totalSkillCount} skills
                                </span>
                                <span
                                  className={`font-mono-data text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                                    isSelected
                                      ? 'bg-blue-600 text-white border-blue-600'
                                      : score >= 70
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
                                        : 'bg-slate-100 text-slate-700 border-slate-200/70'
                                  }`}
                                >
                                  {score}%
                                </span>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Live Before → After ATS Score Readout */}
            <div className="lg:col-span-5 bg-slate-50/70 border border-slate-200/80 rounded-2xl px-5 py-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">ATS match score</span>
                <span
                  className={`font-mono-data text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                    scoreDelta > 0
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
                      : 'bg-slate-100 text-slate-600 border-slate-200/70'
                  }`}
                >
                  {scoreDelta > 0 ? `+${scoreDelta} pts` : 'Baseline'}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2.5">
                  <span className="font-mono-data text-2xl text-slate-400 tabular-nums">
                    {analysis.beforeScore}%
                  </span>
                  <span className="text-sm text-slate-400" aria-hidden="true">
                    →
                  </span>
                  <span
                    className={`font-mono-data text-3xl sm:text-4xl font-bold tabular-nums ${
                      scoreDelta > 0 ? 'text-emerald-600' : 'text-slate-900'
                    }`}
                  >
                    {analysis.afterScore}%
                  </span>
                </div>

                <div className="text-right text-xs text-slate-600 leading-snug">
                  <div className="font-medium text-slate-700">
                    <span className="font-mono-data">{coveredJdSkills}/{totalJdSkills}</span>{' '}
                    keywords covered
                  </div>
                  <div className="text-slate-500">
                    <span className="font-mono-data">{promotedCount}</span> bullets moved up
                  </div>
                </div>
              </div>

              {/* Segmented Coverage Bar */}
              <div
                className="w-full h-2 bg-slate-200/80 rounded-full flex overflow-hidden"
                aria-hidden="true"
              >
                <div
                  className="h-full bg-blue-600 transition-all duration-300"
                  style={{ width: `${matchedPct}%` }}
                />
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${confirmedPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* 2-COLUMN WORKBENCH (5-COL CONTROLS / 7-COL RESUME PREVIEW)        */}
      {/* ================================================================= */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 print:max-w-none print:p-0">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start print:block">
          {/* --------------------------------------------------------------- */}
          {/* LEFT CONTROL COLUMN (5 COLS · HIDDEN ON PRINT)                  */}
          {/* --------------------------------------------------------------- */}
          <aside className="no-print lg:col-span-5 space-y-5">
            {/* Step 1: Confirm missing skills */}
            <section className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200/80 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Confirm missing skills</h2>
                <span className="font-mono-data text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
                  {analysis.confirmedKeywords.length}/{analysis.confirmableKeywords.length} added
                </span>
              </div>

              <div className="px-5 py-3 bg-blue-50/50 border-b border-slate-200/80 flex items-start gap-2.5 text-xs text-slate-600">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  Confirm <strong className="text-slate-900">only</strong> tools you&apos;ve actually
                  shipped with — zero fabrication. Unconfirmed keywords stay excluded.
                </p>
              </div>

              {/* Already Matched on Resume */}
              {analysis.matchedKeywords.length > 0 && (
                <div className="px-5 py-4 border-b border-slate-100 space-y-2.5">
                  <div className="text-xs font-medium text-slate-500">
                    Already on your resume ({analysis.matchedKeywords.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {analysis.matchedKeywords.map((skill) => (
                      <span
                        key={skill}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200/70 text-emerald-700 text-xs font-medium"
                      >
                        <Check className="w-3 h-3" />
                        <span>{skill}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Missing Job Skills — Clean Toggle Switches */}
              <div className="p-5 space-y-3">
                {analysis.confirmableKeywords.length === 0 ? (
                  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200/70 text-xs text-emerald-700 font-medium flex items-center gap-2.5">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>
                      {totalJdSkills > 0
                        ? `All ${totalJdSkills} listed stack keywords for ${activeJob.company} are already on your resume.`
                        : 'Role-agnostic posting — no missing tool keywords to confirm.'}
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-500">
                        Missing from your resume ({analysis.confirmableKeywords.length})
                      </span>
                      {analysis.confirmedKeywords.length > 0 && (
                        <button
                          type="button"
                          onClick={handleResetConfirmations}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-blue-600 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset</span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      {analysis.confirmableKeywords.map((skill) => {
                        const isConfirmed = analysis.confirmedKeywords.some(
                          (k) => k.toLowerCase() === skill.toLowerCase(),
                        );
                        const marginalPts = skillMarginalDelta.get(skill) ?? 0;

                        return (
                          <button
                            key={skill}
                            type="button"
                            role="switch"
                            aria-checked={isConfirmed}
                            onClick={() => handleToggleSkill(skill)}
                            className={`w-full text-left px-3.5 py-3 rounded-xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                              isConfirmed
                                ? 'bg-emerald-50/60 border-emerald-200/80 text-slate-900'
                                : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50 text-slate-900'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-slate-900">
                                  {skill}
                                </span>
                                {marginalPts > 0 && (
                                  <span
                                    className={`font-mono-data text-[11px] font-medium px-2 py-0.5 rounded-full ${
                                      isConfirmed
                                        ? 'bg-emerald-100 text-emerald-700'
                                        : 'bg-blue-50 text-blue-700'
                                    }`}
                                  >
                                    +{marginalPts} pts
                                  </span>
                                )}
                              </div>
                              <div
                                className={`text-xs mt-0.5 ${
                                  isConfirmed ? 'text-emerald-700' : 'text-slate-500'
                                }`}
                              >
                                {isConfirmed
                                  ? 'Added to your tailored resume'
                                  : 'Turn on only if you have used this in production'}
                              </div>
                            </div>

                            {/* Smooth Pill Toggle */}
                            <span
                              aria-hidden="true"
                              className={`relative inline-flex w-10 h-6 rounded-full transition-colors shrink-0 items-center px-0.5 ${
                                isConfirmed ? 'bg-blue-600' : 'bg-slate-200'
                              }`}
                            >
                              <span
                                className={`inline-block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                                  isConfirmed ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </section>

            {/* Step 2: Bullet Order & Headline */}
            <section className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200/80 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Bullet order &amp; headline</h2>
                <SlidersHorizontal className="w-4 h-4 text-slate-400" />
              </div>

              <div className="p-5 space-y-4">
                {/* Auto-Promote Switch */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoRankBullets}
                  onClick={() => setAutoRankBullets((prev) => !prev)}
                  className={`w-full text-left px-3.5 py-3 rounded-xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                    autoRankBullets
                      ? 'bg-blue-50/50 border-blue-200/80'
                      : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="text-sm font-semibold text-slate-900">
                      Move most relevant bullets to the top
                    </div>
                    <div className="text-xs text-slate-500">
                      {autoRankBullets
                        ? `${promotedCount} of ${analysis.rankedBullets.length} bullets promoted by keyword & impact score`
                        : `Keeping original resume order (${analysis.rankedBullets.length} bullets parsed)`}
                    </div>
                  </div>

                  <span
                    aria-hidden="true"
                    className={`relative inline-flex w-10 h-6 rounded-full transition-colors shrink-0 items-center px-0.5 ${
                      autoRankBullets ? 'bg-blue-600' : 'bg-slate-200'
                    }`}
                  >
                    <span
                      className={`inline-block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                        autoRankBullets ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>

                {/* Editable 1-line Target Headline */}
                <div className="space-y-1.5 pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="tailor-target-headline"
                      className="text-xs font-medium text-slate-600"
                    >
                      Tailored one-line headline
                    </label>
                    {activeCustomHeadline.trim() && (
                      <button
                        type="button"
                        onClick={() => handleHeadlineChange('')}
                        className="text-xs font-medium text-slate-500 hover:text-blue-600 cursor-pointer"
                      >
                        Reset default
                      </button>
                    )}
                  </div>
                  <input
                    id="tailor-target-headline"
                    type="text"
                    value={activeCustomHeadline}
                    onChange={(e) => handleHeadlineChange(e.target.value)}
                    placeholder={defaultHeadline}
                    maxLength={120}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-colors"
                  />
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Shown directly below your name on the exported PDF. Leave blank to auto-sync
                    with your confirmed skills.
                  </p>
                </div>
              </div>
            </section>

            {/* Step 3: Export Actions */}
            <section className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200/80 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Export resume</h2>
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
                  Single-column ATS
                </span>
              </div>

              <div className="p-5 space-y-3.5">
                {!isPro && (
                  <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200/70 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-blue-700">
                        Free preview · Interactive diff unlocked
                      </span>
                      <Lock className="w-3.5 h-3.5 text-blue-600" />
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      You can preview every skill change and live match score for free. Upgrade to
                      Pro for one-click PDF printing, Markdown download, and plaintext copy.
                    </p>
                    <button
                      type="button"
                      onClick={onOpenPricing}
                      className="w-full px-4 py-2.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium shadow-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <span>Unlock Pro export</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Primary Print-to-PDF Button */}
                <button
                  type="button"
                  onClick={handlePrintPdf}
                  className={`w-full px-5 py-3 rounded-full text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    isPro
                      ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  {isPro ? <Printer className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                  <span>Print / Save Single-Column PDF</span>
                </button>

                {/* Secondary Exports: .md & Plaintext */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleDownloadMarkdown}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500" />
                    <span>Download .md</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyPlaintext()}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copyStatus === 'copied' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-slate-500" />
                        <span>Copy plaintext</span>
                      </>
                    )}
                  </button>
                </div>

                {exportNotice && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200/70 text-emerald-700 text-xs font-medium">
                    {exportNotice}
                  </div>
                )}

                <p className="text-xs text-slate-500 leading-relaxed pt-3 border-t border-slate-100">
                  Print mode removes all app navigation automatically and outputs only the clean
                  white single-column resume sheet — built to parse reliably in Greenhouse, Ashby,
                  and Lever.
                </p>
              </div>
            </section>
          </aside>

          {/* --------------------------------------------------------------- */}
          {/* RIGHT PREVIEW & CLEAN ATS PRINT SHEET (7 COLS)                  */}
          {/* --------------------------------------------------------------- */}
          <div className="lg:col-span-7 print:w-full">
            {/* Mode Switcher Bar (Hidden on Print) */}
            <div className="no-print bg-white border border-slate-200/80 border-b-0 rounded-t-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Resume preview mode"
                className="inline-flex bg-slate-100 p-1 rounded-full border border-slate-200/80"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewMode === 'redline'}
                  onClick={() => setPreviewMode('redline')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                    previewMode === 'redline'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Changes view
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewMode === 'clean'}
                  onClick={() => setPreviewMode('clean')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                    previewMode === 'clean'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Clean PDF preview
                </button>
              </div>

              <div className="text-xs text-slate-500 flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  {previewMode === 'redline'
                    ? `${analysis.confirmedKeywords.length} added · ${promotedCount} promoted`
                    : 'Print-ready single-column sheet'}
                </span>
              </div>
            </div>

            {/* ============================================================= */}
            {/* VIEW A: CHANGES PREVIEW (HIDDEN ON PRINT)                     */}
            {/* ============================================================= */}
            {previewMode === 'redline' && (
              <div className="no-print bg-white border border-slate-200/80 rounded-b-2xl shadow-xs p-6 sm:p-8 space-y-6">
                {/* Preview Header */}
                <div className="pb-5 border-b border-slate-200/80 flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs font-medium">
                      Tailored for {activeJob.company}
                    </span>
                    <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-slate-900 leading-tight">
                      {candidate.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-slate-600">{resolvedHeadline}</p>
                      {activeCustomHeadline.trim() && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                          Custom headline
                        </span>
                      )}
                    </div>
                    {contactParts.length > 0 && (
                      <p className="text-xs text-slate-500">{contactParts.join(' · ')}</p>
                    )}
                  </div>

                  <div className="border border-slate-200/80 bg-slate-50/70 rounded-xl px-4 py-2.5 text-right shrink-0">
                    <div className="text-[11px] font-medium text-slate-500">Match score</div>
                    <div className="font-mono-data text-sm font-bold text-slate-900 mt-0.5">
                      {analysis.beforeScore}% →{' '}
                      <span className={scoreDelta > 0 ? 'text-emerald-600' : 'text-slate-900'}>
                        {analysis.afterScore}%
                      </span>
                    </div>
                  </div>
                </div>

                {/* Tailored Summary Block */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">Summary</span>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                      Fact-checked
                    </span>
                  </div>
                  <div className="p-4 bg-slate-50/70 border border-slate-200/80 rounded-xl text-sm leading-relaxed text-slate-700">
                    {renderHighlightedText(analysis.tailoredSummary, alignedKeywords)}
                  </div>
                </div>

                {/* Technical Skills Matrix */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">Technical skills</span>
                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-emerald-700 font-medium">+ Confirmed addition</span>
                      <span className="text-amber-700 font-medium">Excluded gap</span>
                    </div>
                  </div>

                  <div className="p-4 bg-slate-50/50 border border-slate-200/80 rounded-xl space-y-3.5">
                    <div className="flex flex-wrap gap-1.5">
                      {analysis.matchedKeywords.map((skill) => (
                        <span
                          key={`m-${skill}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-800 text-xs font-medium"
                        >
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span>{skill}</span>
                        </span>
                      ))}

                      {analysis.confirmedKeywords.map((skill) => (
                        <span
                          key={`c-${skill}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200/70 text-emerald-700 text-xs font-semibold"
                        >
                          <span>+ {skill}</span>
                        </span>
                      ))}

                      {remainingVerifiedSkills.map((skill) => (
                        <span
                          key={`r-${skill}`}
                          className="inline-flex items-center px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-xs"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>

                    {analysis.stillMissingKeywords.length > 0 && (
                      <div className="pt-3 border-t border-dashed border-slate-200 space-y-2">
                        <div className="text-xs font-medium text-amber-700">
                          Not yet on your resume · excluded from export (
                          {analysis.stillMissingKeywords.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {analysis.stillMissingKeywords.map((skill) => (
                            <span
                              key={`miss-${skill}`}
                              className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-amber-200/70 bg-amber-50 text-amber-700 text-xs"
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Experience Timeline (Preserved Employer Context) */}
                {roleTimeline.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-slate-900">Experience timeline</span>
                    <div className="p-4 bg-slate-50/50 border border-slate-200/80 rounded-xl space-y-1.5">
                      {roleTimeline.map((role) => (
                        <div
                          key={role}
                          className="text-xs text-slate-700 flex items-center gap-2.5"
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0"
                            aria-hidden="true"
                          />
                          <span>{role}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Ranked Experience Bullets */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      Experience bullets ·{' '}
                      <span className="font-normal text-slate-500">
                        {autoRankBullets ? 'Most relevant first' : 'Original resume order'}
                      </span>
                    </span>
                    <span className="text-xs font-mono-data text-slate-500">
                      {analysis.rankedBullets.length} lines
                    </span>
                  </div>

                  {analysis.rankedBullets.length === 0 ? (
                    <div className="p-4 bg-slate-50/70 border border-slate-200/80 rounded-xl text-xs text-slate-500 leading-relaxed">
                      No bullet lines were extracted from this resume text. Add standard dash (`-`)
                      or bulleted experience lines in Reality Check to enable per-bullet ranking.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden bg-white">
                      {analysis.rankedBullets.map((bullet, idx) => (
                        <div
                          key={`${idx}-${bullet.original.slice(0, 28)}`}
                          className={`p-4 flex gap-3.5 ${
                            bullet.promoted ? 'bg-blue-50/30' : 'bg-white'
                          }`}
                        >
                          {/* Line Index */}
                          <div className="font-mono-data text-xs font-medium text-slate-400 pt-0.5 shrink-0 w-6 text-right select-none">
                            {String(idx + 1).padStart(2, '0')}
                          </div>

                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {bullet.promoted && (
                                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/70 text-emerald-700 text-[11px] font-medium">
                                  <ArrowUp className="w-3 h-3" />
                                  <span>Promoted</span>
                                </span>
                              )}

                              <span className="font-mono-data text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                Relevance {bullet.relevanceScore}
                              </span>

                              {bullet.matchedKeywords.map((kw) => (
                                <span
                                  key={`${idx}-${kw}`}
                                  className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700"
                                >
                                  {kw}
                                </span>
                              ))}
                            </div>

                            <p className="text-sm text-slate-800 leading-relaxed">
                              {renderHighlightedText(bullet.text, bullet.matchedKeywords)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Preview Footer Actions */}
                <div className="pt-4 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('clean')}
                    className="px-4 py-2 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors cursor-pointer"
                  >
                    Inspect clean PDF preview →
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className="px-5 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium shadow-xs inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    {isPro ? <Printer className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    <span>{isPro ? 'Print ATS PDF' : 'Unlock Pro PDF'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* ============================================================= */}
            {/* VIEW B: CLEAN SINGLE-COLUMN ATS RESUME SHEET (.print-only-sheet)
                Always mounted with NO .no-print ancestors and ZERO <header>/<footer>/<nav>
                so window.print() ALWAYS outputs ONLY this clean single-column resume. */}
            {/* ============================================================= */}
            <div
              className={`print-only-sheet bg-white text-slate-900 border border-slate-200/80 rounded-b-2xl shadow-xs p-7 sm:p-10 space-y-5 ${
                previewMode === 'clean' ? 'block' : 'hidden print:block'
              }`}
            >
              {/* Single-Column Candidate Masthead (uses <div>, NOT <header>, so @media print preserves it) */}
              <div className="pb-4 border-b border-slate-300 space-y-1">
                <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-slate-900 leading-tight">
                  {candidate.name}
                </h1>
                <div className="text-sm font-medium text-slate-700">{resolvedHeadline}</div>
                {contactParts.length > 0 && (
                  <div className="font-mono-data text-xs text-slate-500 pt-0.5">
                    {contactParts.join('  |  ')}
                  </div>
                )}
              </div>

              {/* Summary */}
              <section className="space-y-1.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1">
                  Summary
                </h2>
                <p className="text-[13px] leading-[1.6] text-slate-800">
                  {analysis.tailoredSummary}
                </p>
              </section>

              {/* Technical Skills */}
              <section className="space-y-1.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1">
                  Technical Skills
                </h2>
                <div className="space-y-1 text-[13px] leading-[1.55] text-slate-800">
                  {alignedKeywords.length > 0 && (
                    <p>
                      <strong className="font-semibold text-slate-900">Role-Aligned Stack:</strong>{' '}
                      {alignedKeywords.join(', ')}
                    </p>
                  )}
                  {remainingVerifiedSkills.length > 0 && (
                    <p>
                      <strong className="font-semibold text-slate-900">
                        {alignedKeywords.length > 0
                          ? 'Additional Verified Skills:'
                          : 'Core Technologies:'}
                      </strong>{' '}
                      {remainingVerifiedSkills.join(', ')}
                    </p>
                  )}
                </div>
              </section>

              {/* Experience Timeline */}
              {roleTimeline.length > 0 && (
                <section className="space-y-1.5">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1">
                    Experience Timeline
                  </h2>
                  <ul className="space-y-1 text-[13px] font-medium text-slate-800">
                    {roleTimeline.map((role) => (
                      <li key={role}>{role}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Selected Experience & Impact */}
              <section className="space-y-1.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1">
                  Selected Experience &amp; Impact
                </h2>
                {analysis.rankedBullets.length > 0 ? (
                  <ul className="list-disc pl-5 space-y-1.5 text-[13px] leading-[1.55] text-slate-800">
                    {analysis.rankedBullets.map((bullet, idx) => (
                      <li key={`clean-${idx}-${bullet.original.slice(0, 24)}`}>{bullet.text}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] leading-[1.55] text-slate-500">
                    Add bulleted project or role accomplishments to your resume to populate this
                    section.
                  </p>
                )}
              </section>

              {/* Education (when detected on CV) */}
              {educationLines.length > 0 && (
                <section className="space-y-1.5">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1">
                    Education
                  </h2>
                  <ul className="space-y-1 text-[13px] leading-[1.5] text-slate-800">
                    {educationLines.map((edu) => (
                      <li key={edu}>{edu}</li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
