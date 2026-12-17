import React, { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type {
  ApplicationRecord,
  CandidateResume,
  RealJob,
  StartupLead,
  StartupLeadAtsProvider,
  StartupLeadOpening,
} from '../types';
import {
  getTeamSizeBucket,
  normalizeSafeHttpUrl,
  previewStartupLeadImport,
  type StartupLeadImportPreview,
  type TeamSizeBucket,
} from '../lib/startupLeadStore';
import {
  buildCanonicalAtsUrl,
  diffOpeningsWithSeen,
  fetchAtsBoardOpenings,
  formatAtsProviderLabel,
  matchLeadInLocalFeed,
  parseAtsBoardUrl,
  probeLeadAtsBoards,
  type LocalFeedMatchSummary,
} from '../lib/startupLeadAts';
import { buildInternshipInquirySequence } from '../lib/pitchBuilder';
import { isFollowUpDue } from '../lib/trackerRules';
import { OutreachDraftComposer } from './PitchComposer';
import { TactileButton } from './ui';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Mail,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

const DEFAULT_TARGET_ROLE = 'Software Engineering Intern';

const TEAM_SIZE_FILTERS: { id: 'all' | TeamSizeBucket; label: string }[] = [
  { id: 'all', label: 'All sizes' },
  { id: '1-10', label: '1–10' },
  { id: '11-50', label: '11–50' },
  { id: '51-200', label: '51–200' },
  { id: '200+', label: '200+' },
];

function formatShortDate(ymdOrIso: string): string {
  const ymd = ymdOrIso.slice(0, 10);
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return ymdOrIso;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export interface StartupLeadsImportPanelProps {
  existingLeads: StartupLead[];
  onCommitImport: (validLeads: StartupLead[], preview: StartupLeadImportPreview) => void;
  onClose: () => void;
}

export const StartupLeadsImportPanel: React.FC<StartupLeadsImportPanelProps> = ({
  existingLeads,
  onCommitImport,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<StartupLeadImportPreview | null>(null);
  const [readError, setReadError] = useState<string | null>(null);

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setReadError(null);
    try {
      const text = await file.text();
      const nextPreview = previewStartupLeadImport(text, file.name, existingLeads);
      setPreview(nextPreview);
    } catch {
      setPreview(null);
      setReadError('Could not read the selected file.');
    }
  };

  const handleSave = () => {
    if (!preview || preview.fatalError) return;
    onCommitImport(preview.valid, preview);
    setPreview(null);
  };

  return (
    <section
      aria-label="Import startup leads"
      className="pb-5 border-b space-y-3"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 max-w-xl">
          <h2 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            Import startup leads (CSV or JSON)
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Accepts Wellfound / Internship-Automation exports (<code className="font-mono-data">company_name</code>,{' '}
            <code className="font-mono-data">website</code>, <code className="font-mono-data">domain</code>,{' '}
            <code className="font-mono-data">team_size</code>, <code className="font-mono-data">niche</code>). Deduplicates by normalized domain and source ID so repeat imports keep your edits, notes, and outreach history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              borderColor: 'var(--border-default)',
              color: 'var(--text-primary)',
            }}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Choose CSV / JSON…</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            onChange={(e) => void handleFilePicked(e)}
            className="sr-only"
            aria-label="Choose startup leads CSV or JSON file"
          />
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-medium px-2 py-1.5 min-h-11 sm:min-h-8 hover:underline"
            style={{ color: 'var(--text-muted)' }}
          >
            Close
          </button>
        </div>
      </div>

      {readError && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-md border text-xs"
          style={{
            backgroundColor: 'var(--danger-bg)',
            borderColor: 'var(--danger-border)',
            color: 'var(--danger-fg)',
          }}
        >
          {readError}
        </div>
      )}

      {preview?.fatalError && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-md border space-y-1 text-xs"
          style={{
            backgroundColor: 'var(--danger-bg)',
            borderColor: 'var(--danger-border)',
            color: 'var(--danger-fg)',
          }}
        >
          <div className="font-semibold">
            Import blocked ({preview.fileName}) — nothing was saved:
          </div>
          <p>{preview.fatalError}</p>
        </div>
      )}

      {preview && !preview.fatalError && (
        <div
          className="px-4 py-3.5 rounded-md border space-y-3"
          style={{
            backgroundColor: 'var(--bg-recessed)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              Import preview · {preview.fileName} ({preview.format.toUpperCase()})
            </div>
            <div className="font-mono-data text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span style={{ color: 'var(--ok-fg)' }}>{preview.valid.length} valid</span>
              {' · '}
              <span>{preview.duplicates.length} duplicate</span>
              {' · '}
              <span style={{ color: preview.invalid.length > 0 ? 'var(--warn-fg)' : 'var(--text-muted)' }}>
                {preview.invalid.length} invalid
              </span>
            </div>
          </div>

          {preview.valid.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                New leads to save ({preview.valid.length})
              </div>
              <ul
                className="divide-y max-h-44 overflow-y-auto border-y"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {preview.valid.slice(0, 12).map((lead) => (
                  <li
                    key={lead.id}
                    className="py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0">
                      <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                        {lead.companyName}
                      </span>
                      <span className="font-mono-data ml-2" style={{ color: 'var(--text-muted)' }}>
                        {lead.domain}
                      </span>
                    </div>
                    <div className="text-xs truncate max-w-xs" style={{ color: 'var(--text-muted)' }}>
                      {[lead.teamSize ? `${lead.teamSize} team` : null, lead.niche]
                        .filter(Boolean)
                        .join(' · ') || 'Company lead'}
                    </div>
                  </li>
                ))}
              </ul>
              {preview.valid.length > 12 && (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  +{preview.valid.length - 12} more valid leads in this file.
                </p>
              )}
            </div>
          )}

          {preview.duplicates.length > 0 && (
            <div className="space-y-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              <div className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                Duplicates skipped ({preview.duplicates.length}) — existing edits, notes &amp; outreach preserved
              </div>
              <ul className="space-y-0.5">
                {preview.duplicates.slice(0, 5).map((dup, i) => (
                  <li key={`${dup.domain}-${i}`} className="font-mono-data text-xs">
                    Row {dup.rowNumber}: {dup.companyName} ({dup.domain}) —{' '}
                    {dup.reason === 'existing' ? 'already saved' : 'duplicate in file'}
                  </li>
                ))}
              </ul>
              {preview.duplicates.length > 5 && (
                <p>+{preview.duplicates.length - 5} more duplicate rows skipped.</p>
              )}
            </div>
          )}

          {preview.invalid.length > 0 && (
            <div className="space-y-1 text-xs" style={{ color: 'var(--warn-fg)' }}>
              <div className="font-medium">
                Invalid rows skipped ({preview.invalid.length})
              </div>
              <ul className="list-disc pl-4 space-y-0.5">
                {preview.invalid.slice(0, 6).map((inv, i) => (
                  <li key={i}>
                    Row {inv.rowNumber} ({inv.summary}): {inv.reason}
                  </li>
                ))}
              </ul>
              {preview.invalid.length > 6 && (
                <p>+{preview.invalid.length - 6} more invalid rows.</p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {preview.valid.length > 0 ? (
              <TactileButton size="sm" onClick={handleSave}>
                <Check className="w-3.5 h-3.5" />
                <span>
                  Save {preview.valid.length} startup {preview.valid.length === 1 ? 'lead' : 'leads'}
                </span>
              </TactileButton>
            ) : (
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 py-1.5 rounded-md border text-xs font-medium"
                style={{
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              >
                <span>Done (0 new leads)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="text-xs font-medium px-2 py-1.5 min-h-11 sm:min-h-8 hover:underline"
              style={{ color: 'var(--text-muted)' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

interface LeadFollowBoardPanelProps {
  lead: StartupLead;
  localFeedMatch: LocalFeedMatchSummary;
  loggedOpeningUrls: Set<string>;
  onUpdateLead: (leadId: string, patch: Partial<StartupLead>) => void;
  onLogLeadOpeningApplied?: (lead: StartupLead, opening: StartupLeadOpening) => void;
  onFilterCompanyInFeed?: (companyName: string) => void;
  onOpenDraftInquiry: () => void;
  onClose: () => void;
}

const LeadFollowBoardPanel: React.FC<LeadFollowBoardPanelProps> = ({
  lead,
  localFeedMatch,
  loggedOpeningUrls,
  onUpdateLead,
  onLogLeadOpeningApplied,
  onFilterCompanyInFeed,
  onOpenDraftInquiry,
  onClose,
}) => {
  const [urlInput, setUrlInput] = useState(
    lead.careersUrl ??
      (lead.atsProvider && lead.atsSlug
        ? buildCanonicalAtsUrl(lead.atsProvider, lead.atsSlug)
        : localFeedMatch.detectedBoard?.canonicalUrl ?? ''),
  );
  const [busyMode, setBusyMode] = useState<'idle' | 'checking' | 'probing'>('idle');
  const [internshipsOnly, setInternshipsOnly] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const runAtsBoardFetch = async (
    provider: StartupLeadAtsProvider,
    slug: string,
    canonicalUrl: string,
  ) => {
    setBusyMode('checking');
    setFeedback(null);
    const res = await fetchAtsBoardOpenings(provider, slug);
    const nowIso = new Date().toISOString();
    setBusyMode('idle');

    if (!res.ok) {
      onUpdateLead(lead.id, {
        atsProvider: provider,
        atsSlug: slug,
        careersUrl: canonicalUrl,
        isFollowing: true,
        lastCheckedAt: nowIso,
        checkStatus: res.notFound ? 'not_found' : 'error',
        checkMessage: res.error,
      });
      setFeedback(res.error);
      return;
    }

    const diff = diffOpeningsWithSeen(res.openings, lead.seenOpeningIds);
    const internshipCount = diff.openings.filter((o) => o.isInternship).length;
    const message =
      diff.openings.length > 0
        ? `${diff.openings.length} engineering ${diff.openings.length === 1 ? 'opening' : 'openings'}${
            internshipCount > 0 ? ` (${internshipCount} ${internshipCount === 1 ? 'internship' : 'internships'})` : ''
          }${diff.newCount > 0 ? ` · ${diff.newCount} new` : ''}`
        : `Board live (${res.totalBoardJobs} total roles; 0 engineering/internship roles right now)`;

    onUpdateLead(lead.id, {
      atsProvider: provider,
      atsSlug: slug,
      careersUrl: canonicalUrl,
      isFollowing: true,
      lastCheckedAt: nowIso,
      checkStatus: 'ok',
      checkMessage: message,
      openings: diff.openings,
      seenOpeningIds: diff.seenOpeningIds,
      newOpeningCount: diff.newCount,
    });
    setUrlInput(canonicalUrl);
    toast.success(`Checked ${lead.companyName} (${formatAtsProviderLabel(provider)}) — ${message}`);
  };

  const handleSaveAndCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    if (!raw) {
      setFeedback('Paste a careers page URL or a Greenhouse, Lever, or Ashby board URL.');
      return;
    }

    const ats = parseAtsBoardUrl(raw);
    if (ats) {
      await runAtsBoardFetch(ats.provider, ats.slug, ats.canonicalUrl);
      return;
    }

    const safeUrl = normalizeSafeHttpUrl(raw);
    if (!safeUrl) {
      setFeedback('Enter a valid http(s) URL.');
      return;
    }

    const nowIso = new Date().toISOString();
    onUpdateLead(lead.id, {
      careersUrl: safeUrl,
      atsProvider: undefined,
      atsSlug: undefined,
      isFollowing: true,
      lastCheckedAt: nowIso,
      checkStatus: 'ok',
      checkMessage:
        'Custom careers page saved. Open in a new tab to check roles, or paste a Greenhouse, Lever, or Ashby board URL for live checks.',
    });
    setFeedback(
      'Saved custom careers page. Live automatic role checks support public Greenhouse, Lever, and Ashby boards.',
    );
    toast.success(`Saved careers page for ${lead.companyName}`);
  };

  const handleProbePublicAts = async () => {
    setBusyMode('probing');
    setFeedback(null);
    const result = await probeLeadAtsBoards(lead);
    const nowIso = new Date().toISOString();
    setBusyMode('idle');

    if (!result.found) {
      const msg = `No public Greenhouse, Lever, or Ashby board matched "${result.checkedSlugs.join('", "')}". Open /careers to find their board link.`;
      onUpdateLead(lead.id, {
        lastCheckedAt: nowIso,
        checkStatus: 'not_found',
        checkMessage: msg,
      });
      setFeedback(msg);
      return;
    }

    const diff = diffOpeningsWithSeen(result.openings, lead.seenOpeningIds);
    const internshipCount = diff.openings.filter((o) => o.isInternship).length;
    const msg = `${diff.openings.length} engineering ${diff.openings.length === 1 ? 'opening' : 'openings'}${
      internshipCount > 0 ? ` (${internshipCount} ${internshipCount === 1 ? 'internship' : 'internships'})` : ''
    }`;
    onUpdateLead(lead.id, {
      atsProvider: result.provider,
      atsSlug: result.slug,
      careersUrl: result.careersUrl,
      isFollowing: true,
      lastCheckedAt: nowIso,
      checkStatus: 'ok',
      checkMessage: msg,
      openings: diff.openings,
      seenOpeningIds: diff.seenOpeningIds,
      newOpeningCount: diff.newCount,
    });
    setUrlInput(result.careersUrl);
    toast.success(
      `Found ${formatAtsProviderLabel(result.provider)} board for ${lead.companyName} (${result.slug})`,
    );
  };

  const handleUnfollow = () => {
    onUpdateLead(lead.id, {
      isFollowing: false,
      newOpeningCount: 0,
    });
    toast(`Stopped following ${lead.companyName}`);
  };

  const openings = lead.openings ?? [];
  const internshipOpenings = openings.filter((o) => o.isInternship);
  const visibleOpenings = internshipsOnly ? internshipOpenings : openings;
  const fallbackCareersHref = `https://${lead.domain}/careers`;

  return (
    <div
      className="pb-5 pt-4 px-3 sm:px-4 border-t space-y-4"
      style={{
        backgroundColor: 'var(--bg-recessed)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            Follow {lead.companyName} · Careers &amp; ATS openings
          </h3>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Confirm a Greenhouse, Lever, or Ashby board URL to check live internships directly in your browser.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 text-xs px-2 py-1 min-h-11 sm:min-h-0 hover:underline"
          style={{ color: 'var(--text-muted)' }}
          aria-label={`Close follow panel for ${lead.companyName}`}
        >
          <X className="w-3.5 h-3.5" />
          <span>Close</span>
        </button>
      </div>

      {/* Zero-network match against JobPilot's existing curated feed */}
      {localFeedMatch.totalRoles > 0 && (
        <div
          className="px-3.5 py-2.5 rounded-md border flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <span style={{ color: 'var(--text-secondary)' }}>
            Already in JobPilot&apos;s live feed:{' '}
            <strong style={{ color: 'var(--text-primary)' }}>
              {localFeedMatch.totalRoles} {localFeedMatch.totalRoles === 1 ? 'role' : 'roles'}
            </strong>
            {localFeedMatch.internshipRoles > 0
              ? ` (${localFeedMatch.internshipRoles} ${localFeedMatch.internshipRoles === 1 ? 'internship' : 'internships'})`
              : ''}
            .
          </span>
          <div className="flex flex-wrap items-center gap-3">
            {localFeedMatch.detectedBoard &&
              (!lead.atsProvider || lead.atsSlug !== localFeedMatch.detectedBoard.slug) && (
                <button
                  type="button"
                  disabled={busyMode !== 'idle'}
                  onClick={() => {
                    if (!localFeedMatch.detectedBoard) return;
                    void runAtsBoardFetch(
                      localFeedMatch.detectedBoard.provider,
                      localFeedMatch.detectedBoard.slug,
                      localFeedMatch.detectedBoard.canonicalUrl,
                    );
                  }}
                  className="font-medium hover:underline"
                  style={{ color: 'var(--accent-text)' }}
                >
                  Follow {formatAtsProviderLabel(localFeedMatch.detectedBoard.provider)} board
                </button>
              )}
            {onFilterCompanyInFeed && (
              <button
                type="button"
                onClick={() => onFilterCompanyInFeed(lead.companyName)}
                className="font-medium hover:underline"
                style={{ color: 'var(--text-secondary)' }}
              >
                View in Jobs feed
              </button>
            )}
          </div>
        </div>
      )}

      {/* Confirm careers / ATS URL form */}
      <form onSubmit={(e) => void handleSaveAndCheck(e)} className="space-y-2.5">
        <label
          htmlFor={`lead-careers-${lead.id}`}
          className="block text-xs font-medium"
          style={{ color: 'var(--text-secondary)' }}
        >
          Careers page or Greenhouse / Lever / Ashby board URL
        </label>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <input
            id={`lead-careers-${lead.id}`}
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder={`https://boards.greenhouse.io/${lead.domain.split('.')[0]} or https://${lead.domain}/careers`}
            className="jp-input text-xs font-mono-data flex-1"
          />
          <TactileButton type="submit" size="sm" disabled={busyMode !== 'idle'}>
            <Bell className="w-3.5 h-3.5" />
            <span>{busyMode === 'checking' ? 'Checking…' : 'Save & check'}</span>
          </TactileButton>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs pt-0.5">
          <button
            type="button"
            disabled={busyMode !== 'idle'}
            onClick={() => void handleProbePublicAts()}
            className="inline-flex items-center gap-1.5 font-medium hover:underline min-h-11 sm:min-h-0"
            style={{ color: 'var(--accent-text)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyMode === 'probing' ? 'animate-spin' : ''}`} />
            <span>
              {busyMode === 'probing'
                ? 'Probing Greenhouse, Lever, Ashby…'
                : 'Probe Greenhouse / Lever / Ashby'}
            </span>
          </button>

          <a
            href={lead.careersUrl ?? fallbackCareersHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:underline min-h-11 sm:min-h-0"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span>Open {lead.careersUrl ? 'careers page' : `${lead.domain}/careers`}</span>
            <ExternalLink className="w-3 h-3" />
          </a>

          {lead.isFollowing && (
            <button
              type="button"
              onClick={handleUnfollow}
              className="hover:underline min-h-11 sm:min-h-0 ml-auto"
              style={{ color: 'var(--text-muted)' }}
            >
              Unfollow
            </button>
          )}
        </div>
      </form>

      {(feedback || lead.checkMessage) && (
        <p
          className="text-xs"
          style={{
            color:
              lead.checkStatus === 'error'
                ? 'var(--danger-fg)'
                : lead.checkStatus === 'not_found'
                  ? 'var(--warn-fg)'
                  : 'var(--text-secondary)',
          }}
        >
          {feedback ?? lead.checkMessage}
        </p>
      )}

      {/* Live ATS Openings Snapshot */}
      {lead.atsProvider && lead.atsSlug && (
        <div
          className="pt-3 border-t space-y-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-mono-data font-medium" style={{ color: 'var(--text-primary)' }}>
                {formatAtsProviderLabel(lead.atsProvider)} · {lead.atsSlug}
              </span>
              {lead.lastCheckedAt && (
                <span className="font-mono-data" style={{ color: 'var(--text-muted)' }}>
                  Checked {formatShortDate(lead.lastCheckedAt)}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {openings.length > 0 && (
                <div className="inline-flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    aria-pressed={!internshipsOnly}
                    onClick={() => setInternshipsOnly(false)}
                    className="px-2 py-1 rounded border transition-colors"
                    style={{
                      borderColor: !internshipsOnly ? 'var(--border-strong)' : 'var(--border-subtle)',
                      color: !internshipsOnly ? 'var(--text-primary)' : 'var(--text-muted)',
                      fontWeight: !internshipsOnly ? 600 : 400,
                    }}
                  >
                    All eng ({openings.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={internshipsOnly}
                    onClick={() => setInternshipsOnly(true)}
                    className="px-2 py-1 rounded border transition-colors"
                    style={{
                      borderColor: internshipsOnly ? 'var(--accent)' : 'var(--border-subtle)',
                      color: internshipsOnly ? 'var(--accent-text)' : 'var(--text-muted)',
                      fontWeight: internshipsOnly ? 600 : 400,
                    }}
                  >
                    Internships ({internshipOpenings.length})
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={busyMode !== 'idle'}
                onClick={() =>
                  void runAtsBoardFetch(
                    lead.atsProvider!,
                    lead.atsSlug!,
                    lead.careersUrl ?? buildCanonicalAtsUrl(lead.atsProvider!, lead.atsSlug!),
                  )
                }
                className="inline-flex items-center gap-1 min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)]"
                style={{
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              >
                <RefreshCw className={`w-3 h-3 ${busyMode === 'checking' ? 'animate-spin' : ''}`} />
                <span>Check now</span>
              </button>
            </div>
          </div>

          {visibleOpenings.length === 0 ? (
            <div className="text-xs space-y-2 py-1" style={{ color: 'var(--text-muted)' }}>
              <p>
                {internshipsOnly
                  ? `No internships currently posted on ${lead.companyName}'s ${formatAtsProviderLabel(lead.atsProvider)} board.`
                  : `No engineering or internship roles currently posted on ${lead.companyName}'s board.`}
              </p>
              <button
                type="button"
                onClick={onOpenDraftInquiry}
                className="font-medium hover:underline"
                style={{ color: 'var(--accent-text)' }}
              >
                Draft an internship inquiry while you wait →
              </button>
            </div>
          ) : (
            <ul
              className="divide-y border-y max-h-64 overflow-y-auto"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {visibleOpenings.map((opening) => {
                const alreadyLogged = loggedOpeningUrls.has(opening.url);
                return (
                  <li
                    key={opening.id}
                    className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                          {opening.title}
                        </span>
                        {opening.isNew && (
                          <span className="font-mono-data font-semibold" style={{ color: 'var(--ok-fg)' }}>
                            New
                          </span>
                        )}
                        {opening.isInternship && (
                          <span className="font-mono-data font-medium" style={{ color: 'var(--accent-text)' }}>
                            Internship
                          </span>
                        )}
                      </div>
                      <div style={{ color: 'var(--text-muted)' }}>{opening.location}</div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <a
                        href={opening.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 min-h-11 sm:min-h-0 font-medium hover:underline"
                        style={{ color: 'var(--accent-text)' }}
                      >
                        <span>Apply</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      {onLogLeadOpeningApplied && (
                        <button
                          type="button"
                          onClick={() => onLogLeadOpeningApplied(lead, opening)}
                          className="inline-flex items-center gap-1 min-h-11 sm:min-h-0 font-medium hover:underline"
                          style={{ color: alreadyLogged ? 'var(--ok-fg)' : 'var(--text-secondary)' }}
                        >
                          {alreadyLogged ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Logged</span>
                            </>
                          ) : (
                            <span>Log application</span>
                          )}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

interface LeadInquiryComposerRowProps {
  lead: StartupLead;
  candidate: CandidateResume | null;
  senderName: string;
  onChangeSenderName?: (nextName: string) => void;
  hasConfirmedPitch: boolean;
  onUpdateLead: (leadId: string, patch: Partial<StartupLead>) => void;
  onMarkLeadPitched: (
    lead: StartupLead,
    details: {
      targetRole: string;
      contactEmail: string;
      highlight: string;
      isFollowUp?: boolean;
    },
  ) => void;
  onClose: () => void;
}

const LeadInquiryComposerRow: React.FC<LeadInquiryComposerRowProps> = ({
  lead,
  candidate,
  senderName,
  onChangeSenderName,
  hasConfirmedPitch,
  onUpdateLead,
  onMarkLeadPitched,
  onClose,
}) => {
  const [targetRole, setTargetRole] = useState(lead.targetRole ?? DEFAULT_TARGET_ROLE);
  const [contactEmail, setContactEmail] = useState(lead.contactEmail ?? '');
  const [highlight, setHighlight] = useState(lead.highlight ?? '');

  const touches = useMemo(
    () =>
      buildInternshipInquirySequence(
        lead,
        { targetRole, highlight },
        candidate,
        senderName,
      ),
    [lead, targetRole, highlight, candidate, senderName],
  );

  const handleRoleChange = (val: string) => {
    setTargetRole(val);
    onUpdateLead(lead.id, { targetRole: val.trim() || undefined });
  };

  const handleEmailChange = (val: string) => {
    setContactEmail(val);
    onUpdateLead(lead.id, { contactEmail: val.trim() || undefined });
  };

  const handleHighlightChange = (val: string) => {
    setHighlight(val);
    onUpdateLead(lead.id, { highlight: val.trim() || undefined });
  };

  const suggestedCvSnippet =
    candidate?.metricSnippets?.[0]?.replace(/^[•\-–]\s*/, '').trim() ||
    (candidate && candidate.skills.length > 0
      ? `Built production projects with ${candidate.skills.slice(0, 4).join(', ')}`
      : '');

  return (
    <div
      className="pb-5 pt-4 px-3 sm:px-4 border-t space-y-4"
      style={{
        backgroundColor: 'var(--bg-recessed)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            Internship inquiry for {lead.companyName}
          </h3>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Copying or opening Gmail leaves this lead unsent. Click Mark pitch sent only after you actually send it.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 text-xs px-2 py-1 min-h-11 sm:min-h-0 hover:underline"
          style={{ color: 'var(--text-muted)' }}
          aria-label={`Close internship inquiry for ${lead.companyName}`}
        >
          <X className="w-3.5 h-3.5" />
          <span>Close</span>
        </button>
      </div>

      {/* User-provided inquiry details (persisted on lead) */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="sm:col-span-5 space-y-1">
          <label
            htmlFor={`lead-role-${lead.id}`}
            className="block text-xs font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            Target role
          </label>
          <input
            id={`lead-role-${lead.id}`}
            type="text"
            value={targetRole}
            onChange={(e) => handleRoleChange(e.target.value)}
            placeholder={DEFAULT_TARGET_ROLE}
            className="jp-input text-xs"
          />
        </div>

        <div className="sm:col-span-7 space-y-1">
          <label
            htmlFor={`lead-email-${lead.id}`}
            className="block text-xs font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            Work email (optional — enables Open in Gmail / Mail app)
          </label>
          <input
            id={`lead-email-${lead.id}`}
            type="email"
            value={contactEmail}
            onChange={(e) => handleEmailChange(e.target.value)}
            placeholder={`founder@${lead.domain}`}
            className="jp-input text-xs font-mono-data"
          />
        </div>

        <div className="sm:col-span-12 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={`lead-highlight-${lead.id}`}
              className="block text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Project or skill to highlight
            </label>
            {suggestedCvSnippet && !highlight.trim() && (
              <button
                type="button"
                onClick={() => handleHighlightChange(suggestedCvSnippet)}
                className="text-xs font-medium hover:underline"
                style={{ color: 'var(--accent-text)' }}
              >
                Use line from your CV
              </button>
            )}
          </div>
          <input
            id={`lead-highlight-${lead.id}`}
            type="text"
            value={highlight}
            onChange={(e) => handleHighlightChange(e.target.value)}
            placeholder="e.g. Built a real-time analytics dashboard in TypeScript, React, and PostgreSQL"
            className="jp-input text-xs"
          />
        </div>
      </div>

      {/* Reused PitchComposer core controls */}
      <OutreachDraftComposer
        idPrefix={`lead-pitch-${lead.id}`}
        touches={touches}
        recipientEmail={contactEmail}
        day0Hint="Asks whether the startup takes interns using only the details you entered or confirmed above."
        candidate={candidate}
        senderName={senderName}
        onChangeSenderName={onChangeSenderName}
        isPro
        onMarkSent={(opts) =>
          onMarkLeadPitched(lead, {
            targetRole: targetRole.trim() || DEFAULT_TARGET_ROLE,
            contactEmail: contactEmail.trim(),
            highlight: highlight.trim(),
            isFollowUp: opts?.isFollowUp,
          })
        }
        hasConfirmedSent={hasConfirmedPitch}
        analyticsSourceType="startup_lead"
        rows={8}
      />
    </div>
  );
};

interface BatchCheckReport {
  checked: number;
  newOpenings: number;
  needsReview: number;
}

export interface StartupLeadsListProps {
  leads: StartupLead[];
  jobs?: RealJob[];
  allApplications?: ApplicationRecord[];
  attemptsById: Map<string, ApplicationRecord>;
  attemptsByLeadId: Map<string, ApplicationRecord>;
  candidate: CandidateResume | null;
  senderName: string;
  onChangeSenderName?: (nextName: string) => void;
  onUpdateLead: (leadId: string, patch: Partial<StartupLead>) => void;
  onDeleteLead: (lead: StartupLead) => void;
  onMarkLeadPitched: (
    lead: StartupLead,
    details: {
      targetRole: string;
      contactEmail: string;
      highlight: string;
      isFollowUp?: boolean;
    },
  ) => void;
  onLogLeadOpeningApplied?: (lead: StartupLead, opening: StartupLeadOpening) => void;
  onFilterCompanyInFeed?: (companyName: string) => void;
  onOpenImportPanel: () => void;
  onViewInApplications: (companyName: string) => void;
}

export const StartupLeadsList: React.FC<StartupLeadsListProps> = ({
  leads,
  jobs = [],
  allApplications = [],
  attemptsById,
  attemptsByLeadId,
  candidate,
  senderName,
  onChangeSenderName,
  onUpdateLead,
  onDeleteLead,
  onMarkLeadPitched,
  onLogLeadOpeningApplied,
  onFilterCompanyInFeed,
  onOpenImportPanel,
  onViewInApplications,
}) => {
  const [query, setQuery] = useState('');
  const [sizeFilter, setSizeFilter] = useState<'all' | TeamSizeBucket>('all');
  const [onlyFollowing, setOnlyFollowing] = useState(false);
  const [onlyUnpitched, setOnlyUnpitched] = useState(false);
  const [activeRowPanel, setActiveRowPanel] = useState<{
    leadId: string;
    mode: 'follow' | 'draft' | 'details';
  } | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);
  const [batchReport, setBatchReport] = useState<BatchCheckReport | null>(null);

  const localFeedMatchByLeadId = useMemo(() => {
    const map = new Map<string, LocalFeedMatchSummary>();
    for (const lead of leads) {
      map.set(lead.id, matchLeadInLocalFeed(lead, jobs));
    }
    return map;
  }, [leads, jobs]);

  const loggedOpeningUrls = useMemo(
    () => new Set(allApplications.map((a) => a.link).filter((u): u is string => Boolean(u))),
    [allApplications],
  );

  const followedAtsLeads = useMemo(
    () => leads.filter((l) => l.isFollowing && l.atsProvider && l.atsSlug),
    [leads],
  );

  const visibleLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads.filter((lead) => {
      if (sizeFilter !== 'all' && getTeamSizeBucket(lead.teamSize) !== sizeFilter) {
        return false;
      }
      if (onlyFollowing && !(lead.isFollowing && lead.atsProvider && lead.atsSlug)) {
        return false;
      }
      if (onlyUnpitched) {
        const linked =
          (lead.linkedAttemptId ? attemptsById.get(lead.linkedAttemptId) : undefined) ??
          attemptsByLeadId.get(lead.id);
        if (linked && linked.channel === 'cold pitch' && linked.status !== 'saved') return false;
      }
      if (q) {
        const hay = `${lead.companyName} ${lead.domain} ${lead.niche ?? ''} ${lead.teamSize ?? ''} ${lead.note ?? ''} ${lead.contactEmail ?? ''} ${lead.atsProvider ?? ''} ${lead.atsSlug ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [attemptsById, attemptsByLeadId, leads, onlyFollowing, onlyUnpitched, query, sizeFilter]);

  const handleBatchCheckFollowed = async () => {
    if (followedAtsLeads.length === 0 || batchProgress) return;
    setBatchReport(null);
    let checked = 0;
    let newOpenings = 0;
    let needsReview = 0;

    for (let i = 0; i < followedAtsLeads.length; i += 1) {
      const lead = followedAtsLeads[i];
      if (!lead.atsProvider || !lead.atsSlug) continue;
      setBatchProgress({ current: i + 1, total: followedAtsLeads.length });
      const res = await fetchAtsBoardOpenings(lead.atsProvider, lead.atsSlug);
      const nowIso = new Date().toISOString();
      checked += 1;

      if (!res.ok) {
        needsReview += 1;
        onUpdateLead(lead.id, {
          lastCheckedAt: nowIso,
          checkStatus: res.notFound ? 'not_found' : 'error',
          checkMessage: res.error,
        });
        continue;
      }

      const diff = diffOpeningsWithSeen(res.openings, lead.seenOpeningIds);
      newOpenings += diff.newCount;
      const internshipCount = diff.openings.filter((o) => o.isInternship).length;
      const msg =
        diff.openings.length > 0
          ? `${diff.openings.length} engineering ${diff.openings.length === 1 ? 'opening' : 'openings'}${
              internshipCount > 0 ? ` (${internshipCount} ${internshipCount === 1 ? 'internship' : 'internships'})` : ''
            }${diff.newCount > 0 ? ` · ${diff.newCount} new` : ''}`
          : `Board live (${res.totalBoardJobs} total roles; 0 engineering/internship roles right now)`;

      onUpdateLead(lead.id, {
        lastCheckedAt: nowIso,
        checkStatus: 'ok',
        checkMessage: msg,
        openings: diff.openings,
        seenOpeningIds: diff.seenOpeningIds,
        newOpeningCount: diff.newCount,
      });
    }

    setBatchProgress(null);
    setBatchReport({ checked, newOpenings, needsReview });
  };

  if (leads.length === 0) {
    return (
      <div className="py-12 max-w-md space-y-4">
        <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Import a CSV or JSON startup export to review companies locally, follow their public ATS boards, and draft manual internship inquiries without adding them to the public jobs feed.
        </p>
        <TactileButton size="md" onClick={onOpenImportPanel}>
          <Upload className="w-4 h-4" />
          <span>Import startup leads</span>
        </TactileButton>
      </div>
    );
  }

  const toggleRowPanel = (leadId: string, mode: 'follow' | 'draft' | 'details') => {
    setActiveRowPanel((prev) =>
      prev && prev.leadId === leadId && prev.mode === mode ? null : { leadId, mode },
    );
  };

  const hasActiveFilters = Boolean(query.trim() || sizeFilter !== 'all' || onlyFollowing || onlyUnpitched);

  return (
    <div className="space-y-4">
      {/* Filters + Batch Check Followed Boards */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter startup leads">
            {TEAM_SIZE_FILTERS.map((bucket) => {
              const active = sizeFilter === bucket.id;
              return (
                <button
                  key={bucket.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSizeFilter(bucket.id)}
                  className="min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md border text-xs transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--bg-recessed)' : 'transparent',
                    borderColor: active ? 'var(--border-strong)' : 'var(--border-subtle)',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {bucket.label}
                </button>
              );
            })}

            <button
              type="button"
              aria-pressed={onlyFollowing}
              onClick={() => setOnlyFollowing((v) => !v)}
              className="min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md border text-xs transition-colors"
              style={{
                backgroundColor: onlyFollowing ? 'var(--accent-soft)' : 'transparent',
                borderColor: onlyFollowing ? 'var(--accent)' : 'var(--border-subtle)',
                color: onlyFollowing ? 'var(--accent-text)' : 'var(--text-secondary)',
                fontWeight: onlyFollowing ? 600 : 400,
              }}
            >
              Following ATS ({followedAtsLeads.length})
            </button>

            <button
              type="button"
              aria-pressed={onlyUnpitched}
              onClick={() => setOnlyUnpitched((v) => !v)}
              className="min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md border text-xs transition-colors"
              style={{
                backgroundColor: onlyUnpitched ? 'var(--bg-recessed)' : 'transparent',
                borderColor: onlyUnpitched ? 'var(--border-strong)' : 'var(--border-subtle)',
                color: onlyUnpitched ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontWeight: onlyUnpitched ? 600 : 400,
              }}
            >
              Not pitched yet
            </button>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            {followedAtsLeads.length > 0 && (
              <button
                type="button"
                disabled={Boolean(batchProgress)}
                onClick={() => void handleBatchCheckFollowed()}
                className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] whitespace-nowrap"
                style={{
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${batchProgress ? 'animate-spin' : ''}`} />
                <span>
                  {batchProgress
                    ? `Checking ${batchProgress.current}/${batchProgress.total}…`
                    : `Check followed (${followedAtsLeads.length})`}
                </span>
              </button>
            )}

            <div className="relative flex-1 sm:w-56">
              <Search
                className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter company, domain, niche…"
                aria-label="Filter startup leads"
                className="jp-input pl-8 py-1.5 min-h-11 sm:min-h-8 text-xs"
              />
            </div>
          </div>
        </div>

        {batchReport && (
          <div
            role="status"
            className="px-3.5 py-2.5 rounded-md border flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{
              backgroundColor: 'var(--bg-recessed)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <span className="font-mono-data" style={{ color: 'var(--text-secondary)' }}>
              Checked {batchReport.checked} followed {batchReport.checked === 1 ? 'board' : 'boards'}
              {' · '}
              <strong style={{ color: batchReport.newOpenings > 0 ? 'var(--ok-fg)' : 'var(--text-primary)' }}>
                {batchReport.newOpenings} new {batchReport.newOpenings === 1 ? 'opening' : 'openings'}
              </strong>
              {batchReport.needsReview > 0 ? ` · ${batchReport.needsReview} need review` : ''}
            </span>
            <button
              type="button"
              onClick={() => setBatchReport(null)}
              className="hover:underline"
              style={{ color: 'var(--text-muted)' }}
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {visibleLeads.length === 0 ? (
        <div className="py-10 text-center space-y-2">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            No startup leads match your current filters.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSizeFilter('all');
                setOnlyFollowing(false);
                setOnlyUnpitched(false);
              }}
              className="text-xs font-medium hover:underline"
              style={{ color: 'var(--accent-text)' }}
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <div className="border-t border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <div
            className="hidden md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1.1fr)_auto] gap-4 py-2.5 text-xs font-mono-data uppercase tracking-wider border-b"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            <div>Startup</div>
            <div>Details &amp; board</div>
            <div>Outreach</div>
            <div className="text-right">Actions</div>
          </div>

          <ul className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {visibleLeads.map((lead) => {
              const linkedAttempt =
                (lead.linkedAttemptId ? attemptsById.get(lead.linkedAttemptId) : undefined) ??
                attemptsByLeadId.get(lead.id);
              const isConfirmedPitchSent = Boolean(
                linkedAttempt &&
                  linkedAttempt.channel === 'cold pitch' &&
                  linkedAttempt.status !== 'saved',
              );
              const isConfirmedPortalApplied = Boolean(
                linkedAttempt &&
                  linkedAttempt.channel !== 'cold pitch' &&
                  linkedAttempt.status !== 'saved',
              );
              const followUpDue = linkedAttempt ? isFollowUpDue(linkedAttempt) : false;
              const localFeedMatch = localFeedMatchByLeadId.get(lead.id) ?? {
                totalRoles: 0,
                internshipRoles: 0,
                detectedBoard: null,
              };
              const isFollowOpen =
                activeRowPanel?.leadId === lead.id && activeRowPanel.mode === 'follow';
              const isDraftOpen =
                activeRowPanel?.leadId === lead.id && activeRowPanel.mode === 'draft';
              const isDetailsOpen =
                activeRowPanel?.leadId === lead.id && activeRowPanel.mode === 'details';

              const openingCount = lead.openings?.length ?? 0;
              const internshipCount = lead.openings?.filter((o) => o.isInternship).length ?? 0;
              const newCount = lead.newOpeningCount ?? 0;

              return (
                <li key={lead.id} style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="py-3.5 grid grid-cols-1 md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1.1fr)_auto] gap-3 md:gap-4 md:items-center">
                    {/* Column 1: Company + domain + provenance */}
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="text-sm font-semibold truncate"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {lead.companyName}
                        </span>
                        {lead.website && (
                          <a
                            href={lead.website}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono-data text-xs hover:underline shrink-0"
                            style={{ color: 'var(--accent-text)' }}
                            title={lead.website}
                          >
                            <span>{lead.domain}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {lead.wellfoundProfileUrl && (
                          <a
                            href={lead.wellfoundProfileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:underline inline-flex items-center gap-0.5"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <span>Wellfound</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {lead.dateScraped && <span>Scraped {formatShortDate(lead.dateScraped)}</span>}
                        {lead.contactEmail && (
                          <span className="font-mono-data truncate">{lead.contactEmail}</span>
                        )}
                      </div>

                      {lead.note && (
                        <p
                          className="text-xs truncate"
                          style={{ color: 'var(--text-muted)' }}
                          title={lead.note}
                        >
                          {lead.note}
                        </p>
                      )}
                    </div>

                    {/* Column 2: Niche, team size, & ATS board status */}
                    <div className="min-w-0 space-y-0.5 text-xs">
                      <div className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {[lead.niche, lead.teamSize ? `${lead.teamSize} people` : null]
                          .filter(Boolean)
                          .join(' · ') || 'Company lead'}
                      </div>
                      {lead.isFollowing && lead.atsProvider && lead.atsSlug ? (
                        <div className="font-mono-data flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span style={{ color: 'var(--text-primary)' }}>
                            {formatAtsProviderLabel(lead.atsProvider)}
                          </span>
                          <span style={{ color: 'var(--text-muted)' }}>·</span>
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {openingCount} eng{internshipCount > 0 ? ` (${internshipCount} intern)` : ''}
                          </span>
                          {newCount > 0 && (
                            <span className="font-semibold" style={{ color: 'var(--ok-fg)' }}>
                              · {newCount} new
                            </span>
                          )}
                        </div>
                      ) : localFeedMatch.totalRoles > 0 ? (
                        <div className="font-mono-data" style={{ color: 'var(--accent-text)' }}>
                          {localFeedMatch.totalRoles} in live feed
                          {localFeedMatch.internshipRoles > 0
                            ? ` (${localFeedMatch.internshipRoles} intern)`
                            : ''}
                        </div>
                      ) : lead.careersUrl ? (
                        <div className="font-mono-data" style={{ color: 'var(--text-muted)' }}>
                          Careers URL saved
                        </div>
                      ) : (
                        <div style={{ color: 'var(--text-muted)' }}>No ATS board linked</div>
                      )}
                    </div>

                    {/* Column 3: Outreach status */}
                    <div className="min-w-0 space-y-0.5 text-xs">
                      {(isConfirmedPitchSent || isConfirmedPortalApplied) && linkedAttempt ? (
                        <>
                          <div className="font-medium" style={{ color: 'var(--ok-fg)' }}>
                            {isConfirmedPitchSent ? 'Pitch sent' : 'Applied'} ·{' '}
                            {formatShortDate(linkedAttempt.appliedOn)}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {followUpDue && (
                              <span style={{ color: 'var(--warn-fg)' }}>Follow up due</span>
                            )}
                            <button
                              type="button"
                              onClick={() => onViewInApplications(lead.companyName)}
                              className="hover:underline font-medium"
                              style={{ color: 'var(--accent-text)' }}
                            >
                              View in Applications
                            </button>
                          </div>
                        </>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>Not pitched yet</span>
                      )}
                    </div>

                    {/* Column 4: Follow/Openings + Draft internship inquiry + Details */}
                    <div className="flex flex-wrap items-center gap-2 md:justify-end">
                      <button
                        type="button"
                        aria-expanded={isFollowOpen}
                        onClick={() => toggleRowPanel(lead.id, 'follow')}
                        className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          borderColor:
                            isFollowOpen || (lead.isFollowing && newCount > 0)
                              ? 'var(--accent)'
                              : 'var(--border-default)',
                          color: isFollowOpen ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <Bell className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {lead.isFollowing && lead.atsProvider
                            ? openingCount > 0
                              ? `Openings (${openingCount})`
                              : 'Following'
                            : 'Follow startup'}
                        </span>
                      </button>

                      <button
                        type="button"
                        aria-expanded={isDraftOpen}
                        onClick={() => toggleRowPanel(lead.id, 'draft')}
                        className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          borderColor: isDraftOpen ? 'var(--accent)' : 'var(--border-default)',
                          color: isDraftOpen ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <Mail className="w-3.5 h-3.5 shrink-0" />
                        <span>{isDraftOpen ? 'Hide draft' : 'Draft internship inquiry'}</span>
                      </button>

                      <button
                        type="button"
                        aria-expanded={isDetailsOpen}
                        aria-label={
                          isDetailsOpen
                            ? `Collapse details for ${lead.companyName}`
                            : `Edit notes and details for ${lead.companyName}`
                        }
                        onClick={() => toggleRowPanel(lead.id, 'details')}
                        className="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 inline-flex items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {isDetailsOpen ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isFollowOpen && (
                    <LeadFollowBoardPanel
                      lead={lead}
                      localFeedMatch={localFeedMatch}
                      loggedOpeningUrls={loggedOpeningUrls}
                      onUpdateLead={onUpdateLead}
                      onLogLeadOpeningApplied={onLogLeadOpeningApplied}
                      onFilterCompanyInFeed={onFilterCompanyInFeed}
                      onOpenDraftInquiry={() => setActiveRowPanel({ leadId: lead.id, mode: 'draft' })}
                      onClose={() => setActiveRowPanel(null)}
                    />
                  )}

                  {isDraftOpen && (
                    <LeadInquiryComposerRow
                      lead={lead}
                      candidate={candidate}
                      senderName={senderName}
                      onChangeSenderName={onChangeSenderName}
                      hasConfirmedPitch={isConfirmedPitchSent}
                      onUpdateLead={onUpdateLead}
                      onMarkLeadPitched={onMarkLeadPitched}
                      onClose={() => setActiveRowPanel(null)}
                    />
                  )}

                  {isDetailsOpen && (
                    <div
                      className="pb-4 pt-3 px-3 sm:px-4 border-t space-y-3"
                      style={{
                        backgroundColor: 'var(--bg-recessed)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label
                            htmlFor={`lead-edit-name-${lead.id}`}
                            className="block text-xs"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Company name
                          </label>
                          <input
                            id={`lead-edit-name-${lead.id}`}
                            type="text"
                            value={lead.companyName}
                            onChange={(e) => {
                              const next = e.target.value;
                              if (next.trim()) {
                                onUpdateLead(lead.id, { companyName: next });
                              }
                            }}
                            className="jp-input text-xs"
                          />
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`lead-edit-email-${lead.id}`}
                            className="block text-xs"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Work email (optional)
                          </label>
                          <input
                            id={`lead-edit-email-${lead.id}`}
                            type="email"
                            value={lead.contactEmail ?? ''}
                            onChange={(e) =>
                              onUpdateLead(lead.id, {
                                contactEmail: e.target.value.trim() || undefined,
                              })
                            }
                            placeholder={`founder@${lead.domain}`}
                            className="jp-input text-xs font-mono-data"
                          />
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`lead-edit-niche-${lead.id}`}
                            className="block text-xs"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Niche
                          </label>
                          <input
                            id={`lead-edit-niche-${lead.id}`}
                            type="text"
                            value={lead.niche ?? ''}
                            onChange={(e) =>
                              onUpdateLead(lead.id, {
                                niche: e.target.value.trim() || undefined,
                              })
                            }
                            placeholder="e.g. Developer Tools"
                            className="jp-input text-xs"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`lead-edit-note-${lead.id}`}
                          className="block text-xs"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Notes (preserved across repeat imports)
                        </label>
                        <textarea
                          id={`lead-edit-note-${lead.id}`}
                          rows={2}
                          value={lead.note ?? ''}
                          onChange={(e) =>
                            onUpdateLead(lead.id, {
                              note: e.target.value.trim() ? e.target.value : undefined,
                            })
                          }
                          placeholder="Founders, product angle, who to contact…"
                          className="jp-input text-xs resize-y"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
                          Domain key: {lead.domain}
                          {lead.wellfoundCompanyId ? ` · Source #${lead.wellfoundCompanyId}` : ''}
                          {lead.lastCheckedAt ? ` · Checked ${formatShortDate(lead.lastCheckedAt)}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteLead(lead);
                            toast(`Removed ${lead.companyName} from startup leads`);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium hover:underline min-h-11 sm:min-h-0"
                          style={{ color: 'var(--danger-fg)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove lead</span>
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};
