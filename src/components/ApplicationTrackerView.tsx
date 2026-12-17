import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type {
  ApplicationChannel,
  ApplicationKind,
  ApplicationRecord,
  ApplicationStatus,
  ApplicationStore,
  CandidateResume,
  JobMatchResult,
  RealJob,
  ReplyAttribution,
  StartupLead,
  StartupLeadOpening,
  TrackerPrefill,
} from '../types';
import {
  APPLICATION_STORE_VERSION,
  createAttemptId,
  getRecordConfirmation,
  getTodayDateString,
  inferApplicationKind,
  mapApplicationStatusToSavedStatus,
} from '../lib/applicationStore';
import {
  exportPortableSnapshot,
  previewPortableMerge,
  validatePortableSnapshot,
  type PortableMergePreview,
} from '../lib/portableState';
import {
  SUGGESTED_FOLLOW_UP_DAYS,
  SUGGESTED_GHOSTED_DAYS,
  addDaysToDateString,
  getDaysSinceDate,
  getSuggestedFollowUpDate,
  isFollowUpDue,
  isPossiblyGhosted,
  isResponseStatus,
} from '../lib/trackerRules';
import {
  buildManualFollowUpDraft,
  buildOutreachSequence,
  resolveEffectiveSenderName,
} from '../lib/pitchBuilder';
import {
  StartupLeadsImportPanel,
  StartupLeadsList,
} from './StartupLeadsSection';
import { InterviewCalendarSection } from './InterviewCalendarSection';
import type { ScheduledInterview } from '../lib/interviewScheduleStore';
import type { ContactImportPreview } from '../lib/startupLeadContacts';
import { TactileButton, Tooltip, TooltipContent, TooltipTrigger } from './ui';
import { ArrowLeftRight, Check, ChevronDown, ChevronUp, Download, ExternalLink, HelpCircle, Plus, Search, Upload, X } from 'lucide-react';

interface ApplicationTrackerViewProps {
  items: ApplicationRecord[];
  store?: ApplicationStore;
  jobs?: RealJob[];
  startupLeads?: StartupLead[];
  onImportStartupLeads?: (validLeads: StartupLead[]) => void;
  onImportStartupLeadContacts?: (preview: ContactImportPreview) => void;
  onUpdateStartupLead?: (leadId: string, patch: Partial<StartupLead>) => void;
  onDeleteStartupLead?: (lead: StartupLead) => void;
  onMarkLeadPitched?: (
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
  matchById: Map<string, JobMatchResult>;
  candidate?: CandidateResume | null;
  senderName?: string;
  onChangeSenderName?: (nextName: string) => void;
  prefill: TrackerPrefill | null;
  onClearPrefill: () => void;
  onChangeItems: (updater: (items: ApplicationRecord[]) => ApplicationRecord[]) => void;
  onReplaceStore?: (next: ApplicationStore) => void;
  onInspectMatch: (match: JobMatchResult, initialView?: 'post' | 'pitch' | 'bullets') => void;
  onOpenTailorForJob?: (jobId: string) => void;
  onOpenPrepForJob?: (jobId: string) => void;
  scheduleEvents?: ScheduledInterview[];
  onChangeScheduleEvents?: (updater: (prev: ScheduledInterview[]) => ScheduledInterview[]) => void;
}

type StatusGroup = 'all' | 'active' | 'applied' | 'progress' | 'offer' | 'closed';

const STATUS_OPTIONS: { value: ApplicationStatus; label: string }[] = [
  { value: 'saved', label: 'Saved' },
  { value: 'applied', label: 'Applied' },
  { value: 'oa_pending', label: 'OA pending' },
  { value: 'oa_cleared', label: 'OA cleared' },
  { value: 'interview_pending', label: 'Interview pending' },
  { value: 'interviewed', label: 'Interviewed' },
  { value: 'offer', label: 'Offer' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'withdrawn', label: 'Withdrawn' },
];

const CHANNEL_OPTIONS: { value: ApplicationChannel; label: string }[] = [
  { value: 'portal', label: 'Portal' },
  { value: 'cold pitch', label: 'Cold pitch' },
  { value: 'referral', label: 'Referral' },
  { value: 'campus', label: 'Campus' },
];

const STATUS_GROUP_TABS: { id: StatusGroup; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'applied', label: 'Applied' },
  { id: 'progress', label: 'OA & interviews' },
  { id: 'offer', label: 'Offers' },
  { id: 'closed', label: 'Closed' },
];

function matchesStatusGroup(status: ApplicationStatus, group: StatusGroup): boolean {
  switch (group) {
    case 'all':
      return true;
    case 'active':
      return status !== 'rejected' && status !== 'withdrawn';
    case 'applied':
      return status === 'saved' || status === 'applied';
    case 'progress':
      return (
        status === 'oa_pending' ||
        status === 'oa_cleared' ||
        status === 'interview_pending' ||
        status === 'interviewed'
      );
    case 'offer':
      return status === 'offer';
    case 'closed':
      return status === 'rejected' || status === 'withdrawn';
  }
}

function formatShortDate(ymd: string): string {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return ymd;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatChannelLabel(channel: ApplicationChannel): string {
  switch (channel) {
    case 'cold pitch':
      return 'Cold pitch';
    case 'portal':
      return 'Portal';
    case 'referral':
      return 'Referral';
    case 'campus':
      return 'Campus';
  }
}

interface NonEmptyRowInputProps {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  onCommit: (nextTrimmed: string) => void;
}

const NonEmptyRowInput: React.FC<NonEmptyRowInputProps> = ({
  id,
  label,
  value,
  placeholder,
  onCommit,
}) => {
  const [draft, setDraft] = useState(value);
  const [hint, setHint] = useState<string | null>(null);

  return (
    <div className="space-y-1">
      <label
        htmlFor={id}
        className="block text-[11px]"
        style={{ color: 'var(--text-muted)' }}
      >
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={draft}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          if (next.trim()) {
            if (hint) setHint(null);
            onCommit(next);
          }
        }}
        onBlur={() => {
          const trimmed = draft.trim();
          if (!trimmed) {
            setDraft(value);
            setHint(`${label} cannot be blank — kept previous value.`);
            return;
          }
          setDraft(trimmed);
          setHint(null);
          if (trimmed !== value) {
            onCommit(trimmed);
          }
        }}
        placeholder={placeholder}
        className="jp-input py-1.5 text-xs"
      />
      {hint && (
        <p className="text-[11px]" style={{ color: 'var(--warn-fg)' }}>
          {hint}
        </p>
      )}
    </div>
  );
};

export const ApplicationTrackerView: React.FC<ApplicationTrackerViewProps> = ({
  items,
  store,
  jobs = [],
  startupLeads = [],
  onImportStartupLeads,
  onImportStartupLeadContacts,
  onUpdateStartupLead,
  onDeleteStartupLead,
  onMarkLeadPitched,
  onLogLeadOpeningApplied,
  onFilterCompanyInFeed,
  matchById,
  candidate = null,
  senderName = '',
  onChangeSenderName,
  prefill,
  onClearPrefill,
  onChangeItems,
  onReplaceStore,
  onInspectMatch,
  onOpenTailorForJob,
  onOpenPrepForJob,
  scheduleEvents = [],
  onChangeScheduleEvents,
}) => {
  const [isAddOpen, setIsAddOpen] = useState(Boolean(prefill));
  const [showMoreFields, setShowMoreFields] = useState(Boolean(prefill));
  const [company, setCompany] = useState(prefill?.company ?? '');
  const [role, setRole] = useState(prefill?.role ?? '');
  const [channel, setChannel] = useState<ApplicationChannel>(prefill?.channel ?? 'portal');
  const [kind, setKind] = useState<ApplicationKind>(prefill?.kind ?? 'job');
  const [kindManuallyChosen, setKindManuallyChosen] = useState(Boolean(prefill));
  const [appliedOn, setAppliedOn] = useState(getTodayDateString());
  const [status, setStatus] = useState<ApplicationStatus>('applied');
  const [link, setLink] = useState(prefill?.link ?? '');
  const [sourceJobId, setSourceJobId] = useState<string | undefined>(prefill?.sourceJobId);
  const [nextFollowUpOn, setNextFollowUpOn] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [statusGroup, setStatusGroup] = useState<StatusGroup>('all');
  const [onlyNeedsFollowUp, setOnlyNeedsFollowUp] = useState(false);
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pendingFollowUp, setPendingFollowUp] = useState<{
    record: ApplicationRecord;
    match?: JobMatchResult | null;
    displayCompany: string;
    displayRole: string;
    customDraft?: { subject: string; body: string };
  } | null>(null);
  const [previewFollowUp, setPreviewFollowUp] = useState<{
    record: ApplicationRecord;
    match?: JobMatchResult | null;
    displayCompany: string;
    displayRole: string;
    subject: string;
    body: string;
  } | null>(null);
  const [followUpNameInput, setFollowUpNameInput] = useState('');
  const [lastSavedRowId, setLastSavedRowId] = useState<string | null>(null);
  const [isJsonPanelOpen, setIsJsonPanelOpen] = useState(false);
  const [isLeadImportOpen, setIsLeadImportOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<'applications' | 'leads' | 'schedule'>('applications');
  const [jsonImportErrors, setJsonImportErrors] = useState<string[]>([]);
  const [jsonImportFileName, setJsonImportFileName] = useState<string>('');
  const [jsonMergePreview, setJsonMergePreview] = useState<PortableMergePreview | null>(null);
  const [filterScrollFade, setFilterScrollFade] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const searchInputRef = useRef<HTMLInputElement>(null);
  const companyInputRef = useRef<HTMLInputElement>(null);
  const followUpNameInputRef = useRef<HTMLInputElement>(null);
  const pendingFollowUpRef = useRef<HTMLFormElement>(null);
  const previewPanelRef = useRef<HTMLDivElement>(null);
  const previewSubjectRef = useRef<HTMLInputElement>(null);
  const filterScrollRef = useRef<HTMLDivElement>(null);
  const jsonFileInputRef = useRef<HTMLInputElement>(null);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const previewRecordId = previewFollowUp?.record.id ?? null;
  const pendingRecordId = pendingFollowUp?.record.id ?? null;

  // Scroll inline follow-up preview into view and move focus to subject input
  useEffect(() => {
    if (!previewRecordId) return;
    const frame = window.requestAnimationFrame(() => {
      previewPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      previewSubjectRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [previewRecordId]);

  // Scroll inline sign-off name guardrail into view and focus input
  useEffect(() => {
    if (!pendingRecordId) return;
    const frame = window.requestAnimationFrame(() => {
      pendingFollowUpRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      followUpNameInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingRecordId]);

  // Track horizontal overflow fade cues on the mobile status filter strip
  useEffect(() => {
    const el = filterScrollRef.current;
    if (!el) return;
    const updateFade = () => {
      const left = el.scrollLeft > 4;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setFilterScrollFade((prev) =>
        prev.left === left && prev.right === right ? prev : { left, right },
      );
    };
    updateFade();
    el.addEventListener('scroll', updateFade, { passive: true });
    window.addEventListener('resize', updateFade, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateFade) : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener('scroll', updateFade);
      window.removeEventListener('resize', updateFade);
      ro?.disconnect();
    };
  }, [items.length]);

  // Focus company input when add form opens
  useEffect(() => {
    if (isAddOpen) {
      window.requestAnimationFrame(() => {
        companyInputRef.current?.focus();
      });
    }
  }, [isAddOpen]);

  // Global keyboard shortcuts: "/" focuses search, Escape closes form/drawer/search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === '/' && !isField && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (searchInputRef.current) {
          e.preventDefault();
          searchInputRef.current.focus();
          searchInputRef.current.select();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (document.activeElement === searchInputRef.current) {
          if (query) {
            setQuery('');
          } else {
            searchInputRef.current?.blur();
          }
          return;
        }
        if (isJsonPanelOpen) {
          setIsJsonPanelOpen(false);
          setJsonImportErrors([]);
          setJsonMergePreview(null);
          return;
        }
        if (isAddOpen) {
          setIsAddOpen(false);
          onClearPrefill();
          return;
        }
        if (pendingFollowUp) {
          setPendingFollowUp(null);
          return;
        }
        if (previewFollowUp) {
          setPreviewFollowUp(null);
          return;
        }
        if (expandedId) {
          setExpandedId(null);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expandedId, isAddOpen, isJsonPanelOpen, onClearPrefill, pendingFollowUp, previewFollowUp, query]);

  const resetForm = () => {
    setCompany('');
    setRole('');
    setChannel('portal');
    setKind('job');
    setKindManuallyChosen(false);
    setAppliedOn(getTodayDateString());
    setStatus('applied');
    setLink('');
    setSourceJobId(undefined);
    setNextFollowUpOn('');
    setNote('');
    setFormError(null);
    setShowMoreFields(false);
    onClearPrefill();
  };

  const openBlankAddForm = () => {
    resetForm();
    setActiveSection('applications');
    setIsAddOpen(true);
  };

  const markRowSaved = (id: string) => {
    setLastSavedRowId(id);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setLastSavedRowId((prev) => (prev === id ? null : prev));
    }, 1800);
  };

  const handleUpdateApplication = (
    id: string,
    patch: Partial<ApplicationRecord>,
    opts?: { silent?: boolean },
  ) => {
    onChangeItems((prev) =>
      prev.map((e) => {
        if (e.id !== id) return e;
        const nextChannel = patch.channel ?? e.channel;
        const nextStatus = patch.status ?? e.status;
        return {
          ...e,
          ...patch,
          legacyChannel:
            patch.channel !== undefined
              ? nextChannel === 'cold pitch'
                ? 'cold_pitch'
                : 'portal'
              : e.legacyChannel,
          legacyStatus:
            patch.status !== undefined
              ? mapApplicationStatusToSavedStatus(nextStatus, nextChannel)
              : e.legacyStatus,
        };
      }),
    );
    if (!opts?.silent) {
      markRowSaved(id);
    }
  };

  const handleClearableFieldUpdate = <K extends 'nextFollowUpOn' | 'responseOn' | 'link' | 'note'>(
    record: ApplicationRecord,
    field: K,
    nextValue: string | undefined,
    fieldLabel: string,
  ) => {
    const prevValue = record[field];
    handleUpdateApplication(record.id, { [field]: nextValue } as Partial<ApplicationRecord>);
    if (prevValue && !nextValue) {
      toast(`Cleared ${fieldLabel}`, {
        action: {
          label: 'Undo',
          onClick: () =>
            handleUpdateApplication(record.id, { [field]: prevValue } as Partial<ApplicationRecord>),
        },
      });
    }
  };

  const handleUpdateStatus = (id: string, nextStatus: ApplicationStatus) => {
    const today = getTodayDateString();
    const nowIso = new Date().toISOString();
    onChangeItems((prev) =>
      prev.map((e) => {
        if (e.id !== id) return e;
        const gotResponse = isResponseStatus(nextStatus);
        return {
          ...e,
          status: nextStatus,
          statusChangedOn: today,
          confirmation: 'confirmed',
          updatedAt: nowIso,
          responseOn: gotResponse ? (e.responseOn ?? today) : e.responseOn,
          repliedAt: gotResponse ? (e.repliedAt ?? nowIso) : e.repliedAt,
          sentAt: nextStatus !== 'saved' ? (e.sentAt ?? nowIso) : e.sentAt,
          legacyStatus: mapApplicationStatusToSavedStatus(nextStatus, e.channel),
        };
      }),
    );
  };

  const handleConfirmLegacyRecord = (record: ApplicationRecord, label: string) => {
    handleUpdateApplication(record.id, { confirmation: 'confirmed' }, { silent: true });
    toast.success(`Confirmed ${label} in channel counts`, {
      action: {
        label: 'Undo',
        onClick: () =>
          handleUpdateApplication(record.id, { confirmation: 'unconfirmed' }, { silent: true }),
      },
    });
  };

  const handleRemoveApplication = (id: string) => {
    const idx = items.findIndex((e) => e.id === id);
    const target = idx >= 0 ? items[idx] : undefined;
    onChangeItems((prev) => prev.filter((e) => e.id !== id));
    toast(target?.company ? `Removed ${target.company}` : 'Removed application', {
      action: target
        ? {
            label: 'Undo',
            onClick: () => {
              onChangeItems((prev) => {
                if (prev.some((e) => e.id === target.id)) return prev;
                const copy = [...prev];
                copy.splice(Math.min(idx, copy.length), 0, target);
                return copy;
              });
            },
          }
        : undefined,
    });
  };

  const buildDraftForRecord = (
    record: ApplicationRecord,
    match: JobMatchResult | null | undefined,
    displayCompany: string,
    displayRole: string,
    explicitName?: string,
  ): { subject: string; body: string } => {
    const resolvedName = resolveEffectiveSenderName(candidate, explicitName ?? senderName);
    if (match) {
      const seq = buildOutreachSequence(match, candidate, resolvedName);
      const touchIdx = (record.followUpCount ?? 0) === 0 ? 1 : 2;
      const touch = seq[touchIdx] ?? seq[1];
      return { subject: touch.subject, body: touch.body };
    }
    return buildManualFollowUpDraft(
      {
        company: displayCompany,
        role: displayRole,
        followUpCount: record.followUpCount,
      },
      candidate,
      resolvedName,
    );
  };

  const handleOpenFollowUpPreview = (
    record: ApplicationRecord,
    match: JobMatchResult | null | undefined,
    displayCompany: string,
    displayRole: string,
  ) => {
    if (previewFollowUp?.record.id === record.id) {
      setPreviewFollowUp(null);
      return;
    }
    const draft = buildDraftForRecord(record, match, displayCompany, displayRole);
    setPendingFollowUp(null);
    setPreviewFollowUp({
      record,
      match,
      displayCompany,
      displayRole,
      subject: draft.subject,
      body: draft.body,
    });
  };

  const handleCopyFollowUp = async (
    record: ApplicationRecord,
    match: JobMatchResult | null | undefined,
    displayCompany: string,
    displayRole: string,
    explicitName?: string,
    customDraft?: { subject: string; body: string },
  ) => {
    const resolvedName = resolveEffectiveSenderName(candidate, explicitName ?? senderName);
    const touch = customDraft
      ? {
          subject: customDraft.subject,
          body: resolvedName
            ? customDraft.body.replace(/\[Your name\]/g, resolvedName)
            : customDraft.body,
        }
      : buildDraftForRecord(record, match, displayCompany, displayRole, explicitName);

    if (touch.body.includes('[Your name]')) {
      setPendingFollowUp({ record, match, displayCompany, displayRole, customDraft });
      setFollowUpNameInput('');
      toast.warning('Enter your name to replace [Your name] before copying.');
      window.requestAnimationFrame(() => {
        followUpNameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        followUpNameInputRef.current?.focus();
      });
      return;
    }

    try {
      await navigator.clipboard.writeText(`Subject: ${touch.subject}\n\n${touch.body}`);
      const prevCount = record.followUpCount ?? 0;
      const prevNextFollowUpOn = record.nextFollowUpOn;
      const nextFollowUpDate = addDaysToDateString(
        getTodayDateString(),
        SUGGESTED_FOLLOW_UP_DAYS,
      );
      handleUpdateApplication(
        record.id,
        {
          followUpCount: prevCount + 1,
          nextFollowUpOn: nextFollowUpDate,
        },
        { silent: true },
      );
      setPendingFollowUp(null);
      setPreviewFollowUp(null);
      toast.success(
        `Copied follow-up for ${displayCompany} · next due ${formatShortDate(nextFollowUpDate)}`,
        {
          action: {
            label: 'Undo',
            onClick: () =>
              handleUpdateApplication(
                record.id,
                {
                  followUpCount: prevCount,
                  nextFollowUpOn: prevNextFollowUpOn,
                },
                { silent: true },
              ),
          },
        },
      );
    } catch {
      toast.error('Clipboard unavailable in this browser');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCompany = company.trim();
    const cleanRole = role.trim();
    if (!cleanCompany || !cleanRole) {
      setFormError('Enter both company and role.');
      if (!cleanCompany) {
        companyInputRef.current?.focus();
      }
      return;
    }
    setFormError(null);

    const nowIso = new Date().toISOString();
    const today = getTodayDateString();
    const appliedDate = appliedOn || today;
    const responseDate = isResponseStatus(status) ? today : undefined;
    const legacyStatus = mapApplicationStatusToSavedStatus(status, channel);
    const legacyChannel = channel === 'cold pitch' ? 'cold_pitch' : 'portal';

    onChangeItems((prev) => {
      if (sourceJobId) {
        const existing = prev.find(
          (it) =>
            (it.id === sourceJobId || it.sourceJobId === sourceJobId) &&
            (it.channel === channel || it.status === 'saved'),
        );
        if (existing) {
          return prev.map((it) =>
            it.id === existing.id
              ? {
                  ...it,
                  company: cleanCompany,
                  role: cleanRole,
                  kind,
                  link: link.trim() || undefined,
                  channel,
                  appliedOn: appliedDate,
                  status,
                  statusChangedOn: appliedDate,
                  confirmation: 'confirmed',
                  updatedAt: nowIso,
                  nextFollowUpOn: nextFollowUpOn || undefined,
                  responseOn: responseDate ?? it.responseOn,
                  note: note.trim() || undefined,
                  legacyStatus,
                  legacyChannel,
                }
              : it,
          );
        }
      }

      const id = createAttemptId(channel);
      const record: ApplicationRecord = {
        id,
        company: cleanCompany,
        role: cleanRole,
        kind,
        link: link.trim() || undefined,
        sourceJobId,
        channel,
        appliedOn: appliedDate,
        status,
        statusChangedOn: appliedDate,
        confirmation: 'confirmed',
        updatedAt: nowIso,
        nextFollowUpOn: nextFollowUpOn || undefined,
        responseOn: responseDate,
        note: note.trim() || undefined,
        legacyStatus,
        legacyChannel,
        savedAt: nowIso,
        sentAt: status !== 'saved' ? nowIso : undefined,
        repliedAt: responseDate ? nowIso : undefined,
      };
      return [record, ...prev];
    });

    toast.success(`Added ${cleanCompany} — ${cleanRole}`);
    resetForm();
    setIsAddOpen(false);
  };

  // Resolve hydrated display fields for any migrated JobPilot roles
  const resolvedItems = useMemo(() => {
    return items.map((item) => {
      const match = item.sourceJobId ? (matchById.get(item.sourceJobId) ?? null) : null;
      return {
        item,
        match,
        displayCompany: item.company || match?.job.company || 'Untitled company',
        displayRole: item.role || match?.job.title || 'Untitled role',
        displayLink: item.link || match?.job.link || match?.job.sourceUrl || '',
        daysElapsed: getDaysSinceDate(item.appliedOn),
        followUpDue: isFollowUpDue(item),
        possiblyGhosted: isPossiblyGhosted(item),
        suggestedFollowUpDate: getSuggestedFollowUpDate(item),
      };
    });
  }, [items, matchById]);

  const handleExportCsv = () => {
    const headers = [
      'Company',
      'Role',
      'Type',
      'Channel',
      'Stage',
      'Applied On',
      'Stage Updated',
      'Response On',
      'Next Follow-up',
      'Link',
      'Note',
    ];
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csvRows = resolvedItems.map(({ item, displayCompany, displayRole, displayLink }) =>
      [
        displayCompany,
        displayRole,
        item.kind,
        item.channel,
        item.status,
        item.appliedOn,
        item.statusChangedOn,
        item.responseOn ?? '',
        item.nextFollowUpOn ?? '',
        displayLink,
        item.note ?? '',
      ]
        .map(escape)
        .join(','),
    );
    const csv = [headers.join(','), ...csvRows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jobpilot-tracker-${getTodayDateString()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${resolvedItems.length} application${resolvedItems.length === 1 ? '' : 's'} to CSV`);
  };

  const currentStoreSnapshot: ApplicationStore = useMemo(
    () =>
      store ?? {
        version: APPLICATION_STORE_VERSION,
        items,
        deletedIds: {},
      },
    [store, items],
  );

  const handleExportJson = () => {
    const payload = exportPortableSnapshot(currentStoreSnapshot, candidate, senderName);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jobpilot-state-${getTodayDateString()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported JSON snapshot (${items.length} record${items.length === 1 ? '' : 's'})`);
  };

  const handleJsonFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setJsonImportFileName(file.name);
    setJsonImportErrors([]);
    setJsonMergePreview(null);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setJsonImportErrors(['File is not valid JSON. No existing tracker data was modified.']);
        return;
      }
      const validation = validatePortableSnapshot(parsed);
      if (!validation.ok) {
        setJsonImportErrors(validation.errors);
        return;
      }
      const preview = previewPortableMerge(
        currentStoreSnapshot,
        candidate,
        senderName,
        validation.snapshot,
        validation.isLegacyImport,
      );
      setJsonMergePreview(preview);
    } catch {
      setJsonImportErrors(['Could not read the selected file.']);
    }
  };

  const handleApplyJsonImport = () => {
    if (!jsonMergePreview) return;
    const { added, updated, tombstoned, mergedStore, senderNameToApply } = jsonMergePreview;
    if (onReplaceStore) {
      onReplaceStore(mergedStore);
    } else {
      onChangeItems(() => mergedStore.items);
    }
    if (senderNameToApply) {
      onChangeSenderName?.(senderNameToApply);
    }
    const totalChanged = added + updated + tombstoned;
    toast.success(
      totalChanged === 0
        ? 'Already up to date — 0 changes applied'
        : `Imported JSON: +${added} added, ~${updated} updated${tombstoned > 0 ? `, ${tombstoned} deleted` : ''}`,
    );
    setJsonMergePreview(null);
    setJsonImportFileName('');
    setJsonImportErrors([]);
    setIsJsonPanelOpen(false);
  };

  const dualChannelJobIds = useMemo(() => {
    const channelsByJob = new Map<string, Set<ApplicationChannel>>();
    for (const row of resolvedItems) {
      const key = row.item.sourceJobId;
      if (!key || row.item.status === 'saved') continue;
      const set = channelsByJob.get(key) ?? new Set<ApplicationChannel>();
      set.add(row.item.channel);
      channelsByJob.set(key, set);
    }
    const dual = new Set<string>();
    for (const [jobId, set] of channelsByJob.entries()) {
      if (set.size >= 2) dual.add(jobId);
    }
    return dual;
  }, [resolvedItems]);

  const followUpDueCount = useMemo(
    () => resolvedItems.filter((r) => r.followUpDue).length,
    [resolvedItems],
  );

  const statusGroupCounts = useMemo(() => {
    const counts: Record<StatusGroup, number> = {
      all: resolvedItems.length,
      active: 0,
      applied: 0,
      progress: 0,
      offer: 0,
      closed: 0,
    };
    for (const row of resolvedItems) {
      for (const tab of STATUS_GROUP_TABS) {
        if (tab.id !== 'all' && matchesStatusGroup(row.item.status, tab.id)) {
          counts[tab.id] += 1;
        }
      }
    }
    return counts;
  }, [resolvedItems]);

  const { channelBreakdownText, channelThresholdNote } = useMemo(() => {
    if (resolvedItems.length === 0) return { channelBreakdownText: '', channelThresholdNote: '' };
    const channels: ApplicationChannel[] = ['cold pitch', 'portal', 'referral', 'campus'];
    const parts: string[] = [];
    let confirmedCold = 0;
    let confirmedPortal = 0;
    let ambiguousReplies = 0;
    let unconfirmedCount = 0;

    for (const row of resolvedItems) {
      if (row.item.status === 'saved') continue;
      if (getRecordConfirmation(row.item) === 'unconfirmed') {
        unconfirmedCount += 1;
        continue;
      }
      if (
        row.item.replyAttribution === 'ambiguous' &&
        (Boolean(row.item.responseOn) || isResponseStatus(row.item.status))
      ) {
        ambiguousReplies += 1;
      }
    }

    for (const ch of channels) {
      const group = resolvedItems.filter(
        (r) =>
          r.item.channel === ch &&
          r.item.status !== 'saved' &&
          getRecordConfirmation(r.item) === 'confirmed',
      );
      if (ch === 'cold pitch') confirmedCold = group.length;
      if (ch === 'portal') confirmedPortal = group.length;
      if (group.length === 0) continue;
      const replied = group.filter(
        (r) =>
          (Boolean(r.item.responseOn) || isResponseStatus(r.item.status)) &&
          r.item.replyAttribution !== 'ambiguous',
      ).length;
      parts.push(`${formatChannelLabel(ch)}: ${replied}/${group.length} confirmed`);
    }

    if (ambiguousReplies > 0) {
      parts.push(`${ambiguousReplies} ambiguous ${ambiguousReplies === 1 ? 'reply' : 'replies'}`);
    }
    if (unconfirmedCount > 0) {
      parts.push(`${unconfirmedCount} unconfirmed (legacy)`);
    }

    const thresholdNote =
      (confirmedCold > 0 || confirmedPortal > 0) && (confirmedCold < 3 || confirmedPortal < 3)
        ? 'Display threshold: compare channels once you have at least 3 confirmed attempts each.'
        : '';

    return {
      channelBreakdownText: parts.join(' · '),
      channelThresholdNote: thresholdNote,
    };
  }, [resolvedItems]);

  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return resolvedItems.filter((row) => {
      if (!matchesStatusGroup(row.item.status, statusGroup)) return false;
      if (onlyNeedsFollowUp && !row.followUpDue) return false;
      if (q) {
        const hay = `${row.displayCompany} ${row.displayRole} ${row.item.channel} ${row.item.kind} ${row.item.note ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [onlyNeedsFollowUp, query, resolvedItems, statusGroup]);

  const attemptsById = useMemo(() => {
    const map = new Map<string, ApplicationRecord>();
    for (const item of items) map.set(item.id, item);
    return map;
  }, [items]);

  const attemptsByLeadId = useMemo(() => {
    const map = new Map<string, ApplicationRecord>();
    for (const item of items) {
      if (!item.sourceLeadId) continue;
      const existing = map.get(item.sourceLeadId);
      // Prefer cold pitch attempt for lead outreach status; fall back to portal attempt if no cold pitch exists
      if (!existing || (existing.channel !== 'cold pitch' && item.channel === 'cold pitch')) {
        map.set(item.sourceLeadId, item);
      }
    }
    return map;
  }, [items]);

  const totalNewLeadOpenings = useMemo(
    () => startupLeads.reduce((sum, l) => sum + (l.newOpeningCount ?? 0), 0),
    [startupLeads],
  );

  const isEmpty = resolvedItems.length === 0;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-6 animate-paper-reveal">
      {/* Hairline Header */}
      <div
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="w-full sm:flex-1 sm:max-w-xl space-y-1.5 min-w-0">
          <h1
            className="font-editorial text-2xl sm:text-3xl font-bold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            Application Tracker
          </h1>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Log internships and roles locally to track every stage (including Online Assessments / OA), suggested +{SUGGESTED_FOLLOW_UP_DAYS}d follow-ups, and {SUGGESTED_GHOSTED_DAYS}d ghosted reminders.
          </p>
          {channelBreakdownText && (
            <div className="pt-0.5 space-y-0.5">
              <p className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
                {channelBreakdownText}
              </p>
              {channelThresholdNote && (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {channelThresholdNote}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onImportStartupLeads && (
            <button
              type="button"
              aria-expanded={isLeadImportOpen}
              onClick={() => {
                setIsLeadImportOpen((v) => !v);
                setIsJsonPanelOpen(false);
              }}
              className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 text-xs font-medium px-2.5 py-2 rounded-md border transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                borderColor: isLeadImportOpen ? 'var(--accent)' : 'var(--border-default)',
                color: isLeadImportOpen ? 'var(--accent-text)' : 'var(--text-secondary)',
              }}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import startup leads</span>
            </button>
          )}

          <button
            type="button"
            aria-expanded={isJsonPanelOpen}
            onClick={() => {
              setIsJsonPanelOpen((v) => !v);
              setIsLeadImportOpen(false);
              setJsonImportErrors([]);
              setJsonMergePreview(null);
            }}
            className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 text-xs font-medium px-2.5 py-2 rounded-md border transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              borderColor: isJsonPanelOpen ? 'var(--accent)' : 'var(--border-default)',
              color: isJsonPanelOpen ? 'var(--accent-text)' : 'var(--text-secondary)',
            }}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>JSON</span>
          </button>

          {!isEmpty && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 text-xs font-medium px-2.5 py-2 rounded-md border transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
              {!isAddOpen && (
                <TactileButton size="sm" onClick={openBlankAddForm}>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add application</span>
                </TactileButton>
              )}
            </>
          )}
        </div>
      </div>

      {/* Startup Leads CSV / JSON Import Drawer (with valid/duplicate/invalid preview before save) */}
      {isLeadImportOpen && onImportStartupLeads && (
        <StartupLeadsImportPanel
          existingLeads={startupLeads}
          onCommitImport={(validLeads, preview) => {
            onImportStartupLeads(validLeads);
            setIsLeadImportOpen(false);
            setActiveSection('leads');
            toast.success(
              `Saved ${validLeads.length} startup ${validLeads.length === 1 ? 'lead' : 'leads'}${
                preview.duplicates.length > 0 ? ` (${preview.duplicates.length} duplicate skipped)` : ''
              }`,
            );
          }}
          onClose={() => setIsLeadImportOpen(false)}
        />
      )}

      {/* Validated, Previewed, Idempotent JSON Snapshot Exchange */}
      {isJsonPanelOpen && (
        <section
          aria-label="JSON backup and import"
          className="pb-5 border-b space-y-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                Portable JSON backup &amp; merge
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Validates the entire file before writing, previews exact merge counts, and keeps richer local CV text intact.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export JSON</span>
              </button>
              <button
                type="button"
                onClick={() => jsonFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import JSON…</span>
              </button>
              <input
                ref={jsonFileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleJsonFilePicked(e)}
                className="sr-only"
                aria-label="Choose JobPilot JSON backup file"
              />
            </div>
          </div>

          {jsonImportErrors.length > 0 && (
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
                Import blocked{jsonImportFileName ? ` (${jsonImportFileName})` : ''} — nothing was changed:
              </div>
              <ul className="list-disc pl-4 space-y-0.5">
                {jsonImportErrors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {jsonMergePreview && (
            <div
              className="px-4 py-3 rounded-md border space-y-2.5"
              style={{
                backgroundColor: 'var(--bg-recessed)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                Merge preview{jsonImportFileName ? ` · ${jsonImportFileName}` : ''}
              </div>
              <p className="font-mono-data text-xs" style={{ color: 'var(--text-secondary)' }}>
                +{jsonMergePreview.added} added · ~{jsonMergePreview.updated} updated · {jsonMergePreview.unchanged} unchanged
                {jsonMergePreview.tombstoned > 0 ? ` · ${jsonMergePreview.tombstoned} deleted via tombstone` : ''}
                {jsonMergePreview.skippedDeleted > 0 ? ` · ${jsonMergePreview.skippedDeleted} kept deleted` : ''}
              </p>
              {jsonMergePreview.preservedLocalResume && (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Your existing local CV text, bullets, and parsed roles remain untouched.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                <TactileButton size="sm" onClick={handleApplyJsonImport}>
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {jsonMergePreview.added + jsonMergePreview.updated + jsonMergePreview.tombstoned === 0
                      ? 'Confirm (no changes)'
                      : 'Apply import'}
                  </span>
                </TactileButton>
                <button
                  type="button"
                  onClick={() => {
                    setJsonMergePreview(null);
                    setJsonImportFileName('');
                  }}
                  className="text-xs font-medium px-2 py-1.5 min-h-11 sm:min-h-8 hover:underline"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Fast 3-Field Inline Add Form (expandable for full details) */}
      {isAddOpen && (
        <form
          onSubmit={handleSubmit}
          aria-label="Add application"
          className="pb-6 border-b space-y-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-4 space-y-1">
              <label
                htmlFor="tracker-company"
                className="block text-xs font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Company
              </label>
              <input
                ref={companyInputRef}
                id="tracker-company"
                type="text"
                required
                value={company}
                onChange={(e) => {
                  setCompany(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="e.g. Stripe, Atlassian"
                className="jp-input text-sm"
              />
            </div>

            <div className="sm:col-span-5 space-y-1">
              <label
                htmlFor="tracker-role"
                className="block text-xs font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Role
              </label>
              <input
                id="tracker-role"
                type="text"
                required
                value={role}
                onChange={(e) => {
                  const next = e.target.value;
                  setRole(next);
                  if (formError) setFormError(null);
                  if (!kindManuallyChosen) {
                    setKind(inferApplicationKind(next));
                  }
                }}
                placeholder="e.g. SWE Intern, Backend Engineer"
                className="jp-input text-sm"
              />
            </div>

            <div className="sm:col-span-3 space-y-1">
              <label
                htmlFor="tracker-channel"
                className="block text-xs font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Channel
              </label>
              <select
                id="tracker-channel"
                value={channel}
                onChange={(e) => setChannel(e.target.value as ApplicationChannel)}
                className="jp-input text-sm"
              >
                {CHANNEL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {showMoreFields && (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
              <div className="sm:col-span-3 space-y-1">
                <label
                  htmlFor="tracker-kind"
                  className="block text-xs font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Type
                </label>
                <select
                  id="tracker-kind"
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value as ApplicationKind);
                    setKindManuallyChosen(true);
                  }}
                  className="jp-input text-xs"
                >
                  <option value="job">Job</option>
                  <option value="internship">Internship</option>
                </select>
              </div>

              <div className="sm:col-span-3 space-y-1">
                <label
                  htmlFor="tracker-applied-on"
                  className="block text-xs font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Applied date
                </label>
                <input
                  id="tracker-applied-on"
                  type="date"
                  value={appliedOn}
                  onChange={(e) => setAppliedOn(e.target.value)}
                  className="jp-input text-xs font-mono-data"
                />
              </div>

              <div className="sm:col-span-3 space-y-1">
                <label
                  htmlFor="tracker-status"
                  className="block text-xs font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Initial stage
                </label>
                <select
                  id="tracker-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ApplicationStatus)}
                  title={status === 'oa_pending' ? 'Online Assessment (OA) pending' : undefined}
                  className="jp-input text-xs"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3 space-y-1">
                <label
                  htmlFor="tracker-followup"
                  className="block text-xs font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Follow-up (suggested +{SUGGESTED_FOLLOW_UP_DAYS}d)
                </label>
                <input
                  id="tracker-followup"
                  type="date"
                  value={nextFollowUpOn}
                  onChange={(e) => setNextFollowUpOn(e.target.value)}
                  className="jp-input text-xs font-mono-data"
                />
              </div>

              <div className="sm:col-span-5 space-y-1">
                <label
                  htmlFor="tracker-link"
                  className="block text-xs font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Link (optional)
                </label>
                <input
                  id="tracker-link"
                  type="url"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="https://…"
                  className="jp-input text-xs"
                />
              </div>

              <div className="sm:col-span-7 space-y-1">
                <label
                  htmlFor="tracker-note"
                  className="block text-xs font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Note (optional)
                </label>
                <input
                  id="tracker-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Campus portal link, OA deadline Friday"
                  className="jp-input text-xs"
                />
              </div>
            </div>
          )}

          {formError && (
            <p
              role="alert"
              className="text-xs font-medium"
              style={{ color: 'var(--danger-fg)' }}
            >
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setShowMoreFields((v) => !v)}
                className="inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline"
                style={{ color: 'var(--text-secondary)' }}
              >
                {showMoreFields ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <span>{showMoreFields ? 'Fewer fields' : 'More details'}</span>
              </button>
              {!showMoreFields && (
                <span className="font-mono-data" style={{ color: 'var(--text-muted)' }}>
                  Applied {formatShortDate(appliedOn)} · {kind}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setIsAddOpen(false);
                  onClearPrefill();
                }}
                className="text-xs font-medium px-2 py-1.5 transition-colors hover:underline"
                style={{ color: 'var(--text-muted)' }}
              >
                Cancel
              </button>
              <TactileButton type="submit" size="sm">
                Save application
              </TactileButton>
            </div>
          </div>
        </form>
      )}

      {/* Section Switcher: Always visible so Startup Leads + Follow ATS are immediately discoverable */}
      {onImportStartupLeads && (
        <div
          role="tablist"
          aria-label="Tracker sections"
          className="flex items-center gap-6 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'applications'}
            onClick={() => setActiveSection('applications')}
            className="inline-flex items-center gap-1.5 text-xs py-2.5 min-h-11 sm:min-h-8 border-b-2 transition-colors"
            style={{
              color: activeSection === 'applications' ? 'var(--text-primary)' : 'var(--text-muted)',
              fontWeight: activeSection === 'applications' ? 600 : 500,
              borderColor: activeSection === 'applications' ? 'var(--text-primary)' : 'transparent',
            }}
          >
            <span>Applications</span>
            <span className="font-mono-data text-xs tabular-nums">{resolvedItems.length}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'leads'}
            onClick={() => setActiveSection('leads')}
            className="inline-flex items-center gap-1.5 text-xs py-2.5 min-h-11 sm:min-h-8 border-b-2 transition-colors"
            style={{
              color: activeSection === 'leads' ? 'var(--text-primary)' : 'var(--text-muted)',
              fontWeight: activeSection === 'leads' ? 600 : 500,
              borderColor: activeSection === 'leads' ? 'var(--text-primary)' : 'transparent',
            }}
          >
            <span>Startup leads</span>
            <span className="font-mono-data text-xs tabular-nums">{startupLeads.length}</span>
            {totalNewLeadOpenings > 0 && (
              <span className="font-mono-data text-xs font-semibold" style={{ color: 'var(--ok-fg)' }}>
                · {totalNewLeadOpenings} new
              </span>
            )}
          </button>

          {onChangeScheduleEvents && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'schedule'}
              onClick={() => setActiveSection('schedule')}
              className="inline-flex items-center gap-1.5 text-xs py-2.5 min-h-11 sm:min-h-8 border-b-2 transition-colors"
              style={{
                color: activeSection === 'schedule' ? 'var(--text-primary)' : 'var(--text-muted)',
                fontWeight: activeSection === 'schedule' ? 600 : 500,
                borderColor: activeSection === 'schedule' ? 'var(--text-primary)' : 'transparent',
              }}
            >
              <span>Schedule</span>
              <span className="font-mono-data text-xs tabular-nums">
                {scheduleEvents.filter((e) => e.outcome === 'scheduled').length}
              </span>
            </button>
          )}
        </div>
      )}

      {activeSection === 'schedule' && onChangeScheduleEvents && (
        <InterviewCalendarSection
          events={scheduleEvents}
          applications={items}
          onChangeEvents={onChangeScheduleEvents}
          onOpenPrepForCompany={
            onOpenPrepForJob
              ? (companyName) => {
                  const found = jobs.find(
                    (j) => j.company.toLowerCase() === companyName.trim().toLowerCase(),
                  );
                  onOpenPrepForJob(found?.id ?? '');
                }
              : undefined
          }
        />
      )}

      {activeSection === 'leads' && onUpdateStartupLead && onDeleteStartupLead && onMarkLeadPitched && (
        <StartupLeadsList
          leads={startupLeads}
          jobs={jobs}
          allApplications={items}
          attemptsById={attemptsById}
          attemptsByLeadId={attemptsByLeadId}
          candidate={candidate}
          senderName={senderName}
          onChangeSenderName={onChangeSenderName}
          onAddLeads={onImportStartupLeads}
          onUpdateLead={onUpdateStartupLead}
          onDeleteLead={onDeleteStartupLead}
          onImportContacts={onImportStartupLeadContacts}
          onMarkLeadPitched={onMarkLeadPitched}
          onLogLeadOpeningApplied={onLogLeadOpeningApplied}
          onFilterCompanyInFeed={onFilterCompanyInFeed}
          onOpenImportPanel={() => {
            setIsLeadImportOpen(true);
            setIsJsonPanelOpen(false);
          }}
          onViewInApplications={(companyName) => {
            setActiveSection('applications');
            setStatusGroup('all');
            setOnlyNeedsFollowUp(false);
            setQuery(companyName);
          }}
        />
      )}

      {/* Empty State: Strictly One Sentence + Add Button, Nothing Else */}
      {activeSection === 'applications' && isEmpty && !isAddOpen ? (
        <div className="py-16 sm:py-24 flex flex-col items-start gap-5">
          <p className="text-sm sm:text-base max-w-md" style={{ color: 'var(--text-secondary)' }}>
            Track every internship and job application here so nothing slips past an OA or follow-up.
          </p>
          <TactileButton size="md" onClick={openBlankAddForm}>
            <Plus className="w-4 h-4" />
            <span>Add application</span>
          </TactileButton>
        </div>
      ) : null}

      {/* Filter & Search Bar + Hairline List */}
      {activeSection === 'applications' && !isEmpty && (
        <div className="space-y-4">
          <div
            className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {/* Status Group Filter + Desktop Needs Follow-up Toggle */}
            <div className="relative min-w-0 flex-1">
              <div
                aria-hidden="true"
                className="sm:hidden pointer-events-none absolute inset-y-0 left-0 w-7 z-10 transition-opacity duration-150"
                style={{
                  opacity: filterScrollFade.left ? 1 : 0,
                  background: 'linear-gradient(to right, var(--bg-canvas), transparent)',
                }}
              />
              <div
                aria-hidden="true"
                className="sm:hidden pointer-events-none absolute inset-y-0 right-0 w-9 z-10 transition-opacity duration-150"
                style={{
                  opacity: filterScrollFade.right ? 1 : 0,
                  background: 'linear-gradient(to left, var(--bg-canvas), transparent)',
                }}
              />
              <div
                ref={filterScrollRef}
                className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-x-4 pb-0.5"
              >
                <div
                  role="group"
                  aria-label="Filter by status group"
                  className="flex flex-nowrap sm:flex-wrap items-center gap-x-3 sm:gap-x-3.5 shrink-0 pr-4 sm:pr-0"
                >
                  {STATUS_GROUP_TABS.map((tab) => {
                    const active = statusGroup === tab.id;
                    const count = statusGroupCounts[tab.id];
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setStatusGroup(tab.id)}
                        className="inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap text-xs px-1.5 sm:px-0 py-2 min-h-11 sm:min-h-8 border-b-2 transition-colors"
                        style={{
                          color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                          fontWeight: active ? 600 : 500,
                          borderColor: active ? 'var(--text-primary)' : 'transparent',
                        }}
                      >
                        <span>{tab.label}</span>
                        <span
                          className="font-mono-data text-[11px] tabular-nums"
                          style={{ color: active ? 'var(--text-secondary)' : 'var(--text-muted)' }}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <span
                  aria-hidden="true"
                  className="hidden sm:inline-block h-3.5 w-px shrink-0"
                  style={{ backgroundColor: 'var(--border-subtle)' }}
                />

                <button
                  type="button"
                  aria-pressed={onlyNeedsFollowUp}
                  onClick={() => setOnlyNeedsFollowUp((v) => !v)}
                  className="hidden sm:inline-flex items-center shrink-0 whitespace-nowrap text-xs py-2 min-h-8 border-b-2 transition-colors font-medium"
                  style={{
                    color: onlyNeedsFollowUp
                      ? 'var(--warn-fg)'
                      : followUpDueCount > 0
                        ? 'var(--text-secondary)'
                        : 'var(--text-muted)',
                    borderColor: onlyNeedsFollowUp ? 'var(--warn-fg)' : 'transparent',
                  }}
                >
                  Needs follow-up{followUpDueCount > 0 ? ` (${followUpDueCount})` : ''}
                </button>
              </div>
            </div>

            {/* Search Input + Mobile Hoisted Needs Follow-up Pill + Keyboard Shortcuts Hint */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full md:w-auto shrink-0">
              <div className="relative flex-1 min-w-[165px] md:w-64">
                <Search
                  className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search tracked applications"
                  placeholder="Search company or role…"
                  className="jp-input pl-8 pr-8 min-h-11 sm:min-h-8 py-2 sm:py-1.5 text-xs"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <kbd
                    aria-hidden="true"
                    className="hidden sm:inline-flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 h-5 w-5 rounded border font-mono-data text-[10px] pointer-events-none"
                    style={{
                      backgroundColor: 'var(--bg-recessed)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    /
                  </kbd>
                )}
              </div>

              <button
                type="button"
                aria-pressed={onlyNeedsFollowUp}
                onClick={() => setOnlyNeedsFollowUp((v) => !v)}
                className="sm:hidden inline-flex items-center justify-center shrink-0 whitespace-nowrap min-h-11 px-3 rounded-md border text-xs font-medium transition-colors"
                style={{
                  backgroundColor: onlyNeedsFollowUp ? 'var(--warn-bg)' : 'var(--bg-surface)',
                  borderColor: onlyNeedsFollowUp
                    ? 'var(--warn-border)'
                    : followUpDueCount > 0
                      ? 'var(--warn-border)'
                      : 'var(--border-default)',
                  color: onlyNeedsFollowUp || followUpDueCount > 0
                    ? 'var(--warn-fg)'
                    : 'var(--text-secondary)',
                }}
              >
                Needs follow-up{followUpDueCount > 0 ? ` (${followUpDueCount})` : ''}
              </button>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Keyboard shortcuts"
                    className="hidden md:inline-flex items-center justify-center min-h-8 min-w-8 rounded-full transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="text-xs font-mono-data">
                  / Focus search · Esc Close form / clear
                </TooltipContent>
              </Tooltip>
            </div>
          </div>

          {/* Fallback top-of-list sign-off guardrail if the target row is currently filtered out */}
          {pendingFollowUp && !visibleRows.some((r) => r.item.id === pendingFollowUp.record.id) && (
            <form
              ref={pendingFollowUpRef}
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = followUpNameInput.trim();
                if (!trimmed) {
                  followUpNameInputRef.current?.focus();
                  return;
                }
                onChangeSenderName?.(trimmed);
                void handleCopyFollowUp(
                  pendingFollowUp.record,
                  pendingFollowUp.match,
                  pendingFollowUp.displayCompany,
                  pendingFollowUp.displayRole,
                  trimmed,
                  pendingFollowUp.customDraft,
                );
              }}
              className="px-4 py-3 rounded-md border flex flex-col sm:flex-row sm:items-center gap-2.5"
              style={{
                backgroundColor: 'var(--warn-bg)',
                borderColor: 'var(--warn-border)',
              }}
            >
              <label
                htmlFor="tracker-followup-sender-name"
                className="text-xs font-medium shrink-0"
                style={{ color: 'var(--warn-fg)' }}
              >
                Your name for {pendingFollowUp.displayCompany} follow-up
              </label>
              <input
                ref={followUpNameInputRef}
                id="tracker-followup-sender-name"
                type="text"
                value={followUpNameInput}
                onChange={(e) => setFollowUpNameInput(e.target.value)}
                placeholder="Replaces [Your name] across pitches"
                className="jp-input min-h-11 sm:min-h-8 py-2 sm:py-1.5 text-xs flex-1"
              />
              <div className="flex items-center gap-2 shrink-0">
                <TactileButton type="submit" size="sm">
                  <span>Save &amp; copy</span>
                </TactileButton>
                <button
                  type="button"
                  onClick={() => setPendingFollowUp(null)}
                  className="text-xs font-medium px-2 py-1.5 min-h-11 sm:min-h-8 hover:underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* List View */}
          {visibleRows.length === 0 ? (
            <div className="py-12 flex flex-wrap items-center gap-3 text-xs sm:text-sm" style={{ color: 'var(--text-muted)' }}>
              <span>No applications match the current filter.</span>
              <button
                type="button"
                onClick={() => {
                  setStatusGroup('all');
                  setOnlyNeedsFollowUp(false);
                  setQuery('');
                }}
                className="inline-flex items-center px-2.5 py-1.5 min-h-[36px] sm:min-h-[30px] rounded-md border text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              >
                Reset filters
              </button>
            </div>
          ) : (
            <section aria-label="Tracked applications list">
              {/* Desktop Hairline Column Header */}
              <div
                className="hidden md:grid md:grid-cols-[minmax(0,2.1fr)_minmax(0,1.45fr)_196px_minmax(0,1.35fr)_28px] gap-4 pb-2 border-b font-mono-data text-[11px] uppercase tracking-wider"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                <span>Company / Role</span>
                <span>Applied</span>
                <span>Stage</span>
                <span>Follow-up</span>
                <span className="sr-only">Details</span>
              </div>

              <div>
                {visibleRows.map(
                  ({
                    item,
                    match,
                    displayCompany,
                    displayRole,
                    displayLink,
                    daysElapsed,
                    followUpDue,
                    possiblyGhosted,
                    suggestedFollowUpDate,
                  }) => {
                    const isExpanded = expandedId === item.id;
                    const isPreviewOpen = previewFollowUp?.record.id === item.id;
                    const isPendingNameOpen = pendingFollowUp?.record.id === item.id;

                    return (
                      <div
                        key={item.id}
                        className="border-b"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="py-3.5 grid grid-cols-1 md:grid-cols-[minmax(0,2.1fr)_minmax(0,1.45fr)_196px_minmax(0,1.35fr)_28px] gap-y-2.5 md:gap-x-4 md:items-center">
                          {/* Column 1: Company, Role, Channel, Kind */}
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {match ? (
                                <button
                                  type="button"
                                  onClick={() => onInspectMatch(match)}
                                  className="text-sm font-semibold text-left hover:underline truncate"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  {displayCompany}
                                </button>
                              ) : (
                                <span
                                  className="text-sm font-semibold truncate"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  {displayCompany}
                                </span>
                              )}

                              {displayLink && (
                                <a
                                  href={displayLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Open link for ${displayCompany}`}
                                  className="inline-flex items-center justify-center shrink-0 min-h-10 min-w-10 -my-2 sm:my-0 sm:min-h-6 sm:min-w-6 rounded-sm hover:opacity-80"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  <ExternalLink className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                                </a>
                              )}
                            </div>

                            <div
                              className="text-xs sm:text-sm truncate"
                              style={{ color: 'var(--text-secondary)' }}
                              title={displayRole}
                            >
                              {displayRole}
                            </div>

                            <div
                              className="text-xs flex flex-wrap items-center gap-x-1.5 gap-y-0.5"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <span>{formatChannelLabel(item.channel)}</span>
                              <span>·</span>
                              <span>{item.kind === 'internship' ? 'Internship' : 'Job'}</span>
                              {item.status !== 'saved' && getRecordConfirmation(item) === 'unconfirmed' && (
                                <>
                                  <span>·</span>
                                  <span style={{ color: 'var(--warn-fg)' }}>Unconfirmed (legacy)</span>
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmLegacyRecord(item, displayCompany)}
                                    className="font-medium underline underline-offset-2 ml-0.5"
                                    style={{ color: 'var(--accent-text)' }}
                                  >
                                    Confirm
                                  </button>
                                </>
                              )}
                              {item.replyAttribution === 'ambiguous' && (
                                <>
                                  <span>·</span>
                                  <span style={{ color: 'var(--warn-fg)' }}>Reply attribution ambiguous</span>
                                </>
                              )}
                            </div>
                            {item.note && (
                              <p
                                className="text-xs truncate"
                                style={{ color: 'var(--text-muted)' }}
                                title={item.note}
                              >
                                {item.note}
                              </p>
                            )}
                          </div>

                          {/* Column 2: Applied date + day N + plain-text Possibly ghosted */}
                          <div className="min-w-0 space-y-0.5">
                            <div
                              className="font-mono-data text-xs tabular-nums"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {formatShortDate(item.appliedOn)} · day {daysElapsed}
                            </div>
                            {possiblyGhosted && (
                              <div
                                className="text-xs leading-snug"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                Possibly ghosted · suggested ({SUGGESTED_GHOSTED_DAYS}d)
                              </div>
                            )}
                          </div>

                          {/* Column 3: Inline Status Select (works at 375px) */}
                          <div className="min-w-0">
                            <select
                              value={item.status}
                              onChange={(e) =>
                                handleUpdateStatus(item.id, e.target.value as ApplicationStatus)
                              }
                              aria-label={`Status for ${displayCompany} ${displayRole}`}
                              title={item.status === 'oa_pending' ? 'Online Assessment (OA) pending' : undefined}
                              className="jp-input min-h-11 sm:min-h-8 py-2 sm:py-1.5 px-2.5 text-xs font-medium"
                            >
                              {STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* Column 4: Next Follow-Up (plain text states, never badges) */}
                          <div className="min-w-0 flex items-center justify-between md:block gap-2">
                            <div className="min-w-0 space-y-0.5">
                              {followUpDue ? (
                                <>
                                  <div
                                    className="text-xs font-medium"
                                    style={{ color: 'var(--warn-fg)' }}
                                  >
                                    Follow up due
                                  </div>
                                  <div
                                    className="font-mono-data text-xs"
                                    style={{ color: 'var(--text-muted)' }}
                                  >
                                    {item.nextFollowUpOn
                                      ? `Due ${formatShortDate(item.nextFollowUpOn)}`
                                      : `Suggested · ${SUGGESTED_FOLLOW_UP_DAYS}d after apply`}
                                  </div>
                                  <div className="flex items-center gap-3 pt-0.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleCopyFollowUp(
                                          item,
                                          match,
                                          displayCompany,
                                          displayRole,
                                        )
                                      }
                                      className="inline-flex items-center min-h-11 sm:min-h-0 py-1 sm:py-0 text-xs font-medium hover:underline text-left"
                                      style={{ color: 'var(--accent-text)' }}
                                    >
                                      Copy follow-up
                                    </button>
                                    <button
                                      type="button"
                                      aria-expanded={isPreviewOpen}
                                      onClick={() =>
                                        handleOpenFollowUpPreview(
                                          item,
                                          match,
                                          displayCompany,
                                          displayRole,
                                        )
                                      }
                                      className="inline-flex items-center min-h-11 sm:min-h-0 px-1 sm:px-0 py-1 sm:py-0 text-xs hover:underline text-left"
                                      style={{
                                        color: isPreviewOpen
                                          ? 'var(--text-primary)'
                                          : 'var(--text-muted)',
                                        fontWeight: isPreviewOpen ? 600 : 400,
                                      }}
                                    >
                                      {isPreviewOpen ? 'Hide preview' : 'Preview'}
                                    </button>
                                  </div>
                                </>
                              ) : item.nextFollowUpOn ? (
                                <div
                                  className="font-mono-data text-xs"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  {formatShortDate(item.nextFollowUpOn)}
                                </div>
                              ) : suggestedFollowUpDate ? (
                                <div
                                  className="font-mono-data text-xs"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  {formatShortDate(suggestedFollowUpDate)} · suggested
                                </div>
                              ) : item.responseOn ? (
                                <div
                                  className="font-mono-data text-xs"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  Response {formatShortDate(item.responseOn)}
                                </div>
                              ) : (
                                <div
                                  className="font-mono-data text-xs"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  —
                                </div>
                              )}
                            </div>

                            {/* Mobile expand button */}
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : item.id)}
                              aria-expanded={isExpanded}
                              aria-label={isExpanded ? `Collapse details for ${displayCompany}` : `Edit details for ${displayCompany}`}
                              className="md:hidden min-h-11 min-w-11 inline-flex items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </button>
                          </div>

                          {/* Column 5: Desktop expand button */}
                          <div className="hidden md:flex justify-end">
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : item.id)}
                              aria-expanded={isExpanded}
                              aria-label={isExpanded ? `Collapse details for ${displayCompany}` : `Edit details for ${displayCompany}`}
                              className="p-1 rounded-md transition-colors hover:bg-[var(--bg-hover)]"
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

                        {/* Inline sign-off name guardrail anchored directly beneath this row */}
                        {isPendingNameOpen && pendingFollowUp && (
                          <form
                            ref={pendingFollowUpRef}
                            onSubmit={(e) => {
                              e.preventDefault();
                              const trimmed = followUpNameInput.trim();
                              if (!trimmed) {
                                followUpNameInputRef.current?.focus();
                                return;
                              }
                              onChangeSenderName?.(trimmed);
                              void handleCopyFollowUp(
                                pendingFollowUp.record,
                                pendingFollowUp.match,
                                pendingFollowUp.displayCompany,
                                pendingFollowUp.displayRole,
                                trimmed,
                                pendingFollowUp.customDraft,
                              );
                            }}
                            className="px-3 sm:px-4 py-3 border-t flex flex-col sm:flex-row sm:items-center gap-2.5"
                            style={{
                              backgroundColor: 'var(--warn-bg)',
                              borderColor: 'var(--warn-border)',
                            }}
                          >
                            <label
                              htmlFor="tracker-followup-sender-name"
                              className="text-xs font-medium shrink-0"
                              style={{ color: 'var(--warn-fg)' }}
                            >
                              Your name for {pendingFollowUp.displayCompany} follow-up
                            </label>
                            <input
                              ref={followUpNameInputRef}
                              id="tracker-followup-sender-name"
                              type="text"
                              value={followUpNameInput}
                              onChange={(e) => setFollowUpNameInput(e.target.value)}
                              placeholder="Replaces [Your name] across pitches"
                              className="jp-input min-h-11 sm:min-h-8 py-2 sm:py-1.5 text-sm sm:text-xs flex-1"
                            />
                            <div className="flex items-center gap-2 shrink-0">
                              <TactileButton type="submit" size="sm">
                                <span>Save &amp; copy</span>
                              </TactileButton>
                              <button
                                type="button"
                                onClick={() => setPendingFollowUp(null)}
                                className="text-xs font-medium px-2 py-1.5 min-h-11 sm:min-h-8 hover:underline"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        )}

                        {/* Inline follow-up preview / edit panel directly beneath the clicked row */}
                        {isPreviewOpen && previewFollowUp && (
                          <div
                            ref={previewPanelRef}
                            className="pb-4 pt-3 px-3 sm:px-4 border-t space-y-3"
                            style={{
                              backgroundColor: 'var(--bg-recessed)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                                Follow-up draft for {previewFollowUp.displayCompany}
                              </div>
                              <button
                                type="button"
                                onClick={() => setPreviewFollowUp(null)}
                                aria-label="Close follow-up preview"
                                className="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 inline-flex items-center justify-center rounded-md hover:bg-[var(--bg-hover)]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="space-y-1">
                              <label
                                htmlFor="tracker-preview-subject"
                                className="block text-xs font-medium"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Subject
                              </label>
                              <input
                                ref={previewSubjectRef}
                                id="tracker-preview-subject"
                                type="text"
                                value={previewFollowUp.subject}
                                onChange={(e) =>
                                  setPreviewFollowUp((prev) =>
                                    prev ? { ...prev, subject: e.target.value } : prev,
                                  )
                                }
                                className="jp-input min-h-11 sm:min-h-8 py-2 sm:py-1.5 text-sm sm:text-xs"
                              />
                            </div>
                            <div className="space-y-1">
                              <label
                                htmlFor="tracker-preview-body"
                                className="block text-xs font-medium"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Message
                              </label>
                              <textarea
                                id="tracker-preview-body"
                                rows={5}
                                value={previewFollowUp.body}
                                onChange={(e) =>
                                  setPreviewFollowUp((prev) =>
                                    prev ? { ...prev, body: e.target.value } : prev,
                                  )
                                }
                                className="jp-input resize-y text-sm sm:text-xs leading-relaxed"
                              />
                            </div>
                            <div className="flex flex-wrap items-center gap-3">
                              <TactileButton
                                type="button"
                                size="sm"
                                onClick={() =>
                                  void handleCopyFollowUp(
                                    previewFollowUp.record,
                                    previewFollowUp.match,
                                    previewFollowUp.displayCompany,
                                    previewFollowUp.displayRole,
                                    undefined,
                                    { subject: previewFollowUp.subject, body: previewFollowUp.body },
                                  )
                                }
                              >
                                Copy &amp; advance +{SUGGESTED_FOLLOW_UP_DAYS}d
                              </TactileButton>
                              <button
                                type="button"
                                onClick={() => setPreviewFollowUp(null)}
                                className="text-xs font-medium px-2 py-1.5 min-h-11 sm:min-h-8 hover:underline"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Inline Expandable Details Editor */}
                        {isExpanded && (
                          <div
                            className="pb-4 pt-3 border-t space-y-3"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                              <div className="sm:col-span-5">
                                <NonEmptyRowInput
                                  key={`${item.id}-company`}
                                  id={`row-${item.id}-company`}
                                  label="Company"
                                  value={item.company}
                                  placeholder={match?.job.company ?? 'Company name'}
                                  onCommit={(nextCompany) =>
                                    handleUpdateApplication(item.id, {
                                      company: nextCompany,
                                    })
                                  }
                                />
                              </div>

                              <div className="sm:col-span-7">
                                <NonEmptyRowInput
                                  key={`${item.id}-role`}
                                  id={`row-${item.id}-role`}
                                  label="Role"
                                  value={item.role}
                                  placeholder={match?.job.title ?? 'Role title'}
                                  onCommit={(nextRole) =>
                                    handleUpdateApplication(item.id, {
                                      role: nextRole,
                                    })
                                  }
                                />
                              </div>

                              <div className="sm:col-span-3 space-y-1">
                                <label
                                  htmlFor={`row-${item.id}-applied`}
                                  className="block text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  Applied date
                                </label>
                                <input
                                  id={`row-${item.id}-applied`}
                                  type="date"
                                  value={item.appliedOn}
                                  onChange={(e) => {
                                    const nextDate = e.target.value;
                                    if (!nextDate) return;
                                    const shouldSyncChanged =
                                      item.statusChangedOn === item.appliedOn;
                                    handleUpdateApplication(item.id, {
                                      appliedOn: nextDate,
                                      ...(shouldSyncChanged ? { statusChangedOn: nextDate } : {}),
                                    });
                                  }}
                                  className="jp-input py-1.5 text-xs font-mono-data"
                                />
                              </div>

                              <div className="sm:col-span-3 space-y-1">
                                <label
                                  htmlFor={`row-${item.id}-channel`}
                                  className="block text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  Channel
                                </label>
                                <select
                                  id={`row-${item.id}-channel`}
                                  value={item.channel}
                                  onChange={(e) =>
                                    handleUpdateApplication(item.id, {
                                      channel: e.target.value as ApplicationChannel,
                                    })
                                  }
                                  className="jp-input py-1.5 text-xs"
                                >
                                  {CHANNEL_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className="sm:col-span-2 space-y-1">
                                <label
                                  htmlFor={`row-${item.id}-kind`}
                                  className="block text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  Type
                                </label>
                                <select
                                  id={`row-${item.id}-kind`}
                                  value={item.kind}
                                  onChange={(e) =>
                                    handleUpdateApplication(item.id, {
                                      kind: e.target.value as ApplicationKind,
                                    })
                                  }
                                  className="jp-input py-1.5 text-xs"
                                >
                                  <option value="job">Job</option>
                                  <option value="internship">Internship</option>
                                </select>
                              </div>

                              <div className="sm:col-span-2 space-y-1">
                                <label
                                  htmlFor={`row-${item.id}-followup`}
                                  className="block text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  Next follow-up
                                </label>
                                <input
                                  id={`row-${item.id}-followup`}
                                  type="date"
                                  value={item.nextFollowUpOn ?? ''}
                                  onChange={(e) =>
                                    handleClearableFieldUpdate(
                                      item,
                                      'nextFollowUpOn',
                                      e.target.value || undefined,
                                      'follow-up date',
                                    )
                                  }
                                  className="jp-input min-h-11 sm:min-h-8 py-2 sm:py-1.5 text-xs font-mono-data"
                                />
                              </div>

                              <div className="sm:col-span-2 space-y-1">
                                <label
                                  htmlFor={`row-${item.id}-response`}
                                  className="block text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  Response date
                                </label>
                                <input
                                  id={`row-${item.id}-response`}
                                  type="date"
                                  value={item.responseOn ?? ''}
                                  onChange={(e) =>
                                    handleClearableFieldUpdate(
                                      item,
                                      'responseOn',
                                      e.target.value || undefined,
                                      'response date',
                                    )
                                  }
                                  className="jp-input min-h-11 sm:min-h-8 py-2 sm:py-1.5 text-xs font-mono-data"
                                />
                              </div>

                              {item.sourceJobId &&
                                dualChannelJobIds.has(item.sourceJobId) &&
                                (Boolean(item.responseOn) || isResponseStatus(item.status)) && (
                                  <div className="sm:col-span-4 space-y-1">
                                    <label
                                      htmlFor={`row-${item.id}-attribution`}
                                      className="block text-[11px]"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      Reply attribution (dual-channel role)
                                    </label>
                                    <select
                                      id={`row-${item.id}-attribution`}
                                      value={item.replyAttribution ?? item.channel}
                                      onChange={(e) =>
                                        handleUpdateApplication(item.id, {
                                          replyAttribution: e.target.value as ReplyAttribution,
                                        })
                                      }
                                      className="jp-input min-h-11 sm:min-h-8 py-2 sm:py-1.5 text-xs"
                                    >
                                      <option value="cold pitch">Cold pitch</option>
                                      <option value="portal">Portal</option>
                                      <option value="referral">Referral</option>
                                      <option value="campus">Campus</option>
                                      <option value="ambiguous">Ambiguous (unclear which prompted reply)</option>
                                    </select>
                                  </div>
                                )}

                              <div className="sm:col-span-5 space-y-1">
                                <label
                                  htmlFor={`row-${item.id}-link`}
                                  className="block text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  Link
                                </label>
                                <input
                                  id={`row-${item.id}-link`}
                                  type="url"
                                  value={item.link ?? ''}
                                  onChange={(e) =>
                                    handleClearableFieldUpdate(
                                      item,
                                      'link',
                                      e.target.value.trim() || undefined,
                                      'link',
                                    )
                                  }
                                  placeholder="https://…"
                                  className="jp-input min-h-11 sm:min-h-8 py-2 sm:py-1.5 text-xs"
                                />
                              </div>

                              <div className="sm:col-span-7 space-y-1">
                                <label
                                  htmlFor={`row-${item.id}-note`}
                                  className="block text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  Note
                                </label>
                                <input
                                  id={`row-${item.id}-note`}
                                  type="text"
                                  value={item.note ?? ''}
                                  onChange={(e) =>
                                    handleClearableFieldUpdate(
                                      item,
                                      'note',
                                      e.target.value || undefined,
                                      'note',
                                    )
                                  }
                                  placeholder="Interviewers, OA notes, referral contact…"
                                  className="jp-input min-h-11 sm:min-h-8 py-2 sm:py-1.5 text-xs"
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                                <span className="font-mono-data" style={{ color: 'var(--text-muted)' }}>
                                  Stage updated {formatShortDate(item.statusChangedOn)}
                                  {lastSavedRowId === item.id && (
                                    <span className="ml-2 font-medium" style={{ color: 'var(--ok-fg)' }}>
                                      · Saved
                                    </span>
                                  )}
                                </span>
                                {followUpDue && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleCopyFollowUp(
                                        item,
                                        match,
                                        displayCompany,
                                        displayRole,
                                      )
                                    }
                                    className="font-medium hover:underline"
                                    style={{ color: 'var(--warn-fg)' }}
                                  >
                                    Copy follow-up draft
                                  </button>
                                )}
                                {match && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => onInspectMatch(match, 'pitch')}
                                      className="font-medium hover:underline"
                                      style={{ color: 'var(--accent-text)' }}
                                    >
                                      Cold pitch
                                    </button>
                                    {onOpenTailorForJob && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenTailorForJob(match.job.id)}
                                        className="font-medium hover:underline"
                                        style={{ color: 'var(--text-secondary)' }}
                                      >
                                        Tailor CV
                                      </button>
                                    )}
                                    {onOpenPrepForJob && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenPrepForJob(match.job.id)}
                                        className="font-medium hover:underline"
                                        style={{ color: 'var(--text-secondary)' }}
                                      >
                                        Prep
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  handleRemoveApplication(item.id);
                                  setExpandedId(null);
                                }}
                                className="font-medium hover:underline"
                                style={{ color: 'var(--danger-fg)' }}
                              >
                                Remove application
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  },
                )}
              </div>

              {items.length > 0 && items.length <= 3 && !query && (
                <div
                  className="pt-5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span>
                    Click any row to log OA deadlines, follow-up dates, or interview notes.
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveSection('leads')}
                    className="font-medium hover:underline"
                    style={{ color: 'var(--accent-text)' }}
                  >
                    Discover &amp; follow startups in Startup leads →
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
