import React from 'react';
import type { JobMatchResult, SavedJobEntry, SavedStatus } from '../types';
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
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-6 animate-paper-reveal">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-slate-900">Saved jobs</h1>
          <p className="text-sm text-slate-500">
            {activeRows.length} saved · {pitchedCount} reached out · {interviewingCount} interviewing
          </p>
        </div>

        {activeRows.length > 0 && (
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-4 py-2 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-slate-400" />
            <span>Export CSV</span>
          </button>
        )}
      </div>

      {activeRows.length === 0 ? (
        <div className="py-16 text-center space-y-4 rounded-3xl border border-slate-200/80 bg-slate-50/50 px-6">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 mx-auto flex items-center justify-center">
            <Bookmark className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-editorial text-xl font-bold text-slate-900">No saved jobs yet</h2>
            <p className="text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
              Bookmark your favorite startups from the live feed to tailor your CV, prep interview gaps, and track
              follow-ups privately in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToFeed}
            className="px-5 py-2.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Browse live jobs</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {activeRows.map(({ entry, match }) => {
            const { job } = match;
            return (
              <div key={job.id} className="card-clean p-5 space-y-3.5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onInspectMatch(match, 'post')}
                      className="text-left group"
                    >
                      <span className="text-sm font-bold text-slate-900 group-hover:text-blue-600 transition-colors">
                        {job.company}
                      </span>
                      <span className="text-slate-300 mx-2">·</span>
                      <span className="text-sm text-slate-600">{job.title}</span>
                    </button>
                    <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                      {job.location && <span>{job.location}</span>}
                      {job.salary && (
                        <span className="font-semibold text-slate-900 bg-slate-100 px-2 py-0.5 rounded-full">
                          {job.salary}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={entry.status}
                      onChange={(e) => onUpdateStatus(job.id, e.target.value as SavedStatus)}
                      aria-label={`Status for ${job.company}`}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-semibold outline-none cursor-pointer ${
                        entry.status === 'interviewing'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : entry.status === 'pitched'
                            ? 'bg-blue-50 border-blue-200 text-blue-700'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value} className="bg-white text-slate-900">
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => onOpenTailorForJob(job.id)}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <SlidersHorizontal className="w-3 h-3 text-slate-400" />
                      <span>Tailor CV</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenPrepForJob(job.id)}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <BookOpen className="w-3 h-3 text-slate-400" />
                      <span>Prep</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onInspectMatch(match, 'pitch')}
                      className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                    >
                      <Send className="w-3 h-3" />
                      <span>Pitch</span>
                    </button>

                    <a
                      href={job.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-400 hover:text-slate-700 hover:bg-slate-50"
                      title="Open original posting"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>

                    <button
                      type="button"
                      onClick={() => onRemoveSaved(job.id)}
                      className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-400 hover:text-rose-600 hover:border-rose-200"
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
                  placeholder="Add a note (e.g. emailed CTO, follow up Friday)…"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200/70 focus:bg-white focus:border-blue-500 text-xs text-slate-900 placeholder-slate-400 outline-none transition-colors"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
