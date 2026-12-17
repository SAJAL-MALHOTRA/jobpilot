import type { StartupLead } from '../types';
import {
  createStartupLeadId,
  normalizeCompanyDomain,
  normalizeSafeHttpUrl,
} from './startupLeadStore';

export interface RadarStartup {
  id: string;
  source: 'yc_hiring' | 'show_hn';
  companyName: string;
  domain: string;
  website: string;
  tagline: string;
  niche?: string;
  teamSize?: string;
  batchOrDate?: string;
  sourceUrl: string;
  location?: string;
}

const FETCH_TIMEOUT_MS = 9000;
const YC_HIRING_API_URL = 'https://yc-oss.github.io/api/companies/hiring.json';
const SHOW_HN_API_URL =
  'https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&hitsPerPage=40';

const EXCLUDED_RADAR_HOSTS = [
  'github.com',
  'gitlab.com',
  'bitbucket.org',
  'youtube.com',
  'youtu.be',
  'medium.com',
  'twitter.com',
  'x.com',
  'substack.com',
  'news.ycombinator.com',
  'ycombinator.com',
  'linkedin.com',
  'instagram.com',
  'facebook.com',
  'tiktok.com',
  'reddit.com',
  'discord.gg',
  'discord.com',
  'vimeo.com',
  'loom.com',
  'npmjs.com',
  'pypi.org',
  'arxiv.org',
  'docs.google.com',
  'drive.google.com',
  'notion.so',
  'huggingface.co',
  'wikipedia.org',
  't.me',
  'bit.ly',
  'tinyurl.com',
];

function isExcludedRadarHost(domain: string): boolean {
  const lower = domain.toLowerCase();
  return EXCLUDED_RADAR_HOSTS.some(
    (blocked) => lower === blocked || lower.endsWith(`.${blocked}`),
  );
}

function cleanText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim();
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Feed returned HTTP ${res.status}.`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out. Check your connection and try again.');
    }
    if (err instanceof Error) {
      throw err;
    }
    throw new Error('Could not reach public startup feed.');
  } finally {
    globalThis.clearTimeout(timer);
  }
}

interface ParsedYcBatch {
  label?: string;
  sortKey: number;
}

const SEASON_TO_CODE: Record<string, { code: string; order: number }> = {
  winter: { code: 'W', order: 1 },
  w: { code: 'W', order: 1 },
  spring: { code: 'X', order: 2 },
  x: { code: 'X', order: 2 },
  summer: { code: 'S', order: 3 },
  s: { code: 'S', order: 3 },
  fall: { code: 'F', order: 4 },
  autumn: { code: 'F', order: 4 },
  f: { code: 'F', order: 4 },
};

function parseYcBatch(raw: unknown): ParsedYcBatch {
  const text = cleanText(raw);
  if (!text) return { sortKey: 0 };

  const shortMatch = text.match(/^([WSXF])(\d{2})$/i);
  if (shortMatch) {
    const season = SEASON_TO_CODE[shortMatch[1].toLowerCase()];
    const year = 2000 + Number(shortMatch[2]);
    if (season && !Number.isNaN(year)) {
      return {
        label: `${season.code}${shortMatch[2]}`,
        sortKey: year * 10 + season.order,
      };
    }
  }

  const fullMatch = text.match(/^(Winter|Spring|Summer|Fall|Autumn)\s+(\d{4})$/i);
  if (fullMatch) {
    const season = SEASON_TO_CODE[fullMatch[1].toLowerCase()];
    const year = Number(fullMatch[2]);
    if (season && !Number.isNaN(year)) {
      const yy = String(year).slice(-2);
      return {
        label: `${season.code}${yy}`,
        sortKey: year * 10 + season.order,
      };
    }
  }

  return { label: text, sortKey: 0 };
}

interface RawYcCompany {
  id?: string | number;
  name?: string;
  slug?: string;
  website?: string;
  one_liner?: string;
  long_description?: string;
  team_size?: number | string | null;
  batch?: string;
  industry?: string;
  subindustry?: string;
  industries?: string[];
  tags?: string[];
  all_locations?: string;
  url?: string;
  launched_at?: number;
}

export async function fetchYcHiringStartups(limit = 40): Promise<RadarStartup[]> {
  const payload = await fetchJsonWithTimeout<unknown>(YC_HIRING_API_URL);
  if (!Array.isArray(payload)) {
    throw new Error('Unexpected YC hiring feed response.');
  }

  interface CandidateEntry {
    item: RadarStartup;
    batchSortKey: number;
    launchedAt: number;
  }

  const byDomain = new Map<string, CandidateEntry>();

  for (const rawEntry of payload) {
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) continue;
    const row = rawEntry as RawYcCompany;

    const companyName = cleanText(row.name);
    if (!companyName) continue;

    const domain = normalizeCompanyDomain(row.website);
    if (!domain || isExcludedRadarHost(domain)) continue;

    const website = normalizeSafeHttpUrl(row.website) ?? `https://${domain}`;
    const parsedBatch = parseYcBatch(row.batch);
    const launchedAt =
      typeof row.launched_at === 'number' && Number.isFinite(row.launched_at)
        ? row.launched_at
        : 0;

    const existing = byDomain.get(domain);
    if (existing && existing.batchSortKey >= parsedBatch.sortKey) {
      continue;
    }

    const tagline =
      cleanText(row.one_liner) ||
      cleanText(row.long_description).slice(0, 140) ||
      'YC-backed startup actively hiring';

    const niche =
      cleanText(row.subindustry) ||
      cleanText(row.industry) ||
      (Array.isArray(row.industries) ? cleanText(row.industries[0]) : '') ||
      (Array.isArray(row.tags) ? cleanText(row.tags[0]) : '') ||
      undefined;

    let teamSize: string | undefined;
    if (typeof row.team_size === 'number' && Number.isFinite(row.team_size) && row.team_size > 0) {
      teamSize = String(Math.round(row.team_size));
    } else if (typeof row.team_size === 'string' && row.team_size.trim()) {
      teamSize = row.team_size.trim();
    }

    const slug = cleanText(row.slug);
    const sourceUrl =
      normalizeSafeHttpUrl(row.url) ??
      (slug ? `https://www.ycombinator.com/companies/${encodeURIComponent(slug)}` : website);

    const location = cleanText(row.all_locations) || undefined;
    const rawId = row.id !== undefined && row.id !== null ? String(row.id) : slug || domain;

    byDomain.set(domain, {
      batchSortKey: parsedBatch.sortKey,
      launchedAt,
      item: {
        id: `yc_${rawId}`,
        source: 'yc_hiring',
        companyName,
        domain,
        website,
        tagline,
        niche,
        teamSize,
        batchOrDate: parsedBatch.label,
        sourceUrl,
        location,
      },
    });
  }

  return Array.from(byDomain.values())
    .sort((a, b) => {
      if (b.batchSortKey !== a.batchSortKey) return b.batchSortKey - a.batchSortKey;
      if (b.launchedAt !== a.launchedAt) return b.launchedAt - a.launchedAt;
      return a.item.companyName.localeCompare(b.item.companyName);
    })
    .slice(0, Math.max(1, limit))
    .map((entry) => entry.item);
}

const GENERIC_SENTENCE_STARTER_RE = /^(?:i|we|my|our|a|an|the|how|why|building|built|made|making|open[\s-]source)\b/i;

function domainToDisplayName(domain: string): string {
  const parts = domain.split('.');
  const core = parts.length >= 2 ? parts[0] : domain;
  return core
    .split(/[-_]+/)
    .filter(Boolean)
    .map((seg) => seg.charAt(0).toUpperCase() + seg.slice(1))
    .join(' ');
}

function parseShowHnTitle(
  rawTitle: string,
  domain: string,
): { companyName: string; tagline: string } {
  const stripped = rawTitle.replace(/^show\s+hn\s*[:\-–—]\s*/i, '').trim();
  if (!stripped) {
    return {
      companyName: domainToDisplayName(domain),
      tagline: 'Launched on Show HN',
    };
  }

  for (const sep of [' – ', ' — ', ' - ', ': ', ' | ']) {
    const idx = stripped.indexOf(sep);
    if (idx > 0) {
      const left = stripped.slice(0, idx).trim();
      const right = stripped.slice(idx + sep.length).trim();
      const wordCount = left.split(/\s+/).filter(Boolean).length;
      if (
        left.length >= 2 &&
        left.length <= 42 &&
        wordCount <= 5 &&
        right.length >= 4 &&
        !GENERIC_SENTENCE_STARTER_RE.test(left)
      ) {
        return { companyName: left, tagline: right };
      }
    }
  }

  return {
    companyName: domainToDisplayName(domain),
    tagline: stripped,
  };
}

function formatShortLaunchDate(iso?: string): string | undefined {
  if (!iso) return undefined;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return undefined;
  return new Date(parsed).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

interface RawHnAlgoliaHit {
  objectID?: string;
  title?: string;
  url?: string;
  created_at?: string;
  points?: number;
}

interface RawHnAlgoliaPayload {
  hits?: RawHnAlgoliaHit[];
}

export async function fetchShowHnStartups(limit = 25): Promise<RadarStartup[]> {
  const payload = await fetchJsonWithTimeout<RawHnAlgoliaPayload>(SHOW_HN_API_URL);
  if (!payload || !Array.isArray(payload.hits)) {
    throw new Error('Unexpected HN Algolia response.');
  }

  const seenDomains = new Set<string>();
  const results: RadarStartup[] = [];

  for (const hit of payload.hits) {
    const rawUrl = cleanText(hit.url);
    if (!rawUrl) continue;

    const domain = normalizeCompanyDomain(rawUrl);
    if (!domain || isExcludedRadarHost(domain) || seenDomains.has(domain)) continue;

    const website = normalizeSafeHttpUrl(rawUrl) ?? `https://${domain}`;
    const rawTitle = cleanText(hit.title);
    if (!rawTitle) continue;

    const { companyName, tagline } = parseShowHnTitle(rawTitle, domain);
    const objectId = cleanText(hit.objectID) || domain;
    const sourceUrl = `https://news.ycombinator.com/item?id=${encodeURIComponent(objectId)}`;

    seenDomains.add(domain);
    results.push({
      id: `hn_${objectId}`,
      source: 'show_hn',
      companyName,
      domain,
      website,
      tagline,
      niche: 'Show HN launch',
      batchOrDate: formatShortLaunchDate(hit.created_at),
      sourceUrl,
    });

    if (results.length >= Math.max(1, limit)) break;
  }

  return results;
}

export function radarStartupToLead(item: RadarStartup): StartupLead {
  const domain = normalizeCompanyDomain(item.domain || item.website) || item.domain.toLowerCase();
  const website = normalizeSafeHttpUrl(item.website) ?? `https://${domain}`;
  const nowIso = new Date().toISOString();

  const stage =
    item.source === 'yc_hiring'
      ? item.batchOrDate
        ? `YC ${item.batchOrDate}`
        : 'YC Hiring'
      : item.batchOrDate
        ? `Show HN · ${item.batchOrDate}`
        : 'Show HN';

  return {
    id: createStartupLeadId(domain),
    companyName: item.companyName.trim(),
    domain,
    website,
    teamSize: item.teamSize?.trim() || undefined,
    niche: item.niche?.trim() || undefined,
    location: item.location?.trim() || undefined,
    stage,
    description: item.tagline.trim() || undefined,
    dateScraped: nowIso.slice(0, 10),
    importedAt: nowIso,
    updatedAt: nowIso,
  };
}
