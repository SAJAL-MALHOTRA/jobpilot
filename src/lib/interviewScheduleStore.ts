// Local-first Interview & Follow-up Calendar Store + RFC 5545 .ics Generator.
// Zero backend, zero OAuth permissions, 100% browser localStorage.

import type { ApplicationRecord } from '../types';
import { getSuggestedFollowUpDate } from './trackerRules';

export const INTERVIEW_SCHEDULE_STORAGE_KEY = 'jobpilot_interview_schedule_v1';

export type InterviewRoundType =
  | 'oa'
  | 'recruiter'
  | 'technical'
  | 'system_design'
  | 'founder'
  | 'final'
  | 'followup';

export type InterviewOutcome =
  | 'scheduled'
  | 'completed'
  | 'passed'
  | 'waiting'
  | 'rejected';

export interface ScheduledInterview {
  id: string;
  company: string;
  role: string;
  roundType: InterviewRoundType;
  /** YYYY-MM-DD local calendar date */
  date: string;
  /** Optional HH:MM 24h local time */
  time?: string;
  durationMin?: number;
  linkedAppId?: string;
  meetingUrl?: string;
  notes?: string;
  debrief?: string;
  outcome: InterviewOutcome;
  createdAt: string;
  updatedAt: string;
}

export const ROUND_TYPE_OPTIONS: { value: InterviewRoundType; label: string; shortLabel: string }[] = [
  { value: 'technical', label: 'Technical interview', shortLabel: 'Technical' },
  { value: 'oa', label: 'Online Assessment (OA)', shortLabel: 'OA' },
  { value: 'recruiter', label: 'Recruiter screen', shortLabel: 'Recruiter' },
  { value: 'system_design', label: 'System design', shortLabel: 'Sys Design' },
  { value: 'founder', label: 'Founder chat', shortLabel: 'Founder' },
  { value: 'final', label: 'Final / onsite', shortLabel: 'Final' },
  { value: 'followup', label: 'Follow-up reminder', shortLabel: 'Follow-up' },
];

export const OUTCOME_OPTIONS: { value: InterviewOutcome; label: string }[] = [
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'completed', label: 'Completed' },
  { value: 'passed', label: 'Passed' },
  { value: 'waiting', label: 'Waiting on feedback' },
  { value: 'rejected', label: 'Did not advance' },
];

export function getRoundLabel(roundType: InterviewRoundType, short = false): string {
  const found = ROUND_TYPE_OPTIONS.find((o) => o.value === roundType);
  if (!found) return short ? 'Round' : 'Interview';
  return short ? found.shortLabel : found.label;
}

export function getOutcomeLabel(outcome: InterviewOutcome): string {
  return OUTCOME_OPTIONS.find((o) => o.value === outcome)?.label ?? 'Scheduled';
}

export function createScheduleEventId(): string {
  return `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function getNowIsoString(): string {
  return new Date().toISOString();
}

function isValidYmd(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function readInterviewSchedule(): ScheduledInterview[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(INTERVIEW_SCHEDULE_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: ScheduledInterview[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<ScheduledInterview>;
      if (!obj.id || !obj.company || !isValidYmd(obj.date)) continue;
      valid.push({
        id: String(obj.id),
        company: String(obj.company).trim(),
        role: typeof obj.role === 'string' ? obj.role.trim() : 'Software Engineer',
        roundType: ROUND_TYPE_OPTIONS.some((o) => o.value === obj.roundType)
          ? (obj.roundType as InterviewRoundType)
          : 'technical',
        date: obj.date,
        time: typeof obj.time === 'string' && /^\d{2}:\d{2}$/.test(obj.time) ? obj.time : undefined,
        durationMin:
          typeof obj.durationMin === 'number' && obj.durationMin >= 15 && obj.durationMin <= 240
            ? obj.durationMin
            : 45,
        linkedAppId: typeof obj.linkedAppId === 'string' ? obj.linkedAppId : undefined,
        meetingUrl: typeof obj.meetingUrl === 'string' ? obj.meetingUrl : undefined,
        notes: typeof obj.notes === 'string' ? obj.notes : undefined,
        debrief: typeof obj.debrief === 'string' ? obj.debrief : undefined,
        outcome: OUTCOME_OPTIONS.some((o) => o.value === obj.outcome)
          ? (obj.outcome as InterviewOutcome)
          : 'scheduled',
        createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
        updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
      });
    }
    return valid;
  } catch {
    return [];
  }
}

export function writeInterviewSchedule(events: ScheduledInterview[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(INTERVIEW_SCHEDULE_STORAGE_KEY, JSON.stringify(events));
  } catch {
    // ignore storage errors
  }
}

export function clearInterviewSchedule(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(INTERVIEW_SCHEDULE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

// ============================================================================
// UNIFIED CALENDAR PROJECTION (SCHEDULED EVENTS + TRACKED APPLICATIONS)
// ============================================================================

export type CalendarEventKind = 'interview' | 'oa' | 'followup' | 'applied';

export interface CalendarDayEvent {
  id: string;
  kind: CalendarEventKind;
  date: string;
  time?: string;
  company: string;
  role: string;
  badgeText: string;
  tone: 'accent' | 'warn' | 'ok' | 'neutral';
  scheduleEvent?: ScheduledInterview;
  application?: ApplicationRecord;
}

export function toYmd(year: number, monthZeroBased: number, day: number): string {
  const y = String(year);
  const m = String(monthZeroBased + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseYmdLocal(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

export function diffDaysYmd(fromYmd: string, toYmdStr: string): number {
  const a = parseYmdLocal(fromYmd).getTime();
  const b = parseYmdLocal(toYmdStr).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function formatTime12h(hhmm?: string): string {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return '';
  const [hRaw, mRaw] = hhmm.split(':').map(Number);
  const suffix = hRaw >= 12 ? 'PM' : 'AM';
  const h12 = hRaw % 12 === 0 ? 12 : hRaw % 12;
  return `${h12}:${String(mRaw).padStart(2, '0')} ${suffix}`;
}

export function formatReadableDay(ymd: string): string {
  const d = parseYmdLocal(ymd);
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function buildCalendarEvents(
  scheduled: ScheduledInterview[],
  applications: ApplicationRecord[],
  includeAppliedDates: boolean,
): CalendarDayEvent[] {
  const out: CalendarDayEvent[] = [];

  for (const evt of scheduled) {
    const isCompleted = evt.outcome === 'completed' || evt.outcome === 'passed';
    const isRejected = evt.outcome === 'rejected';
    const kind: CalendarEventKind =
      evt.roundType === 'oa' ? 'oa' : evt.roundType === 'followup' ? 'followup' : 'interview';

    let tone: CalendarDayEvent['tone'] = 'accent';
    if (isCompleted) tone = 'ok';
    else if (isRejected) tone = 'neutral';
    else if (kind === 'oa' || kind === 'followup') tone = 'warn';
    else tone = 'accent';

    out.push({
      id: evt.id,
      kind,
      date: evt.date,
      time: evt.time,
      company: evt.company,
      role: evt.role,
      badgeText: getRoundLabel(evt.roundType, true),
      tone,
      scheduleEvent: evt,
    });
  }

  for (const app of applications) {
    const isClosed =
      app.status === 'rejected' || app.status === 'withdrawn' || app.status === 'offer';

    if (!isClosed && app.status !== 'saved') {
      const followDate = app.nextFollowUpOn || getSuggestedFollowUpDate(app);
      if (isValidYmd(followDate)) {
        out.push({
          id: `app_fu_${app.id}`,
          kind: 'followup',
          date: followDate,
          company: app.company || 'Startup',
          role: app.role || 'Role',
          badgeText: 'Follow-up',
          tone: 'warn',
          application: app,
        });
      }
    }

    if (includeAppliedDates && isValidYmd(app.appliedOn)) {
      out.push({
        id: `app_on_${app.id}`,
        kind: 'applied',
        date: app.appliedOn,
        company: app.company || 'Startup',
        role: app.role || 'Role',
        badgeText: app.channel === 'cold pitch' ? 'Pitched' : 'Applied',
        tone: 'neutral',
        application: app,
      });
    }
  }

  // Sort chronologically: date asc, timed events before untimed, interviews before followups
  const kindOrder: Record<CalendarEventKind, number> = {
    interview: 0,
    oa: 1,
    followup: 2,
    applied: 3,
  };

  return out.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.time && b.time && a.time !== b.time) return a.time.localeCompare(b.time);
    if (a.time && !b.time) return -1;
    if (!a.time && b.time) return 1;
    return kindOrder[a.kind] - kindOrder[b.kind];
  });
}

export interface InterviewMomentumSummary {
  lastInterviewGiven: {
    event: ScheduledInterview;
    daysAgo: number;
  } | null;
  nextUpcoming: {
    event: ScheduledInterview;
    daysUntil: number;
  } | null;
  next7DaysInterviews: number;
  next7DaysFollowUps: number;
}

export function computeInterviewMomentum(
  scheduled: ScheduledInterview[],
  applications: ApplicationRecord[],
  todayYmd: string,
): InterviewMomentumSummary {
  const realRounds = scheduled.filter((e) => e.roundType !== 'followup');

  const pastOrGiven = realRounds
    .filter(
      (e) =>
        e.outcome === 'completed' ||
        e.outcome === 'passed' ||
        e.outcome === 'waiting' ||
        e.outcome === 'rejected' ||
        e.date < todayYmd,
    )
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.time ?? '').localeCompare(a.time ?? '');
    });

  const upcoming = realRounds
    .filter((e) => e.outcome === 'scheduled' && e.date >= todayYmd)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.time ?? '23:59').localeCompare(b.time ?? '23:59');
    });

  const last = pastOrGiven[0] ?? null;
  const next = upcoming[0] ?? null;

  let next7DaysInterviews = 0;
  for (const e of upcoming) {
    const delta = diffDaysYmd(todayYmd, e.date);
    if (delta >= 0 && delta <= 7) next7DaysInterviews += 1;
  }

  let next7DaysFollowUps = 0;
  for (const app of applications) {
    if (
      app.status === 'rejected' ||
      app.status === 'withdrawn' ||
      app.status === 'offer' ||
      app.status === 'saved'
    ) {
      continue;
    }
    const followDate = app.nextFollowUpOn || getSuggestedFollowUpDate(app);
    if (isValidYmd(followDate)) {
      const delta = diffDaysYmd(todayYmd, followDate);
      if (delta <= 7) next7DaysFollowUps += 1;
    }
  }

  return {
    lastInterviewGiven: last
      ? { event: last, daysAgo: Math.max(0, diffDaysYmd(last.date, todayYmd)) }
      : null,
    nextUpcoming: next
      ? { event: next, daysUntil: Math.max(0, diffDaysYmd(todayYmd, next.date)) }
      : null,
    next7DaysInterviews,
    next7DaysFollowUps,
  };
}

// ============================================================================
// PURE CLIENT-SIDE RFC 5545 .ICS CALENDAR EXPORT (ZERO OAUTH / 0 KB UPLOADED)
// ============================================================================

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function buildIcsFileBlob(event: ScheduledInterview): Blob {
  const now = new Date();
  const dtStamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;
  const ymdCompact = event.date.replace(/-/g, '');
  const summary = `${getRoundLabel(event.roundType, false)} — ${event.company} (${event.role})`;

  const descParts = [
    `Company: ${event.company}`,
    `Role: ${event.role}`,
    `Round: ${getRoundLabel(event.roundType, false)}`,
  ];
  if (event.meetingUrl) descParts.push(`Link: ${event.meetingUrl}`);
  if (event.notes) descParts.push(`Prep notes: ${event.notes}`);
  descParts.push('Created locally in JobPilot (0 KB uploaded)');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//JobPilot//Interview Schedule//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${event.id}@jobpilot.local`,
    `DTSTAMP:${dtStamp}`,
  ];

  if (event.time && /^\d{2}:\d{2}$/.test(event.time)) {
    const [hh, mm] = event.time.split(':').map(Number);
    const start = parseYmdLocal(event.date);
    start.setHours(hh, mm, 0, 0);
    const end = new Date(start.getTime() + (event.durationMin ?? 45) * 60_000);
    const fmtLocal = (d: Date) =>
      `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}T${pad2(d.getHours())}${pad2(d.getMinutes())}00`;
    lines.push(`DTSTART:${fmtLocal(start)}`);
    lines.push(`DTEND:${fmtLocal(end)}`);
  } else {
    const nextDay = parseYmdLocal(event.date);
    nextDay.setDate(nextDay.getDate() + 1);
    const endYmd = `${nextDay.getFullYear()}${pad2(nextDay.getMonth() + 1)}${pad2(nextDay.getDate())}`;
    lines.push(`DTSTART;VALUE=DATE:${ymdCompact}`);
    lines.push(`DTEND;VALUE=DATE:${endYmd}`);
  }

  lines.push(`SUMMARY:${escapeIcsText(summary)}`);
  lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`);
  if (event.meetingUrl) {
    lines.push(`LOCATION:${escapeIcsText(event.meetingUrl)}`);
  }
  lines.push('END:VEVENT', 'END:VCALENDAR');

  return new Blob([`${lines.join('\r\n')}\r\n`], { type: 'text/calendar;charset=utf-8' });
}
