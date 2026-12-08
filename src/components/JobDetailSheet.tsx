import React, { useState, useEffect } from 'react';
import type { CandidateResume, JobMatchResult } from '../types';
import { buildHonestPitch } from '../lib/pitchBuilder';
import { trackEvent } from '../lib/analytics';
import { MatchBreakdown } from './MatchBreakdown';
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
  onAddSkill?: (skill: string) => void;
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
      <p key={pIdx} className="text-[14px] leading-[1.7] text-[var(--ink-secondary)] whitespace-pre-line">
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
                  className="text-[var(--cobalt-ink)] underline underline-offset-2 decoration-[var(--cobalt-border)] hover:decoration-[var(--cobalt-ink)] break-all"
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
  onAddSkill,
  onClose,
  initialView = 'post',
}) => {
  const initialDraft = match ? buildHonestPitch(match, candidate) : { subject: '', body: '' };
  const [view, setView] = useState<'post' | 'pitch'>(initialView);
  const [pitchSubject, setPitchSubject] = useState(initialDraft.subject);
  const [pitchBody, setPitchBody] = useState(initialDraft.body);
  const [copied, setCopied] = useState<'pitch' | 'email' | null>(null);

  // Lock background scroll cleanly without touching scrollY so closing preserves mobile scroll position
  useEffect(() => {
    if (!match) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [match, onClose]);

  if (!match) return null;

  const { job, reasonLine } = match;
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
        className="fixed inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity"
        aria-hidden="true"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${job.company} — ${job.title}`}
        className="relative z-10 w-full max-w-2xl surface-float border-y-0 border-r-0 h-full flex flex-col animate-sheet-in"
      >
        {/* Top Sheet Bar */}
        <div className="px-5 sm:px-7 py-3.5 border-b border-[var(--rule-hairline)] flex items-center justify-between gap-4 bg-[var(--bg-surface)]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
            <span className="font-semibold text-[var(--ink-primary)]">{job.company}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-data text-[11px]">
              {job.sourceType === 'ats' ? job.source.replace(' ATS', '') : 'HN Direct'}
            </span>
            {job.ycBacked && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-data text-[11px]">YC-backed</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 -mr-2 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] inline-flex items-center justify-center transition-colors"
            aria-label="Close job details"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 sm:py-6 space-y-5">
          {/* Header Block */}
          <div className="space-y-3.5">
            <h2 className="font-editorial text-xl sm:text-2xl font-bold text-[var(--ink-primary)] leading-snug">
              {job.title}
            </h2>

            {/* Metadata row */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--ink-secondary)]">
              {job.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
                  {job.location}
                </span>
              )}
              {job.salary && (
                <span className="font-mono-data font-semibold text-[var(--ink-primary)]">{job.salary}</span>
              )}
              <span className="inline-flex items-center gap-1 font-mono-data text-[var(--ink-muted)]">
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                {formatDate(job.postedAt)}
              </span>
            </div>

            {/* Priority Primary Actions: Apply + Save */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a
                href={job.link || job.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-5 py-2.5 rounded-md bg-[var(--cobalt)] text-white hover:bg-[var(--cobalt-hover)] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <span>{job.link ? 'Apply' : 'View posting'}</span>
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
              </a>

              <button
                type="button"
                onClick={() => onToggleSave(job.id)}
                aria-pressed={isSaved}
                className={`min-h-[44px] px-4 py-2.5 rounded-md border text-sm font-semibold inline-flex items-center gap-1.5 transition-colors ${
                  isSaved
                    ? 'bg-[var(--cobalt-soft)] border-[var(--cobalt)] text-[var(--cobalt-ink)]'
                    : 'bg-[var(--bg-surface)] border-[var(--rule-strong)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} aria-hidden="true" />
                <span>{isSaved ? 'Saved' : 'Save'}</span>
              </button>

              {job.link && job.sourceUrl !== job.link && (
                <a
                  href={job.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3 py-2.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink-primary)] inline-flex items-center gap-1 transition-colors"
                >
                  <span>Source</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>

          {/* Signature Match Breakdown (strictly when resume is loaded) */}
          {candidate && (
            <div className="space-y-2">
              <p className="text-xs text-[var(--ink-secondary)]">{reasonLine}</p>
              <MatchBreakdown match={match} variant="detail" onAddSkill={onAddSkill} />
            </div>
          )}

          {/* Direct Email Banner (ONLY if explicitly present in the public HN post) */}
          {job.contactEmail && (
            <div className="px-3.5 py-2.5 rounded-md bg-[var(--bg-recessed)] border border-[var(--rule-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Mail className="w-3.5 h-3.5 text-[var(--ok-ink)] shrink-0" aria-hidden="true" />
                <span className="text-[var(--ink-muted)] shrink-0">Public email:</span>
                <span className="font-mono-data font-medium text-[var(--ink-primary)] truncate">{job.contactEmail}</span>
              </div>
              <button
                type="button"
                onClick={handleCopyEmail}
                className="min-h-[34px] px-2.5 py-1 rounded border border-[var(--rule-strong)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--cobalt-ink)] hover:border-[var(--cobalt)] inline-flex items-center gap-1 transition-colors"
              >
                {copied === 'email' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied === 'email' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}

          {/* View Switcher: Listing details vs Direct note */}
          <div className="border-b border-[var(--rule-hairline)] flex items-center gap-6">
            <button
              type="button"
              onClick={() => setView('post')}
              className={`pb-2.5 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                view === 'post'
                  ? 'border-[var(--cobalt)] text-[var(--ink-primary)]'
                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Listing details</span>
            </button>
            <button
              type="button"
              onClick={() => setView('pitch')}
              className={`pb-2.5 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                view === 'pitch'
                  ? 'border-[var(--cobalt)] text-[var(--ink-primary)]'
                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Direct note</span>
            </button>
          </div>

          {view === 'post' ? (
            <div className="space-y-4 pb-8">
              {!candidate && match.jobSkills.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-[var(--rule-hairline)]">
                  <span className="font-mono-data text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)] mr-1">
                    Listed stack:
                  </span>
                  {match.jobSkills.map((sk) => (
                    <span
                      key={sk}
                      className="font-mono-data px-2 py-0.5 rounded bg-[var(--bg-recessed)] border border-[var(--rule-hairline)] text-[11px] text-[var(--ink-primary)]"
                    >
                      {sk}
                    </span>
                  ))}
                </div>
              )}
              {renderTextWithLinks(job.text)}
            </div>
          ) : (
            <div className="space-y-4 pb-8">
              <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                Keep founder outreach under 100 words, reference the specific listing, and be direct
                about any missing skills. Edit before copying.
              </p>

              <div className="space-y-1.5">
                <label htmlFor="sheet-pitch-subject" className="text-xs font-medium text-[var(--ink-primary)]">
                  Subject line
                </label>
                <input
                  id="sheet-pitch-subject"
                  type="text"
                  value={pitchSubject}
                  onChange={(e) => setPitchSubject(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-md bg-[var(--bg-surface)] border border-[var(--rule-strong)] focus:border-[var(--cobalt)] text-sm text-[var(--ink-primary)] outline-none transition-colors"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="sheet-pitch-body" className="text-xs font-medium text-[var(--ink-primary)]">
                  Message
                </label>
                <textarea
                  id="sheet-pitch-body"
                  rows={10}
                  value={pitchBody}
                  onChange={(e) => setPitchBody(e.target.value)}
                  className="w-full px-3.5 py-3 rounded-md bg-[var(--bg-surface)] border border-[var(--rule-strong)] focus:border-[var(--cobalt)] text-sm leading-relaxed text-[var(--ink-primary)] outline-none resize-y transition-colors"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleCopyPitch}
                  className="min-h-[42px] px-4 py-2 rounded-md bg-[var(--cobalt)] text-white hover:bg-[var(--cobalt-hover)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  {copied === 'pitch' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied === 'pitch' ? 'Copied & marked reached out' : 'Copy note'}</span>
                </button>

                {mailtoHref && (
                  <a
                    href={mailtoHref}
                    onClick={() => onMarkPitched?.(job.id)}
                    className="min-h-[42px] px-4 py-2 rounded-md border border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt-ink)] hover:border-[var(--cobalt)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Open in Mail</span>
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
