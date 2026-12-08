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
  { value: 'saved', label: 'SAVED' },
  { value: 'pitched', label: 'PITCHED' },
  { value: 'interviewing', label: 'INTERVIEWING' },
  { value: 'passed', label: 'PASSED' },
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
    a.download = `jobpilot-shortlist-${getTodayIsoDate()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const pitchedCount = activeRows.filter((r) => r.entry.status === 'pitched').length;
  const interviewingCount = activeRows.filter((r) => r.entry.status === 'interviewing').length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6 animate-paper-reveal">
      {/* Obsidian Top Header Band */}
      <div className="bg-[#111110] text-[#F9F7F2] border border-[#111110] p-5 sm:p-6 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[10px] font-mono-data uppercase tracking-[0.16em] text-[#9E988D]">
            <span className="w-1.5 h-1.5 bg-[#D9381E] inline-block" />
            <span>06 // APPLICATION SHORTLIST &amp; PIPELINE DESK</span>
          </div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-medium leading-tight">
            Focused shortlist
          </h1>
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono-data text-[#B8B2A6] pt-1">
            <span>SAVED: <strong className="text-[#F9F7F2]">{activeRows.length}</strong></span>
            <span>PITCHED: <strong className="text-[#F9F7F2]">{pitchedCount}</strong></span>
            <span>INTERVIEWING: <strong className="text-[#27AE7A]">{interviewingCount}</strong></span>
          </div>
        </div>

        {activeRows.length > 0 && (
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 border border-[#F9F7F2]/30 hover:border-[#F9F7F2] text-[#F9F7F2] text-[11px] font-mono-data uppercase tracking-wider font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        )}
      </div>

      {activeRows.length === 0 ? (
        <div className="py-16 text-center space-y-4 border border-[#111110] drafting-plate px-6">
          <Bookmark className="w-6 h-6 mx-auto text-[#111110]" />
          <div className="space-y-1.5">
            <h2 className="font-editorial text-3xl font-medium text-[#111110]">Nothing shortlisted yet.</h2>
            <p className="text-xs text-[#4A4741] max-w-md mx-auto leading-relaxed">
              Shortlist the 5–10 startups that genuinely match your stack instead of spraying 200 blind applications.
              From here you can jump straight into ATS Tailoring, Gap Interview Prep, and 3-touch follow-ups.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToFeed}
            className="px-4 py-2.5 bg-[#D9381E] hover:bg-[#111110] text-[#F9F7F2] text-xs font-mono-data uppercase tracking-wider font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Open Live Desk</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="border border-[#111110] bg-[#F9F7F2] divide-y divide-[#111110]">
          {activeRows.map(({ entry, match }) => {
            const { job } = match;
            return (
              <div key={job.id} className="p-5 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onInspectMatch(match, 'post')}
                      className="text-left group"
                    >
                      <span className="text-[15px] font-bold text-[#111110] group-hover:text-[#D9381E] transition-colors">
                        {job.company}
                      </span>
                      <span className="text-[#CFC9BC] mx-2">//</span>
                      <span className="text-sm text-[#4A4741]">{job.title}</span>
                    </button>
                    <div className="text-xs text-[#767168] mt-1 flex flex-wrap items-center gap-2 font-mono-data">
                      {job.location && <span>{job.location}</span>}
                      {job.salary && (
                        <span className="font-semibold text-[#111110] bg-[#EFECE4] px-1.5 py-0.5 border border-[#CFC9BC]">
                          {job.salary}
                        </span>
                      )}
                      {entry.status === 'pitched' && (
                        <span className="text-[#D9381E] font-semibold">· DAY-4 FOLLOW-UP READY</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <select
                      value={entry.status}
                      onChange={(e) => onUpdateStatus(job.id, e.target.value as SavedStatus)}
                      aria-label={`Status for ${job.company}`}
                      className={`px-2.5 py-1.5 border text-[11px] font-mono-data uppercase font-semibold outline-none cursor-pointer ${
                        entry.status === 'interviewing'
                          ? 'bg-[#E2F1EA] border-[#0D6847] text-[#0D6847]'
                          : entry.status === 'pitched'
                            ? 'bg-[#111110] border-[#111110] text-[#F9F7F2]'
                            : 'bg-white border-[#111110] text-[#111110]'
                      }`}
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value} className="bg-white text-[#111110]">
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => onOpenTailorForJob(job.id)}
                      className="px-2.5 py-1.5 border border-[#111110] bg-white hover:bg-[#111110] hover:text-[#F9F7F2] text-[11px] font-mono-data uppercase font-semibold inline-flex items-center gap-1 transition-colors"
                      title="Tailor ATS resume for this role"
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      <span>Tailor</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenPrepForJob(job.id)}
                      className="px-2.5 py-1.5 border border-[#111110] bg-white hover:bg-[#111110] hover:text-[#F9F7F2] text-[11px] font-mono-data uppercase font-semibold inline-flex items-center gap-1 transition-colors"
                      title="Open Gap Interview Prep Dossier"
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>Prep</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onInspectMatch(match, 'pitch')}
                      className="px-2.5 py-1.5 bg-[#D9381E] hover:bg-[#111110] text-[#F9F7F2] text-[11px] font-mono-data uppercase font-semibold inline-flex items-center gap-1 transition-colors"
                    >
                      <Send className="w-3 h-3" />
                      <span>3-Touch Pitch</span>
                    </button>

                    <a
                      href={job.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 border border-[#111110] bg-white text-[#4A4741] hover:text-[#111110] hover:bg-[#EFECE4]"
                      title="Open original source"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>

                    <button
                      type="button"
                      onClick={() => onRemoveSaved(job.id)}
                      className="p-1.5 border border-[#CFC9BC] bg-white text-[#767168] hover:text-[#D9381E] hover:border-[#D9381E]"
                      title="Remove from shortlist"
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
                  placeholder="Private log (e.g. sent Day-0 pitch Dec 8, Day-4 follow-up due Dec 12)…"
                  className="w-full px-3 py-2 bg-white border border-[#CFC9BC] focus:border-[#111110] text-xs font-mono-data text-[#111110] placeholder-[#A8A29E] outline-none transition-colors"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
