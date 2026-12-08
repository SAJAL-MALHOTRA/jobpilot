import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { CandidateResume, FeedStats, JobMatchResult, RealJob, RealityCheckReport } from '../types';
import { extractTextFromFile } from '../lib/pdfParser';
import { ALL_CANONICAL_SKILLS, buildCandidateResume } from '../lib/resumeDetector';
import { generateRealityCheck, SAMPLE_RESUMES } from '../lib/realityCheck';
import { downloadShareCard, renderShareCardBlob } from '../lib/shareCardCanvas';
import { trackEvent } from '../lib/analytics';
import { createShareLink } from '../lib/platformClient';
import { EASE_EXPO } from '../lib/motionTokens';
import { BulletRewriteModal } from './BulletRewriteModal';
import { SignalGauge } from './SignalGauge';
import { MatchBreakdown } from './MatchBreakdown';
import {
  Upload,
  Lock,
  ArrowRight,
  Download,
  Copy,
  Check,
  CheckCircle2,
  AlertCircle,
  Plus,
  X,
  FileText,
  Share2,
  Link2,
  PenLine,
  SlidersHorizontal,
  BookOpen,
  Scale,
  Bookmark,
  Trash2,
  Terminal,
} from 'lucide-react';

interface RealityCheckViewProps {
  candidate: CandidateResume | null;
  report: RealityCheckReport | null;
  jobs: RealJob[];
  totalJobs: number;
  feedStats?: FeedStats;
  fetchedAt: string;
  savedIds?: Set<string>;
  onToggleSave?: (jobId: string) => void;
  onSetCandidate: (resume: CandidateResume | null) => void;
  onAddSkill: (skill: string) => void;
  onRemoveSkill: (skill: string) => void;
  onGoToFeed: () => void;
  onOpenPrivacy: () => void;
  onInspectMatch: (match: JobMatchResult) => void;
  onInspectRawJob?: (job: RealJob) => void;
  onOpenTailorForJob: (jobId: string) => void;
  onOpenPrepForJob: (jobId: string) => void;
  onOpenOfferLab: () => void;
}

function getShortSource(source: string, sourceType?: 'hn' | 'ats'): string {
  if (sourceType === 'ats') return source.replace(' ATS', '');
  return 'HN Direct';
}

function formatPostedAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs)) return 'recent';
  const days = Math.floor(diffMs / 86_400_000);
  if (days <= 0) return 'posted today';
  if (days === 1) return 'posted 1d ago';
  if (days < 30) return `posted ${days}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export const RealityCheckView: React.FC<RealityCheckViewProps> = ({
  candidate,
  report,
  jobs,
  totalJobs,
  feedStats,
  fetchedAt,
  savedIds,
  onToggleSave,
  onSetCandidate,
  onAddSkill,
  onRemoveSkill,
  onGoToFeed,
  onOpenPrivacy,
  onInspectMatch,
  onInspectRawJob,
  onOpenTailorForJob,
  onOpenPrepForJob,
  onOpenOfferLab,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isScannedNotice, setIsScannedNotice] = useState(false);
  const [entryMode, setEntryMode] = useState<'upload' | 'paste'>('upload');
  const [pasteText, setPasteText] = useState('');
  const [isSkillEditorOpen, setIsSkillEditorOpen] = useState(false);
  const [skillInput, setSkillInput] = useState('');
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [verdictVote, setVerdictVote] = useState<'spot_on' | 'off' | null>(null);
  const [verdictNote, setVerdictNote] = useState('');
  const [feedbackSaved, setFeedbackSaved] = useState(false);
  const [isBulletLabOpen, setIsBulletLabOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pasteTextareaRef = useRef<HTMLTextAreaElement>(null);
  const exportSectionRef = useRef<HTMLElement>(null);

  const formattedUpdated = fetchedAt
    ? new Date(fetchedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : '';

  // Real live result specimen computed directly from the live feed & first sample resume
  const heroSpecimen = useMemo(() => {
    if (candidate || jobs.length === 0) return null;
    const sample = SAMPLE_RESUMES[0];
    const parsed = buildCandidateResume(sample.text, `Sample: ${sample.label}`);
    const rep = generateRealityCheck(parsed, jobs);
    const passed = rep.signalAudit.filter((s) => s.passed).length;
    const reach = Math.min(100, Math.round(((rep.strongFitCount * 2 + rep.goodFitCount) / 80) * 100));
    const proof = Math.round((passed / rep.signalAudit.length) * 100);
    const stack = Math.min(100, Math.round((parsed.skills.length / 10) * 100));
    const access = Math.min(100, Math.round((rep.directEmailFitCount / 20) * 100));
    const score = Math.round(reach * 0.4 + proof * 0.3 + stack * 0.2 + access * 0.1);
    return { sample, parsed, rep, score };
  }, [candidate, jobs]);

  // Live strip of actual recent roles that have real stack tags
  const liveTickerJobs = useMemo(() => {
    if (jobs.length === 0) return [];
    const withSkills = jobs.filter((j) => (j.skills?.length ?? 0) >= 2);
    const seen = new Set<string>();
    const picked: RealJob[] = [];
    for (const job of withSkills) {
      const k = job.company.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      picked.push(job);
      if (picked.length >= 16) break;
    }
    return picked;
  }, [jobs]);

  const openPasteRecovery = () => {
    setEntryMode('paste');
    requestAnimationFrame(() => pasteTextareaRef.current?.focus());
  };

  const handleFile = async (file: File) => {
    setParseError(null);
    setIsScannedNotice(false);
    setIsParsing(true);
    try {
      const result = await extractTextFromFile(file);
      if (result.isLikelyScanned) {
        setIsScannedNotice(true);
        setParseError(
          'This PDF looks like a scanned image without selectable text. Paste your resume text below to run the match immediately.',
        );
        openPasteRecovery();
        return;
      }
      const parsed = buildCandidateResume(result.text, file.name);
      trackEvent('resume_uploaded', { method: 'file', skills: parsed.skills.length });
      trackEvent('report_viewed', { skills: parsed.skills.length });
      onSetCandidate(parsed);
    } catch (err) {
      setParseError(
        err instanceof Error
          ? err.message
          : 'Could not read that file. Switch to Paste text to analyze your resume.',
      );
      openPasteRecovery();
    } finally {
      setIsParsing(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const handleAnalyzePaste = () => {
    const trimmed = pasteText.trim();
    if (trimmed.length < 30) {
      setParseError('Paste at least a few lines of experience, projects, or skills to match.');
      return;
    }
    setParseError(null);
    setIsScannedNotice(false);
    const parsed = buildCandidateResume(trimmed, 'Pasted resume');
    trackEvent('resume_uploaded', { method: 'paste', skills: parsed.skills.length });
    trackEvent('report_viewed', { skills: parsed.skills.length });
    onSetCandidate(parsed);
    setEntryMode('upload');
  };

  const handleDownloadPng = async () => {
    if (!report || !candidate) return;
    try {
      await downloadShareCard(report, candidate);
      trackEvent('card_exported', { format: 'png_download' });
      setShareFeedback('Report card PNG downloaded');
      setTimeout(() => setShareFeedback(null), 2600);
    } catch {
      setShareFeedback('Could not export image in this browser');
      setTimeout(() => setShareFeedback(null), 2600);
    }
  };

  const handleCopyImage = async () => {
    if (!report || !candidate) return;
    try {
      const blob = await renderShareCardBlob(report, candidate);
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        trackEvent('card_exported', { format: 'png_clipboard' });
        setShareFeedback('Card image copied to clipboard');
      } else {
        await downloadShareCard(report, candidate);
        trackEvent('card_exported', { format: 'png_fallback' });
        setShareFeedback('Image downloaded');
      }
    } catch {
      await downloadShareCard(report, candidate);
      setShareFeedback('Image downloaded');
    }
    setTimeout(() => setShareFeedback(null), 3000);
  };

  const handleCopyPostText = async () => {
    if (!report) return;
    const text = `${report.shareOneLiner}\n\nChecked privately against ${report.totalJobsScanned} live startup jobs (PDF never leaves the browser): https://sajal-malhotra.github.io/jobpilot/?ref=card`;
    await navigator.clipboard.writeText(text);
    trackEvent('card_exported', { format: 'caption_copy' });
    setShareFeedback('Post caption copied');
    setTimeout(() => setShareFeedback(null), 2600);
  };

  const handleCopyShareLink = async () => {
    if (!report || !candidate) return;
    const res = await createShareLink(report, candidate);
    await navigator.clipboard.writeText(res.url);
    trackEvent('card_exported', { format: `share_link_${res.mode}` });
    setShareFeedback(res.mode === 'remote' ? 'Share link copied' : 'Anonymized share link copied');
    setTimeout(() => setShareFeedback(null), 2800);
  };

  const availableSuggestions = candidate
    ? ALL_CANONICAL_SKILLS.filter(
        (s) =>
          !candidate.skills.includes(s) &&
          (!skillInput.trim() || s.toLowerCase().includes(skillInput.trim().toLowerCase())),
      ).slice(0, 6)
    : [];

  // =========================================================================
  // STATE A: SPEC-SHEET / TERMINAL FIRST VISIT
  // Dominant Drop Zone + Live Real Result Card + Live Real Roles Strip
  // =========================================================================
  if (!candidate || !report) {
    const formattedJobs = totalJobs.toLocaleString();
    const boardsCount = feedStats?.atsBoardsActive ?? 160;

    return (
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8 pt-9 pb-16 sm:pt-14 sm:pb-20 space-y-10 animate-paper-reveal">
        {/* Specific, Blunt Headline Header (Zero Blue Headline Words, Zero Gradients) */}
        <section className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-3 max-w-3xl">
              <h1 className="font-editorial text-[clamp(34px,4.5vw,56px)] font-bold text-[var(--ink-primary)] leading-[1.04] tracking-[-0.035em]">
                Match your resume to live startup roles.
              </h1>
              <p className="text-[15.5px] sm:text-[17px] text-[var(--ink-secondary)] leading-[1.55]">
                <span className="font-mono-data font-medium text-[var(--ink-primary)]">{formattedJobs}</span> roles,{' '}
                <span className="font-mono-data font-medium text-[var(--ink-primary)]">{boardsCount}</span> boards, none
                from recruiters. No signup. Your PDF never uploads.
              </p>
            </div>

            <div className="hidden lg:flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={onGoToFeed}
                className="min-h-[42px] px-4 py-2 rounded-md border border-[var(--rule-strong)] bg-[var(--bg-surface)] hover:border-[var(--ink-primary)] text-[var(--ink-primary)] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <span className="tabular-nums">Browse {formattedJobs} jobs</span>
                <ArrowRight className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Verifiable Privacy Proof + Single Feed Freshness Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--rule-hairline)] text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[var(--ink-secondary)]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ok-ink)]">
                <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Parsed locally via pdfjs-dist Web Worker</span>
              </span>
              <span className="hidden sm:inline text-[var(--rule-strong)]" aria-hidden="true">|</span>
              <button
                type="button"
                onClick={onOpenPrivacy}
                className="font-mono-data text-[11.5px] text-[var(--cobalt-ink)] hover:underline underline-offset-4 inline-flex items-center gap-1"
              >
                <Terminal className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Verify 0 uploads in DevTools → Network</span>
              </button>
            </div>

            {formattedUpdated && (
              <span className="font-mono-data text-[11.5px] text-[var(--ink-muted)] whitespace-nowrap">
                Synced {formattedUpdated}
              </span>
            )}
          </div>
        </section>

        {/* HERO STAGE: DOMINANT DROP ZONE (7 COLS) + LIVE REAL RESULT SPECIMEN CARD (5 COLS) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* LEFT 7 COLS: DOMINANT DROP ZONE (No duplicate button above it) */}
          <div className="lg:col-span-7 card-clean flex flex-col justify-between overflow-hidden">
            {/* Spec-sheet tab bar */}
            <div className="px-4 sm:px-5 pt-3.5 border-b border-[var(--rule-hairline)] flex items-center justify-between gap-3 bg-[var(--bg-recessed)]">
              <div className="flex items-center gap-4 sm:gap-5" role="tablist" aria-label="Resume input method">
                <button
                  type="button"
                  role="tab"
                  aria-selected={entryMode === 'upload'}
                  onClick={() => setEntryMode('upload')}
                  className={`pb-3 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors ${
                    entryMode === 'upload'
                      ? 'border-[var(--cobalt)] text-[var(--ink-primary)]'
                      : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  Drop or choose PDF
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={entryMode === 'paste'}
                  onClick={() => openPasteRecovery()}
                  className={`pb-3 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors ${
                    entryMode === 'paste'
                      ? 'border-[var(--cobalt)] text-[var(--ink-primary)]'
                      : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  Paste plain text
                </button>
              </div>
              <span className="hidden sm:inline pb-3 font-mono-data text-[11px] text-[var(--ink-muted)] whitespace-nowrap">
                .pdf · .txt · .md
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,application/pdf,text/plain"
              onChange={handleFileInputChange}
              className="hidden"
            />

            <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-5">
              {entryMode === 'upload' ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`relative flex-1 min-h-[245px] sm:min-h-[275px] rounded-md border border-dashed p-6 sm:p-10 flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
                    isDragging
                      ? 'border-[var(--cobalt)] bg-[var(--cobalt-soft)] dropzone-drag-active'
                      : 'border-[var(--rule-strong)] bg-[var(--bg-recessed)] hover:border-[var(--cobalt)]'
                  }`}
                >
                  {/* Precision hairline corner ticks (light up in cobalt on drag-over) */}
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-2.5 left-2.5 w-3 h-3 border-t-2 border-l-2 transition-colors ${
                      isDragging ? 'border-[var(--cobalt)]' : 'border-[var(--rule-strong)]'
                    }`}
                  />
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-2.5 right-2.5 w-3 h-3 border-t-2 border-r-2 transition-colors ${
                      isDragging ? 'border-[var(--cobalt)]' : 'border-[var(--rule-strong)]'
                    }`}
                  />
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute bottom-2.5 left-2.5 w-3 h-3 border-b-2 border-l-2 transition-colors ${
                      isDragging ? 'border-[var(--cobalt)]' : 'border-[var(--rule-strong)]'
                    }`}
                  />
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute bottom-2.5 right-2.5 w-3 h-3 border-b-2 border-r-2 transition-colors ${
                      isDragging ? 'border-[var(--cobalt)]' : 'border-[var(--rule-strong)]'
                    }`}
                  />

                  <div className="space-y-4 max-w-sm">
                    <div className="space-y-1.5">
                      <p className="font-editorial text-lg sm:text-xl font-bold text-[var(--ink-primary)]">
                        {isParsing
                          ? 'Extracting text locally…'
                          : isDragging
                            ? 'Release to match resume'
                            : 'Drop your resume file here'}
                      </p>
                      <p className="text-xs text-[var(--ink-secondary)]">
                        Scores all <span className="font-mono-data">{formattedJobs}</span> openings in under 50 ms inside your tab.
                      </p>
                    </div>

                    <div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          fileInputRef.current?.click();
                        }}
                        disabled={isParsing}
                        className="min-h-[44px] px-5 py-2.5 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        <Upload className="w-4 h-4" aria-hidden="true" />
                        <span>{isParsing ? 'Reading resume…' : 'Choose resume'}</span>
                      </button>
                    </div>

                    <div
                      className="pt-1 flex flex-col sm:flex-row flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openPasteRecovery()}
                        className="text-[var(--cobalt-ink)] hover:underline underline-offset-4 font-medium"
                      >
                        Paste resume text instead
                      </button>
                      <span className="hidden sm:inline text-[var(--rule-strong)]" aria-hidden="true">·</span>
                      <span className="text-[var(--ink-muted)]">Scanned PDF? Paste text works</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-2 flex-1 flex flex-col">
                    <label htmlFor="resume-paste-input" className="text-xs font-medium text-[var(--ink-primary)]">
                      Paste plain resume text
                    </label>
                    <textarea
                      id="resume-paste-input"
                      ref={pasteTextareaRef}
                      rows={8}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder="Paste experience bullets, projects, and technical stack…"
                      className="flex-1 w-full px-3.5 py-2.5 rounded-md bg-[var(--bg-recessed)] border border-[var(--rule-strong)] focus:bg-[var(--bg-surface)] focus:border-[var(--cobalt)] text-sm text-[var(--ink-primary)] placeholder-[var(--ink-muted)] outline-none resize-y leading-relaxed transition-colors"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="font-mono-data text-xs text-[var(--ink-muted)]">
                      {pasteText.trim()
                        ? `${pasteText.trim().split(/\s+/).length} words`
                        : 'Works cleanly for scanned PDFs'}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[40px] px-3 py-2 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-xs font-medium text-[var(--ink-secondary)] transition-colors"
                      >
                        Choose file
                      </button>
                      <button
                        type="button"
                        onClick={handleAnalyzePaste}
                        className="min-h-[40px] px-4 py-2 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <span>Analyze text</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {parseError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-md bg-[var(--warn-bg)] border border-[var(--warn-border)] text-xs text-[var(--warn-ink)] flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--warn-icon)]" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="leading-relaxed">{parseError}</p>
                    {isScannedNotice && entryMode !== 'paste' && (
                      <button
                        type="button"
                        onClick={openPasteRecovery}
                        className="font-semibold underline underline-offset-2"
                      >
                        Open paste box
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Clearly labeled sample resumes + mobile Browse jobs shortcut */}
              <div className="pt-4 border-t border-[var(--rule-hairline)] space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono-data text-[10.5px] uppercase tracking-[0.06em] text-[var(--ink-muted)] mr-1">
                    Sample CV:
                  </span>
                  {SAMPLE_RESUMES.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => {
                        const parsed = buildCandidateResume(sample.text, `Sample: ${sample.label}`);
                        trackEvent('resume_uploaded', { method: 'sample', sampleId: sample.id });
                        trackEvent('report_viewed', { skills: parsed.skills.length });
                        onSetCandidate(parsed);
                      }}
                      className="min-h-[34px] px-2.5 py-1 rounded border border-[var(--rule-hairline)] bg-[var(--bg-recessed)] hover:bg-[var(--bg-surface)] hover:border-[var(--cobalt)] hover:text-[var(--cobalt-ink)] font-mono-data text-[11.5px] font-medium text-[var(--ink-primary)] transition-colors"
                    >
                      Sample: {sample.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={onGoToFeed}
                  className="lg:hidden w-full min-h-[42px] px-4 py-2 rounded-md border border-[var(--rule-strong)] bg-[var(--bg-surface)] hover:border-[var(--ink-primary)] text-[var(--ink-primary)] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span className="tabular-nums">Browse {formattedJobs} jobs</span>
                  <ArrowRight className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT 5 COLS: REAL LIVE RESULT CARD COMPUTED FROM LIVE jobs.json */}
          {heroSpecimen && (
            <aside
              aria-label="Live sample match result"
              className="lg:col-span-5 card-clean flex flex-col justify-between overflow-hidden"
            >
              <div>
                <div className="px-5 py-3.5 border-b border-[var(--rule-hairline)] bg-[var(--bg-recessed)] flex items-center justify-between gap-2">
                  <span className="font-mono-data text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)] truncate">
                    Real output · {heroSpecimen.sample.label}
                  </span>
                  <span className="font-mono-data text-[10.5px] text-[var(--cobalt-ink)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--cobalt)]" aria-hidden="true" />
                    <span>Live data</span>
                  </span>
                </div>

                {/* Score & Real Counts */}
                <div className="p-5 border-b border-[var(--rule-hairline)] flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="font-mono-data text-[10.5px] uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                      Readiness score
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono-data text-3xl font-bold text-[var(--ink-primary)] leading-none">
                        {heroSpecimen.score}
                      </span>
                      <span className="font-mono-data text-xs text-[var(--ink-muted)]">/ 100</span>
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-4 text-right">
                    <div>
                      <dt className="font-mono-data text-[10.5px] uppercase text-[var(--ink-muted)]">Strong</dt>
                      <dd className="font-mono-data text-lg font-bold text-[var(--ok-ink)] leading-tight">
                        {heroSpecimen.rep.strongFitCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono-data text-[10.5px] uppercase text-[var(--ink-muted)]">Good</dt>
                      <dd className="font-mono-data text-lg font-bold text-[var(--cobalt-ink)] leading-tight">
                        {heroSpecimen.rep.goodFitCount}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Real Top 3 Missing Skills with Live Demand Counts */}
                <div className="p-5 space-y-3 border-b border-[var(--rule-hairline)]">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-data text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                      Top 3 missing skills (live demand)
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {heroSpecimen.rep.topMissingSkills.map((gap, idx) => (
                      <div key={gap.skill} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="font-mono-data font-semibold text-[var(--ink-primary)]">
                            {gap.skill}
                          </span>
                          <span className="font-mono-data text-[11px] text-[var(--ink-secondary)]">
                            {gap.demandPct}% · {gap.demandCount.toLocaleString()} roles
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-sm bg-[var(--ring-track)] overflow-hidden">
                          <div
                            className="h-full rounded-sm"
                            style={{
                              width: `${Math.max(8, Math.min(100, gap.demandPct))}%`,
                              backgroundColor: idx === 0 ? 'var(--cobalt)' : 'var(--ink-muted)',
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Real #1 Match Preview */}
                {heroSpecimen.rep.matches[0] && (
                  <div className="px-5 py-3.5 space-y-1.5 bg-[var(--bg-recessed)]/50">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--ink-primary)] truncate">
                        {heroSpecimen.rep.matches[0].job.company} · {heroSpecimen.rep.matches[0].job.title}
                      </span>
                      <span className="font-mono-data text-[11px] font-semibold text-[var(--ok-ink)] shrink-0">
                        {heroSpecimen.rep.matches[0].score}%
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {heroSpecimen.rep.matches[0].matchedSkills.slice(0, 4).map((sk) => (
                        <span
                          key={sk}
                          className="font-mono-data px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--ok-border)] text-[var(--ok-ink)] text-[10.5px]"
                        >
                          {sk}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="px-5 py-3.5 border-t border-[var(--rule-hairline)] bg-[var(--bg-surface)]">
                <button
                  type="button"
                  onClick={() => {
                    trackEvent('resume_uploaded', { method: 'sample', sampleId: heroSpecimen.sample.id });
                    trackEvent('report_viewed', { skills: heroSpecimen.parsed.skills.length });
                    onSetCandidate(heroSpecimen.parsed);
                  }}
                  className="w-full min-h-[38px] px-3 py-2 rounded-md border border-[var(--rule-strong)] hover:border-[var(--cobalt)] hover:text-[var(--cobalt-ink)] text-xs font-semibold text-[var(--ink-primary)] inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span>Inspect full sample match report</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </aside>
          )}
        </section>

        {/* LIVE REAL-DATA STRIP OF ACTUAL ROLES FROM THE FEED */}
        {liveTickerJobs.length > 0 && (
          <section aria-label="Live roles from the feed" className="card-clean overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--rule-hairline)] bg-[var(--bg-recessed)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--cobalt)]" aria-hidden="true" />
                <span className="font-mono-data text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-primary)]">
                  Live feed snapshot
                </span>
                <span className="text-[var(--ink-muted)] hidden sm:inline">
                  — actual openings synced from company ATS boards &amp; HN
                </span>
              </div>
              <button
                type="button"
                onClick={onGoToFeed}
                className="font-mono-data text-[11px] font-semibold text-[var(--cobalt-ink)] hover:underline inline-flex items-center gap-1"
              >
                <span>All {formattedJobs}</span>
                <ArrowRight className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>

            <div className="spec-role-viewport overflow-hidden">
              <div className="spec-role-track divide-x divide-[var(--rule-hairline)]">
                {[...liveTickerJobs, ...liveTickerJobs].map((job, idx) => (
                  <button
                    key={`${job.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      if (onInspectRawJob) onInspectRawJob(job);
                      else onGoToFeed();
                    }}
                    className="w-[310px] shrink-0 text-left px-4 py-3 bg-[var(--bg-surface)] hover:bg-[var(--bg-recessed)] transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[var(--ink-primary)] truncate">{job.company}</span>
                      <span className="font-mono-data text-[var(--ink-muted)] shrink-0">
                        {formatPostedAgo(job.postedAt)}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-[var(--ink-secondary)] truncate">
                      {job.title}
                    </div>
                    <div className="flex items-center gap-1.5 pt-0.5 overflow-hidden">
                      {(job.skills ?? []).slice(0, 3).map((sk) => (
                        <span
                          key={sk}
                          className="font-mono-data px-1.5 py-0.5 rounded bg-[var(--bg-recessed)] border border-[var(--rule-hairline)] text-[10.5px] text-[var(--ink-secondary)] whitespace-nowrap"
                        >
                          {sk}
                        </span>
                      ))}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}
      </div>
    );
  }

  // =========================================================================
  // STATE B: SPEC-SHEET / TERMINAL MATCH REPORT
  // Leads with best real jobs & why they fit; animates skill chips & gauge.
  // =========================================================================
  const topPreviewMatches = report.matches.slice(0, 6);
  const topMatchId = topPreviewMatches[0]?.job.id ?? '';
  const passedSignals = report.signalAudit.filter((s) => s.passed).length;

  const reachScore = Math.min(100, Math.round(((report.strongFitCount * 2 + report.goodFitCount) / 80) * 100));
  const proofScore = Math.round((passedSignals / report.signalAudit.length) * 100);
  const stackScore = Math.min(100, Math.round((candidate.skills.length / 10) * 100));
  const accessScore = Math.min(100, Math.round((report.directEmailFitCount / 20) * 100));
  const compositeReadiness = Math.round(reachScore * 0.4 + proofScore * 0.3 + stackScore * 0.2 + accessScore * 0.1);
  const dialLabel =
    compositeReadiness >= 75 ? 'Strong standing' : compositeReadiness >= 50 ? 'Competitive' : 'Room to grow';

  const viableCount = report.strongFitCount + report.goodFitCount;

  return (
    <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-10 animate-paper-reveal">
      {/* Compact Editorial Report Header */}
      <section className="pb-6 border-b border-[var(--rule-hairline)] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-data text-[11.5px] text-[var(--ink-muted)]">
              <button
                type="button"
                onClick={onOpenPrivacy}
                className="inline-flex items-center gap-1.5 text-[var(--ok-ink)] hover:underline font-medium"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Local parse</span>
              </button>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--ink-primary)] font-medium">{candidate.sourceLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{candidate.roles[0]}</span>
              {candidate.yearsOfExperience !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>~{candidate.yearsOfExperience}y</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{candidate.skills.length} skills</span>
            </div>

            <h1 className="font-editorial text-2xl sm:text-4xl font-bold text-[var(--ink-primary)] leading-[1.12]">
              {report.verdictHeadline}
            </h1>
            <p className="text-sm sm:text-[15px] text-[var(--ink-secondary)] leading-relaxed">
              {report.verdictSubline}
            </p>
          </div>

          {/* Primary Action */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onGoToFeed}
              className="min-h-[42px] px-4 py-2 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <span className="tabular-nums">
                Browse {viableCount > 0 ? `${viableCount} matching jobs` : `all ${report.totalJobsScanned.toLocaleString()} jobs`}
              </span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Animated Detected Skills Fill-In Strip (value-showing motion on drop) */}
        {candidate.skills.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono-data text-[10.5px] uppercase tracking-[0.06em] text-[var(--ink-muted)] mr-1">
              Detected stack:
            </span>
            {candidate.skills.map((skill, idx) => (
              <motion.span
                key={skill}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: Math.min(0.28, idx * 0.025), ease: EASE_EXPO }}
                className="font-mono-data inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--rule-hairline)] text-[11.5px] font-medium text-[var(--ink-primary)]"
              >
                <span>{skill}</span>
                {isSkillEditorOpen && (
                  <button
                    type="button"
                    onClick={() => onRemoveSkill(skill)}
                    className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    aria-label={`Remove ${skill}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </motion.span>
            ))}
          </div>
        )}

        {/* Discoverable Secondary Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsSkillEditorOpen((v) => !v)}
              aria-expanded={isSkillEditorOpen}
              className={`min-h-[36px] px-3 py-1.5 rounded-md border font-medium inline-flex items-center gap-1.5 transition-colors ${
                isSkillEditorOpen
                  ? 'border-[var(--cobalt)] bg-[var(--cobalt-soft)] text-[var(--cobalt-ink)]'
                  : 'border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-primary)]'
              }`}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="tabular-nums">Edit skills ({candidate.skills.length})</span>
            </button>

            <button
              type="button"
              onClick={() => exportSectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
              className="min-h-[36px] px-3 py-1.5 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export report</span>
            </button>

            {topMatchId && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenTailorForJob(topMatchId)}
                  className="min-h-[36px] px-3 py-1.5 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--cobalt-ink)]" aria-hidden="true" />
                  <span>Tailor CV</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPrepForJob(topMatchId)}
                  className="min-h-[36px] px-3 py-1.5 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[var(--cobalt-ink)]" aria-hidden="true" />
                  <span>Interview prep</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onOpenOfferLab}
              className="min-h-[36px] px-3 py-1.5 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <Scale className="w-3.5 h-3.5 text-[var(--cobalt-ink)]" aria-hidden="true" />
              <span>Offers</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onSetCandidate(null)}
            className="min-h-[36px] px-3 py-1.5 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] font-medium inline-flex items-center gap-1.5 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Remove resume</span>
          </button>
        </div>

        {/* Inline Skill Add Input */}
        {isSkillEditorOpen && (
          <div className="card-clean p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--ink-primary)]">
                Add or remove skills above to recalculate matches live
              </span>
              <button
                type="button"
                onClick={() => setIsSkillEditorOpen(false)}
                className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] font-medium"
              >
                Done
              </button>
            </div>
            <div className="relative inline-flex items-center">
              <input
                type="text"
                value={skillInput}
                onChange={(e) => setSkillInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && skillInput.trim()) {
                    e.preventDefault();
                    const exact = availableSuggestions[0] ?? skillInput.trim();
                    onAddSkill(exact);
                    setSkillInput('');
                  }
                }}
                placeholder="+ Add skill (e.g. Kubernetes, Python)"
                aria-label="Add skill"
                className="w-64 px-3 py-1.5 rounded-md border border-dashed border-[var(--rule-strong)] focus:border-[var(--cobalt)] bg-[var(--bg-recessed)] focus:bg-[var(--bg-surface)] font-mono-data text-xs text-[var(--ink-primary)] placeholder-[var(--ink-muted)] outline-none"
              />
              {skillInput.trim() && availableSuggestions.length > 0 && (
                <div className="absolute left-0 top-full mt-1.5 w-56 rounded-md surface-float z-30 py-1 overflow-hidden">
                  {availableSuggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        onAddSkill(s);
                        setSkillInput('');
                      }}
                      className="w-full text-left px-3 py-2 font-mono-data text-xs text-[var(--ink-primary)] hover:bg-[var(--cobalt-soft)] hover:text-[var(--cobalt-ink)] flex items-center justify-between"
                    >
                      <span>{s}</span>
                      <Plus className="w-3 h-3 text-[var(--cobalt-ink)]" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 1. LEAD SECTION: BEST REAL MATCHES & WHY THEY FIT */}
      <section aria-label="Best matching startup roles" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-editorial text-xl sm:text-2xl font-bold text-[var(--ink-primary)]">
              Best matches today
            </h2>
            <p className="font-mono-data text-xs text-[var(--ink-muted)] mt-0.5">
              {report.strongFitCount} strong · {report.goodFitCount} good across{' '}
              {report.totalJobsScanned.toLocaleString()} live startup listings
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToFeed}
            className="text-xs font-semibold text-[var(--cobalt-ink)] hover:underline inline-flex items-center gap-1"
          >
            <span>Open full Jobs view</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="card-clean divide-y divide-[var(--rule-hairline)] overflow-hidden">
          {topPreviewMatches.map((m) => {
            const isSaved = savedIds?.has(m.job.id) ?? false;
            return (
              <article
                key={m.job.id}
                className="p-5 sm:p-6 hover:bg-[var(--bg-recessed)]/70 transition-colors space-y-3.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--ink-muted)]">
                      <span className="font-semibold text-[var(--ink-primary)]">{m.job.company}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-data text-[11px]">
                        {getShortSource(m.job.source, m.job.sourceType)}
                      </span>
                      {m.job.location && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[260px]">{m.job.location}</span>
                        </>
                      )}
                      {m.job.salary && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-data font-medium text-[var(--ink-primary)]">
                            {m.job.salary}
                          </span>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onInspectMatch(m)}
                      className="text-left group block"
                    >
                      <h3 className="font-editorial text-base sm:text-lg font-bold text-[var(--ink-primary)] group-hover:text-[var(--cobalt-ink)] transition-colors leading-snug">
                        {m.job.title}
                      </h3>
                    </button>

                    <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">{m.reasonLine}</p>
                  </div>

                  {/* Row Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onInspectMatch(m)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs font-semibold transition-colors"
                    >
                      View details
                    </button>

                    {onToggleSave && (
                      <button
                        type="button"
                        onClick={() => onToggleSave(m.job.id)}
                        aria-pressed={isSaved}
                        className={`min-h-[38px] px-3 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                          isSaved
                            ? 'border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt-ink)]'
                            : 'border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-primary)]'
                        }`}
                      >
                        <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} aria-hidden="true" />
                        <span>{isSaved ? 'Saved' : 'Save'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenTailorForJob(m.job.id)}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] text-xs font-medium transition-colors"
                    >
                      Tailor
                    </button>
                  </div>
                </div>

                {/* Signature Match Breakdown */}
                <MatchBreakdown match={m} variant="compact" onAddSkill={onAddSkill} />
              </article>
            );
          })}
        </div>
      </section>

      {/* 2. BELOW BEST MATCHES: COMPOSITE READINESS GAUGE, MISSING DEMAND & SIGNAL AUDIT */}
      <section
        aria-label="Readiness and resume audit"
        className="pt-8 border-t border-[var(--rule-hairline)] space-y-6"
      >
        <div className="space-y-1">
          <h2 className="font-editorial text-xl font-bold text-[var(--ink-primary)]">
            Readiness &amp; resume audit
          </h2>
          <p className="text-xs text-[var(--ink-muted)]">
            Aggregate market standing, highest-leverage missing skills, and resume signal checks.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 5 cols: Composite Readiness Gauge + Recommended Next Step */}
          <div className="lg:col-span-5 space-y-6">
            <SignalGauge
              score={compositeReadiness}
              label={dialLabel}
              editionNumber={report.editionNumber}
              axes={[
                { code: '', label: 'Strong fits', value: reachScore, readout: String(report.strongFitCount) },
                { code: '', label: 'Good fits', value: Math.min(100, report.goodFitCount * 2), readout: String(report.goodFitCount) },
                { code: '', label: 'CV checks', value: proofScore, readout: `${passedSignals}/4` },
                { code: '', label: 'Direct emails', value: accessScore, readout: String(report.directEmailFitCount) },
              ]}
            />

            <div className="card-clean p-5 space-y-2">
              <div className="font-mono-data text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--cobalt-ink)]">
                Recommended next step
              </div>
              <h3 className="font-editorial text-lg font-bold text-[var(--ink-primary)] leading-snug">
                {report.nextStepTitle}
              </h3>
              <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">{report.nextStepBody}</p>
            </div>
          </div>

          {/* Right 7 cols: Top Missing Skills + Roles + 4-Point Signal Audit */}
          <div className="lg:col-span-7 space-y-6">
            <div className="card-clean p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--rule-hairline)]">
                <h3 className="font-editorial text-base font-bold text-[var(--ink-primary)]">
                  Highest-demand skills missing from your resume
                </h3>
                <span className="font-mono-data text-[11px] text-[var(--ink-muted)] whitespace-nowrap shrink-0">
                  Live demand
                </span>
              </div>

              {report.topMissingSkills.length === 0 ? (
                <p className="text-xs text-[var(--ink-secondary)]">
                  No major stack gaps detected across matching roles.
                </p>
              ) : (
                <div className="space-y-4">
                  {report.topMissingSkills.map((gap, idx) => (
                    <div key={gap.skill} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono-data text-sm font-semibold text-[var(--ink-primary)]">
                          {gap.skill}
                        </span>
                        <span className="font-mono-data text-xs text-[var(--ink-secondary)]">
                          {gap.demandPct}% ({gap.demandCount.toLocaleString()} roles)
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-sm bg-[var(--ring-track)] overflow-hidden">
                        <div
                          className="h-full rounded-sm"
                          style={{
                            width: `${Math.max(8, Math.min(100, gap.demandPct))}%`,
                            backgroundColor: idx === 0 ? 'var(--cobalt)' : 'var(--ink-muted)',
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
                        <span>
                          {gap.unlocksCount > 0
                            ? `Promotes ${gap.unlocksCount} additional roles upward`
                            : 'Frequently requested alongside your stack'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onAddSkill(gap.skill)}
                          className="font-mono-data text-[11.5px] text-[var(--cobalt-ink)] hover:underline font-medium"
                        >
                          + add to test
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="card-clean p-5 space-y-3.5">
                <h3 className="font-editorial text-base font-bold text-[var(--ink-primary)] pb-2.5 border-b border-[var(--rule-hairline)]">
                  Roles matching your stack
                </h3>
                <div className="divide-y divide-[var(--rule-hairline)]">
                  {report.topRoles.map((item) => (
                    <div key={item.role} className="py-3 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--ink-primary)]">{item.role}</span>
                        <span className="font-mono-data text-xs font-semibold text-[var(--ok-ink)] shrink-0">
                          {item.matchingJobsCount}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">{item.note}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="card-clean p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--rule-hairline)]">
                  <h3 className="font-editorial text-base font-bold text-[var(--ink-primary)]">
                    Resume signal audit
                  </h3>
                  <button
                    type="button"
                    onClick={() => setIsBulletLabOpen(true)}
                    className="text-xs font-semibold text-[var(--cobalt-ink)] hover:underline inline-flex items-center gap-1"
                  >
                    <PenLine className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Edit bullets</span>
                  </button>
                </div>

                <div className="divide-y divide-[var(--rule-hairline)]">
                  {report.signalAudit.map((check) => (
                    <div key={check.label} className="py-3 first:pt-0 last:pb-0 flex items-start gap-2.5">
                      {check.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-[var(--ok-ink)] shrink-0 mt-0.5" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-[var(--warn-icon)] shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      <div className="space-y-0.5">
                        <div className="text-xs font-semibold text-[var(--ink-primary)]">{check.label}</div>
                        <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">{check.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. EXPORT SUMMARY & ACCURACY FEEDBACK */}
      <section
        ref={exportSectionRef}
        id="export-report"
        className="pt-8 border-t border-[var(--rule-hairline)] grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
      >
        <div className="lg:col-span-7 card-clean p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-editorial text-base font-bold text-[var(--ink-primary)]">
                Export anonymized summary card
              </h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Includes role, match counts, and top missing skill — strips your name and contact info.
              </p>
            </div>
            <FileText className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
          </div>

          <div className="rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-recessed)] p-4 space-y-3">
            <div className="flex items-center justify-between font-mono-data text-xs text-[var(--ink-muted)]">
              <span className="font-semibold text-[var(--cobalt-ink)]">{candidate.roles[0]}</span>
              <span>{report.totalJobsScanned.toLocaleString()} live roles</span>
            </div>
            <p className="font-editorial text-base font-bold text-[var(--ink-primary)] leading-snug">
              {report.verdictHeadline}
            </p>
            <dl className="grid grid-cols-3 gap-3 pt-3 border-t border-[var(--rule-hairline)] text-xs">
              <div>
                <dt className="text-[var(--ink-muted)]">Strong fits</dt>
                <dd className="font-mono-data text-base font-bold text-[var(--ok-ink)] mt-0.5">
                  {report.strongFitCount}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">Good fits</dt>
                <dd className="font-mono-data text-base font-bold text-[var(--cobalt-ink)] mt-0.5">
                  {report.goodFitCount}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">Top missing</dt>
                <dd className="font-mono-data text-sm font-semibold text-[var(--ink-primary)] truncate mt-1">
                  {report.topMissingSkills[0]?.skill ?? 'None'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="min-h-[38px] px-4 py-2 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download PNG</span>
            </button>
            <button
              type="button"
              onClick={handleCopyImage}
              className="min-h-[38px] px-3.5 py-2 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-primary)] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
              <span>Copy image</span>
            </button>
            <button
              type="button"
              onClick={handleCopyPostText}
              className="min-h-[38px] px-3.5 py-2 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-primary)] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              {shareFeedback?.includes('caption') ? (
                <Check className="w-3.5 h-3.5 text-[var(--ok-ink)]" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
              )}
              <span>Copy caption</span>
            </button>
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="min-h-[38px] px-3.5 py-2 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-primary)] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <Link2 className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
              <span>Copy link</span>
            </button>
          </div>

          {shareFeedback && <p className="text-xs text-[var(--ok-ink)] font-medium">{shareFeedback}</p>}
        </div>

        <div className="lg:col-span-5 card-clean p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[var(--ink-primary)] font-semibold">Was this match breakdown accurate?</span>
            {feedbackSaved ? (
              <span className="text-[var(--ok-ink)] font-medium">Feedback recorded.</span>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setVerdictVote('spot_on');
                    setFeedbackSaved(true);
                    trackEvent('feedback_submitted', { rating: 'spot_on' });
                  }}
                  className="min-h-[34px] px-3 py-1 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--ok-ink)] hover:text-[var(--ok-ink)] text-[var(--ink-primary)] font-medium transition-colors"
                >
                  Spot on
                </button>
                <button
                  type="button"
                  onClick={() => setVerdictVote('off')}
                  className={`min-h-[34px] px-3 py-1 rounded-md border font-medium transition-colors ${
                    verdictVote === 'off'
                      ? 'border-[var(--cobalt)] bg-[var(--cobalt-soft)] text-[var(--cobalt-ink)]'
                      : 'border-[var(--rule-hairline)] bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-primary)]'
                  }`}
                >
                  Needs work
                </button>
              </div>
            )}
          </div>

          {verdictVote === 'off' && !feedbackSaved && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
              <input
                type="text"
                value={verdictNote}
                onChange={(e) => setVerdictNote(e.target.value)}
                placeholder="What did we miss? (skill or role)"
                className="flex-1 px-3 py-2 rounded-md bg-[var(--bg-recessed)] border border-[var(--rule-strong)] focus:bg-[var(--bg-surface)] focus:border-[var(--cobalt)] text-xs text-[var(--ink-primary)] outline-none"
              />
              <a
                href={`https://github.com/SAJAL-MALHOTRA/jobpilot/issues/new?title=${encodeURIComponent('Resume match feedback')}&body=${encodeURIComponent(verdictNote || 'What was off:')}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  trackEvent('feedback_submitted', { rating: 'off' });
                  setFeedbackSaved(true);
                }}
                className="min-h-[36px] px-3.5 py-2 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs font-semibold inline-flex items-center justify-center shrink-0 transition-colors"
              >
                Send note
              </a>
            </div>
          )}
        </div>
      </section>

      <BulletRewriteModal
        isOpen={isBulletLabOpen}
        onClose={() => setIsBulletLabOpen(false)}
        candidate={candidate}
        topMissingSkill={report.topMissingSkills[0]?.skill}
      />
    </div>
  );
};
