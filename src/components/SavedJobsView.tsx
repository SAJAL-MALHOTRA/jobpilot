import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { CandidateResume, JobMatchResult, SavedJobEntry, SavedStatus } from '../types';
import { buildOutreachSequence } from '../lib/pitchBuilder';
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
  Clock,
  Check,
  Copy,
  Plus,
} from 'lucide-react';

interface SavedJobsViewProps {
  savedEntries: SavedJobEntry[];
  matchById: Map<string, JobMatchResult>;
  candidate: CandidateResume | null;
  onUpdateStatus: (jobId: string, status: SavedStatus) => void;
  onUpdateNotes: (jobId: string, notes: string) => void;
  onMarkFollowUpSent: (jobId: string) => void;
  onLogManualPortalApp: (company: string, title: string, replied: boolean) => void;
  onRemoveSaved: (jobId: string) => void;
  onInspectMatch: (match: JobMatchResult, initialView?: 'post' | 'pitch' | 'bullets') => void;
  onOpenTailorForJob: (jobId: string) => void;
  onOpenPrepForJob: (jobId: string) => void;
  onGoToFeed: () => void;
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysSince(iso?: string): number {
  if (!iso) return 0;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 0;
  return Math.max(0, Math.floor((Date.now() - ts) / 86_400_000));
}

const STATUS_OPTIONS: { value: SavedStatus; label: string }[] = [
  { value: 'saved', label: 'Saved' },
  { value: 'applied', label: 'Portal applied' },
  { value: 'pitched', label: 'Cold pitched' },
  { value: 'replied', label: 'Replied' },
  { value: 'interviewing', label: 'Interviewing' },
  { value: 'passed', label: 'Archived' },
];

const REPLIED_STATUSES = new Set<SavedStatus>(['replied', 'interviewing']);

export const SavedJobsView: React.FC<SavedJobsViewProps> = ({
  savedEntries,
  matchById,
  candidate,
  onUpdateStatus,
  onUpdateNotes,
  onMarkFollowUpSent,
  onLogManualPortalApp,
  onRemoveSaved,
  onInspectMatch,
  onOpenTailorForJob,
  onOpenPrepForJob,
  onGoToFeed,
}) => {
  const [showPortalForm, setShowPortalForm] = useState(false);
  const [portalCompany, setPortalCompany] = useState('');
  const [portalRole, setPortalRole] = useState('');
  const [portalReplied, setPortalReplied] = useState(false);
  const [copiedFollowUpId, setCopiedFollowUpId] = useState<string | null>(null);

  const rows = useMemo(() => {
    return savedEntries
      .map((entry) => {
        const match = matchById.get(entry.jobId) ?? null;
        if (!match && !entry.manualCompany) return null;
        return { entry, match };
      })
      .filter((item): item is { entry: SavedJobEntry; match: JobMatchResult | null } => Boolean(item));
  }, [savedEntries, matchById]);

  // Reply-rate telemetry: Cold Pitch vs. Portal Applications
  const replyStats = useMemo(() => {
    let coldSent = 0;
    let coldReplied = 0;
    let portalSent = 0;
    let portalRepliedCount = 0;

    for (const { entry } of rows) {
      const replied = REPLIED_STATUSES.has(entry.status) || Boolean(entry.repliedAt);
      const isCold =
        entry.channel === 'cold_pitch' ||
        entry.channel === 'both' ||
        entry.status === 'pitched';
      const isPortal =
        entry.channel === 'portal' ||
        entry.channel === 'both' ||
        entry.status === 'applied';

      if (isCold) {
        coldSent += 1;
        if (replied) coldReplied += 1;
      }
      if (isPortal) {
        portalSent += 1;
        if (replied) portalRepliedCount += 1;
      }
    }

    const coldRate = coldSent > 0 ? Math.round((coldReplied / coldSent) * 100) : null;
    const portalRate = portalSent > 0 ? Math.round((portalRepliedCount / portalSent) * 100) : null;
    const hasEnoughSample = coldSent >= 5 && portalSent >= 5 && portalRepliedCount > 0;
    const liftMultiplier =
      hasEnoughSample && coldRate !== null && portalRate !== null && portalRate > 0
        ? Number((coldRate / portalRate).toFixed(1))
        : null;

    return {
      coldSent,
      coldReplied,
      coldRate,
      portalSent,
      portalReplied: portalRepliedCount,
      portalRate,
      liftMultiplier,
    };
  }, [rows]);

  // Day 4 & Day 9 follow-up queue for unanswered cold pitches
  const dueFollowUps = useMemo(() => {
    return rows
      .filter(({ entry, match }) => {
        if (!match) return false;
        if (entry.status !== 'pitched') return false;
        const elapsed = daysSince(entry.sentAt || entry.savedAt);
        const count = entry.followUpCount ?? 0;
        return (count === 0 && elapsed >= 4) || (count === 1 && elapsed >= 9);
      })
      .map(({ entry, match }) => {
        const count = entry.followUpCount ?? 0;
        const touchIdx = count === 0 ? 1 : 2; // Day 4 or Day 9
        const touchLabel = count === 0 ? 'Day 4 follow-up' : 'Day 9 close-the-loop';
        return {
          entry,
          match: match!,
          touchIdx,
          touchLabel,
          elapsedDays: daysSince(entry.sentAt || entry.savedAt),
        };
      });
  }, [rows]);

  const handleCopyFollowUp = async (match: JobMatchResult, touchIdx: number, jobId: string, label: string) => {
    try {
      const seq = buildOutreachSequence(match, candidate);
      const touch = seq[touchIdx] ?? seq[1];
      await navigator.clipboard.writeText(`Subject: ${touch.subject}\n\n${touch.body}`);
      onMarkFollowUpSent(jobId);
      setCopiedFollowUpId(jobId);
      toast.success(`Copied ${label} for ${match.job.company}`);
      window.setTimeout(() => setCopiedFollowUpId(null), 2000);
    } catch {
      toast.error('Clipboard unavailable in this browser');
    }
  };

  const handleSubmitManualPortal = (e: React.FormEvent) => {
    e.preventDefault();
    const company = portalCompany.trim();
    const role = portalRole.trim() || 'Software Engineer';
    if (!company) return;
    onLogManualPortalApp(company, role, portalReplied);
    setPortalCompany('');
    setPortalRole('');
    setPortalReplied(false);
    setShowPortalForm(false);
    toast.success(`Logged portal application at ${company}`);
  };

  const handleExportCsv = () => {
    const headers = ['Company', 'Role', 'Channel', 'Status', 'Sent Date', 'Replied Date', 'Follow-ups', 'Source URL', 'Notes'];
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csvRows = rows.map(({ entry, match }) =>
      [
        match?.job.company ?? entry.manualCompany ?? '',
        match?.job.title ?? entry.manualTitle ?? '',
        entry.channel ?? (entry.status === 'pitched' ? 'cold_pitch' : 'saved'),
        entry.status,
        entry.sentAt?.slice(0, 10) ?? '',
        entry.repliedAt?.slice(0, 10) ?? '',
        String(entry.followUpCount ?? 0),
        match?.job.sourceUrl ?? '',
        entry.notes,
      ]
        .map(escape)
        .join(','),
    );
    const csv = [headers.join(','), ...csvRows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jobpilot-pipeline-${getTodayIsoDate()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${rows.length} pipeline entr${rows.length === 1 ? 'y' : 'ies'} to CSV`);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-6 animate-paper-reveal">
      {/* Header */}
      <div
        className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="space-y-1.5">
          <h1 className="font-editorial text-2xl sm:text-3xl font-bold" style={{ color: 'var(--text-primary)' }}>
            Outreach &amp; Reply Pipeline
          </h1>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Track cold pitches against your own portal applications to see what actually earns replies. Stored locally in your browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setShowPortalForm((v) => !v)}>
            <Plus className="w-3.5 h-3.5" />
            <span>Log portal app</span>
          </Button>
          {rows.length > 0 && (
            <Button variant="secondary" size="sm" onClick={handleExportCsv}>
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </Button>
          )}
        </div>
      </div>

      {/* Cold Pitch vs. Portal Application Reply-Rate Proof Panel */}
      <section
        aria-label="Reply rate comparison"
        className="rounded-xl border overflow-hidden grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-default)',
        }}
      >
        <div className="p-4 sm:p-5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              Cold pitches sent
            </span>
            {replyStats.liftMultiplier !== null && replyStats.liftMultiplier >= 1.2 && (
              <Chip variant="ok">{replyStats.liftMultiplier}× vs portal</Chip>
            )}
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="font-mono-data text-2xl font-bold tabular-nums" style={{ color: 'var(--ok-fg)' }}>
              {replyStats.coldRate !== null ? `${replyStats.coldRate}%` : '—'}
            </span>
            <span className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
              {replyStats.coldReplied} replied of {replyStats.coldSent} pitched
            </span>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              Portal applications
            </span>
            <span className="font-mono-data text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
              Your baseline
            </span>
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="font-mono-data text-2xl font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
              {replyStats.portalRate !== null ? `${replyStats.portalRate}%` : '—'}
            </span>
            <span className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
              {replyStats.portalReplied} replied of {replyStats.portalSent} applied
            </span>
          </div>
        </div>
      </section>

      {/* Quick Inline Form to Log an External Portal Application (LinkedIn / Naukri / Wellfound) */}
      {showPortalForm && (
        <Card recessed className="p-4 sm:p-5">
          <form onSubmit={handleSubmitManualPortal} className="space-y-3">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              Log an external portal application (LinkedIn, Wellfound, Naukri, company careers)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
              <input
                type="text"
                required
                value={portalCompany}
                onChange={(e) => setPortalCompany(e.target.value)}
                placeholder="Company (e.g. Razorpay)"
                className="jp-input sm:col-span-4 !text-xs"
              />
              <input
                type="text"
                value={portalRole}
                onChange={(e) => setPortalRole(e.target.value)}
                placeholder="Role (e.g. Senior Backend Engineer)"
                className="jp-input sm:col-span-4 !text-xs"
              />
              <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs cursor-pointer select-none" style={{ color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={portalReplied}
                  onChange={(e) => setPortalReplied(e.target.checked)}
                />
                <span>Got reply</span>
              </label>
              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" variant="primary" size="sm" className="w-full sm:w-auto">
                  Save
                </Button>
              </div>
            </div>
          </form>
        </Card>
      )}

      {/* Due for Follow-Up Queue (Day 4 / Day 9) */}
      {dueFollowUps.length > 0 && (
        <section
          aria-label="Follow-ups due today"
          className="rounded-xl border overflow-hidden"
          style={{
            backgroundColor: 'var(--warn-bg)',
            borderColor: 'var(--warn-border)',
          }}
        >
          <div className="px-4 py-3 sm:px-5 border-b flex items-center justify-between gap-2" style={{ borderColor: 'var(--warn-border)' }}>
            <div className="inline-flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--warn-fg)' }}>
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>
                {dueFollowUps.length} cold pitch{dueFollowUps.length === 1 ? '' : 'es'} due for follow-up
              </span>
            </div>
            <span className="font-mono-data text-[11px]" style={{ color: 'var(--warn-fg)' }}>
              Day 4 / Day 9 cadence
            </span>
          </div>
          <div className="divide-y divide-[var(--warn-border)]">
            {dueFollowUps.map(({ match, touchIdx, touchLabel, elapsedDays }) => (
              <div
                key={match.job.id}
                className="px-4 py-3 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                style={{ backgroundColor: 'var(--bg-surface)' }}
              >
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                    {match.job.company} · {match.job.title}
                  </div>
                  <div className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Pitched {elapsedDays}d ago · Next: {touchLabel}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => handleCopyFollowUp(match, touchIdx, match.job.id, touchLabel)}
                  >
                    {copiedFollowUpId === match.job.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>Copy {touchLabel}</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onUpdateStatus(match.job.id, 'replied')}
                  >
                    Got reply
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Pipeline Rows */}
      {rows.length === 0 ? (
        <div className="py-6">
          <EmptyState
            code="0 TRACKED ROLES"
            title="Start tracking replies vs. portal apps"
            description="Copy a Cold Pitch from any role, or log an external portal application above, to track your real reply rate locally."
            action={
              <Button variant="primary" size="md" onClick={onGoToFeed}>
                <span>Browse live roles</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            }
          />
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map(({ entry, match }) => {
            const company = match?.job.company ?? entry.manualCompany ?? 'Unknown';
            const title = match?.job.title ?? entry.manualTitle ?? 'Role';
            const channelLabel =
              entry.channel === 'both'
                ? 'Pitch + Portal'
                : entry.channel === 'portal' || entry.status === 'applied'
                  ? 'Portal'
                  : entry.channel === 'cold_pitch' || entry.status === 'pitched'
                    ? 'Cold Pitch'
                    : null;

            return (
              <Card key={entry.jobId} className="p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    {match ? (
                      <button
                        type="button"
                        onClick={() => onInspectMatch(match, 'post')}
                        className="text-left group inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                      >
                        <span className="text-sm font-bold group-hover:underline" style={{ color: 'var(--text-primary)' }}>
                          {company}
                        </span>
                        <span style={{ color: 'var(--border-strong)' }}>/</span>
                        <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                          {title}
                        </span>
                      </button>
                    ) : (
                      <div className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                          {company}
                        </span>
                        <span style={{ color: 'var(--border-strong)' }}>/</span>
                        <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                          {title}
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                      {channelLabel && (
                        <Chip variant={channelLabel === 'Portal' ? 'neutral' : 'accent'}>
                          {channelLabel}
                        </Chip>
                      )}
                      {match?.job.location && <span>{match.job.location}</span>}
                      {match?.job.salary && <Chip>{match.job.salary}</Chip>}
                      {match && match.score > 0 && (
                        <Chip variant={match.tier === 'strong' ? 'ok' : match.tier === 'good' ? 'accent' : 'neutral'}>
                          {match.score}% fit
                        </Chip>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={entry.status}
                      onChange={(e) => onUpdateStatus(entry.jobId, e.target.value as SavedStatus)}
                      aria-label={`Status for ${company}`}
                      className="jp-input !w-auto !py-1.5 !px-2.5 !text-xs font-mono-data font-medium"
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    {match && (
                      <>
                        <Button variant="secondary" size="sm" onClick={() => onOpenTailorForJob(match.job.id)}>
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Tailor</span>
                        </Button>

                        <Button variant="secondary" size="sm" onClick={() => onOpenPrepForJob(match.job.id)}>
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Prep</span>
                        </Button>

                        <Button variant="primary" size="sm" onClick={() => onInspectMatch(match, 'pitch')}>
                          <Send className="w-3.5 h-3.5" />
                          <span>Cold Pitch</span>
                        </Button>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button variant="secondary" size="sm" asChild className="!px-2">
                              <a
                                href={match.job.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Open ${company} posting`}
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>Open original posting</TooltipContent>
                        </Tooltip>
                      </>
                    )}

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onRemoveSaved(entry.jobId)}
                          className="!px-2"
                          aria-label={`Remove ${company}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Remove from pipeline</TooltipContent>
                    </Tooltip>
                  </div>
                </div>

                <input
                  type="text"
                  value={entry.notes}
                  onChange={(e) => onUpdateNotes(entry.jobId, e.target.value)}
                  placeholder="Add local notes (e.g. emailed CTO on LinkedIn, replied Tuesday)…"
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
