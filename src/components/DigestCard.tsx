import React, { useMemo, useState } from 'react';
import type { CandidateResume, JobMatchResult } from '../types';
import { isPlatformApiConfigured } from '../lib/platformClient';
import { Bell, Check, ChevronDown, ChevronUp, ExternalLink, Mail, ShieldCheck } from 'lucide-react';

export interface DigestSubscription {
  email: string;
  region: 'india' | 'india_global' | 'all';
  frequency: 'daily' | 'twice_weekly';
  skills: string[];
}

export interface DigestCardProps {
  candidate: CandidateResume | null;
  topMatches: JobMatchResult[];
  onSubscribe?: (
    sub: DigestSubscription,
  ) => Promise<{ ok: boolean; mode: 'api' | 'local'; message?: string }>;
}

const LS_DIGEST_KEY = 'jobpilot_v3_digest_subscription';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const REGION_OPTIONS: { value: DigestSubscription['region']; label: string }[] = [
  { value: 'india', label: 'India' },
  { value: 'india_global', label: 'India / Worldwide' },
  { value: 'all', label: 'All global' },
];

const FREQUENCY_OPTIONS: { value: DigestSubscription['frequency']; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'twice_weekly', label: 'Twice weekly' },
];

function loadSavedDigest(): DigestSubscription | null {
  try {
    const raw = localStorage.getItem(LS_DIGEST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DigestSubscription>;
    if (
      typeof parsed.email === 'string' &&
      (parsed.region === 'india' || parsed.region === 'india_global' || parsed.region === 'all') &&
      (parsed.frequency === 'daily' || parsed.frequency === 'twice_weekly')
    ) {
      return {
        email: parsed.email,
        region: parsed.region,
        frequency: parsed.frequency,
        skills: Array.isArray(parsed.skills) ? parsed.skills.filter((s): s is string => typeof s === 'string') : [],
      };
    }
  } catch {
    // Ignore corrupted storage
  }
  return null;
}

function saveLocalDigest(sub: DigestSubscription): void {
  try {
    localStorage.setItem(LS_DIGEST_KEY, JSON.stringify(sub));
  } catch {
    // Storage quota or private browsing
  }
}

function clearLocalDigest(): void {
  try {
    localStorage.removeItem(LS_DIGEST_KEY);
  } catch {
    // Ignore
  }
}

function buildPlainTextPreview(
  recipientEmail: string,
  region: DigestSubscription['region'],
  frequency: DigestSubscription['frequency'],
  matches: JobMatchResult[],
  candidateSkills: string[],
): string {
  const regionLabel =
    region === 'india' ? 'India' : region === 'india_global' ? 'India / Worldwide' : 'All global';
  const freqLabel = frequency === 'daily' ? 'Daily' : 'Twice weekly';
  const featured = matches.slice(0, 3);
  const strongCount = featured.filter((m) => m.tier === 'strong').length;

  const header = [
    `From: JobPilot Match Digest <digest@jobpilot.dev> (preview template)`,
    `To: ${recipientEmail.trim() || 'you@example.com'}`,
    `Subject: ${
      featured.length > 0
        ? `[JobPilot] ${strongCount > 0 ? `${strongCount} Strong Fit` : `${featured.length} Top`} startup ${
            featured.length === 1 ? 'role' : 'roles'
          } (${regionLabel})`
        : `[JobPilot] No email sent today — 0 Strong Fit roles matched`
    }`,
    `------------------------------------------------------------`,
    ``,
  ];

  if (featured.length === 0) {
    return [
      ...header,
      `No Strong Fit roles matched your stack in the ${regionLabel} feed today.`,
      `Because digests only fire when a Strong Fit matches, this edition would be skipped.`,
      ``,
      `Tracked filter: ${regionLabel} · ${freqLabel}`,
    ].join('\n');
  }

  const lines: string[] = [
    ...header,
    `Top ${featured.length} startup roles matching your stack`,
    candidateSkills.length > 0
      ? `(${candidateSkills.slice(0, 5).join(', ')}) in ${regionLabel}:`
      : `in ${regionLabel}:`,
    ``,
  ];

  featured.forEach((m, idx) => {
    const locationPart = m.job.remote ? `${m.job.location} (Remote)` : m.job.location;
    const salaryPart = m.job.salary ? ` · ${m.job.salary}` : '';
    lines.push(`${idx + 1}. ${m.job.company} — ${m.job.title}`);
    lines.push(`   Fit: ${m.score}% (${m.tierLabel}) · ${locationPart}${salaryPart}`);
    if (m.matchedSkills.length > 0) {
      lines.push(`   Matched: ${m.matchedSkills.slice(0, 5).join(', ')}`);
    }
    if (m.missingSkills.length > 0) {
      lines.push(`   Missing: ${m.missingSkills.slice(0, 3).join(', ')}`);
    }
    lines.push(
      `   Apply: ${m.job.contactEmail ? `Direct email ${m.job.contactEmail}` : m.job.link || m.job.sourceUrl}`,
    );
    lines.push(``);
  });

  lines.push(`------------------------------------------------------------`);
  lines.push(`Cadence: ${freqLabel} · Zero sponsored slots · 1-click unsubscribe`);

  return lines.join('\n');
}

export const DigestCard: React.FC<DigestCardProps> = ({
  candidate,
  topMatches,
  onSubscribe,
}) => {
  const apiLive = isPlatformApiConfigured();
  const [savedSub, setSavedSub] = useState<DigestSubscription | null>(() => loadSavedDigest());
  const [email, setEmail] = useState<string>(() => {
    const saved = loadSavedDigest();
    return saved?.email ?? candidate?.email ?? '';
  });
  const [emailEdited, setEmailEdited] = useState<boolean>(() => loadSavedDigest() !== null);
  const [region, setRegion] = useState<DigestSubscription['region']>(
    () => loadSavedDigest()?.region ?? 'india_global',
  );
  const [frequency, setFrequency] = useState<DigestSubscription['frequency']>(
    () => loadSavedDigest()?.frequency ?? 'daily',
  );
  const [isEditing, setIsEditing] = useState<boolean>(() => loadSavedDigest() === null);
  const [showPreview, setShowPreview] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const effectiveEmail = emailEdited ? email : email || candidate?.email || '';
  const trackedSkills = useMemo(() => candidate?.skills ?? [], [candidate]);

  const previewText = useMemo(
    () =>
      buildPlainTextPreview(
        effectiveEmail,
        region,
        frequency,
        topMatches,
        trackedSkills,
      ),
    [effectiveEmail, region, frequency, topMatches, trackedSkills],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiLive) return;
    const cleanedEmail = effectiveEmail.trim().toLowerCase();
    if (!EMAIL_RE.test(cleanedEmail)) {
      setErrorMsg('Enter a valid email address so we know where to send Strong Fit alerts.');
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);

    const payload: DigestSubscription = {
      email: cleanedEmail,
      region,
      frequency,
      skills: trackedSkills,
    };

    try {
      if (onSubscribe) {
        const res = await onSubscribe(payload);
        if (!res.ok) {
          setErrorMsg(res.message ?? 'Could not save digest preference right now.');
          return;
        }
        saveLocalDigest(payload);
        setSavedSub(payload);
        setIsEditing(false);
        setStatusNote(
          res.message ??
            (res.mode === 'api'
              ? 'Subscribed — alerts active when a Strong Fit posts.'
              : 'Saved locally only.'),
        );
      }
    } catch {
      setErrorMsg('Something went wrong saving your digest preference.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnsubscribe = () => {
    clearLocalDigest();
    setSavedSub(null);
    setStatusNote(null);
    setIsEditing(true);
  };

  return (
    <section
      aria-label="Match Email Digest"
      className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm p-5 sm:p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--warn-bg)] text-[var(--warn-fg)] border border-[var(--warn-border)] text-xs font-medium">
            <Bell className="w-3.5 h-3.5" />
            <span>{apiLive ? 'Match email digest' : 'Email alerts · Coming soon on static hosting'}</span>
          </div>
          <h3 className="text-lg sm:text-xl font-semibold tracking-tight text-[var(--text-primary)] leading-snug">
            {apiLive
              ? 'Only emailed when at least 1 Strong Fit role goes live.'
              : 'Automated email digests are not live on GitHub Pages yet.'}
          </h3>
        </div>

        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-strong)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 transition-colors shrink-0"
        >
          <Mail className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          <span>{showPreview ? 'Hide email preview' : 'Preview plain-text format'}</span>
          {showPreview ? <ChevronUp className="w-3.5 h-3.5 text-[var(--text-muted)]" /> : <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
        </button>
      </div>

      {/* Static Hosting Honest Notice (no fake "Digest active" form) */}
      {!apiLive ? (
        <div className="p-4 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
          <div className="space-y-1">
            <p className="leading-relaxed">
              No email server or scheduled cron is connected to this static GitHub Pages build, so
              emails are not sent from here. You can inspect the plain-text digest preview using
              today&apos;s live feed, or self-host the optional <code className="font-mono-data">api/digest</code>{' '}
              route with Supabase + Resend.
            </p>
          </div>
          <a
            href="https://github.com/SAJAL-MALHOTRA/jobpilot#optional-backend-supabase--resend"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] font-medium shrink-0 transition-colors"
          >
            <span>Self-host guide</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      ) : savedSub && !isEditing ? (
        <div className="p-4 rounded-2xl bg-[var(--ok-bg)] border border-[var(--ok-border)] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 text-xs">
            <div className="inline-flex items-center gap-1.5 font-semibold text-[var(--ok-fg)]">
              <Check className="w-3.5 h-3.5" />
              <span>Digest active for {savedSub.email}</span>
            </div>
            <p className="text-[var(--text-secondary)]">
              Region:{' '}
              <strong className="font-medium text-[var(--text-primary)]">
                {REGION_OPTIONS.find((r) => r.value === savedSub.region)?.label}
              </strong>{' '}
              · Cadence:{' '}
              <strong className="font-medium text-[var(--text-primary)]">
                {FREQUENCY_OPTIONS.find((f) => f.value === savedSub.frequency)?.label}
              </strong>
              {statusNote ? ` · ${statusNote}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] font-medium transition-colors"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={handleUnsubscribe}
              className="px-3 py-1.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--warn-fg)] hover:bg-[var(--warn-bg)] font-medium transition-colors"
            >
              Pause
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-5">
              <label htmlFor="digest-email" className="sr-only">
                Email address
              </label>
              <input
                id="digest-email"
                type="email"
                value={effectiveEmail}
                onChange={(e) => {
                  setEmailEdited(true);
                  setEmail(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="you@domain.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] focus:border-[var(--accent-text)] focus:ring-2 focus:ring-blue-500/15 bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-all"
                required
              />
            </div>

            <div className="md:col-span-3">
              <label htmlFor="digest-region" className="sr-only">
                Region preference
              </label>
              <select
                id="digest-region"
                value={region}
                onChange={(e) => setRegion(e.target.value as DigestSubscription['region'])}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] focus:border-[var(--accent-text)] focus:ring-2 focus:ring-blue-500/15 bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] outline-none transition-all"
              >
                {REGION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="digest-frequency" className="sr-only">
                Digest frequency
              </label>
              <select
                id="digest-frequency"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as DigestSubscription['frequency'])}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] focus:border-[var(--accent-text)] focus:ring-2 focus:ring-blue-500/15 bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] outline-none transition-all"
              >
                {FREQUENCY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 text-sm font-semibold shadow-sm transition-colors"
              >
                {submitting ? 'Saving…' : 'Enable alerts'}
              </button>
            </div>
          </div>

          {errorMsg && (
            <p className="text-xs text-[var(--warn-fg)] bg-[var(--warn-bg)] border border-[var(--warn-border)] rounded-xl px-3.5 py-2 font-medium">
              {errorMsg}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[var(--ok-fg)] shrink-0" />
              <span>
                Plain-text only · zero recruiter spam
                {trackedSkills.length > 0
                  ? ` · tracking ${trackedSkills.slice(0, 4).join(', ')}${
                      trackedSkills.length > 4 ? ` +${trackedSkills.length - 4}` : ''
                    }`
                  : ''}
              </span>
            </span>
          </div>
        </form>
      )}

      {/* Toggleable Plain-Text Email Preview */}
      {showPreview && (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] overflow-hidden animate-paper-reveal">
          <div className="px-4 py-2.5 bg-[var(--bg-recessed)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[var(--text-muted)]">
            <span>Plain-text email preview · Top {Math.min(3, topMatches.length)} matches</span>
            <span className="text-[var(--text-muted)]">Preview only · no email sent</span>
          </div>
          <pre className="p-4 sm:p-5 text-xs font-mono-data text-[var(--text-secondary)] bg-[var(--bg-surface)] leading-relaxed overflow-x-auto whitespace-pre-wrap">
            {previewText}
          </pre>
        </div>
      )}
    </section>
  );
};
