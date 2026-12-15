import type { ApplicationRecord, ApplicationStatus } from '../types';
import { getTodayDateString } from './applicationStore';

/** Suggested cadence constants — always labeled "suggested" in the UI */
export const SUGGESTED_FOLLOW_UP_DAYS = 7;
export const SUGGESTED_GHOSTED_DAYS = 30;

const TERMINAL_STATUSES = new Set<ApplicationStatus>(['offer', 'rejected', 'withdrawn']);

const RESPONSE_STATUSES = new Set<ApplicationStatus>([
  'oa_pending',
  'oa_cleared',
  'interview_pending',
  'interviewed',
  'offer',
]);

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseLocalMidnightMs(ymd: string): number {
  const m = YMD_RE.exec(ymd);
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  }
  const parsed = new Date(ymd);
  if (Number.isNaN(parsed.getTime())) return Number.NaN;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
}

export function getDaysSinceDate(ymd: string, now = new Date()): number {
  const startMs = parseLocalMidnightMs(ymd);
  if (Number.isNaN(startMs)) return 0;
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.max(0, Math.round((todayMs - startMs) / 86_400_000));
}

export function addDaysToDateString(ymd: string, days: number): string {
  const baseMs = parseLocalMidnightMs(ymd);
  if (Number.isNaN(baseMs)) return ymd;
  const target = new Date(baseMs);
  target.setDate(target.getDate() + days);
  return getTodayDateString(target);
}

export function isResponseStatus(status: ApplicationStatus): boolean {
  return RESPONSE_STATUSES.has(status);
}

export function getSuggestedFollowUpDate(record: ApplicationRecord): string | null {
  if (record.status !== 'applied') return null;
  return addDaysToDateString(record.appliedOn, SUGGESTED_FOLLOW_UP_DAYS);
}

export function isFollowUpDue(record: ApplicationRecord, now = new Date()): boolean {
  if (TERMINAL_STATUSES.has(record.status)) return false;
  const today = getTodayDateString(now);
  if (record.nextFollowUpOn && YMD_RE.test(record.nextFollowUpOn)) {
    return today >= record.nextFollowUpOn;
  }
  if (record.status === 'applied') {
    return getDaysSinceDate(record.appliedOn, now) >= SUGGESTED_FOLLOW_UP_DAYS;
  }
  return false;
}

export function isPossiblyGhosted(record: ApplicationRecord, now = new Date()): boolean {
  if (TERMINAL_STATUSES.has(record.status)) return false;
  return getDaysSinceDate(record.statusChangedOn, now) >= SUGGESTED_GHOSTED_DAYS;
}
