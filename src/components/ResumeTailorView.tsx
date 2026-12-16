import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CandidateResume, RealJob } from '../types';
import { scoreJobAgainstResume } from '../lib/realityCheck';
import { SKILL_DICTIONARY } from '../lib/resumeDetector';
import { toast } from 'sonner';
import { isCheckoutConfigured } from '../lib/platformClient';
import { Button, EmptyState } from './ui';
import { BulletRewriteModal } from './BulletRewriteModal';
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
  PenLine,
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
        className="bg-[var(--ok-bg)] text-[var(--ok-fg)] font-semibold px-1 py-0.5 rounded-md"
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
  const [isBulletRewriteOpen, setIsBulletRewriteOpen] = useState<boolean>(false);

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
      <div className="max-w-4xl mx-auto px-4 sm:px-8 py-12 sm:py-16 animate-paper-reveal">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-hidden">
          <div className="bg-[var(--bg-recessed)] border-b border-[var(--border-subtle)] px-6 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-medium">
              ATS Resume Tailor
            </span>
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[var(--bg-recessed)] text-[var(--text-secondary)] text-xs font-medium">
              Upload a resume to begin
            </span>
          </div>

          <div className="p-6 sm:p-8">
            <EmptyState
              code="ATS RESUME TAILOR · NO CV LOADED"
              title="Load your resume first to tailor it for a target role"
              description="Fact-locked to your real CV: missing skills stay excluded unless you explicitly confirm them, bullets stay verbatim, and export prints a clean single-column ATS PDF locally."
              action={
                <Button variant="primary" size="md" onClick={onGoToCheck}>
                  <span>Load resume in Match</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              }
            />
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
      <div className="max-w-3xl mx-auto px-4 sm:px-8 py-16 animate-paper-reveal">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg p-8 sm:p-10 text-center space-y-3">
          <span className="inline-flex items-center px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-medium">
            ATS Resume Tailor
          </span>
          <p className="font-editorial text-2xl font-bold text-[var(--text-primary)]">
            No live roles loaded yet.
          </p>
          <p className="text-sm text-[var(--text-secondary)]">
            Return to Match CV or refresh the live startup feed to pick a role.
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
      toast.success('Single-column plaintext copied to clipboard');
    } catch {
      setCopyStatus('error');
      flashNotice('Clipboard unavailable in this browser context');
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-recessed)] print:min-h-0 print:bg-transparent">
      {/* ================================================================= */}
      {/* CLEAN WHITE TOP HEADER BAR (HIDDEN ON PRINT)                      */}
      {/* ================================================================= */}
      <div className="no-print bg-[var(--bg-surface)] border-b border-[var(--border-subtle)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-5">
          {/* Title Row + Pro Status Pill */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-editorial text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                ATS Resume Tailor
              </h1>
              <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--bg-recessed)] text-[var(--text-secondary)] text-xs font-medium">
                {candidate.name}
              </span>
            </div>

            {isPro ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-fg)] text-xs font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--ok-fg)]" aria-hidden="true" />
                <span>{isCheckoutConfigured() ? 'Pro active' : 'Unlocked · Local & free'}</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={onOpenPricing}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-medium transition-colors cursor-pointer"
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
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  Target role ({jobs.length.toLocaleString('en-US')} live roles)
                </span>
                {activeJob.link && (
                  <a
                    href={activeJob.link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:text-[var(--accent-text)] transition-colors"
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
                  className="w-full text-left px-4 py-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent-text)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-border)] shadow-2xs transition-all flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        {activeJob.company}
                      </span>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg-recessed)] text-[var(--text-secondary)]">
                        {activeJob.remote ? 'Remote' : activeJob.location || 'Onsite'}
                      </span>
                      {activeJob.salary && (
                        <span className="text-xs font-medium text-[var(--ok-fg)] truncate max-w-[180px]">
                          {activeJob.salary}
                        </span>
                      )}
                    </div>
                    <div className="text-sm text-[var(--text-secondary)] truncate mt-0.5">{activeJob.title}</div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="hidden sm:inline-block font-mono-data text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--bg-recessed)] text-[var(--text-secondary)]">
                      Baseline {analysis.beforeScore}%
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[var(--text-muted)] transition-transform ${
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
                    className="absolute left-0 right-0 top-full mt-2 z-50 bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] shadow-xl rounded-lg overflow-hidden"
                  >
                    <div className="p-3 bg-[var(--bg-recessed)] border-b border-[var(--border-subtle)] flex items-center gap-2.5">
                      <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={pickerQuery}
                        onChange={(e) => setPickerQuery(e.target.value)}
                        placeholder="Search by company, title, location, or stack (e.g. LangChain, Go, Remote)..."
                        className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                      />
                      {pickerQuery && (
                        <button
                          type="button"
                          onClick={() => setPickerQuery('')}
                          className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                      {filteredJobOptions.length === 0 ? (
                        <div className="p-5 text-sm text-[var(--text-muted)] text-center">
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
                                  ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                                  : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`text-sm font-semibold truncate ${
                                      isSelected ? 'text-[var(--accent-text)]' : 'text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {job.company}
                                  </span>
                                  <span className="text-xs text-[var(--text-muted)] truncate max-w-[160px]">
                                    {job.remote ? 'Remote' : job.location}
                                  </span>
                                </div>
                                <div className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                                  {job.title}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-xs font-mono-data text-[var(--text-muted)]">
                                  {matchedCount}/{totalSkillCount} skills
                                </span>
                                <span
                                  className={`font-mono-data text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                                    isSelected
                                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                                      : score >= 70
                                        ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)] border-[var(--ok-border)]'
                                        : 'bg-[var(--bg-recessed)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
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
            <div className="lg:col-span-5 bg-[var(--bg-recessed)] border border-[var(--border-subtle)] rounded-lg px-5 py-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-muted)]">ATS match score</span>
                <span
                  className={`font-mono-data text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                    scoreDelta > 0
                      ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)] border-[var(--ok-border)]'
                      : 'bg-[var(--bg-recessed)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                  }`}
                >
                  {scoreDelta > 0 ? `+${scoreDelta} pts` : 'Baseline'}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2.5">
                  <span className="font-mono-data text-2xl text-[var(--text-muted)] tabular-nums">
                    {analysis.beforeScore}%
                  </span>
                  <span className="text-sm text-[var(--text-muted)]" aria-hidden="true">
                    →
                  </span>
                  <span
                    className={`font-mono-data text-3xl sm:text-4xl font-bold tabular-nums ${
                      scoreDelta > 0 ? 'text-[var(--ok-fg)]' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {analysis.afterScore}%
                  </span>
                </div>

                <div className="text-right text-xs text-[var(--text-secondary)] leading-snug">
                  <div className="font-medium text-[var(--text-secondary)]">
                    <span className="font-mono-data">{coveredJdSkills}/{totalJdSkills}</span>{' '}
                    keywords covered
                  </div>
                  <div className="text-[var(--text-muted)]">
                    <span className="font-mono-data">{promotedCount}</span> bullets moved up
                  </div>
                </div>
              </div>

              {/* Segmented Coverage Bar */}
              <div
                className="w-full h-2 bg-[var(--border-subtle)] rounded-full flex overflow-hidden"
                aria-hidden="true"
              >
                <div
                  className="h-full bg-[var(--accent)] transition-all duration-300"
                  style={{ width: `${matchedPct}%` }}
                />
                <div
                  className="h-full bg-[var(--ok-fg)] transition-all duration-300"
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
            <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Confirm missing skills</h2>
                <span className="font-mono-data text-xs font-medium px-2.5 py-0.5 rounded-full bg-[var(--bg-recessed)] text-[var(--text-secondary)]">
                  {analysis.confirmedKeywords.length}/{analysis.confirmableKeywords.length} added
                </span>
              </div>

              <div className="px-5 py-3 bg-[var(--accent-soft)] border-b border-[var(--border-subtle)] flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
                <ShieldCheck className="w-4 h-4 text-[var(--ok-fg)] shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  Confirm <strong className="text-[var(--text-primary)]">only</strong> tools you&apos;ve actually
                  shipped with — zero fabrication. Unconfirmed keywords stay excluded.
                </p>
              </div>

              {/* Already Matched on Resume */}
              {analysis.matchedKeywords.length > 0 && (
                <div className="px-5 py-4 border-b border-[var(--border-subtle)] space-y-2.5">
                  <div className="text-xs font-medium text-[var(--text-muted)]">
                    Already on your resume ({analysis.matchedKeywords.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {analysis.matchedKeywords.map((skill) => (
                      <span
                        key={skill}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--ok-bg)] border border-[var(--ok-border)] text-[var(--ok-fg)] text-xs font-medium"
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
                  <div className="p-4 rounded-xl bg-[var(--ok-bg)] border border-[var(--ok-border)] text-xs text-[var(--ok-fg)] font-medium flex items-center gap-2.5">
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
                      <span className="text-xs font-medium text-[var(--text-muted)]">
                        Missing from your resume ({analysis.confirmableKeywords.length})
                      </span>
                      {analysis.confirmedKeywords.length > 0 && (
                        <button
                          type="button"
                          onClick={handleResetConfirmations}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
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
                                ? 'bg-[var(--ok-bg)] border-[var(--ok-border)] text-[var(--text-primary)]'
                                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-[var(--text-primary)]">
                                  {skill}
                                </span>
                                {marginalPts > 0 && (
                                  <span
                                    className={`font-mono-data text-[11px] font-medium px-2 py-0.5 rounded-full ${
                                      isConfirmed
                                        ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                                        : 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                    }`}
                                  >
                                    +{marginalPts} pts
                                  </span>
                                )}
                              </div>
                              <div
                                className={`text-xs mt-0.5 ${
                                  isConfirmed ? 'text-[var(--ok-fg)]' : 'text-[var(--text-muted)]'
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
                                isConfirmed ? 'bg-[var(--accent)]' : 'bg-[var(--border-subtle)]'
                              }`}
                            >
                              <span
                                className={`inline-block w-5 h-5 rounded-full bg-[var(--bg-surface)] shadow-xs transition-transform ${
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
            <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Bullet order &amp; headline</h2>
                <SlidersHorizontal className="w-4 h-4 text-[var(--text-muted)]" />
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
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      Move most relevant bullets to the top
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {autoRankBullets
                        ? `${promotedCount} of ${analysis.rankedBullets.length} bullets promoted by keyword & impact score`
                        : `Keeping original resume order (${analysis.rankedBullets.length} bullets parsed)`}
                    </div>
                  </div>

                  <span
                    aria-hidden="true"
                    className={`relative inline-flex w-10 h-6 rounded-full transition-colors shrink-0 items-center px-0.5 ${
                      autoRankBullets ? 'bg-[var(--accent)]' : 'bg-[var(--border-subtle)]'
                    }`}
                  >
                    <span
                      className={`inline-block w-5 h-5 rounded-full bg-[var(--bg-surface)] shadow-xs transition-transform ${
                        autoRankBullets ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>

                {/* Editable 1-line Target Headline */}
                <div className="space-y-1.5 pt-3 border-t border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="tailor-target-headline"
                      className="text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Tailored one-line headline
                    </label>
                    {activeCustomHeadline.trim() && (
                      <button
                        type="button"
                        onClick={() => handleHeadlineChange('')}
                        className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--accent-text)] cursor-pointer"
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
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent-text)] focus:ring-2 focus:ring-[var(--accent-border)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors"
                  />
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    Shown directly below your name on the exported PDF. Leave blank to auto-sync
                    with your confirmed skills.
                  </p>
                </div>

                {/* Direct Fact-Locked X-Y-Z Bullet Rewrite Trigger (aligned with #examples Bullet Diff) */}
                <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      Tighten vague phrasing
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      Open the fact-locked X-Y-Z bullet diff workbench.
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setIsBulletRewriteOpen(true)}
                  >
                    <PenLine className="w-3.5 h-3.5" />
                    <span>Tighten bullets (X-Y-Z)</span>
                  </Button>
                </div>
              </div>
            </section>

            {/* Step 3: Export Actions */}
            <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Export resume</h2>
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-[var(--bg-recessed)] text-[var(--text-secondary)]">
                  Single-column ATS
                </span>
              </div>

              <div className="p-5 space-y-3.5">
                {!isPro && (
                  <div className="p-4 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--accent-text)]">
                        Free preview · Interactive diff unlocked
                      </span>
                      <Lock className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      You can preview every skill change and live match score for free. Upgrade to
                      Pro for one-click PDF printing, Markdown download, and plaintext copy.
                    </p>
                    <button
                      type="button"
                      onClick={onOpenPricing}
                      className="w-full px-4 py-2.5 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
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
                  className={`w-full px-5 py-2.5 rounded-md text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    isPro
                      ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)]'
                      : 'bg-[var(--bg-recessed)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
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
                    className="px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span>Download .md</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyPlaintext()}
                    className="px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copyStatus === 'copied' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--ok-fg)]" />
                        <span className="text-[var(--ok-fg)]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                        <span>Copy plaintext</span>
                      </>
                    )}
                  </button>
                </div>

                {exportNotice && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-[var(--ok-bg)] border border-[var(--ok-border)] text-[var(--ok-fg)] text-xs font-medium">
                    {exportNotice}
                  </div>
                )}

                <p className="text-xs text-[var(--text-muted)] leading-relaxed pt-3 border-t border-[var(--border-subtle)]">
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
            <div className="no-print bg-[var(--bg-surface)] border border-[var(--border-subtle)] border-b-0 rounded-t-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Resume preview mode"
                className="inline-flex bg-[var(--bg-recessed)] p-1 rounded-full border border-[var(--border-subtle)]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewMode === 'redline'}
                  onClick={() => setPreviewMode('redline')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                    previewMode === 'redline'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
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
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Clean PDF preview
                </button>
              </div>

              <div className="text-xs text-[var(--text-muted)] flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-[var(--text-muted)]" />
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
              <div className="no-print bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-b-lg p-6 sm:p-8 space-y-6">
                {/* Preview Header */}
                <div className="pb-5 border-b border-[var(--border-subtle)] flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-medium">
                      Tailored for {activeJob.company}
                    </span>
                    <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-[var(--text-primary)] leading-tight">
                      {candidate.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-[var(--text-secondary)]">{resolvedHeadline}</p>
                      {activeCustomHeadline.trim() && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--ok-bg)] text-[var(--ok-fg)] border border-[var(--ok-border)]">
                          Custom headline
                        </span>
                      )}
                    </div>
                    {contactParts.length > 0 && (
                      <p className="text-xs text-[var(--text-muted)]">{contactParts.join(' · ')}</p>
                    )}
                  </div>

                  <div className="border border-[var(--border-subtle)] bg-[var(--bg-recessed)] rounded-xl px-4 py-2.5 text-right shrink-0">
                    <div className="text-[11px] font-medium text-[var(--text-muted)]">Match score</div>
                    <div className="font-mono-data text-sm font-bold text-[var(--text-primary)] mt-0.5">
                      {analysis.beforeScore}% →{' '}
                      <span className={scoreDelta > 0 ? 'text-[var(--ok-fg)]' : 'text-[var(--text-primary)]'}>
                        {analysis.afterScore}%
                      </span>
                    </div>
                  </div>
                </div>

                {/* Tailored Summary Block */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">Summary</span>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--ok-bg)] text-[var(--ok-fg)] border border-[var(--ok-border)]">
                      Fact-checked
                    </span>
                  </div>
                  <div className="p-4 bg-[var(--bg-recessed)] border border-[var(--border-subtle)] rounded-xl text-sm leading-relaxed text-[var(--text-secondary)]">
                    {renderHighlightedText(analysis.tailoredSummary, alignedKeywords)}
                  </div>
                </div>

                {/* Technical Skills Matrix */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">Technical skills</span>
                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-[var(--ok-fg)] font-medium">+ Confirmed addition</span>
                      <span className="text-[var(--warn-fg)] font-medium">Excluded gap</span>
                    </div>
                  </div>

                  <div className="p-4 bg-[var(--bg-recessed)] border border-[var(--border-subtle)] rounded-xl space-y-3.5">
                    <div className="flex flex-wrap gap-1.5">
                      {analysis.matchedKeywords.map((skill) => (
                        <span
                          key={`m-${skill}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-medium"
                        >
                          <Check className="w-3 h-3 text-[var(--ok-fg)]" />
                          <span>{skill}</span>
                        </span>
                      ))}

                      {analysis.confirmedKeywords.map((skill) => (
                        <span
                          key={`c-${skill}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--ok-bg)] border border-[var(--ok-border)] text-[var(--ok-fg)] text-xs font-semibold"
                        >
                          <span>+ {skill}</span>
                        </span>
                      ))}

                      {remainingVerifiedSkills.map((skill) => (
                        <span
                          key={`r-${skill}`}
                          className="inline-flex items-center px-2.5 py-1 rounded-full bg-[var(--bg-recessed)] text-[var(--text-secondary)] text-xs"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>

                    {analysis.stillMissingKeywords.length > 0 && (
                      <div className="pt-3 border-t border-dashed border-[var(--border-subtle)] space-y-2">
                        <div className="text-xs font-medium text-[var(--warn-fg)]">
                          Not yet on your resume · excluded from export (
                          {analysis.stillMissingKeywords.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {analysis.stillMissingKeywords.map((skill) => (
                            <span
                              key={`miss-${skill}`}
                              className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-fg)] text-xs"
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
                    <span className="text-xs font-semibold text-[var(--text-primary)]">Experience timeline</span>
                    <div className="p-4 bg-[var(--bg-recessed)] border border-[var(--border-subtle)] rounded-xl space-y-1.5">
                      {roleTimeline.map((role) => (
                        <div
                          key={role}
                          className="text-xs text-[var(--text-secondary)] flex items-center gap-2.5"
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0"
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
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Experience bullets ·{' '}
                      <span className="font-normal text-[var(--text-muted)]">
                        {autoRankBullets ? 'Most relevant first' : 'Original resume order'}
                      </span>
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setIsBulletRewriteOpen(true)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
                      >
                        <PenLine className="w-3 h-3" />
                        <span>Tighten (X-Y-Z)</span>
                      </button>
                      <span className="text-xs font-mono-data text-[var(--text-muted)]">
                        {analysis.rankedBullets.length} lines
                      </span>
                    </div>
                  </div>

                  {analysis.rankedBullets.length === 0 ? (
                    <div className="p-4 bg-[var(--bg-recessed)] border border-[var(--border-subtle)] rounded-xl text-xs text-[var(--text-muted)] leading-relaxed">
                      No bullet lines were extracted from this resume text. Add standard dash (`-`)
                      or bulleted experience lines in Match CV to enable per-bullet ranking.
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden bg-[var(--bg-surface)]">
                      {analysis.rankedBullets.map((bullet, idx) => (
                        <div
                          key={`${idx}-${bullet.original.slice(0, 28)}`}
                          className={`p-4 flex gap-3.5 ${
                            bullet.promoted ? 'bg-[var(--accent-soft)]' : 'bg-[var(--bg-surface)]'
                          }`}
                        >
                          {/* Line Index */}
                          <div className="font-mono-data text-xs font-medium text-[var(--text-muted)] pt-0.5 shrink-0 w-6 text-right select-none">
                            {String(idx + 1).padStart(2, '0')}
                          </div>

                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {bullet.promoted && (
                                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[var(--ok-bg)] border border-[var(--ok-border)] text-[var(--ok-fg)] text-[11px] font-medium">
                                  <ArrowUp className="w-3 h-3" />
                                  <span>Promoted</span>
                                </span>
                              )}

                              <span className="font-mono-data text-[11px] px-2 py-0.5 rounded-full bg-[var(--bg-recessed)] text-[var(--text-secondary)]">
                                Relevance {bullet.relevanceScore}
                              </span>

                              {bullet.matchedKeywords.map((kw) => (
                                <span
                                  key={`${idx}-${kw}`}
                                  className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]"
                                >
                                  {kw}
                                </span>
                              ))}
                            </div>

                            <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                              {renderHighlightedText(bullet.text, bullet.matchedKeywords)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Preview Footer Actions */}
                <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('clean')}
                    className="px-4 py-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-medium transition-colors cursor-pointer"
                  >
                    Inspect clean PDF preview →
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className="px-4 py-2 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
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
              className={`print-only-sheet bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-b-lg p-7 sm:p-10 space-y-5 ${
                previewMode === 'clean' ? 'block' : 'hidden print:block'
              }`}
            >
              {/* Single-Column Candidate Masthead (uses <div>, NOT <header>, so @media print preserves it) */}
              <div className="pb-4 border-b border-[var(--border-default)] space-y-1">
                <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[var(--text-primary)] leading-tight">
                  {candidate.name}
                </h1>
                <div className="text-sm font-medium text-[var(--text-secondary)]">{resolvedHeadline}</div>
                {contactParts.length > 0 && (
                  <div className="font-mono-data text-xs text-[var(--text-muted)] pt-0.5">
                    {contactParts.join('  |  ')}
                  </div>
                )}
              </div>

              {/* Summary */}
              <section className="space-y-1.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-1">
                  Summary
                </h2>
                <p className="text-[13px] leading-[1.6] text-[var(--text-primary)]">
                  {analysis.tailoredSummary}
                </p>
              </section>

              {/* Technical Skills */}
              <section className="space-y-1.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-1">
                  Technical Skills
                </h2>
                <div className="space-y-1 text-[13px] leading-[1.55] text-[var(--text-primary)]">
                  {alignedKeywords.length > 0 && (
                    <p>
                      <strong className="font-semibold text-[var(--text-primary)]">Role-Aligned Stack:</strong>{' '}
                      {alignedKeywords.join(', ')}
                    </p>
                  )}
                  {remainingVerifiedSkills.length > 0 && (
                    <p>
                      <strong className="font-semibold text-[var(--text-primary)]">
                        {alignedKeywords.length > 0
                          ? 'Additional Resume Skills:'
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
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-1">
                    Experience Timeline
                  </h2>
                  <ul className="space-y-1 text-[13px] font-medium text-[var(--text-primary)]">
                    {roleTimeline.map((role) => (
                      <li key={role}>{role}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Selected Experience & Impact */}
              <section className="space-y-1.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-1">
                  Selected Experience &amp; Impact
                </h2>
                {analysis.rankedBullets.length > 0 ? (
                  <ul className="list-disc pl-5 space-y-1.5 text-[13px] leading-[1.55] text-[var(--text-primary)]">
                    {analysis.rankedBullets.map((bullet, idx) => (
                      <li key={`clean-${idx}-${bullet.original.slice(0, 24)}`}>{bullet.text}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] leading-[1.55] text-[var(--text-muted)]">
                    Add bulleted project or role accomplishments to your resume to populate this
                    section.
                  </p>
                )}
              </section>

              {/* Education (when detected on CV) */}
              {educationLines.length > 0 && (
                <section className="space-y-1.5">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-1">
                    Education
                  </h2>
                  <ul className="space-y-1 text-[13px] leading-[1.5] text-[var(--text-primary)]">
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

      {isBulletRewriteOpen && (
        <BulletRewriteModal
          isOpen={isBulletRewriteOpen}
          onClose={() => setIsBulletRewriteOpen(false)}
          candidate={candidate}
          topMissingSkill={analysis.stillMissingKeywords[0]}
        />
      )}
    </div>
  );
};
