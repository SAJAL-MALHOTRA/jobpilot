import type { StartupLead } from '../types';
import { normalizeSafeHttpUrl } from './startupLeadStore';

export const GITHUB_PROFILE_STORAGE_KEY = 'jobpilot_github_profile_v1';

export interface GithubRepoProof {
  id: number;
  name: string;
  fullName: string;
  htmlUrl: string;
  homepage: string | null;
  description: string;
  language: string | null;
  topics: string[];
  stars: number;
  pushedAt: string;
  fork: boolean;
}

export interface CachedGithubProfile {
  username: string;
  fetchedAt: string;
  repos: GithubRepoProof[];
}

export interface FounderLookupLinks {
  githubOrgUrl: string;
  linkedinFoundersUrl: string;
  linkedinEngineersUrl: string;
}

const GITHUB_USERNAME_RE = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const FETCH_TIMEOUT_MS = 9000;

/**
 * Extracts a bare GitHub username from a handle (`@octocat`), plain username (`octocat`),
 * or profile URL (`https://github.com/octocat`).
 */
export function extractGithubUsername(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const withoutAt = trimmed.replace(/^@+/, '');
  if (GITHUB_USERNAME_RE.test(withoutAt)) return withoutAt;

  const urlMatch = trimmed.match(/github\.com\/([a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38})/i);
  return urlMatch ? urlMatch[1] : withoutAt;
}

function normalizeStoredRepo(raw: unknown): GithubRepoProof | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'number' && Number.isFinite(obj.id) ? obj.id : null;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  const fullName = typeof obj.fullName === 'string' ? obj.fullName.trim() : '';
  const htmlUrl = normalizeSafeHttpUrl(obj.htmlUrl);
  if (id === null || !name || !htmlUrl) return null;

  return {
    id,
    name,
    fullName: fullName || name,
    htmlUrl,
    homepage: normalizeSafeHttpUrl(obj.homepage) ?? null,
    description: typeof obj.description === 'string' ? obj.description.trim() : '',
    language: typeof obj.language === 'string' && obj.language.trim() ? obj.language.trim() : null,
    topics: Array.isArray(obj.topics)
      ? obj.topics.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : [],
    stars: typeof obj.stars === 'number' && Number.isFinite(obj.stars) ? Math.max(0, obj.stars) : 0,
    pushedAt: typeof obj.pushedAt === 'string' ? obj.pushedAt : '',
    fork: Boolean(obj.fork),
  };
}

export function readCachedGithubProfile(): CachedGithubProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(GITHUB_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedGithubProfile> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const username = typeof parsed.username === 'string' ? parsed.username.trim() : '';
    if (!username || !GITHUB_USERNAME_RE.test(username) || !Array.isArray(parsed.repos)) {
      return null;
    }
    const repos = parsed.repos
      .map(normalizeStoredRepo)
      .filter((r): r is GithubRepoProof => r !== null);
    return {
      username,
      fetchedAt: typeof parsed.fetchedAt === 'string' ? parsed.fetchedAt : new Date().toISOString(),
      repos,
    };
  } catch {
    return null;
  }
}

export function writeCachedGithubProfile(profile: CachedGithubProfile): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(GITHUB_PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

export function clearCachedGithubProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(GITHUB_PROFILE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

interface RawGithubRepo {
  id?: number;
  name?: string;
  full_name?: string;
  html_url?: string;
  homepage?: string | null;
  description?: string | null;
  language?: string | null;
  topics?: string[];
  stargazers_count?: number;
  pushed_at?: string;
  fork?: boolean;
}

export async function fetchPublicGithubRepos(username: string): Promise<CachedGithubProfile> {
  const clean = extractGithubUsername(username);
  if (!clean || !GITHUB_USERNAME_RE.test(clean)) {
    throw new Error('Enter a valid GitHub username (letters, numbers, and single hyphens).');
  }

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(
      `https://api.github.com/users/${encodeURIComponent(clean)}/repos?sort=pushed&per_page=30&type=owner`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
        },
        signal: controller.signal,
      },
    );

    if (res.status === 404) {
      throw new Error(`GitHub user "${clean}" was not found.`);
    }
    if (res.status === 403 || res.status === 429) {
      throw new Error('GitHub public API rate limit reached for this IP. Try again later.');
    }
    if (!res.ok) {
      throw new Error(`GitHub returned HTTP ${res.status}.`);
    }

    const rawList = (await res.json()) as unknown;
    if (!Array.isArray(rawList)) {
      throw new Error('Unexpected response from GitHub API.');
    }

    const allRepos: GithubRepoProof[] = [];
    for (const item of rawList) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const r = item as RawGithubRepo;
      const htmlUrl = normalizeSafeHttpUrl(r.html_url);
      const name = typeof r.name === 'string' ? r.name.trim() : '';
      if (typeof r.id !== 'number' || !name || !htmlUrl) continue;

      allRepos.push({
        id: r.id,
        name,
        fullName: typeof r.full_name === 'string' && r.full_name.trim() ? r.full_name.trim() : `${clean}/${name}`,
        htmlUrl,
        homepage: normalizeSafeHttpUrl(r.homepage) ?? null,
        description: typeof r.description === 'string' ? r.description.replace(/\s+/g, ' ').trim() : '',
        language: typeof r.language === 'string' && r.language.trim() ? r.language.trim() : null,
        topics: Array.isArray(r.topics)
          ? r.topics.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          : [],
        stars:
          typeof r.stargazers_count === 'number' && Number.isFinite(r.stargazers_count)
            ? Math.max(0, r.stargazers_count)
            : 0,
        pushedAt: typeof r.pushed_at === 'string' ? r.pushed_at : '',
        fork: Boolean(r.fork),
      });
    }

    const nonForks = allRepos.filter((r) => !r.fork);
    const repos = nonForks.length > 0 ? nonForks : allRepos;

    const profile: CachedGithubProfile = {
      username: clean,
      fetchedAt: new Date().toISOString(),
      repos,
    };
    writeCachedGithubProfile(profile);
    return profile;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('GitHub request timed out. Try again.');
    }
    if (err instanceof Error) {
      throw err;
    }
    throw new Error('Could not load public GitHub repositories.');
  } finally {
    globalThis.clearTimeout(timer);
  }
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'your',
  'into',
  'about',
  'using',
  'build',
  'built',
  'intern',
  'internship',
  'software',
  'engineer',
  'engineering',
  'startup',
  'company',
  'platform',
  'tools',
  'tool',
  'app',
  'apps',
]);

const DOMAIN_TECH_HINTS: Array<{ trigger: RegExp; boosts: string[] }> = [
  {
    trigger: /\b(ai|llm|ml|agent|agents|rag|voice|vision|model|inference|neural)\b/i,
    boosts: ['python', 'pytorch', 'ai', 'llm', 'rag', 'agent', 'ml', 'cuda', 'openai', 'transformer'],
  },
  {
    trigger: /\b(frontend|ui|ux|design|web|browser|dashboard|saas|workspace)\b/i,
    boosts: ['typescript', 'javascript', 'react', 'nextjs', 'svelte', 'vue', 'tailwind', 'css'],
  },
  {
    trigger: /\b(infra|infrastructure|cloud|devops|backend|database|postgres|distributed|api|systems|security)\b/i,
    boosts: ['go', 'rust', 'postgres', 'postgresql', 'sql', 'docker', 'kubernetes', 'redis', 'grpc', 'linux', 'node'],
  },
  {
    trigger: /\b(mobile|ios|android)\b/i,
    boosts: ['swift', 'kotlin', 'react-native', 'expo', 'flutter', 'ios', 'android'],
  },
  {
    trigger: /\b(data|analytics|pipeline|etl|warehouse|fintech|payments)\b/i,
    boosts: ['python', 'sql', 'duckdb', 'dbt', 'spark', 'kafka', 'clickhouse', 'typescript'],
  },
];

function tokenize(text: string): Set<string> {
  const tokens = new Set<string>();
  const matches = text.toLowerCase().match(/[a-z0-9+#.-]{2,}/g) ?? [];
  for (const raw of matches) {
    const clean = raw.replace(/^[.-]+|[.-]+$/g, '');
    if (clean.length >= 2 && !STOP_WORDS.has(clean)) {
      tokens.add(clean);
      if (clean.includes('-')) {
        for (const part of clean.split('-')) {
          if (part.length >= 2 && !STOP_WORDS.has(part)) tokens.add(part);
        }
      }
    }
  }
  return tokens;
}

export function matchReposToStartup(
  repos: GithubRepoProof[],
  lead: StartupLead,
): GithubRepoProof[] {
  if (repos.length === 0) return [];

  const startupContext = [
    lead.companyName,
    lead.niche ?? '',
    lead.description ?? '',
    lead.targetRole ?? '',
    lead.note ?? '',
  ].join(' ');

  const startupTokens = tokenize(startupContext);
  const hintedTokens = new Set<string>();
  for (const rule of DOMAIN_TECH_HINTS) {
    if (rule.trigger.test(startupContext)) {
      for (const b of rule.boosts) hintedTokens.add(b);
    }
  }

  const nowMs = Date.now();

  const scored = repos.map((repo) => {
    const repoTokens = tokenize(
      [repo.name, repo.description, repo.language ?? '', repo.topics.join(' ')].join(' '),
    );

    let overlapScore = 0;
    for (const token of repoTokens) {
      if (startupTokens.has(token)) {
        overlapScore += 8;
      } else if (hintedTokens.has(token)) {
        overlapScore += 3.5;
      }
    }

    const starScore = Math.min(12, Math.log2(repo.stars + 1) * 3);

    let recencyScore = 0;
    const pushedMs = Date.parse(repo.pushedAt);
    if (!Number.isNaN(pushedMs)) {
      const ageDays = Math.max(0, (nowMs - pushedMs) / (1000 * 60 * 60 * 24));
      if (ageDays <= 30) recencyScore = 6;
      else if (ageDays <= 90) recencyScore = 4;
      else if (ageDays <= 180) recencyScore = 2.5;
      else if (ageDays <= 365) recencyScore = 1;
    }

    const polishScore = (repo.description ? 2 : 0) + (repo.homepage ? 2 : 0);

    return {
      repo,
      score: overlapScore + starScore + recencyScore + polishScore,
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.repo.stars !== a.repo.stars) return b.repo.stars - a.repo.stars;
    if (b.repo.pushedAt !== a.repo.pushedAt) return b.repo.pushedAt.localeCompare(a.repo.pushedAt);
    return a.repo.name.localeCompare(b.repo.name);
  });

  return scored.slice(0, 5).map((entry) => entry.repo);
}

function trimDescriptionCleanly(raw: string, maxLen = 90): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned.replace(/[\s.;:,-]+$/, '');
  const slice = cleaned.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= 40 ? slice.slice(0, lastSpace) : slice;
  return cut.replace(/[\s.;:,-]+$/, '');
}

export function buildRepoProofSnippet(repo: GithubRepoProof): string {
  const lang = repo.language || 'code';
  const desc = trimDescriptionCleanly(repo.description, 90);
  const link = repo.homepage || repo.htmlUrl;
  return `Built ${repo.name} (${lang})${desc ? ` — ${desc}` : ''} (${link})`;
}

export function buildFounderLookupLinks(
  companyName: string,
  domain: string,
): FounderLookupLinks {
  const cleanCompany = companyName.trim();
  const cleanDomain = domain.trim().toLowerCase();

  const githubQuery = cleanDomain ? `${cleanCompany} OR ${cleanDomain}` : cleanCompany;
  const foundersQuery = `"${cleanCompany}" (Founder OR Co-Founder OR CEO OR CTO)`;
  const engineersQuery = `"${cleanCompany}" ("Engineering Manager" OR "Head of Engineering" OR "VP Engineering" OR CTO)`;

  return {
    githubOrgUrl: `https://github.com/search?q=${encodeURIComponent(githubQuery)}&type=users`,
    linkedinFoundersUrl: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(foundersQuery)}`,
    linkedinEngineersUrl: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(engineersQuery)}`,
  };
}
