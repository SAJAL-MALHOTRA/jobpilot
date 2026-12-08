import React from 'react';
import { toast } from 'sonner';
import type { JobMatchResult, SavedJobEntry, SavedStatus } from '../types';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from './ui';
import {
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
    toast.success(`Exported ${activeRows.length} saved role${activeRows.length === 1 ? '' : 's'} to CSV`);
  };

  const pitchedCount = activeRows.filter((r) => r.entry.status === 'pitched').length;
  const interviewingCount = activeRows.filter((r) => r.entry.status === 'interviewing').length;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-6 animate-paper-reveal">
      <div
        className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="space-y-1.5">
          <div className="font-mono-data text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Local Pipeline · Stored in browser
          </div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-bold" style={{ color: 'var(--text-primary)' }}>
            Saved jobs
          </h1>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <Chip>{activeRows.length} saved</Chip>
            <Chip variant={pitchedCount > 0 ? 'accent' : 'neutral'}>{pitchedCount} reached out</Chip>
            <Chip variant={interviewingCount > 0 ? 'ok' : 'neutral'}>{interviewingCount} interviewing</Chip>
          </div>
        </div>

        {activeRows.length > 0 && (
          <Button variant="secondary" size="sm" onClick={handleExportCsv}>
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </Button>
        )}
      </div>

      {activeRows.length === 0 ? (
        <div className="py-6">
          <EmptyState
            code="0 SAVED ROLES"
            title="No saved jobs yet"
            description="Bookmark roles from the Jobs feed to track status, tailor your ATS resume, drill interview gaps, and export a local CSV."
            action={
              <Button variant="primary" size="md" onClick={onGoToFeed}>
                <span>Browse jobs feed</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            }
          />
        </div>
      ) : (
        <div className="space-y-3">
          {activeRows.map(({ entry, match }) => {
            const { job } = match;
            return (
              <Card key={job.id} className="p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <button
                      type="button"
                      onClick={() => onInspectMatch(match, 'post')}
                      className="text-left group inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                    >
                      <span
                        className="text-sm font-bold group-hover:underline"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {job.company}
                      </span>
                      <span style={{ color: 'var(--border-strong)' }}>/</span>
                      <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                        {job.title}
                      </span>
                    </button>
                    <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                      {job.location && <span>{job.location}</span>}
                      {job.salary && <Chip>{job.salary}</Chip>}
                      {match.score > 0 && (
                        <Chip variant={match.tier === 'strong' ? 'ok' : match.tier === 'good' ? 'accent' : 'neutral'}>
                          {match.score}% fit
                        </Chip>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={entry.status}
                      onChange={(e) => onUpdateStatus(job.id, e.target.value as SavedStatus)}
                      aria-label={`Status for ${job.company}`}
                      className="jp-input !w-auto !py-1.5 !px-2.5 !text-xs font-mono-data font-medium"
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    <Button variant="secondary" size="sm" onClick={() => onOpenTailorForJob(job.id)}>
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Tailor</span>
                    </Button>

                    <Button variant="secondary" size="sm" onClick={() => onOpenPrepForJob(job.id)}>
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Prep</span>
                    </Button>

                    <Button variant="primary" size="sm" onClick={() => onInspectMatch(match, 'pitch')}>
                      <Send className="w-3.5 h-3.5" />
                      <span>Draft note</span>
                    </Button>

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button variant="secondary" size="sm" asChild className="!px-2">
                          <a
                            href={job.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open ${job.company} posting`}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Open original posting</TooltipContent>
                    </Tooltip>

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onRemoveSaved(job.id)}
                          className="!px-2"
                          aria-label={`Remove ${job.company}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Remove from saved</TooltipContent>
                    </Tooltip>
                  </div>
                </div>

                <input
                  type="text"
                  value={entry.notes}
                  onChange={(e) => onUpdateNotes(job.id, e.target.value)}
                  placeholder="Add local notes (e.g. emailed hiring engineer, follow up Friday)…"
                  className="jp-input !text-xs"
                />
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
