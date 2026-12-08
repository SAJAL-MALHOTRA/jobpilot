import React, { useMemo, useState } from 'react';
import type { CandidateResume, JobMatchResult } from '../types';
import { Bell, Check, ChevronDown, ChevronUp, Mail, ShieldCheck } from 'lucide-react';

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
    `From: JobPilot Honest Digest <digest@jobpilot.dev>`,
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
      `Because we never pad digests with filler, JobPilot skips sending`,
      `this edition automatically.`,
      ``,
      `Tracked filter: ${regionLabel} · ${freqLabel}`,
    ].join('\n');
  }

  const lines: string[] = [
    ...header,
    `Here are the top ${featured.length} verified roles matching your stack`,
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
              : 'Saved locally in this browser.'),
        );
      } else {
        saveLocalDigest(payload);
        setSavedSub(payload);
        setIsEditing(false);
        setStatusNote('Saved locally in this browser.');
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
      aria-label="Honest Match Digest"
      className="rounded-md bg-[#FDFBF7] border border-[#E2DDD3] border-l-4 border-l-[#0F5132] p-4 sm:p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono-data uppercase tracking-widest text-[#0F5132] font-semibold">
            <Bell className="w-3.5 h-3.5" />
            <span>Honest Match Digest</span>
          </div>
          <h3 className="font-editorial text-2xl sm:text-[26px] text-[#141413] leading-tight">
            Only emailed when at least 1 Strong Fit role goes live. Never filler.
          </h3>
        </div>

        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          className="px-3 py-1.5 rounded border border-[#D6D0C4] bg-white hover:border-[#141413] text-xs font-medium text-[#141413] inline-flex items-center gap-1.5 transition-colors shrink-0"
        >
          <Mail className="w-3.5 h-3.5 text-[#57534E]" />
          <span>{showPreview ? 'Hide email preview' : 'Preview today’s plain-text email'}</span>
          {showPreview ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Subscribed Summary OR Form */}
      {savedSub && !isEditing ? (
        <div className="p-3.5 rounded bg-[#E8F3EC]/70 border border-[#0F5132]/25 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 text-xs">
            <div className="inline-flex items-center gap-1.5 font-semibold text-[#0F5132]">
              <Check className="w-3.5 h-3.5" />
              <span>Digest active for {savedSub.email}</span>
            </div>
            <p className="text-[#44403C]">
              Region:{' '}
              <strong className="font-medium text-[#141413]">
                {REGION_OPTIONS.find((r) => r.value === savedSub.region)?.label}
              </strong>{' '}
              · Cadence:{' '}
              <strong className="font-medium text-[#141413]">
                {FREQUENCY_OPTIONS.find((f) => f.value === savedSub.frequency)?.label}
              </strong>
              {statusNote ? ` · ${statusNote}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="px-2.5 py-1 rounded border border-[#D6D0C4] bg-white hover:border-[#141413] text-[#141413] font-medium transition-colors"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={handleUnsubscribe}
              className="px-2.5 py-1 rounded text-[#78716C] hover:text-[#9A3412] font-medium transition-colors"
            >
              Pause
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            {/* Email */}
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
                className="w-full px-3 py-2 rounded border border-[#D6D0C4] focus:border-[#141413] bg-white text-xs text-[#141413] placeholder-[#A8A29E] outline-none"
                required
              />
            </div>

            {/* Region */}
            <div className="md:col-span-3">
              <label htmlFor="digest-region" className="sr-only">
                Region preference
              </label>
              <select
                id="digest-region"
                value={region}
                onChange={(e) => setRegion(e.target.value as DigestSubscription['region'])}
                className="w-full px-3 py-2 rounded border border-[#D6D0C4] focus:border-[#141413] bg-white text-xs text-[#141413] outline-none"
              >
                {REGION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Frequency */}
            <div className="md:col-span-2">
              <label htmlFor="digest-frequency" className="sr-only">
                Digest frequency
              </label>
              <select
                id="digest-frequency"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as DigestSubscription['frequency'])}
                className="w-full px-3 py-2 rounded border border-[#D6D0C4] focus:border-[#141413] bg-white text-xs text-[#141413] outline-none"
              >
                {FREQUENCY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Submit */}
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full px-3.5 py-2 rounded bg-[#141413] text-[#F7F5F0] hover:bg-[#292524] disabled:opacity-50 text-xs font-semibold transition-colors"
              >
                {submitting ? 'Saving…' : 'Enable alerts'}
              </button>
            </div>
          </div>

          {errorMsg && <p className="text-xs text-[#9A3412] font-medium">{errorMsg}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#78716C]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0F5132]" />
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
        <div className="rounded border border-[#D6D0C4] bg-white overflow-hidden animate-paper-reveal">
          <div className="px-3.5 py-2 bg-[#EFECE5] border-b border-[#E2DDD3] flex items-center justify-between text-[11px] font-mono-data text-[#57534E]">
            <span>PLAIN-TEXT EMAIL PREVIEW · TOP {Math.min(3, topMatches.length)} MATCHES</span>
            <span>NO HTML TRACKING PIXELS</span>
          </div>
          <pre className="p-4 text-[11.5px] font-mono-data text-[#141413] leading-relaxed overflow-x-auto whitespace-pre-wrap">
            {previewText}
          </pre>
        </div>
      )}
    </section>
  );
};
