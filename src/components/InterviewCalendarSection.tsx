import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import type { ApplicationRecord } from '../types';
import { getTodayDateString } from '../lib/applicationStore';
import {
  buildCalendarEvents,
  buildIcsFileBlob,
  computeInterviewMomentum,
  createScheduleEventId,
  formatReadableDay,
  formatTime12h,
  getNowIsoString,
  getOutcomeLabel,
  getRoundLabel,
  OUTCOME_OPTIONS,
  parseYmdLocal,
  ROUND_TYPE_OPTIONS,
  toYmd,
  type CalendarDayEvent,
  type InterviewOutcome,
  type InterviewRoundType,
  type ScheduledInterview,
} from '../lib/interviewScheduleStore';
import { TactileButton } from './ui';
import {
  BookOpen,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  PenLine,
  Plus,
  Trash2,
  X,
} from 'lucide-react';

export interface InterviewCalendarSectionProps {
  events: ScheduledInterview[];
  applications: ApplicationRecord[];
  onChangeEvents: (updater: (prev: ScheduledInterview[]) => ScheduledInterview[]) => void;
  onOpenPrepForCompany?: (companyName: string) => void;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const EASE_OUT_SNAPPY: [number, number, number, number] = [0.23, 1, 0.32, 1];

interface CalendarCell {
  ymd: string;
  dayNum: number;
  inMonth: boolean;
}

function buildMonthGrid(year: number, monthZeroBased: number): CalendarCell[] {
  const firstOfMonth = new Date(year, monthZeroBased, 1);
  // Monday = 0 ... Sunday = 6
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthZeroBased + 1, 0).getDate();
  const totalCells = startOffset + daysInMonth <= 35 ? 35 : 42;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const d = new Date(year, monthZeroBased, 1 - startOffset + i);
    cells.push({
      ymd: toYmd(d.getFullYear(), d.getMonth(), d.getDate()),
      dayNum: d.getDate(),
      inMonth: d.getMonth() === monthZeroBased,
    });
  }
  return cells;
}

function getToneStyles(tone: CalendarDayEvent['tone']): {
  bg: string;
  border: string;
  fg: string;
} {
  if (tone === 'accent') {
    return { bg: 'var(--accent-soft)', border: 'var(--accent-border)', fg: 'var(--accent-text)' };
  }
  if (tone === 'ok') {
    return { bg: 'var(--ok-bg)', border: 'var(--ok-border)', fg: 'var(--ok-fg)' };
  }
  if (tone === 'warn') {
    return { bg: 'var(--warn-bg)', border: 'var(--warn-border)', fg: 'var(--warn-fg)' };
  }
  return { bg: 'var(--bg-recessed)', border: 'var(--border-subtle)', fg: 'var(--text-secondary)' };
}

export const InterviewCalendarSection: React.FC<InterviewCalendarSectionProps> = ({
  events,
  applications,
  onChangeEvents,
  onOpenPrepForCompany,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const todayYmd = getTodayDateString();
  const todayDate = parseYmdLocal(todayYmd);

  const [viewMode, setViewMode] = useState<'month' | 'agenda'>('month');
  const [cursorYear, setCursorYear] = useState<number>(todayDate.getFullYear());
  const [cursorMonth, setCursorMonth] = useState<number>(todayDate.getMonth());
  const [monthDirection, setMonthDirection] = useState<1 | -1>(1);
  const [selectedYmd, setSelectedYmd] = useState<string>(todayYmd);
  const [showAppliedDates, setShowAppliedDates] = useState<boolean>(false);

  // Schedule / Edit / Debrief form state
  const [isComposerOpen, setIsComposerOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [linkedAppId, setLinkedAppId] = useState<string>('');
  const [company, setCompany] = useState<string>('');
  const [role, setRole] = useState<string>('');
  const [roundType, setRoundType] = useState<InterviewRoundType>('technical');
  const [date, setDate] = useState<string>(todayYmd);
  const [time, setTime] = useState<string>('');
  const [outcome, setOutcome] = useState<InterviewOutcome>('scheduled');
  const [meetingUrl, setMeetingUrl] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [debrief, setDebrief] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);

  const calendarEvents = useMemo(
    () => buildCalendarEvents(events, applications, showAppliedDates),
    [events, applications, showAppliedDates],
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarDayEvent[]>();
    for (const evt of calendarEvents) {
      const list = map.get(evt.date);
      if (list) list.push(evt);
      else map.set(evt.date, [evt]);
    }
    return map;
  }, [calendarEvents]);

  const momentum = useMemo(
    () => computeInterviewMomentum(events, applications, todayYmd),
    [events, applications, todayYmd],
  );

  const monthCells = useMemo(
    () => buildMonthGrid(cursorYear, cursorMonth),
    [cursorYear, cursorMonth],
  );

  const monthLabel = useMemo(
    () =>
      new Date(cursorYear, cursorMonth, 1).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
      }),
    [cursorYear, cursorMonth],
  );

  const selectedDayEvents = eventsByDate.get(selectedYmd) ?? [];

  const handleStepMonth = (delta: 1 | -1) => {
    setMonthDirection(delta);
    const next = new Date(cursorYear, cursorMonth + delta, 1);
    setCursorYear(next.getFullYear());
    setCursorMonth(next.getMonth());
  };

  const handleJumpToday = () => {
    const d = parseYmdLocal(todayYmd);
    const currentKey = cursorYear * 12 + cursorMonth;
    const targetKey = d.getFullYear() * 12 + d.getMonth();
    setMonthDirection(targetKey >= currentKey ? 1 : -1);
    setCursorYear(d.getFullYear());
    setCursorMonth(d.getMonth());
    setSelectedYmd(todayYmd);
  };

  const openNewComposer = (opts?: {
    forDate?: string;
    company?: string;
    role?: string;
    linkedAppId?: string;
    defaultOutcome?: InterviewOutcome;
  }) => {
    setEditingId(null);
    setLinkedAppId(opts?.linkedAppId ?? '');
    setCompany(opts?.company ?? '');
    setRole(opts?.role ?? '');
    setRoundType('technical');
    setDate(opts?.forDate ?? selectedYmd);
    setTime('');
    setOutcome(opts?.defaultOutcome ?? (opts?.forDate && opts.forDate < todayYmd ? 'completed' : 'scheduled'));
    setMeetingUrl('');
    setNotes('');
    setDebrief('');
    setFormError(null);
    setIsComposerOpen(true);
  };

  const openEditComposer = (evt: ScheduledInterview) => {
    setEditingId(evt.id);
    setLinkedAppId(evt.linkedAppId ?? '');
    setCompany(evt.company);
    setRole(evt.role);
    setRoundType(evt.roundType);
    setDate(evt.date);
    setTime(evt.time ?? '');
    setOutcome(evt.outcome);
    setMeetingUrl(evt.meetingUrl ?? '');
    setNotes(evt.notes ?? '');
    setDebrief(evt.debrief ?? '');
    setFormError(null);
    setSelectedYmd(evt.date);
    setIsComposerOpen(true);
  };

  const handleSelectLinkedApp = (appId: string) => {
    setLinkedAppId(appId);
    const matched = applications.find((a) => a.id === appId);
    if (matched) {
      setCompany(matched.company);
      setRole(matched.role);
    }
  };

  const handleSaveEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCompany = company.trim();
    const cleanRole = role.trim() || 'Software Engineer';
    if (!cleanCompany) {
      setFormError('Enter a company name or pick a tracked application.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError('Pick a valid calendar date.');
      return;
    }

    const nowIso = getNowIsoString();
    const cleanUrl = meetingUrl.trim();
    const safeUrl = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : undefined;

    if (editingId) {
      onChangeEvents((prev) =>
        prev.map((item) =>
          item.id === editingId
            ? {
                ...item,
                company: cleanCompany,
                role: cleanRole,
                roundType,
                date,
                time: time.trim() || undefined,
                linkedAppId: linkedAppId || undefined,
                meetingUrl: safeUrl,
                notes: notes.trim() || undefined,
                debrief: debrief.trim() || undefined,
                outcome,
                updatedAt: nowIso,
              }
            : item,
        ),
      );
      toast.success(`Updated ${getRoundLabel(roundType, true)} with ${cleanCompany}`);
    } else {
      const created: ScheduledInterview = {
        id: createScheduleEventId(),
        company: cleanCompany,
        role: cleanRole,
        roundType,
        date,
        time: time.trim() || undefined,
        durationMin: 45,
        linkedAppId: linkedAppId || undefined,
        meetingUrl: safeUrl,
        notes: notes.trim() || undefined,
        debrief: debrief.trim() || undefined,
        outcome,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      onChangeEvents((prev) => [created, ...prev]);
      const d = parseYmdLocal(date);
      setCursorYear(d.getFullYear());
      setCursorMonth(d.getMonth());
      setSelectedYmd(date);
      toast.success(`Scheduled ${getRoundLabel(roundType, true)} — ${cleanCompany}`, {
        action: {
          label: 'Export .ics',
          onClick: () => triggerIcsDownload(created),
        },
      });
    }

    setIsComposerOpen(false);
    setEditingId(null);
    setFormError(null);
  };

  const handleToggleCompleted = (evt: ScheduledInterview) => {
    const nextOutcome: InterviewOutcome =
      evt.outcome === 'completed' || evt.outcome === 'passed' ? 'scheduled' : 'completed';
    const prevOutcome = evt.outcome;
    onChangeEvents((prev) =>
      prev.map((item) =>
        item.id === evt.id
          ? { ...item, outcome: nextOutcome, updatedAt: getNowIsoString() }
          : item,
      ),
    );
    toast.success(
      nextOutcome === 'completed'
        ? `Marked ${evt.company} ${getRoundLabel(evt.roundType, true)} completed`
        : `Re-opened ${evt.company} ${getRoundLabel(evt.roundType, true)}`,
      {
        action: {
          label: 'Undo',
          onClick: () =>
            onChangeEvents((prev) =>
              prev.map((item) =>
                item.id === evt.id ? { ...item, outcome: prevOutcome } : item,
              ),
            ),
        },
      },
    );
  };

  const handleDeleteEvent = (evt: ScheduledInterview) => {
    onChangeEvents((prev) => prev.filter((item) => item.id !== evt.id));
    if (editingId === evt.id) {
      setIsComposerOpen(false);
      setEditingId(null);
    }
    toast(`Removed ${evt.company} ${getRoundLabel(evt.roundType, true)}`, {
      action: {
        label: 'Undo',
        onClick: () => onChangeEvents((prev) => [evt, ...prev]),
      },
    });
  };

  const triggerIcsDownload = (evt: ScheduledInterview) => {
    const blob = buildIcsFileBlob(evt);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = evt.company.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28) || 'interview';
    a.href = url;
    a.download = `jobpilot-${slug}-${evt.date}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported .ics invite for ${evt.company}`);
  };

  const agendaGroups = useMemo(() => {
    const grouped = new Map<string, CalendarDayEvent[]>();
    for (const evt of calendarEvents) {
      const list = grouped.get(evt.date);
      if (list) list.push(evt);
      else grouped.set(evt.date, [evt]);
    }
    return Array.from(grouped.entries());
  }, [calendarEvents]);

  return (
    <div className="space-y-5">
      {/* Top Momentum Strip: Last Interview Given + Next Up + This Week Load */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div
          className="px-4 py-3.5 rounded-lg border flex flex-col justify-between gap-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium" style={{ color: 'var(--text-muted)' }}>
              Last interview given
            </span>
            {momentum.lastInterviewGiven && (
              <span className="font-mono-data" style={{ color: 'var(--ok-fg)' }}>
                {momentum.lastInterviewGiven.daysAgo === 0
                  ? 'Today'
                  : momentum.lastInterviewGiven.daysAgo === 1
                    ? 'Yesterday'
                    : `${momentum.lastInterviewGiven.daysAgo}d ago`}
              </span>
            )}
          </div>
          {momentum.lastInterviewGiven ? (
            <div className="flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                  {momentum.lastInterviewGiven.event.company} ·{' '}
                  {getRoundLabel(momentum.lastInterviewGiven.event.roundType, true)}
                </div>
                <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                  {getOutcomeLabel(momentum.lastInterviewGiven.event.outcome)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => openEditComposer(momentum.lastInterviewGiven!.event)}
                className="text-xs font-medium hover:underline shrink-0"
                style={{ color: 'var(--accent-text)' }}
              >
                {momentum.lastInterviewGiven.event.debrief ? 'Edit debrief' : 'Log debrief'}
              </button>
            </div>
          ) : (
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                None logged yet
              </span>
              <button
                type="button"
                onClick={() => openNewComposer({ forDate: todayYmd, defaultOutcome: 'completed' })}
                className="text-xs font-medium hover:underline shrink-0"
                style={{ color: 'var(--accent-text)' }}
              >
                Log past round
              </button>
            </div>
          )}
        </div>

        <div
          className="px-4 py-3.5 rounded-lg border flex flex-col justify-between gap-2"
          style={{
            backgroundColor: momentum.nextUpcoming ? 'var(--accent-soft)' : 'var(--bg-surface)',
            borderColor: momentum.nextUpcoming ? 'var(--accent-border)' : 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span
              className="font-medium"
              style={{ color: momentum.nextUpcoming ? 'var(--accent-text)' : 'var(--text-muted)' }}
            >
              Next up
            </span>
            {momentum.nextUpcoming && (
              <span className="font-mono-data" style={{ color: 'var(--accent-text)' }}>
                {momentum.nextUpcoming.daysUntil === 0
                  ? 'Today'
                  : momentum.nextUpcoming.daysUntil === 1
                    ? 'Tomorrow'
                    : `In ${momentum.nextUpcoming.daysUntil}d`}
              </span>
            )}
          </div>
          {momentum.nextUpcoming ? (
            <button
              type="button"
              onClick={() => {
                const evt = momentum.nextUpcoming!.event;
                const d = parseYmdLocal(evt.date);
                setCursorYear(d.getFullYear());
                setCursorMonth(d.getMonth());
                setSelectedYmd(evt.date);
              }}
              className="text-left min-w-0 hover:underline"
            >
              <div className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                {momentum.nextUpcoming.event.company} ·{' '}
                {getRoundLabel(momentum.nextUpcoming.event.roundType, true)}
              </div>
              <div className="font-mono-data text-xs" style={{ color: 'var(--text-secondary)' }}>
                {formatReadableDay(momentum.nextUpcoming.event.date)}
                {momentum.nextUpcoming.event.time
                  ? ` · ${formatTime12h(momentum.nextUpcoming.event.time)}`
                  : ''}
              </div>
            </button>
          ) : (
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Clear calendar ahead
              </span>
              <button
                type="button"
                onClick={() => openNewComposer({ forDate: selectedYmd })}
                className="text-xs font-medium hover:underline shrink-0"
                style={{ color: 'var(--accent-text)' }}
              >
                + Schedule
              </button>
            </div>
          )}
        </div>

        <div
          className="px-4 py-3.5 rounded-lg border flex flex-col justify-between gap-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium" style={{ color: 'var(--text-muted)' }}>
              Next 7 days
            </span>
            <span className="font-mono-data" style={{ color: 'var(--text-muted)' }}>
              Local · .ics ready
            </span>
          </div>
          <div className="flex items-baseline gap-3 text-xs">
            <span>
              <strong className="font-mono-data text-sm" style={{ color: 'var(--text-primary)' }}>
                {momentum.next7DaysInterviews}
              </strong>{' '}
              <span style={{ color: 'var(--text-secondary)' }}>
                {momentum.next7DaysInterviews === 1 ? 'round / OA' : 'rounds / OAs'}
              </span>
            </span>
            <span style={{ color: 'var(--border-strong)' }}>·</span>
            <span>
              <strong
                className="font-mono-data text-sm"
                style={{ color: momentum.next7DaysFollowUps > 0 ? 'var(--warn-fg)' : 'var(--text-primary)' }}
              >
                {momentum.next7DaysFollowUps}
              </strong>{' '}
              <span style={{ color: 'var(--text-secondary)' }}>
                {momentum.next7DaysFollowUps === 1 ? 'follow-up' : 'follow-ups'}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Calendar Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {viewMode === 'month' && (
            <>
              <div
                className="inline-flex items-center rounded-md border overflow-hidden"
                style={{
                  borderColor: 'var(--border-default)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <button
                  type="button"
                  onClick={() => handleStepMonth(-1)}
                  aria-label="Previous month"
                  className="inline-flex items-center justify-center min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-transform"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleJumpToday}
                  className="px-3 min-h-11 sm:min-h-8 text-xs font-medium border-x hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-transform"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => handleStepMonth(1)}
                  aria-label="Next month"
                  className="inline-flex items-center justify-center min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-transform"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <h2
                className="font-editorial text-lg sm:text-xl font-bold tracking-tight pl-1"
                style={{ color: 'var(--text-primary)' }}
              >
                {monthLabel}
              </h2>
            </>
          )}
          {viewMode === 'agenda' && (
            <h2
              className="font-editorial text-lg sm:text-xl font-bold tracking-tight"
              style={{ color: 'var(--text-primary)' }}
            >
              Interview &amp; Follow-up Timeline
            </h2>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label
            className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none px-1.5 py-1"
            style={{ color: 'var(--text-secondary)' }}
          >
            <input
              type="checkbox"
              checked={showAppliedDates}
              onChange={(e) => setShowAppliedDates(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>Show applied dates</span>
          </label>

          {/* Sliding segmented control (transitions.dev Recipe #16 via motion layoutId) */}
          <div
            role="group"
            aria-label="Calendar view mode"
            className="inline-flex items-center p-0.5 rounded-md border text-xs"
            style={{
              backgroundColor: 'var(--bg-recessed)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {(['month', 'agenda'] as const).map((mode) => {
              const active = viewMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setViewMode(mode)}
                  className="relative px-3 py-1.5 sm:py-1 rounded-sm font-medium transition-colors"
                  style={{
                    color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="jp-schedule-view-pill"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { duration: 0.2, ease: EASE_OUT_SNAPPY }
                      }
                      className="absolute inset-0 rounded-sm border"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  )}
                  <span className="relative z-10 capitalize">{mode}</span>
                </button>
              );
            })}
          </div>

          <TactileButton
            size="sm"
            onClick={() =>
              openNewComposer({
                forDate: selectedYmd >= todayYmd ? selectedYmd : todayYmd,
                defaultOutcome: 'scheduled',
              })
            }
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Schedule interview</span>
          </TactileButton>
        </div>
      </div>

      {/* Main 12-Col Editorial Split: Calendar / Agenda + Selected Day Planner */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT 8 COLS: MONTH GRID OR AGENDA LIST */}
        <div className="lg:col-span-8">
          {viewMode === 'month' ? (
            <div
              className="rounded-lg border overflow-hidden"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {/* Weekday header */}
              <div
                className="grid grid-cols-7 border-b"
                style={{
                  backgroundColor: 'var(--bg-recessed)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {WEEKDAYS.map((day) => (
                  <div
                    key={day}
                    className="py-2 px-2 text-center text-xs font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {day}
                  </div>
                ))}
              </div>

              {/* Directional month slide (transitions.dev Recipe #08, interruptible) */}
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`${cursorYear}-${cursorMonth}`}
                  initial={
                    prefersReducedMotion
                      ? { opacity: 1 }
                      : { opacity: 0, x: monthDirection * 18 }
                  }
                  animate={{ opacity: 1, x: 0 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, x: monthDirection * -18 }
                  }
                  transition={{ duration: 0.18, ease: EASE_OUT_SNAPPY }}
                  className="grid grid-cols-7"
                >
                  {monthCells.map((cell, idx) => {
                    const dayEvents = eventsByDate.get(cell.ymd) ?? [];
                    const isToday = cell.ymd === todayYmd;
                    const isSelected = cell.ymd === selectedYmd;
                    const isLastCol = idx % 7 === 6;
                    const isLastRow = idx >= monthCells.length - 7;

                    return (
                      <button
                        key={cell.ymd}
                        type="button"
                        onClick={() => setSelectedYmd(cell.ymd)}
                        aria-label={`${formatReadableDay(cell.ymd)}, ${dayEvents.length} ${dayEvents.length === 1 ? 'event' : 'events'}`}
                        aria-pressed={isSelected}
                        className={`text-left align-top p-1.5 sm:p-2 min-h-[76px] sm:min-h-[100px] flex flex-col gap-1 focus-visible:z-10 ${
                          !isLastCol ? 'border-r' : ''
                        } ${!isLastRow ? 'border-b' : ''}`}
                        style={{
                          borderColor: 'var(--border-subtle)',
                          backgroundColor: isSelected
                            ? 'var(--accent-soft)'
                            : !cell.inMonth
                              ? 'var(--bg-recessed)'
                              : 'var(--bg-surface)',
                          opacity: cell.inMonth ? 1 : 0.6,
                        }}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span
                            className={`font-mono-data text-xs inline-flex items-center justify-center rounded-full ${
                              isToday ? 'w-6 h-6 font-semibold' : 'px-1 py-0.5'
                            }`}
                            style={
                              isToday
                                ? {
                                    backgroundColor: 'var(--accent)',
                                    color: 'var(--accent-ink)',
                                  }
                                : {
                                    color: isSelected
                                      ? 'var(--accent-text)'
                                      : 'var(--text-secondary)',
                                    fontWeight: isSelected ? 600 : 500,
                                  }
                            }
                          >
                            {cell.dayNum}
                          </span>
                          {dayEvents.length > 0 && (
                            <span
                              className="sm:hidden h-1.5 w-1.5 rounded-full"
                              style={{
                                backgroundColor: getToneStyles(dayEvents[0].tone).fg,
                              }}
                              aria-hidden="true"
                            />
                          )}
                        </div>

                        {/* Desktop event pills (max 2 + overflow counter) */}
                        <div className="hidden sm:flex flex-col gap-1 w-full min-w-0">
                          {dayEvents.slice(0, 2).map((evt) => {
                            const toneStyle = getToneStyles(evt.tone);
                            return (
                              <span
                                key={evt.id}
                                className="block truncate rounded-xs px-1.5 py-0.5 text-[11px] font-medium border leading-tight"
                                style={{
                                  backgroundColor: toneStyle.bg,
                                  borderColor: toneStyle.border,
                                  color: toneStyle.fg,
                                }}
                                title={`${evt.company} · ${evt.badgeText}${evt.time ? ` (${formatTime12h(evt.time)})` : ''}`}
                              >
                                {evt.time ? `${evt.time} ` : ''}
                                {evt.company}
                              </span>
                            );
                          })}
                          {dayEvents.length > 2 && (
                            <span
                              className="font-mono-data text-[10px] pl-1"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              +{dayEvents.length - 2} more
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </motion.div>
              </AnimatePresence>
            </div>
          ) : (
            <div
              className="rounded-lg border divide-y"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {agendaGroups.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <CalendarIcon className="w-6 h-6 mx-auto" style={{ color: 'var(--text-muted)' }} />
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    No interviews, OAs, or follow-ups scheduled yet.
                  </p>
                  <TactileButton size="sm" onClick={() => openNewComposer({ forDate: todayYmd })}>
                    <Plus className="w-3.5 h-3.5" />
                    <span>Schedule your first round</span>
                  </TactileButton>
                </div>
              ) : (
                agendaGroups.map(([dayYmd, dayList]) => (
                  <div
                    key={dayYmd}
                    className="p-4 flex flex-col sm:flex-row sm:items-start gap-3"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="sm:w-32 shrink-0">
                      <div
                        className="text-xs font-semibold"
                        style={{ color: dayYmd === todayYmd ? 'var(--accent-text)' : 'var(--text-primary)' }}
                      >
                        {dayYmd === todayYmd ? 'Today' : formatReadableDay(dayYmd)}
                      </div>
                      <div className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {dayYmd}
                      </div>
                    </div>
                    <div className="flex-1 space-y-2 min-w-0">
                      {dayList.map((evt) => {
                        const toneStyle = getToneStyles(evt.tone);
                        return (
                          <div
                            key={evt.id}
                            className="px-3 py-2.5 rounded-md border flex flex-wrap items-center justify-between gap-2 text-xs"
                            style={{
                              backgroundColor: 'var(--bg-recessed)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            <div className="min-w-0 flex flex-wrap items-center gap-2">
                              <span
                                className="px-1.5 py-0.5 rounded-xs border text-[11px] font-medium shrink-0"
                                style={{
                                  backgroundColor: toneStyle.bg,
                                  borderColor: toneStyle.border,
                                  color: toneStyle.fg,
                                }}
                              >
                                {evt.badgeText}
                              </span>
                              <span className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                {evt.company}
                              </span>
                              <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                                {evt.role}
                              </span>
                              {evt.time && (
                                <span className="font-mono-data" style={{ color: 'var(--text-muted)' }}>
                                  · {formatTime12h(evt.time)}
                                </span>
                              )}
                            </div>
                            {evt.scheduleEvent && (
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openEditComposer(evt.scheduleEvent!)}
                                  className="font-medium hover:underline"
                                  style={{ color: 'var(--accent-text)' }}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => triggerIcsDownload(evt.scheduleEvent!)}
                                  className="hover:underline"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  .ics
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Quiet Legend */}
          <div
            className="flex flex-wrap items-center gap-4 pt-2.5 text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--accent)' }} />
              <span>Interview</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--warn-fg)' }} />
              <span>OA / Follow-up</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--ok-fg)' }} />
              <span>Completed / Passed</span>
            </span>
          </div>
        </div>

        {/* RIGHT 4 COLS: SELECTED DAY DETAIL & QUICK-SCHEDULE COMPOSER */}
        <aside
          className="lg:col-span-4 rounded-lg border p-4 sm:p-5 space-y-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
            <div>
              <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                {selectedYmd === todayYmd ? `Today · ${formatReadableDay(selectedYmd)}` : formatReadableDay(selectedYmd)}
              </div>
              <div className="font-mono-data text-xs" style={{ color: 'var(--text-muted)' }}>
                {selectedDayEvents.length}{' '}
                {selectedDayEvents.length === 1 ? 'item scheduled' : 'items scheduled'}
              </div>
            </div>
            {!isComposerOpen && (
              <button
                type="button"
                onClick={() => openNewComposer({ forDate: selectedYmd })}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-xs font-medium hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-transform"
                style={{
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            )}
          </div>

          {/* Inline Schedule / Debrief Form (Panel Reveal) */}
          <AnimatePresence initial={false}>
            {isComposerOpen && (
              <motion.form
                key="schedule-composer"
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: EASE_OUT_SNAPPY }}
                onSubmit={handleSaveEvent}
                className="p-3.5 rounded-md border space-y-3"
                style={{
                  backgroundColor: 'var(--bg-recessed)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {editingId ? 'Edit interview / debrief' : 'Schedule interview or OA'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsComposerOpen(false);
                      setEditingId(null);
                      setFormError(null);
                    }}
                    aria-label="Close schedule form"
                    className="p-1 rounded hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {applications.length > 0 && (
                  <div className="space-y-1">
                    <label htmlFor="sched-link-app" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Link tracked application (optional)
                    </label>
                    <select
                      id="sched-link-app"
                      value={linkedAppId}
                      onChange={(e) => handleSelectLinkedApp(e.target.value)}
                      className="jp-input text-xs"
                    >
                      <option value="">— Enter manually —</option>
                      {applications.map((app) => (
                        <option key={app.id} value={app.id}>
                          {app.company} — {app.role}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label htmlFor="sched-company" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Company
                    </label>
                    <input
                      id="sched-company"
                      type="text"
                      required
                      value={company}
                      onChange={(e) => {
                        setCompany(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="e.g. Linear"
                      className="jp-input text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="sched-role" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Role
                    </label>
                    <input
                      id="sched-role"
                      type="text"
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      placeholder="SWE Intern"
                      className="jp-input text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label htmlFor="sched-round" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Round
                    </label>
                    <select
                      id="sched-round"
                      value={roundType}
                      onChange={(e) => setRoundType(e.target.value as InterviewRoundType)}
                      className="jp-input text-xs"
                    >
                      {ROUND_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="sched-outcome" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Status
                    </label>
                    <select
                      id="sched-outcome"
                      value={outcome}
                      onChange={(e) => setOutcome(e.target.value as InterviewOutcome)}
                      className="jp-input text-xs"
                    >
                      {OUTCOME_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label htmlFor="sched-date" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Date
                    </label>
                    <input
                      id="sched-date"
                      type="date"
                      required
                      value={date}
                      onChange={(e) => {
                        const nextDate = e.target.value;
                        setDate(nextDate);
                        if (!editingId && nextDate) {
                          if (nextDate >= todayYmd && outcome === 'completed') {
                            setOutcome('scheduled');
                          }
                        }
                      }}
                      className="jp-input text-xs font-mono-data"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="sched-time" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Time (optional)
                    </label>
                    <input
                      id="sched-time"
                      type="time"
                      value={time}
                      onChange={(e) => setTime(e.target.value)}
                      className="jp-input text-xs font-mono-data"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="sched-url" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Meeting or OA link (optional)
                  </label>
                  <input
                    id="sched-url"
                    type="url"
                    value={meetingUrl}
                    onChange={(e) => setMeetingUrl(e.target.value)}
                    placeholder="https://meet.google.com/…"
                    className="jp-input text-xs font-mono-data"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="sched-notes" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Prep focus / topics
                  </label>
                  <input
                    id="sched-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Postgres indexing, React concurrency"
                    className="jp-input text-xs"
                  />
                </div>

                {(editingId || outcome !== 'scheduled') && (
                  <div className="space-y-1">
                    <label htmlFor="sched-debrief" className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Post-interview debrief (what they asked &amp; takeaways)
                    </label>
                    <textarea
                      id="sched-debrief"
                      rows={2}
                      value={debrief}
                      onChange={(e) => setDebrief(e.target.value)}
                      placeholder="Questions asked, what went well, gaps to review…"
                      className="jp-input text-xs resize-y"
                    />
                  </div>
                )}

                {formError && (
                  <p role="alert" className="text-xs font-medium" style={{ color: 'var(--danger-fg)' }}>
                    {formError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsComposerOpen(false);
                      setEditingId(null);
                    }}
                    className="text-xs font-medium px-2 py-1 hover:underline"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Cancel
                  </button>
                  <TactileButton type="submit" size="sm">
                    <Check className="w-3.5 h-3.5" />
                    <span>{editingId ? 'Save changes' : 'Save to calendar'}</span>
                  </TactileButton>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          {/* Selected Day Event List */}
          {selectedDayEvents.length === 0 ? (
            <div className="py-5 text-center space-y-2.5">
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Nothing scheduled on {formatReadableDay(selectedYmd)}.
              </p>
              {!isComposerOpen && (
                <button
                  type="button"
                  onClick={() => openNewComposer({ forDate: selectedYmd })}
                  className="text-xs font-medium hover:underline"
                  style={{ color: 'var(--accent-text)' }}
                >
                  + Schedule an interview or OA on this day
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {selectedDayEvents.map((evt) => {
                const toneStyle = getToneStyles(evt.tone);
                const sched = evt.scheduleEvent;
                const isDone =
                  sched && (sched.outcome === 'completed' || sched.outcome === 'passed');

                return (
                  <div
                    key={evt.id}
                    className="p-3 rounded-md border space-y-2 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-recessed)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="px-1.5 py-0.5 rounded-xs border text-[11px] font-medium"
                            style={{
                              backgroundColor: toneStyle.bg,
                              borderColor: toneStyle.border,
                              color: toneStyle.fg,
                            }}
                          >
                            {evt.badgeText}
                          </span>
                          {evt.time && (
                            <span
                              className="inline-flex items-center gap-1 font-mono-data text-[11px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Clock className="w-3 h-3" />
                              {formatTime12h(evt.time)}
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                          {evt.company}
                        </div>
                        <div className="truncate" style={{ color: 'var(--text-secondary)' }}>
                          {evt.role}
                        </div>
                      </div>

                      {sched && (
                        <button
                          type="button"
                          onClick={() => handleToggleCompleted(sched)}
                          title={isDone ? 'Mark scheduled' : 'Mark completed'}
                          aria-label={isDone ? `Mark ${sched.company} scheduled` : `Mark ${sched.company} completed`}
                          className="p-1.5 rounded-md border hover:bg-[var(--bg-hover)] active:scale-[0.95] transition-transform shrink-0"
                          style={{
                            borderColor: isDone ? 'var(--ok-border)' : 'var(--border-default)',
                            backgroundColor: isDone ? 'var(--ok-bg)' : 'var(--bg-surface)',
                            color: isDone ? 'var(--ok-fg)' : 'var(--text-muted)',
                          }}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {sched?.notes && (
                      <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        <strong className="font-medium" style={{ color: 'var(--text-primary)' }}>
                          Prep:{' '}
                        </strong>
                        {sched.notes}
                      </p>
                    )}

                    {sched?.debrief && (
                      <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        <strong className="font-medium" style={{ color: 'var(--text-primary)' }}>
                          Debrief:{' '}
                        </strong>
                        {sched.debrief}
                      </p>
                    )}

                    {sched ? (
                      <div
                        className="pt-2 border-t flex flex-wrap items-center gap-x-3 gap-y-1.5"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <button
                          type="button"
                          onClick={() => openEditComposer(sched)}
                          className="inline-flex items-center gap-1 font-medium hover:underline"
                          style={{ color: 'var(--accent-text)' }}
                        >
                          <PenLine className="w-3 h-3" />
                          <span>Edit / debrief</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerIcsDownload(sched)}
                          className="inline-flex items-center gap-1 font-medium hover:underline"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Download className="w-3 h-3" />
                          <span>.ics</span>
                        </button>
                        {sched.meetingUrl && (
                          <a
                            href={sched.meetingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium hover:underline"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <span>Join</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {onOpenPrepForCompany && (
                          <button
                            type="button"
                            onClick={() => onOpenPrepForCompany(sched.company)}
                            className="inline-flex items-center gap-1 font-medium hover:underline"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <BookOpen className="w-3 h-3" />
                            <span>Prep</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteEvent(sched)}
                          aria-label={`Remove ${sched.company} event`}
                          className="ml-auto hover:underline inline-flex items-center gap-1"
                          style={{ color: 'var(--danger-fg)' }}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      evt.application && (
                        <div
                          className="pt-2 border-t flex items-center justify-between gap-2"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <span style={{ color: 'var(--text-muted)' }}>
                            Auto-synced from Applications
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              openNewComposer({
                                forDate: selectedYmd,
                                company: evt.application!.company,
                                role: evt.application!.role,
                                linkedAppId: evt.application!.id,
                              })
                            }
                            className="font-medium hover:underline"
                            style={{ color: 'var(--accent-text)' }}
                          >
                            + Schedule round
                          </button>
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
