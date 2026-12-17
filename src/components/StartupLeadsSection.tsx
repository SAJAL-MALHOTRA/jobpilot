import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type {
  ApplicationRecord,
  CandidateResume,
  RealJob,
  StartupLead,
  StartupLeadAtsProvider,
  StartupLeadContact,
  StartupLeadOpening,
} from '../types';
import {
  createManualStartupLead,
  createSampleStartupLeads,
  getTeamSizeBucket,
  normalizeCompanyDomain,
  normalizeSafeHttpUrl,
  previewStartupLeadFileImport,
  type StartupLeadImportPreview,
  type TeamSizeBucket,
} from '../lib/startupLeadStore';
import { radarStartupToLead, type RadarStartup } from '../lib/startupRadar';
import {
  buildFounderLookupLinks,
  buildRepoProofSnippet,
  clearCachedGithubProfile,
  extractGithubUsername,
  fetchPublicGithubRepos,
  matchReposToStartup,
  readCachedGithubProfile,
  type CachedGithubProfile,
} from '../lib/githubProof';
import { StartupRadarPanel } from './StartupRadarPanel';
import {
  exportLeadsToCsvBlob,
  exportLeadsToXlsxBlob,
  exportWatchListJsonBlob,
  formatContactProvenance,
  formatContactTierLabel,
  previewContactImport,
  rankContactTitleTier,
  sortRankedContacts,
  type ContactImportPreview,
} from '../lib/startupLeadContacts';
import {
  COMMON_PATTERN_CHOICES,
  guessTeammateEmail,
  inferPatternFromLeadContacts,
} from '../lib/emailPatterns';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  TactileButton,
} from './ui';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  GitBranch,
  Mail,
  Plus,
  Radar,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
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
      const nextPreview = await previewStartupLeadFileImport(file, existingLeads);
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
            Import startup leads (CSV, Excel, TSV, JSON, JSONL)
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
            <span>Choose file…</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.json,.jsonl,.ndjson,.xlsx,text/csv,text/tab-separated-values,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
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
      className="pb-5 pt-4 pl-4 sm:pl-6 pr-3 sm:pr-4 border-t space-y-4"
      style={{
        backgroundColor: 'var(--bg-recessed)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Follow {lead.companyName} · Careers &amp; ATS openings
          </h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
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
          className="pb-3 border-b flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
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
                          <span className="font-semibold" style={{ color: 'var(--ok-fg)' }}>
                            New
                          </span>
                        )}
                        {opening.isInternship && (
                          <span className="font-medium" style={{ color: 'var(--accent-text)' }}>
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

interface StartupContactsImportPanelProps {
  existingLeads: StartupLead[];
  onApplyContacts: (preview: ContactImportPreview) => void;
  onClose: () => void;
}

const StartupContactsImportPanel: React.FC<StartupContactsImportPanelProps> = ({
  existingLeads,
  onApplyContacts,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ContactImportPreview | null>(null);
  const [isReading, setIsReading] = useState(false);

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsReading(true);
    try {
      const next = await previewContactImport(file, existingLeads);
      setPreview(next);
    } finally {
      setIsReading(false);
    }
  };

  return (
    <section
      aria-label="Import contacts from Excel or CSV"
      className="px-4 py-3.5 rounded-md border space-y-3"
      style={{
        backgroundColor: 'var(--bg-recessed)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 max-w-xl">
          <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            Import contacts from Excel (.xlsx) or CSV
          </h3>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Reads Apollo <code className="font-mono-data">team_emails</code> and company sheets, matches saved leads by normalized domain, ranks Founder → CEO → CTO → Recruiting, and preserves verified vs. guessed-pattern provenance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isReading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-default)',
              color: 'var(--text-primary)',
            }}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{isReading ? 'Reading workbook…' : 'Choose .xlsx / .csv…'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={(e) => void handleFilePicked(e)}
            className="sr-only"
            aria-label="Choose contacts Excel or CSV file"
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

      {preview?.fatalError && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-md border text-xs"
          style={{
            backgroundColor: 'var(--danger-bg)',
            borderColor: 'var(--danger-border)',
            color: 'var(--danger-fg)',
          }}
        >
          Import blocked ({preview.fileName}): {preview.fatalError}
        </div>
      )}

      {preview && !preview.fatalError && (
        <div
          className="pt-3 border-t space-y-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              Contact preview · {preview.fileName} ({preview.sheetSummary})
            </span>
            <span className="font-mono-data" style={{ color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--ok-fg)' }}>+{preview.totalNewContacts} new</strong>
              {preview.totalUpdatedContacts > 0 ? ` · ~${preview.totalUpdatedContacts} updated` : ''}
              {' · '}
              {preview.matchedLeads.length} {preview.matchedLeads.length === 1 ? 'lead' : 'leads'} matched
              {preview.unmatchedDomains.length > 0 ? ` · ${preview.unmatchedDomains.length} unmatched` : ''}
              {preview.skippedBlankEmails > 0 ? ` · ${preview.skippedBlankEmails} blank skipped` : ''}
            </span>
          </div>

          {preview.matchedLeads.length > 0 ? (
            <ul
              className="divide-y border-y max-h-52 overflow-y-auto"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {preview.matchedLeads.map((match) => (
                <li
                  key={match.leadId}
                  className="py-2 space-y-1 text-xs"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {match.companyName}{' '}
                      <span className="font-mono-data font-normal" style={{ color: 'var(--text-muted)' }}>
                        ({match.domain})
                      </span>
                    </span>
                    <span className="font-mono-data" style={{ color: 'var(--text-secondary)' }}>
                      +{match.newCount} new{match.updatedCount > 0 ? ` · ~${match.updatedCount} updated` : ''}
                    </span>
                  </div>
                  <div className="space-y-0.5 pl-2">
                    {match.incomingContacts.slice(0, 4).map((c) => {
                      const prov = formatContactProvenance(c);
                      return (
                        <div key={c.email} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                            {c.fullName || c.email}
                          </span>
                          {c.title && (
                            <span style={{ color: 'var(--text-secondary)' }}>
                              {c.title} ({formatContactTierLabel(c.tier)})
                            </span>
                          )}
                          <span className="font-mono-data" style={{ color: 'var(--text-muted)' }}>
                            {c.email}
                          </span>
                          <span
                            className="font-mono-data"
                            style={{
                              color:
                                prov.tone === 'ok'
                                  ? 'var(--ok-fg)'
                                  : prov.tone === 'warn'
                                    ? 'var(--warn-fg)'
                                    : 'var(--text-muted)',
                            }}
                          >
                            · {prov.label}
                          </span>
                        </div>
                      );
                    })}
                    {match.incomingContacts.length > 4 && (
                      <div style={{ color: 'var(--text-muted)' }}>
                        +{match.incomingContacts.length - 4} more contacts for {match.companyName}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs" style={{ color: 'var(--warn-fg)' }}>
              No rows matched your saved startup lead domains. Import the startup list first, then import contacts.
            </p>
          )}

          {preview.unmatchedDomains.length > 0 && (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Unmatched domains skipped: {preview.unmatchedDomains.slice(0, 5).join(', ')}
              {preview.unmatchedDomains.length > 5 ? ` (+${preview.unmatchedDomains.length - 5} more)` : ''}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
            {preview.totalNewContacts + preview.totalUpdatedContacts > 0 ? (
              <TactileButton
                size="sm"
                onClick={() => {
                  onApplyContacts(preview);
                  setPreview(null);
                  onClose();
                }}
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  Apply {preview.totalNewContacts + preview.totalUpdatedContacts}{' '}
                  {preview.totalNewContacts + preview.totalUpdatedContacts === 1 ? 'contact' : 'contacts'}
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
                <span>Done (0 changes)</span>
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
  const rankedContacts = useMemo(
    () => sortRankedContacts(lead.contacts ?? []),
    [lead.contacts],
  );
  const initialSelectedContact = useMemo(() => {
    if (lead.selectedContactId) {
      return rankedContacts.find((c) => c.id === lead.selectedContactId) ?? null;
    }
    if (lead.contactEmail) {
      return (
        rankedContacts.find(
          (c) => c.email.toLowerCase() === lead.contactEmail?.trim().toLowerCase(),
        ) ?? null
      );
    }
    return null;
  }, [lead.contactEmail, lead.selectedContactId, rankedContacts]);

  const [targetRole, setTargetRole] = useState(lead.targetRole ?? DEFAULT_TARGET_ROLE);
  const [selectedContactId, setSelectedContactId] = useState<string>(
    initialSelectedContact?.id ?? '',
  );
  const [contactEmail, setContactEmail] = useState(
    lead.contactEmail ?? initialSelectedContact?.email ?? '',
  );
  const [highlight, setHighlight] = useState(lead.highlight ?? '');
  const [showPatternGuesser, setShowPatternGuesser] = useState(false);
  const [guessName, setGuessName] = useState('');
  const [guessTitle, setGuessTitle] = useState('Founder');

  const [cachedGithub, setCachedGithub] = useState<CachedGithubProfile | null>(() =>
    readCachedGithubProfile(),
  );
  const [showGithubProof, setShowGithubProof] = useState<boolean>(() =>
    Boolean(readCachedGithubProfile()),
  );
  const [isEditingGithubUser, setIsEditingGithubUser] = useState(false);
  const [githubUsernameInput, setGithubUsernameInput] = useState<string>(
    () =>
      readCachedGithubProfile()?.username ??
      (candidate?.githubUrl ? extractGithubUsername(candidate.githubUrl) : ''),
  );
  const [isLoadingGithub, setIsLoadingGithub] = useState(false);
  const [githubError, setGithubError] = useState<string | null>(null);

  const founderLookupLinks = useMemo(
    () => buildFounderLookupLinks(lead.companyName, lead.domain),
    [lead.companyName, lead.domain],
  );

  const matchedGithubRepos = useMemo(
    () => (cachedGithub ? matchReposToStartup(cachedGithub.repos, lead).slice(0, 3) : []),
    [cachedGithub, lead],
  );

  const handleLoadGithubRepos = async () => {
    setIsLoadingGithub(true);
    setGithubError(null);
    try {
      const profile = await fetchPublicGithubRepos(githubUsernameInput);
      setCachedGithub(profile);
      setGithubUsernameInput(profile.username);
      setIsEditingGithubUser(false);
      toast.success(
        `Loaded ${profile.repos.length} public ${profile.repos.length === 1 ? 'repo' : 'repos'} for @${profile.username}`,
      );
    } catch (err) {
      setGithubError(
        err instanceof Error ? err.message : 'Could not load public GitHub repositories.',
      );
    } finally {
      setIsLoadingGithub(false);
    }
  };

  const handleClearGithubProfile = () => {
    clearCachedGithubProfile();
    setCachedGithub(null);
    setIsEditingGithubUser(false);
    setGithubError(null);
  };

  const inferredPattern = useMemo(
    () => inferPatternFromLeadContacts(rankedContacts),
    [rankedContacts],
  );
  const [patternTemplate, setPatternTemplate] = useState<string>(
    inferredPattern?.template ?? '{first}',
  );
  const activePatternTemplate = inferredPattern ? inferredPattern.template : patternTemplate;
  const patternDomain = inferredPattern?.domain ?? lead.domain;

  const guessResult = useMemo(() => {
    if (!guessName.trim()) return null;
    return guessTeammateEmail(
      activePatternTemplate,
      guessName,
      patternDomain,
      rankedContacts.map((c) => c.email),
    );
  }, [activePatternTemplate, guessName, patternDomain, rankedContacts]);

  const handleAddGuessedContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!guessResult?.email || guessResult.collision) return;
    const cleanName = guessName.trim();
    const cleanTitle = guessTitle.trim() || 'Founder';
    const nextContact: StartupLeadContact = {
      id: `cnt_guess_${Date.now().toString(36)}`,
      fullName: cleanName,
      title: cleanTitle,
      email: guessResult.email,
      tier: rankContactTitleTier(cleanTitle),
      source: 'guessed',
      confidence: inferredPattern?.confidence === 'high' ? 'high' : 'low',
      validation: inferredPattern ? inferredPattern.note : `Pattern ${activePatternTemplate}`,
      importedAt: new Date().toISOString(),
    };
    const nextContacts = sortRankedContacts([...rankedContacts, nextContact]);
    onUpdateLead(lead.id, {
      contacts: nextContacts,
      selectedContactId: nextContact.id,
      contactEmail: nextContact.email,
    });
    setSelectedContactId(nextContact.id);
    setContactEmail(nextContact.email);
    setGuessName('');
    setShowPatternGuesser(false);
    toast.success(`Added ${cleanName} (${nextContact.email}) as guessed pattern`);
  };

  const activeContact = useMemo(
    () => rankedContacts.find((c) => c.id === selectedContactId) ?? null,
    [rankedContacts, selectedContactId],
  );

  const touches = useMemo(
    () =>
      buildInternshipInquirySequence(
        lead,
        {
          targetRole,
          highlight,
          recipientName: activeContact?.fullName,
        },
        candidate,
        senderName,
      ),
    [lead, targetRole, highlight, activeContact?.fullName, candidate, senderName],
  );

  const handleRoleChange = (val: string) => {
    setTargetRole(val);
    onUpdateLead(lead.id, { targetRole: val.trim() || undefined });
  };

  const handleSelectContact = (contact: StartupLeadContact) => {
    setSelectedContactId(contact.id);
    setContactEmail(contact.email);
    onUpdateLead(lead.id, {
      selectedContactId: contact.id,
      contactEmail: contact.email,
    });
  };

  const handleEmailChange = (val: string) => {
    setContactEmail(val);
    const matching = rankedContacts.find(
      (c) => c.email.toLowerCase() === val.trim().toLowerCase(),
    );
    setSelectedContactId(matching?.id ?? '');
    onUpdateLead(lead.id, {
      contactEmail: val.trim() || undefined,
      selectedContactId: matching?.id,
    });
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
      className="pb-5 pt-4 pl-4 sm:pl-6 pr-3 sm:pr-4 border-t space-y-4"
      style={{
        backgroundColor: 'var(--bg-recessed)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Internship inquiry for {lead.companyName}
          </h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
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

      {/* Ranked Contacts Recipient Picker (Founder -> CEO -> CTO -> Recruiting) */}
      {rankedContacts.length > 0 && (
        <div
          className="space-y-2 pb-3 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
              Choose a recipient ({rankedContacts.length} imported · ranked Founder → CEO → CTO → Recruiting)
            </span>
            {selectedContactId && (
              <button
                type="button"
                onClick={() => {
                  setSelectedContactId('');
                  onUpdateLead(lead.id, { selectedContactId: undefined });
                }}
                className="hover:underline"
                style={{ color: 'var(--text-muted)' }}
              >
                Use general team greeting
              </button>
            )}
          </div>
          <div className="space-y-1.5" role="radiogroup" aria-label={`Contacts at ${lead.companyName}`}>
            {rankedContacts.map((contact) => {
              const selected = selectedContactId === contact.id;
              const prov = formatContactProvenance(contact);
              return (
                <button
                  key={contact.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => handleSelectContact(contact)}
                  className="w-full text-left px-3 py-2 rounded-md border flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: selected ? 'var(--bg-surface)' : 'transparent',
                    borderColor: selected ? 'var(--accent)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {contact.fullName || 'Unnamed contact'}
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {contact.title || formatContactTierLabel(contact.tier)}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      · {formatContactTierLabel(contact.tier)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 shrink-0">
                    <span className="font-mono-data" style={{ color: 'var(--text-primary)' }}>{contact.email}</span>
                    <span
                      style={{
                        color:
                          prov.tone === 'ok'
                            ? 'var(--ok-fg)'
                            : prov.tone === 'warn'
                              ? 'var(--warn-fg)'
                              : 'var(--text-muted)',
                      }}
                    >
                      · {prov.label}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Local Founder / Teammate Email Pattern Guesser + Public Lookup Links (zero Apollo credits) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <button
            type="button"
            aria-expanded={showPatternGuesser}
            onClick={() => setShowPatternGuesser((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium hover:underline"
            style={{ color: 'var(--accent-text)' }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {showPatternGuesser
                ? 'Hide email pattern guesser'
                : inferredPattern
                  ? `Derive teammate email (${inferredPattern.description}@${patternDomain})`
                  : 'Derive founder email from name + domain pattern'}
            </span>
          </button>

          <a
            href={founderLookupLinks.linkedinFoundersUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs hover:underline"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span>Find founder on LinkedIn ↗</span>
          </a>

          <a
            href={founderLookupLinks.githubOrgUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs hover:underline"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span>Check GitHub org ↗</span>
          </a>
        </div>

        {showPatternGuesser && (
          <form
            onSubmit={handleAddGuessedContact}
            className="p-3 rounded-md border space-y-2.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {inferredPattern
                ? `${inferredPattern.note}. Guessed addresses are labeled as unverified mailboxes.`
                : `Pick a common company pattern for @${patternDomain} and enter the founder's name from LinkedIn.`}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-4 space-y-1">
                <label
                  htmlFor={`lead-guess-name-${lead.id}`}
                  className="block text-xs"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Full name
                </label>
                <input
                  id={`lead-guess-name-${lead.id}`}
                  type="text"
                  value={guessName}
                  onChange={(e) => setGuessName(e.target.value)}
                  placeholder="e.g. Alex Chen"
                  className="jp-input text-xs"
                />
              </div>
              <div className="sm:col-span-3 space-y-1">
                <label
                  htmlFor={`lead-guess-title-${lead.id}`}
                  className="block text-xs"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Title
                </label>
                <input
                  id={`lead-guess-title-${lead.id}`}
                  type="text"
                  value={guessTitle}
                  onChange={(e) => setGuessTitle(e.target.value)}
                  placeholder="Founder / CTO"
                  className="jp-input text-xs"
                />
              </div>
              {!inferredPattern && (
                <div className="sm:col-span-3 space-y-1">
                  <label
                    htmlFor={`lead-guess-pattern-${lead.id}`}
                    className="block text-xs"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Pattern
                  </label>
                  <select
                    id={`lead-guess-pattern-${lead.id}`}
                    value={patternTemplate}
                    onChange={(e) => setPatternTemplate(e.target.value)}
                    className="jp-input text-xs font-mono-data"
                  >
                    {COMMON_PATTERN_CHOICES.map((p) => (
                      <option key={p.template} value={p.template}>
                        {p.description}@{patternDomain}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className={inferredPattern ? 'sm:col-span-5' : 'sm:col-span-2'}>
                <button
                  type="submit"
                  disabled={!guessResult?.email || guessResult.collision}
                  className="w-full min-h-11 sm:min-h-8 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors disabled:opacity-45 hover:bg-[var(--bg-hover)]"
                  style={{
                    borderColor: 'var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                >
                  Add &amp; select
                </button>
              </div>
            </div>

            {guessResult && (
              <div className="font-mono-data text-xs">
                {guessResult.email && !guessResult.collision ? (
                  <span style={{ color: 'var(--warn-fg)' }}>
                    Preview: {guessResult.email} · Guessed pattern · unverified mailbox
                  </span>
                ) : (
                  <span style={{ color: 'var(--danger-fg)' }}>{guessResult.reason}</span>
                )}
              </div>
            )}
          </form>
        )}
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
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                aria-expanded={showGithubProof}
                onClick={() => setShowGithubProof((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                style={{ color: 'var(--accent-text)' }}
              >
                <GitBranch className="w-3 h-3" />
                <span>
                  {showGithubProof
                    ? 'Hide GitHub proof'
                    : cachedGithub
                      ? `GitHub proof (@${cachedGithub.username})`
                      : 'Attach GitHub proof-of-work'}
                </span>
              </button>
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
          </div>

          {showGithubProof && (
            <div
              className="p-2.5 rounded-md border space-y-2"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {!cachedGithub || isEditingGithubUser ? (
                <div className="space-y-1.5">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <input
                      id={`lead-github-user-${lead.id}`}
                      type="text"
                      value={githubUsernameInput}
                      onChange={(e) => {
                        setGithubUsernameInput(e.target.value);
                        if (githubError) setGithubError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleLoadGithubRepos();
                        }
                      }}
                      placeholder="GitHub username"
                      aria-label="GitHub username"
                      className="jp-input text-xs font-mono-data flex-1"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isLoadingGithub || !githubUsernameInput.trim()}
                        onClick={() => void handleLoadGithubRepos()}
                        className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-45"
                        style={{
                          borderColor: 'var(--border-default)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <RefreshCw className={`w-3 h-3 ${isLoadingGithub ? 'animate-spin' : ''}`} />
                        <span>{isLoadingGithub ? 'Loading…' : 'Load repos'}</span>
                      </button>
                      {cachedGithub && (
                        <button
                          type="button"
                          onClick={() => {
                            setGithubUsernameInput(cachedGithub.username);
                            setIsEditingGithubUser(false);
                            setGithubError(null);
                          }}
                          className="text-xs hover:underline px-1"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    1 public GitHub API call, cached locally in your browser. Click a matched repo to insert a clickable proof link.
                  </p>
                  {githubError && (
                    <p role="alert" className="text-xs" style={{ color: 'var(--danger-fg)' }}>
                      {githubError}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>
                      Top matched public repos for{' '}
                      <span className="font-mono-data font-medium" style={{ color: 'var(--text-primary)' }}>
                        @{cachedGithub.username}
                      </span>{' '}
                      (click to insert):
                    </span>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setGithubUsernameInput(cachedGithub.username);
                          setIsEditingGithubUser(true);
                          setGithubError(null);
                        }}
                        className="hover:underline"
                        style={{ color: 'var(--accent-text)' }}
                      >
                        Change
                      </button>
                      <button
                        type="button"
                        onClick={handleClearGithubProfile}
                        className="hover:underline"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  {matchedGithubRepos.length === 0 ? (
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      No public repositories found for @{cachedGithub.username}.
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {matchedGithubRepos.map((repo) => {
                        const snippet = buildRepoProofSnippet(repo);
                        const isInserted = highlight.trim() === snippet;
                        return (
                          <button
                            key={repo.id}
                            type="button"
                            onClick={() => handleHighlightChange(snippet)}
                            title={repo.description || repo.htmlUrl}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-mono-data transition-colors hover:bg-[var(--bg-hover)]"
                            style={{
                              backgroundColor: isInserted ? 'var(--accent-soft)' : 'var(--bg-recessed)',
                              borderColor: isInserted ? 'var(--accent)' : 'var(--border-subtle)',
                              color: isInserted ? 'var(--accent-text)' : 'var(--text-primary)',
                            }}
                          >
                            <span>{repo.name}</span>
                            {repo.language && (
                              <span style={{ color: 'var(--text-muted)' }}>· {repo.language}</span>
                            )}
                            {repo.stars > 0 && (
                              <span style={{ color: 'var(--warn-fg)' }}>· ★{repo.stars}</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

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
  onAddLeads?: (validLeads: StartupLead[]) => void;
  onUpdateLead: (leadId: string, patch: Partial<StartupLead>) => void;
  onDeleteLead: (lead: StartupLead) => void;
  onImportContacts?: (preview: ContactImportPreview) => void;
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

const STALE_BOARD_MS = 24 * 60 * 60 * 1000;

export const StartupLeadsList: React.FC<StartupLeadsListProps> = ({
  leads,
  jobs = [],
  allApplications = [],
  attemptsById,
  attemptsByLeadId,
  candidate,
  senderName,
  onChangeSenderName,
  onAddLeads,
  onUpdateLead,
  onDeleteLead,
  onImportContacts,
  onMarkLeadPitched,
  onLogLeadOpeningApplied,
  onFilterCompanyInFeed,
  onOpenImportPanel,
  onViewInApplications,
}) => {
  const [query, setQuery] = useState('');
  const [sizeFilter, setSizeFilter] = useState<'all' | TeamSizeBucket>('all');
  const [onlyFollowing, setOnlyFollowing] = useState(false);
  const [onlyNewOpenings, setOnlyNewOpenings] = useState(false);
  const [onlyUnpitched, setOnlyUnpitched] = useState(false);
  const [activeRowPanel, setActiveRowPanel] = useState<{
    leadId: string;
    mode: 'follow' | 'draft' | 'details';
  } | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);
  const [batchReport, setBatchReport] = useState<BatchCheckReport | null>(null);
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(() => new Set());
  const [isContactImportOpen, setIsContactImportOpen] = useState(false);
  const [isRadarOpen, setIsRadarOpen] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [quickCompany, setQuickCompany] = useState('');
  const [quickWebsite, setQuickWebsite] = useState('');
  const [quickNiche, setQuickNiche] = useState('');
  const [quickTeamSize, setQuickTeamSize] = useState('');
  const [quickAddError, setQuickAddError] = useState<string | null>(null);
  const cancelBatchRef = useRef(false);
  const autoCheckedRef = useRef(false);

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

  const existingDomains = useMemo(
    () =>
      new Set(
        leads
          .map((l) => normalizeCompanyDomain(l.domain || l.website))
          .filter(Boolean),
      ),
    [leads],
  );

  const followedAtsLeads = useMemo(
    () => leads.filter((l) => l.isFollowing && l.atsProvider && l.atsSlug),
    [leads],
  );

  const totalNewOpenings = useMemo(
    () => leads.reduce((sum, l) => sum + (l.newOpeningCount ?? 0), 0),
    [leads],
  );

  const pitchedLeadCount = useMemo(() => {
    let count = 0;
    for (const lead of leads) {
      const linked =
        (lead.linkedAttemptId ? attemptsById.get(lead.linkedAttemptId) : undefined) ??
        attemptsByLeadId.get(lead.id);
      if (linked && linked.channel === 'cold pitch' && linked.status !== 'saved') {
        count += 1;
      }
    }
    return count;
  }, [attemptsById, attemptsByLeadId, leads]);

  const visibleLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = leads.filter((lead) => {
      if (sizeFilter !== 'all' && getTeamSizeBucket(lead.teamSize) !== sizeFilter) {
        return false;
      }
      if (onlyFollowing && !(lead.isFollowing && lead.atsProvider && lead.atsSlug)) {
        return false;
      }
      if (onlyNewOpenings && (lead.newOpeningCount ?? 0) <= 0) {
        return false;
      }
      if (onlyUnpitched) {
        const linked =
          (lead.linkedAttemptId ? attemptsById.get(lead.linkedAttemptId) : undefined) ??
          attemptsByLeadId.get(lead.id);
        if (linked && linked.channel === 'cold pitch' && linked.status !== 'saved') return false;
      }
      if (q) {
        const hay = `${lead.companyName} ${lead.domain} ${lead.niche ?? ''} ${lead.location ?? ''} ${lead.stage ?? ''} ${lead.teamSize ?? ''} ${lead.note ?? ''} ${lead.contactEmail ?? ''} ${lead.atsProvider ?? ''} ${lead.atsSlug ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Float startups with newly discovered openings to the top
    return [...filtered].sort((a, b) => (b.newOpeningCount ?? 0) - (a.newOpeningCount ?? 0));
  }, [attemptsById, attemptsByLeadId, leads, onlyFollowing, onlyNewOpenings, onlyUnpitched, query, sizeFilter]);

  const runBatchCheck = async (targets: StartupLead[], silentIfNoNew = false) => {
    if (targets.length === 0 || batchProgress) return;
    cancelBatchRef.current = false;
    setBatchReport(null);
    let checked = 0;
    let newOpenings = 0;
    let needsReview = 0;

    for (let i = 0; i < targets.length; i += 1) {
      if (cancelBatchRef.current) break;
      const lead = targets[i];
      if (!lead.atsProvider || !lead.atsSlug) continue;
      setBatchProgress({ current: i + 1, total: targets.length });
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
    if (!silentIfNoNew || newOpenings > 0 || needsReview > 0) {
      setBatchReport({ checked, newOpenings, needsReview });
    }
  };

  // Automatically refresh followed ATS boards that have already been checked once and are > 24h stale
  useEffect(() => {
    if (autoCheckedRef.current) return;
    const now = Date.now();
    const stale = followedAtsLeads.filter(
      (l) => l.lastCheckedAt && now - Date.parse(l.lastCheckedAt) > STALE_BOARD_MS,
    );
    if (stale.length === 0) return;
    autoCheckedRef.current = true;
    void runBatchCheck(stale, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followedAtsLeads.length]);

  const handleQuickAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const created = createManualStartupLead({
      companyName: quickCompany,
      websiteOrDomain: quickWebsite,
      teamSize: quickTeamSize,
      niche: quickNiche,
    });
    if (!created) {
      setQuickAddError('Enter both a company name and a valid website or domain (e.g. linear.app).');
      return;
    }
    onAddLeads?.([created]);
    setQuickCompany('');
    setQuickWebsite('');
    setQuickNiche('');
    setQuickTeamSize('');
    setQuickAddError(null);
    setIsQuickAddOpen(false);
    toast.success(`Added ${created.companyName} (${created.domain})`);
  };

  const handleLoadSampleStartups = () => {
    const samples = createSampleStartupLeads();
    onAddLeads?.(samples);
    toast.success('Loaded 3 sample startups (Linear, Supabase, Modal) — click Check followed to pull live openings');
  };

  const handleSaveRadarStartup = (item: RadarStartup) => {
    if (!onAddLeads) return;
    const lead = radarStartupToLead(item);
    onAddLeads([lead]);
    toast.success(`Saved ${item.companyName} (${lead.domain}) to startup leads`);
  };

  const radarPanelEl = isRadarOpen && onAddLeads && (
    <StartupRadarPanel
      existingDomains={existingDomains}
      onSaveStartup={handleSaveRadarStartup}
      onClose={() => setIsRadarOpen(false)}
    />
  );

  const quickAddFormEl = isQuickAddOpen && onAddLeads && (
    <form
      onSubmit={handleQuickAddSubmit}
      aria-label="Add startup lead"
      className="p-4 rounded-md border space-y-3"
      style={{
        backgroundColor: 'var(--bg-recessed)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
          Add a startup to track
        </span>
        <button
          type="button"
          onClick={() => {
            setIsQuickAddOpen(false);
            setQuickAddError(null);
          }}
          className="text-xs hover:underline"
          style={{ color: 'var(--text-muted)' }}
        >
          Cancel
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="sm:col-span-4 space-y-1">
          <label htmlFor="quick-lead-company" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
            Company name
          </label>
          <input
            id="quick-lead-company"
            type="text"
            required
            value={quickCompany}
            onChange={(e) => {
              setQuickCompany(e.target.value);
              if (quickAddError) setQuickAddError(null);
            }}
            placeholder="e.g. Linear"
            className="jp-input text-xs"
          />
        </div>
        <div className="sm:col-span-4 space-y-1">
          <label htmlFor="quick-lead-domain" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
            Website or domain
          </label>
          <input
            id="quick-lead-domain"
            type="text"
            required
            value={quickWebsite}
            onChange={(e) => {
              setQuickWebsite(e.target.value);
              if (quickAddError) setQuickAddError(null);
            }}
            placeholder="e.g. linear.app"
            className="jp-input text-xs font-mono-data"
          />
        </div>
        <div className="sm:col-span-2 space-y-1">
          <label htmlFor="quick-lead-size" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
            Team size
          </label>
          <input
            id="quick-lead-size"
            type="text"
            value={quickTeamSize}
            onChange={(e) => setQuickTeamSize(e.target.value)}
            placeholder="11-50"
            className="jp-input text-xs font-mono-data"
          />
        </div>
        <div className="sm:col-span-2 space-y-1">
          <label htmlFor="quick-lead-niche" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
            Niche
          </label>
          <input
            id="quick-lead-niche"
            type="text"
            value={quickNiche}
            onChange={(e) => setQuickNiche(e.target.value)}
            placeholder="DevTools"
            className="jp-input text-xs"
          />
        </div>
      </div>
      {quickAddError && (
        <p role="alert" className="text-xs" style={{ color: 'var(--danger-fg)' }}>
          {quickAddError}
        </p>
      )}
      <div className="flex items-center gap-2">
        <TactileButton type="submit" size="sm">
          <Plus className="w-3.5 h-3.5" />
          <span>Save startup</span>
        </TactileButton>
      </div>
    </form>
  );

  // Actionable 3-step workflow rail: highlights the single current incomplete stage & triggers the next action
  const activeStep: 1 | 2 | 3 | 0 =
    leads.length === 0
      ? 1
      : followedAtsLeads.length === 0
        ? 2
        : pitchedLeadCount === 0
          ? 3
          : 0;

  const handleWorkflowStepClick = (step: 1 | 2 | 3) => {
    if (step === 1) {
      if (onAddLeads) {
        setIsQuickAddOpen(true);
      } else {
        onOpenImportPanel();
      }
      return;
    }
    if (leads.length === 0) {
      if (onAddLeads) {
        handleLoadSampleStartups();
      } else {
        onOpenImportPanel();
      }
      return;
    }
    if (step === 2) {
      const target =
        leads.find((l) => !(l.isFollowing && l.atsProvider && l.atsSlug)) ?? leads[0];
      if (target) {
        setActiveRowPanel({ leadId: target.id, mode: 'follow' });
      }
      return;
    }
    const target =
      leads.find((l) => {
        const linked =
          (l.linkedAttemptId ? attemptsById.get(l.linkedAttemptId) : undefined) ??
          attemptsByLeadId.get(l.id);
        return !(linked && linked.channel === 'cold pitch' && linked.status !== 'saved');
      }) ?? leads[0];
    if (target) {
      setActiveRowPanel({ leadId: target.id, mode: 'draft' });
    }
  };

  const workflowStripEl = (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" aria-label="Startup leads workflow">
      {(
        [
          {
            step: 1 as const,
            kicker: 'Step 1 · Companies',
            title: 'Save target startups',
            statusText: `${leads.length} saved`,
            done: leads.length > 0,
            statusColor: leads.length > 0 ? 'var(--ok-fg)' : 'var(--text-muted)',
          },
          {
            step: 2 as const,
            kicker: 'Step 2 · Hiring watch',
            title: 'Follow public ATS boards',
            statusText:
              totalNewOpenings > 0
                ? `${totalNewOpenings} new`
                : `${followedAtsLeads.length} following`,
            done: followedAtsLeads.length > 0,
            statusColor:
              totalNewOpenings > 0
                ? 'var(--ok-fg)'
                : followedAtsLeads.length > 0
                  ? 'var(--text-primary)'
                  : 'var(--text-muted)',
          },
          {
            step: 3 as const,
            kicker: 'Step 3 · Outreach',
            title: 'Send founder inquiry',
            statusText: `${pitchedLeadCount} pitched`,
            done: pitchedLeadCount > 0,
            statusColor: pitchedLeadCount > 0 ? 'var(--ok-fg)' : 'var(--text-muted)',
          },
        ] as const
      ).map((item) => {
        const isCurrent = activeStep === item.step;
        return (
          <button
            key={item.step}
            type="button"
            onClick={() => handleWorkflowStepClick(item.step)}
            className="text-left px-4 py-3.5 sm:px-5 sm:py-4 rounded-lg border transition-colors hover:bg-[var(--bg-hover)] flex flex-col justify-between gap-2 min-h-[76px]"
            style={{
              backgroundColor: isCurrent ? 'var(--accent-soft)' : 'var(--bg-surface)',
              borderColor: isCurrent ? 'var(--accent-border)' : 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span
                className="font-medium"
                style={{ color: isCurrent ? 'var(--accent-text)' : 'var(--text-muted)' }}
              >
                {item.kicker}
              </span>
              <span
                className="font-mono-data shrink-0"
                style={{ color: isCurrent ? 'var(--accent-text)' : item.statusColor }}
              >
                {isCurrent ? 'Next →' : item.statusText}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span
                className="text-sm font-semibold truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {item.title}
              </span>
              {isCurrent && (
                <span className="font-mono-data text-xs shrink-0" style={{ color: 'var(--text-secondary)' }}>
                  {item.statusText}
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );

  if (leads.length === 0) {
    return (
      <div className="space-y-6">
        {workflowStripEl}
        {quickAddFormEl}
        {radarPanelEl}
        <div className="py-8 max-w-xl space-y-4">
          <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Save startups you want to intern at, follow their public Greenhouse, Lever, or Ashby boards for new openings, and draft direct founder inquiries — stored locally in your browser.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {onAddLeads ? (
              <>
                <TactileButton size="md" onClick={handleLoadSampleStartups}>
                  <Sparkles className="w-4 h-4" />
                  <span>Try 3 sample startups</span>
                </TactileButton>
                <button
                  type="button"
                  aria-expanded={isRadarOpen}
                  onClick={() => setIsRadarOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 px-3.5 py-2 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    borderColor: isRadarOpen ? 'var(--accent)' : 'var(--border-default)',
                    color: isRadarOpen ? 'var(--accent-text)' : 'var(--text-primary)',
                  }}
                >
                  <Radar className="w-3.5 h-3.5" />
                  <span>Discover startups</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsQuickAddOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 px-3.5 py-2 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    borderColor: 'var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add a startup</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenImportPanel}
                  className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 px-2.5 py-2 text-xs font-medium hover:underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import file (.csv / .xlsx / .json)</span>
                </button>
              </>
            ) : (
              <TactileButton size="md" onClick={onOpenImportPanel}>
                <Upload className="w-4 h-4" />
                <span>Import file (.csv / .xlsx / .json)</span>
              </TactileButton>
            )}
          </div>
        </div>
      </div>
    );
  }

  const toggleRowPanel = (leadId: string, mode: 'follow' | 'draft' | 'details') => {
    setActiveRowPanel((prev) =>
      prev && prev.leadId === leadId && prev.mode === mode ? null : { leadId, mode },
    );
  };

  const hasActiveFilters = Boolean(
    query.trim() || sizeFilter !== 'all' || onlyFollowing || onlyNewOpenings || onlyUnpitched,
  );

  const selectedVisibleLeads = visibleLeads.filter((l) => selectedLeadIds.has(l.id));
  const exportTargets = selectedVisibleLeads.length > 0 ? selectedVisibleLeads : visibleLeads;
  const allVisibleSelected =
    visibleLeads.length > 0 && selectedVisibleLeads.length === visibleLeads.length;

  const toggleSelectLead = (leadId: string) => {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(leadId)) next.delete(leadId);
      else next.add(leadId);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const lead of visibleLeads) next.delete(lead.id);
      } else {
        for (const lead of visibleLeads) next.add(lead.id);
      }
      return next;
    });
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportLeads = (format: 'xlsx' | 'csv') => {
    if (exportTargets.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'xlsx') {
      triggerDownload(
        exportLeadsToXlsxBlob(exportTargets),
        `jobpilot-startup-leads-${stamp}.xlsx`,
      );
      toast.success(
        `Exported ${exportTargets.length} startup ${exportTargets.length === 1 ? 'lead' : 'leads'} to Excel (.xlsx)`,
      );
    } else {
      triggerDownload(
        exportLeadsToCsvBlob(exportTargets),
        `jobpilot-startup-leads-${stamp}.csv`,
      );
      toast.success(
        `Exported ${exportTargets.length} startup ${exportTargets.length === 1 ? 'lead' : 'leads'} to CSV`,
      );
    }
  };

  const handleExportWatchList = () => {
    if (followedAtsLeads.length === 0) {
      toast('Follow at least one Greenhouse, Lever, or Ashby board first to export a daily alert list.');
      return;
    }
    triggerDownload(exportWatchListJsonBlob(followedAtsLeads), 'watched-startups.json');
    toast.success(
      `Exported ${followedAtsLeads.length} followed boards to watched-startups.json (drop into scripts/ for daily GitHub Action alerts)`,
    );
  };

  return (
    <div className="space-y-4">
      {workflowStripEl}
      {quickAddFormEl}

      {/* Intentional 2-Row Controls (matching Jobs screen): Row 1 Search + Actions, Row 2 Quiet Filters */}
      <div className="space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 sm:max-w-xs">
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

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {followedAtsLeads.length > 0 && (
              batchProgress ? (
                <button
                  type="button"
                  onClick={() => {
                    cancelBatchRef.current = true;
                  }}
                  className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-2.5 py-1.5 rounded-md border text-xs font-medium"
                  style={{
                    borderColor: 'var(--warn-border)',
                    color: 'var(--warn-fg)',
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    Checking {batchProgress.current}/{batchProgress.total} · Stop
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void runBatchCheck(followedAtsLeads)}
                  className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] whitespace-nowrap"
                  style={{
                    borderColor: 'var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Check followed ({followedAtsLeads.length})</span>
                </button>
              )
            )}

            {onAddLeads && (
              <>
                <button
                  type="button"
                  aria-expanded={isRadarOpen}
                  onClick={() => setIsRadarOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] whitespace-nowrap"
                  style={{
                    borderColor: isRadarOpen ? 'var(--accent)' : 'var(--border-default)',
                    color: isRadarOpen ? 'var(--accent-text)' : 'var(--text-primary)',
                  }}
                >
                  <Radar className="w-3.5 h-3.5" />
                  <span>Discover startups</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsQuickAddOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] whitespace-nowrap"
                  style={{
                    borderColor: isQuickAddOpen ? 'var(--accent)' : 'var(--border-default)',
                    color: isQuickAddOpen ? 'var(--accent-text)' : 'var(--text-primary)',
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add startup</span>
                </button>
              </>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] whitespace-nowrap"
                  style={{
                    borderColor: 'var(--border-default)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>
                    {selectedVisibleLeads.length > 0
                      ? `Contacts & export (${selectedVisibleLeads.length})`
                      : 'Contacts & export'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 opacity-75" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                {onImportContacts && (
                  <DropdownMenuItem onSelect={() => setIsContactImportOpen(true)}>
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span>Import contacts (.xlsx / .csv)</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={onOpenImportPanel}>
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>Import startups (.csv / .xlsx / .json)</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => handleExportLeads('xlsx')}>
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {selectedVisibleLeads.length > 0
                      ? `Export selected (${selectedVisibleLeads.length}) .xlsx`
                      : 'Export leads (.xlsx)'}
                  </span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => handleExportLeads('csv')}>
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {selectedVisibleLeads.length > 0
                      ? `Export selected (${selectedVisibleLeads.length}) .csv`
                      : 'Export leads (.csv)'}
                  </span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={handleExportWatchList}>
                  <Bell className="w-3.5 h-3.5 shrink-0" />
                  <span>Export daily alert list (.json)</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Filter by team size"
            value={sizeFilter}
            onChange={(e) => setSizeFilter(e.target.value as 'all' | TeamSizeBucket)}
            className="jp-input w-auto min-h-11 sm:min-h-8 py-1.5 px-2.5 text-xs shrink-0"
          >
            {TEAM_SIZE_FILTERS.map((bucket) => (
              <option key={bucket.id} value={bucket.id}>
                {bucket.label}
              </option>
            ))}
          </select>

          {totalNewOpenings > 0 && (
            <button
              type="button"
              aria-pressed={onlyNewOpenings}
              onClick={() => setOnlyNewOpenings((v) => !v)}
              className="min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              style={{
                backgroundColor: onlyNewOpenings ? 'var(--ok-bg)' : 'transparent',
                borderColor: onlyNewOpenings ? 'var(--ok-border)' : 'var(--border-subtle)',
                color: 'var(--ok-fg)',
              }}
            >
              New openings ({totalNewOpenings})
            </button>
          )}

          <button
            type="button"
            aria-pressed={onlyFollowing}
            onClick={() => setOnlyFollowing((v) => !v)}
            className="min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md border text-xs transition-colors whitespace-nowrap shrink-0"
            style={{
              backgroundColor: onlyFollowing ? 'var(--accent-soft)' : 'transparent',
              borderColor: onlyFollowing ? 'var(--accent-border)' : 'var(--border-subtle)',
              color: onlyFollowing ? 'var(--accent-text)' : 'var(--text-secondary)',
              fontWeight: onlyFollowing ? 600 : 400,
            }}
          >
            Following ({followedAtsLeads.length})
          </button>

          <button
            type="button"
            aria-pressed={onlyUnpitched}
            onClick={() => setOnlyUnpitched((v) => !v)}
            className="min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md border text-xs transition-colors whitespace-nowrap shrink-0"
            style={{
              backgroundColor: onlyUnpitched ? 'var(--bg-recessed)' : 'transparent',
              borderColor: onlyUnpitched ? 'var(--border-strong)' : 'var(--border-subtle)',
              color: onlyUnpitched ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontWeight: onlyUnpitched ? 600 : 400,
            }}
          >
            Not pitched
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSizeFilter('all');
                setOnlyFollowing(false);
                setOnlyNewOpenings(false);
                setOnlyUnpitched(false);
              }}
              className="text-xs font-medium hover:underline px-1.5"
              style={{ color: 'var(--accent-text)' }}
            >
              Clear filters
            </button>
          )}
        </div>

        {selectedVisibleLeads.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>
              {selectedVisibleLeads.length}{' '}
              {selectedVisibleLeads.length === 1 ? 'startup' : 'startups'} selected
            </span>
            <button
              type="button"
              onClick={() => handleExportLeads('xlsx')}
              className="font-medium hover:underline"
              style={{ color: 'var(--accent-text)' }}
            >
              Export selected (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => setSelectedLeadIds(new Set())}
              className="hover:underline"
            >
              Clear selection
            </button>
          </div>
        )}

        {radarPanelEl}

        {isContactImportOpen && onImportContacts && (
          <StartupContactsImportPanel
            existingLeads={leads}
            onApplyContacts={(preview) => {
              onImportContacts(preview);
              toast.success(
                `Imported ${preview.totalNewContacts + preview.totalUpdatedContacts} ranked contacts across ${preview.matchedLeads.length} ${preview.matchedLeads.length === 1 ? 'lead' : 'leads'}`,
              );
            }}
            onClose={() => setIsContactImportOpen(false)}
          />
        )}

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
                setOnlyNewOpenings(false);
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
            className="hidden md:grid md:grid-cols-[auto_minmax(0,1.9fr)_minmax(0,1.65fr)_minmax(0,1.05fr)_auto] gap-5 py-2.5 text-xs font-medium border-b items-center"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            <input
              type="checkbox"
              checked={allVisibleSelected}
              onChange={toggleSelectAllVisible}
              aria-label="Select all visible startup leads"
              className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
            />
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
              const isSelected = selectedLeadIds.has(lead.id);
              const sortedLeadContacts = lead.contacts ? sortRankedContacts(lead.contacts) : [];
              const topContact = sortedLeadContacts[0] ?? null;

              return (
                <li key={lead.id} style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="py-4 sm:py-4.5 grid grid-cols-1 md:grid-cols-[auto_minmax(0,1.9fr)_minmax(0,1.65fr)_minmax(0,1.05fr)_auto] gap-3 md:gap-5 md:items-center">
                    <div className="hidden md:flex items-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectLead(lead.id)}
                        aria-label={`Select ${lead.companyName}`}
                        className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                      />
                    </div>

                    {/* Column 1: Company + domain + provenance */}
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectLead(lead.id)}
                          aria-label={`Select ${lead.companyName} for export`}
                          className="md:hidden h-4 w-4 rounded accent-[var(--accent)] shrink-0"
                        />
                        <span
                          className="text-[15px] font-semibold truncate"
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
                        {topContact ? (
                          <span
                            style={{
                              color:
                                topContact.source === 'verified'
                                  ? 'var(--ok-fg)'
                                  : topContact.source === 'guessed'
                                    ? 'var(--warn-fg)'
                                    : 'var(--text-secondary)',
                            }}
                          >
                            <span className="font-mono-data">{sortedLeadContacts.length}</span>{' '}
                            {sortedLeadContacts.length === 1 ? 'contact' : 'contacts'} ·{' '}
                            {formatContactTierLabel(topContact.tier)}{' '}
                            {topContact.source === 'verified'
                              ? 'verified'
                              : topContact.source === 'guessed'
                                ? '(guessed)'
                                : ''}
                          </span>
                        ) : (
                          lead.contactEmail && (
                            <span className="font-mono-data truncate">{lead.contactEmail}</span>
                          )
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

                    {/* Column 2: Niche, team size, stage & ATS board status */}
                    <div className="min-w-0 space-y-0.5 text-xs">
                      <div className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {[lead.niche, lead.teamSize ? `${lead.teamSize} people` : null, lead.stage]
                          .filter(Boolean)
                          .join(' · ') || 'Company lead'}
                      </div>
                      {(lead.location || lead.funding) && (
                        <div className="truncate" style={{ color: 'var(--text-muted)' }}>
                          {[lead.location, lead.funding].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      {lead.isFollowing && lead.atsProvider && lead.atsSlug ? (
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                            {formatAtsProviderLabel(lead.atsProvider)}
                          </span>
                          <span style={{ color: 'var(--text-muted)' }}>·</span>
                          <span className="font-mono-data" style={{ color: 'var(--text-secondary)' }}>
                            {openingCount} eng{internshipCount > 0 ? ` (${internshipCount} intern)` : ''}
                          </span>
                          {newCount > 0 && (
                            <span className="font-mono-data font-semibold" style={{ color: 'var(--ok-fg)' }}>
                              · {newCount} new
                            </span>
                          )}
                        </div>
                      ) : localFeedMatch.totalRoles > 0 ? (
                        <div style={{ color: 'var(--accent-text)' }}>
                          <span className="font-mono-data">{localFeedMatch.totalRoles}</span> in live feed
                          {localFeedMatch.internshipRoles > 0
                            ? ` (${localFeedMatch.internshipRoles} intern)`
                            : ''}
                        </div>
                      ) : lead.careersUrl ? (
                        <div style={{ color: 'var(--text-muted)' }}>
                          Careers link saved · manual check only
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
                            : lead.careersUrl
                              ? 'Careers link'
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
                      className="pb-5 pt-4 pl-4 sm:pl-6 pr-3 sm:pr-4 border-t space-y-3"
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
