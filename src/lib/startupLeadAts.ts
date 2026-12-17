import type {
  RealJob,
  StartupLead,
  StartupLeadAtsProvider,
  StartupLeadOpening,
} from '../types';
import { inferApplicationKind } from './applicationStore';
import { isNonEngineeringRole } from './feedHygiene';
import { normalizeCompanyDomain, normalizeSafeHttpUrl } from './startupLeadStore';

export interface ParsedAtsBoard {
  provider: StartupLeadAtsProvider;
  slug: string;
  canonicalUrl: string;
}

const SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,79}$/i;

function sanitizeSlug(raw: string): string {
  const cleaned = decodeURIComponent(raw).trim().replace(/^\/+|\/+$/g, '');
  return SLUG_RE.test(cleaned) ? cleaned : '';
}

export function buildCanonicalAtsUrl(provider: StartupLeadAtsProvider, slug: string): string {
  switch (provider) {
    case 'greenhouse':
      return `https://boards.greenhouse.io/${encodeURIComponent(slug)}`;
    case 'lever':
      return `https://jobs.lever.co/${encodeURIComponent(slug)}`;
    case 'ashby':
      return `https://jobs.ashbyhq.com/${encodeURIComponent(slug)}`;
  }
}

export function formatAtsProviderLabel(provider: StartupLeadAtsProvider): string {
  switch (provider) {
    case 'greenhouse':
      return 'Greenhouse';
    case 'lever':
      return 'Lever';
    case 'ashby':
      return 'Ashby';
  }
}

/**
 * Extracts a supported public ATS provider + board slug from a pasted careers or job URL.
 * Supports Greenhouse (`boards.greenhouse.io`, `job-boards.greenhouse.io`),
 * Lever (`jobs.lever.co`), and Ashby (`jobs.ashbyhq.com`).
 */
export function parseAtsBoardUrl(rawUrl: string): ParsedAtsBoard | null {
  const safe = normalizeSafeHttpUrl(rawUrl);
  if (!safe) return null;

  let parsed: URL;
  try {
    parsed = new URL(safe);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const segments = parsed.pathname.split('/').filter(Boolean);

  // Greenhouse hosted boards & API URLs
  if (
    host === 'boards.greenhouse.io' ||
    host === 'job-boards.greenhouse.io' ||
    host === 'job-boards.eu.greenhouse.io' ||
    host === 'boards.eu.greenhouse.io'
  ) {
    const first = segments[0] === 'embed' ? (parsed.searchParams.get('for') ?? '') : (segments[0] ?? '');
    const slug = sanitizeSlug(first);
    if (slug) {
      return {
        provider: 'greenhouse',
        slug,
        canonicalUrl: buildCanonicalAtsUrl('greenhouse', slug),
      };
    }
  }
  if (host === 'boards-api.greenhouse.io' && segments[0] === 'v1' && segments[1] === 'boards' && segments[2]) {
    const slug = sanitizeSlug(segments[2]);
    if (slug) {
      return {
        provider: 'greenhouse',
        slug,
        canonicalUrl: buildCanonicalAtsUrl('greenhouse', slug),
      };
    }
  }

  // Lever hosted boards & API URLs
  if (host === 'jobs.lever.co' || host === 'jobs.eu.lever.co') {
    const slug = sanitizeSlug(segments[0] ?? '');
    if (slug) {
      return {
        provider: 'lever',
        slug,
        canonicalUrl: buildCanonicalAtsUrl('lever', slug),
      };
    }
  }
  if (host === 'api.lever.co' && segments[0] === 'v0' && segments[1] === 'postings' && segments[2]) {
    const slug = sanitizeSlug(segments[2]);
    if (slug) {
      return {
        provider: 'lever',
        slug,
        canonicalUrl: buildCanonicalAtsUrl('lever', slug),
      };
    }
  }

  // Ashby hosted boards & API URLs
  if (host === 'jobs.ashbyhq.com') {
    const slug = sanitizeSlug(segments[0] ?? '');
    if (slug) {
      return {
        provider: 'ashby',
        slug,
        canonicalUrl: buildCanonicalAtsUrl('ashby', slug),
      };
    }
  }
  if (host === 'api.ashbyhq.com' && segments[0] === 'posting-api' && segments[1] === 'job-board' && segments[2]) {
    const slug = sanitizeSlug(segments[2]);
    if (slug) {
      return {
        provider: 'ashby',
        slug,
        canonicalUrl: buildCanonicalAtsUrl('ashby', slug),
      };
    }
  }

  return null;
}

/**
 * Derives 1–2 likely public ATS board slugs from a startup's domain and company name.
 */
export function deriveCandidateSlugs(lead: Pick<StartupLead, 'companyName' | 'domain'>): string[] {
  const out: string[] = [];
  const push = (val: string) => {
    const clean = val.toLowerCase().replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '');
    if (clean.length >= 2 && !out.includes(clean)) {
      out.push(clean);
    }
  };

  const domain = normalizeCompanyDomain(lead.domain);
  if (domain) {
    const firstLabel = domain.split('.')[0] ?? '';
    push(firstLabel);
    if (firstLabel.includes('-')) {
      push(firstLabel.replace(/-/g, ''));
    }
  }

  const compactName = lead.companyName
    .toLowerCase()
    .replace(/\b(?:inc|llc|ltd|labs|ai|io|hq|technologies|tech)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
  if (compactName.length >= 2) {
    push(compactName);
  }

  return out.slice(0, 2);
}

function isRelevantOpening(title: string): { keep: boolean; isInternship: boolean } {
  const isInternship = inferApplicationKind(title) === 'internship';
  if (isInternship) return { keep: true, isInternship: true };
  if (isNonEngineeringRole(title)) return { keep: false, isInternship: false };
  const engineeringLike =
    /\b(?:engineer|developer|swe|sre|devops|architect|scientist|frontend|backend|fullstack|full-stack|mobile|ios|android|security|infrastructure|platform|software|ml|ai|data|systems|research)\b/i.test(
      title,
    );
  return { keep: engineeringLike, isInternship: false };
}

function normalizeIsoDate(raw: unknown): string | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const d = new Date(raw > 1e12 ? raw : raw * 1000);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  if (typeof raw === 'string' && raw.trim()) {
    const d = new Date(raw.trim());
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  return undefined;
}

export type FetchAtsOpeningsResult =
  | {
      ok: true;
      openings: StartupLeadOpening[];
      totalBoardJobs: number;
    }
  | {
      ok: false;
      notFound: boolean;
      error: string;
    };

function sortOpenings(openings: StartupLeadOpening[]): StartupLeadOpening[] {
  return [...openings].sort((a, b) => {
    if (a.isInternship !== b.isInternship) return a.isInternship ? -1 : 1;
    if (a.postedAt && b.postedAt && a.postedAt !== b.postedAt) {
      return b.postedAt.localeCompare(a.postedAt);
    }
    return a.title.localeCompare(b.title);
  });
}

/**
 * Fetches live openings directly in the browser from CORS-enabled public Greenhouse, Lever, or Ashby APIs.
 */
export async function fetchAtsBoardOpenings(
  provider: StartupLeadAtsProvider,
  slug: string,
  signal?: AbortSignal,
): Promise<FetchAtsOpeningsResult> {
  const cleanSlug = sanitizeSlug(slug);
  if (!cleanSlug) {
    return { ok: false, notFound: true, error: 'Invalid ATS board slug.' };
  }

  let endpoint = '';
  if (provider === 'greenhouse') {
    endpoint = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(cleanSlug)}/jobs`;
  } else if (provider === 'lever') {
    endpoint = `https://api.lever.co/v0/postings/${encodeURIComponent(cleanSlug)}?mode=json`;
  } else {
    endpoint = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(cleanSlug)}`;
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, notFound: false, error: 'Check cancelled.' };
    }
    return { ok: false, notFound: false, error: 'Network error while reaching ATS board.' };
  }

  if (response.status === 404) {
    return {
      ok: false,
      notFound: true,
      error: `No public ${formatAtsProviderLabel(provider)} board found for "${cleanSlug}".`,
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      notFound: false,
      error: `${formatAtsProviderLabel(provider)} returned HTTP ${response.status}.`,
    };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { ok: false, notFound: false, error: 'Invalid JSON returned by ATS board.' };
  }

  const openings: StartupLeadOpening[] = [];
  let totalBoardJobs = 0;

  if (provider === 'greenhouse') {
    const rawJobs =
      payload && typeof payload === 'object' && Array.isArray((payload as { jobs?: unknown }).jobs)
        ? ((payload as { jobs: Record<string, unknown>[] }).jobs)
        : [];
    totalBoardJobs = rawJobs.length;
    for (const item of rawJobs) {
      const title = typeof item.title === 'string' ? item.title.trim() : '';
      if (!title) continue;
      const rel = isRelevantOpening(title);
      if (!rel.keep) continue;
      const id = String(item.id ?? title);
      const locObj = item.location as { name?: unknown } | undefined;
      const location = typeof locObj?.name === 'string' ? locObj.name.trim() : 'Location unlisted';
      const url =
        normalizeSafeHttpUrl(item.absolute_url) ?? buildCanonicalAtsUrl('greenhouse', cleanSlug);
      openings.push({
        id: `gh:${id}`,
        title,
        location,
        url,
        isInternship: rel.isInternship,
        postedAt: normalizeIsoDate(item.updated_at ?? item.first_published),
      });
    }
  } else if (provider === 'lever') {
    const rawJobs = Array.isArray(payload) ? (payload as Record<string, unknown>[]) : [];
    totalBoardJobs = rawJobs.length;
    for (const item of rawJobs) {
      const title = typeof item.text === 'string' ? item.text.trim() : '';
      if (!title) continue;
      const rel = isRelevantOpening(title);
      if (!rel.keep) continue;
      const id = String(item.id ?? title);
      const cat = item.categories as { location?: unknown } | undefined;
      const location = typeof cat?.location === 'string' ? cat.location.trim() : 'Location unlisted';
      const url =
        normalizeSafeHttpUrl(item.hostedUrl ?? item.applyUrl) ??
        buildCanonicalAtsUrl('lever', cleanSlug);
      openings.push({
        id: `lv:${id}`,
        title,
        location,
        url,
        isInternship: rel.isInternship,
        postedAt: normalizeIsoDate(item.createdAt),
      });
    }
  } else {
    const rawJobs =
      payload && typeof payload === 'object' && Array.isArray((payload as { jobs?: unknown }).jobs)
        ? ((payload as { jobs: Record<string, unknown>[] }).jobs)
        : [];
    totalBoardJobs = rawJobs.length;
    for (const item of rawJobs) {
      const title = typeof item.title === 'string' ? item.title.trim() : '';
      if (!title) continue;
      const rel = isRelevantOpening(title);
      if (!rel.keep) continue;
      const id = String(item.id ?? title);
      const location =
        typeof item.location === 'string' && item.location.trim()
          ? item.location.trim()
          : 'Location unlisted';
      const url =
        normalizeSafeHttpUrl(item.jobUrl ?? item.applyUrl) ??
        buildCanonicalAtsUrl('ashby', cleanSlug);
      openings.push({
        id: `ab:${id}`,
        title,
        location,
        url,
        isInternship: rel.isInternship,
        postedAt: normalizeIsoDate(item.publishedAt),
      });
    }
  }

  return {
    ok: true,
    openings: sortOpenings(openings).slice(0, 60),
    totalBoardJobs,
  };
}

export type ProbeLeadAtsResult =
  | {
      found: true;
      provider: StartupLeadAtsProvider;
      slug: string;
      careersUrl: string;
      openings: StartupLeadOpening[];
      totalBoardJobs: number;
    }
  | {
      found: false;
      checkedSlugs: string[];
    };

/**
 * Probes Greenhouse, Lever, and Ashby public CORS APIs for a saved startup's likely slug(s).
 * Never scrapes arbitrary company homepages (which are blocked by browser CORS on static hosting).
 */
export async function probeLeadAtsBoards(
  lead: Pick<StartupLead, 'companyName' | 'domain'>,
  signal?: AbortSignal,
): Promise<ProbeLeadAtsResult> {
  const slugs = deriveCandidateSlugs(lead);
  const providers: StartupLeadAtsProvider[] = ['greenhouse', 'ashby', 'lever'];

  for (const slug of slugs) {
    const checks = await Promise.all(
      providers.map(async (provider) => ({
        provider,
        slug,
        res: await fetchAtsBoardOpenings(provider, slug, signal),
      })),
    );
    const hit = checks.find((c) => c.res.ok);
    if (hit && hit.res.ok) {
      return {
        found: true,
        provider: hit.provider,
        slug: hit.slug,
        careersUrl: buildCanonicalAtsUrl(hit.provider, hit.slug),
        openings: hit.res.openings,
        totalBoardJobs: hit.res.totalBoardJobs,
      };
    }
  }

  return { found: false, checkedSlugs: slugs };
}

/**
 * Computes which openings are newly seen since the previous check.
 * The first check establishes a baseline (`newCount = 0`) so all existing postings don't fire false "New" alerts.
 */
export function diffOpeningsWithSeen(
  incoming: StartupLeadOpening[],
  prevSeenIds?: string[],
): {
  openings: StartupLeadOpening[];
  seenOpeningIds: string[];
  newCount: number;
} {
  const hasBaseline = Boolean(prevSeenIds && prevSeenIds.length > 0);
  const seenSet = new Set(prevSeenIds ?? []);
  let newCount = 0;

  const tagged = incoming.map((opening) => {
    const isNew = hasBaseline && !seenSet.has(opening.id);
    if (isNew) newCount += 1;
    seenSet.add(opening.id);
    return { ...opening, isNew };
  });

  // Sort new openings to the top, then internships, then original order
  tagged.sort((a, b) => {
    if (Boolean(a.isNew) !== Boolean(b.isNew)) return a.isNew ? -1 : 1;
    if (a.isInternship !== b.isInternship) return a.isInternship ? -1 : 1;
    return 0;
  });

  return {
    openings: tagged,
    seenOpeningIds: Array.from(seenSet).slice(-400),
    newCount,
  };
}

export interface LocalFeedMatchSummary {
  totalRoles: number;
  internshipRoles: number;
  detectedBoard: ParsedAtsBoard | null;
}

/**
 * Zero-network check against JobPilot's already-loaded public feed (`jobs.json`).
 * Recognizes if the startup already appears in JobPilot's curated 160+ ATS boards.
 */
export function matchLeadInLocalFeed(
  lead: Pick<StartupLead, 'companyName' | 'domain'>,
  jobs: RealJob[],
): LocalFeedMatchSummary {
  if (jobs.length === 0) {
    return { totalRoles: 0, internshipRoles: 0, detectedBoard: null };
  }
  const targetName = lead.companyName.trim().toLowerCase();
  const targetDomain = normalizeCompanyDomain(lead.domain);

  let totalRoles = 0;
  let internshipRoles = 0;
  let detectedBoard: ParsedAtsBoard | null = null;

  for (const job of jobs) {
    const companyMatches =
      targetName.length >= 2 && job.company.trim().toLowerCase() === targetName;
    const linkDomain = normalizeCompanyDomain(job.link || job.sourceUrl);
    const domainMatches = Boolean(targetDomain && linkDomain && linkDomain === targetDomain);

    if (!companyMatches && !domainMatches) continue;
    totalRoles += 1;
    if (inferApplicationKind(job.title) === 'internship') {
      internshipRoles += 1;
    }
    if (!detectedBoard) {
      detectedBoard = parseAtsBoardUrl(job.link) ?? parseAtsBoardUrl(job.sourceUrl);
    }
  }

  return { totalRoles, internshipRoles, detectedBoard };
}
