import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import { BorderBeam as LibrariesBorderBeam } from 'border-beam';
import type { CandidateResume, FeedStats, JobMatchResult, RealJob, RealityCheckReport } from '../types';
import { extractTextFromFile } from '../lib/pdfParser';
import { generateRealityCheck, isQuickStackProfile, SCORING_WEIGHTS_LABEL } from '../lib/realityCheck';
import { ALL_CANONICAL_SKILLS, buildCandidateResume, extractSkillsFromText } from '../lib/resumeDetector';
import { downloadShareCard, renderShareCardBlob } from '../lib/shareCardCanvas';
import { trackEvent } from '../lib/analytics';
import { createShareLink } from '../lib/platformClient';
import { BulletRewriteModal } from './BulletRewriteModal';
import { SignalGauge } from './SignalGauge';
import { MatchBreakdown } from './MatchBreakdown';
import { VerifiedCompaniesStrip } from './VerifiedCompaniesStrip';
import { BlueprintReveal } from './BlueprintReveal';
import { LiveProductStage } from './LiveProductStage';
import { LocalPipelineDiagram } from './LocalPipelineDiagram';
import { AgentThinkingLine, MatrixDotLoader, TextSwapLabel } from './ChatAgentTransitions';
import {
  Button,
  Card,
  Chip,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  TactileButton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from './ui';
import { NumberTicker } from './magicui';
import {
  Upload,
  Lock,
  ArrowRight,
  ArrowUp,
  Download,
  Copy,
  Check,
  CheckCircle2,
  AlertCircle,
  Plus,
  X,
  RotateCcw,
  Share2,
  Link2,
  PenLine,
  SlidersHorizontal,
  BookOpen,
  Scale,
  Bookmark,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  MoreHorizontal,
} from 'lucide-react';

interface RealityCheckViewProps {
  candidate: CandidateResume | null;
  report: RealityCheckReport | null;
  jobs: RealJob[];
  totalJobs: number;
  feedStats?: FeedStats;
  fetchedAt: string;
  matchRegionScope?: 'INDIA_GLOBAL' | 'ALL';
  onChangeMatchRegionScope?: (scope: 'INDIA_GLOBAL' | 'ALL') => void;
  onTrackJob?: (job: RealJob) => void;
  savedIds?: Set<string>;
  onSetCandidate: (resume: CandidateResume | null) => void;
  onAddSkill: (skill: string) => void;
  onRemoveSkill: (skill: string) => void;
  onGoToFeed: () => void;
  onFilterCompany?: (company: string) => void;
  onInspectMatch: (match: JobMatchResult, initialView?: 'post' | 'pitch' | 'bullets') => void;
  onOpenTailorForJob: (jobId: string) => void;
  onOpenPrepForJob: (jobId: string) => void;
  onOpenOfferLab: () => void;
  onOpenSaved?: () => void;
  onOpenPrivacy?: () => void;
}

export const RealityCheckView: React.FC<RealityCheckViewProps> = ({
  candidate,
  report,
  jobs,
  totalJobs,
  feedStats,
  matchRegionScope = 'ALL',
  onChangeMatchRegionScope,
  onTrackJob,
  savedIds,
  onSetCandidate,
  onAddSkill,
  onRemoveSkill,
  onGoToFeed,
  onFilterCompany,
  onInspectMatch,
  onOpenTailorForJob,
  onOpenPrepForJob,
  onOpenOfferLab,
  onOpenSaved,
  onOpenPrivacy,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [chatStatus, setChatStatus] = useState<'idle' | 'loading' | 'success'>('idle');
  const prefersReducedMotion = useReducedMotion();
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseWarning, setParseWarning] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [skillInput, setSkillInput] = useState('');
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [verdictVote, setVerdictVote] = useState<'spot_on' | 'off' | null>(null);
  const [verdictNote, setVerdictNote] = useState('');
  const [feedbackSaved, setFeedbackSaved] = useState(false);
  const [isBulletLabOpen, setIsBulletLabOpen] = useState(false);
  const [mobileSkillsOpen, setMobileSkillsOpen] = useState(false);
  const [showFormulaDetail, setShowFormulaDetail] = useState(false);
  const [simulatedSkills, setSimulatedSkills] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const chatWrapRef = useRef<HTMLDivElement>(null);
  const chatBoxRef = useRef<HTMLDivElement>(null);
  const shakeRevertRef = useRef<number | null>(null);

  const clearChatErrorState = () => {
    if (shakeRevertRef.current !== null) {
      window.clearTimeout(shakeRevertRef.current);
      shakeRevertRef.current = null;
    }
    chatWrapRef.current?.classList.remove('is-error');
    chatBoxRef.current?.classList.remove('is-error', 'is-shaking');
  };

  /** transitions.dev Recipe 12 — Error state shake with reflow replay; persists until input changes */
  const triggerChatShake = (message: string) => {
    setParseError(message);
    const wrap = chatWrapRef.current;
    const box = chatBoxRef.current;
    if (!wrap || !box) return;

    wrap.classList.add('is-error');
    box.classList.add('is-error');
    box.classList.remove('is-shaking');
    void box.offsetWidth; // force reflow so shake replays cleanly
    box.classList.add('is-shaking');

    const cs = getComputedStyle(document.documentElement);
    const ms = (name: string, fb: number) => {
      const raw = cs.getPropertyValue(name).trim();
      const v = parseFloat(raw);
      if (!Number.isFinite(v)) return fb;
      if (raw.endsWith('ms')) return v;
      if (raw.endsWith('s')) return v * 1000;
      return v;
    };
    const shakeMs = ms('--shake-dur-a', 80) * 2 + ms('--shake-dur-b', 60) * 2;
    if (shakeRevertRef.current !== null) window.clearTimeout(shakeRevertRef.current);
    shakeRevertRef.current = window.setTimeout(() => {
      shakeRevertRef.current = null;
      box.classList.remove('is-shaking');
    }, shakeMs + 20);
  };

  const liveDetectedSkills = useMemo(
    () => (pasteText.trim().length > 1 ? extractSkillsFromText(pasteText) : []),
    [pasteText],
  );

  const activeSimulatedSkills = useMemo(() => {
    if (!candidate || simulatedSkills.length === 0) return [];
    const owned = new Set(candidate.skills.map((s) => s.toLowerCase()));
    return simulatedSkills.filter((s) => !owned.has(s.toLowerCase()));
  }, [candidate, simulatedSkills]);

  const activeReport = useMemo(() => {
    if (!report || !candidate || activeSimulatedSkills.length === 0) return report;
    const scopedJobs =
      matchRegionScope === 'INDIA_GLOBAL' ? jobs.filter((j) => j.indiaFriendly) : jobs;
    const pool = scopedJobs.length > 0 ? scopedJobs : jobs;
    return generateRealityCheck(
      { ...candidate, skills: [...candidate.skills, ...activeSimulatedSkills] },
      pool,
    );
  }, [report, candidate, activeSimulatedSkills, matchRegionScope, jobs]);

  const realMatchById = useMemo(() => {
    const map = new Map<string, JobMatchResult>();
    if (report) {
      for (const m of report.matches) map.set(m.job.id, m);
    }
    return map;
  }, [report]);

  const toggleSimulatedSkill = (skill: string) => {
    setSimulatedSkills((prev) =>
      prev.some((s) => s.toLowerCase() === skill.toLowerCase())
        ? prev.filter((s) => s.toLowerCase() !== skill.toLowerCase())
        : [...prev, skill],
    );
  };

  const commitSimulatedSkillsToCv = () => {
    if (activeSimulatedSkills.length === 0) return;
    const added = [...activeSimulatedSkills];
    for (const sk of added) {
      onAddSkill(sk);
    }
    setSimulatedSkills([]);
    toast.success(`Added ${added.join(', ')} to your saved CV skills`);
  };

  const handleFile = async (file: File) => {
    clearChatErrorState();
    setParseError(null);
    setParseWarning(null);
    setIsParsing(true);
    try {
      const result = await extractTextFromFile(file);
      if (result.isLikelyScanned) {
        setParseError(
          'This PDF appears to be a scanned image with no selectable text. Paste your resume text directly into the box above.',
        );
        chatInputRef.current?.focus();
        return;
      }
      const warnings: string[] = [];
      if (result.hasMultiColumnLayout) {
        warnings.push(
          'Multi-column PDF layout detected — side-by-side text can merge across lines; verify your extracted skills below or paste plain text.',
        );
      }
      if (result.isLikelyNonEnglish) {
        warnings.push(
          'Non-English text detected — standard tech keywords still match, while years of experience and metric checks are tuned for English resumes.',
        );
      }
      if (warnings.length > 0) setParseWarning(warnings.join(' '));
      const parsed = buildCandidateResume(result.text, file.name);
      trackEvent('resume_uploaded', { method: 'file', skills: parsed.skills.length });
      trackEvent('report_viewed', { skills: parsed.skills.length });
      onSetCandidate(parsed);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Could not read that file. Paste your resume text in the box above.');
      chatInputRef.current?.focus();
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
    if (isParsing || chatStatus !== 'idle') return;
    const trimmed = pasteText.trim();
    if (trimmed.length < 6) {
      triggerChatShake('Enter your skills, role, or paste your resume (e.g. "3 yrs TypeScript, React, PostgreSQL").');
      chatInputRef.current?.focus();
      return;
    }
    const parsed = buildCandidateResume(trimmed, trimmed.length > 260 ? 'Pasted resume' : 'Chat prompt');
    if (parsed.skills.length === 0 && trimmed.length < 30) {
      triggerChatShake('Include a few technical skills or paste your resume (e.g. Python, React, PostgreSQL, AWS).');
      chatInputRef.current?.focus();
      return;
    }
    clearChatErrorState();
    setParseError(null);
    setParseWarning(null);
    setChatStatus('loading');
    trackEvent('resume_uploaded', { method: 'paste', skills: parsed.skills.length });
    trackEvent('report_viewed', { skills: parsed.skills.length });
    // Snappy transitions.dev Thinking states + Matrix dot loader, then morph TactileButton to Success
    window.setTimeout(() => {
      setChatStatus('success');
      window.setTimeout(() => {
        setChatStatus('idle');
        onSetCandidate(parsed);
      }, 260);
    }, 520);
  };

  const handleDownloadPng = async () => {
    if (!report || !candidate) return;
    try {
      await downloadShareCard(report, candidate);
      trackEvent('card_exported', { format: 'png_download' });
      setShareFeedback('Report card PNG downloaded');
      toast.success('Report card PNG downloaded');
      setTimeout(() => setShareFeedback(null), 2600);
    } catch {
      setShareFeedback('Could not export image in this browser');
      toast.error('Could not export image in this browser');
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
        toast.success('Card image copied to clipboard');
      } else {
        await downloadShareCard(report, candidate);
        trackEvent('card_exported', { format: 'png_fallback' });
        setShareFeedback('Image downloaded');
        toast.success('Report card PNG downloaded');
      }
    } catch {
      await downloadShareCard(report, candidate);
      setShareFeedback('Image downloaded');
      toast.success('Report card PNG downloaded');
    }
    setTimeout(() => setShareFeedback(null), 3000);
  };

  const handleCopyPostText = async () => {
    if (!report) return;
    try {
      const text = `${report.shareOneLiner}\n\nChecked privately against ${report.totalJobsScanned} live startup jobs (PDF never leaves the browser): https://sajal-malhotra.github.io/jobpilot/?ref=card`;
      await navigator.clipboard.writeText(text);
      trackEvent('card_exported', { format: 'caption_copy' });
      setShareFeedback('Post caption copied');
      toast.success('Post caption copied');
      setTimeout(() => setShareFeedback(null), 2600);
    } catch {
      toast.error('Clipboard unavailable in this browser');
    }
  };

  const handleCopyShareLink = async () => {
    if (!report || !candidate) return;
    try {
      const res = await createShareLink(report, candidate);
      await navigator.clipboard.writeText(res.url);
      trackEvent('card_exported', { format: `share_link_${res.mode}` });
      const msg = res.mode === 'remote' ? 'Share link copied' : 'Anonymized #rc= share link copied';
      setShareFeedback(msg);
      toast.success(msg);
      setTimeout(() => setShareFeedback(null), 2800);
    } catch {
      toast.error('Clipboard unavailable in this browser');
    }
  };

  const availableSuggestions = candidate
    ? ALL_CANONICAL_SKILLS.filter(
        (s) =>
          !candidate.skills.includes(s) &&
          (!skillInput.trim() || s.toLowerCase().includes(skillInput.trim().toLowerCase())),
      ).slice(0, 6)
    : [];

  // =========================================================================
  // STATE A: LANDING — APPROVED HORIZON HERO + ANTI-SLOP PRODUCT SHOWCASE
  // =========================================================================
  if (!candidate || !report) {
    const formattedJobs = totalJobs.toLocaleString();
    const atsBoards = feedStats?.atsBoardsActive ?? 160;
    const firstJobId = jobs[0]?.id ?? '';

    const handleScrollToComposer = () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      window.setTimeout(() => {
        chatInputRef.current?.focus();
      }, 420);
    };

    return (
      <div className="overflow-x-clip">
        {/* FULL-BLEED CURVED HORIZON HERO STARTING FLUSH AT Y=0 BEHIND FIXED TRANSPARENT HEADER */}
        <div className="jp-hero-horizon pt-16">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-8 pb-10 sm:pt-11 sm:pb-12 space-y-7 animate-paper-reveal">
            {/* 1. LIBRARIES.DEV BORDER-BEAM TOP BADGE + 3-OVER-3 ROOBERT HEADLINE */}
            <section className="text-center space-y-4 max-w-2xl mx-auto">
              <div className="flex justify-center">
                <LibrariesBorderBeam
                  size="sm"
                  colorVariant="ice"
                  theme="dark"
                  borderRadius={999}
                  duration={3.2}
                  strength={0.9}
                >
                  <div
                    className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono-data text-xs"
                    style={{
                      backgroundColor: '#0A0E17',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      color: 'rgba(255, 255, 255, 0.88)',
                    }}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#60A5FA] shrink-0" aria-hidden="true" />
                    <span className="font-semibold text-white">
                      {totalJobs > 0 ? (
                        <>
                          <NumberTicker value={totalJobs} /> live roles
                        </>
                      ) : (
                        'Live startup roles'
                      )}
                    </span>
                    <span className="text-white/30" aria-hidden="true">·</span>
                    <span className="text-white/90">{atsBoards} ATS boards + HN</span>
                  </div>
                </LibrariesBorderBeam>
              </div>

              <h1 className="font-editorial text-[clamp(30px,3.6vw,48px)] font-bold leading-[1.08] tracking-[-0.03em] text-white">
                <span className="block">Drop your CV.</span>
                <span className="block">
                  Startups{' '}
                  <span style={{ color: '#DBEAFE' }}>that fit.</span>
                </span>
              </h1>

              <p
                className="text-sm sm:text-[16px] leading-relaxed max-w-xl mx-auto text-white"
                style={{ color: '#FFFFFF' }}
              >
                Chat your stack, paste your resume, or drop a PDF. Matched locally against{' '}
                <span className="font-semibold text-white">
                  {totalJobs > 0 ? `${formattedJobs} live roles` : 'live startup roles'}
                </span>{' '}
                from {atsBoards} public ATS boards and HN — 0 KB uploaded.
              </p>
            </section>

            {/* 2. HERO CHATBOX COMPOSER WITH ARCHITECTURAL BLUEPRINT-TO-SOLID MATERIALIZATION */}
            <section className="max-w-3xl mx-auto space-y-2.5">
              <div ref={chatWrapRef} className="t-input-wrap space-y-2.5">
                <BlueprintReveal draftDurationMs={950}>
                  <div
                    ref={chatBoxRef}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setIsDragging(false);
                      }
                    }}
                    onDrop={handleDrop}
                    className="t-input jp-chatbox-surface relative rounded-2xl border overflow-hidden"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: isDragging ? 'var(--accent)' : 'rgba(255, 255, 255, 0.22)',
                      boxShadow:
                        '0 4px 12px rgba(5, 7, 12, 0.14), 0 24px 56px -18px rgba(15, 36, 84, 0.34)',
                    }}
                  >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md,application/pdf,text/plain"
                    onChange={handleFileInputChange}
                    className="hidden"
                  />

                  {/* Smooth blur-in drag-over overlay when dropping a PDF/TXT file onto the chatbox */}
                  <AnimatePresence>
                    {isDragging && (
                      <motion.div
                        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.98, filter: 'blur(4px)' }}
                        animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, filter: 'blur(4px)' }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 text-center px-6"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                        }}
                      >
                        <Upload className="w-5 h-5" style={{ color: 'var(--accent-text)' }} />
                        <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                          Drop your PDF or TXT resume to parse locally
                        </p>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Parsed in a local Web Worker · 0 KB uploaded
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Chatbox text composer */}
                  <div className="px-4 pt-4 pb-2 sm:px-5 sm:pt-5">
                    <label htmlFor="hero-chatbox-input" className="sr-only">
                      Describe your stack and experience or paste your resume
                    </label>
                    <textarea
                      id="hero-chatbox-input"
                      ref={chatInputRef}
                      rows={3}
                      value={pasteText}
                      onChange={(e) => {
                        setPasteText(e.target.value);
                        clearChatErrorState();
                        if (parseError) setParseError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleAnalyzePaste();
                        }
                      }}
                      placeholder={
                        isParsing
                          ? 'Parsing resume locally…'
                          : 'Describe your stack & years of experience, paste your CV, or drop a PDF here…'
                      }
                      disabled={isParsing || chatStatus !== 'idle'}
                      className="jp-chatbox-textarea w-full resize-none bg-transparent text-[15px] leading-relaxed outline-none placeholder:text-[var(--text-muted)]"
                      style={{ color: 'var(--text-primary)' }}
                    />
                  </div>

                  {/* Clean bottom chatbox action bar */}
                  <div
                    className="px-3.5 py-2.5 sm:px-4 border-t space-y-2 sm:space-y-0"
                    style={{
                      backgroundColor: 'var(--bg-recessed)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      {isParsing || chatStatus === 'loading' ? (
                        <div className="flex items-center gap-2.5 py-1 min-w-0">
                          <MatrixDotLoader variant="twinkle" />
                          <AgentThinkingLine
                            className="font-mono-data text-xs font-medium truncate"
                            states={
                              isParsing
                                ? [
                                    'Reading PDF in local Web Worker…',
                                    'Extracting skills & proof signals…',
                                    `Scoring ${formattedJobs} live roles…`,
                                  ]
                                : [
                                    'Extracting skills locally…',
                                    `Scoring ${formattedJobs} live startup roles…`,
                                    'Ranking missing skills by demand…',
                                  ]
                            }
                          />
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                disabled={isParsing || chatStatus !== 'idle'}
                                aria-label="Upload PDF or TXT resume"
                                className="inline-flex h-9 shrink-0 whitespace-nowrap items-center gap-1.5 px-2.5 rounded-xl bg-transparent text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] active:scale-[0.98] disabled:opacity-50"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                <svg
                                  xmlns="http://www.w3.org/2000/svg"
                                  width="18"
                                  height="18"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  aria-hidden="true"
                                  className="w-[18px] h-[18px] shrink-0"
                                >
                                  <path
                                    stroke="currentColor"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2.4"
                                    d="M18 9v7a6 6 0 0 1-12 0V6a4 4 0 1 1 8 0v10a2 2 0 1 1-4 0V7"
                                  />
                                  <path
                                    stroke="currentColor"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2.4"
                                    d="M10 7v9a2 2 0 1 0 4 0V6a4 4 0 0 0-8 0"
                                  />
                                </svg>
                                <span>Upload PDF / TXT</span>
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>Parsed locally in a Web Worker — 0 KB uploaded</TooltipContent>
                          </Tooltip>

                          <span
                            aria-hidden="true"
                            className="hidden sm:inline-block h-3.5 w-px shrink-0"
                            style={{ backgroundColor: 'var(--border-default)' }}
                          />

                          <button
                            type="button"
                            onClick={onOpenPrivacy}
                            className="hidden sm:inline-flex items-center gap-1 font-mono-data text-xs hover:underline underline-offset-4 py-1 shrink-0"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <Lock className="w-3 h-3 shrink-0" style={{ color: 'var(--ok-fg)' }} />
                            <span>0 KB uploaded · Verify</span>
                          </button>
                        </div>
                      )}

                      <div className="flex items-center gap-3 shrink-0">
                        {!(isParsing || chatStatus === 'loading') && liveDetectedSkills.length > 0 && (
                          <TextSwapLabel
                            text={`${liveDetectedSkills.length} skill${liveDetectedSkills.length === 1 ? '' : 's'} detected`}
                            className="font-mono-data text-xs hidden sm:inline-block"
                            style={{ color: 'var(--ok-fg)' }}
                          />
                        )}

                        <TactileButton
                          size="sm"
                          status={isParsing ? 'loading' : chatStatus}
                          loadingLabel="Matching…"
                          successLabel="Success"
                          onClick={handleAnalyzePaste}
                          disabled={isParsing || chatStatus !== 'idle'}
                          aria-label="Match roles"
                        >
                          <span>Match roles</span>
                          <ArrowUp className="w-3.5 h-3.5" />
                        </TactileButton>
                      </div>
                    </div>

                    {!(isParsing || chatStatus === 'loading') && (
                      <div
                        className="sm:hidden pt-1 border-t flex items-center justify-between gap-2"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <button
                          type="button"
                          onClick={onOpenPrivacy}
                          className="inline-flex items-center gap-1.5 font-mono-data text-xs min-h-11 hover:underline underline-offset-4 py-1"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Lock className="w-3 h-3 shrink-0" style={{ color: 'var(--ok-fg)' }} />
                          <span>0 KB uploaded · Verify</span>
                        </button>
                        {liveDetectedSkills.length > 0 && (
                          <TextSwapLabel
                            text={`${liveDetectedSkills.length} skill${liveDetectedSkills.length === 1 ? '' : 's'}`}
                            className="font-mono-data text-xs"
                            style={{ color: 'var(--ok-fg)' }}
                          />
                        )}
                      </div>
                    )}
                  </div>
                </div>
                </BlueprintReveal>

                {/* transitions.dev Recipe 12 — Persistent validation error until user edits input */}
                <p
                  role="alert"
                  className="t-error-msg text-center text-xs font-medium flex items-center justify-center gap-1.5 min-h-[18px]"
                  style={{ color: 'var(--danger-fg)' }}
                >
                  {parseError && (
                    <>
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{parseError}</span>
                    </>
                  )}
                </p>
              </div>

              <div className="text-center">
                <button
                  type="button"
                  onClick={onGoToFeed}
                  className="text-xs font-medium inline-flex items-center justify-center gap-1 py-2.5 px-3 min-h-[44px] sm:min-h-0 sm:py-1 rounded-md hover:underline underline-offset-4"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <span>
                    Or browse all {totalJobs > 0 ? `${formattedJobs} ` : ''}open roles directly
                  </span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </section>
          </div>
        </div>

        {/* 3. SINGLE QUIET VERIFIED STARTUPS STRIP (FULL-BLEED, ZERO STACKED MARQUEE CLUTTER) */}
        <div
          className="w-full py-10 sm:py-12 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <VerifiedCompaniesStrip
            jobs={jobs}
            onFilterCompany={onFilterCompany}
            onGoToFeed={onGoToFeed}
          />
        </div>

        {/* 4. ZERO-SCORE OUTPUT ARTIFACT SHOWCASE (#examples — SKILL FIT, BULLET DIFF, COLD PITCH) */}
        <LiveProductStage
          jobs={jobs}
          onFilterCompany={onFilterCompany}
          onOpenTailorForJob={onOpenTailorForJob}
          onLoadFullSample={(parsed) => {
            trackEvent('resume_uploaded', { method: 'sample', skills: parsed.skills.length });
            trackEvent('report_viewed', { skills: parsed.skills.length });
            onSetCandidate(parsed);
          }}
        />

        {/* 5. ARCHITECTURAL LOCAL-FIRST PIPELINE SPLIT (#how-it-works — CONTRASTING RECESSED BAND) */}
        <section
          id="how-it-works"
          className="scroll-mt-20 border-y py-20 sm:py-28"
          style={{
            backgroundColor: 'var(--bg-recessed)',
            borderColor: 'var(--border-subtle)',
          }}
          aria-label="How JobPilot matches locally"
        >
          <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <div className="lg:col-span-5 space-y-6">
              <div className="space-y-3">
                <h2
                  className="font-editorial text-[clamp(26px,3vw,40px)] font-bold leading-[1.1] tracking-[-0.03em] text-balance"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Your resume never leaves your tab.
                </h2>
                <p className="text-sm sm:text-base leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Most job boards upload your PDF to third-party servers, recycle stale listings, and hide how
                  matches are ranked. JobPilot parses your resume locally and scores it with an open formula.
                </p>
              </div>

              <dl className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                {[
                  {
                    term: 'Zero server uploads',
                    detail: 'PDF and text parsing run locally in a browser worker — check the Network tab anytime.',
                  },
                  {
                    term: 'Direct ATS boards',
                    detail: `Openings pulled straight from ${atsBoards} public Greenhouse, Lever, Ashby, and HN boards.`,
                  },
                  {
                    term: 'Inspectable scoring',
                    detail: 'Every match explains exact matched skills, missing requirements, and transparent scoring weights — zero black-box AI.',
                  },
                ].map((row) => (
                  <div key={row.term} className="py-4 space-y-1">
                    <dt className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {row.term}
                    </dt>
                    <dd className="text-xs sm:text-[13.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {row.detail}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="lg:col-span-7">
              <LocalPipelineDiagram totalJobs={totalJobs} atsBoards={atsBoards} />
            </div>
          </div>
        </section>

        {/* 6. REPLY-RATE WORKSPACE LOOP — FOCUSED STRICTLY ON LANDING REPLIES */}
        <section
          className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-20 sm:py-28"
          aria-label="Reply-rate workflow tools"
        >
          <div className="max-w-2xl space-y-3 mb-10 sm:mb-12">
            <h2
              className="font-editorial text-[clamp(26px,3vw,40px)] font-bold leading-[1.1] tracking-[-0.03em] text-balance"
              style={{ color: 'var(--text-primary)' }}
            >
              Built to turn cold pitches into replies.
            </h2>
            <p className="text-sm sm:text-base leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Skip ghost listings and generic Easy Apply forms. Tailor your proof, find who is hiring, and
              measure your real reply rate against portal applications.
            </p>
          </div>

          <div className="border-t border-b border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            {[
              {
                name: 'Fresh Startup Roles (≤45 days)',
                summary:
                  'Stale ghost listings are filtered out automatically. Every role pairs direct ATS postings with verified emails or 1-click hiring-manager lookup.',
                action: 'Browse roles',
                onClick: onGoToFeed,
              },
              {
                name: 'Fact-Locked ATS Tailor',
                summary:
                  'Prioritizes the exact bullets on your CV that match a target startup stack and exports a clean single-column PDF with zero fabricated claims.',
                action: 'Open Tailor',
                onClick: () => onOpenTailorForJob(firstJobId ?? ''),
              },
              {
                name: 'Application Tracker & Follow-Ups',
                summary:
                  'Logs cold pitches alongside portal, campus, and referral applications, tracks responses by channel, and surfaces suggested +7d follow-ups due today.',
                action: 'Open Tracker',
                onClick: () => (onOpenSaved ? onOpenSaved() : onGoToFeed()),
              },
            ].map((studio) => (
              <button
                key={studio.name}
                type="button"
                onClick={studio.onClick}
                className="w-full text-left py-6 sm:py-7 px-3 sm:px-5 transition-colors hover:bg-[var(--bg-hover)] grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center group"
              >
                <div className="md:col-span-4">
                  <span
                    className="font-editorial text-lg sm:text-xl font-bold tracking-[-0.02em]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {studio.name}
                  </span>
                </div>
                <p
                  className="md:col-span-6 text-xs sm:text-sm leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {studio.summary}
                </p>
                <div className="md:col-span-2 flex md:justify-end">
                  <span
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold"
                    style={{ color: 'var(--accent-text)' }}
                  >
                    <span>{studio.action}</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* 7. HIGH-CONTRAST CLOSING BOOKEND ECHOING THE HERO HORIZON */}
        <section
          className="jp-closing-band py-20 sm:py-28 px-4 sm:px-8 lg:px-12 text-center"
          aria-label="Start matching your resume"
        >
          <div className="max-w-2xl mx-auto space-y-6">
            <h2 className="font-editorial text-[clamp(28px,3.6vw,46px)] font-bold leading-[1.08] tracking-[-0.03em] text-white text-balance">
              Know where you stand before you apply.
            </h2>
            <p className="text-sm sm:text-base leading-relaxed max-w-lg mx-auto text-white/75">
              Drop your PDF or type your stack once. Get ranked startup fits and exact skill gaps in under two seconds.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
              <TactileButton size="md" onClick={handleScrollToComposer}>
                <span>Drop your CV</span>
                <ArrowUp className="w-4 h-4" />
              </TactileButton>
              <button
                type="button"
                onClick={onGoToFeed}
                className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 text-sm font-medium text-white/80 hover:text-white transition-colors px-2 py-2"
              >
                <span>
                  Browse all {totalJobs > 0 ? `${formattedJobs} ` : ''}roles
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // =========================================================================
  // STATE B: EDITORIAL SPEC-SHEET MATCH REPORT / STACK EXPLORER
  // =========================================================================
  const effectiveReport = activeReport ?? report;
  const isQuickStack = isQuickStackProfile(candidate);
  const isSimulating = activeSimulatedSkills.length > 0;
  const topPreviewMatches = effectiveReport.matches.slice(0, 5);
  const topMatchId = topPreviewMatches[0]?.job.id ?? '';
  const passedSignals = effectiveReport.signalAudit.filter((s) => s.passed).length;
  const exploreMatchCount = effectiveReport.strongFitCount + effectiveReport.goodFitCount;

  const relevantPool = Math.max(1, effectiveReport.relevantPoolCount);
  const directEmailPool = Math.max(1, effectiveReport.matches.filter((m) => Boolean(m.job.contactEmail)).length);
  const reachScore = Math.min(
    100,
    Math.round(((effectiveReport.strongFitCount + effectiveReport.goodFitCount * 0.5) / Math.max(1, relevantPool * 0.25)) * 100),
  );
  const proofScore = Math.round((passedSignals / effectiveReport.signalAudit.length) * 100);
  const effectiveSkillCount = candidate.skills.length + activeSimulatedSkills.length;
  const stackScore = Math.min(100, Math.round((effectiveSkillCount / 7) * 100));
  const accessScore = Math.min(
    100,
    Math.round((effectiveReport.directEmailFitCount / Math.max(1, directEmailPool * 0.35)) * 100),
  );
  const compositeReadiness = Math.round(reachScore * 0.4 + proofScore * 0.3 + stackScore * 0.2 + accessScore * 0.1);
  const dialLabel =
    compositeReadiness >= 75 ? 'Strong standing' : compositeReadiness >= 50 ? 'Competitive' : 'Room to grow';

  const handleInspectRealMatch = (m: JobMatchResult, initialView: 'post' | 'pitch' | 'bullets' = 'post') => {
    // Always open Cold Pitch / Detail against the user's real (non-simulated) CV match
    const realMatch = realMatchById.get(m.job.id) ?? m;
    onInspectMatch(realMatch, initialView);
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-6 animate-paper-reveal">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.txt,.md,application/pdf,text/plain"
        onChange={handleFileInputChange}
        className="sr-only"
        aria-label="Upload full PDF or TXT resume"
      />

      {/* Top Action Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="inline-flex items-center gap-2 font-mono-data text-xs" style={{ color: 'var(--text-secondary)' }}>
          <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ok-fg)' }} />
          {isQuickStack ? (
            <span>
              Stack Explorer · <strong style={{ color: 'var(--text-primary)' }}>{candidate.skills.length} typed {candidate.skills.length === 1 ? 'skill' : 'skills'}</strong>
            </span>
          ) : (
            <span>
              Local parse · <strong style={{ color: 'var(--text-primary)' }}>{candidate.sourceLabel}</strong>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isQuickStack ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload full CV</span>
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const previous = candidate;
                setParseWarning(null);
                onSetCandidate(null);
                toast('Cleared loaded CV', {
                  action: {
                    label: 'Undo',
                    onClick: () => onSetCandidate(previous),
                  },
                });
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Upload new CV</span>
            </Button>
          )}

          <Button variant="primary" size="sm" onClick={onGoToFeed}>
            <span>
              Explore {exploreMatchCount} {exploreMatchCount === 1 ? 'match' : 'matches'}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {parseWarning && (
        <div
          role="status"
          className="p-3.5 rounded-md border text-xs flex items-start justify-between gap-3"
          style={{
            backgroundColor: 'var(--warn-bg)',
            borderColor: 'var(--warn-border)',
            color: 'var(--warn-fg)',
          }}
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{parseWarning}</span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setParseWarning(null)}
            className="!px-1.5 !py-1 !min-h-0"
            aria-label="Dismiss parsing warning"
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      )}

      {/* COMPACT EXTRACTED SKILLS & REGION SCOPE STRIP ABOVE TOP MATCHES */}
      <Card className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Chip variant="accent">{candidate.roles[0]}</Chip>
            {candidate.yearsOfExperience !== null && <Chip>~{candidate.yearsOfExperience} yrs exp</Chip>}
            <span className="hidden sm:inline font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
              {candidate.skills.length} extracted skills · edit to recalculate live
            </span>
            <button
              type="button"
              aria-expanded={mobileSkillsOpen}
              onClick={() => setMobileSkillsOpen((v) => !v)}
              className="sm:hidden inline-flex items-center gap-1.5 min-h-11 px-2.5 rounded-md border font-mono-data text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                borderColor: 'var(--border-default)',
                color: 'var(--text-primary)',
              }}
            >
              <span>{candidate.skills.length} extracted skills · {mobileSkillsOpen ? 'Hide' : 'Edit'}</span>
              {mobileSkillsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {onChangeMatchRegionScope && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="jp-tabs" role="group" aria-label="Match region scope">
                <button
                  type="button"
                  onClick={() => onChangeMatchRegionScope('INDIA_GLOBAL')}
                  aria-pressed={matchRegionScope === 'INDIA_GLOBAL'}
                  data-active={matchRegionScope === 'INDIA_GLOBAL' ? 'true' : undefined}
                  className="jp-tab min-h-11 sm:min-h-8"
                >
                  India &amp; Global
                </button>
                <button
                  type="button"
                  onClick={() => onChangeMatchRegionScope('ALL')}
                  aria-pressed={matchRegionScope === 'ALL'}
                  data-active={matchRegionScope === 'ALL' ? 'true' : undefined}
                  className="jp-tab min-h-11 sm:min-h-8"
                >
                  All global
                </button>
              </div>
            </div>
          )}
        </div>

        <div className={`${mobileSkillsOpen ? 'flex' : 'hidden sm:flex'} flex-wrap items-center gap-1.5`}>
          {candidate.skills.map((skill) => (
            <span key={skill} className="jp-chip py-0.5 pr-1">
              <span>{skill}</span>
              <button
                type="button"
                onClick={() => {
                  onRemoveSkill(skill);
                  toast(`Removed ${skill}`, {
                    action: {
                      label: 'Undo',
                      onClick: () => onAddSkill(skill),
                    },
                  });
                }}
                className="inline-flex items-center justify-center p-1.5 -mr-1 min-h-10 min-w-10 sm:min-h-7 sm:min-w-7 rounded-xs hover:opacity-100 opacity-70 transition-opacity"
                aria-label={`Remove ${skill}`}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}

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
              aria-label="Add a skill to your profile"
              placeholder="+ Add skill"
              className="w-32 focus:w-44 py-1 px-2.5 text-xs font-mono-data rounded-sm border transition-all placeholder:text-[var(--text-muted)]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                borderColor: 'var(--border-default)',
              }}
            />
            {skillInput.trim() && availableSuggestions.length > 0 && (
              <div className="absolute left-0 top-full mt-1 w-48 jp-modal-surface z-30 py-1 overflow-hidden">
                {availableSuggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      onAddSkill(s);
                      setSkillInput('');
                    }}
                    className="w-full text-left px-3 py-1.5 font-mono-data text-xs hover:bg-[var(--bg-hover)] flex items-center justify-between"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <span>{s}</span>
                    <Plus className="w-3 h-3" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Ephemeral Skill Simulation Banner — never mutates saved CV or Cold Pitches */}
      {isSimulating && (
        <div
          role="status"
          className="px-4 py-3 rounded-md border flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--warn-bg)',
            borderColor: 'var(--warn-border)',
          }}
        >
          <p className="text-xs sm:text-sm font-medium" style={{ color: 'var(--warn-fg)' }}>
            Simulating <strong>{activeSimulatedSkills.map((s) => `+${s}`).join(', ')}</strong> — preview only (not saved to your CV or cold pitches).
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setSimulatedSkills([])}>
              Exit simulation
            </Button>
            <Button variant="ghost" size="sm" onClick={commitSimulatedSkillsToCv}>
              I have {activeSimulatedSkills.length === 1 ? 'this' : 'these'} — add to CV
            </Button>
          </div>
        </div>
      )}

      {/* LEAD WITH REAL BEST-FIT MATCHES + SIGNATURE MATCH BREAKDOWN */}
      <Card className="overflow-hidden">
        <div
          className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h1 className="font-editorial text-2xl sm:text-[28px] font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>
              Your top startup matches today
            </h1>
            <div className="font-mono-data text-xs mt-0.5 space-y-1.5" style={{ color: 'var(--text-muted)' }}>
              <div className="inline-flex flex-wrap items-center gap-1">
                <span>
                  Deterministic score: {SCORING_WEIGHTS_LABEL}
                  <button
                    type="button"
                    onClick={() => setShowFormulaDetail((v) => !v)}
                    aria-expanded={showFormulaDetail}
                    aria-label="Explain scoring formula"
                    className="inline-flex items-center justify-center align-middle ml-1 min-h-8 min-w-8 rounded-full transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    style={{ color: showFormulaDetail ? 'var(--accent-text)' : 'var(--text-muted)' }}
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                  </button>
                </span>
              </div>
              {showFormulaDetail && (
                <p
                  className="text-xs leading-relaxed px-3 py-2 border-l-2 max-w-xl"
                  style={{
                    backgroundColor: 'var(--bg-recessed)',
                    borderColor: 'var(--accent)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  64 pts skill overlap · 18 pts role title/scope fit · 12 pts matched stack depth · 6 pts listed email &amp; salary transparency.
                </p>
              )}
            </div>
          </div>
          <span className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
            Showing top {topPreviewMatches.length} of {effectiveReport.totalJobsScanned.toLocaleString()} scanned
          </span>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {topPreviewMatches.map((m) => {
            const isTracked = savedIds?.has(m.job.id) ?? false;
            const preferColdPitch = Boolean(
              m.job.contactEmail || m.job.sourceType === 'hn' || !m.job.link,
            );
            return (
              <div
                key={m.job.id}
                onClick={() => handleInspectRealMatch(m, 'post')}
                className="p-5 hover:bg-[var(--bg-hover)] transition-colors space-y-3 cursor-pointer"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-baseline gap-x-2 gap-y-0.5 sm:gap-y-1">
                      <span className="font-mono-data text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {m.job.company}
                      </span>
                      <span className="hidden sm:inline" style={{ color: 'var(--border-strong)' }} aria-hidden="true">/</span>
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleInspectRealMatch(m, 'post');
                          }}
                          className="text-sm font-semibold text-left hover:underline"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {m.job.title}
                        </button>
                        {m.job.salary && <Chip>{m.job.salary}</Chip>}
                      </div>
                    </div>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {m.job.location || 'Remote'} · {m.reasonLine}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <Button
                      variant={preferColdPitch ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => handleInspectRealMatch(m, 'pitch')}
                    >
                      Cold Pitch
                    </Button>
                    {onTrackJob && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onTrackJob(m.job)}
                        aria-label={isTracked ? `${m.job.company} tracked` : `Track ${m.job.company}`}
                      >
                        {isTracked ? (
                          <>
                            <Check className="w-3.5 h-3.5" style={{ color: 'var(--ok-fg)' }} />
                            <span>Tracked</span>
                          </>
                        ) : (
                          <>
                            <Bookmark className="w-3.5 h-3.5" />
                            <span>Track</span>
                          </>
                        )}
                      </Button>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" aria-label={`More actions for ${m.job.company}`}>
                          <MoreHorizontal className="w-4 h-4" />
                          <span>More</span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem
                          onSelect={() => onOpenTailorForJob(m.job.id)}
                          className="items-center"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                          <span>Tailor CV</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => onOpenPrepForJob(m.job.id)}
                          className="items-center"
                        >
                          <BookOpen className="w-3.5 h-3.5 shrink-0" />
                          <span>Interview Prep</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                <MatchBreakdown match={m} compact />
              </div>
            );
          })}
        </div>
      </Card>

      {/* SUMMARY & READINESS GAUGE */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <Card className="lg:col-span-8 p-5 sm:p-6 space-y-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip>{effectiveReport.totalJobsScanned.toLocaleString()} roles scanned</Chip>
              {isSimulating && <Chip variant="warn">Simulated preview</Chip>}
            </div>

            <h2 className="font-editorial text-lg sm:text-xl font-bold leading-snug text-balance" style={{ color: 'var(--text-primary)' }}>
              {effectiveReport.verdictHeadline}
            </h2>

            <p className="text-sm leading-relaxed max-w-[54ch] text-pretty" style={{ color: 'var(--text-secondary)' }}>
              {effectiveReport.verdictSubline}
            </p>
          </div>

          {/* Highest-leverage next step */}
          <div className="pt-4 border-t space-y-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="font-mono-data text-xs font-semibold" style={{ color: 'var(--accent-text)' }}>
              Recommended next step
            </div>
            <h3 className="font-editorial text-base sm:text-lg font-bold leading-snug text-balance" style={{ color: 'var(--text-primary)' }}>
              {effectiveReport.nextStepTitle}
            </h3>
            <p className="text-xs sm:text-sm leading-relaxed max-w-[54ch] text-pretty" style={{ color: 'var(--text-secondary)' }}>
              {effectiveReport.nextStepBody}
            </p>
          </div>

          {/* Studio Shortcuts */}
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <Button variant="secondary" size="sm" onClick={() => onOpenTailorForJob(topMatchId)}>
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>ATS Resume Tailor</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onOpenPrepForJob(topMatchId)}>
              <BookOpen className="w-3.5 h-3.5" />
              <span>Interview Prep</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={onOpenOfferLab}>
              <Scale className="w-3.5 h-3.5" />
              <span>Offer &amp; ESOP Calculator</span>
            </Button>
          </div>
        </Card>

        <div className="lg:col-span-4">
          {isQuickStack ? (
            <Card className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-editorial text-lg font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
                  Upload full CV for readiness audit
                </h2>
                <Chip>0 KB uploaded</Chip>
              </div>
              <p className="text-xs leading-relaxed text-pretty" style={{ color: 'var(--text-secondary)' }}>
                We skip the 0–100 readiness score and 4-point resume checks on a 1-line stack prompt. Drop your PDF or TXT resume locally to unlock full stack depth, bullet checks, and proof-backed cold pitches.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button variant="primary" size="sm" onClick={() => fileInputRef.current?.click()}>
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload PDF / TXT</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSimulatedSkills([]);
                    onSetCandidate(null);
                  }}
                >
                  <span>Change prompt</span>
                </Button>
              </div>
            </Card>
          ) : (
            <SignalGauge
              score={compositeReadiness}
              label={isSimulating ? `${dialLabel} (sim)` : dialLabel}
              editionNumber={effectiveReport.editionNumber}
              formulaNote={`Formula: 40% feed reach (${reachScore}) + 30% CV checks (${proofScore}) + 20% stack depth (${stackScore}) + 10% listed-email fits (${accessScore}), across ${relevantPool.toLocaleString()} matching roles.`}
              axes={[
                { code: '', label: 'Reach (40%)', value: reachScore, readout: `${effectiveReport.strongFitCount} strong · ${effectiveReport.goodFitCount} good` },
                { code: '', label: 'Checks (30%)', value: proofScore, readout: `${passedSignals}/4` },
                { code: '', label: 'Stack (20%)', value: stackScore, readout: `${effectiveSkillCount} skills` },
                { code: '', label: 'Emails (10%)', value: accessScore, readout: `${effectiveReport.directEmailFitCount}/${directEmailPool}` },
              ]}
            />
          )}
        </div>
      </section>

      {/* AUDIT, ROLES, MISSING SKILLS & SHARE CARD */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-6">
          {/* Roles That Fit */}
          <Card className="p-5 space-y-4">
            <h2 className="font-editorial text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
              Roles matching your profile
            </h2>
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {effectiveReport.topRoles.map((item) => (
                <div key={item.role} className="py-3 first:pt-0 last:pb-0 space-y-1" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {item.role}
                    </span>
                    <Chip variant="ok">
                      {item.matchingJobsCount} {item.matchingJobsCount === 1 ? 'match' : 'matches'}
                    </Chip>
                  </div>
                  <p className="text-xs leading-relaxed max-w-[54ch] text-pretty" style={{ color: 'var(--text-secondary)' }}>
                    {item.note}
                  </p>
                </div>
              ))}
            </div>
          </Card>

          {/* 4-Point Signal Audit */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-editorial text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                Resume signal check
              </h2>
              {isQuickStack ? (
                <Button variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload PDF / TXT</span>
                </Button>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => setIsBulletLabOpen(true)}>
                  <PenLine className="w-3.5 h-3.5" />
                  <span>Improve bullets</span>
                </Button>
              )}
            </div>

            {isQuickStack ? (
              <p className="text-xs sm:text-sm leading-relaxed max-w-[62ch] text-pretty" style={{ color: 'var(--text-secondary)' }}>
                Upload your full PDF or TXT resume to run the 4-point founder audit: quantified impact, public code links, stack depth, and 15-second scan length. All parsing stays local in your tab.
              </p>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {report.signalAudit.map((check) => (
                  <div key={check.label} className="py-3 first:pt-0 last:pb-0 flex items-start gap-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                    {check.passed ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--ok-fg)' }} />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--warn-fg)' }} />
                    )}
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {check.label}
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {check.detail}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* RIGHT 5 COLS: TOP MISSING SKILLS + ANONYMIZED SHARE CARD */}
        <div className="lg:col-span-5 space-y-6">
          <Card className="p-5 space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-editorial text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                Top skills to add next
              </h2>
              <span className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
                of {report.relevantPoolCount.toLocaleString()} relevant roles
              </span>
            </div>

            {report.topMissingSkills.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                No major gaps detected across your matching roles.
              </p>
            ) : (
              <div className="space-y-4">
                {report.topMissingSkills.map((gap, idx) => (
                  <div key={gap.skill} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono-data text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {gap.skill}
                      </span>
                      <span className="font-mono-data text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {gap.demandPct}% ({gap.demandCount.toLocaleString()} jobs)
                      </span>
                    </div>

                    <div className="w-full h-1.5 rounded-xs overflow-hidden" style={{ backgroundColor: 'var(--bg-recessed)' }}>
                      <div
                        className="h-full transition-all duration-300"
                        style={{
                          width: `${Math.max(8, Math.min(100, gap.demandPct))}%`,
                          backgroundColor: idx === 0 ? 'var(--accent)' : 'var(--text-muted)',
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>
                        {gap.unlocksCount > 0
                          ? `Boosts ${gap.unlocksCount} roles`
                          : 'Frequently paired with your stack'}
                      </span>
                      <button
                        type="button"
                        aria-pressed={activeSimulatedSkills.some(
                          (s) => s.toLowerCase() === gap.skill.toLowerCase(),
                        )}
                        onClick={() => toggleSimulatedSkill(gap.skill)}
                        className="font-mono-data text-xs font-semibold min-h-11 sm:min-h-0 px-1.5 sm:px-0 hover:underline"
                        style={{
                          color: activeSimulatedSkills.some(
                            (s) => s.toLowerCase() === gap.skill.toLowerCase(),
                          )
                            ? 'var(--warn-fg)'
                            : 'var(--accent-text)',
                        }}
                      >
                        {activeSimulatedSkills.some(
                          (s) => s.toLowerCase() === gap.skill.toLowerCase(),
                        )
                          ? 'Simulating ✓'
                          : '+ Simulate'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {isQuickStack ? (
            <Card className="p-5 space-y-3">
              <h2 className="font-editorial text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                Shareable readiness card
              </h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Upload your full PDF or TXT resume to generate an anonymized match &amp; gap summary card (zero personal details included).
              </p>
              <Button variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
                <Upload className="w-3.5 h-3.5" />
                <span>Upload full CV</span>
              </Button>
            </Card>
          ) : (
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-editorial text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  Shareable card
                </h2>
                <Chip>No personal info</Chip>
              </div>

            <div className="space-y-3 pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center justify-between font-mono-data text-xs">
                <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {candidate.roles[0]}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>
                  {report.totalJobsScanned.toLocaleString()} roles
                </span>
              </div>
              <p className="font-editorial text-base font-bold leading-snug text-balance" style={{ color: 'var(--text-primary)' }}>
                {report.verdictHeadline}
              </p>
              <p className="text-xs leading-relaxed text-pretty" style={{ color: 'var(--text-secondary)' }}>
                {report.shareOneLiner}
              </p>

              <div className="grid grid-cols-3 divide-x border-y text-center" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="py-2.5 px-2" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="font-mono-data text-base font-bold" style={{ color: 'var(--ok-fg)' }}>
                    {report.strongFitCount}
                  </div>
                  <div className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>Strong</div>
                </div>
                <div className="py-2.5 px-2" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="font-mono-data text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                    {report.goodFitCount}
                  </div>
                  <div className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>Good</div>
                </div>
                <div className="py-2.5 px-2" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="font-mono-data text-xs font-bold truncate pt-1" style={{ color: 'var(--text-primary)' }}>
                    {report.topMissingSkills[0]?.skill ?? 'None'}
                  </div>
                  <div className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>Top gap</div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button variant="primary" size="sm" onClick={handleDownloadPng} className="col-span-2">
                <Download className="w-3.5 h-3.5" />
                <span>Download PNG card</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={handleCopyImage}>
                <Share2 className="w-3.5 h-3.5" />
                <span>Copy image</span>
              </Button>
              <div className="grid grid-cols-2 gap-1.5">
                <Button variant="secondary" size="sm" onClick={handleCopyPostText} className="!px-2">
                  {shareFeedback?.includes('caption') ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>Post</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={handleCopyShareLink} className="!px-2">
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Link</span>
                </Button>
              </div>
            </div>

            {shareFeedback && (
              <p className="font-mono-data text-xs" style={{ color: 'var(--ok-fg)' }}>
                {shareFeedback}
              </p>
            )}
          </Card>
          )}
        </div>
      </section>

      {/* Quiet Accuracy Feedback */}
      <Card recessed className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
            Was this resume match accurate?
          </span>

          {feedbackSaved ? (
            <span className="font-mono-data" style={{ color: 'var(--ok-fg)' }}>
              Thanks for the feedback.
            </span>
          ) : (
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setVerdictVote('spot_on');
                  setFeedbackSaved(true);
                  trackEvent('feedback_submitted', { rating: 'spot_on' });
                }}
              >
                Spot on
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setVerdictVote('off')}>
                Needs work
              </Button>
            </div>
          )}
        </div>

        {verdictVote === 'off' && !feedbackSaved && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="text"
              value={verdictNote}
              onChange={(e) => setVerdictNote(e.target.value)}
              placeholder="What did we miss? (e.g. missed a skill or wrong role)"
              className="jp-input flex-1 !text-xs"
            />
            <Button variant="primary" size="sm" asChild className="shrink-0">
              <a
                href={`https://github.com/SAJAL-MALHOTRA/jobpilot/issues/new?title=${encodeURIComponent('Resume match feedback')}&body=${encodeURIComponent(verdictNote || 'What was off:')}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  trackEvent('feedback_submitted', { rating: 'off' });
                  setFeedbackSaved(true);
                }}
              >
                Open GitHub issue
              </a>
            </Button>
          </div>
        )}
      </Card>

      <BulletRewriteModal
        isOpen={isBulletLabOpen}
        onClose={() => setIsBulletLabOpen(false)}
        candidate={candidate}
        topMissingSkill={report.topMissingSkills[0]?.skill}
      />
    </div>
  );
};
