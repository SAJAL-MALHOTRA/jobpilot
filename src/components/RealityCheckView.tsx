import React, { useState, useRef } from 'react';
import type { CandidateResume, FeedStats, JobMatchResult, RealityCheckReport } from '../types';
import { extractTextFromFile } from '../lib/pdfParser';
import { ALL_CANONICAL_SKILLS, buildCandidateResume } from '../lib/resumeDetector';
import { SAMPLE_RESUMES } from '../lib/realityCheck';
import { downloadShareCard, renderShareCardBlob } from '../lib/shareCardCanvas';
import { trackEvent } from '../lib/analytics';
import { createShareLink } from '../lib/platformClient';
import { BulletRewriteModal } from './BulletRewriteModal';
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
} from 'lucide-react';

interface RealityCheckViewProps {
  candidate: CandidateResume | null;
  report: RealityCheckReport | null;
  totalJobs: number;
  feedStats?: FeedStats;
  fetchedAt: string;
  onSetCandidate: (resume: CandidateResume | null) => void;
  onAddSkill: (skill: string) => void;
  onRemoveSkill: (skill: string) => void;
  onGoToFeed: () => void;
  onInspectMatch: (match: JobMatchResult) => void;
}

export const RealityCheckView: React.FC<RealityCheckViewProps> = ({
  candidate,
  report,
  totalJobs,
  feedStats,
  fetchedAt,
  onSetCandidate,
  onAddSkill,
  onRemoveSkill,
  onGoToFeed,
  onInspectMatch,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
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
    ? new Date(fetchedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : 'Today';

  const handleFile = async (file: File) => {
    setParseError(null);
    setIsParsing(true);
    try {
      const result = await extractTextFromFile(file);
      if (result.isLikelyScanned) {
        setParseError(
          'This PDF looks like a scanned image with very little selectable text. Paste your resume text below instead — it takes 3 seconds.',
        );
        setShowPasteBox(true);
        return;
      }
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
      setParseError('Paste at least a few lines of your resume (skills, experience, or projects).');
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
      setShareFeedback('PNG report card downloaded');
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
        setShareFeedback('Image downloaded (clipboard image copy unsupported here)');
      }
    } catch {
      await downloadShareCard(report, candidate);
      setShareFeedback('Image downloaded');
    }
    setTimeout(() => setShareFeedback(null), 3000);
  };

  const handleCopyPostText = async () => {
    if (!report) return;
    const text = `${report.shareOneLiner}\n\nChecked locally against ${report.totalJobsScanned} live startup roles (PDF never leaves the browser): https://sajal-malhotra.github.io/jobpilot/?ref=card`;
    await navigator.clipboard.writeText(text);
    trackEvent('card_exported', { format: 'caption_copy' });
    setShareFeedback('Post caption copied to clipboard');
    setTimeout(() => setShareFeedback(null), 2600);
  };

  const handleCopyShareLink = async () => {
    if (!report || !candidate) return;
    const res = await createShareLink(report, candidate);
    await navigator.clipboard.writeText(res.url);
    trackEvent('card_exported', { format: `share_link_${res.mode}` });
    setShareFeedback(
      res.mode === 'remote'
        ? 'Short OG share link copied to clipboard'
        : 'Anonymized share link copied to clipboard',
    );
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
  // STATE A: FRONT DOOR (DROP YOUR PDF — ZERO SIGNUP, 10-SECOND VALUE)
  // =========================================================================
  if (!candidate || !report) {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 py-10 sm:py-16 space-y-12 animate-paper-reveal">
        {/* Masthead Kicker */}
        <div className="space-y-5 text-center sm:text-left">
          <div className="inline-flex flex-wrap items-center gap-2 text-[11px] font-mono-data uppercase tracking-widest text-[#57534E]">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#0F5132]" />
            <span>
              {totalJobs} live startup roles
              {feedStats ? ` · ${feedStats.atsBoardsActive} ATS boards + HN Who’s Hiring` : ''} · updated{' '}
              {formattedUpdated}
            </span>
          </div>

          <h1 className="font-editorial text-5xl sm:text-6xl md:text-[68px] text-[#141413] leading-[1.03] tracking-[-0.015em]">
            Drop your resume. <br />
            Find out where you <span className="italic text-[#0F5132]">actually</span> stand.
          </h1>

          <p className="text-[15px] sm:text-base text-[#57534E] leading-relaxed max-w-2xl">
            No signup, no spam bots, no fake 98% match scores. We compare your PDF locally against real startup hiring
            posts to show the roles you fit, the exact skills holding you back, and one thing to do next.
          </p>
        </div>

        {/* Main Tactile Paper Dropzone */}
        <div className="space-y-4">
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
            className={`group cursor-pointer rounded-md border-2 border-dashed p-8 sm:p-12 text-center transition-all ${
              isDragging
                ? 'border-[#0F5132] bg-[#E8F3EC]/60'
                : 'border-[#C9C2B5] bg-[#FDFBF7] hover:border-[#141413] hover:bg-white'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,application/pdf,text/plain"
              onChange={handleFileInputChange}
              className="hidden"
            />

            <div className="w-11 h-11 mx-auto rounded-full bg-[#F7F5F0] border border-[#D6D0C4] group-hover:border-[#141413] flex items-center justify-center mb-4 transition-colors">
              <Upload className="w-5 h-5 text-[#141413]" />
            </div>

            <p className="font-editorial text-2xl sm:text-3xl text-[#141413]">
              {isParsing ? 'Reading your PDF locally…' : 'Drop your resume PDF here'}
            </p>
            <p className="text-xs text-[#57534E] mt-1.5">
              PDF, TXT, or Markdown · click anywhere to browse · results in under 5 seconds
            </p>

            <div className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded bg-[#141413] text-[#F7F5F0] text-xs font-semibold group-hover:bg-[#292524] transition-colors">
              <FileText className="w-3.5 h-3.5" />
              <span>Choose resume PDF</span>
            </div>
          </div>

          {/* Privacy Pledge & Paste Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#57534E]">
            <div className="inline-flex items-center gap-1.5 font-medium text-[#0F5132]">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Your resume never leaves your browser. Parsed locally via Web Worker.</span>
            </div>

            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="text-xs font-medium text-[#141413] underline underline-offset-4 decoration-[#C9C2B5] hover:decoration-[#141413]"
            >
              {showPasteBox ? 'Hide text box' : 'Or paste resume text'}
            </button>
          </div>

          {parseError && (
            <div className="p-3.5 rounded bg-[#FEF3EC] border border-[#9A3412]/30 text-xs text-[#9A3412] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {showPasteBox && (
            <div className="p-4 rounded-md bg-white border border-[#D6D0C4] space-y-3 animate-paper-reveal">
              <textarea
                rows={7}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder="Paste your resume text here (experience, projects, skills)…"
                className="w-full text-sm text-[#141413] placeholder-[#A8A29E] bg-transparent outline-none resize-y leading-relaxed"
              />
              <div className="flex items-center justify-between pt-2 border-t border-[#EFECE5]">
                <span className="text-[11px] font-mono-data text-[#78716C]">
                  {pasteText.trim() ? `${pasteText.trim().split(/\s+/).length} words` : 'Nothing pasted yet'}
                </span>
                <button
                  type="button"
                  onClick={handleAnalyzePaste}
                  className="px-4 py-2 rounded bg-[#141413] text-[#F7F5F0] text-xs font-semibold hover:bg-[#292524] transition-colors inline-flex items-center gap-1.5"
                >
                  <span>Run Reality Check</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 1-Click Sample Resumes */}
        <div className="pt-2 space-y-3">
          <div className="flex items-center gap-3">
            <span className="text-[11px] font-mono-data uppercase tracking-wider text-[#78716C]">
              No PDF handy? Try a sample resume
            </span>
            <div className="flex-1 h-px bg-[#E2DDD3]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                className="text-left p-3.5 rounded bg-[#FDFBF7] border border-[#E2DDD3] hover:border-[#141413] hover:bg-white transition-all group"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#141413]">{sample.label}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#78716C] group-hover:text-[#141413] group-hover:translate-x-0.5 transition-all" />
                </div>
                <p className="text-[11px] text-[#57534E] mt-1 leading-snug">{sample.subtitle}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Quiet 3-column editorial note */}
        <div className="pt-8 border-t border-[#E2DDD3] grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs text-[#57534E]">
          <div className="space-y-1">
            <div className="font-mono-data text-[11px] text-[#141413] font-semibold">01 · HONEST DEMAND</div>
            <p className="leading-relaxed">
              Every missing skill percentage is counted straight from real HN “Who is hiring?” startup posts, not
              guessed by a prompt.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-mono-data text-[11px] text-[#141413] font-semibold">02 · ZERO AUTO-APPLY SPAM</div>
            <p className="leading-relaxed">
              Founders trash bulk bot applications. We highlight the teams that fit your stack and let you write a
              short, proof-first note.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-mono-data text-[11px] text-[#141413] font-semibold">03 · SHAREABLE CLIPPING</div>
            <p className="leading-relaxed">
              Export your Reality Check as a clean newspaper report card PNG — zero personal email or phone leaked on
              the card.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STATE B: THE REALITY CHECK REPORT (EDITORIAL BROADSHEET)
  // =========================================================================
  const topPreviewMatches = report.matches.slice(0, 5);

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-10 animate-paper-reveal">
      {/* Top Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E2DDD3] text-xs">
        <div className="flex flex-wrap items-center gap-2 text-[#57534E]">
          <Lock className="w-3.5 h-3.5 text-[#0F5132]" />
          <span>
            Parsed locally from <strong className="text-[#141413] font-semibold">{candidate.sourceLabel}</strong>
          </span>
          <span>·</span>
          <span className="font-mono-data">{report.editionNumber}</span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onSetCandidate(null)}
            className="px-3 py-1.5 rounded border border-[#D6D0C4] bg-white hover:border-[#141413] text-[#141413] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#78716C]" />
            <span>Check another CV</span>
          </button>

          <button
            type="button"
            onClick={onGoToFeed}
            className="px-3.5 py-1.5 rounded bg-[#141413] text-[#F7F5F0] hover:bg-[#292524] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Browse {report.strongFitCount + report.goodFitCount} matching jobs</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Editorial Broadsheet Verdict Masthead */}
      <section className="space-y-6">
        <div className="editorial-double-rule" />

        <div className="space-y-3">
          <p className="text-[11px] font-mono-data uppercase tracking-widest text-[#0F5132] font-semibold">
            {candidate.roles[0]}
            {candidate.yearsOfExperience !== null ? ` · ~${candidate.yearsOfExperience} yrs exp` : ''} ·{' '}
            {candidate.skills.length} skills extracted · compared against {report.totalJobsScanned} live posts
          </p>

          <h1 className="font-editorial text-4xl sm:text-5xl md:text-[56px] text-[#141413] leading-[1.06] tracking-[-0.015em]">
            {report.verdictHeadline}
          </h1>

          <p className="text-base sm:text-[17px] text-[#44403C] leading-relaxed max-w-3xl">
            {report.verdictSubline}
          </p>
        </div>

        {/* 4-Column Typographic Stat Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 border-y border-[#E2DDD3] divide-y sm:divide-y-0 sm:divide-x divide-[#E2DDD3] bg-[#FDFBF7]">
          <div className="p-4 sm:p-5">
            <div className="font-editorial text-4xl sm:text-5xl text-[#0F5132] leading-none">
              {report.strongFitCount}
            </div>
            <div className="text-xs text-[#57534E] mt-1.5 font-medium">Strong fits today</div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="font-editorial text-4xl sm:text-5xl text-[#141413] leading-none">
              {report.goodFitCount}
            </div>
            <div className="text-xs text-[#57534E] mt-1.5 font-medium">Good fits</div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="font-editorial text-4xl sm:text-5xl text-[#141413] leading-none">
              {report.remoteFitCount}
            </div>
            <div className="text-xs text-[#57534E] mt-1.5 font-medium">Remote matching</div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="font-editorial text-4xl sm:text-5xl text-[#141413] leading-none">
              {report.directEmailFitCount}
            </div>
            <div className="text-xs text-[#57534E] mt-1.5 font-medium">Direct email in post</div>
          </div>
        </div>

        {/* Interactive Skill Editor ("What if I add Docker?") */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-mono-data uppercase tracking-wider text-[#57534E]">
              Detected stack — edit chips to re-score live
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {candidate.skills.map((skill) => (
              <span
                key={skill}
                className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded bg-white border border-[#D6D0C4] text-xs font-medium text-[#141413]"
              >
                <span>{skill}</span>
                <button
                  type="button"
                  onClick={() => onRemoveSkill(skill)}
                  className="p-0.5 text-[#78716C] hover:text-[#9A3412] transition-colors"
                  aria-label={`Remove ${skill}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}

            {/* Quick Add Skill Input */}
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
                placeholder="+ Add skill…"
                className="w-32 focus:w-44 transition-all px-2.5 py-1 rounded border border-dashed border-[#C9C2B5] focus:border-[#141413] bg-transparent text-xs text-[#141413] placeholder-[#78716C] outline-none"
              />
              {skillInput.trim() && availableSuggestions.length > 0 && (
                <div className="absolute left-0 top-full mt-1 w-48 rounded bg-white border border-[#D6D0C4] shadow-lg z-30 py-1">
                  {availableSuggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        onAddSkill(s);
                        setSkillInput('');
                      }}
                      className="w-full text-left px-3 py-1.5 text-xs text-[#141413] hover:bg-[#F7F5F0] flex items-center justify-between"
                    >
                      <span>{s}</span>
                      <Plus className="w-3 h-3 text-[#78716C]" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-Column Editorial Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* LEFT COLUMN (7 cols): Roles You Fit + One Next Step + Signal Audit */}
        <div className="lg:col-span-7 space-y-8">
          {/* 1. One Concrete Next Step */}
          <div className="p-5 sm:p-6 rounded bg-[#FDFBF7] border border-[#E2DDD3] border-l-4 border-l-[#0F5132] space-y-2">
            <div className="text-[11px] font-mono-data uppercase tracking-widest text-[#0F5132] font-semibold">
              One concrete next step
            </div>
            <h2 className="font-editorial text-2xl sm:text-3xl text-[#141413] leading-snug">
              {report.nextStepTitle}
            </h2>
            <p className="text-[13.5px] text-[#44403C] leading-relaxed">{report.nextStepBody}</p>
          </div>

          {/* 2. Roles You Actually Fit */}
          <div className="space-y-4">
            <div className="flex items-baseline justify-between border-b border-[#141413] pb-2">
              <h2 className="font-editorial text-2xl text-[#141413]">Roles you actually fit</h2>
              <span className="text-[11px] font-mono-data text-[#78716C]">EVIDENCE FROM YOUR CV</span>
            </div>

            <div className="divide-y divide-[#E2DDD3]">
              {report.topRoles.map((item) => (
                <div key={item.role} className="py-4 first:pt-1 space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="text-sm font-semibold text-[#141413]">{item.role}</h3>
                    <span className="text-xs font-mono-data text-[#0F5132] font-medium shrink-0">
                      {item.matchingJobsCount} live matches
                    </span>
                  </div>
                  <p className="text-xs text-[#57534E] leading-relaxed">{item.note}</p>
                </div>
              ))}
            </div>
          </div>

          {/* 3. Resume Signal Audit */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#141413] pb-2">
              <h2 className="font-editorial text-2xl text-[#141413]">4-point resume signal audit</h2>
              <button
                type="button"
                onClick={() => setIsBulletLabOpen(true)}
                className="text-xs font-semibold text-[#0F5132] hover:underline inline-flex items-center gap-1"
              >
                <PenLine className="w-3.5 h-3.5" />
                <span>Fix weak bullets (X-Y-Z Lab)</span>
              </button>
            </div>

            <div className="divide-y divide-[#E2DDD3]">
              {report.signalAudit.map((check) => (
                <div key={check.label} className="py-3.5 first:pt-1 flex items-start gap-3">
                  {check.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-[#0F5132] shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[#9A3412] shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-[#141413]">{check.label}</div>
                    <p className="text-xs text-[#57534E] leading-relaxed">{check.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (5 cols): Top 3 Missing Skills + Newspaper Clipping Share Card */}
        <div className="lg:col-span-5 space-y-8">
          {/* Top 3 Missing Skills */}
          <div className="space-y-4">
            <div className="flex items-baseline justify-between border-b border-[#141413] pb-2">
              <h2 className="font-editorial text-2xl text-[#141413]">Top 3 missing skills</h2>
              <span className="text-[11px] font-mono-data text-[#9A3412]">LIVE MARKET DEMAND</span>
            </div>

            {report.topMissingSkills.length === 0 ? (
              <p className="text-xs text-[#57534E]">
                No major skill gaps detected across your matching postings.
              </p>
            ) : (
              <div className="space-y-4">
                {report.topMissingSkills.map((gap, idx) => (
                  <div key={gap.skill} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-[#141413]">
                        {idx + 1}. {gap.skill}
                      </span>
                      <span className="text-xs font-mono-data text-[#57534E]">
                        {gap.demandPct}% ({gap.demandCount} posts)
                      </span>
                    </div>

                    <div className="w-full h-2 bg-[#E8E3D8] rounded-xs overflow-hidden">
                      <div
                        className={`h-full transition-all duration-500 ${
                          idx === 0 ? 'bg-[#9A3412]' : 'bg-[#57534E]'
                        }`}
                        style={{ width: `${Math.max(8, Math.min(100, gap.demandPct))}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#78716C]">
                      <span>
                        {gap.unlocksCount > 0
                          ? `Promotes ${gap.unlocksCount} more ${gap.unlocksCount === 1 ? 'role' : 'roles'} up a tier`
                          : 'Frequently paired with your core stack'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onAddSkill(gap.skill)}
                        className="text-[#0F5132] font-medium hover:underline"
                      >
                        + Test adding
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Shareable Newspaper Clipping Card */}
          <div className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] font-mono-data uppercase tracking-wider text-[#57534E]">
                Shareable report card
              </span>
              <span className="text-[11px] text-[#78716C]">No email or phone shown</span>
            </div>

            {/* Live Editorial Clipping Preview */}
            <div className="paper-surface rounded border border-[#141413]/25 p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between text-[10px] font-mono-data text-[#57534E] uppercase tracking-wider">
                <span>JobPilot · Reality Check</span>
                <span>{report.editionNumber}</span>
              </div>
              <div className="editorial-double-rule" />

              <div className="space-y-1.5">
                <div className="text-[10px] font-mono-data uppercase tracking-wider text-[#0F5132] font-semibold">
                  {candidate.roles[0]} · {report.totalJobsScanned} live roles
                </div>
                <p className="font-editorial text-2xl text-[#141413] leading-tight">
                  {report.verdictHeadline}
                </p>
                <p className="text-xs text-[#57534E] leading-relaxed">{report.shareOneLiner}</p>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#E2DDD3] text-center">
                <div>
                  <div className="font-editorial text-2xl text-[#0F5132]">{report.strongFitCount}</div>
                  <div className="text-[10px] text-[#57534E]">Strong</div>
                </div>
                <div>
                  <div className="font-editorial text-2xl text-[#141413]">{report.goodFitCount}</div>
                  <div className="text-[10px] text-[#57534E]">Good</div>
                </div>
                <div>
                  <div className="font-editorial text-2xl text-[#9A3412]">
                    {report.topMissingSkills[0]?.skill ?? 'None'}
                  </div>
                  <div className="text-[10px] text-[#57534E]">Top gap</div>
                </div>
              </div>
            </div>

            {/* Export / Share Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadPng}
                className="flex-1 px-3.5 py-2 rounded bg-[#141413] text-[#F7F5F0] hover:bg-[#292524] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download PNG</span>
              </button>

              <button
                type="button"
                onClick={handleCopyImage}
                className="px-3 py-2 rounded border border-[#D6D0C4] bg-white hover:border-[#141413] text-[#141413] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                title="Copy PNG card directly to clipboard"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Copy image</span>
              </button>

              <button
                type="button"
                onClick={handleCopyPostText}
                className="px-3 py-2 rounded border border-[#D6D0C4] bg-white hover:border-[#141413] text-[#141413] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                title="Copy LinkedIn / X caption"
              >
                {shareFeedback?.includes('caption') ? (
                  <Check className="w-3.5 h-3.5 text-[#0F5132]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>Copy post</span>
              </button>

              <button
                type="button"
                onClick={handleCopyShareLink}
                className="px-3 py-2 rounded border border-[#D6D0C4] bg-white hover:border-[#141413] text-[#141413] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                title="Copy anonymized share link"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Link</span>
              </button>
            </div>

            {shareFeedback && (
              <p className="text-[11px] font-mono-data text-[#0F5132]">{shareFeedback}</p>
            )}
          </div>
        </div>
      </section>

      {/* Bottom Preview: Top 5 Live Matches */}
      <section className="space-y-4 pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#141413] pb-2">
          <h2 className="font-editorial text-2xl sm:text-3xl text-[#141413]">
            Your top 5 matches right now
          </h2>
          <button
            type="button"
            onClick={onGoToFeed}
            className="text-xs font-semibold text-[#0F5132] hover:underline inline-flex items-center gap-1"
          >
            <span>See all {report.totalJobsScanned} real posts</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="divide-y divide-[#E2DDD3] border-b border-[#E2DDD3]">
          {topPreviewMatches.map((m) => (
            <button
              key={m.job.id}
              type="button"
              onClick={() => onInspectMatch(m)}
              className="w-full text-left py-4 px-2 -mx-2 rounded hover:bg-[#EFECE5]/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 group"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-sm font-semibold text-[#141413] group-hover:text-[#0F5132] transition-colors">
                    {m.job.company}
                  </span>
                  <span className="text-[#C9C2B5]">/</span>
                  <span className="text-sm text-[#44403C] truncate">{m.job.title}</span>
                  {m.job.salary && (
                    <span className="text-xs font-mono-data font-semibold text-[#141413]">
                      · {m.job.salary}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#57534E]">{m.reasonLine}</p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span
                  className={`px-2.5 py-1 rounded text-xs font-mono-data font-semibold ${
                    m.tier === 'strong'
                      ? 'bg-[#E8F3EC] text-[#0F5132]'
                      : 'bg-[#F7F5F0] text-[#44403C] border border-[#E2DDD3]'
                  }`}
                >
                  {m.score}% · {m.tierLabel}
                </span>
                <ArrowRight className="w-4 h-4 text-[#78716C] group-hover:text-[#141413] group-hover:translate-x-0.5 transition-all" />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Quiet Verdict Accuracy Feedback (Phase 1 Validation) */}
      <section className="p-4 rounded bg-[#FDFBF7] border border-[#E2DDD3] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-medium text-[#44403C]">
            Was this Reality Check accurate for your resume?
          </span>

          {feedbackSaved ? (
            <span className="font-mono-data text-[#0F5132]">
              Thanks — noted. Helps us sharpen the parser.
            </span>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setVerdictVote('spot_on');
                  setFeedbackSaved(true);
                  trackEvent('feedback_submitted', { rating: 'spot_on' });
                }}
                className="px-3 py-1 rounded border border-[#D6D0C4] bg-white hover:border-[#0F5132] hover:text-[#0F5132] font-medium text-[#141413] transition-colors"
              >
                Spot on
              </button>
              <button
                type="button"
                onClick={() => setVerdictVote('off')}
                className={`px-3 py-1 rounded border font-medium transition-colors ${
                  verdictVote === 'off'
                    ? 'border-[#9A3412] bg-[#FEF3EC] text-[#9A3412]'
                    : 'border-[#D6D0C4] bg-white hover:border-[#9A3412] text-[#141413]'
                }`}
              >
                Slightly off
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
              placeholder="What did we miss? (e.g. missed Scala, misread YOE, wrong role…)"
              className="flex-1 px-3 py-1.5 rounded bg-white border border-[#D6D0C4] focus:border-[#141413] text-xs text-[#141413] outline-none"
            />
            <a
              href={`https://github.com/SAJAL-MALHOTRA/jobpilot/issues/new?title=${encodeURIComponent('Reality Check parser feedback')}&body=${encodeURIComponent(verdictNote || 'What was off:')}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                trackEvent('feedback_submitted', { rating: 'off' });
                setFeedbackSaved(true);
              }}
              className="px-3.5 py-1.5 rounded bg-[#141413] text-[#F7F5F0] text-xs font-semibold text-center hover:bg-[#292524] transition-colors shrink-0"
            >
              Send feedback ↗
            </a>
          </div>
        )}
      </section>

      {/* Fact-Locked X-Y-Z Bullet Rewrite Workbench (Phase 4) */}
      <BulletRewriteModal
        isOpen={isBulletLabOpen}
        onClose={() => setIsBulletLabOpen(false)}
        candidate={candidate}
        topMissingSkill={report.topMissingSkills[0]?.skill}
      />
    </div>
  );
};
