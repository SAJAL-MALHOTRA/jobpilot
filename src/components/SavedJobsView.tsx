import React from 'react';
import type { CandidateResume, JobMatchResult, SavedJobEntry, SavedStatus } from '../types';
import {
  Bookmark,
  ExternalLink,
  Trash2,
  Send,
  Download,
  ArrowRight,
  SlidersHorizontal,
  BookOpen,
} from 'lucide-react';

interface SavedJobsViewProps {
  candidate: CandidateResume | null;
  savedEntries: SavedJobEntry[];
  matchById: Map<string, JobMatchResult>;
  onUpdateStatus: (jobId: string, status: SavedStatus) => void;
  onUpdateNotes: (jobId: string, notes: string) => void;
  onRemoveSaved: (jobId: string) => void;
  onInspectMatch: (match: JobMatchResult, initialView?: 'post' | 'pitch') => void;
  onOpenTailorForJob: (jobId: string) => void;
  onOpenPrepForJob: (jobId: string) => void;
  onGoToFeed: () => void;
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

const STATUS_OPTIONS: { value: SavedStatus; label: string }[] = [
  { value: 'saved', label: 'Saved' },
  { value: 'pitched', label: 'Reached out' },
  { value: 'interviewing', label: 'Interviewing' },
  { value: 'passed', label: 'Archived' },
];

export const SavedJobsView: React.FC<SavedJobsViewProps> = ({
  candidate,
  savedEntries,
  matchById,
  onUpdateStatus,
  onUpdateNotes,
  onRemoveSaved,
  onInspectMatch,
  onOpenTailorForJob,
  onOpenPrepForJob,
  onGoToFeed,
}) => {
  const activeRows = savedEntries
    .map((entry) => ({ entry, match: matchById.get(entry.jobId) }))
    .filter((item): item is { entry: SavedJobEntry; match: JobMatchResult } => Boolean(item.match));

  const handleExportCsv = () => {
    const headers = ['Company', 'Role', 'Location', 'Salary', 'Status', 'Source URL', 'Notes'];
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = activeRows.map(({ entry, match }) =>
      [
        match.job.company,
        match.job.title,
        match.job.location,
        match.job.salary,
        entry.status,
        match.job.sourceUrl,
        entry.notes,
      ]
        .map(escape)
        .join(','),
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jobpilot-saved-${getTodayIsoDate()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const pitchedCount = activeRows.filter((r) => r.entry.status === 'pitched').length;
  const interviewingCount = activeRows.filter((r) => r.entry.status === 'interviewing').length;

  return (
    <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6 animate-paper-reveal">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--rule-hairline)]">
        <div className="space-y-1">
          <h1 className="font-editorial text-2xl sm:text-3xl font-bold text-[var(--ink-primary)]">Saved jobs</h1>
          <p className="font-mono-data text-xs text-[var(--ink-muted)]">
            {activeRows.length} saved · {pitchedCount} reached out · {interviewingCount} interviewing · stored locally in this browser
          </p>
        </div>

        {activeRows.length > 0 && (
          <button
            type="button"
            onClick={handleExportCsv}
            className="min-h-[38px] px-3.5 py-2 rounded-md border border-[var(--rule-strong)] bg-[var(--bg-surface)] hover:border-[var(--ink-primary)] text-[var(--ink-primary)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        )}
      </div>

      {activeRows.length === 0 ? (
        <div className="card-clean py-14 px-6 text-center space-y-4">
          <div className="w-10 h-10 rounded-md bg-[var(--cobalt-soft)] border border-[var(--cobalt-border)] text-[var(--cobalt-ink)] mx-auto flex items-center justify-center">
            <Bookmark className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <div className="font-mono-data text-[11px] uppercase tracking-[0.06em] text-[var(--ink-muted)]">
              0 roles tracked locally
            </div>
            <h2 className="font-editorial text-lg font-bold text-[var(--ink-primary)]">No saved jobs yet</h2>
            <p className="text-sm text-[var(--ink-secondary)] max-w-md mx-auto leading-relaxed">
              Save roles from your match report or the Jobs list to track outreach status, keep
              private notes in this browser, and export a shortlist CSV.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToFeed}
            className="min-h-[42px] px-4 py-2 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Browse jobs</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="card-clean divide-y divide-[var(--rule-hairline)] overflow-hidden">
          {activeRows.map(({ entry, match }) => {
            const { job, score, tier, tierLabel } = match;
            return (
              <article key={job.id} className="p-5 space-y-3.5 bg-[var(--bg-surface)]">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--ink-muted)]">
                      <span className="font-semibold text-[var(--ink-primary)]">{job.company}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-data text-[11px]">
                        {job.sourceType === 'ats' ? job.source.replace(' ATS', '') : 'HN Direct'}
                      </span>
                      {candidate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-mono-data px-1.5 py-0.5 rounded text-[11px] font-semibold border leading-none ${
                              tier === 'strong'
                                ? 'bg-[var(--ok-bg)] text-[var(--ok-ink)] border-[var(--ok-border)]'
                                : tier === 'good'
                                  ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-ink)] border-[var(--cobalt-border)]'
                                  : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--rule-strong)]'
                            }`}
                          >
                            {tierLabel} · {score}%
                          </span>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onInspectMatch(match, 'post')}
                      className="text-left group block"
                    >
                      <h2 className="font-editorial text-base font-bold text-[var(--ink-primary)] group-hover:text-[var(--cobalt-ink)] transition-colors">
                        {job.title}
                      </h2>
                    </button>

                    <div className="text-xs text-[var(--ink-secondary)] flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      {job.location && <span>{job.location}</span>}
                      {job.salary && (
                        <span className="font-mono-data font-medium text-[var(--ink-primary)]">{job.salary}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={entry.status}
                      onChange={(e) => onUpdateStatus(job.id, e.target.value as SavedStatus)}
                      aria-label={`Status for ${job.company}`}
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-md border text-xs font-semibold outline-none cursor-pointer ${
                        entry.status === 'interviewing'
                          ? 'bg-[var(--ok-bg)] border-[var(--ok-border)] text-[var(--ok-ink)]'
                          : entry.status === 'pitched'
                            ? 'bg-[var(--cobalt-soft)] border-[var(--cobalt-border)] text-[var(--cobalt-ink)]'
                            : 'bg-[var(--bg-surface)] border-[var(--rule-strong)] text-[var(--ink-primary)]'
                      }`}
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option
                          key={opt.value}
                          value={opt.value}
                          className="bg-[var(--bg-surface)] text-[var(--ink-primary)]"
                        >
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    <a
                      href={job.link || job.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 py-1.5 rounded-md bg-[var(--cobalt)] hover:bg-[var(--cobalt-hover)] text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                    >
                      <span>Apply</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>

                    <button
                      type="button"
                      onClick={() => onOpenTailorForJob(job.id)}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-recessed)] hover:bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] text-xs font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <SlidersHorizontal className="w-3 h-3 text-[var(--ink-muted)]" aria-hidden="true" />
                      <span>Tailor</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenPrepForJob(job.id)}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-recessed)] hover:bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] text-xs font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <BookOpen className="w-3 h-3 text-[var(--ink-muted)]" aria-hidden="true" />
                      <span>Prep</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onInspectMatch(match, 'pitch')}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-recessed)] hover:bg-[var(--bg-surface)] hover:border-[var(--rule-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] text-xs font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <Send className="w-3 h-3 text-[var(--ink-muted)]" aria-hidden="true" />
                      <span>Note</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onRemoveSaved(job.id)}
                      className="min-h-[36px] w-9 rounded-md border border-[var(--rule-hairline)] bg-[var(--bg-surface)] text-[var(--ink-muted)] hover:text-[var(--danger-ink)] hover:border-[var(--danger-border)] inline-flex items-center justify-center transition-colors"
                      title="Remove from saved"
                      aria-label={`Remove ${job.company}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  value={entry.notes}
                  onChange={(e) => onUpdateNotes(job.id, e.target.value)}
                  placeholder="Add a note (e.g. emailed hiring manager, follow up Friday)…"
                  aria-label={`Notes for ${job.company}`}
                  className="w-full px-3 py-2 rounded-md bg-[var(--bg-recessed)] border border-[var(--rule-hairline)] focus:bg-[var(--bg-surface)] focus:border-[var(--cobalt)] text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none transition-colors"
                />
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
