import React, { useMemo, useState } from 'react';
import type { RealJob } from '../types';
import { ALL_CANONICAL_SKILLS } from '../lib/resumeDetector';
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
  const previewCompany = companyName.trim() || 'Your Startup';
  const previewDomain = emailCheck.valid
    ? emailCheck.domain
    : website.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '') || 'yourcompany.com';
  const previewSalary = salaryBand.trim() || '$150k–$195k + 0.25% equity';
  const previewPrompt =
    pitchNote.trim() ||
    'Send 3 sentences on the hardest production system you owned + a GitHub or live URL.';

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-8 animate-paper-reveal">
      {/* Masthead */}
      <section className="space-y-4">
        <div className="editorial-double-rule" />

        <div className="space-y-2.5">
          <div className="inline-flex items-center gap-2 text-[11px] font-mono-data uppercase tracking-widest text-[#0F5132] font-semibold">
            <BadgeCheck className="w-3.5 h-3.5" />
            <span>For Founders & Hiring Engineers · Verified Startup Portal</span>
          </div>

          <h1 className="font-editorial text-4xl sm:text-5xl md:text-[54px] text-[#141413] leading-[1.05] tracking-[-0.015em]">
            Escape 800 bot resumes. Get short, proof-backed pitches.
          </h1>

          <p className="text-sm sm:text-[15px] text-[#57534E] leading-relaxed max-w-2xl">
            Claim your startup board, declare your 3 real must-have skills, and publish an honest salary band.
            Candidates whose CVs match send you a 4-line engineering note — zero bulk auto-apply spam.
          </p>
        </div>
      </section>

      {/* Main 2-Column Layout */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* LEFT COLUMN (7 cols): Claim & Verification Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 p-5 sm:p-6 rounded-md bg-[#FDFBF7] border border-[#E2DDD3] space-y-6"
          noValidate
        >
          {/* Mode Switch: Claim Existing vs New Startup */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-mono-data uppercase tracking-wider text-[#141413] font-semibold">
                01 · Identify your startup
              </span>

              <div className="inline-flex rounded border border-[#D6D0C4] bg-white p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setEntryMode('existing')}
                  disabled={existingBoards.length === 0}
                  className={`px-2.5 py-1 rounded-xs font-medium transition-colors ${
                    entryMode === 'existing'
                      ? 'bg-[#141413] text-[#F7F5F0]'
                      : 'text-[#57534E] hover:text-[#141413] disabled:opacity-40'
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
                  className={`px-2.5 py-1 rounded-xs font-medium transition-colors ${
                    entryMode === 'new'
                      ? 'bg-[#141413] text-[#F7F5F0]'
                      : 'text-[#57534E] hover:text-[#141413]'
                  }`}
                >
                  New startup
                </button>
              </div>
            </div>

            {entryMode === 'existing' && existingBoards.length > 0 && (
              <div className="space-y-1.5">
                <label htmlFor="founder-existing-select" className="text-xs font-medium text-[#44403C]">
                  Pick your company from today’s live feed
                </label>
                <select
                  id="founder-existing-select"
                  value={selectedExisting}
                  onChange={(e) => handlePickExistingCompany(e.target.value)}
                  className="w-full px-3 py-2.5 rounded border border-[#D6D0C4] focus:border-[#141413] bg-white text-sm text-[#141413] outline-none"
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="founder-company" className="text-xs font-semibold text-[#141413]">
                  Startup name *
                </label>
                <input
                  id="founder-company"
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Linear, PostHog, Sarvam AI"
                  className="w-full px-3 py-2 rounded border border-[#D6D0C4] focus:border-[#141413] bg-white text-sm text-[#141413] placeholder-[#A8A29E] outline-none"
                  required
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="founder-website" className="text-xs font-semibold text-[#141413]">
                  Company website
                </label>
                <input
                  id="founder-website"
                  type="url"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://company.com"
                  className="w-full px-3 py-2 rounded border border-[#D6D0C4] focus:border-[#141413] bg-white text-sm text-[#141413] placeholder-[#A8A29E] outline-none"
                />
              </div>
            </div>

            {/* Work Email with Personal Domain Rejection */}
            <div className="space-y-1">
              <label htmlFor="founder-email" className="text-xs font-semibold text-[#141413]">
                Company work email * <span className="font-normal text-[#78716C]">(domain-verified)</span>
              </label>
              <input
                id="founder-email"
                type="email"
                value={workEmail}
                onChange={(e) => setWorkEmail(e.target.value)}
                onBlur={() => setEmailTouched(true)}
                placeholder="founder@yourstartup.com"
                className={`w-full px-3 py-2 rounded border bg-white text-sm text-[#141413] placeholder-[#A8A29E] outline-none ${
                  emailTouched && !emailCheck.valid
                    ? 'border-[#9A3412]'
                    : 'border-[#D6D0C4] focus:border-[#141413]'
                }`}
                required
              />
              {emailTouched && !emailCheck.valid && emailCheck.error && (
                <p className="text-[11px] text-[#9A3412] flex items-center gap-1.5 pt-0.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{emailCheck.error}</span>
                </p>
              )}
              {emailCheck.valid && (
                <p className="text-[11px] text-[#0F5132] flex items-center gap-1.5 pt-0.5">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>Company domain @{emailCheck.domain} eligible for Verified Startup badge.</span>
                </p>
              )}
            </div>
          </div>

          {/* Step 2: ATS Board Sync */}
          <div className="space-y-3 pt-4 border-t border-[#E2DDD3]">
            <span className="text-[11px] font-mono-data uppercase tracking-wider text-[#141413] font-semibold">
              02 · Connect your ATS board (optional auto-sync)
            </span>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ATS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAtsProvider(opt.value)}
                  className={`px-3 py-2 rounded border text-xs font-medium transition-colors ${
                    atsProvider === opt.value
                      ? 'bg-[#141413] text-[#F7F5F0] border-[#141413]'
                      : 'bg-white text-[#44403C] border-[#D6D0C4] hover:border-[#141413]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {atsProvider !== 'direct' && (
              <div className="space-y-1">
                <label htmlFor="founder-ats-slug" className="text-xs font-medium text-[#44403C]">
                  {selectedAtsMeta?.label} board slug
                </label>
                <div className="flex items-center rounded border border-[#D6D0C4] focus-within:border-[#141413] bg-white overflow-hidden">
                  <span className="px-3 py-2 bg-[#EFECE5] text-[11px] font-mono-data text-[#57534E] border-r border-[#E2DDD3] shrink-0">
                    {selectedAtsMeta?.urlPrefix}
                  </span>
                  <input
                    id="founder-ats-slug"
                    type="text"
                    value={atsSlug}
                    onChange={(e) => setAtsSlug(e.target.value)}
                    placeholder="your-company-slug"
                    className="w-full px-3 py-2 text-sm text-[#141413] placeholder-[#A8A29E] outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Step 3: Up to 3 Real Must-Have Skills */}
          <div className="space-y-3 pt-4 border-t border-[#E2DDD3]">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-mono-data uppercase tracking-wider text-[#141413] font-semibold">
                03 · Your 3 real must-have skills
              </span>
              <span className="text-[11px] font-mono-data text-[#0F5132] font-semibold">
                {mustHaveSkills.length} / 3 selected
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {mustHaveSkills.map((skill) => (
                <span
                  key={skill}
                  className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded bg-[#141413] text-[#F7F5F0] text-xs font-medium"
                >
                  <span>{skill}</span>
                  <button
                    type="button"
                    onClick={() => removeSkill(skill)}
                    className="p-0.5 text-[#A8A29E] hover:text-white transition-colors"
                    aria-label={`Remove ${skill}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              {mustHaveSkills.length === 0 && (
                <span className="text-xs text-[#78716C] italic">Pick 1 to 3 non-negotiable skills below.</span>
              )}
            </div>

            {mustHaveSkills.length < 3 ? (
              <div className="space-y-2">
                <input
                  type="text"
                  value={skillQuery}
                  onChange={(e) => setSkillQuery(e.target.value)}
                  placeholder="Filter canonical skills (e.g. Go, React, PostgreSQL, PyTorch)…"
                  className="w-full px-3 py-2 rounded border border-[#D6D0C4] focus:border-[#141413] bg-white text-xs text-[#141413] placeholder-[#A8A29E] outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {filteredSkillSuggestions.map((skill) => (
                    <button
                      key={skill}
                      type="button"
                      onClick={() => addSkill(skill)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D6D0C4] bg-white hover:border-[#141413] text-xs text-[#44403C] hover:text-[#141413] transition-colors"
                    >
                      <Plus className="w-3 h-3 text-[#78716C]" />
                      <span>{skill}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-[#57534E]">
                Max 3 must-have skills selected — keeping this list short prevents inflated 15-skill wishlists.
              </p>
            )}
          </div>

          {/* Step 4: Transparent Compensation & Pitch Prompt */}
          <div className="space-y-3 pt-4 border-t border-[#E2DDD3]">
            <span className="text-[11px] font-mono-data uppercase tracking-wider text-[#141413] font-semibold">
              04 · Compensation & anti-spam pitch prompt
            </span>

            <div className="space-y-1">
              <label htmlFor="founder-salary" className="text-xs font-semibold text-[#141413]">
                Transparent salary band *
              </label>
              <input
                id="founder-salary"
                type="text"
                value={salaryBand}
                onChange={(e) => setSalaryBand(e.target.value)}
                placeholder="e.g. ₹32L–₹48L + 0.25% equity  or  $160k–$210k + equity"
                className="w-full px-3 py-2 rounded border border-[#D6D0C4] focus:border-[#141413] bg-white text-sm text-[#141413] placeholder-[#A8A29E] outline-none"
                required
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="founder-pitch-note" className="text-xs font-semibold text-[#141413]">
                1-sentence prompt for engineers pitching you
              </label>
              <textarea
                id="founder-pitch-note"
                rows={2}
                value={pitchNote}
                onChange={(e) => setPitchNote(e.target.value)}
                placeholder="e.g. Tell us the trickiest PostgreSQL query or latency bottleneck you fixed in production."
                className="w-full px-3 py-2 rounded border border-[#D6D0C4] focus:border-[#141413] bg-white text-sm text-[#141413] placeholder-[#A8A29E] outline-none resize-none leading-relaxed"
              />
            </div>
          </div>

          {/* Feedback & Submit */}
          {submitError && (
            <div className="p-3 rounded bg-[#FEF3EC] border border-[#9A3412]/30 text-xs text-[#9A3412] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          {submitSuccess && (
            <div className="p-3.5 rounded bg-[#E8F3EC] border border-[#0F5132]/30 text-xs text-[#0F5132] flex items-start gap-2">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold">
                  {submitSuccess.company} submitted for founder verification.
                </div>
                <p className="text-[#0F5132]/90">
                  {submitSuccess.mode === 'api'
                    ? 'We logged your verified board request and domain check.'
                    : 'Saved locally in this browser session (connect the API endpoint to publish live).'}
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#57534E]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0F5132]" />
              <span>Free for startups · zero recruiter agencies</span>
            </span>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded bg-[#141413] text-[#F7F5F0] hover:bg-[#292524] disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'Submitting…' : 'Claim Verified Startup Listing'}</span>
            </button>
          </div>
        </form>

        {/* RIGHT COLUMN (5 cols): Live Verified Startup Card Preview */}
        <aside className="lg:col-span-5 lg:sticky lg:top-8 space-y-4">
          <div className="flex items-baseline justify-between">
            <span className="text-[11px] font-mono-data uppercase tracking-wider text-[#57534E]">
              Live candidate preview
            </span>
            <span className="text-[11px] font-mono-data text-[#0F5132]">HOW ENGINEERS SEE YOU</span>
          </div>

          <div className="paper-surface rounded-md border border-[#141413]/25 p-5 shadow-sm space-y-4">
            {/* Verified Badge Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#E8F3EC] text-[#0F5132] text-[10px] font-mono-data uppercase tracking-wider font-semibold">
                <BadgeCheck className="w-3.5 h-3.5" />
                <span>Verified Startup</span>
              </span>

              <span className="text-[11px] font-mono-data text-[#57534E]">
                {atsProvider === 'direct'
                  ? 'Direct Founder Inbox'
                  : `Synced · ${selectedAtsMeta?.label}`}
              </span>
            </div>

            <div className="editorial-double-rule" />

            {/* Company & Comp */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-editorial text-3xl text-[#141413] leading-none">
                  {previewCompany}
                </h3>
                <Building2 className="w-4 h-4 text-[#78716C] shrink-0" />
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#57534E]">
                <span className="font-mono-data inline-flex items-center gap-1">
                  <span>{previewDomain}</span>
                  <ExternalLink className="w-3 h-3" />
                </span>
                <span>·</span>
                <span className="font-mono-data font-semibold text-[#141413]">{previewSalary}</span>
              </div>
            </div>

            {/* 3 Must-Have Skills */}
            <div className="space-y-2 pt-3 border-t border-[#E2DDD3]">
              <div className="text-[10px] font-mono-data uppercase tracking-wider text-[#57534E]">
                3 Non-Negotiable Skills
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(mustHaveSkills.length > 0 ? mustHaveSkills : ['TypeScript', 'PostgreSQL', 'Docker']).map(
                  (skill) => (
                    <span
                      key={skill}
                      className="px-2.5 py-1 rounded bg-white border border-[#D6D0C4] text-xs font-medium text-[#141413]"
                    >
                      {skill}
                    </span>
                  ),
                )}
              </div>
            </div>

            {/* Founder Direct Prompt */}
            <div className="p-3.5 rounded bg-white border border-[#E2DDD3] space-y-1.5">
              <div className="text-[10px] font-mono-data uppercase tracking-wider text-[#0F5132] font-semibold">
                Founder Prompt
              </div>
              <p className="text-xs text-[#44403C] leading-relaxed">{previewPrompt}</p>
            </div>

            {/* Direct Anti-Spam Pitch Format Preview */}
            <div className="p-3.5 rounded bg-[#F7F5F0] border border-dashed border-[#C9C2B5] space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono-data uppercase tracking-wider text-[#57534E]">
                <span className="inline-flex items-center gap-1">
                  <Mail className="w-3 h-3" />
                  <span>Incoming Candidate Pitch Format</span>
                </span>
                <span className="text-[#0F5132]">MAX 4 LINES</span>
              </div>
              <ul className="space-y-1 text-[11.5px] text-[#44403C] leading-snug">
                <li>
                  <strong className="text-[#141413]">1. Verified match:</strong> 3/3 must-have skills present on CV
                </li>
                <li>
                  <strong className="text-[#141413]">2. Shipped proof:</strong> 1 fact-locked X-Y-Z metric line
                </li>
                <li>
                  <strong className="text-[#141413]">3. Direct link:</strong> GitHub / live repo (zero generic cover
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
