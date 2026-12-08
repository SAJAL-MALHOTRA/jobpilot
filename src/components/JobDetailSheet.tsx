import React, { useState, useEffect } from 'react';
import type { CandidateResume, JobMatchResult } from '../types';
import { buildHonestPitch } from '../lib/pitchBuilder';
import { trackEvent } from '../lib/analytics';
import {
  X,
  ExternalLink,
  Bookmark,
  Check,
  Copy,
  Mail,
  MapPin,
  Calendar,
  Send,
  FileText,
} from 'lucide-react';

interface JobDetailSheetProps {
  match: JobMatchResult | null;
  candidate: CandidateResume | null;
  isSaved: boolean;
  onToggleSave: (jobId: string) => void;
  onMarkPitched?: (jobId: string) => void;
  onClose: () => void;
  initialView?: 'post' | 'pitch';
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// Render plain post text with clickable http(s) links safely (no dangerouslySetInnerHTML)
function renderTextWithLinks(text: string): React.ReactNode {
  const paragraphs = text.split(/\n{2,}/);
  const urlSplit = /(https?:\/\/[^\s)>,]+)/g;

  return paragraphs.map((para, pIdx) => {
    const parts = para.split(urlSplit);
    return (
      <p key={pIdx} className="text-[14.5px] leading-[1.72] text-slate-700 whitespace-pre-line">
        {parts.map((part, idx) => {
          if (/^https?:\/\//.test(part)) {
            const clean = part.replace(/[.,;:!?]+$/, '');
            const trailing = part.slice(clean.length);
            return (
              <React.Fragment key={idx}>
                <a
                  href={clean}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 underline underline-offset-2 decoration-blue-600/30 hover:decoration-blue-600 break-all"
                >
                  {clean}
                </a>
                {trailing}
              </React.Fragment>
            );
          }
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        })}
      </p>
    );
  });
}

export const JobDetailSheet: React.FC<JobDetailSheetProps> = ({
  match,
  candidate,
  isSaved,
  onToggleSave,
  onMarkPitched,
  onClose,
  initialView = 'post',
}) => {
  const initialDraft = match ? buildHonestPitch(match, candidate) : { subject: '', body: '' };
  const [view, setView] = useState<'post' | 'pitch'>(initialView);
  const [pitchSubject, setPitchSubject] = useState(initialDraft.subject);
  const [pitchBody, setPitchBody] = useState(initialDraft.body);
  const [copied, setCopied] = useState<'pitch' | 'email' | null>(null);

  useEffect(() => {
    if (!match) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [match, onClose]);

  if (!match) return null;

  const { job, matchedSkills, missingSkills, score, tier, tierLabel, reasonLine } = match;
  const mailtoHref = job.contactEmail
    ? `mailto:${encodeURIComponent(job.contactEmail)}?subject=${encodeURIComponent(pitchSubject)}&body=${encodeURIComponent(pitchBody)}`
    : null;

  const handleCopyPitch = async () => {
    await navigator.clipboard.writeText(`Subject: ${pitchSubject}\n\n${pitchBody}`);
    setCopied('pitch');
    trackEvent('pitch_copied', { sourceType: job.sourceType ?? 'hn' });
    onMarkPitched?.(job.id);
    setTimeout(() => setCopied(null), 2000);
  };

  const handleCopyEmail = async () => {
    if (!job.contactEmail) return;
    await navigator.clipboard.writeText(job.contactEmail);
    setCopied('email');
    setTimeout(() => setCopied(null), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/25 backdrop-blur-sm transition-opacity"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${job.company} — ${job.title}`}
        className="relative z-10 w-full max-w-2xl bg-white border-l border-slate-200/80 h-full flex flex-col shadow-2xl animate-sheet-in"
      >
        {/* Top Sheet Bar */}
        <div className="px-6 sm:px-8 py-4 border-b border-slate-200/80 flex items-center justify-between gap-4 bg-white">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-600 inline-block" />
              <span>{job.source}</span>
            </span>
            {job.ycBacked && (
              <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200/70 text-xs font-medium">
                YC-backed
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label="Close detail sheet"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 sm:px-8 py-6 sm:py-7 space-y-6">
          {/* Header Block */}
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <p className="text-sm font-semibold text-blue-600">
                  {job.company}
                </p>
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 leading-tight">
                  {job.title}
                </h2>
              </div>
              {candidate && (
                <div
                  className={`shrink-0 px-3.5 py-2 rounded-2xl border text-right ${
                    tier === 'strong'
                      ? 'bg-emerald-50 border-emerald-200/70 text-emerald-700'
                      : tier === 'good'
                        ? 'bg-blue-50 border-blue-200/70 text-blue-700'
                        : 'bg-amber-50 border-amber-200/70 text-amber-700'
                  }`}
                >
                  <div className="text-xl font-semibold tabular-nums leading-none">{score}%</div>
                  <div className="text-[11px] font-medium mt-1 opacity-85">{tierLabel}</div>
                </div>
              )}
            </div>

            {/* Metadata row */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
              {job.location && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  {job.location}
                </span>
              )}
              {job.salary && (
                <span className="font-semibold text-slate-900 tabular-nums">
                  {job.salary}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                Posted {formatDate(job.postedAt)}
              </span>
            </div>

            {/* Primary Actions */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {job.link && (
                <a
                  href={job.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-xl bg-blue-600 text-white hover:bg-blue-700 text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
                >
                  <span>Apply / Careers</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}

              <a
                href={job.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <span>{job.sourceType === 'ats' ? `Source: ${job.source}` : 'Source on HN'}</span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </a>

              <button
                onClick={() => onToggleSave(job.id)}
                className={`px-4 py-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  isSaved
                    ? 'bg-blue-50 border-blue-200/80 text-blue-700'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                }`}
              >
                <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                <span>{isSaved ? 'Saved' : 'Save'}</span>
              </button>
            </div>
          </div>

          {/* Match Explanation Box (when resume is loaded) */}
          {candidate && (
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/70 border border-slate-200/80 space-y-3">
              <p className="text-sm font-medium text-slate-800">{reasonLine}</p>
              {(matchedSkills.length > 0 || missingSkills.length > 0) && (
                <div className="flex flex-wrap gap-1.5">
                  {matchedSkills.map((sk) => (
                    <span
                      key={sk}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/70"
                    >
                      <Check className="w-3 h-3" />
                      <span>{sk}</span>
                    </span>
                  ))}
                  {missingSkills.map((sk) => (
                    <span
                      key={sk}
                      className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600"
                      title="Listed in this post, not yet on your resume"
                    >
                      Missing: {sk}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Direct Email Banner (ONLY if explicitly present in the public HN post) */}
          {job.contactEmail && (
            <div className="px-4 py-3.5 rounded-2xl bg-blue-50/60 border border-blue-200/70 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs min-w-0">
                <Mail className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="text-slate-600">Public email in post:</span>
                <span className="font-mono-data font-medium text-slate-900 truncate">{job.contactEmail}</span>
              </div>
              <button
                onClick={handleCopyEmail}
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-200/80 text-xs font-medium text-blue-700 hover:bg-blue-50 inline-flex items-center gap-1.5 transition-colors"
              >
                {copied === 'email' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied === 'email' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}

          {/* View Switcher: Original Post vs Draft Honest Pitch */}
          <div className="inline-flex p-1 rounded-xl bg-slate-100/90 border border-slate-200/70">
            <button
              onClick={() => setView('post')}
              className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-all ${
                view === 'post'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Original post</span>
            </button>
            <button
              onClick={() => setView('pitch')}
              className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-all ${
                view === 'pitch'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Draft honest pitch</span>
            </button>
          </div>

          {view === 'post' ? (
            <div className="space-y-4 pb-8">{renderTextWithLinks(job.text)}</div>
          ) : (
            <div className="space-y-4 pb-8">
              <p className="text-xs text-slate-500 leading-relaxed">
                Founders ignore 3-paragraph AI cover letters. Keep this under 100 words, reference what they actually
                wrote, and be upfront about any skill gap. Edit freely before sending.
              </p>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Subject line
                </label>
                <input
                  type="text"
                  value={pitchSubject}
                  onChange={(e) => setPitchSubject(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-sm text-slate-900 outline-none transition-all"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Message
                </label>
                <textarea
                  rows={11}
                  value={pitchBody}
                  onChange={(e) => setPitchBody(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-[14px] leading-relaxed text-slate-900 outline-none resize-y transition-all"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  onClick={handleCopyPitch}
                  className="px-4 py-2.5 rounded-xl bg-blue-600 text-white hover:bg-blue-700 text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
                >
                  {copied === 'pitch' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied === 'pitch' ? 'Copied & marked pitched' : 'Copy pitch'}</span>
                </button>

                {mailtoHref && (
                  <a
                    href={mailtoHref}
                    onClick={() => onMarkPitched?.(job.id)}
                    className="px-4 py-2.5 rounded-xl border border-blue-200/80 bg-blue-50 text-blue-700 hover:bg-blue-100/80 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Open in Mail ({job.contactEmail})</span>
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
