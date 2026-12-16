import type {
  ApplicationChannel,
  ApplicationRecord,
  ApplicationStatus,
  ApplicationStore,
  CandidateResume,
} from '../types';
import {
  APPLICATION_STORE_VERSION,
  isValidIsoTimestamp,
  migrateApplicationStore,
} from './applicationStore';

export const PORTABLE_SNAPSHOT_VERSION = 1;

export interface PortableProfileSummary {
  senderName?: string;
  skills?: string[];
  yearsOfExperience?: number | null;
  locations?: string[];
}

export interface JobPilotSnapshotV1 {
  schemaVersion: 1;
  exportedAt: string;
  applications: ApplicationStore;
  profileSummary?: PortableProfileSummary;
}

export type SnapshotValidationResult =
  | { ok: true; snapshot: JobPilotSnapshotV1; isLegacyImport: boolean }
  | { ok: false; errors: string[] };

export interface PortableMergePreview {
  added: number;
  updated: number;
  unchanged: number;
  tombstoned: number;
  skippedDeleted: number;
  mergedStore: ApplicationStore;
  senderNameToApply?: string;
  preservedLocalResume: boolean;
}

const VALID_CHANNELS = new Set<ApplicationChannel>(['portal', 'cold pitch', 'referral', 'campus']);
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
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export function exportPortableSnapshot(
  store: ApplicationStore,
  candidate: CandidateResume | null,
  senderName: string,
): JobPilotSnapshotV1 {
  const trimmedName = senderName.trim() || candidate?.senderName?.trim() || undefined;
  const profileSummary: PortableProfileSummary | undefined =
    trimmedName || (candidate && candidate.skills.length > 0)
      ? {
          senderName: trimmedName,
          skills: candidate ? [...candidate.skills] : undefined,
          yearsOfExperience: candidate ? candidate.yearsOfExperience : undefined,
          locations: candidate && candidate.locations.length > 0 ? [...candidate.locations] : undefined,
        }
      : undefined;

  return {
    schemaVersion: PORTABLE_SNAPSHOT_VERSION,
    exportedAt: new Date().toISOString(),
    applications: {
      version: APPLICATION_STORE_VERSION,
      items: store.items,
      deletedIds: store.deletedIds ?? {},
    },
    ...(profileSummary ? { profileSummary } : {}),
  };
}

function validateRecordShape(raw: unknown, idx: number, errors: string[]): void {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push(`items[${idx}] must be an object.`);
    return;
  }
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) {
    errors.push(`items[${idx}].id must be a non-empty string.`);
  }
  if (typeof r.channel !== 'string' || !VALID_CHANNELS.has(r.channel as ApplicationChannel)) {
    errors.push(`items[${idx}].channel must be portal, cold pitch, referral, or campus.`);
  }
  if (typeof r.status !== 'string' || !VALID_STATUSES.has(r.status as ApplicationStatus)) {
    errors.push(`items[${idx}].status is not a valid application stage.`);
  }
  if (typeof r.appliedOn !== 'string' || !YMD_RE.test(r.appliedOn)) {
    errors.push(`items[${idx}].appliedOn must be a YYYY-MM-DD date.`);
  }
  if (typeof r.statusChangedOn !== 'string' || !YMD_RE.test(r.statusChangedOn)) {
    errors.push(`items[${idx}].statusChangedOn must be a YYYY-MM-DD date.`);
  }
  if (r.nextFollowUpOn !== undefined && (typeof r.nextFollowUpOn !== 'string' || !YMD_RE.test(r.nextFollowUpOn))) {
    errors.push(`items[${idx}].nextFollowUpOn must be a YYYY-MM-DD date.`);
  }
  if (r.responseOn !== undefined && (typeof r.responseOn !== 'string' || !YMD_RE.test(r.responseOn))) {
    errors.push(`items[${idx}].responseOn must be a YYYY-MM-DD date.`);
  }
  if (r.updatedAt !== undefined && !isValidIsoTimestamp(r.updatedAt)) {
    errors.push(`items[${idx}].updatedAt must be a valid ISO timestamp.`);
  }
}

export function validatePortableSnapshot(raw: unknown): SnapshotValidationResult {
  const errors: string[] = [];

  if (!raw || typeof raw !== 'object') {
    return { ok: false, errors: ['File must contain a valid JSON object (or legacy JobPilot array).'] };
  }

  // Allow legacy v1 array exports gracefully
  if (Array.isArray(raw)) {
    const validLegacy = raw.every(
      (item) => item && typeof item === 'object' && typeof (item as { jobId?: unknown }).jobId === 'string',
    );
    if (!validLegacy) {
      return { ok: false, errors: ['Legacy array contains entries without a valid jobId string.'] };
    }
    return {
      ok: true,
      isLegacyImport: true,
      snapshot: {
        schemaVersion: PORTABLE_SNAPSHOT_VERSION,
        exportedAt: new Date().toISOString(),
        applications: migrateApplicationStore(raw),
      },
    };
  }

  const obj = raw as Record<string, unknown>;

  // Direct ApplicationStore v2/v3 dump without outer envelope
  if ('items' in obj && !('schemaVersion' in obj)) {
    if (!Array.isArray(obj.items)) {
      return { ok: false, errors: ['Store "items" field must be an array.'] };
    }
    obj.items.forEach((item, idx) => validateRecordShape(item, idx, errors));
    if (errors.length > 0) return { ok: false, errors: errors.slice(0, 6) };
    return {
      ok: true,
      isLegacyImport: (typeof obj.version === 'number' ? obj.version : 2) < APPLICATION_STORE_VERSION,
      snapshot: {
        schemaVersion: PORTABLE_SNAPSHOT_VERSION,
        exportedAt: new Date().toISOString(),
        applications: migrateApplicationStore(obj),
      },
    };
  }

  // Standard JobPilotSnapshotV1 envelope
  if (obj.schemaVersion !== PORTABLE_SNAPSHOT_VERSION) {
    errors.push(
      `Unsupported schemaVersion (${String(obj.schemaVersion)}). Expected ${PORTABLE_SNAPSHOT_VERSION}.`,
    );
  }
  if (!isValidIsoTimestamp(obj.exportedAt)) {
    errors.push('Snapshot "exportedAt" must be a valid ISO timestamp.');
  }
  const apps = obj.applications as Record<string, unknown> | undefined;
  if (!apps || typeof apps !== 'object' || !Array.isArray(apps.items)) {
    errors.push('Snapshot "applications.items" must be an array.');
  } else {
    apps.items.forEach((item, idx) => validateRecordShape(item, idx, errors));
    if (apps.deletedIds !== undefined) {
      if (!apps.deletedIds || typeof apps.deletedIds !== 'object' || Array.isArray(apps.deletedIds)) {
        errors.push('Snapshot "applications.deletedIds" must be an object mapping IDs to ISO timestamps.');
      } else {
        for (const [k, v] of Object.entries(apps.deletedIds as Record<string, unknown>)) {
          if (!isValidIsoTimestamp(v)) {
            errors.push(`deletedIds["${k}"] must be a valid ISO timestamp.`);
            break;
          }
        }
      }
    }
  }

  if (obj.profileSummary !== undefined) {
    if (!obj.profileSummary || typeof obj.profileSummary !== 'object' || Array.isArray(obj.profileSummary)) {
      errors.push('Snapshot "profileSummary" must be an object when provided.');
    } else {
      const ps = obj.profileSummary as Record<string, unknown>;
      if (ps.senderName !== undefined && typeof ps.senderName !== 'string') {
        errors.push('profileSummary.senderName must be a string.');
      }
      if (ps.skills !== undefined && (!Array.isArray(ps.skills) || !ps.skills.every((s) => typeof s === 'string'))) {
        errors.push('profileSummary.skills must be an array of strings.');
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors: errors.slice(0, 6) };
  }

  const normalizedStore = migrateApplicationStore(apps);
  const rawProfile = obj.profileSummary as PortableProfileSummary | undefined;
  const profileSummary: PortableProfileSummary | undefined = rawProfile
    ? {
        senderName: rawProfile.senderName?.trim() || undefined,
        skills: rawProfile.skills ? [...rawProfile.skills] : undefined,
        yearsOfExperience:
          typeof rawProfile.yearsOfExperience === 'number' || rawProfile.yearsOfExperience === null
            ? rawProfile.yearsOfExperience
            : undefined,
        locations: Array.isArray(rawProfile.locations)
          ? rawProfile.locations.filter((l): l is string => typeof l === 'string')
          : undefined,
      }
    : undefined;

  return {
    ok: true,
    isLegacyImport: (typeof apps?.version === 'number' ? apps.version : 2) < APPLICATION_STORE_VERSION,
    snapshot: {
      schemaVersion: PORTABLE_SNAPSHOT_VERSION,
      exportedAt: obj.exportedAt as string,
      applications: normalizedStore,
      ...(profileSummary ? { profileSummary } : {}),
    },
  };
}

function getRecordTimestampMs(record: ApplicationRecord): number {
  const ts =
    record.updatedAt ??
    record.repliedAt ??
    record.sentAt ??
    record.savedAt ??
    `${record.statusChangedOn}T00:00:00.000Z`;
  const parsed = Date.parse(ts);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function areRecordsEqual(a: ApplicationRecord, b: ApplicationRecord): boolean {
  return (
    a.id === b.id &&
    a.company === b.company &&
    a.role === b.role &&
    a.kind === b.kind &&
    (a.link ?? '') === (b.link ?? '') &&
    (a.sourceJobId ?? '') === (b.sourceJobId ?? '') &&
    a.channel === b.channel &&
    a.appliedOn === b.appliedOn &&
    a.status === b.status &&
    a.statusChangedOn === b.statusChangedOn &&
    (a.nextFollowUpOn ?? '') === (b.nextFollowUpOn ?? '') &&
    (a.responseOn ?? '') === (b.responseOn ?? '') &&
    (a.note ?? '') === (b.note ?? '') &&
    (a.confirmation ?? 'confirmed') === (b.confirmation ?? 'confirmed') &&
    (a.replyAttribution ?? '') === (b.replyAttribution ?? '') &&
    (a.followUpCount ?? 0) === (b.followUpCount ?? 0)
  );
}

/**
 * Deterministic, idempotent merge preview using stable attempt IDs, ISO `updatedAt` timestamps,
 * and `deletedIds` tombstones. Importing the same snapshot twice yields zero changes.
 */
export function previewPortableMerge(
  currentStore: ApplicationStore,
  currentCandidate: CandidateResume | null,
  currentSenderName: string,
  snapshot: JobPilotSnapshotV1,
  isLegacyImport = false,
): PortableMergePreview {
  const localDeleted = { ...(currentStore.deletedIds ?? {}) };
  const incomingDeleted = snapshot.applications.deletedIds ?? {};

  // Merge tombstone map keeping the latest deletion timestamp per ID
  const mergedDeleted: Record<string, string> = { ...localDeleted };
  for (const [id, iso] of Object.entries(incomingDeleted)) {
    const prevIso = mergedDeleted[id];
    if (!prevIso || Date.parse(iso) > Date.parse(prevIso)) {
      mergedDeleted[id] = iso;
    }
  }

  const byId = new Map<string, ApplicationRecord>();
  for (const item of currentStore.items) {
    byId.set(item.id, item);
  }

  let added = 0;
  let updated = 0;
  let unchanged = 0;
  let tombstoned = 0;
  let skippedDeleted = 0;

  // Apply incoming tombstones against existing local records
  for (const [deletedId, deletedIso] of Object.entries(incomingDeleted)) {
    const existing = byId.get(deletedId);
    if (!existing) continue;
    const deletedMs = Date.parse(deletedIso);
    const localMs = getRecordTimestampMs(existing);
    if (deletedMs >= localMs) {
      byId.delete(deletedId);
      tombstoned += 1;
    } else {
      // Local record was edited more recently than tombstone — revive it
      delete mergedDeleted[deletedId];
    }
  }

  // Merge incoming records
  for (const incoming of snapshot.applications.items) {
    const incomingMs = getRecordTimestampMs(incoming);

    // Check if locally deleted more recently than incoming edit (prevents resurrection)
    const localDelIso = localDeleted[incoming.id];
    if (localDelIso && Date.parse(localDelIso) >= incomingMs) {
      skippedDeleted += 1;
      continue;
    }

    // Match by stable ID first; only fall back to exact (sourceJobId + channel) for legacy imports
    let targetId = incoming.id;
    let existing = byId.get(targetId);
    if (!existing && isLegacyImport && incoming.sourceJobId && incoming.id === incoming.sourceJobId) {
      const legacyMatch = Array.from(byId.values()).find(
        (r) => r.sourceJobId === incoming.sourceJobId && r.channel === incoming.channel,
      );
      if (legacyMatch) {
        targetId = legacyMatch.id;
        existing = legacyMatch;
      }
    }

    if (!existing) {
      byId.set(incoming.id, incoming);
      // Clear any older tombstone if record was recreated/updated later
      if (mergedDeleted[incoming.id] && incomingMs > Date.parse(mergedDeleted[incoming.id])) {
        delete mergedDeleted[incoming.id];
      }
      added += 1;
      continue;
    }

    const normalizedIncoming = targetId === incoming.id ? incoming : { ...incoming, id: targetId };
    if (areRecordsEqual(existing, normalizedIncoming)) {
      unchanged += 1;
      continue;
    }

    const localMs = getRecordTimestampMs(existing);
    if (incomingMs > localMs) {
      byId.set(targetId, normalizedIncoming);
      updated += 1;
    } else {
      unchanged += 1;
    }
  }

  const mergedItems = Array.from(byId.values()).sort((a, b) => {
    const dateDiff = b.appliedOn.localeCompare(a.appliedOn);
    if (dateDiff !== 0) return dateDiff;
    return getRecordTimestampMs(b) - getRecordTimestampMs(a);
  });

  // Non-destructive profile merge: never overwrites richer local CandidateResume (rawText/roles/bullets)
  const incomingName = snapshot.profileSummary?.senderName?.trim();
  const senderNameToApply =
    incomingName && !currentSenderName.trim() ? incomingName : undefined;

  return {
    added,
    updated,
    unchanged,
    tombstoned,
    skippedDeleted,
    mergedStore: {
      version: APPLICATION_STORE_VERSION,
      items: mergedItems,
      deletedIds: mergedDeleted,
    },
    senderNameToApply,
    preservedLocalResume: Boolean(currentCandidate),
  };
}
