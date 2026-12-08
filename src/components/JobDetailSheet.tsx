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
      <p key={pIdx} className="text-[14px] leading-[1.68] text-[#292524] whitespace-pre-line">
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
                  className="text-[#0F5132] underline underline-offset-2 decoration-[#0F5132]/40 hover:decoration-[#0F5132] break-all"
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
        className="fixed inset-0 bg-[#141413]/35 backdrop-blur-[2px] transition-opacity"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${job.company} — ${job.title}`}
        className="relative z-10 w-full max-w-2xl bg-[#F9F7F2] border-l-2 border-[#111110] h-full flex flex-col shadow-2xl animate-sheet-in"
      >
        {/* Top Sheet Bar */}
        <div className="px-6 py-3.5 border-b border-[#111110] flex items-center justify-between gap-4 bg-[#111110] text-[#F9F7F2]">
          <div className="flex items-center gap-2 text-[10px] font-mono-data uppercase tracking-[0.14em] text-[#9E988D]">
            <span className="w-1.5 h-1.5 bg-[#D9381E] inline-block" />
            <span>{job.source}</span>
            {job.ycBacked && (
              <>
                <span>//</span>
                <span className="text-[#D9381E] font-semibold">YC-BACKED</span>
              </>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[#9E988D] hover:text-[#F9F7F2] hover:bg-[#262522] transition-colors"
            aria-label="Close detail sheet"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {/* Header Block */}
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#57534E]">
                  {job.company}
                </p>
                <h2 className="font-editorial text-3xl sm:text-4xl text-[#141413] leading-[1.1]">
                  {job.title}
                </h2>
              </div>
              {candidate && (
                <div
                  className={`shrink-0 px-3 py-1.5 rounded border text-right font-mono-data ${
                    tier === 'strong'
                      ? 'bg-[#E8F3EC] border-[#0F5132]/25 text-[#0F5132]'
                      : tier === 'good'
                        ? 'bg-[#F7F5F0] border-[#141413]/20 text-[#141413]'
                        : 'bg-[#FEF3EC] border-[#9A3412]/25 text-[#9A3412]'
                  }`}
                >
                  <div className="text-lg font-semibold leading-none">{score}%</div>
                  <div className="text-[10px] uppercase tracking-wider mt-0.5">{tierLabel}</div>
                </div>
              )}
            </div>

            {/* Metadata row */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#57534E]">
              {job.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#78716C]" />
                  {job.location}
                </span>
              )}
              {job.salary && (
                <span className="font-mono-data font-semibold text-[#141413]">
                  {job.salary}
                </span>
              )}
              <span className="inline-flex items-center gap-1 font-mono-data">
                <Calendar className="w-3.5 h-3.5 text-[#78716C]" />
                Posted {formatDate(job.postedAt)}
              </span>
            </div>

            {/* Primary Actions */}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {job.link && (
                <a
                  href={job.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded bg-[#141413] text-[#F7F5F0] hover:bg-[#292524] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>Apply / Careers</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}

              <a
                href={job.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded border border-[#D6D0C4] bg-white hover:border-[#141413] text-[#141413] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <span>{job.sourceType === 'ats' ? `Source: ${job.source}` : 'Source on HN'}</span>
                <ExternalLink className="w-3.5 h-3.5 text-[#78716C]" />
              </a>

              <button
                onClick={() => onToggleSave(job.id)}
                className={`px-3.5 py-2 rounded border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  isSaved
                    ? 'bg-[#E8F3EC] border-[#0F5132]/30 text-[#0F5132]'
                    : 'bg-white border-[#D6D0C4] text-[#141413] hover:border-[#141413]'
                }`}
              >
                <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                <span>{isSaved ? 'Saved' : 'Save'}</span>
              </button>
            </div>
          </div>

          {/* Match Explanation Box (when resume is loaded) */}
          {candidate && (
            <div className="p-4 rounded bg-[#F7F5F0] border border-[#E2DDD3] space-y-2.5">
              <p className="text-xs font-medium text-[#141413]">{reasonLine}</p>
              {(matchedSkills.length > 0 || missingSkills.length > 0) && (
                <div className="flex flex-wrap gap-1.5">
                  {matchedSkills.map((sk) => (
                    <span
                      key={sk}
                      className="px-2 py-0.5 rounded text-[11px] font-medium bg-[#E8F3EC] text-[#0F5132] border border-[#0F5132]/20"
                    >
                      ✓ {sk}
                    </span>
                  ))}
                  {missingSkills.map((sk) => (
                    <span
                      key={sk}
                      className="px-2 py-0.5 rounded text-[11px] text-[#78716C] border border-dashed border-[#C7C0B2]"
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
            <div className="px-4 py-3 rounded bg-white border border-[#E2DDD3] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs min-w-0">
                <Mail className="w-4 h-4 text-[#0F5132] shrink-0" />
                <span className="text-[#57534E]">Public email in post:</span>
                <span className="font-mono-data font-medium text-[#141413] truncate">{job.contactEmail}</span>
              </div>
              <button
                onClick={handleCopyEmail}
                className="text-xs font-medium text-[#0F5132] hover:underline inline-flex items-center gap-1"
              >
                {copied === 'email' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied === 'email' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}

          {/* View Switcher: Original Post vs Draft Honest Pitch */}
          <div className="border-b border-[#E2DDD3] flex items-center gap-6">
            <button
              onClick={() => setView('post')}
              className={`pb-2.5 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                view === 'post'
                  ? 'border-[#141413] text-[#141413]'
                  : 'border-transparent text-[#78716C] hover:text-[#141413]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Original Post</span>
            </button>
            <button
              onClick={() => setView('pitch')}
              className={`pb-2.5 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                view === 'pitch'
                  ? 'border-[#141413] text-[#141413]'
                  : 'border-transparent text-[#78716C] hover:text-[#141413]'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Draft Honest Pitch</span>
            </button>
          </div>

          {view === 'post' ? (
            <div className="space-y-4 pb-8">{renderTextWithLinks(job.text)}</div>
          ) : (
            <div className="space-y-4 pb-8">
              <p className="text-xs text-[#57534E] leading-relaxed">
                Founders ignore 3-paragraph AI cover letters. Keep this under 100 words, reference what they actually
                wrote, and be upfront about any skill gap. Edit freely before sending.
              </p>

              <div className="space-y-1.5">
                <label className="text-[11px] font-mono-data uppercase tracking-wider text-[#57534E]">
                  Subject line
                </label>
                <input
                  type="text"
                  value={pitchSubject}
                  onChange={(e) => setPitchSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded bg-white border border-[#D6D0C4] focus:border-[#141413] text-sm text-[#141413] outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-mono-data uppercase tracking-wider text-[#57534E]">
                  Message
                </label>
                <textarea
                  rows={11}
                  value={pitchBody}
                  onChange={(e) => setPitchBody(e.target.value)}
                  className="w-full px-3.5 py-3 rounded bg-white border border-[#D6D0C4] focus:border-[#141413] text-[13.5px] leading-relaxed text-[#141413] outline-none resize-y"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  onClick={handleCopyPitch}
                  className="px-4 py-2 rounded bg-[#141413] text-[#F7F5F0] hover:bg-[#292524] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  {copied === 'pitch' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied === 'pitch' ? 'Copied & marked pitched' : 'Copy pitch'}</span>
                </button>

                {mailtoHref && (
                  <a
                    href={mailtoHref}
                    onClick={() => onMarkPitched?.(job.id)}
                    className="px-4 py-2 rounded border border-[#0F5132] bg-[#E8F3EC] text-[#0F5132] hover:bg-[#d8ebdf] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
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
