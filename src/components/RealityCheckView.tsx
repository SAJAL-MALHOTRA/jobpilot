import React, { useState, useRef } from 'react';
import type { CandidateResume, FeedStats, JobMatchResult, RealityCheckReport } from '../types';
import { extractTextFromFile } from '../lib/pdfParser';
import { ALL_CANONICAL_SKILLS, buildCandidateResume } from '../lib/resumeDetector';
import { SAMPLE_RESUMES } from '../lib/realityCheck';
import { downloadShareCard, renderShareCardBlob } from '../lib/shareCardCanvas';
import { trackEvent } from '../lib/analytics';
import { createShareLink } from '../lib/platformClient';
import { BulletRewriteModal } from './BulletRewriteModal';
import { SignalGauge } from './SignalGauge';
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
  onOpenTailorForJob: (jobId: string) => void;
  onOpenPrepForJob: (jobId: string) => void;
  onOpenOfferLab: () => void;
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
  onOpenTailorForJob,
  onOpenPrepForJob,
  onOpenOfferLab,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [inputMode, setInputMode] = useState<'pdf' | 'paste'>('pdf');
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
          'This PDF looks like a scanned image with very little selectable text. Switch to PASTE TEXT right above — takes 3 seconds.',
        );
        setInputMode('paste');
        return;
      }
      const parsed = buildCandidateResume(result.text, file.name);
      trackEvent('resume_uploaded', { method: 'file', skills: parsed.skills.length });
      trackEvent('report_viewed', { skills: parsed.skills.length });
      onSetCandidate(parsed);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Could not read that file. Switch to PASTE TEXT.');
      setInputMode('paste');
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
        setShareFeedback('Image downloaded (clipboard copy unsupported in this browser)');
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
    setShareFeedback('Post caption copied');
    setTimeout(() => setShareFeedback(null), 2600);
  };

  const handleCopyShareLink = async () => {
    if (!report || !candidate) return;
    const res = await createShareLink(report, candidate);
    await navigator.clipboard.writeText(res.url);
    trackEvent('card_exported', { format: `share_link_${res.mode}` });
    setShareFeedback(
      res.mode === 'remote' ? 'Short OG share link copied' : 'Anonymized share link copied',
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
  // STATE A: SWISS ARCHITECTURAL FRONT PAGE (2-COLUMN EDITORIAL INSTRUMENT)
  // =========================================================================
  if (!candidate || !report) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-10 animate-paper-reveal">
        {/* Main Architectural 12-Col Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-12 border border-[#111110] bg-[#F9F7F2]">
          {/* LEFT 7 COLS: Editorial Thesis & Pro Instrument Index */}
          <div className="lg:col-span-7 p-6 sm:p-10 lg:border-r border-b lg:border-b-0 border-[#111110] flex flex-col justify-between gap-8">
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#CFC9BC] text-[10px] font-mono-data uppercase tracking-[0.16em] text-[#4A4741]">
                <span className="inline-flex items-center gap-2 text-[#111110] font-semibold">
                  <span className="w-2 h-2 bg-[#D9381E] inline-block" />
                  <span>01 // CAREER REALITY INSTRUMENT</span>
                </span>
                <span>
                  {totalJobs} LIVE ROLES · {formattedUpdated.toUpperCase()}
                </span>
              </div>

              <h1 className="font-editorial text-5xl sm:text-6xl xl:text-[72px] font-medium text-[#111110] leading-[0.98] tracking-[-0.025em]">
                Drop your PDF. <br />
                Measure your <span className="italic text-[#D9381E]">real</span> standing.
              </h1>

              <p className="text-[15px] text-[#4A4741] leading-relaxed max-w-xl">
                Stop feeding resumes into automated black holes. JobPilot audits your PDF locally against{' '}
                <strong className="text-[#111110] font-semibold">
                  {totalJobs} real roles from {feedStats?.atsBoardsActive ?? 30} startup ATS boards &amp; Hacker News
                </strong>
                , then gives you the precision tools to tailor your CV, close interview gaps, and negotiate offers.
              </p>
            </div>

            {/* 4-Tool Precision Matrix (Obsidian Ink Band) */}
            <div className="bg-[#111110] text-[#F9F7F2] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x divide-[#2A2825] border border-[#111110]">
              <div className="p-3.5 space-y-1">
                <div className="text-[10px] font-mono-data text-[#D9381E] tracking-wider">01 FREE</div>
                <div className="text-xs font-semibold">Reality Dial</div>
                <div className="text-[11px] text-[#9E988D] leading-snug">Exact stack gaps by live demand</div>
              </div>
              <div className="p-3.5 space-y-1">
                <div className="text-[10px] font-mono-data text-[#27AE7A] tracking-wider">02 PRO</div>
                <div className="text-xs font-semibold">ATS Tailor</div>
                <div className="text-[11px] text-[#9E988D] leading-snug">Fact-locked diff &amp; clean PDF print</div>
              </div>
              <div className="p-3.5 space-y-1">
                <div className="text-[10px] font-mono-data text-[#27AE7A] tracking-wider">03 PRO</div>
                <div className="text-xs font-semibold">Gap Prep</div>
                <div className="text-[11px] text-[#9E988D] leading-snug">Role-specific grill &amp; rubric</div>
              </div>
              <div className="p-3.5 space-y-1">
                <div className="text-[10px] font-mono-data text-[#27AE7A] tracking-wider">04 PRO</div>
                <div className="text-xs font-semibold">Offer Lab</div>
                <div className="text-[11px] text-[#9E988D] leading-snug">Honest ESOP &amp; counter scripts</div>
              </div>
            </div>
          </div>

          {/* RIGHT 5 COLS: Drafting Plate Tactile Uploader */}
          <div className="lg:col-span-5 drafting-plate p-6 sm:p-8 flex flex-col justify-between gap-6">
            {/* Mode Switcher */}
            <div className="flex items-center justify-between border-b border-[#111110] pb-3">
              <div className="inline-flex border border-[#111110] bg-[#EFECE4]">
                <button
                  type="button"
                  onClick={() => setInputMode('pdf')}
                  className={`px-3 py-1.5 text-[11px] font-mono-data uppercase tracking-wider font-semibold transition-colors ${
                    inputMode === 'pdf'
                      ? 'bg-[#111110] text-[#F9F7F2]'
                      : 'text-[#4A4741] hover:text-[#111110]'
                  }`}
                >
                  PDF / TXT
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode('paste')}
                  className={`px-3 py-1.5 text-[11px] font-mono-data uppercase tracking-wider font-semibold transition-colors ${
                    inputMode === 'paste'
                      ? 'bg-[#111110] text-[#F9F7F2]'
                      : 'text-[#4A4741] hover:text-[#111110]'
                  }`}
                >
                  PASTE TEXT
                </button>
              </div>
              <span className="text-[10px] font-mono-data uppercase tracking-wider text-[#0D6847] inline-flex items-center gap-1 font-semibold">
                <Lock className="w-3 h-3" />
                <span>LOCAL ONLY</span>
              </span>
            </div>

            {inputMode === 'pdf' ? (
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
                className={`relative flex-1 min-h-[250px] flex flex-col items-center justify-center p-6 text-center cursor-pointer border-[1.5px] transition-all group ${
                  isDragging
                    ? 'border-[#D9381E] bg-[#FDECE8]/70'
                    : 'border-[#111110] bg-[#FFFFFF]/90 hover:bg-[#FFFFFF]'
                }`}
              >
                {/* Swiss registration corner marks */}
                <span className="absolute top-2 left-2.5 text-[10px] font-mono-data text-[#D9381E]">+</span>
                <span className="absolute top-2 right-2.5 text-[10px] font-mono-data text-[#D9381E]">+</span>
                <span className="absolute bottom-2 left-2.5 text-[10px] font-mono-data text-[#D9381E]">+</span>
                <span className="absolute bottom-2 right-2.5 text-[10px] font-mono-data text-[#D9381E]">+</span>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.txt,.md,application/pdf,text/plain"
                  onChange={handleFileInputChange}
                  className="hidden"
                />

                <div className="w-12 h-12 border border-[#111110] bg-[#EFECE4] group-hover:bg-[#111110] group-hover:text-[#F9F7F2] flex items-center justify-center mb-4 transition-colors">
                  <Upload className="w-5 h-5" />
                </div>

                <p className="font-editorial text-2xl sm:text-3xl font-medium text-[#111110]">
                  {isParsing ? 'Extracting PDF locally…' : 'Drop resume PDF'}
                </p>
                <p className="text-[11px] font-mono-data text-[#767168] mt-1.5">
                  PDF / TXT / MD · ZERO SERVER UPLOAD · &lt;5 SEC
                </p>

                <span className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 bg-[#D9381E] group-hover:bg-[#111110] text-[#F9F7F2] text-xs font-mono-data uppercase tracking-wider font-semibold transition-colors">
                  <FileText className="w-3.5 h-3.5" />
                  <span>Select file</span>
                </span>
              </div>
            ) : (
              <div className="flex-1 flex flex-col border-[1.5px] border-[#111110] bg-white p-4 space-y-3">
                <textarea
                  rows={8}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Paste your resume text (experience, shipped projects, stack)…"
                  className="w-full flex-1 text-xs leading-relaxed text-[#111110] placeholder-[#A8A29E] bg-transparent outline-none resize-none font-mono-data"
                />
                <div className="flex items-center justify-between pt-2.5 border-t border-[#CFC9BC]">
                  <span className="text-[10px] font-mono-data text-[#767168]">
                    {pasteText.trim() ? `${pasteText.trim().split(/\s+/).length} WORDS` : 'EMPTY BUFFER'}
                  </span>
                  <button
                    type="button"
                    onClick={handleAnalyzePaste}
                    className="px-4 py-2 bg-[#D9381E] hover:bg-[#111110] text-[#F9F7F2] text-xs font-mono-data uppercase tracking-wider font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>Calibrate</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {parseError && (
              <div className="p-3 border border-[#D9381E] bg-[#FDECE8] text-xs text-[#9A3412] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#D9381E]" />
                <span>{parseError}</span>
              </div>
            )}

            <p className="text-[11px] font-mono-data text-[#4A4741] leading-relaxed">
              PDF text extraction runs inside an isolated Web Worker (<code className="text-[#111110]">pdfjs-dist</code>)
              on your device. No file ever hits a network endpoint.
            </p>
          </div>
        </section>

        {/* Instant Sample Calibration Presets (Architectural 3-Column Strip) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between text-[11px] font-mono-data uppercase tracking-[0.14em] text-[#4A4741]">
            <span>02 // OR LOAD A CALIBRATION SAMPLE (1-CLICK DEMO)</span>
            <button
              type="button"
              onClick={onGoToFeed}
              className="text-[#111110] font-semibold hover:text-[#D9381E] inline-flex items-center gap-1 transition-colors"
            >
              <span>SKIP TO {totalJobs} LIVE ROLES</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 border border-[#111110] divide-y md:divide-y-0 md:divide-x divide-[#111110] bg-[#F9F7F2]">
            {SAMPLE_RESUMES.map((sample, idx) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => {
                  const parsed = buildCandidateResume(sample.text, sample.label);
                  trackEvent('resume_uploaded', { method: 'sample', sampleId: sample.id });
                  trackEvent('report_viewed', { skills: parsed.skills.length });
                  onSetCandidate(parsed);
                }}
                className="text-left p-5 hover:bg-[#111110] hover:text-[#F9F7F2] transition-colors group"
              >
                <div className="flex items-center justify-between text-[10px] font-mono-data uppercase tracking-wider text-[#767168] group-hover:text-[#D9381E]">
                  <span>SAMPLE // 0{idx + 1}</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </div>
                <div className="font-editorial text-xl font-medium mt-1.5">{sample.label}</div>
                <p className="text-xs text-[#4A4741] group-hover:text-[#B8B2A6] mt-1 leading-relaxed">
                  {sample.subtitle}
                </p>
              </button>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // =========================================================================
  // STATE B: THE CALIBRATED INSTRUMENT REPORT (SWISS BROADSHEET)
  // =========================================================================
  const topPreviewMatches = report.matches.slice(0, 5);
  const topMatchId = topPreviewMatches[0]?.job.id ?? '';
  const passedSignals = report.signalAudit.filter((s) => s.passed).length;

  // Composite Readiness Index (0..100) calibrated transparently from real data
  const reachScore = Math.min(100, Math.round(((report.strongFitCount * 2 + report.goodFitCount) / 80) * 100));
  const proofScore = Math.round((passedSignals / report.signalAudit.length) * 100);
  const stackScore = Math.min(100, Math.round((candidate.skills.length / 10) * 100));
  const accessScore = Math.min(100, Math.round((report.directEmailFitCount / 20) * 100));
  const compositeReadiness = Math.round(reachScore * 0.4 + proofScore * 0.3 + stackScore * 0.2 + accessScore * 0.1);
  const dialLabel =
    compositeReadiness >= 75 ? 'High Signal' : compositeReadiness >= 50 ? 'Competitive' : 'Needs Calibration';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-8 animate-paper-reveal">
      {/* Top Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#111110] text-xs">
        <div className="flex flex-wrap items-center gap-2 font-mono-data text-[11px] text-[#4A4741]">
          <Lock className="w-3.5 h-3.5 text-[#0D6847]" />
          <span className="uppercase">
            SOURCE: <strong className="text-[#111110]">{candidate.sourceLabel}</strong>
          </span>
          <span>//</span>
          <span>{report.editionNumber}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSetCandidate(null)}
            className="px-3 py-1.5 border border-[#111110] bg-[#F9F7F2] hover:bg-[#111110] hover:text-[#F9F7F2] text-[11px] font-mono-data uppercase tracking-wider font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>New CV</span>
          </button>

          <button
            type="button"
            onClick={onGoToFeed}
            className="px-3.5 py-1.5 bg-[#D9381E] hover:bg-[#111110] text-[#F9F7F2] text-[11px] font-mono-data uppercase tracking-wider font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Open {report.strongFitCount + report.goodFitCount} Matches</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* HERO GRID: Left 7 Cols Editorial Verdict + Pro Launchers | Right 5 Cols Braun Radial Signal Dial */}
      <section className="grid grid-cols-1 lg:grid-cols-12 border border-[#111110] bg-[#F9F7F2]">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6 lg:border-r border-[#111110]">
          <div className="space-y-4">
            <div className="text-[10px] font-mono-data uppercase tracking-[0.16em] text-[#D9381E] font-semibold">
              {candidate.roles[0]}
              {candidate.yearsOfExperience !== null ? ` // ~${candidate.yearsOfExperience} YRS EXP` : ''} //{' '}
              {candidate.skills.length} SKILLS EXTRACTED
            </div>

            <h1 className="font-editorial text-4xl sm:text-5xl font-medium text-[#111110] leading-[1.04] tracking-[-0.02em]">
              {report.verdictHeadline}
            </h1>

            <p className="text-[15px] text-[#4A4741] leading-relaxed">{report.verdictSubline}</p>
          </div>

          {/* Interactive Hardware-Style Skill Switchboard */}
          <div className="space-y-2.5 pt-4 border-t border-[#CFC9BC]">
            <div className="text-[10px] font-mono-data uppercase tracking-[0.14em] text-[#767168]">
              ACTIVE STACK SWITCHBOARD — TOGGLE SKILLS TO RE-CALIBRATE LIVE
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {candidate.skills.map((skill) => (
                <span
                  key={skill}
                  className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 border border-[#111110] bg-white text-xs font-mono-data text-[#111110]"
                >
                  <span>{skill}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveSkill(skill)}
                    className="p-0.5 text-[#767168] hover:text-[#D9381E] transition-colors"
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
                  placeholder="+ Add skill…"
                  className="w-32 focus:w-44 transition-all px-2.5 py-1 border border-dashed border-[#767168] focus:border-[#111110] bg-transparent text-xs font-mono-data text-[#111110] placeholder-[#767168] outline-none"
                />
                {skillInput.trim() && availableSuggestions.length > 0 && (
                  <div className="absolute left-0 top-full mt-1 w-48 bg-white border border-[#111110] shadow-lg z-30 py-1">
                    {availableSuggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          onAddSkill(s);
                          setSkillInput('');
                        }}
                        className="w-full text-left px-3 py-1.5 text-xs font-mono-data text-[#111110] hover:bg-[#EFECE4] flex items-center justify-between"
                      >
                        <span>{s}</span>
                        <Plus className="w-3 h-3 text-[#D9381E]" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Direct Launchers into the 3 Monetizable Pro Studios */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-3 border-t border-[#CFC9BC]">
            <button
              type="button"
              onClick={() => topMatchId && onOpenTailorForJob(topMatchId)}
              className="px-3 py-2.5 border border-[#111110] bg-white hover:bg-[#111110] hover:text-[#F9F7F2] text-left transition-colors group"
            >
              <div className="flex items-center justify-between text-[10px] font-mono-data uppercase text-[#D9381E] group-hover:text-[#F9F7F2]">
                <span>PRO // TAILOR</span>
                <SlidersHorizontal className="w-3 h-3" />
              </div>
              <div className="text-xs font-semibold mt-0.5">Tailor ATS PDF</div>
            </button>

            <button
              type="button"
              onClick={() => topMatchId && onOpenPrepForJob(topMatchId)}
              className="px-3 py-2.5 border border-[#111110] bg-white hover:bg-[#111110] hover:text-[#F9F7F2] text-left transition-colors group"
            >
              <div className="flex items-center justify-between text-[10px] font-mono-data uppercase text-[#D9381E] group-hover:text-[#F9F7F2]">
                <span>PRO // DRILL</span>
                <BookOpen className="w-3 h-3" />
              </div>
              <div className="text-xs font-semibold mt-0.5">Prep Gap Interview</div>
            </button>

            <button
              type="button"
              onClick={onOpenOfferLab}
              className="px-3 py-2.5 border border-[#111110] bg-white hover:bg-[#111110] hover:text-[#F9F7F2] text-left transition-colors group"
            >
              <div className="flex items-center justify-between text-[10px] font-mono-data uppercase text-[#D9381E] group-hover:text-[#F9F7F2]">
                <span>PRO // COMP</span>
                <Scale className="w-3 h-3" />
              </div>
              <div className="text-xs font-semibold mt-0.5">Model ESOP Offers</div>
            </button>
          </div>
        </div>

        {/* RIGHT 5 COLS: Bespoke Braun Radial Signal Gauge */}
        <div className="lg:col-span-5 bg-[#111110] flex flex-col justify-between">
          <SignalGauge
            score={compositeReadiness}
            label={dialLabel}
            editionNumber={report.editionNumber}
            axes={[
              { code: 'A1', label: 'STRONG FITS', value: reachScore, readout: String(report.strongFitCount) },
              { code: 'A2', label: 'GOOD FITS', value: Math.min(100, report.goodFitCount * 2), readout: String(report.goodFitCount) },
              { code: 'A3', label: 'PROOF AUDIT', value: proofScore, readout: `${passedSignals}/4` },
              { code: 'A4', label: 'DIRECT EMAILS', value: accessScore, readout: String(report.directEmailFitCount) },
            ]}
          />
        </div>
      </section>

      {/* SECOND BAND: Architectural 12-Col Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT 7 COLS */}
        <div className="lg:col-span-7 space-y-6">
          {/* 01 // Concrete Next Action */}
          <div className="border border-[#111110] border-l-4 border-l-[#D9381E] bg-[#F9F7F2] p-6 space-y-2">
            <div className="text-[10px] font-mono-data uppercase tracking-[0.16em] text-[#D9381E] font-semibold">
              01 // HIGHEST-LEVERAGE NEXT STEP
            </div>
            <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-[#111110] leading-snug">
              {report.nextStepTitle}
            </h2>
            <p className="text-[13.5px] text-[#4A4741] leading-relaxed">{report.nextStepBody}</p>
          </div>

          {/* 02 // Roles You Fit */}
          <div className="border border-[#111110] bg-[#F9F7F2]">
            <div className="px-5 py-3 border-b border-[#111110] bg-[#EFECE4] flex items-center justify-between">
              <h2 className="text-xs font-mono-data uppercase tracking-[0.14em] font-semibold text-[#111110]">
                02 // ROLES YOU ACTUALLY FIT
              </h2>
              <span className="text-[10px] font-mono-data text-[#767168]">CV EVIDENCE</span>
            </div>
            <div className="divide-y divide-[#CFC9BC]">
              {report.topRoles.map((item) => (
                <div key={item.role} className="p-5 space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="font-editorial text-xl font-medium text-[#111110]">{item.role}</h3>
                    <span className="text-xs font-mono-data font-semibold text-[#0D6847] shrink-0">
                      {item.matchingJobsCount} LIVE ROLES
                    </span>
                  </div>
                  <p className="text-xs text-[#4A4741] leading-relaxed">{item.note}</p>
                </div>
              ))}
            </div>
          </div>

          {/* 03 // 4-Point Signal Audit + Fact-Locked Bullet Lab */}
          <div className="border border-[#111110] bg-[#F9F7F2]">
            <div className="px-5 py-3 border-b border-[#111110] bg-[#EFECE4] flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-mono-data uppercase tracking-[0.14em] font-semibold text-[#111110]">
                03 // 4-POINT FOUNDER SKIM AUDIT
              </h2>
              <button
                type="button"
                onClick={() => setIsBulletLabOpen(true)}
                className="text-[11px] font-mono-data uppercase tracking-wider font-semibold text-[#D9381E] hover:underline inline-flex items-center gap-1"
              >
                <PenLine className="w-3 h-3" />
                <span>Open X-Y-Z Bullet Lab</span>
              </button>
            </div>
            <div className="divide-y divide-[#CFC9BC]">
              {report.signalAudit.map((check) => (
                <div key={check.label} className="p-4 sm:p-5 flex items-start gap-3">
                  {check.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-[#0D6847] shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[#D9381E] shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-[#111110] uppercase font-mono-data tracking-wide">
                      {check.label}
                    </div>
                    <p className="text-xs text-[#4A4741] leading-relaxed">{check.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT 5 COLS: Missing Skills Demand + Newspaper Share Clipping */}
        <div className="lg:col-span-5 space-y-6">
          {/* 04 // Top 3 Missing Skills */}
          <div className="border border-[#111110] bg-[#F9F7F2]">
            <div className="px-5 py-3 border-b border-[#111110] bg-[#EFECE4] flex items-center justify-between">
              <h2 className="text-xs font-mono-data uppercase tracking-[0.14em] font-semibold text-[#111110]">
                04 // TOP MISSING SKILLS
              </h2>
              <span className="text-[10px] font-mono-data text-[#D9381E] font-semibold">LIVE DEMAND</span>
            </div>

            <div className="p-5 space-y-5">
              {report.topMissingSkills.length === 0 ? (
                <p className="text-xs text-[#4A4741]">No glaring skill gaps across your matching roles.</p>
              ) : (
                report.topMissingSkills.map((gap, idx) => (
                  <div key={gap.skill} className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-bold text-[#111110]">
                        <span className="font-mono-data text-xs text-[#767168] mr-1.5">0{idx + 1}</span>
                        {gap.skill}
                      </span>
                      <span className="text-xs font-mono-data font-semibold text-[#111110]">
                        {gap.demandPct}% ({gap.demandCount})
                      </span>
                    </div>

                    <div className="w-full h-2.5 bg-[#DDD7CA]">
                      <div
                        className={`h-full transition-all duration-500 ${
                          idx === 0 ? 'bg-[#D9381E]' : 'bg-[#111110]'
                        }`}
                        style={{ width: `${Math.max(8, Math.min(100, gap.demandPct))}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#4A4741]">
                      <span>
                        {gap.unlocksCount > 0
                          ? `Promotes +${gap.unlocksCount} roles up a tier`
                          : 'Frequently paired with your core stack'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onAddSkill(gap.skill)}
                        className="font-mono-data text-[10px] uppercase tracking-wider font-semibold text-[#0D6847] hover:underline"
                      >
                        + Simulate
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* 05 // Shareable Swiss Report Card */}
          <div className="border border-[#111110] bg-[#F9F7F2] p-5 space-y-4">
            <div className="flex items-center justify-between text-[10px] font-mono-data uppercase tracking-[0.14em] text-[#4A4741]">
              <span className="font-semibold text-[#111110]">05 // SHAREABLE REPORT CARD</span>
              <span>NO EMAIL / PHONE</span>
            </div>

            {/* Live Clipping Preview */}
            <div className="border-[1.5px] border-[#111110] bg-[#EFECE4]">
              <div className="bg-[#111110] text-[#F9F7F2] px-3.5 py-2 flex items-center justify-between text-[9.5px] font-mono-data uppercase tracking-wider">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#D9381E]" />
                  <span>JOBPILOT // REALITY CHECK</span>
                </span>
                <span className="text-[#9E988D]">{report.editionNumber}</span>
              </div>

              <div className="p-4 space-y-3">
                <div className="text-[9.5px] font-mono-data uppercase tracking-wider text-[#D9381E] font-semibold">
                  {candidate.roles[0]} // {report.totalJobsScanned} LIVE ROLES
                </div>
                <p className="font-editorial text-2xl font-medium text-[#111110] leading-tight">
                  {report.verdictHeadline}
                </p>
                <p className="text-xs text-[#4A4741] leading-relaxed">{report.shareOneLiner}</p>

                <div className="grid grid-cols-3 pt-3 border-t border-[#111110] divide-x divide-[#CFC9BC] text-center">
                  <div>
                    <div className="font-editorial text-2xl font-semibold text-[#0D6847]">
                      {report.strongFitCount}
                    </div>
                    <div className="text-[9.5px] font-mono-data uppercase text-[#4A4741]">Strong</div>
                  </div>
                  <div>
                    <div className="font-editorial text-2xl font-semibold text-[#111110]">
                      {report.goodFitCount}
                    </div>
                    <div className="text-[9.5px] font-mono-data uppercase text-[#4A4741]">Good</div>
                  </div>
                  <div className="px-1">
                    <div className="font-editorial text-xl font-semibold text-[#D9381E] truncate">
                      {report.topMissingSkills[0]?.skill ?? 'None'}
                    </div>
                    <div className="text-[9.5px] font-mono-data uppercase text-[#4A4741]">Top Gap</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Export Controls */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleDownloadPng}
                className="col-span-2 px-3.5 py-2.5 bg-[#111110] hover:bg-[#D9381E] text-[#F9F7F2] text-xs font-mono-data uppercase tracking-wider font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download 1200×675 PNG</span>
              </button>

              <button
                type="button"
                onClick={handleCopyImage}
                className="px-3 py-2 border border-[#111110] bg-white hover:bg-[#EFECE4] text-[#111110] text-[11px] font-mono-data uppercase font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Copy Img</span>
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyPostText}
                  className="px-2 py-2 border border-[#111110] bg-white hover:bg-[#EFECE4] text-[#111110] text-[11px] font-mono-data uppercase font-semibold inline-flex items-center justify-center gap-1 transition-colors"
                  title="Copy LinkedIn / X caption"
                >
                  {shareFeedback?.includes('caption') ? (
                    <Check className="w-3.5 h-3.5 text-[#0D6847]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Post</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyShareLink}
                  className="px-2 py-2 border border-[#111110] bg-white hover:bg-[#EFECE4] text-[#111110] text-[11px] font-mono-data uppercase font-semibold inline-flex items-center justify-center gap-1 transition-colors"
                  title="Copy anonymized share link"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Link</span>
                </button>
              </div>
            </div>

            {shareFeedback && (
              <p className="text-[11px] font-mono-data text-[#0D6847] font-medium">{shareFeedback}</p>
            )}
          </div>
        </div>
      </section>

      {/* THIRD BAND: Top 5 Live Matches Table with Direct Pro Studio Actions */}
      <section className="border border-[#111110] bg-[#F9F7F2]">
        <div className="px-5 py-3.5 border-b border-[#111110] bg-[#EFECE4] flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-mono-data uppercase tracking-[0.14em] font-semibold text-[#111110]">
            06 // TOP 5 LIVE MATCHES RIGHT NOW
          </h2>
          <button
            type="button"
            onClick={onGoToFeed}
            className="text-xs font-mono-data uppercase tracking-wider font-semibold text-[#D9381E] hover:underline inline-flex items-center gap-1"
          >
            <span>Open Live Desk ({report.totalJobsScanned})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="divide-y divide-[#CFC9BC]">
          {topPreviewMatches.map((m) => (
            <div
              key={m.job.id}
              onClick={() => onInspectMatch(m)}
              className="p-4 sm:px-5 hover:bg-[#EFECE4]/70 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3 cursor-pointer group"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-sm font-bold text-[#111110] group-hover:text-[#D9381E] transition-colors">
                    {m.job.company}
                  </span>
                  <span className="text-[#CFC9BC]">//</span>
                  <span className="text-sm text-[#4A4741] truncate">{m.job.title}</span>
                  {m.job.salary && (
                    <span className="text-xs font-mono-data font-semibold text-[#111110] bg-[#EFECE4] px-1.5 py-0.5 border border-[#CFC9BC]">
                      {m.job.salary}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#4A4741]">{m.reasonLine}</p>
              </div>

              <div
                className="flex flex-wrap items-center gap-2 shrink-0"
                onClick={(e) => e.stopPropagation()}
              >
                <span
                  className={`px-2 py-1 text-[11px] font-mono-data font-semibold border ${
                    m.tier === 'strong'
                      ? 'bg-[#E2F1EA] border-[#0D6847] text-[#0D6847]'
                      : 'bg-white border-[#CFC9BC] text-[#4A4741]'
                  }`}
                >
                  {m.score}% {m.tierLabel.toUpperCase()}
                </span>

                <button
                  type="button"
                  onClick={() => onOpenTailorForJob(m.job.id)}
                  className="px-2.5 py-1 border border-[#111110] bg-white hover:bg-[#111110] hover:text-[#F9F7F2] text-[11px] font-mono-data uppercase font-semibold transition-colors"
                >
                  Tailor CV
                </button>

                <button
                  type="button"
                  onClick={() => onOpenPrepForJob(m.job.id)}
                  className="px-2.5 py-1 border border-[#111110] bg-white hover:bg-[#D9381E] hover:border-[#D9381E] hover:text-[#F9F7F2] text-[11px] font-mono-data uppercase font-semibold transition-colors"
                >
                  Prep
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Verdict Accuracy Calibration Feedback */}
      <section className="p-4 border border-[#CFC9BC] bg-[#F9F7F2] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-mono-data text-[11px] uppercase tracking-wider text-[#4A4741]">
            CALIBRATION CHECK // WAS THIS VERDICT ACCURATE?
          </span>

          {feedbackSaved ? (
            <span className="font-mono-data text-[#0D6847] font-semibold">
              LOGGED — THANK YOU.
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
                className="px-3 py-1 border border-[#111110] bg-white hover:bg-[#0D6847] hover:border-[#0D6847] hover:text-white text-[11px] font-mono-data uppercase font-semibold transition-colors"
              >
                Spot on
              </button>
              <button
                type="button"
                onClick={() => setVerdictVote('off')}
                className={`px-3 py-1 border text-[11px] font-mono-data uppercase font-semibold transition-colors ${
                  verdictVote === 'off'
                    ? 'border-[#D9381E] bg-[#FDECE8] text-[#D9381E]'
                    : 'border-[#111110] bg-white hover:border-[#D9381E] text-[#111110]'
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
              className="flex-1 px-3 py-1.5 bg-white border border-[#111110] text-xs text-[#111110] outline-none"
            />
            <a
              href={`https://github.com/SAJAL-MALHOTRA/jobpilot/issues/new?title=${encodeURIComponent('Reality Check parser feedback')}&body=${encodeURIComponent(verdictNote || 'What was off:')}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                trackEvent('feedback_submitted', { rating: 'off' });
                setFeedbackSaved(true);
              }}
              className="px-3.5 py-1.5 bg-[#111110] text-[#F9F7F2] text-xs font-mono-data uppercase font-semibold text-center hover:bg-[#D9381E] transition-colors shrink-0"
            >
              Send feedback ↗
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
