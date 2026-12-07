import React from 'react';
import type { JobMatchResult, SavedJobEntry, SavedStatus } from '../types';
import {
  Bookmark,
  ExternalLink,
  Trash2,
  Send,
  Download,
  ArrowRight,
} from 'lucide-react';

interface SavedJobsViewProps {
  savedEntries: SavedJobEntry[];
  matchById: Map<string, JobMatchResult>;
  onUpdateStatus: (jobId: string, status: SavedStatus) => void;
  onUpdateNotes: (jobId: string, notes: string) => void;
  onRemoveSaved: (jobId: string) => void;
  onInspectMatch: (match: JobMatchResult, initialView?: 'post' | 'pitch') => void;
  onGoToFeed: () => void;
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

const STATUS_OPTIONS: { value: SavedStatus; label: string }[] = [
  { value: 'saved', label: 'Saved' },
  { value: 'pitched', label: 'Pitched' },
  { value: 'interviewing', label: 'Interviewing' },
  { value: 'passed', label: 'Passed' },
];

export const SavedJobsView: React.FC<SavedJobsViewProps> = ({
  savedEntries,
  matchById,
  onUpdateStatus,
  onUpdateNotes,
  onRemoveSaved,
  onInspectMatch,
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
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#141413]">
        <div className="space-y-1">
          <div className="text-[11px] font-mono-data uppercase tracking-wider text-[#57534E]">
            {activeRows.length} saved · {pitchedCount} pitched · {interviewingCount} interviewing
          </div>
          <h1 className="font-editorial text-4xl sm:text-5xl text-[#141413] leading-tight">
            Your shortlist
          </h1>
        </div>

        {activeRows.length > 0 && (
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded border border-[#D6D0C4] bg-white hover:border-[#141413] text-xs font-medium text-[#141413] inline-flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        )}
      </div>

      {activeRows.length === 0 ? (
        <div className="py-16 text-center space-y-4 rounded border border-dashed border-[#C9C2B5] bg-[#FDFBF7] px-6">
          <Bookmark className="w-6 h-6 mx-auto text-[#78716C]" />
          <div className="space-y-1">
            <h2 className="font-editorial text-3xl text-[#141413]">Nothing shortlisted yet.</h2>
            <p className="text-xs text-[#57534E] max-w-md mx-auto leading-relaxed">
              Save the 5–10 startups that genuinely fit your stack instead of spraying 200 blind applications. Your
              shortlist stays saved privately in this browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToFeed}
            className="px-4 py-2 rounded bg-[#141413] text-[#F7F5F0] hover:bg-[#292524] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Browse today’s live feed</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="divide-y divide-[#E2DDD3] border-b border-[#E2DDD3]">
          {activeRows.map(({ entry, match }) => {
            const { job } = match;
            return (
              <div key={job.id} className="py-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onInspectMatch(match, 'post')}
                      className="text-left group"
                    >
                      <span className="text-[15px] font-bold text-[#141413] group-hover:text-[#0F5132] transition-colors">
                        {job.company}
                      </span>
                      <span className="text-[#C9C2B5] mx-2">/</span>
                      <span className="text-sm text-[#44403C]">{job.title}</span>
                    </button>
                    <div className="text-xs text-[#57534E] mt-0.5 flex flex-wrap items-center gap-2">
                      {job.location && <span>{job.location}</span>}
                      {job.salary && <span className="font-mono-data font-semibold text-[#141413]">· {job.salary}</span>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={entry.status}
                      onChange={(e) => onUpdateStatus(job.id, e.target.value as SavedStatus)}
                      aria-label={`Status for ${job.company}`}
                      className={`px-2.5 py-1.5 rounded border text-xs font-medium outline-none cursor-pointer ${
                        entry.status === 'interviewing'
                          ? 'bg-[#E8F3EC] border-[#0F5132]/30 text-[#0F5132]'
                          : entry.status === 'pitched'
                            ? 'bg-[#FDFBF7] border-[#141413] text-[#141413]'
                            : 'bg-white border-[#D6D0C4] text-[#44403C]'
                      }`}
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => onInspectMatch(match, 'pitch')}
                      className="px-3 py-1.5 rounded bg-[#141413] text-[#F7F5F0] hover:bg-[#292524] text-xs font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <Send className="w-3 h-3" />
                      <span>Pitch</span>
                    </button>

                    <a
                      href={job.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded border border-[#D6D0C4] bg-white text-[#57534E] hover:text-[#141413] hover:border-[#141413]"
                      title="Open original HN post"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>

                    <button
                      type="button"
                      onClick={() => onRemoveSaved(job.id)}
                      className="p-1.5 rounded border border-[#D6D0C4] bg-white text-[#78716C] hover:text-[#9A3412] hover:border-[#9A3412]"
                      title="Remove from shortlist"
                      aria-label={`Remove ${job.company}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Inline Personal Notes */}
                <input
                  type="text"
                  value={entry.notes}
                  onChange={(e) => onUpdateNotes(job.id, e.target.value)}
                  placeholder="Add a private note (e.g. emailed CTO Dec 8, follow up Friday)…"
                  className="w-full px-3 py-2 rounded bg-[#FDFBF7] border border-[#E2DDD3] focus:border-[#141413] text-xs text-[#141413] placeholder-[#A8A29E] outline-none transition-colors"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
