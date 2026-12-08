import React, { useState, useRef } from 'react';
import { motion } from 'motion/react';
import type { CandidateResume, FeedStats, JobMatchResult, RealJob, RealityCheckReport } from '../types';
import { extractTextFromFile } from '../lib/pdfParser';
import { ALL_CANONICAL_SKILLS, buildCandidateResume } from '../lib/resumeDetector';
import { SAMPLE_RESUMES } from '../lib/realityCheck';
import { downloadShareCard, renderShareCardBlob } from '../lib/shareCardCanvas';
import { trackEvent } from '../lib/analytics';
import { createShareLink } from '../lib/platformClient';
import { blurRiseProps, EASE_EXPO, softRiseProps } from '../lib/motionTokens';
import { BulletRewriteModal } from './BulletRewriteModal';
import { SignalGauge } from './SignalGauge';
import { MotionShowcaseSection } from './MotionShowcaseSection';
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
  RotateCcw,
  FileText,
  Share2,
  Link2,
  PenLine,
  SlidersHorizontal,
  BookOpen,
  Scale,
  Briefcase,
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
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseWarning, setParseWarning] = useState<string | null>(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [skillInput, setSkillInput] = useState('');
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [verdictVote, setVerdictVote] = useState<'spot_on' | 'off' | null>(null);
  const [verdictNote, setVerdictNote] = useState('');
  const [feedbackSaved, setFeedbackSaved] = useState(false);
  const [isBulletLabOpen, setIsBulletLabOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const formattedUpdated = fetchedAt
    ? new Date(fetchedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : 'today';

  const handleFile = async (file: File) => {
    setParseError(null);
    setParseWarning(null);
    setIsParsing(true);
    try {
      const result = await extractTextFromFile(file);
      if (result.isLikelyScanned) {
        setParseError(
          'This PDF looks like a scanned image without selectable text. Paste your resume text below instead — takes 3 seconds.',
        );
        setShowPasteBox(true);
        return;
      }
      const warnings: string[] = [];
      if (result.hasMultiColumnLayout) {
        warnings.push('Multi-column PDF layout detected — side-by-side text may merge across lines; verify your extracted skills below or paste plain text.');
      }
      if (result.isLikelyNonEnglish) {
        warnings.push('Non-English text detected — standard tech keywords still match, while years of experience and metric checks are tuned for English resumes.');
      }
      if (warnings.length > 0) setParseWarning(warnings.join(' '));
      const parsed = buildCandidateResume(result.text, file.name);
      trackEvent('resume_uploaded', { method: 'file', skills: parsed.skills.length });
      trackEvent('report_viewed', { skills: parsed.skills.length });
      onSetCandidate(parsed);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Could not read that file. Try pasting your resume text.');
      setShowPasteBox(true);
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
      setParseError('Paste at least a few lines of your resume (experience, projects, or skills).');
      return;
    }
    setParseError(null);
    const parsed = buildCandidateResume(trimmed, 'Pasted resume');
    trackEvent('resume_uploaded', { method: 'paste', skills: parsed.skills.length });
    trackEvent('report_viewed', { skills: parsed.skills.length });
    onSetCandidate(parsed);
    setShowPasteBox(false);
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
        setShareFeedback('Card image copied — paste into LinkedIn, X, or WhatsApp');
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
  // STATE A: MOTION-DESIGNED APPLE / STRIPE / MOTIONSITES HERO FRONT DOOR
  // =========================================================================
  if (!candidate || !report) {
    const formattedJobs = totalJobs.toLocaleString();
    const runDefaultSample = () => {
      const sample = SAMPLE_RESUMES[0];
      const parsed = buildCandidateResume(sample.text, sample.label);
      trackEvent('resume_uploaded', { method: 'sample', sampleId: sample.id });
      trackEvent('report_viewed', { skills: parsed.skills.length });
      onSetCandidate(parsed);
    };

    return (
      <div className="hero-sky-wash">
        <div className="max-w-5xl mx-auto px-5 sm:px-8 pt-10 pb-20 sm:pt-16 sm:pb-24 space-y-12">
          {/* Choreographed Calm Hero */}
          <div className="text-center space-y-5 max-w-4xl mx-auto">
            <motion.div
              {...softRiseProps(0.02, 10)}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/90 backdrop-blur-xs border border-slate-200/90 shadow-xs text-xs text-slate-600"
            >
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold text-[11px]">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-600" />
                Live
              </span>
              <span className="tabular-nums">
                {formattedJobs} startup roles · {feedStats?.atsBoardsActive ?? 160} public ATS boards · updated{' '}
                {formattedUpdated}
              </span>
            </motion.div>

            <h1 className="font-editorial text-[clamp(34px,4.6vw,60px)] font-bold text-slate-900 leading-[1.06] tracking-[-0.035em]">
              <motion.span {...blurRiseProps(0.08, 20)} className="block">
                Drop your CV.
              </motion.span>
              <motion.span {...blurRiseProps(0.18, 20)} className="block md:whitespace-nowrap">
                See which startups <span className="text-blue-600">actually fit</span>.
              </motion.span>
            </h1>

            <motion.p
              {...softRiseProps(0.3, 14)}
              className="text-base sm:text-lg text-slate-500 leading-relaxed max-w-xl mx-auto"
            >
              Match your real resume privately against live engineering roles, spot the exact skills
              holding you back, and tailor every application without spam bots.
            </motion.p>

            {/* Primary Hero Pills */}
            <motion.div
              {...softRiseProps(0.4, 14)}
              className="flex flex-wrap items-center justify-center gap-3 pt-1"
            >
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="group btn-primary-motion px-6 py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <Upload className="w-4 h-4" />
                <span>Match my resume</span>
                <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </button>

              <button
                type="button"
                onClick={onGoToFeed}
                className="px-5 py-3 rounded-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/90 text-sm font-semibold shadow-xs inline-flex items-center gap-2 transition-all active:scale-[0.98]"
              >
                <Briefcase className="w-4 h-4 text-slate-400" />
                <span className="tabular-nums">Browse {formattedJobs} jobs</span>
              </button>
            </motion.div>
          </div>

          {/* Crisp Floating White Dropzone Stage */}
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.72, delay: 0.46, ease: EASE_EXPO }}
            className="max-w-2xl mx-auto space-y-4"
          >
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`relative overflow-hidden group cursor-pointer rounded-3xl border-2 border-dashed p-9 sm:p-11 text-center transition-all duration-300 bg-white shadow-[0_2px_8px_rgba(15,23,42,0.03),0_18px_44px_rgba(15,23,42,0.055)] ${
                isDragging
                  ? 'border-blue-500 bg-blue-50/40 scale-[1.01]'
                  : 'border-slate-200 hover:border-blue-400 hover:shadow-[0_4px_12px_rgba(15,23,42,0.04),0_22px_50px_rgba(37,99,235,0.08)]'
              }`}
            >
              {(isDragging || isParsing) && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-blue-500/0 via-blue-500/15 to-blue-500/0 animate-scan-beam"
                />
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.txt,.md,application/pdf,text/plain"
                onChange={handleFileInputChange}
                className="hidden"
              />

              <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-4 transition-transform duration-300 ease-out group-hover:-translate-y-0.5 group-hover:scale-105">
                <FileText className="w-6 h-6" />
              </div>

              <h2 className="font-editorial text-xl sm:text-2xl font-bold text-slate-900">
                {isParsing ? 'Reading your PDF privately…' : 'Drop your resume here'}
              </h2>
              <p className="text-sm text-slate-500 mt-1.5">
                PDF, TXT, or Markdown · click to browse
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Best with single-column English PDFs · scanned or multi-column resumes can be pasted below
              </p>

              <div className="mt-5 flex items-center justify-center gap-2 text-xs text-emerald-700 font-medium">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Private by design — your resume never leaves your browser</span>
              </div>
            </div>

            {/* Cleanly Centered Sample Chips + Paste Toggle */}
            <div className="flex flex-col items-center gap-2.5 text-xs text-slate-500">
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <span className="text-slate-400 mr-0.5">Try a sample:</span>
                {SAMPLE_RESUMES.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => {
                      const parsed = buildCandidateResume(sample.text, sample.label);
                      trackEvent('resume_uploaded', { method: 'sample', sampleId: sample.id });
                      trackEvent('report_viewed', { skills: parsed.skills.length });
                      onSetCandidate(parsed);
                    }}
                    className="px-3 py-1.5 rounded-full bg-slate-100/90 hover:bg-blue-50 hover:text-blue-700 text-slate-700 font-medium transition-colors"
                  >
                    {sample.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowPasteBox((v) => !v)}
                  className="px-3 py-1.5 rounded-full text-blue-600 hover:bg-blue-50 font-medium transition-colors"
                >
                  {showPasteBox ? 'Hide paste box' : 'Or paste text'}
                </button>
              </div>
            </div>

            {parseError && (
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200/80 text-xs text-amber-800 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>{parseError}</span>
              </div>
            )}

            {showPasteBox && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, ease: EASE_EXPO }}
                className="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-3"
              >
                <textarea
                  rows={7}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Paste your resume text here (experience, projects, skills)…"
                  className="w-full text-sm text-slate-900 placeholder-slate-400 bg-transparent outline-none resize-y leading-relaxed"
                />
                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <span className="text-xs text-slate-400">
                    {pasteText.trim() ? `${pasteText.trim().split(/\s+/).length} words` : 'Paste text to analyze'}
                  </span>
                  <button
                    type="button"
                    onClick={handleAnalyzePaste}
                    className="px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>Match resume</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            )}
          </motion.div>

          {/* MotionSites Interactive Product Showcase + Live Marquee + Count-Up Proof */}
          <MotionShowcaseSection
            jobs={jobs}
            totalJobs={totalJobs}
            feedStats={feedStats}
            onFilterCompany={(company) => {
              if (onFilterCompany) onFilterCompany(company);
              else onGoToFeed();
            }}
            onTrySample={runDefaultSample}
          />
        </div>
      </div>
    );
  }

  // =========================================================================
  // STATE B: CLEAN STRIPE / APPLE RESUME MATCH REPORT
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
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-8 animate-paper-reveal">
      {/* Clean Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 text-xs text-slate-500">
          <Lock className="w-3.5 h-3.5 text-emerald-600" />
          <span>
            Analyzed locally from <strong className="text-slate-900 font-semibold">{candidate.sourceLabel}</strong>
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setParseWarning(null);
              onSetCandidate(null);
            }}
            className="px-3.5 py-2 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
            <span>Upload new CV</span>
          </button>

          <button
            type="button"
            onClick={onGoToFeed}
            className="px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Explore {report.strongFitCount + report.goodFitCount} matches</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {parseWarning && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200/80 text-xs text-amber-900 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>{parseWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => setParseWarning(null)}
            className="text-amber-700 hover:text-amber-900 p-0.5"
            aria-label="Dismiss parsing warning"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* HERO SUMMARY CARD + CIRCULAR READINESS RING */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 card-clean p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <div className="inline-flex flex-wrap items-center gap-2 text-xs font-medium text-blue-700 bg-blue-50 px-3 py-1 rounded-full">
              <span>{candidate.roles[0]}</span>
              {candidate.yearsOfExperience !== null && <span>· ~{candidate.yearsOfExperience} yrs exp</span>}
              <span>· {candidate.skills.length} skills found</span>
            </div>

            <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-slate-900 leading-tight">
              {report.verdictHeadline}
            </h1>

            <p className="text-sm sm:text-base text-slate-500 leading-relaxed">{report.verdictSubline}</p>
          </div>

          {/* Editable Skills Pill Bar */}
          <div className="space-y-2.5 pt-4 border-t border-slate-100">
            <span className="text-xs font-medium text-slate-400">
              Your skills — add or remove to recalculate matches live
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {candidate.skills.map((skill) => (
                <span
                  key={skill}
                  className="inline-flex items-center gap-1 pl-3 pr-2 py-1 rounded-full bg-slate-100 text-xs font-medium text-slate-800"
                >
                  <span>{skill}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveSkill(skill)}
                    className="p-0.5 text-slate-400 hover:text-slate-800 transition-colors"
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
                  className="w-28 focus:w-40 transition-all px-3 py-1 rounded-full border border-dashed border-slate-300 focus:border-blue-500 bg-white text-xs text-slate-900 placeholder-slate-400 outline-none"
                />
                {skillInput.trim() && availableSuggestions.length > 0 && (
                  <div className="absolute left-0 top-full mt-1.5 w-48 rounded-xl bg-white border border-slate-200 shadow-lg z-30 py-1 overflow-hidden">
                    {availableSuggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          onAddSkill(s);
                          setSkillInput('');
                        }}
                        className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center justify-between"
                      >
                        <span>{s}</span>
                        <Plus className="w-3 h-3 text-blue-600" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Clean Pro Action Shortcuts */}
          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => topMatchId && onOpenTailorForJob(topMatchId)}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-blue-400" />
              <span>Tailor ATS Resume</span>
            </button>

            <button
              type="button"
              onClick={() => topMatchId && onOpenPrepForJob(topMatchId)}
              className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-blue-600" />
              <span>Prep Interview Gaps</span>
            </button>

            <button
              type="button"
              onClick={onOpenOfferLab}
              className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Scale className="w-3.5 h-3.5 text-blue-600" />
              <span>Compare Offers</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-4">
          <SignalGauge
            score={compositeReadiness}
            label={dialLabel}
            editionNumber={report.editionNumber}
            formulaNote={`Formula: 40% feed reach (${reachScore}) + 30% CV checks (${proofScore}) + 20% stack depth (${stackScore}) + 10% direct-email fits (${accessScore}), scaled to n=${relevantPool.toLocaleString()} relevant roles.`}
            axes={[
              { code: '', label: 'Feed reach (40%)', value: reachScore, readout: `${report.strongFitCount}S · ${report.goodFitCount}G` },
              { code: '', label: 'CV checks (30%)', value: proofScore, readout: `${passedSignals}/4` },
              { code: '', label: 'Stack depth (20%)', value: stackScore, readout: `${candidate.skills.length}/10` },
              { code: '', label: 'Direct emails (10%)', value: accessScore, readout: `${report.directEmailFitCount}/${directEmailPool}` },
            ]}
          />
        </div>
      </section>

      {/* SECOND SECTION: 2-Column Clean Cards */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT 7 COLS */}
        <div className="lg:col-span-7 space-y-6">
          {/* Next Step Card */}
          <div className="rounded-2xl bg-blue-50/70 border border-blue-100 p-6 space-y-2">
            <span className="text-xs font-semibold text-blue-700">Recommended next step</span>
            <h2 className="font-editorial text-xl sm:text-2xl font-bold text-slate-900 leading-snug">
              {report.nextStepTitle}
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">{report.nextStepBody}</p>
          </div>

          {/* Best-Fit Roles */}
          <div className="card-clean p-6 space-y-4">
            <h2 className="font-editorial text-lg font-bold text-slate-900">Roles that fit your resume</h2>
            <div className="divide-y divide-slate-100">
              {report.topRoles.map((item) => (
                <div key={item.role} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-slate-900">{item.role}</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold shrink-0">
                      {item.matchingJobsCount} matches
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">{item.note}</p>
                </div>
              ))}
            </div>
          </div>

          {/* 4-Point Resume Checklist */}
          <div className="card-clean p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-editorial text-lg font-bold text-slate-900">Resume signal check</h2>
              <button
                type="button"
                onClick={() => setIsBulletLabOpen(true)}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1.5"
              >
                <PenLine className="w-3.5 h-3.5" />
                <span>Improve bullets</span>
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {report.signalAudit.map((check) => (
                <div key={check.label} className="py-3.5 first:pt-0 last:pb-0 flex items-start gap-3">
                  {check.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-slate-900">{check.label}</div>
                    <p className="text-xs text-slate-500 leading-relaxed">{check.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT 5 COLS */}
        <div className="lg:col-span-5 space-y-6">
          {/* Top 3 Missing Skills */}
          <div className="card-clean p-6 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-editorial text-lg font-bold text-slate-900">Top skills to add next</h2>
              <span className="text-xs text-slate-500 tabular-nums">of {report.relevantPoolCount.toLocaleString()} relevant roles</span>
            </div>

            {report.topMissingSkills.length === 0 ? (
              <p className="text-xs text-slate-500">No major gaps detected across your matching roles.</p>
            ) : (
              <div className="space-y-4">
                {report.topMissingSkills.map((gap, idx) => (
                  <div key={gap.skill} className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{gap.skill}</span>
                      <span className="text-xs font-medium text-slate-500 tabular-nums">
                        {gap.demandPct}% ({gap.demandCount} jobs)
                      </span>
                    </div>

                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          idx === 0 ? 'bg-blue-600' : 'bg-slate-400'
                        }`}
                        style={{ width: `${Math.max(8, Math.min(100, gap.demandPct))}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>
                        {gap.unlocksCount > 0
                          ? `Boosts ${gap.unlocksCount} more roles`
                          : 'Commonly paired with your stack'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onAddSkill(gap.skill)}
                        className="text-blue-600 hover:text-blue-700 font-medium"
                      >
                        + Try adding
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Shareable Report Card */}
          <div className="card-clean p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-lg font-bold text-slate-900">Shareable card</h2>
              <span className="text-xs text-slate-400">No personal info</span>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-gradient-to-b from-blue-50/60 to-white p-5 space-y-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-blue-700">{candidate.roles[0]}</span>
                <span className="text-slate-400">{report.totalJobsScanned} live jobs</span>
              </div>
              <p className="font-editorial text-lg font-bold text-slate-900 leading-snug">
                {report.verdictHeadline}
              </p>
              <p className="text-xs text-slate-500 leading-relaxed">{report.shareOneLiner}</p>

              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-center">
                <div className="p-2 rounded-xl bg-emerald-50/70">
                  <div className="text-lg font-bold text-emerald-700">{report.strongFitCount}</div>
                  <div className="text-[11px] text-slate-500">Strong</div>
                </div>
                <div className="p-2 rounded-xl bg-blue-50/70">
                  <div className="text-lg font-bold text-blue-700">{report.goodFitCount}</div>
                  <div className="text-[11px] text-slate-500">Good</div>
                </div>
                <div className="p-2 rounded-xl bg-slate-100/80">
                  <div className="text-sm font-bold text-slate-800 truncate pt-1">
                    {report.topMissingSkills[0]?.skill ?? 'None'}
                  </div>
                  <div className="text-[11px] text-slate-500">Top gap</div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleDownloadPng}
                className="col-span-2 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download PNG card</span>
              </button>

              <button
                type="button"
                onClick={handleCopyImage}
                className="py-2 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Share2 className="w-3.5 h-3.5 text-slate-400" />
                <span>Copy image</span>
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyPostText}
                  className="py-2 px-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors"
                >
                  {shareFeedback?.includes('caption') ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>Post</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyShareLink}
                  className="py-2 px-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors"
                >
                  <Link2 className="w-3.5 h-3.5 text-slate-400" />
                  <span>Link</span>
                </button>
              </div>
            </div>

            {shareFeedback && <p className="text-xs text-emerald-700 font-medium">{shareFeedback}</p>}
          </div>
        </div>
      </section>

      {/* TOP 5 MATCHES */}
      <section className="card-clean overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-editorial text-lg font-bold text-slate-900">Your top matches today</h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Deterministic per-job score: up to 72 pts skill overlap + 18 pts role fit + 8 pts depth (clamped 8–98).
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToFeed}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
          >
            <span>Browse all {report.totalJobsScanned} jobs</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {topPreviewMatches.map((m) => (
            <div
              key={m.job.id}
              onClick={() => onInspectMatch(m)}
              className="px-6 py-4 hover:bg-slate-50/70 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3 cursor-pointer group"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-sm font-semibold text-slate-900 group-hover:text-blue-600 transition-colors">
                    {m.job.company}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="text-sm text-slate-600 truncate">{m.job.title}</span>
                  {m.job.salary && (
                    <span className="text-xs font-semibold text-slate-900 bg-slate-100 px-2 py-0.5 rounded-full">
                      {m.job.salary}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">{m.reasonLine}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                    m.tier === 'strong'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-blue-50 text-blue-700'
                  }`}
                >
                  {m.score}% match
                </span>

                <button
                  type="button"
                  onClick={() => onOpenTailorForJob(m.job.id)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors"
                >
                  Tailor CV
                </button>

                <button
                  type="button"
                  onClick={() => onOpenPrepForJob(m.job.id)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 text-slate-700 text-xs font-medium transition-colors"
                >
                  Prep
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Quiet Accuracy Feedback */}
      <section className="px-5 py-4 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-slate-600 font-medium">Was this resume match accurate?</span>

          {feedbackSaved ? (
            <span className="text-emerald-700 font-medium">Thanks for the feedback.</span>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setVerdictVote('spot_on');
                  setFeedbackSaved(true);
                  trackEvent('feedback_submitted', { rating: 'spot_on' });
                }}
                className="px-3 py-1.5 rounded-full border border-slate-200 bg-white hover:border-emerald-300 hover:text-emerald-700 text-slate-700 font-medium transition-colors"
              >
                Spot on
              </button>
              <button
                type="button"
                onClick={() => setVerdictVote('off')}
                className={`px-3 py-1.5 rounded-full border font-medium transition-colors ${
                  verdictVote === 'off'
                    ? 'border-blue-300 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white hover:border-slate-300 text-slate-700'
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
              placeholder="What did we miss? (e.g. missed a skill or wrong role)"
              className="flex-1 px-3.5 py-2 rounded-xl bg-white border border-slate-200 focus:border-blue-500 text-xs text-slate-900 outline-none"
            />
            <a
              href={`https://github.com/SAJAL-MALHOTRA/jobpilot/issues/new?title=${encodeURIComponent('Resume match feedback')}&body=${encodeURIComponent(verdictNote || 'What was off:')}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                trackEvent('feedback_submitted', { rating: 'off' });
                setFeedbackSaved(true);
              }}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold text-center transition-colors shrink-0"
            >
              Send feedback
            </a>
          </div>
        )}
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
