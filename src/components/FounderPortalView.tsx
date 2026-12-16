import React, { useMemo, useState } from 'react';
import type { RealJob } from '../types';
import { ALL_CANONICAL_SKILLS } from '../lib/resumeDetector';
import { isPlatformApiConfigured } from '../lib/platformClient';
import {
  AlertCircle,
  BadgeCheck,
  Building2,
  Check,
  ExternalLink,
  Mail,
  Plus,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';

export interface StartupClaimInput {
  companyName: string;
  workEmail: string;
  website: string;
  atsProvider: 'greenhouse' | 'lever' | 'ashby' | 'direct';
  atsSlug: string;
  mustHaveSkills: string[];
  salaryBand: string;
  pitchNote: string;
}

export interface FounderPortalViewProps {
  jobs: RealJob[];
  onSubmitClaim: (
    claim: StartupClaimInput,
  ) => Promise<{ ok: boolean; mode: 'api' | 'local'; error?: string }>;
}

const PERSONAL_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.co.uk',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
  'mail.com',
  'yandex.com',
  'zoho.com',
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ATS_OPTIONS: {
  value: StartupClaimInput['atsProvider'];
  label: string;
  urlPrefix: string;
}[] = [
  { value: 'greenhouse', label: 'Greenhouse', urlPrefix: 'boards.greenhouse.io/' },
  { value: 'lever', label: 'Lever', urlPrefix: 'jobs.lever.co/' },
  { value: 'ashby', label: 'Ashby', urlPrefix: 'jobs.ashbyhq.com/' },
  { value: 'direct', label: 'Direct / HN', urlPrefix: '' },
];

interface ExistingBoardOption {
  company: string;
  openCount: number;
  atsProvider: StartupClaimInput['atsProvider'];
  atsSlug: string;
  sampleSkills: string[];
  sampleSalary: string;
}

function inferAtsFromUrl(url: string): {
  provider: StartupClaimInput['atsProvider'];
  slug: string;
} {
  const gh = url.match(/greenhouse\.io\/([a-z0-9_-]+)/i);
  if (gh) return { provider: 'greenhouse', slug: gh[1] };

  const lever = url.match(/lever\.co\/([a-z0-9_-]+)/i);
  if (lever) return { provider: 'lever', slug: lever[1] };

  const ashby = url.match(/ashbyhq\.com\/([a-z0-9_-]+)/i);
  if (ashby) return { provider: 'ashby', slug: ashby[1] };

  return { provider: 'direct', slug: '' };
}

function validateWorkEmail(email: string): { valid: boolean; domain: string; error?: string } {
  const cleaned = email.trim().toLowerCase();
  if (!cleaned) {
    return { valid: false, domain: '', error: 'Work email is required to verify company ownership.' };
  }
  if (!EMAIL_RE.test(cleaned)) {
    return { valid: false, domain: '', error: 'Enter a valid work email address (e.g. founder@company.com).' };
  }
  const domain = cleaned.split('@')[1] ?? '';
  if (PERSONAL_EMAIL_DOMAINS.has(domain)) {
    return {
      valid: false,
      domain,
      error: `Personal @${domain} addresses cannot verify a startup. Use your company domain email.`,
    };
  }
  return { valid: true, domain };
}

export const FounderPortalView: React.FC<FounderPortalViewProps> = ({
  jobs,
  onSubmitClaim,
}) => {
  const existingBoards = useMemo<ExistingBoardOption[]>(() => {
    const map = new Map<string, ExistingBoardOption>();
    for (const job of jobs) {
      const name = job.company.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.openCount += 1;
        if (!existing.sampleSalary && job.salary) existing.sampleSalary = job.salary;
        if (!existing.atsSlug) {
          const inferred = inferAtsFromUrl(job.link || job.sourceUrl);
          if (inferred.slug) {
            existing.atsProvider = inferred.provider;
            existing.atsSlug = inferred.slug;
          }
        }
      } else {
        const inferred = inferAtsFromUrl(job.link || job.sourceUrl);
        map.set(key, {
          company: name,
          openCount: 1,
          atsProvider: inferred.provider,
          atsSlug: inferred.slug,
          sampleSkills: (job.skills ?? []).slice(0, 3),
          sampleSalary: job.salary,
        });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.openCount - a.openCount || a.company.localeCompare(b.company),
    );
  }, [jobs]);

  const [entryMode, setEntryMode] = useState<'existing' | 'new'>(
    existingBoards.length > 0 ? 'existing' : 'new',
  );
  const [selectedExisting, setSelectedExisting] = useState<string>('');
  const [companyName, setCompanyName] = useState<string>('');
  const [workEmail, setWorkEmail] = useState<string>('');
  const [website, setWebsite] = useState<string>('');
  const [atsProvider, setAtsProvider] = useState<StartupClaimInput['atsProvider']>('greenhouse');
  const [atsSlug, setAtsSlug] = useState<string>('');
  const [mustHaveSkills, setMustHaveSkills] = useState<string[]>(['TypeScript', 'PostgreSQL']);
  const [skillQuery, setSkillQuery] = useState<string>('');
  const [salaryBand, setSalaryBand] = useState<string>('');
  const [pitchNote, setPitchNote] = useState<string>('');

  const [emailTouched, setEmailTouched] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<{ mode: 'api' | 'local'; company: string } | null>(null);

  const emailCheck = useMemo(() => validateWorkEmail(workEmail), [workEmail]);

  const filteredSkillSuggestions = useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    return ALL_CANONICAL_SKILLS.filter(
      (skill) => !mustHaveSkills.includes(skill) && (!q || skill.toLowerCase().includes(q)),
    ).slice(0, 12);
  }, [mustHaveSkills, skillQuery]);

  const handlePickExistingCompany = (companyKey: string) => {
    setSelectedExisting(companyKey);
    const match = existingBoards.find((b) => b.company === companyKey);
    if (!match) return;
    setCompanyName(match.company);
    setAtsProvider(match.atsProvider);
    setAtsSlug(match.atsSlug);
    if (match.sampleSkills.length > 0) {
      setMustHaveSkills(match.sampleSkills.slice(0, 3));
    }
    if (match.sampleSalary) {
      setSalaryBand(match.sampleSalary);
    }
    setSubmitSuccess(null);
    setSubmitError(null);
  };

  const addSkill = (skill: string) => {
    if (mustHaveSkills.length >= 3 || mustHaveSkills.includes(skill)) return;
    setMustHaveSkills((prev) => [...prev, skill]);
    setSkillQuery('');
  };

  const removeSkill = (skill: string) => {
    setMustHaveSkills((prev) => prev.filter((item) => item !== skill));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailTouched(true);
    setSubmitError(null);
    setSubmitSuccess(null);

    if (!companyName.trim()) {
      setSubmitError('Enter your startup name.');
      return;
    }
    if (!emailCheck.valid) {
      setSubmitError(emailCheck.error ?? 'Use a valid company domain email.');
      return;
    }
    if (mustHaveSkills.length === 0) {
      setSubmitError('Select at least 1 real must-have skill (up to 3).');
      return;
    }
    if (!salaryBand.trim()) {
      setSubmitError('Include a transparent salary or equity band — candidates prioritize clear ranges.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await onSubmitClaim({
        companyName: companyName.trim(),
        workEmail: workEmail.trim().toLowerCase(),
        website: website.trim(),
        atsProvider,
        atsSlug: atsProvider === 'direct' ? '' : atsSlug.trim().replace(/^\/+|\/+$/g, ''),
        mustHaveSkills,
        salaryBand: salaryBand.trim(),
        pitchNote: pitchNote.trim(),
      });

      if (!result.ok) {
        setSubmitError(result.error ?? 'Could not submit verification right now.');
        return;
      }

      setSubmitSuccess({ mode: result.mode, company: companyName.trim() });
    } catch {
      setSubmitError('Network issue submitting startup claim. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedAtsMeta = ATS_OPTIONS.find((opt) => opt.value === atsProvider);
  const apiLive = isPlatformApiConfigured();
  const previewCompany = companyName.trim() || 'Your Startup';
  const previewDomain = emailCheck.valid
    ? emailCheck.domain
    : website.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '') || 'yourcompany.com';
  const previewSalary = salaryBand.trim() || '$150k–$195k + 0.25% equity';
  const previewPrompt =
    pitchNote.trim() ||
    'Send 3 sentences on the hardest production system you owned + a GitHub or live URL.';

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-10 sm:py-14 space-y-10 animate-paper-reveal">
      {/* Hero */}
      <section className="space-y-4">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-medium">
          <BadgeCheck className="w-3.5 h-3.5" />
          <span>
            {apiLive
              ? 'For founders & hiring engineers · Startup board claims'
              : 'For founders · Coming soon on static hosting (local preview)'}
          </span>
        </div>

        <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight text-[var(--text-primary)] leading-[1.08] max-w-3xl">
          Escape 800 bot resumes. Get short, proof-backed pitches.
        </h1>

        <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed max-w-2xl">
          Declare your 3 real must-have skills and publish a clear salary band so matching engineers
          can send short, direct technical notes instead of bulk ATS spam.
        </p>

        {!apiLive && (
          <div className="rounded-lg bg-[var(--warn-bg)] border border-[var(--warn-border)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[var(--warn-fg)]">
            <div className="space-y-1">
              <div className="font-semibold text-[var(--warn-fg)]">
                Coming soon — Founder verification backend is not live on GitHub Pages
              </div>
              <p className="leading-relaxed">
                This static build has no connected Supabase/API server, so entries below are previewed
                and saved in your browser only — they do not publish live or issue a Verified badge.
                To add your public Greenhouse, Lever, or Ashby board to the feed today, submit it via GitHub.
              </p>
            </div>
            <a
              href="https://github.com/SAJAL-MALHOTRA/jobpilot/issues/new?title=Add+startup+ATS+board&body=Company%3A+%0AWebsite%3A+%0AATS+(greenhouse%2Flever%2Fashby)%3A+%0ASlug%3A+"
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-xl bg-[var(--warn-fg)] hover:opacity-90 text-[var(--bg-canvas)] font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <span>Submit board on GitHub</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </section>

      {/* Main 2-Column Layout */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* LEFT COLUMN (7 cols): Claim & Verification Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 p-6 sm:p-8 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-7"
          noValidate
        >
          {/* Step 1: Identify your startup */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold inline-flex items-center justify-center">
                  1
                </span>
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  Identify your startup
                </span>
              </div>

              <div className="inline-flex rounded-xl bg-[var(--bg-recessed)] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setEntryMode('existing')}
                  disabled={existingBoards.length === 0}
                  className={`px-3 py-1 rounded-lg font-medium transition-all ${
                    entryMode === 'existing'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40'
                  }`}
                >
                  Claim live board ({existingBoards.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEntryMode('new');
                    setSelectedExisting('');
                  }}
                  className={`px-3 py-1 rounded-lg font-medium transition-all ${
                    entryMode === 'new'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  New startup
                </button>
              </div>
            </div>

            {entryMode === 'existing' && existingBoards.length > 0 && (
              <div className="space-y-1.5">
                <label htmlFor="founder-existing-select" className="text-xs font-medium text-[var(--text-secondary)]">
                  Pick your company from today’s live feed
                </label>
                <select
                  id="founder-existing-select"
                  value={selectedExisting}
                  onChange={(e) => handlePickExistingCompany(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] focus:border-[var(--accent-text)] focus:ring-2 focus:ring-[var(--accent-border)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] outline-none transition-all"
                >
                  <option value="">Select an existing startup…</option>
                  {existingBoards.slice(0, 60).map((board) => (
                    <option key={board.company} value={board.company}>
                      {board.company} ({board.openCount} live {board.openCount === 1 ? 'role' : 'roles'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label htmlFor="founder-company" className="text-xs font-medium text-[var(--text-secondary)]">
                  Startup name *
                </label>
                <input
                  id="founder-company"
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Linear, PostHog, Sarvam AI"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] focus:border-[var(--accent-text)] focus:ring-2 focus:ring-[var(--accent-border)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-all"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="founder-website" className="text-xs font-medium text-[var(--text-secondary)]">
                  Company website
                </label>
                <input
                  id="founder-website"
                  type="url"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://company.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] focus:border-[var(--accent-text)] focus:ring-2 focus:ring-[var(--accent-border)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-all"
                />
              </div>
            </div>

            {/* Work Email with Personal Domain Rejection */}
            <div className="space-y-1.5">
              <label htmlFor="founder-email" className="text-xs font-medium text-[var(--text-secondary)]">
                Company work email * <span className="font-normal text-[var(--text-muted)]">(domain-verified)</span>
              </label>
              <input
                id="founder-email"
                type="email"
                value={workEmail}
                onChange={(e) => setWorkEmail(e.target.value)}
                onBlur={() => setEmailTouched(true)}
                placeholder="founder@yourstartup.com"
                className={`w-full px-3.5 py-2.5 rounded-xl border bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-all ${
                  emailTouched && !emailCheck.valid
                    ? 'border-[var(--warn-fg)] focus:border-[var(--warn-fg)] focus:ring-2 focus:ring-[var(--warn-border)]'
                    : 'border-[var(--border-subtle)] focus:border-[var(--accent-text)] focus:ring-2 focus:ring-[var(--accent-border)]'
                }`}
                required
              />
              {emailTouched && !emailCheck.valid && emailCheck.error && (
                <p className="text-xs text-[var(--warn-fg)] flex items-center gap-1.5 pt-0.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{emailCheck.error}</span>
                </p>
              )}
              {emailCheck.valid && (
                <p className="text-xs text-[var(--ok-fg)] flex items-center gap-1.5 pt-0.5">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {apiLive
                      ? `Company domain @${emailCheck.domain} passed format check.`
                      : `Company domain @${emailCheck.domain} format valid (local preview — no email verification sent on static hosting).`}
                  </span>
                </p>
              )}
            </div>
          </div>

          {/* Step 2: ATS Board Sync */}
          <div className="space-y-4 pt-6 border-t border-[var(--border-subtle)]">
            <div className="inline-flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold inline-flex items-center justify-center">
                2
              </span>
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                Connect your ATS board <span className="font-normal text-[var(--text-muted)]">(optional auto-sync)</span>
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ATS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAtsProvider(opt.value)}
                  className={`px-3 py-2.5 rounded-xl border text-xs font-medium transition-all ${
                    atsProvider === opt.value
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)] shadow-sm'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {atsProvider !== 'direct' && (
              <div className="space-y-1.5">
                <label htmlFor="founder-ats-slug" className="text-xs font-medium text-[var(--text-secondary)]">
                  {selectedAtsMeta?.label} board slug
                </label>
                <div className="flex items-center rounded-xl border border-[var(--border-subtle)] focus-within:border-[var(--accent-text)] focus-within:ring-2 focus-within:ring-[var(--accent-border)] bg-[var(--bg-surface)] overflow-hidden transition-all">
                  <span className="px-3.5 py-2.5 bg-[var(--bg-recessed)] text-xs font-mono-data text-[var(--text-muted)] border-r border-[var(--border-subtle)] shrink-0">
                    {selectedAtsMeta?.urlPrefix}
                  </span>
                  <input
                    id="founder-ats-slug"
                    type="text"
                    value={atsSlug}
                    onChange={(e) => setAtsSlug(e.target.value)}
                    placeholder="your-company-slug"
                    className="w-full px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Step 3: Up to 3 Real Must-Have Skills */}
          <div className="space-y-4 pt-6 border-t border-[var(--border-subtle)]">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold inline-flex items-center justify-center">
                  3
                </span>
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  Your 3 real must-have skills
                </span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-medium tabular-nums">
                {mustHaveSkills.length} / 3 selected
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {mustHaveSkills.map((skill) => (
                <span
                  key={skill}
                  className="inline-flex items-center gap-1.5 pl-3 pr-2 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-medium"
                >
                  <span>{skill}</span>
                  <button
                    type="button"
                    onClick={() => removeSkill(skill)}
                    className="p-0.5 text-[var(--accent-ink)] opacity-75 hover:opacity-100 transition-colors"
                    aria-label={`Remove ${skill}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              {mustHaveSkills.length === 0 && (
                <span className="text-xs text-[var(--text-muted)]">Pick 1 to 3 non-negotiable skills below.</span>
              )}
            </div>

            {mustHaveSkills.length < 3 ? (
              <div className="space-y-2.5">
                <input
                  type="text"
                  value={skillQuery}
                  onChange={(e) => setSkillQuery(e.target.value)}
                  placeholder="Filter canonical skills (e.g. Go, React, PostgreSQL, PyTorch)…"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] focus:border-[var(--accent-text)] focus:ring-2 focus:ring-[var(--accent-border)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-all"
                />
                <div className="flex flex-wrap gap-1.5">
                  {filteredSkillSuggestions.map((skill) => (
                    <button
                      key={skill}
                      type="button"
                      onClick={() => addSkill(skill)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] text-xs text-[var(--text-secondary)] hover:text-[var(--accent-text)] transition-colors"
                    >
                      <Plus className="w-3 h-3 text-[var(--text-muted)]" />
                      <span>{skill}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">
                Max 3 must-have skills selected — keeping this list short prevents inflated 15-skill wishlists.
              </p>
            )}
          </div>

          {/* Step 4: Transparent Compensation & Pitch Prompt */}
          <div className="space-y-4 pt-6 border-t border-[var(--border-subtle)]">
            <div className="inline-flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold inline-flex items-center justify-center">
                4
              </span>
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                Compensation &amp; anti-spam pitch prompt
              </span>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="founder-salary" className="text-xs font-medium text-[var(--text-secondary)]">
                Transparent salary band *
              </label>
              <input
                id="founder-salary"
                type="text"
                value={salaryBand}
                onChange={(e) => setSalaryBand(e.target.value)}
                placeholder="e.g. ₹32L–₹48L + 0.25% equity  or  $160k–$210k + equity"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] focus:border-[var(--accent-text)] focus:ring-2 focus:ring-[var(--accent-border)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-all"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="founder-pitch-note" className="text-xs font-medium text-[var(--text-secondary)]">
                1-sentence prompt for engineers pitching you
              </label>
              <textarea
                id="founder-pitch-note"
                rows={2}
                value={pitchNote}
                onChange={(e) => setPitchNote(e.target.value)}
                placeholder="e.g. Tell us the trickiest PostgreSQL query or latency bottleneck you fixed in production."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] focus:border-[var(--accent-text)] focus:ring-2 focus:ring-[var(--accent-border)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none resize-none leading-relaxed transition-all"
              />
            </div>
          </div>

          {/* Feedback & Submit */}
          {submitError && (
            <div className="p-3.5 rounded-lg bg-[var(--warn-bg)] border border-[var(--warn-border)] text-xs text-[var(--warn-fg)] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--warn-fg)]" />
              <span>{submitError}</span>
            </div>
          )}

          {submitSuccess && (
            <div className="p-4 rounded-lg bg-[var(--ok-bg)] border border-[var(--ok-border)] text-xs text-[var(--ok-fg)] flex items-start gap-2.5">
              <Check className="w-4 h-4 shrink-0 mt-0.5 text-[var(--ok-fg)]" />
              <div className="space-y-0.5">
                <div className="font-semibold">
                  {submitSuccess.mode === 'api'
                    ? `${submitSuccess.company} submitted for founder review.`
                    : `${submitSuccess.company} saved as a local preview draft only.`}
                </div>
                <p className="text-[var(--ok-fg)]">
                  {submitSuccess.mode === 'api'
                    ? 'We logged your board request and domain check.'
                    : 'No backend is connected on GitHub Pages, so nothing was submitted or verified. Use the GitHub button above to add your ATS board.'}
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <ShieldCheck className="w-4 h-4 text-[var(--ok-fg)]" />
              <span>Free for startups · zero recruiter agencies</span>
            </span>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-sm font-semibold shadow-sm inline-flex items-center gap-2 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {submitting
                  ? 'Saving…'
                  : apiLive
                    ? 'Submit startup claim'
                    : 'Save local preview draft'}
              </span>
            </button>
          </div>
        </form>

        {/* RIGHT COLUMN (5 cols): Live Verified Startup Card Preview */}
        <aside className="lg:col-span-5 lg:sticky lg:top-8 space-y-3.5">
          <div className="flex items-baseline justify-between px-1">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              Live candidate preview
            </span>
            <span className="text-xs font-medium text-[var(--accent-text)]">How engineers see you</span>
          </div>

          <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 space-y-5">
            {/* Verified Badge Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-recessed)] text-[var(--text-secondary)] border border-[var(--border-subtle)] text-xs font-medium">
                <BadgeCheck className="w-3.5 h-3.5" />
                <span>{apiLive ? 'Startup board preview' : 'Preview card (not verified)'}</span>
              </span>

              <span className="px-2.5 py-1 rounded-full bg-[var(--bg-recessed)] text-[var(--text-secondary)] text-xs font-medium">
                {atsProvider === 'direct'
                  ? 'Direct founder inbox'
                  : `Synced · ${selectedAtsMeta?.label}`}
              </span>
            </div>

            <div className="border-t border-[var(--border-subtle)]" />

            {/* Company & Comp */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] leading-tight">
                  {previewCompany}
                </h3>
                <div className="p-2 rounded-xl bg-[var(--bg-recessed)] text-[var(--text-muted)] shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>{previewDomain}</span>
                  <ExternalLink className="w-3 h-3 text-[var(--text-muted)]" />
                </span>
                <span>·</span>
                <span className="font-semibold text-[var(--text-primary)] tabular-nums">{previewSalary}</span>
              </div>
            </div>

            {/* 3 Must-Have Skills */}
            <div className="space-y-2.5 pt-4 border-t border-[var(--border-subtle)]">
              <div className="text-xs font-medium text-[var(--text-muted)]">
                3 non-negotiable skills
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(mustHaveSkills.length > 0 ? mustHaveSkills : ['TypeScript', 'PostgreSQL', 'Docker']).map(
                  (skill) => (
                    <span
                      key={skill}
                      className="px-3 py-1 rounded-full bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)]"
                    >
                      {skill}
                    </span>
                  ),
                )}
              </div>
            </div>

            {/* Founder Direct Prompt */}
            <div className="p-4 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] space-y-1.5">
              <div className="text-xs font-semibold text-[var(--accent-text)]">
                Founder prompt
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{previewPrompt}</p>
            </div>

            {/* Direct Anti-Spam Pitch Format Preview */}
            <div className="p-4 rounded-lg bg-[var(--bg-recessed)] border border-[var(--border-subtle)] space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Mail className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>Incoming candidate pitch format</span>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--ok-bg)] text-[var(--ok-fg)] text-[11px] font-medium">
                  Max 4 lines
                </span>
              </div>
              <ul className="space-y-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                <li>
                  <strong className="text-[var(--text-primary)] font-semibold">1. Verified match:</strong> 3/3 must-have skills present on CV
                </li>
                <li>
                  <strong className="text-[var(--text-primary)] font-semibold">2. Shipped proof:</strong> 1 fact-locked X-Y-Z metric line
                </li>
                <li>
                  <strong className="text-[var(--text-primary)] font-semibold">3. Direct link:</strong> GitHub / live repo (zero generic cover
                  letters)
                </li>
              </ul>
            </div>
          </div>
        </aside>
      </section>
    </div>
  );
};
