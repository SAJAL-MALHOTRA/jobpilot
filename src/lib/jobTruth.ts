// Pure deterministic helpers for job freshness, ghost-job repost detection,
// remote/geographic eligibility, and visa sponsorship signals.
// Zero side effects, zero network calls — safe to run on every render.

import type { RealJob, RemoteEligibility, VisaSignal } from '../types';

export type SignalTone = 'ok' | 'warn' | 'neutral';

export interface FreshnessSignal {
  daysOpen: number | null;
  isFresh24h: boolean;
  isFresh72h: boolean;
  isStale: boolean;
  isReposted: boolean;
  label: string | null;
  tone: SignalTone;
}

export interface EligibilityBadge {
  eligibility: RemoteEligibility;
  label: string;
  shortLabel: string;
  tone: SignalTone;
}

export interface VisaBadge {
  signal: Exclude<VisaSignal, 'unknown'>;
  label: string;
  tone: 'ok' | 'warn';
}

const WORLDWIDE_LOC_RE = /\b(?:worldwide|global|anywhere|international|distributed|all\s+locations)\b/i;
const WORLDWIDE_BODY_RE =
  /\b(?:remote\s+(?:worldwide|globally|anywhere)|work\s+from\s+anywhere|hire\s+(?:worldwide|globally|anywhere|internationally)|hiring\s+(?:worldwide|globally|anywhere)|anywhere\s+in\s+the\s+world|worldwide\s+remote|global\s+remote|eor|deel|remote\.com|fully\s+async|async[- ]first)\b/i;
const WORLDWIDE_BROAD_RE =
  /\b(?:worldwide|global|anywhere|international|eor|deel|remote\.com|async)\b/i;

const INDIA_LOC_CI_RE = /\b(?:india|apac)\b|utc\s*\+\s*5(?::?30)?/i;
const INDIA_LOC_CS_RE = /\bIST\b/;
const INDIA_BODY_RE =
  /\b(?:remote\s+(?:in|from)\s+india|hire\s+in\s+india|hiring\s+in\s+india|based\s+in\s+india|india\s+time\s*zone|ist\s+(?:overlap|hours|time\s*zone)|apac\s+(?:remote|time\s*zone)|utc\s*\+\s*5(?::?30)?)\b/i;

const US_ONLY_TEXT_RE =
  /\b(?:us\s+only|usa\s+only|u\.s\.?\s+only|us-only|united\s+states\s+only|us[- ]based|u\.s\.?[- ]based|must\s+(?:reside|be\s+located|be\s+based)\s+in\s+(?:the\s+)?(?:us|usa|u\.s\.?|united\s+states)|authorized\s+to\s+work\s+in\s+(?:the\s+)?(?:us|usa|u\.s\.?|united\s+states)|within\s+the\s+(?:us|usa|u\.s\.?|united\s+states)\s+only|remote\s+(?:within|in)\s+(?:the\s+)?(?:us|usa|u\.s\.?|united\s+states))\b/i;

const US_LOC_CI_RE =
  /\b(?:united\s+states|usa|u\.s\.a?\.?|san\s+francisco|bay\s+area|new\s+york|nyc|seattle|austin|boston|chicago|los\s+angeles|denver|miami|atlanta|dallas|portland|san\s+mateo|menlo\s+park|palo\s+alto|mountain\s+view|sunnyvale|bellevue|washington,?\s*d\.?c\.?)\b/i;
const US_LOC_CS_RE =
  /\b(?:US|U\.S\.A?)\b|,\s*(?:CA|NY|TX|WA|MA|IL|CO|FL|GA|OR|VA|NC|NJ|PA|AZ|UT|OH|MI|MN|MD|DC)\b|^US-[A-Z]{2}\b/;

const REGIONAL_LOC_RE =
  /\b(?:eu|europe|european|uk|united\s+kingdom|london|canada|toronto|vancouver|montreal|emea|north\s+america|americas|amer|latam|latin\s+america|brazil|colombia|mexico|argentina|chile|germany|berlin|munich|france|paris|spain|madrid|barcelona|poland|warsaw|sweden|stockholm|netherlands|amsterdam|ireland|dublin|portugal|lisbon|italy|milan|belgium|brussels|austria|vienna|finland|helsinki|denmark|copenhagen|norway|oslo|czech|prague|romania|bucharest|estonia|tallinn|greece|athens|hungary|budapest|ukraine|serbia|croatia|bulgaria|israel|tel\s+aviv|japan|tokyo|singapore|korea|seoul|thailand|bangkok|taiwan|taipei|hong\s+kong|philippines|manila|vietnam|indonesia|malaysia|australia|sydney|melbourne|new\s+zealand|auckland|switzerland|zurich|uae|dubai|abu\s+dhabi|cet|cest)\b/i;
const REGIONAL_TEXT_RE =
  /\b(?:eu\s+only|europe\s+only|uk\s+only|canada\s+only|emea\s+only|north\s+america\s+only|americas\s+only|latam\s+only|us\s*(?:&|and|\/)\s*canada|us\s+or\s+canada|canada\s+or\s+(?:the\s+)?united\s+states|european\s+time\s*zones?|cet\s*[±+-]|must\s+(?:reside|be\s+located|be\s+based)\s+in\s+(?:the\s+)?(?:eu|europe|uk|canada|emea|north\s+america|americas|latam))\b/i;

const CITIZENSHIP_REQUIRED_RE =
  /\b(?:u\.?s\.?\s+citizens?(?:hip)?|security\s+clearance|top\s+secret|ts\/sci|\bitar\b|export\s+control|no\s+(?:visa\s+)?sponsorship|not\s+(?:able\s+to\s+)?sponsor|unable\s+to\s+sponsor|cannot\s+sponsor|can\s+not\s+sponsor|will\s+not\s+sponsor|won't\s+sponsor|does\s+not\s+sponsor|do\s+not\s+sponsor|without\s+(?:visa\s+)?sponsorship)\b/i;

const VISA_SPONSORSHIP_RE =
  /\b(?:visa\s+sponsorship\s+(?:is\s+)?available|we\s+(?:do\s+)?sponsor|sponsorship\s+(?:is\s+)?(?:provided|available|offered)|h-?1b|relocation\s+and\s+visa|sponsor\s+visas?)\b/i;

const VISA_NEGATION_PREFIX_RE =
  /\b(?:no|not|unable|cannot|can't|won't|without|don't|doesn't|will\s+not|does\s+not|unable\s+to)\s+(?:\w+\s+){0,4}$/i;

/**
 * Deterministic fallback classifier matching scripts/enrich-jobs.mjs.
 * Used defensively whenever a RealJob has not yet been stamped with remoteEligibility.
 */
export function classifyRemoteEligibility(job: RealJob): RemoteEligibility {
  if (job.indiaOnSite) return 'india_onsite';
  if (!job.remote) return 'onsite';

  const loc = String(job.location || '');
  const body = String(job.text || '');
  const combined = `${loc}\n${body}`;

  const hasGlobal = WORLDWIDE_LOC_RE.test(loc) || WORLDWIDE_BODY_RE.test(body);
  const hasIndia = INDIA_LOC_CI_RE.test(loc) || INDIA_LOC_CS_RE.test(loc) || INDIA_BODY_RE.test(body);
  const hasRegionalLoc = REGIONAL_LOC_RE.test(loc);
  const hasUsLoc = US_LOC_CI_RE.test(loc) || US_LOC_CS_RE.test(loc);

  if (US_ONLY_TEXT_RE.test(combined) && !hasGlobal && !hasIndia && !REGIONAL_TEXT_RE.test(combined)) {
    return 'us_only';
  }
  if (hasUsLoc && !hasRegionalLoc && !hasGlobal && !hasIndia) {
    return 'us_only';
  }
  if ((REGIONAL_TEXT_RE.test(combined) || hasRegionalLoc) && !hasGlobal && !hasIndia) {
    return 'regional_only';
  }
  if (hasIndia) {
    return 'india_overlap';
  }
  if (hasGlobal || WORLDWIDE_BROAD_RE.test(combined) || job.indiaFriendly) {
    return 'worldwide';
  }
  return 'onsite';
}

/**
 * Deterministic fallback classifier matching scripts/enrich-jobs.mjs.
 * Used defensively whenever a RealJob has not yet been stamped with visaSignal.
 */
export function classifyVisaSignal(job: RealJob): VisaSignal {
  const text = String(job.text || '');
  if (CITIZENSHIP_REQUIRED_RE.test(text)) {
    return 'citizenship_required';
  }
  const match = VISA_SPONSORSHIP_RE.exec(text);
  if (match) {
    const prefix = text.slice(Math.max(0, match.index - 45), match.index);
    if (!VISA_NEGATION_PREFIX_RE.test(prefix)) {
      return 'sponsorship';
    }
  }
  return 'unknown';
}

/**
 * Computes freshness and ghost-job signals for a listing relative to refIso (defaults to Date.now()).
 * Intentionally returns label: null for normal mid-aged roles to keep the UI calm.
 */
export function getFreshnessSignal(job: RealJob, refIso?: string): FreshnessSignal {
  const repostedCount =
    typeof job.repostedCount === 'number' && Number.isFinite(job.repostedCount) && job.repostedCount > 0
      ? Math.floor(job.repostedCount)
      : 0;
  const isReposted = repostedCount >= 1;

  const parsedRef = refIso ? Date.parse(refIso) : Number.NaN;
  const refMs = Number.isNaN(parsedRef) ? Date.now() : parsedRef;

  const originIso = job.firstSeenAt || job.postedAt;
  const originMs = originIso ? Date.parse(originIso) : Number.NaN;

  if (Number.isNaN(originMs)) {
    return {
      daysOpen: null,
      isFresh24h: false,
      isFresh72h: false,
      isStale: false,
      isReposted,
      label: isReposted ? `Reposted ${repostedCount + 1}×` : null,
      tone: isReposted ? 'warn' : 'neutral',
    };
  }

  const diffMs = Math.max(0, refMs - originMs);
  const diffHours = diffMs / 3_600_000;
  const daysOpen = Math.floor(diffMs / 86_400_000);
  const isFresh24h = !isReposted && diffHours <= 24;
  const isFresh72h = !isReposted && diffHours <= 72;
  const isStale = daysOpen >= 30;

  if (isReposted) {
    return {
      daysOpen,
      isFresh24h,
      isFresh72h,
      isStale,
      isReposted,
      label: `Reposted ${repostedCount + 1}×`,
      tone: 'warn',
    };
  }

  if (isFresh24h) {
    return {
      daysOpen,
      isFresh24h,
      isFresh72h,
      isStale,
      isReposted,
      label: 'Fresh <24h',
      tone: 'ok',
    };
  }

  if (isStale) {
    return {
      daysOpen,
      isFresh24h,
      isFresh72h,
      isStale,
      isReposted,
      label: `Open ${daysOpen}d`,
      tone: 'warn',
    };
  }

  return {
    daysOpen,
    isFresh24h,
    isFresh72h,
    isStale,
    isReposted,
    label: null,
    tone: 'neutral',
  };
}

/**
 * Returns a concise remote/geographic eligibility badge, or null for standard on-site roles.
 */
export function getEligibilityBadge(job: RealJob): EligibilityBadge | null {
  const eligibility: RemoteEligibility = job.remoteEligibility ?? classifyRemoteEligibility(job);

  switch (eligibility) {
    case 'worldwide':
      return {
        eligibility,
        label: 'Worldwide / EOR',
        shortLabel: 'Worldwide',
        tone: 'ok',
      };
    case 'india_overlap':
      return {
        eligibility,
        label: 'IST / APAC remote',
        shortLabel: 'IST / APAC',
        tone: 'ok',
      };
    case 'india_onsite':
      return {
        eligibility,
        label: 'India on-site',
        shortLabel: 'India on-site',
        tone: 'neutral',
      };
    case 'us_only':
      return {
        eligibility,
        label: 'US-only remote',
        shortLabel: 'US-only remote',
        tone: 'warn',
      };
    case 'regional_only':
      return {
        eligibility,
        label: 'Regional remote',
        shortLabel: 'Regional remote',
        tone: 'neutral',
      };
    case 'onsite':
    default:
      return null;
  }
}

/**
 * Returns an explicit visa / citizenship signal badge when detected in the posting, else null.
 */
export function getVisaBadge(job: RealJob): VisaBadge | null {
  const signal: VisaSignal = job.visaSignal ?? classifyVisaSignal(job);

  if (signal === 'sponsorship') {
    return {
      signal,
      label: 'Sponsors visa',
      tone: 'ok',
    };
  }

  if (signal === 'citizenship_required') {
    return {
      signal,
      label: 'No sponsorship / Citizenship req.',
      tone: 'warn',
    };
  }

  return null;
}

/**
 * Convenience predicate for the "Hide US-only" feed filter.
 */
export function isUsOnlyRemote(job: RealJob): boolean {
  return (job.remoteEligibility ?? classifyRemoteEligibility(job)) === 'us_only';
}
