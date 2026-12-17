import type {
  ApplicationChannel,
  ApplicationConfirmation,
  ApplicationKind,
  ApplicationRecord,
  ApplicationStatus,
  ApplicationStore,
  OutreachChannel,
  ReplyAttribution,
  SavedJobEntry,
  SavedStatus,
} from '../types';

export const APPLICATION_STORE_KEY = 'jobpilot_v3_saved';
export const APPLICATION_STORE_VERSION = 3;

const VALID_CONFIRMATIONS = new Set<ApplicationConfirmation>(['confirmed', 'unconfirmed']);
const VALID_ATTRIBUTIONS = new Set<ReplyAttribution>([
  'portal',
  'cold pitch',
  'referral',
  'campus',
  'ambiguous',
]);

export function createAttemptId(channel: ApplicationChannel): string {
  const prefix = channel === 'cold pitch' ? 'pitch' : channel;
  return `att_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function getRecordConfirmation(record: ApplicationRecord): ApplicationConfirmation {
  return record.confirmation ?? 'confirmed';
}

export function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 10) return false;
  return !Number.isNaN(Date.parse(value));
}

const VALID_STATUSES = new Set<ApplicationStatus>([
  'saved',
  'applied',
  'oa_pending',
  'oa_cleared',
  'interview_pending',
  'interviewed',
  'offer',
  'rejected',
  'withdrawn',
]);

const VALID_CHANNELS = new Set<ApplicationChannel>([
  'portal',
  'cold pitch',
  'referral',
  'campus',
]);

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function getTodayDateString(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toDateString(input?: string | null, fallback = getTodayDateString()): string {
  if (!input) return fallback;
  const trimmed = input.trim();
  if (YMD_RE.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return getTodayDateString(parsed);
}

export function inferApplicationKind(role: string): ApplicationKind {
  return /\b(intern|internship|co-op|coop|trainee|summer analyst)\b/i.test(role)
    ? 'internship'
    : 'job';
}

export function mapSavedStatusToApplicationStatus(status: SavedStatus): ApplicationStatus {
  switch (status) {
    case 'saved':
      return 'saved';
    case 'applied':
    case 'pitched':
      return 'applied';
    case 'replied':
      return 'interview_pending';
    case 'interviewing':
      return 'interviewed';
    case 'passed':
      return 'withdrawn';
  }
}

export function mapApplicationStatusToSavedStatus(
  status: ApplicationStatus,
  channel: ApplicationChannel,
): SavedStatus {
  switch (status) {
    case 'saved':
      return 'saved';
    case 'applied':
      return channel === 'cold pitch' ? 'pitched' : 'applied';
    case 'oa_pending':
    case 'oa_cleared':
    case 'interview_pending':
      return 'replied';
    case 'interviewed':
    case 'offer':
      return 'interviewing';
    case 'rejected':
    case 'withdrawn':
      return 'passed';
  }
}

function migrateLegacySavedEntry(entry: SavedJobEntry): ApplicationRecord {
  const today = getTodayDateString();
  const isManual = entry.jobId.startsWith('manual-');
  const role = entry.manualTitle ?? '';
  const channel: ApplicationChannel =
    entry.channel === 'cold_pitch' || entry.channel === 'both' || entry.status === 'pitched'
      ? 'cold pitch'
      : 'portal';
  const appliedOn = toDateString(entry.sentAt ?? entry.savedAt, today);
  const statusChangedOn = toDateString(entry.repliedAt ?? entry.sentAt ?? entry.savedAt, appliedOn);
  const status = mapSavedStatusToApplicationStatus(entry.status);
  const updatedAt =
    (isValidIsoTimestamp(entry.repliedAt) && entry.repliedAt) ||
    (isValidIsoTimestamp(entry.sentAt) && entry.sentAt) ||
    (isValidIsoTimestamp(entry.savedAt) && entry.savedAt) ||
    `${statusChangedOn}T00:00:00.000Z`;

  return {
    id: entry.jobId,
    company: entry.manualCompany ?? '',
    role,
    kind: inferApplicationKind(role),
    sourceJobId: isManual ? undefined : entry.jobId,
    channel,
    appliedOn,
    status,
    statusChangedOn,
    responseOn: entry.repliedAt ? toDateString(entry.repliedAt, statusChangedOn) : undefined,
    note: entry.notes?.trim() ? entry.notes : undefined,
    confirmation: status === 'saved' ? 'confirmed' : 'unconfirmed',
    updatedAt,
    legacyStatus: entry.status,
    legacyChannel: entry.channel,
    savedAt: entry.savedAt,
    sentAt: entry.sentAt,
    repliedAt: entry.repliedAt,
    followUpCount: entry.followUpCount,
  };
}

function normalizeRecord(
  raw: Record<string, unknown>,
  sourceVersion: number,
): ApplicationRecord | null {
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  const today = getTodayDateString();
  const company = typeof raw.company === 'string' ? raw.company : '';
  const role = typeof raw.role === 'string' ? raw.role : '';
  const kind: ApplicationKind =
    raw.kind === 'internship' || raw.kind === 'job' ? raw.kind : inferApplicationKind(role);
  const channel: ApplicationChannel =
    typeof raw.channel === 'string' && VALID_CHANNELS.has(raw.channel as ApplicationChannel)
      ? (raw.channel as ApplicationChannel)
      : 'portal';
  const status: ApplicationStatus =
    typeof raw.status === 'string' && VALID_STATUSES.has(raw.status as ApplicationStatus)
      ? (raw.status as ApplicationStatus)
      : 'applied';
  const appliedOn = toDateString(typeof raw.appliedOn === 'string' ? raw.appliedOn : null, today);
  const statusChangedOn = toDateString(
    typeof raw.statusChangedOn === 'string' ? raw.statusChangedOn : null,
    appliedOn,
  );
  const explicitConfirmation =
    typeof raw.confirmation === 'string' &&
    VALID_CONFIRMATIONS.has(raw.confirmation as ApplicationConfirmation)
      ? (raw.confirmation as ApplicationConfirmation)
      : undefined;
  // Legacy v2 records derived from link/copy clicks migrate as 'unconfirmed' unless saved bookmark
  const confirmation: ApplicationConfirmation =
    explicitConfirmation ??
    (sourceVersion < 3 && status !== 'saved' ? 'unconfirmed' : 'confirmed');
  const updatedAt =
    (isValidIsoTimestamp(raw.updatedAt) && raw.updatedAt) ||
    (isValidIsoTimestamp(raw.repliedAt) && raw.repliedAt) ||
    (isValidIsoTimestamp(raw.sentAt) && raw.sentAt) ||
    (isValidIsoTimestamp(raw.savedAt) && raw.savedAt) ||
    `${statusChangedOn}T00:00:00.000Z`;
  const replyAttribution =
    typeof raw.replyAttribution === 'string' &&
    VALID_ATTRIBUTIONS.has(raw.replyAttribution as ReplyAttribution)
      ? (raw.replyAttribution as ReplyAttribution)
      : undefined;

  return {
    id: raw.id,
    company,
    role,
    kind,
    link: typeof raw.link === 'string' && raw.link.trim() ? raw.link.trim() : undefined,
    sourceJobId:
      typeof raw.sourceJobId === 'string' && raw.sourceJobId.trim() ? raw.sourceJobId : undefined,
    sourceLeadId:
      typeof raw.sourceLeadId === 'string' && raw.sourceLeadId.trim() ? raw.sourceLeadId : undefined,
    channel,
    appliedOn,
    status,
    statusChangedOn,
    nextFollowUpOn:
      typeof raw.nextFollowUpOn === 'string' && YMD_RE.test(raw.nextFollowUpOn)
        ? raw.nextFollowUpOn
        : undefined,
    responseOn:
      typeof raw.responseOn === 'string' && YMD_RE.test(raw.responseOn)
        ? raw.responseOn
        : undefined,
    note: typeof raw.note === 'string' && raw.note.trim() ? raw.note : undefined,
    confirmation,
    updatedAt,
    replyAttribution,
    legacyStatus:
      typeof raw.legacyStatus === 'string' ? (raw.legacyStatus as SavedStatus) : undefined,
    legacyChannel:
      typeof raw.legacyChannel === 'string' ? (raw.legacyChannel as OutreachChannel) : undefined,
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : undefined,
    sentAt: typeof raw.sentAt === 'string' ? raw.sentAt : undefined,
    repliedAt: typeof raw.repliedAt === 'string' ? raw.repliedAt : undefined,
    followUpCount: typeof raw.followUpCount === 'number' ? raw.followUpCount : undefined,
  };
}

function normalizeDeletedIds(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (key.trim() && isValidIsoTimestamp(val)) {
      out[key] = val;
    }
  }
  return out;
}

export function migrateApplicationStore(raw: unknown): ApplicationStore {
  if (Array.isArray(raw)) {
    const items: ApplicationRecord[] = [];
    for (const item of raw) {
      if (item && typeof item === 'object' && typeof (item as SavedJobEntry).jobId === 'string') {
        items.push(migrateLegacySavedEntry(item as SavedJobEntry));
      }
    }
    return { version: APPLICATION_STORE_VERSION, items, deletedIds: {} };
  }

  if (raw && typeof raw === 'object') {
    const obj = raw as { version?: unknown; items?: unknown; deletedIds?: unknown };
    const sourceVersion = typeof obj.version === 'number' ? obj.version : 2;
    if (Array.isArray(obj.items)) {
      const items: ApplicationRecord[] = [];
      for (const item of obj.items) {
        if (item && typeof item === 'object') {
          const normalized = normalizeRecord(item as Record<string, unknown>, sourceVersion);
          if (normalized) items.push(normalized);
        }
      }
      return {
        version: APPLICATION_STORE_VERSION,
        items,
        deletedIds: normalizeDeletedIds(obj.deletedIds),
      };
    }
  }

  return { version: APPLICATION_STORE_VERSION, items: [], deletedIds: {} };
}

export function readApplicationStore(): ApplicationStore {
  if (typeof window === 'undefined') {
    return { version: APPLICATION_STORE_VERSION, items: [], deletedIds: {} };
  }
  try {
    const rawText = localStorage.getItem(APPLICATION_STORE_KEY);
    if (!rawText) return { version: APPLICATION_STORE_VERSION, items: [], deletedIds: {} };
    const parsed: unknown = JSON.parse(rawText);
    const migrated = migrateApplicationStore(parsed);
    const needsPersist =
      Array.isArray(parsed) ||
      (parsed !== null &&
        typeof parsed === 'object' &&
        typeof (parsed as { version?: unknown }).version === 'number' &&
        ((parsed as { version: number }).version < APPLICATION_STORE_VERSION));
    if (needsPersist) {
      localStorage.setItem(APPLICATION_STORE_KEY, JSON.stringify(migrated));
    }
    return migrated;
  } catch {
    return { version: APPLICATION_STORE_VERSION, items: [], deletedIds: {} };
  }
}

export function writeApplicationStore(store: ApplicationStore): void {
  try {
    localStorage.setItem(
      APPLICATION_STORE_KEY,
      JSON.stringify({
        version: APPLICATION_STORE_VERSION,
        items: store.items,
        deletedIds: store.deletedIds ?? {},
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function toLegacySavedEntries(items: ApplicationRecord[]): SavedJobEntry[] {
  return items.map((item) => {
    const status =
      item.legacyStatus ?? mapApplicationStatusToSavedStatus(item.status, item.channel);
    const channel: OutreachChannel =
      item.legacyChannel ?? (item.channel === 'cold pitch' ? 'cold_pitch' : 'portal');
    const appliedIso = `${item.appliedOn}T00:00:00.000Z`;
    return {
      jobId: item.sourceJobId ?? item.id,
      savedAt: item.savedAt ?? appliedIso,
      status,
      notes: item.note ?? '',
      channel,
      sentAt: item.sentAt ?? (item.status !== 'saved' ? appliedIso : undefined),
      repliedAt: item.repliedAt ?? (item.responseOn ? `${item.responseOn}T00:00:00.000Z` : undefined),
      followUpCount: item.followUpCount,
      manualCompany: !item.sourceJobId ? item.company : undefined,
      manualTitle: !item.sourceJobId ? item.role : undefined,
    };
  });
}
