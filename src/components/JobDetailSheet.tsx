import React, { useState, useEffect } from 'react';
import type { CandidateResume, JobMatchResult } from '../types';
import { buildHonestPitch } from '../lib/pitchBuilder';
import { trackEvent } from '../lib/analytics';
import { MatchBreakdown } from './MatchBreakdown';
import { Button, Chip, Tabs } from './ui';
import {
  X,
  ExternalLink,
  Bookmark,
  Check,
  Copy,
  Mail,
  MapPin,
  Calendar,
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

function renderTextWithLinks(text: string): React.ReactNode {
  const paragraphs = text.split(/\n{2,}/);
  const urlSplit = /(https?:\/\/[^\s)>,]+)/g;

  return paragraphs.map((para, pIdx) => {
    const parts = para.split(urlSplit);
    return (
      <p
        key={pIdx}
        className="text-sm leading-relaxed whitespace-pre-line"
        style={{ color: 'var(--text-secondary)' }}
      >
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
                  className="underline underline-offset-2 break-all"
                  style={{ color: 'var(--accent-text)' }}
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

  const { job } = match;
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
    <div className="fixed inset-0 z-50 flex justify-end no-print">
      <div
        onClick={onClose}
        className="fixed inset-0 jp-modal-backdrop"
        aria-hidden="true"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${job.company} — ${job.title}`}
        className="relative z-10 w-full max-w-2xl h-full flex flex-col border-l animate-sheet-in"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-default)',
          boxShadow: 'var(--shadow-overlay)',
        }}
      >
        {/* Top Sheet Bar */}
        <div
          className="px-5 sm:px-7 py-3.5 border-b flex items-center justify-between gap-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Chip>{job.source}</Chip>
            {job.ycBacked && <Chip variant="warn">YC</Chip>}
            {job.remote && <Chip>Remote</Chip>}
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} className="!px-2" aria-label="Close detail sheet">
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-6 space-y-5">
          {/* Header Block */}
          <div className="space-y-3">
            <div className="space-y-1">
              <div className="font-mono-data text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {job.company}
              </div>
              <h2
                className="font-editorial text-xl sm:text-2xl font-bold leading-snug"
                style={{ color: 'var(--text-primary)' }}
              >
                {job.title}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              {job.location && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5" />
                  {job.location}
                </span>
              )}
              {job.salary && <Chip>{job.salary}</Chip>}
              <span className="inline-flex items-center gap-1.5 font-mono-data">
                <Calendar className="w-3.5 h-3.5" />
                {formatDate(job.postedAt)}
              </span>
            </div>

            {/* Primary Actions — Apply & Save clearly prioritized */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {job.link && (
                <a
                  href={job.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="jp-btn jp-btn-primary jp-btn-sm"
                >
                  <span>Apply / Careers</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}

              <Button
                variant={isSaved ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => onToggleSave(job.id)}
              >
                <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                <span>{isSaved ? 'Saved' : 'Save'}</span>
              </Button>

              <a
                href={job.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="jp-btn jp-btn-ghost jp-btn-sm"
              >
                <span>{job.sourceType === 'ats' ? `Source: ${job.source}` : 'Source on HN'}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Shared Match Breakdown (only when resume is loaded) */}
          {candidate && <MatchBreakdown match={match} />}

          {/* Direct Email Banner */}
          {job.contactEmail && (
            <div
              className="px-4 py-3 rounded-md border flex flex-wrap items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--bg-recessed)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center gap-2 text-xs min-w-0">
                <Mail className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
                <span style={{ color: 'var(--text-secondary)' }}>Email in post:</span>
                <span className="font-mono-data font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                  {job.contactEmail}
                </span>
              </div>
              <Button variant="secondary" size="sm" onClick={handleCopyEmail}>
                {copied === 'email' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied === 'email' ? 'Copied' : 'Copy'}</span>
              </Button>
            </div>
          )}

          {/* View Switcher */}
          <Tabs
            ariaLabel="Posting or pitch draft"
            value={view}
            onChange={setView}
            options={[
              { id: 'post', label: 'Original post' },
              { id: 'pitch', label: 'Draft direct note' },
            ]}
          />

          {view === 'post' ? (
            <div className="space-y-4 pb-8">{renderTextWithLinks(job.text)}</div>
          ) : (
            <div className="space-y-4 pb-8">
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Keep outreach under 100 words, cite shipped work, and edit freely before copying or opening your email client.
              </p>

              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                  Subject line
                </label>
                <input
                  type="text"
                  value={pitchSubject}
                  onChange={(e) => setPitchSubject(e.target.value)}
                  className="jp-input"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                  Message
                </label>
                <textarea
                  rows={11}
                  value={pitchBody}
                  onChange={(e) => setPitchBody(e.target.value)}
                  className="jp-input resize-y leading-relaxed"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button variant="primary" size="sm" onClick={handleCopyPitch}>
                  {copied === 'pitch' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied === 'pitch' ? 'Copied & marked pitched' : 'Copy draft'}</span>
                </Button>

                {mailtoHref && (
                  <a
                    href={mailtoHref}
                    onClick={() => onMarkPitched?.(job.id)}
                    className="jp-btn jp-btn-secondary jp-btn-sm"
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
