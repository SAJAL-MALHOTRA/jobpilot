import type { CandidateResume, MissingSkillStat, RealityCheckReport } from '../types';

export type DigestRegion = 'all' | 'india' | 'india_global' | 'remote';
export type DigestFrequency = 'daily' | 'twice_weekly';
export type AtsProvider = 'greenhouse' | 'lever' | 'ashby' | 'none';

export interface DigestSubscriptionPayload {
  email: string;
  skills: string[];
  roles: string[];
  region: DigestRegion;
  frequency: DigestFrequency;
}

export interface LocalDigestSubscription extends DigestSubscriptionPayload {
  savedAt: string;
  mode: 'remote' | 'local';
}

export interface DigestSubscribeResult {
  ok: boolean;
  mode: 'remote' | 'local';
  subscription?: LocalDigestSubscription;
  error?: string;
}

export interface StartupClaimPayload {
  companyName: string;
  websiteUrl: string;
  founderName?: string;
  founderEmail: string;
  atsProvider?: AtsProvider;
  atsSlug?: string;
  roleTitle?: string;
  roleLocation?: string;
  roleSalary?: string;
  roleUrl?: string;
}

export interface StartupClaimRecord {
  id: string;
  companyName: string;
  websiteUrl: string;
  websiteDomain: string;
  founderName: string;
  founderEmail: string;
  atsProvider: AtsProvider;
  atsSlug: string | null;
  roleTitle: string | null;
  roleLocation: string | null;
  roleSalary: string | null;
  roleUrl: string | null;
  status: 'pending_verification' | 'verified' | 'rejected';
  createdAt: string;
}

export interface StartupClaimResult {
  ok: boolean;
  mode: 'remote' | 'local';
  claim?: StartupClaimRecord;
  error?: string;
}

export interface AnonymizedSharePayload {
  editionNumber: string;
  role: string;
  verdictHeadline: string;
  verdictSubline: string;
  shareOneLiner: string;
  strongFitCount: number;
  goodFitCount: number;
  totalJobsScanned: number;
  topMissingSkills: MissingSkillStat[];
}

export interface ShareLinkResult {
  ok: boolean;
  mode: 'remote' | 'local';
  slug?: string;
  url: string;
  error?: string;
}

const DIGEST_STORAGE_KEY = 'jobpilot_v3_digest';
const CLAIMS_STORAGE_KEY = 'jobpilot_v3_claims';

const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})$/;
const INLINE_EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const INLINE_PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{3,4}/g;
const ATS_SLUG_RE = /^[a-zA-Z0-9_-]{2,64}$/;

const FREE_EMAIL_DOMAINS = new Set([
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
  'mac.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
  'gmx.com',
  'zoho.com',
  'yandex.com',
  'rediffmail.com',
  'hey.com',
  'fastmail.com',
  'pm.me',
]);

function getApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL;
  return typeof raw === 'string' ? raw.trim().replace(/\/$/, '') : '';
}

export function isPlatformApiConfigured(): boolean {
  return Boolean(getApiBaseUrl());
}

export function isCheckoutConfigured(): boolean {
  const env = import.meta.env as Record<string, string | undefined>;
  return Boolean(
    (env.VITE_RAZORPAY_PAYMENT_LINK ?? '').trim() ||
      (env.VITE_RAZORPAY_SPRINT_LINK ?? '').trim() ||
      (env.VITE_RAZORPAY_HUNT_LINK ?? '').trim() ||
      (env.VITE_STRIPE_CHECKOUT_URL ?? '').trim() ||
      (env.VITE_STRIPE_SPRINT_URL ?? '').trim() ||
      (env.VITE_STRIPE_HUNT_URL ?? '').trim(),
  );
}

function stripPiiText(input: string, maxLength: number): string {
  return input
    .replace(INLINE_EMAIL_RE, '[redacted]')
    .replace(INLINE_PHONE_RE, (match) => {
      const digits = match.replace(/\D/g, '');
      const hasPlus = match.trim().startsWith('+');
      return digits.length >= 10 || (hasPlus && digits.length >= 8) ? '[redacted]' : match;
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function normalizeWebsite(raw: string): { url: string; domain: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const domain = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!domain.includes('.')) return null;
    return {
      url: `${parsed.protocol}//${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`,
      domain,
    };
  } catch {
    return null;
  }
}

function emailDomainMatchesSite(emailDomain: string, siteDomain: string): boolean {
  const a = emailDomain.toLowerCase().replace(/^www\./, '');
  const b = siteDomain.toLowerCase().replace(/^www\./, '');
  return a === b || a.endsWith(`.${b}`);
}

function safeReadStorage<T>(key: string): T | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteStorage(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota / privacy mode write errors gracefully
  }
}

function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64Url(encoded: string): string | null {
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export interface SharedRealityCheckSnapshot {
  editionNumber: string;
  role: string;
  verdictHeadline: string;
  strongFitCount: number;
  goodFitCount: number;
  totalJobsScanned: number;
  topMissingSkills: string[];
}

export function decodeLocalShareHash(hash: string): SharedRealityCheckSnapshot | null {
  const match = hash.match(/#rc=([A-Za-z0-9_-]+)/);
  if (!match) return null;
  const decoded = decodeBase64Url(match[1]);
  if (!decoded) return null;
  try {
    const raw = JSON.parse(decoded) as Record<string, unknown>;
    if (
      typeof raw.h !== 'string' ||
      typeof raw.r !== 'string' ||
      typeof raw.s !== 'number' ||
      typeof raw.g !== 'number' ||
      typeof raw.t !== 'number'
    ) {
      return null;
    }
    return {
      editionNumber: typeof raw.e === 'string' ? raw.e.slice(0, 32) : 'Snapshot',
      role: raw.r.slice(0, 80),
      verdictHeadline: raw.h.slice(0, 200),
      strongFitCount: Math.max(0, Math.round(raw.s)),
      goodFitCount: Math.max(0, Math.round(raw.g)),
      totalJobsScanned: Math.max(0, Math.round(raw.t)),
      topMissingSkills: Array.isArray(raw.m)
        ? raw.m.filter((item): item is string => typeof item === 'string').slice(0, 5)
        : [],
    };
  } catch {
    return null;
  }
}

export function loadLocalDigestSubscription(): LocalDigestSubscription | null {
  const parsed = safeReadStorage<LocalDigestSubscription>(DIGEST_STORAGE_KEY);
  if (!parsed || typeof parsed.email !== 'string') return null;
  return parsed;
}

export async function subscribeToDigest(
  payload: DigestSubscriptionPayload,
): Promise<DigestSubscribeResult> {
  const email = payload.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return { ok: false, mode: isPlatformApiConfigured() ? 'remote' : 'local', error: 'Enter a valid email address.' };
  }

  const cleanPayload: DigestSubscriptionPayload = {
    email,
    skills: payload.skills.map((s) => s.trim()).filter(Boolean).slice(0, 30),
    roles: payload.roles.map((r) => r.trim()).filter(Boolean).slice(0, 10),
    region: payload.region,
    frequency: payload.frequency,
  };

  if (cleanPayload.skills.length === 0 && cleanPayload.roles.length === 0) {
    return {
      ok: false,
      mode: isPlatformApiConfigured() ? 'remote' : 'local',
      error: 'Include at least one target skill or role.',
    };
  }

  const base = getApiBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/api/digest/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cleanPayload),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || data.ok === false) {
        return {
          ok: false,
          mode: 'remote',
          error: data.error || `Subscription failed (${res.status}).`,
        };
      }

      const saved: LocalDigestSubscription = {
        ...cleanPayload,
        savedAt: new Date().toISOString(),
        mode: 'remote',
      };
      safeWriteStorage(DIGEST_STORAGE_KEY, saved);
      return { ok: true, mode: 'remote', subscription: saved };
    } catch (err) {
      return {
        ok: false,
        mode: 'remote',
        error: err instanceof Error ? err.message : 'Network error subscribing to digest.',
      };
    }
  }

  const localRecord: LocalDigestSubscription = {
    ...cleanPayload,
    savedAt: new Date().toISOString(),
    mode: 'local',
  };
  safeWriteStorage(DIGEST_STORAGE_KEY, localRecord);
  return { ok: true, mode: 'local', subscription: localRecord };
}

export function loadLocalStartupClaims(): StartupClaimRecord[] {
  const parsed = safeReadStorage<StartupClaimRecord[]>(CLAIMS_STORAGE_KEY);
  return Array.isArray(parsed) ? parsed : [];
}

function persistLocalClaim(claim: StartupClaimRecord): void {
  const existing = loadLocalStartupClaims();
  const deduped = [
    claim,
    ...existing.filter(
      (item) =>
        item.websiteDomain.toLowerCase() !== claim.websiteDomain.toLowerCase() ||
        item.founderEmail.toLowerCase() !== claim.founderEmail.toLowerCase(),
    ),
  ].slice(0, 25);
  safeWriteStorage(CLAIMS_STORAGE_KEY, deduped);
}

export async function submitStartupClaim(
  payload: StartupClaimPayload,
): Promise<StartupClaimResult> {
  const companyName = payload.companyName.trim();
  if (!companyName) {
    return { ok: false, mode: isPlatformApiConfigured() ? 'remote' : 'local', error: 'Company name is required.' };
  }

  const website = normalizeWebsite(payload.websiteUrl);
  if (!website) {
    return {
      ok: false,
      mode: isPlatformApiConfigured() ? 'remote' : 'local',
      error: 'Enter a valid company website URL (e.g. https://acme.dev).',
    };
  }

  const founderEmail = payload.founderEmail.trim().toLowerCase();
  const emailMatch = founderEmail.match(EMAIL_RE);
  if (!emailMatch) {
    return {
      ok: false,
      mode: isPlatformApiConfigured() ? 'remote' : 'local',
      error: 'Enter a valid founder work email address.',
    };
  }

  const emailDomain = emailMatch[1].toLowerCase();
  if (FREE_EMAIL_DOMAINS.has(emailDomain)) {
    return {
      ok: false,
      mode: isPlatformApiConfigured() ? 'remote' : 'local',
      error: `Free email domains (${emailDomain}) are not accepted. Use your company domain email.`,
    };
  }

  if (!emailDomainMatchesSite(emailDomain, website.domain)) {
    return {
      ok: false,
      mode: isPlatformApiConfigured() ? 'remote' : 'local',
      error: `Work email domain (${emailDomain}) must match website domain (${website.domain}).`,
    };
  }

  const atsProvider: AtsProvider = payload.atsProvider ?? 'none';
  const atsSlug = payload.atsSlug?.trim() ?? '';
  if (atsProvider !== 'none' && !ATS_SLUG_RE.test(atsSlug)) {
    return {
      ok: false,
      mode: isPlatformApiConfigured() ? 'remote' : 'local',
      error: 'Enter a valid Greenhouse, Lever, or Ashby board slug (2–64 characters).',
    };
  }

  const normalizedRoleUrl = payload.roleUrl?.trim() ? normalizeWebsite(payload.roleUrl)?.url ?? null : null;
  if (payload.roleUrl?.trim() && !normalizedRoleUrl) {
    return {
      ok: false,
      mode: isPlatformApiConfigured() ? 'remote' : 'local',
      error: 'Optional role URL must be a valid http(s) address.',
    };
  }

  const base = getApiBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/api/startups/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName,
          websiteUrl: website.url,
          founderName: payload.founderName?.trim() ?? '',
          founderEmail,
          atsProvider,
          atsSlug: atsSlug || undefined,
          roleTitle: payload.roleTitle?.trim() || undefined,
          roleLocation: payload.roleLocation?.trim() || undefined,
          roleSalary: payload.roleSalary?.trim() || undefined,
          roleUrl: normalizedRoleUrl ?? undefined,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        claim?: Partial<StartupClaimRecord>;
      };

      if (!res.ok || data.ok === false) {
        return {
          ok: false,
          mode: 'remote',
          error: data.error || `Claim submission failed (${res.status}).`,
        };
      }

      const claim: StartupClaimRecord = {
        id: data.claim?.id || `claim-${Date.now()}`,
        companyName: data.claim?.companyName || companyName,
        websiteUrl: data.claim?.websiteUrl || website.url,
        websiteDomain: data.claim?.websiteDomain || website.domain,
        founderName: data.claim?.founderName || payload.founderName?.trim() || '',
        founderEmail: data.claim?.founderEmail || founderEmail,
        atsProvider: data.claim?.atsProvider || atsProvider,
        atsSlug: data.claim?.atsSlug ?? (atsSlug || null),
        roleTitle: data.claim?.roleTitle ?? (payload.roleTitle?.trim() || null),
        roleLocation: data.claim?.roleLocation ?? (payload.roleLocation?.trim() || null),
        roleSalary: data.claim?.roleSalary ?? (payload.roleSalary?.trim() || null),
        roleUrl: data.claim?.roleUrl ?? normalizedRoleUrl,
        status: data.claim?.status || 'pending_verification',
        createdAt: data.claim?.createdAt || new Date().toISOString(),
      };

      persistLocalClaim(claim);
      return { ok: true, mode: 'remote', claim };
    } catch (err) {
      return {
        ok: false,
        mode: 'remote',
        error: err instanceof Error ? err.message : 'Network error submitting startup claim.',
      };
    }
  }

  const localClaim: StartupClaimRecord = {
    id: `local-${website.domain}-${Date.now()}`,
    companyName,
    websiteUrl: website.url,
    websiteDomain: website.domain,
    founderName: payload.founderName?.trim() || '',
    founderEmail,
    atsProvider,
    atsSlug: atsSlug || null,
    roleTitle: payload.roleTitle?.trim() || null,
    roleLocation: payload.roleLocation?.trim() || null,
    roleSalary: payload.roleSalary?.trim() || null,
    roleUrl: normalizedRoleUrl,
    status: 'pending_verification',
    createdAt: new Date().toISOString(),
  };

  persistLocalClaim(localClaim);
  return { ok: true, mode: 'local', claim: localClaim };
}

export async function createShareLink(
  report: RealityCheckReport,
  candidate: CandidateResume,
): Promise<ShareLinkResult> {
  // Strictly anonymized payload — never transmits candidate name, email, or raw resume text
  const anonymized: AnonymizedSharePayload = {
    editionNumber: (report.editionNumber || '001').trim().slice(0, 32),
    role: stripPiiText(report.topRoles[0]?.role || candidate.roles[0] || 'Software Engineer', 80),
    verdictHeadline: stripPiiText(report.verdictHeadline, 200),
    verdictSubline: stripPiiText(report.verdictSubline, 320),
    shareOneLiner: stripPiiText(report.shareOneLiner, 280),
    strongFitCount: report.strongFitCount,
    goodFitCount: report.goodFitCount,
    totalJobsScanned: report.totalJobsScanned,
    topMissingSkills: report.topMissingSkills.slice(0, 5).map((item) => ({
      skill: stripPiiText(item.skill, 48),
      demandCount: item.demandCount,
      demandPct: item.demandPct,
      unlocksCount: item.unlocksCount,
    })),
  };

  const base = getApiBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/api/reality-check/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(anonymized),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        slug?: string;
        url?: string;
        error?: string;
      };
      if (res.ok && data.ok !== false && data.url) {
        return {
          ok: true,
          mode: 'remote',
          slug: data.slug,
          url: data.url,
        };
      }
      return {
        ok: false,
        mode: 'remote',
        url: buildLocalShareUrl(anonymized),
        error: data.error || `Could not create hosted share link (${res.status}).`,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'remote',
        url: buildLocalShareUrl(anonymized),
        error: err instanceof Error ? err.message : 'Network error creating share link.',
      };
    }
  }

  return {
    ok: true,
    mode: 'local',
    url: buildLocalShareUrl(anonymized),
  };
}

function buildLocalShareUrl(payload: AnonymizedSharePayload): string {
  const compact = {
    e: payload.editionNumber,
    r: payload.role,
    h: payload.verdictHeadline,
    s: payload.strongFitCount,
    g: payload.goodFitCount,
    t: payload.totalJobsScanned,
    m: payload.topMissingSkills.slice(0, 3).map((item) => item.skill),
  };
  const encoded = encodeBase64Url(JSON.stringify(compact));
  const origin =
    typeof window !== 'undefined' && window.location
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://jobpilot.vercel.app/';
  const cleanOrigin = origin.endsWith('/') ? origin : `${origin}/`;
  return `${cleanOrigin}#rc=${encoded}`;
}
