import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import { BorderBeam as LibrariesBorderBeam } from 'border-beam';
import type { CandidateResume, FeedStats, JobMatchResult, RealJob, RealityCheckReport } from '../types';
import { extractTextFromFile } from '../lib/pdfParser';
import { ALL_CANONICAL_SKILLS, buildCandidateResume, extractSkillsFromText } from '../lib/resumeDetector';
import { generateRealityCheck, SAMPLE_RESUMES } from '../lib/realityCheck';
import { downloadShareCard, renderShareCardBlob } from '../lib/shareCardCanvas';
import { trackEvent } from '../lib/analytics';
import { createShareLink } from '../lib/platformClient';
import { BulletRewriteModal } from './BulletRewriteModal';
import { SignalGauge } from './SignalGauge';
import { MatchBreakdown } from './MatchBreakdown';
import { VerifiedCompaniesStrip } from './VerifiedCompaniesStrip';
import { AgentThinkingLine, MatrixDotLoader, TextSwapLabel } from './ChatAgentTransitions';
import { Button, Card, Chip, TactileButton, Tooltip, TooltipContent, TooltipTrigger } from './ui';
import {
  BorderBeam,
  Marquee,
  NumberTicker,
  SpotlightCard,
} from './magicui';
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
} from 'lucide-react';

interface RealityCheckViewProps {
  candidate: CandidateResume | null;
  report: RealityCheckReport | null;
  jobs: RealJob[];
  totalJobs: number;
  feedStats?: FeedStats;
  fetchedAt: string;
  onSetCandidate: (resume: CandidateResume | null) => void;
  onAddSkill: (skill: string) => void;
  onRemoveSkill: (skill: string) => void;
  onGoToFeed: () => void;
  onFilterCompany?: (company: string) => void;
  onInspectMatch: (match: JobMatchResult) => void;
  onOpenTailorForJob: (jobId: string) => void;
  onOpenPrepForJob: (jobId: string) => void;
  onOpenOfferLab: () => void;
  onOpenPrivacy?: () => void;
}

function formatAgeShort(iso: string, refIso: string): string {
  const posted = Date.parse(iso);
  const ref = refIso ? Date.parse(refIso) : posted;
  if (Number.isNaN(posted) || Number.isNaN(ref)) return '';
  const days = Math.max(0, Math.floor((ref - posted) / 86_400_000));
  if (days === 0) return 'today';
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

export const RealityCheckView: React.FC<RealityCheckViewProps> = ({
  candidate,
  report,
  jobs,
  totalJobs,
  feedStats,
  fetchedAt,
  onSetCandidate,
  onAddSkill,
  onRemoveSkill,
  onGoToFeed,
  onFilterCompany,
  onInspectMatch,
  onOpenTailorForJob,
  onOpenPrepForJob,
  onOpenOfferLab,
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

  /** transitions.dev Recipe 12 — Error state shake with reflow replay & auto-revert */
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
    window.setTimeout(() => box.classList.remove('is-shaking'), shakeMs + 20);

    if (shakeRevertRef.current !== null) window.clearTimeout(shakeRevertRef.current);
    const hold = ms('--revert-hold', 3000);
    shakeRevertRef.current = window.setTimeout(() => {
      shakeRevertRef.current = null;
      wrap.classList.remove('is-error');
      box.classList.remove('is-error');
    }, shakeMs + hold);
  };

  const liveDetectedSkills = useMemo(
    () => (pasteText.trim().length > 1 ? extractSkillsFromText(pasteText) : []),
    [pasteText],
  );

  const formattedUpdated = fetchedAt
    ? new Date(fetchedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : 'latest snapshot';

  // Live sample result computed directly from public/jobs.json for the hero specimen card
  const heroSample = useMemo(() => {
    if (candidate || jobs.length === 0) return null;
    const preset = SAMPLE_RESUMES[0];
    const parsed = buildCandidateResume(preset.text, preset.label);
    const sampleReport = generateRealityCheck(parsed, jobs);
    const passed = sampleReport.signalAudit.filter((s) => s.passed).length;
    const relevantPool = Math.max(1, sampleReport.relevantPoolCount);
    const directEmailPool = Math.max(1, sampleReport.matches.filter((m) => Boolean(m.job.contactEmail)).length);
    const reach = Math.min(
      100,
      Math.round(((sampleReport.strongFitCount + sampleReport.goodFitCount * 0.5) / Math.max(1, relevantPool * 0.25)) * 100),
    );
    const proof = Math.round((passed / sampleReport.signalAudit.length) * 100);
    const stack = Math.min(100, Math.round((parsed.skills.length / 10) * 100));
    const access = Math.min(
      100,
      Math.round((sampleReport.directEmailFitCount / Math.max(1, directEmailPool * 0.35)) * 100),
    );
    const readiness = Math.round(reach * 0.4 + proof * 0.3 + stack * 0.2 + access * 0.1);
    return {
      preset,
      parsed,
      report: sampleReport,
      readiness,
      topMatch: sampleReport.matches[0] ?? null,
    };
  }, [candidate, jobs]);

  // Quiet strip of real, diverse recent roles directly from public/jobs.json
  const liveRoleStrip = useMemo(() => {
    if (candidate || jobs.length === 0) return [];
    const seenCompany = new Set<string>();
    const picked: RealJob[] = [];
    for (const job of jobs) {
      const key = job.company.trim().toLowerCase();
      if (!key || seenCompany.has(key)) continue;
      if (!job.skills || job.skills.length < 2) continue;
      seenCompany.add(key);
      picked.push(job);
      if (picked.length >= 16) break;
    }
    return picked;
  }, [candidate, jobs]);

  const handleFile = async (file: File) => {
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
  // STATE A: MAGIC UI + ACETERNITY LANDING — CENTERED HOOK + DROP ZONE
  // =========================================================================
  if (!candidate || !report) {
    const formattedJobs = totalJobs.toLocaleString();
    const atsBoards = feedStats?.atsBoardsActive ?? 160;
    const indiaCount = feedStats?.indiaCount ?? jobs.filter((j) => j.indiaOnSite).length;
    const roleRowTop = liveRoleStrip.slice(0, 8);
    const roleRowBottom = liveRoleStrip.slice(8, 16);

    const loadSamplePreset = (presetIdx: number) => {
      const sample = SAMPLE_RESUMES[presetIdx];
      if (!sample) return;
      const parsed = buildCandidateResume(sample.text, sample.label);
      trackEvent('resume_uploaded', { method: 'sample', sampleId: sample.id });
      trackEvent('report_viewed', { skills: parsed.skills.length });
      onSetCandidate(parsed);
    };

    const renderRoleCard = (job: RealJob) => (
      <button
        key={job.id}
        type="button"
        onClick={() => (onFilterCompany ? onFilterCompany(job.company) : onGoToFeed())}
        className="jp-card px-3.5 py-2.5 text-left hover:border-[var(--border-strong)] transition-colors shrink-0 w-72 space-y-1.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono-data text-[11px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
            {job.company}
          </span>
          <span className="font-mono-data text-[10px] shrink-0" style={{ color: 'var(--text-muted)' }}>
            {formatAgeShort(job.postedAt, fetchedAt)}
          </span>
        </div>
        <div className="text-xs font-medium truncate" style={{ color: 'var(--text-secondary)' }}>
          {job.title}
        </div>
        <div className="flex items-center gap-1 overflow-hidden">
          {(job.skills ?? []).slice(0, 3).map((sk) => (
            <Chip key={sk} className="whitespace-nowrap shrink-0">{sk}</Chip>
          ))}
        </div>
      </button>
    );

    return (
      <div className="overflow-x-clip">
        {/* FULL-BLEED CURVED HORIZON HERO EXTENDING SEAMLESSLY BEHIND TRANSPARENT HEADER (-mt-14 pt-14) */}
        <div className="jp-hero-horizon -mt-14 pt-14">
          <div className="max-w-[1600px] mx-auto px-4 sm:px-8 lg:px-12 pt-8 pb-10 sm:pt-11 sm:pb-12 space-y-7 animate-paper-reveal">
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
                    className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono-data text-[11.5px]"
                    style={{
                      backgroundColor: '#0A0E17',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      color: 'rgba(255, 255, 255, 0.88)',
                    }}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#60A5FA] shrink-0" aria-hidden="true" />
                    <span className="font-semibold text-white">
                      <NumberTicker value={totalJobs} /> live roles
                    </span>
                    <span className="text-white/30" aria-hidden="true">·</span>
                    <span className="text-white/75">{atsBoards} ATS boards + HN</span>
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
                className="text-sm sm:text-[16px] leading-relaxed max-w-xl mx-auto"
                style={{ color: 'rgba(255, 255, 255, 0.8)' }}
              >
                Chat your stack, paste your resume, or drop a PDF. Matched locally against{' '}
                <span className="font-semibold text-white">
                  {formattedJobs} live roles
                </span>{' '}
                from {atsBoards} public ATS boards and HN — 0 KB uploaded.
              </p>
            </section>

            {/* 2. HERO CHATBOX COMPOSER + TRANSITIONS.DEV AGENT TRANSITIONS + TACTILE BUTTON */}
            <motion.section
              initial={
                prefersReducedMotion
                  ? false
                  : { opacity: 0, y: 18, scale: 0.985, filter: 'blur(6px)' }
              }
              animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
              transition={{ duration: 0.46, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-3xl mx-auto space-y-2.5"
            >
              <div ref={chatWrapRef} className="t-input-wrap space-y-2.5">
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
                  <BorderBeam
                    size={170}
                    duration={9}
                    borderWidth={1.5}
                    colorFrom="#93C5FD"
                    colorTo="#1D4ED8"
                  />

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
                    className="px-3.5 py-2.5 sm:px-4 border-t flex flex-wrap items-center justify-between gap-2.5"
                    style={{
                      backgroundColor: 'var(--bg-recessed)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {isParsing || chatStatus === 'loading' ? (
                      <div className="flex items-center gap-2.5 py-1">
                        <MatrixDotLoader variant="twinkle" />
                        <AgentThinkingLine
                          className="font-mono-data text-xs font-medium"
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
                      <div className="flex items-center">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              disabled={isParsing || chatStatus !== 'idle'}
                              aria-label="Attach PDF or TXT resume"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-transparent transition-transform hover:scale-[1.06] active:scale-[0.94] disabled:opacity-50"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="20"
                                height="20"
                                fill="none"
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                                className="w-5 h-5 shrink-0"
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
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>Attach PDF or TXT resume</TooltipContent>
                        </Tooltip>
                      </div>
                    )}

                    <div className="flex items-center gap-3 ml-auto">
                      {!(isParsing || chatStatus === 'loading') && liveDetectedSkills.length > 0 && (
                        <TextSwapLabel
                          text={`${liveDetectedSkills.length} skill${liveDetectedSkills.length === 1 ? '' : 's'} detected`}
                          className="font-mono-data text-[11px] hidden sm:inline-block"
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
                </div>

                {/* transitions.dev Recipe 12 — Auto-reverting error message */}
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
                  className="text-xs font-medium inline-flex items-center gap-1 hover:underline underline-offset-4"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span>Or browse all {formattedJobs} open roles directly</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </motion.section>
          </div>
        </div>

        {/* FULL-BLEED MARQUEES (EDGE-TO-EDGE — ZERO EMPTY SIDE MARGINS ON WIDE MONITORS) */}
        <div className="w-full pt-2 pb-8 sm:pt-4 sm:pb-10 space-y-8">
          {/* 3. VERIFIED HIRING STARTUPS MARQUEE (FULL-BLEED) */}
          <VerifiedCompaniesStrip
            jobs={jobs}
            onFilterCompany={onFilterCompany}
            onGoToFeed={onGoToFeed}
          />

          {/* 4. DUAL-ROW OPPOSING MAGIC UI MARQUEE OF REAL ROLES (FULL-BLEED) */}
          {liveRoleStrip.length > 0 && (
            <section className="space-y-3" aria-label="Recent roles from the live feed">
              <div className="max-w-[1600px] mx-auto px-4 sm:px-8 lg:px-12 flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono-data text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Actual roles in current feed snapshot ({formattedUpdated}) · click to filter
                </div>
                <button
                  type="button"
                  onClick={onGoToFeed}
                  className="font-mono-data text-[11px] hover:underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  View all {formattedJobs} →
                </button>
              </div>

              <div className="w-full space-y-2.5">
                <Marquee durationSeconds={46} pauseOnHover>
                  {roleRowTop.map(renderRoleCard)}
                </Marquee>
                {roleRowBottom.length > 0 && (
                  <Marquee durationSeconds={50} reverse pauseOnHover>
                    {roleRowBottom.map(renderRoleCard)}
                  </Marquee>
                )}
              </div>
            </section>
          )}
        </div>

        {/* LOWER CONTENT — WIDE FLUID max-w-[1600px] GRID ALIGNED WITH HEADER & FOOTER */}
        <div className="max-w-[1600px] mx-auto px-4 sm:px-8 lg:px-12 pt-2 pb-12 sm:pb-16 space-y-10">

          {/* 4B. HOW IT WORKS — HONEST 3-STEP LOCAL PIPELINE (UNIFIED max-w-6xl GRID) */}
          <section id="how-it-works" className="scroll-mt-20 space-y-4" aria-label="How JobPilot works">
            <div className="space-y-1">
              <div className="font-mono-data text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                How it works
              </div>
              <h2 className="font-editorial text-xl sm:text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                Three deterministic steps. Zero server uploads.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {
                  step: '01',
                  title: 'Chat your stack or drop a PDF',
                  body: 'Type your stack, paste your CV, or drop a PDF. pdfjs-dist extracts text inside a local browser Web Worker — 0 KB ever leaves your tab.',
                },
                {
                  step: '02',
                  title: 'Score against live ATS boards',
                  body: `Your skills and role focus are scored transparently against ${formattedJobs} real openings from ${atsBoards} public Greenhouse, Lever, Ashby, and HN boards.`,
                },
                {
                  step: '03',
                  title: 'Close gaps & reach teams directly',
                  body: 'See missing skills ranked by live demand, tailor a fact-locked single-column ATS resume, drill interview gaps, and copy direct outreach drafts.',
                },
              ].map((item) => (
                <SpotlightCard key={item.step} spotlightRadius={240} className="p-5 space-y-2">
                  <div className="font-mono-data text-xs font-semibold" style={{ color: 'var(--accent-text)' }}>
                    {item.step}
                  </div>
                  <h3 className="font-editorial text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                    {item.title}
                  </h3>
                  <p className="text-xs sm:text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {item.body}
                  </p>
                </SpotlightCard>
              ))}
            </div>
          </section>

          {/* 5. REAL-DATA LIVE SAMPLE RESULT CARD (UNIFIED max-w-6xl GRID RAIL) */}
          {heroSample && (
            <section id="examples" className="scroll-mt-20" aria-label="Sample match output from live feed">
              <SpotlightCard className="p-5 sm:p-6">
                <div className="space-y-5">
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-data text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
                        What you get in 2 seconds · Live sample output
                      </span>
                      <Chip>{heroSample.preset.label}</Chip>
                    </div>
                    <TactileButton
                      size="sm"
                      flashSuccessMs={450}
                      successLabel="Success"
                      onClick={() => {
                        window.setTimeout(() => loadSamplePreset(0), 260);
                      }}
                    >
                      <span>Inspect full sample report</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </TactileButton>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                    {/* Left 6 cols: Fit summary + #1 live match */}
                    <div className="md:col-span-6 space-y-3.5">
                      <div className="grid grid-cols-3 gap-2">
                        <div
                          className="rounded-md border p-3"
                          style={{ backgroundColor: 'var(--bg-recessed)', borderColor: 'var(--border-subtle)' }}
                        >
                          <div className="font-mono-data text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>
                            Readiness
                          </div>
                          <div className="font-mono-data text-xl font-bold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                            <NumberTicker value={heroSample.readiness} />
                            <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>/100</span>
                          </div>
                        </div>
                        <div
                          className="rounded-md border p-3"
                          style={{ backgroundColor: 'var(--ok-bg)', borderColor: 'var(--ok-border)' }}
                        >
                          <div className="font-mono-data text-[10px] uppercase" style={{ color: 'var(--ok-fg)' }}>
                            Strong fit
                          </div>
                          <div className="font-mono-data text-xl font-bold mt-0.5" style={{ color: 'var(--ok-fg)' }}>
                            <NumberTicker value={heroSample.report.strongFitCount} delay={0.08} />
                          </div>
                        </div>
                        <div
                          className="rounded-md border p-3"
                          style={{ backgroundColor: 'var(--bg-recessed)', borderColor: 'var(--border-subtle)' }}
                        >
                          <div className="font-mono-data text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>
                            Good fit
                          </div>
                          <div className="font-mono-data text-xl font-bold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                            <NumberTicker value={heroSample.report.goodFitCount} delay={0.14} />
                          </div>
                        </div>
                      </div>

                      {heroSample.topMatch && (
                        <div
                          className="rounded-md border p-3.5 space-y-1"
                          style={{ backgroundColor: 'var(--bg-recessed)', borderColor: 'var(--border-subtle)' }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-data text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>
                              #1 Match Today
                            </span>
                            <Chip variant="ok">{heroSample.topMatch.score}% fit</Chip>
                          </div>
                          <div className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                            {heroSample.topMatch.job.company} · {heroSample.topMatch.job.title}
                          </div>
                          <div className="font-mono-data text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                            {heroSample.topMatch.reasonLine}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Right 6 cols: Top 3 missing skills ranked by live demand */}
                    <div className="md:col-span-6 space-y-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                          Top missing skills by live demand
                        </span>
                        <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          n = {heroSample.report.relevantPoolCount.toLocaleString()} relevant roles
                        </span>
                      </div>

                      <div className="space-y-3">
                        {heroSample.report.topMissingSkills.map((gap, idx) => (
                          <div key={gap.skill} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-mono-data font-medium" style={{ color: 'var(--text-primary)' }}>
                                {gap.skill}
                              </span>
                              <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {gap.demandPct}% ({gap.demandCount.toLocaleString()} roles)
                              </span>
                            </div>
                            <div
                              className="w-full h-1.5 rounded-xs overflow-hidden"
                              style={{ backgroundColor: 'var(--bg-recessed)' }}
                            >
                              <motion.div
                                initial={{ scaleX: 0 }}
                                whileInView={{ scaleX: 1 }}
                                viewport={{ once: true, margin: '-20px' }}
                                transition={{ duration: 0.65, delay: idx * 0.08, ease: [0.16, 1, 0.3, 1] }}
                                className="h-full origin-left"
                                style={{
                                  width: `${Math.max(8, Math.min(100, gap.demandPct))}%`,
                                  backgroundColor: idx === 0 ? 'var(--accent)' : 'var(--text-primary)',
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </SpotlightCard>
            </section>
          )}

          {/* 6. 4-CELL SPOTLIGHT BENTO SPEC STRIP (UNIFIED max-w-6xl GRID RAIL) */}
          <section aria-label="Feed snapshot specifications">
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <SpotlightCard spotlightRadius={210} className="p-4">
                <dt className="font-mono-data text-[10.5px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Roles in snapshot
                </dt>
                <dd className="font-mono-data text-xl sm:text-2xl font-bold mt-1" style={{ color: 'var(--text-primary)' }}>
                  <NumberTicker value={totalJobs} />
                </dd>
              </SpotlightCard>

              <SpotlightCard spotlightRadius={210} className="p-4">
                <dt className="font-mono-data text-[10.5px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Public ATS boards
                </dt>
                <dd className="font-mono-data text-xl sm:text-2xl font-bold mt-1" style={{ color: 'var(--text-primary)' }}>
                  <NumberTicker value={atsBoards} delay={0.06} />
                  <span className="text-sm font-medium ml-1" style={{ color: 'var(--text-muted)' }}>+ HN</span>
                </dd>
              </SpotlightCard>

              <SpotlightCard spotlightRadius={210} className="p-4">
                <dt className="font-mono-data text-[10.5px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  India on-site roles
                </dt>
                <dd className="font-mono-data text-xl sm:text-2xl font-bold mt-1" style={{ color: 'var(--text-primary)' }}>
                  <NumberTicker value={indiaCount} delay={0.12} />
                </dd>
              </SpotlightCard>

              <SpotlightCard spotlightRadius={210} className="p-4">
                <dt className="font-mono-data text-[10.5px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Resume bytes uploaded
                </dt>
                <dd className="font-mono-data text-xl sm:text-2xl font-bold mt-1" style={{ color: 'var(--ok-fg)' }}>
                  0 KB
                </dd>
              </SpotlightCard>
            </dl>
          </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STATE B: EDITORIAL SPEC-SHEET MATCH REPORT
  // =========================================================================
  const topPreviewMatches = report.matches.slice(0, 5);
  const topMatchId = topPreviewMatches[0]?.job.id ?? '';
  const passedSignals = report.signalAudit.filter((s) => s.passed).length;

  const relevantPool = Math.max(1, report.relevantPoolCount);
  const directEmailPool = Math.max(1, report.matches.filter((m) => Boolean(m.job.contactEmail)).length);
  const reachScore = Math.min(
    100,
    Math.round(((report.strongFitCount + report.goodFitCount * 0.5) / Math.max(1, relevantPool * 0.25)) * 100),
  );
  const proofScore = Math.round((passedSignals / report.signalAudit.length) * 100);
  const stackScore = Math.min(100, Math.round((candidate.skills.length / 10) * 100));
  const accessScore = Math.min(
    100,
    Math.round((report.directEmailFitCount / Math.max(1, directEmailPool * 0.35)) * 100),
  );
  const compositeReadiness = Math.round(reachScore * 0.4 + proofScore * 0.3 + stackScore * 0.2 + accessScore * 0.1);
  const dialLabel =
    compositeReadiness >= 75 ? 'Strong standing' : compositeReadiness >= 50 ? 'Competitive' : 'Room to grow';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-6 animate-paper-reveal">
      {/* Top Action Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="inline-flex items-center gap-2 font-mono-data text-xs" style={{ color: 'var(--text-secondary)' }}>
          <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ok-fg)' }} />
          <span>
            Local parse · <strong style={{ color: 'var(--text-primary)' }}>{candidate.sourceLabel}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setParseWarning(null);
              onSetCandidate(null);
            }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Upload new CV</span>
          </Button>

          <Button variant="primary" size="sm" onClick={onGoToFeed}>
            <span>Explore {report.strongFitCount + report.goodFitCount} matches</span>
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

      {/* LEAD WITH REAL BEST-FIT MATCHES + SIGNATURE MATCH BREAKDOWN */}
      <Card className="overflow-hidden">
        <div
          className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h1 className="font-editorial text-xl sm:text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>
              Your top startup matches today
            </h1>
            <p className="font-mono-data text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Deterministic score: up to 72 pts skill overlap + 18 pts role fit + 8 pts depth (clamped 8–98)
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={onGoToFeed}>
            <span>All {report.totalJobsScanned.toLocaleString()} roles</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </div>

        <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
          {topPreviewMatches.map((m) => (
            <div
              key={m.job.id}
              onClick={() => onInspectMatch(m)}
              className="p-5 hover:bg-[var(--bg-hover)] transition-colors space-y-3 cursor-pointer"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="font-mono-data text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {m.job.company}
                    </span>
                    <span style={{ color: 'var(--border-strong)' }}>/</span>
                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {m.job.title}
                    </span>
                    {m.job.salary && <Chip>{m.job.salary}</Chip>}
                  </div>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {m.job.location || 'Remote'} · {m.reasonLine}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <Button variant="secondary" size="sm" onClick={() => onOpenTailorForJob(m.job.id)}>
                    Tailor CV
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => onOpenPrepForJob(m.job.id)}>
                    Prep
                  </Button>
                </div>
              </div>

              <MatchBreakdown match={m} compact />
            </div>
          ))}
        </div>
      </Card>

      {/* SUMMARY, EDITABLE STACK & READINESS GAUGE */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <Card className="lg:col-span-8 p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip variant="accent">{candidate.roles[0]}</Chip>
              {candidate.yearsOfExperience !== null && <Chip>~{candidate.yearsOfExperience} yrs exp</Chip>}
              <Chip>{candidate.skills.length} skills extracted</Chip>
            </div>

            <h2 className="font-editorial text-2xl sm:text-3xl font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>
              {report.verdictHeadline}
            </h2>

            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {report.verdictSubline}
            </p>
          </div>

          {/* Editable Monospace Skills Bar */}
          <div className="space-y-2.5 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Extracted stack — edit to recalculate matches live
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {candidate.skills.map((skill) => (
                <span key={skill} className="jp-chip">
                  <span>{skill}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveSkill(skill)}
                    className="hover:opacity-100 opacity-65"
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
                  placeholder="+ Add skill"
                  className="jp-input !w-28 focus:!w-40 !py-1 !px-2.5 !text-xs font-mono-data transition-all"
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
          </div>

          {/* Studio Shortcuts */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button variant="secondary" size="sm" onClick={() => topMatchId && onOpenTailorForJob(topMatchId)}>
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>ATS Resume Tailor</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => topMatchId && onOpenPrepForJob(topMatchId)}>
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
          <SignalGauge
            score={compositeReadiness}
            label={dialLabel}
            editionNumber={report.editionNumber}
            formulaNote={`Formula: 40% feed reach (${reachScore}) + 30% CV checks (${proofScore}) + 20% stack depth (${stackScore}) + 10% direct-email fits (${accessScore}), scaled to n=${relevantPool.toLocaleString()} relevant roles.`}
            axes={[
              { code: '', label: 'Reach (40%)', value: reachScore, readout: `${report.strongFitCount}S · ${report.goodFitCount}G` },
              { code: '', label: 'Checks (30%)', value: proofScore, readout: `${passedSignals}/4` },
              { code: '', label: 'Stack (20%)', value: stackScore, readout: `${candidate.skills.length}/10` },
              { code: '', label: 'Emails (10%)', value: accessScore, readout: `${report.directEmailFitCount}/${directEmailPool}` },
            ]}
          />
        </div>
      </section>

      {/* AUDIT, ROLES, MISSING SKILLS & SHARE CARD */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-6">
          {/* Next Step */}
          <Card recessed className="p-5 space-y-1.5">
            <div className="font-mono-data text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--accent-text)' }}>
              Highest-leverage next step
            </div>
            <h2 className="font-editorial text-lg sm:text-xl font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
              {report.nextStepTitle}
            </h2>
            <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {report.nextStepBody}
            </p>
          </Card>

          {/* Roles That Fit */}
          <Card className="p-5 space-y-4">
            <h2 className="font-editorial text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
              Roles matching your profile
            </h2>
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {report.topRoles.map((item) => (
                <div key={item.role} className="py-3 first:pt-0 last:pb-0 space-y-1" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {item.role}
                    </span>
                    <Chip variant="ok">{item.matchingJobsCount} matches</Chip>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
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
              <Button variant="secondary" size="sm" onClick={() => setIsBulletLabOpen(true)}>
                <PenLine className="w-3.5 h-3.5" />
                <span>Improve bullets</span>
              </Button>
            </div>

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
          </Card>
        </div>

        {/* RIGHT 5 COLS: TOP MISSING SKILLS + ANONYMIZED SHARE CARD */}
        <div className="lg:col-span-5 space-y-6">
          <Card className="p-5 space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-editorial text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                Top skills to add next
              </h2>
              <span className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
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
                        onClick={() => onAddSkill(gap.skill)}
                        className="font-mono-data text-[11px] font-semibold hover:underline"
                        style={{ color: 'var(--accent-text)' }}
                      >
                        + Simulate
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-editorial text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                Shareable card
              </h2>
              <Chip>No personal info</Chip>
            </div>

            <div
              className="rounded-md border p-4 space-y-3"
              style={{
                backgroundColor: 'var(--bg-recessed)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center justify-between font-mono-data text-[11px]">
                <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {candidate.roles[0]}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>
                  {report.totalJobsScanned.toLocaleString()} roles
                </span>
              </div>
              <p className="font-editorial text-base font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
                {report.verdictHeadline}
              </p>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {report.shareOneLiner}
              </p>

              <div className="grid grid-cols-3 gap-2 pt-2.5 border-t text-center" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="p-2 rounded-sm border" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                  <div className="font-mono-data text-base font-bold" style={{ color: 'var(--ok-fg)' }}>
                    {report.strongFitCount}
                  </div>
                  <div className="font-mono-data text-[10px]" style={{ color: 'var(--text-muted)' }}>Strong</div>
                </div>
                <div className="p-2 rounded-sm border" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                  <div className="font-mono-data text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                    {report.goodFitCount}
                  </div>
                  <div className="font-mono-data text-[10px]" style={{ color: 'var(--text-muted)' }}>Good</div>
                </div>
                <div className="p-2 rounded-sm border" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                  <div className="font-mono-data text-xs font-bold truncate pt-1" style={{ color: 'var(--text-primary)' }}>
                    {report.topMissingSkills[0]?.skill ?? 'None'}
                  </div>
                  <div className="font-mono-data text-[10px]" style={{ color: 'var(--text-muted)' }}>Top gap</div>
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
