import React, { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type {
  ApplicationRecord,
  CandidateResume,
  StartupLead,
} from '../types';
import {
  previewStartupLeadImport,
  type StartupLeadImportPreview,
} from '../lib/startupLeadStore';
import { buildInternshipInquirySequence } from '../lib/pitchBuilder';
import { isFollowUpDue } from '../lib/trackerRules';
import { OutreachDraftComposer } from './PitchComposer';
import { TactileButton } from './ui';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Mail,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

const DEFAULT_TARGET_ROLE = 'Software Engineering Intern';

function formatShortDate(ymd: string): string {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return ymd;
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
            <code className="font-mono-data">team_size</code>, <code className="font-mono-data">niche</code>). Deduplicates by normalized domain so repeat imports keep your edits, notes, and outreach history.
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
                    {dup.reason === 'existing' ? 'already saved' : 'duplicate domain in file'}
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

export interface StartupLeadsListProps {
  leads: StartupLead[];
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
  onOpenImportPanel: () => void;
  onViewInApplications: (companyName: string) => void;
}

export const StartupLeadsList: React.FC<StartupLeadsListProps> = ({
  leads,
  attemptsById,
  attemptsByLeadId,
  candidate,
  senderName,
  onChangeSenderName,
  onUpdateLead,
  onDeleteLead,
  onMarkLeadPitched,
  onOpenImportPanel,
  onViewInApplications,
}) => {
  const [query, setQuery] = useState('');
  const [draftingLeadId, setDraftingLeadId] = useState<string | null>(null);
  const [expandedLeadId, setExpandedLeadId] = useState<string | null>(null);

  const visibleLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter((l) => {
      const hay = `${l.companyName} ${l.domain} ${l.niche ?? ''} ${l.teamSize ?? ''} ${l.note ?? ''} ${l.contactEmail ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [leads, query]);

  if (leads.length === 0) {
    return (
      <div className="py-12 max-w-md space-y-4">
        <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Import a CSV or JSON startup export to review companies locally and draft manual internship inquiries without adding them to the public jobs feed.
        </p>
        <TactileButton size="md" onClick={onOpenImportPanel}>
          <Upload className="w-4 h-4" />
          <span>Import startup leads</span>
        </TactileButton>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Stored locally in this browser only — kept separate from live job feeds and resume match scores.
        </p>
        <div className="relative w-full sm:w-64 shrink-0">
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
            className="jp-input pl-8 py-1.5 text-xs"
          />
        </div>
      </div>

      {visibleLeads.length === 0 ? (
        <div className="py-10 text-center space-y-2">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            No startup leads match &ldquo;{query}&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => setQuery('')}
            className="text-xs font-medium hover:underline"
            style={{ color: 'var(--accent-text)' }}
          >
            Clear filter
          </button>
        </div>
      ) : (
        <div className="border-t border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <div
            className="hidden md:grid md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_auto] gap-4 py-2.5 text-xs font-mono-data uppercase tracking-wider border-b"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            <div>Startup</div>
            <div>Details</div>
            <div>Outreach</div>
            <div className="text-right">Action</div>
          </div>

          <ul className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {visibleLeads.map((lead) => {
              const linkedAttempt =
                (lead.linkedAttemptId ? attemptsById.get(lead.linkedAttemptId) : undefined) ??
                attemptsByLeadId.get(lead.id);
              const isConfirmedSent = Boolean(
                linkedAttempt && linkedAttempt.status !== 'saved',
              );
              const followUpDue = linkedAttempt ? isFollowUpDue(linkedAttempt) : false;
              const isDrafting = draftingLeadId === lead.id;
              const isExpanded = expandedLeadId === lead.id;

              return (
                <li key={lead.id} style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="py-3.5 grid grid-cols-1 md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_auto] gap-3 md:gap-4 md:items-center">
                    {/* Column 1: Company + domain + links */}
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

                    {/* Column 2: Niche & team size */}
                    <div className="min-w-0 space-y-0.5 text-xs">
                      <div className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {lead.niche || 'Startup lead'}
                      </div>
                      <div className="font-mono-data" style={{ color: 'var(--text-muted)' }}>
                        {lead.teamSize ? `Team: ${lead.teamSize}` : 'No posted role required'}
                      </div>
                    </div>

                    {/* Column 3: Outreach status */}
                    <div className="min-w-0 space-y-0.5 text-xs">
                      {isConfirmedSent && linkedAttempt ? (
                        <>
                          <div className="font-medium" style={{ color: 'var(--ok-fg)' }}>
                            Pitch sent · {formatShortDate(linkedAttempt.appliedOn)}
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

                    {/* Column 4: Draft internship inquiry + expand */}
                    <div className="flex items-center gap-2 md:justify-end">
                      <button
                        type="button"
                        aria-expanded={isDrafting}
                        onClick={() => {
                          setDraftingLeadId(isDrafting ? null : lead.id);
                          if (!isDrafting) setExpandedLeadId(null);
                        }}
                        className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          borderColor: isDrafting ? 'var(--accent)' : 'var(--border-default)',
                          color: isDrafting ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <Mail className="w-3.5 h-3.5 shrink-0" />
                        <span>{isDrafting ? 'Hide draft' : 'Draft internship inquiry'}</span>
                      </button>

                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-label={
                          isExpanded
                            ? `Collapse details for ${lead.companyName}`
                            : `Edit notes and details for ${lead.companyName}`
                        }
                        onClick={() => {
                          setExpandedLeadId(isExpanded ? null : lead.id);
                          if (!isExpanded) setDraftingLeadId(null);
                        }}
                        className="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 inline-flex items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isDrafting && (
                    <LeadInquiryComposerRow
                      lead={lead}
                      candidate={candidate}
                      senderName={senderName}
                      onChangeSenderName={onChangeSenderName}
                      hasConfirmedPitch={isConfirmedSent}
                      onUpdateLead={onUpdateLead}
                      onMarkLeadPitched={onMarkLeadPitched}
                      onClose={() => setDraftingLeadId(null)}
                    />
                  )}

                  {isExpanded && (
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
                          {lead.wellfoundCompanyId ? ` · Wellfound #${lead.wellfoundCompanyId}` : ''}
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
