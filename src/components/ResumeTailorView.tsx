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
        className="bg-[#E2F1EA] text-[#0D6847] font-semibold px-1 py-0.2 rounded-[1px]"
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
      <div className="max-w-5xl mx-auto px-5 sm:px-8 py-10 sm:py-16 animate-paper-reveal">
        <div className="border-2 border-[#111110] bg-[#F9F7F2] overflow-hidden">
          <div className="bg-[#111110] text-[#F9F7F2] px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2.5 font-mono-data text-[11px] uppercase tracking-[0.18em]">
              <span className="inline-block w-2 h-2 bg-[#D9381E]" />
              <span>03 // ATS RESUME TAILOR · PRO STUDIO</span>
            </div>
            <span className="font-mono-data text-[10px] uppercase tracking-[0.16em] text-[#CFC9BC]">
              STANDBY · NO CV LOADED
            </span>
          </div>

          <div className="p-6 sm:p-10 drafting-plate space-y-8">
            <div className="max-w-2xl space-y-3">
              <h1 className="font-editorial text-3xl sm:text-5xl text-[#111110] leading-[1.08] tracking-tight">
                Drop your resume first to calibrate it for a specific role.
              </h1>
              <p className="text-sm sm:text-base text-[#4A4741] leading-relaxed">
                The ATS Tailor reads your real experience bullets locally in this tab, surfaces missing keywords from
                any live startup role for fact-locked confirmation, promotes matching proof to the top, and prints a
                clean single-column PDF.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-[#CFC9BC] border border-[#111110]">
              <div className="bg-[#F9F7F2] p-4 space-y-1.5">
                <div className="font-mono-data text-[10px] uppercase tracking-[0.16em] text-[#D9381E] font-semibold">
                  01 // FACT-LOCKED
                </div>
                <p className="text-xs text-[#4A4741] leading-relaxed">
                  Zero fabrication. Missing JD skills stay excluded unless you explicitly confirm you shipped them.
                </p>
              </div>
              <div className="bg-[#F9F7F2] p-4 space-y-1.5">
                <div className="font-mono-data text-[10px] uppercase tracking-[0.16em] text-[#111110] font-semibold">
                  02 // GALLEY REDLINE
                </div>
                <p className="text-xs text-[#4A4741] leading-relaxed">
                  Inspect every keyword insertion and promoted bullet side-by-side before exporting.
                </p>
              </div>
              <div className="bg-[#F9F7F2] p-4 space-y-1.5">
                <div className="font-mono-data text-[10px] uppercase tracking-[0.16em] text-[#0D6847] font-semibold">
                  03 // CLEAN ATS PDF
                </div>
                <p className="text-xs text-[#4A4741] leading-relaxed">
                  1-click single-column Print-to-PDF, Markdown, and plaintext built for Greenhouse, Ashby &amp; Lever.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onGoToCheck}
                className="px-6 py-3 rounded-[2px] bg-[#111110] hover:bg-[#D9381E] text-[#F9F7F2] text-xs font-mono-data uppercase tracking-[0.14em] font-semibold inline-flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <span>Drop PDF in Reality Check</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <span className="font-mono-data text-[11px] text-[#767168] inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#0D6847]" />
                <span>100% in-browser · PDF never uploaded</span>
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
      <div className="max-w-5xl mx-auto px-5 sm:px-8 py-14">
        <div className="border border-[#111110] bg-[#F9F7F2] p-8 text-center space-y-3">
          <div className="font-mono-data text-[11px] uppercase tracking-[0.18em] text-[#767168]">
            03 // ATS RESUME TAILOR · WAITING FOR ROLE SPECIFICATION
          </div>
          <p className="font-editorial text-2xl text-[#111110]">No live roles loaded yet.</p>
          <p className="text-xs text-[#4A4741]">
            Return to Reality Check or refresh the live startup feed to pick a role.
          </p>
        </div>
      </div>
    );
  }

  // Derived display values for active calibration session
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
    <div className="min-h-screen bg-[#EFECE4] print:min-h-0 print:bg-white">
      {/* ================================================================= */}
      {/* OBSIDIAN INSTRUMENT TOP BAR (HIDDEN ON PRINT)                     */}
      {/* ================================================================= */}
      <div className="no-print bg-[#111110] text-[#F9F7F2] border-b-2 border-[#111110]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-4">
          {/* Coordinate Strip + Pro Status Pill */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2A2825]">
            <div className="inline-flex items-center gap-2.5 font-mono-data text-[11px] uppercase tracking-[0.18em] text-[#CFC9BC]">
              <span className="inline-block w-2 h-2 bg-[#D9381E]" aria-hidden="true" />
              <span>03 // ATS RESUME TAILOR · PRO STUDIO</span>
              <span className="hidden md:inline text-[#767168]">|</span>
              <span className="hidden md:inline text-[#767168]">
                CANDIDATE: {candidate.name.toUpperCase()}
              </span>
            </div>

            {isPro ? (
              <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-[2px] border border-[#0D6847] bg-[#0D6847]/20 text-[#86EFAC] font-mono-data text-[10px] font-semibold uppercase tracking-[0.16em]">
                <span className="w-1.5 h-1.5 bg-[#34D399]" aria-hidden="true" />
                <span>PRO ACTIVE</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={onOpenPricing}
                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-[2px] border border-[#D9381E] bg-[#D9381E]/15 hover:bg-[#D9381E] text-[#FCA5A5] hover:text-white font-mono-data text-[10px] font-semibold uppercase tracking-[0.16em] transition-colors cursor-pointer"
              >
                <Lock className="w-3 h-3" />
                <span>FREE PREVIEW · UPGRADE</span>
              </button>
            )}
          </div>

          {/* Target Job Picker + Live Before → After ATS Fit Telemetry */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Searchable Job Picker Dropdown */}
            <div className="lg:col-span-7 flex flex-col justify-between space-y-1.5" ref={pickerContainerRef}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-data text-[10px] uppercase tracking-[0.16em] text-[#9C968B]">
                  TARGET ROLE SPECIFICATION ({jobs.length} LIVE ROLES)
                </span>
                {activeJob.link && (
                  <a
                    href={activeJob.link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono-data text-[10px] uppercase tracking-wider text-[#CFC9BC] hover:text-white transition-colors"
                  >
                    <span>Source JD</span>
                    <ExternalLink className="w-3 h-3" />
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
                  className="w-full text-left px-3.5 py-2.5 rounded-[2px] bg-[#1B1A18] border border-[#383530] hover:border-[#F9F7F2] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-data text-xs font-bold uppercase tracking-wider text-[#F9F7F2]">
                        {activeJob.company}
                      </span>
                      <span className="font-mono-data text-[10px] px-1.5 py-0.5 rounded-[1px] bg-[#2A2825] text-[#CFC9BC]">
                        {activeJob.remote ? 'REMOTE' : activeJob.location || 'ONSITE'}
                      </span>
                      {activeJob.salary && (
                        <span className="font-mono-data text-[10px] text-[#86EFAC] truncate max-w-[180px]">
                          {activeJob.salary}
                        </span>
                      )}
                    </div>
                    <div className="text-sm text-[#E7E3D8] truncate mt-0.5 font-medium">
                      {activeJob.title}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="hidden sm:inline-block font-mono-data text-[11px] px-2 py-0.5 rounded-[1px] bg-[#111110] border border-[#383530] text-[#CFC9BC]">
                      BASE {analysis.beforeScore}%
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#CFC9BC] transition-transform ${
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
                    className="absolute left-0 right-0 top-full mt-1 z-50 bg-[#F9F7F2] text-[#111110] border-2 border-[#111110] shadow-2xl rounded-[2px] overflow-hidden"
                  >
                    <div className="p-2.5 bg-[#EFECE4] border-b border-[#CFC9BC] flex items-center gap-2">
                      <Search className="w-3.5 h-3.5 text-[#767168] shrink-0" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={pickerQuery}
                        onChange={(e) => setPickerQuery(e.target.value)}
                        placeholder="Search by company, title, location, or stack (e.g. LangChain, Go, Remote)..."
                        className="w-full bg-transparent text-xs text-[#111110] placeholder-[#767168] outline-none font-mono-data"
                      />
                      {pickerQuery && (
                        <button
                          type="button"
                          onClick={() => setPickerQuery('')}
                          className="text-[10px] font-mono-data uppercase text-[#767168] hover:text-[#111110] cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="max-h-72 overflow-y-auto divide-y divide-[#CFC9BC]">
                      {filteredJobOptions.length === 0 ? (
                        <div className="p-4 text-xs text-[#767168] font-mono-data">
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
                              className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#111110] text-[#F9F7F2]'
                                  : 'bg-[#F9F7F2] hover:bg-[#EFECE4] text-[#111110]'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono-data text-xs font-bold uppercase tracking-wide truncate">
                                    {job.company}
                                  </span>
                                  <span
                                    className={`font-mono-data text-[10px] truncate max-w-[160px] ${
                                      isSelected ? 'text-[#CFC9BC]' : 'text-[#767168]'
                                    }`}
                                  >
                                    {job.remote ? 'Remote' : job.location}
                                  </span>
                                </div>
                                <div
                                  className={`text-xs truncate mt-0.5 ${
                                    isSelected ? 'text-[#EFECE4]' : 'text-[#4A4741]'
                                  }`}
                                >
                                  {job.title}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0 font-mono-data">
                                <span
                                  className={`text-[10px] ${
                                    isSelected ? 'text-[#CFC9BC]' : 'text-[#767168]'
                                  }`}
                                >
                                  {matchedCount}/{totalSkillCount} skills
                                </span>
                                <span
                                  className={`text-xs font-semibold px-1.5 py-0.5 rounded-[1px] ${
                                    isSelected
                                      ? 'bg-[#0D6847] text-white'
                                      : score >= 70
                                        ? 'bg-[#E2F1EA] text-[#0D6847]'
                                        : 'bg-[#EFECE4] text-[#111110]'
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

            {/* Live Before → After ATS Fit Delta Readout */}
            <div className="lg:col-span-5 bg-[#1B1A18] border border-[#383530] rounded-[2px] px-4 py-3 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-data text-[10px] uppercase tracking-[0.16em] text-[#9C968B]">
                  LIVE ATS FIT DELTA
                </span>
                <span
                  className={`font-mono-data text-[11px] font-semibold px-2 py-0.5 rounded-[2px] ${
                    scoreDelta > 0
                      ? 'bg-[#0D6847] text-[#F9F7F2]'
                      : 'bg-[#2A2825] text-[#9C968B]'
                  }`}
                >
                  {scoreDelta > 0 ? `+${scoreDelta} PTS` : '0 PTS · BASELINE'}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2.5">
                  <span className="font-editorial text-2xl sm:text-3xl text-[#9C968B] tabular-nums">
                    {analysis.beforeScore}%
                  </span>
                  <span className="font-mono-data text-sm text-[#767168]" aria-hidden="true">
                    →
                  </span>
                  <span
                    className={`font-editorial text-3xl sm:text-4xl font-semibold tabular-nums ${
                      scoreDelta > 0 ? 'text-[#86EFAC]' : 'text-[#F9F7F2]'
                    }`}
                  >
                    {analysis.afterScore}%
                  </span>
                </div>

                <div className="text-right font-mono-data text-[10px] text-[#CFC9BC] leading-tight">
                  <div>
                    {coveredJdSkills}/{totalJdSkills} JD KEYWORDS
                  </div>
                  <div className="text-[#9C968B]">{promotedCount} BULLETS PROMOTED</div>
                </div>
              </div>

              {/* Segmented Coverage Bar */}
              <div className="w-full h-1.5 bg-[#2A2825] flex overflow-hidden" aria-hidden="true">
                <div
                  className="h-full bg-[#CFC9BC] transition-all duration-300"
                  style={{ width: `${matchedPct}%` }}
                />
                <div
                  className="h-full bg-[#34D399] transition-all duration-300"
                  style={{ width: `${confirmedPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* 2-COLUMN PRECISION WORKBENCH (5-COL CONTROL / 7-COL GALLEY PROOF) */}
      {/* ================================================================= */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 print:max-w-none print:p-0">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start print:block">
          {/* --------------------------------------------------------------- */}
          {/* LEFT CONTROL DECK (5 COLS · HIDDEN ON PRINT)                    */}
          {/* --------------------------------------------------------------- */}
          <aside className="no-print lg:col-span-5 space-y-5">
            {/* 01 // FACT-LOCKED KEYWORD CONFIRMATION */}
            <section className="bg-[#F9F7F2] border border-[#111110] rounded-[2px] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#111110] bg-[#EFECE4] flex items-center justify-between gap-2">
                <div className="font-mono-data text-[11px] font-bold uppercase tracking-[0.14em] text-[#111110]">
                  01 // FACT-LOCKED KEYWORD CONFIRMATION
                </div>
                <span className="font-mono-data text-[10px] text-[#4A4741]">
                  {analysis.confirmedKeywords.length}/{analysis.confirmableKeywords.length} CONFIRMED
                </span>
              </div>

              <div className="px-4 py-2.5 bg-[#F9F7F2] border-b border-[#CFC9BC] flex items-start gap-2 text-xs text-[#4A4741]">
                <ShieldCheck className="w-4 h-4 text-[#0D6847] shrink-0 mt-0.5" />
                <p className="leading-snug">
                  Confirm <strong className="text-[#111110]">ONLY</strong> tools you&apos;ve actually shipped with —
                  zero fabrication. Unconfirmed keywords stay excluded.
                </p>
              </div>

              {/* Already Matched on CV */}
              {analysis.matchedKeywords.length > 0 && (
                <div className="px-4 py-3 border-b border-[#CFC9BC] space-y-2">
                  <div className="font-mono-data text-[10px] uppercase tracking-[0.14em] text-[#767168]">
                    ALREADY VERIFIED ON YOUR CV ({analysis.matchedKeywords.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {analysis.matchedKeywords.map((skill) => (
                      <span
                        key={skill}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] bg-[#E2F1EA] border border-[#0D6847]/30 text-[#0D6847] font-mono-data text-[11px] font-medium"
                      >
                        <Check className="w-3 h-3" />
                        <span>{skill}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Missing JD Skills — Tactile Hardware Switches */}
              <div className="p-4 space-y-2.5">
                {analysis.confirmableKeywords.length === 0 ? (
                  <div className="p-3.5 rounded-[2px] bg-[#E2F1EA] border border-[#0D6847]/40 text-xs text-[#0D6847] font-medium flex items-center gap-2">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>
                      {totalJdSkills > 0
                        ? `All ${totalJdSkills} listed stack keywords for ${activeJob.company} are already verified on your resume.`
                        : 'Stack-agnostic post — no missing tool keywords to confirm.'}
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-data text-[10px] uppercase tracking-[0.14em] text-[#767168]">
                        MISSING FROM CV ({analysis.confirmableKeywords.length})
                      </span>
                      {analysis.confirmedKeywords.length > 0 && (
                        <button
                          type="button"
                          onClick={handleResetConfirmations}
                          className="inline-flex items-center gap-1 font-mono-data text-[10px] uppercase tracking-wider text-[#767168] hover:text-[#D9381E] transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset</span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-1.5">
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
                            className={`w-full text-left px-3 py-2.5 rounded-[2px] border transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                              isConfirmed
                                ? 'bg-[#E2F1EA]/80 border-[#0D6847] text-[#111110]'
                                : 'bg-white border-[#CFC9BC] hover:border-[#111110] text-[#111110]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono-data text-xs font-bold tracking-tight">
                                  {skill}
                                </span>
                                {marginalPts > 0 && (
                                  <span
                                    className={`font-mono-data text-[10px] px-1.5 py-0.2 rounded-[1px] ${
                                      isConfirmed
                                        ? 'bg-[#0D6847] text-white'
                                        : 'bg-[#EFECE4] text-[#4A4741]'
                                    }`}
                                  >
                                    +{marginalPts} PTS
                                  </span>
                                )}
                              </div>
                              <div
                                className={`font-mono-data text-[10px] mt-0.5 ${
                                  isConfirmed ? 'text-[#0D6847]' : 'text-[#767168]'
                                }`}
                              >
                                {isConfirmed
                                  ? 'CONFIRMED · INSERTED INTO TAILORED CV'
                                  : 'UNCONFIRMED · CLICK ONLY IF YOU SHIPPED IT'}
                              </div>
                            </div>

                            {/* Hardware Rocker Switch */}
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`font-mono-data text-[10px] font-semibold uppercase ${
                                  isConfirmed ? 'text-[#0D6847]' : 'text-[#767168]'
                                }`}
                              >
                                {isConfirmed ? 'ON' : 'OFF'}
                              </span>
                              <span
                                aria-hidden="true"
                                className={`relative inline-flex w-10 h-5 rounded-[2px] border transition-colors ${
                                  isConfirmed
                                    ? 'bg-[#0D6847] border-[#0D6847]'
                                    : 'bg-[#EFECE4] border-[#111110]'
                                }`}
                              >
                                <span
                                  className={`inline-block w-4 h-3.5 my-auto mx-0.5 rounded-[1px] transition-transform ${
                                    isConfirmed
                                      ? 'translate-x-4 bg-white'
                                      : 'translate-x-0 bg-[#111110]'
                                  }`}
                                />
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </section>

            {/* 02 // BULLET RE-ORDERING & TARGET HEADLINE */}
            <section className="bg-[#F9F7F2] border border-[#111110] rounded-[2px] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#111110] bg-[#EFECE4] flex items-center justify-between gap-2">
                <div className="font-mono-data text-[11px] font-bold uppercase tracking-[0.14em] text-[#111110]">
                  02 // BULLET RE-ORDERING
                </div>
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#4A4741]" />
              </div>

              <div className="p-4 space-y-4">
                {/* Auto-Promote Switch */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoRankBullets}
                  onClick={() => setAutoRankBullets((prev) => !prev)}
                  className={`w-full text-left px-3 py-3 rounded-[2px] border transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                    autoRankBullets
                      ? 'bg-[#EFECE4] border-[#111110]'
                      : 'bg-white border-[#CFC9BC] hover:border-[#111110]'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-[#111110]">
                      Auto-promote JD-relevant bullets to top
                    </div>
                    <div className="font-mono-data text-[10px] text-[#767168]">
                      {autoRankBullets
                        ? `${promotedCount} of ${analysis.rankedBullets.length} bullets promoted by JD keyword + metric score`
                        : `Preserving original CV order (${analysis.rankedBullets.length} bullets parsed)`}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono-data text-[10px] font-semibold uppercase text-[#111110]">
                      {autoRankBullets ? 'ON' : 'OFF'}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`relative inline-flex w-10 h-5 rounded-[2px] border transition-colors ${
                        autoRankBullets
                          ? 'bg-[#111110] border-[#111110]'
                          : 'bg-[#EFECE4] border-[#111110]'
                      }`}
                    >
                      <span
                        className={`inline-block w-4 h-3.5 my-auto mx-0.5 rounded-[1px] transition-transform ${
                          autoRankBullets
                            ? 'translate-x-4 bg-[#F9F7F2]'
                            : 'translate-x-0 bg-[#111110]'
                        }`}
                      />
                    </span>
                  </div>
                </button>

                {/* Editable 1-line Tailored Target Headline */}
                <div className="space-y-1.5 pt-2 border-t border-[#CFC9BC]">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="tailor-target-headline"
                      className="font-mono-data text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4A4741]"
                    >
                      TAILORED 1-LINE TARGET HEADLINE
                    </label>
                    {activeCustomHeadline.trim() && (
                      <button
                        type="button"
                        onClick={() => handleHeadlineChange('')}
                        className="font-mono-data text-[10px] uppercase text-[#767168] hover:text-[#D9381E] cursor-pointer"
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
                    className="w-full px-3 py-2 rounded-[2px] bg-white border border-[#CFC9BC] focus:border-[#111110] text-xs font-mono-data text-[#111110] placeholder-[#767168] outline-none"
                  />
                  <p className="text-[11px] text-[#767168] leading-snug">
                    Appears right under your name on the single-column PDF. Leave blank to auto-sync with confirmed
                    stack.
                  </p>
                </div>
              </div>
            </section>

            {/* 03 // EXPORT ACTIONS */}
            <section className="bg-[#111110] text-[#F9F7F2] border border-[#111110] rounded-[2px] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#2A2825] flex items-center justify-between gap-2">
                <div className="font-mono-data text-[11px] font-bold uppercase tracking-[0.14em] text-[#F9F7F2]">
                  03 // EXPORT ACTIONS
                </div>
                <span className="font-mono-data text-[10px] uppercase tracking-wider text-[#9C968B]">
                  SINGLE-COLUMN ATS
                </span>
              </div>

              <div className="p-4 space-y-3.5">
                {!isPro && (
                  <div className="p-3.5 rounded-[2px] bg-[#1B1A18] border border-[#D9381E]/70 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-data text-[10px] font-bold uppercase tracking-[0.16em] text-[#FCA5A5]">
                        FREE PREVIEW · REDLINE UNLOCKED
                      </span>
                      <Lock className="w-3.5 h-3.5 text-[#D9381E]" />
                    </div>
                    <p className="text-xs text-[#CFC9BC] leading-relaxed">
                      Full interactive redline diff &amp; live score calibration are free to inspect. Unlock Pro for
                      1-click Single-Column Print-to-PDF, Markdown export, and plaintext copy.
                    </p>
                    <button
                      type="button"
                      onClick={onOpenPricing}
                      className="w-full px-4 py-2.5 rounded-[2px] bg-[#D9381E] hover:bg-[#B82D16] text-white font-mono-data text-xs font-semibold uppercase tracking-[0.12em] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <span>Unlock Pro Print &amp; Export</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Primary Print-to-PDF Button */}
                <button
                  type="button"
                  onClick={handlePrintPdf}
                  className={`w-full px-4 py-3 rounded-[2px] font-mono-data text-xs font-semibold uppercase tracking-[0.12em] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    isPro
                      ? 'bg-[#D9381E] hover:bg-[#B82D16] text-white'
                      : 'bg-[#1B1A18] border border-[#383530] text-[#9C968B] hover:border-[#F9F7F2] hover:text-[#F9F7F2]'
                  }`}
                >
                  {isPro ? <Printer className="w-4 h-4" /> : <Lock className="w-3.5 h-3.5" />}
                  <span>Print / Save Single-Column ATS PDF</span>
                </button>

                {/* Secondary Exports: .md & Plaintext */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadMarkdown}
                    className={`px-3 py-2.5 rounded-[2px] border font-mono-data text-[11px] font-semibold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      isPro
                        ? 'bg-[#1B1A18] border-[#383530] hover:border-[#F9F7F2] text-[#F9F7F2]'
                        : 'bg-[#1B1A18] border-[#2A2825] text-[#9C968B] hover:border-[#CFC9BC] hover:text-[#F9F7F2]'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .md</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyPlaintext()}
                    className={`px-3 py-2.5 rounded-[2px] border font-mono-data text-[11px] font-semibold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      isPro
                        ? 'bg-[#1B1A18] border-[#383530] hover:border-[#F9F7F2] text-[#F9F7F2]'
                        : 'bg-[#1B1A18] border-[#2A2825] text-[#9C968B] hover:border-[#CFC9BC] hover:text-[#F9F7F2]'
                    }`}
                  >
                    {copyStatus === 'copied' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#86EFAC]" />
                        <span className="text-[#86EFAC]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Plaintext</span>
                      </>
                    )}
                  </button>
                </div>

                {exportNotice && (
                  <div className="px-3 py-2 rounded-[2px] bg-[#0D6847]/25 border border-[#0D6847] text-[#86EFAC] font-mono-data text-[11px]">
                    {exportNotice}
                  </div>
                )}

                <p className="font-mono-data text-[10px] text-[#9C968B] leading-relaxed pt-1 border-t border-[#2A2825]">
                  Print stylesheet strips all app chrome automatically and outputs only the pure white single-column
                  sheet. Zero tables, zero icons, 100% Greenhouse / Ashby / Lever parseable.
                </p>
              </div>
            </section>
          </aside>

          {/* --------------------------------------------------------------- */}
          {/* RIGHT REDLINE GALLEY PROOF & CLEAN ATS PRINT SHEET (7 COLS)     */}
          {/* --------------------------------------------------------------- */}
          <div className="lg:col-span-7 print:w-full">
            {/* Mode Switcher Bar (Hidden on Print) */}
            <div className="no-print bg-[#F9F7F2] border border-[#111110] border-b-0 rounded-t-[2px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Resume proof view mode"
                className="inline-flex border border-[#111110] bg-[#EFECE4] p-0.5 rounded-[2px]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewMode === 'redline'}
                  onClick={() => setPreviewMode('redline')}
                  className={`px-3 py-1.5 rounded-[1px] font-mono-data text-[11px] font-semibold uppercase tracking-[0.12em] transition-colors cursor-pointer ${
                    previewMode === 'redline'
                      ? 'bg-[#111110] text-[#F9F7F2]'
                      : 'text-[#4A4741] hover:text-[#111110]'
                  }`}
                >
                  REDLINE DIFF
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewMode === 'clean'}
                  onClick={() => setPreviewMode('clean')}
                  className={`px-3 py-1.5 rounded-[1px] font-mono-data text-[11px] font-semibold uppercase tracking-[0.12em] transition-colors cursor-pointer ${
                    previewMode === 'clean'
                      ? 'bg-[#111110] text-[#F9F7F2]'
                      : 'text-[#4A4741] hover:text-[#111110]'
                  }`}
                >
                  CLEAN ATS PREVIEW
                </button>
              </div>

              <div className="font-mono-data text-[10px] uppercase tracking-[0.14em] text-[#767168] flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-[#111110]" />
                <span>
                  {previewMode === 'redline'
                    ? `GALLEY PROOF · ${analysis.confirmedKeywords.length} INSERTED · ${promotedCount} PROMOTED`
                    : 'PRINT-READY SINGLE-COLUMN SHEET'}
                </span>
              </div>
            </div>

            {/* ============================================================= */}
            {/* VIEW A: REDLINE DIFF GALLEY PROOF (HIDDEN ON PRINT)           */}
            {/* ============================================================= */}
            {previewMode === 'redline' && (
              <div className="no-print bg-[#F9F7F2] border border-[#111110] rounded-b-[2px] p-5 sm:p-7 space-y-6">
                {/* Copy-Editor Proof Header */}
                <div className="pb-4 border-b-2 border-[#111110] flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="inline-flex items-center gap-2 font-mono-data text-[10px] uppercase tracking-[0.16em] text-[#D9381E] font-semibold">
                      <span>COPY-EDITOR GALLEY PROOF</span>
                      <span>·</span>
                      <span>TARGET: {activeJob.company.toUpperCase()}</span>
                    </div>
                    <h2 className="font-editorial text-2xl sm:text-3xl text-[#111110] leading-tight">
                      {candidate.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs sm:text-sm font-medium text-[#4A4741]">{resolvedHeadline}</p>
                      {activeCustomHeadline.trim() && (
                        <span className="font-mono-data text-[10px] px-1.5 py-0.5 rounded-[1px] bg-[#E2F1EA] text-[#0D6847] border border-[#0D6847]/40 uppercase">
                          + EDITED HEADLINE
                        </span>
                      )}
                    </div>
                    {contactParts.length > 0 && (
                      <p className="font-mono-data text-[11px] text-[#767168]">{contactParts.join(' · ')}</p>
                    )}
                  </div>

                  <div className="border border-[#111110] bg-[#EFECE4] px-3 py-2 text-right font-mono-data shrink-0">
                    <div className="text-[9px] uppercase tracking-[0.16em] text-[#767168]">
                      ATS SCORE DIFF
                    </div>
                    <div className="text-sm font-bold text-[#111110] mt-0.5">
                      {analysis.beforeScore}% →{' '}
                      <span className={scoreDelta > 0 ? 'text-[#0D6847]' : 'text-[#111110]'}>
                        {analysis.afterScore}%
                      </span>
                    </div>
                  </div>
                </div>

                {/* Tailored Summary Block */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-data text-[10px] font-bold uppercase tracking-[0.16em] text-[#111110]">
                      SUMMARY · ROLE CALIBRATED
                    </span>
                    <span className="font-mono-data text-[10px] text-[#0D6847]">
                      FACT-LOCKED
                    </span>
                  </div>
                  <div className="p-3.5 bg-white border border-[#CFC9BC] text-xs sm:text-[13px] leading-relaxed text-[#111110]">
                    {renderHighlightedText(analysis.tailoredSummary, alignedKeywords)}
                  </div>
                </div>

                {/* Technical Skills Redline Matrix */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-data text-[10px] font-bold uppercase tracking-[0.16em] text-[#111110]">
                      TECHNICAL SKILLS · DIFF MARKUP
                    </span>
                    <div className="flex items-center gap-3 font-mono-data text-[10px]">
                      <span className="text-[#0D6847]">+ CONFIRMED INSERTION</span>
                      <span className="text-[#D9381E]">— OMITTED GAP</span>
                    </div>
                  </div>

                  <div className="p-4 bg-white border border-[#CFC9BC] space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {analysis.matchedKeywords.map((skill) => (
                        <span
                          key={`m-${skill}`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] bg-[#EFECE4] border border-[#111110] text-[#111110] font-mono-data text-[11px] font-semibold"
                        >
                          <Check className="w-3 h-3 text-[#0D6847]" />
                          <span>{skill}</span>
                        </span>
                      ))}

                      {analysis.confirmedKeywords.map((skill) => (
                        <span
                          key={`c-${skill}`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] bg-[#E2F1EA] border border-[#0D6847] text-[#0D6847] font-mono-data text-[11px] font-bold"
                        >
                          <span>+ {skill}</span>
                        </span>
                      ))}

                      {remainingVerifiedSkills.map((skill) => (
                        <span
                          key={`r-${skill}`}
                          className="inline-flex items-center px-2 py-1 rounded-[2px] bg-[#F9F7F2] border border-[#CFC9BC] text-[#4A4741] font-mono-data text-[11px]"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>

                    {analysis.stillMissingKeywords.length > 0 && (
                      <div className="pt-2.5 border-t border-dashed border-[#CFC9BC] space-y-1.5">
                        <div className="font-mono-data text-[10px] uppercase tracking-wider text-[#D9381E]">
                          STILL MISSING FROM CV · EXCLUDED FROM EXPORT ({analysis.stillMissingKeywords.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {analysis.stillMissingKeywords.map((skill) => (
                            <span
                              key={`miss-${skill}`}
                              className="inline-flex items-center px-2 py-0.5 rounded-[2px] border border-dashed border-[#D9381E]/60 bg-[#FDECE8]/70 text-[#D9381E] font-mono-data text-[11px]"
                            >
                              — {skill}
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
                    <span className="font-mono-data text-[10px] font-bold uppercase tracking-[0.16em] text-[#111110]">
                      VERIFIED EMPLOYER TIMELINE
                    </span>
                    <div className="p-3 bg-white border border-[#CFC9BC] space-y-1">
                      {roleTimeline.map((role) => (
                        <div
                          key={role}
                          className="font-mono-data text-[11px] text-[#4A4741] flex items-center gap-2"
                        >
                          <span className="w-1.5 h-1.5 bg-[#111110] shrink-0" aria-hidden="true" />
                          <span>{role}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Ranked Bullets Galley Proof */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-data text-[10px] font-bold uppercase tracking-[0.16em] text-[#111110]">
                      EXPERIENCE BULLETS · {autoRankBullets ? 'JD-PROMOTED ORDER' : 'ORIGINAL CV ORDER'}
                    </span>
                    <span className="font-mono-data text-[10px] text-[#767168]">
                      {analysis.rankedBullets.length} VERIFIED LINES
                    </span>
                  </div>

                  {analysis.rankedBullets.length === 0 ? (
                    <div className="p-4 bg-white border border-[#CFC9BC] text-xs text-[#767168] leading-relaxed">
                      No bullet lines were extracted from this resume text. Add standard dash (`-`) or bulleted
                      experience lines in Reality Check to enable per-bullet JD ranking.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#CFC9BC] border border-[#CFC9BC] bg-white">
                      {analysis.rankedBullets.map((bullet, idx) => (
                        <div
                          key={`${idx}-${bullet.original.slice(0, 28)}`}
                          className={`p-3.5 sm:p-4 flex gap-3.5 ${
                            bullet.promoted ? 'bg-[#E2F1EA]/30' : 'bg-white'
                          }`}
                        >
                          {/* Margin Line Coordinate */}
                          <div className="font-mono-data text-[11px] font-semibold text-[#767168] pt-0.5 shrink-0 w-6 text-right select-none">
                            {String(idx + 1).padStart(2, '0')}
                          </div>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {bullet.promoted && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[1px] bg-[#0D6847] text-white font-mono-data text-[10px] font-bold uppercase tracking-wider">
                                  <ArrowUp className="w-2.5 h-2.5" />
                                  <span>PROMOTED</span>
                                </span>
                              )}

                              <span className="font-mono-data text-[10px] px-1.5 py-0.5 rounded-[1px] bg-[#EFECE4] text-[#4A4741]">
                                REL {bullet.relevanceScore}
                              </span>

                              {bullet.matchedKeywords.map((kw) => (
                                <span
                                  key={`${idx}-${kw}`}
                                  className="font-mono-data text-[10px] px-1.5 py-0.5 rounded-[1px] bg-[#E2F1EA] text-[#0D6847] border border-[#0D6847]/25"
                                >
                                  {kw}
                                </span>
                              ))}
                            </div>

                            <p className="text-xs sm:text-[13px] text-[#111110] leading-relaxed">
                              {renderHighlightedText(bullet.text, bullet.matchedKeywords)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Galley Footer Actions */}
                <div className="pt-3 border-t border-[#CFC9BC] flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('clean')}
                    className="px-3.5 py-2 rounded-[2px] border border-[#111110] bg-white hover:bg-[#111110] hover:text-[#F9F7F2] font-mono-data text-[11px] font-semibold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    Inspect Clean ATS Sheet →
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className="px-4 py-2 rounded-[2px] bg-[#111110] hover:bg-[#D9381E] text-[#F9F7F2] font-mono-data text-[11px] font-semibold uppercase tracking-wider inline-flex items-center gap-2 transition-colors cursor-pointer"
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
              className={`print-only-sheet bg-white text-[#111110] border border-[#111110] rounded-b-[2px] p-7 sm:p-10 space-y-5 ${
                previewMode === 'clean' ? 'block' : 'hidden print:block'
              }`}
            >
              {/* Single-Column Candidate Masthead (uses <div>, NOT <header>, so @media print preserves it) */}
              <div className="pb-3.5 border-b-2 border-[#111110] space-y-1">
                <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#111110] leading-tight">
                  {candidate.name}
                </h1>
                <div className="text-sm font-medium text-[#2E2C29]">{resolvedHeadline}</div>
                {contactParts.length > 0 && (
                  <div className="font-mono-data text-[11px] text-[#4A4741] pt-0.5">
                    {contactParts.join('  |  ')}
                  </div>
                )}
              </div>

              {/* Summary */}
              <section className="space-y-1.5">
                <h2 className="font-mono-data text-[11px] font-bold uppercase tracking-[0.16em] text-[#111110] border-b border-[#CFC9BC] pb-1">
                  Summary
                </h2>
                <p className="text-[13px] leading-[1.6] text-[#111110]">{analysis.tailoredSummary}</p>
              </section>

              {/* Technical Skills */}
              <section className="space-y-1.5">
                <h2 className="font-mono-data text-[11px] font-bold uppercase tracking-[0.16em] text-[#111110] border-b border-[#CFC9BC] pb-1">
                  Technical Skills
                </h2>
                <div className="space-y-1 text-[13px] leading-[1.55] text-[#111110]">
                  {alignedKeywords.length > 0 && (
                    <p>
                      <strong className="font-semibold">Role-Aligned Stack:</strong> {alignedKeywords.join(', ')}
                    </p>
                  )}
                  {remainingVerifiedSkills.length > 0 && (
                    <p>
                      <strong className="font-semibold">
                        {alignedKeywords.length > 0 ? 'Additional Verified Skills:' : 'Core Technologies:'}
                      </strong>{' '}
                      {remainingVerifiedSkills.join(', ')}
                    </p>
                  )}
                </div>
              </section>

              {/* Experience Timeline */}
              {roleTimeline.length > 0 && (
                <section className="space-y-1.5">
                  <h2 className="font-mono-data text-[11px] font-bold uppercase tracking-[0.16em] text-[#111110] border-b border-[#CFC9BC] pb-1">
                    Experience Timeline
                  </h2>
                  <ul className="space-y-1 text-[13px] font-medium text-[#111110]">
                    {roleTimeline.map((role) => (
                      <li key={role}>{role}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Selected Experience & Impact */}
              <section className="space-y-1.5">
                <h2 className="font-mono-data text-[11px] font-bold uppercase tracking-[0.16em] text-[#111110] border-b border-[#CFC9BC] pb-1">
                  Selected Experience &amp; Impact
                </h2>
                {analysis.rankedBullets.length > 0 ? (
                  <ul className="list-disc pl-5 space-y-1.5 text-[13px] leading-[1.55] text-[#111110]">
                    {analysis.rankedBullets.map((bullet, idx) => (
                      <li key={`clean-${idx}-${bullet.original.slice(0, 24)}`}>{bullet.text}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] leading-[1.55] text-[#4A4741]">
                    Add bulleted project or role accomplishments to your resume to populate this section.
                  </p>
                )}
              </section>

              {/* Education (when detected on CV) */}
              {educationLines.length > 0 && (
                <section className="space-y-1.5">
                  <h2 className="font-mono-data text-[11px] font-bold uppercase tracking-[0.16em] text-[#111110] border-b border-[#CFC9BC] pb-1">
                    Education
                  </h2>
                  <ul className="space-y-1 text-[13px] leading-[1.5] text-[#111110]">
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
