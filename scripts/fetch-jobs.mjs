// Multi-Source Legal Startup Job Ingestion Engine.
// Pulls real, live engineering/product/AI/data roles from:
//   1. Hacker News "Ask HN: Who is hiring?" (public Algolia HN API)
//   2. Greenhouse Public Job Board API (boards-api.greenhouse.io)
//   3. Lever Public Postings API (api.lever.co)
//   4. Ashby Public Job Board API (api.ashbyhq.com)
//
// Pre-extracts canonical skills at build time so client-side Reality Check runs in <10ms.
// Nothing is invented: every job links directly to its live source URL.

import { writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { extractSkills } from './skills.mjs';
import { extractYoe, splitSkillsDeterministic } from './enrich-jobs.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(DIR, '..', 'public', 'jobs.json');
const BOARDS_PATH = path.join(DIR, 'startup-boards.json');
const HN_API = 'https://hn.algolia.com/api/v1';
const USER_AGENT = 'jobpilot-feed (github.com/SAJAL-MALHOTRA/jobpilot)';

async function getJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

const ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
  '&#39;': "'",
  '&#x2F;': '/',
  '&nbsp;': ' ',
  '&ndash;': '–',
  '&mdash;': '—',
};

function decode(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&[a-z]+;/gi, (m) => ENTITIES[m] ?? m);
}

function htmlToText(html) {
  // Greenhouse API returns HTML-escaped markup (&lt;p&gt;...&lt;/p&gt;), so decode first
  const unescaped = decode(String(html || ''));
  return decode(
    unescaped
      .replace(/<(?:\/p|\/div|\/li|\/h[1-6]|\/tr)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<a [^>]*href="([^"]+)"[^>]*>.*?<\/a>/gi, (_, href) => ` ${decode(href)} `)
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Keep strictly engineering, AI/ML, data, infra, security engineering, and product design roles
const TECH_ROLE_RE =
  /\b(engineer|developer|swe|sde|architect|sre|devops|devsecops|appsec|infosec|platform|infrastructure|backend|back-end|frontend|front-end|full[\s-]?stack|mobile|ios|android|machine learning|\bml\b|applied ai|ai\s+(?:engineer|researcher|scientist|architect|systems|infra|infrastructure|platform|product|agent|developer)|data scientist|data engineer|analytics engineer|security engineer|product security|cloud security|cryptography|systems|compiler|research scientist|research engineer|applied scientist|design engineer|product designer|founding|member of technical staff|tech lead|engineering manager|software.*intern|engineering intern|swe intern|sde intern|ml intern|data.*intern|research.*intern)\b/i;

const EXCLUDE_ROLE_RE =
  /\b(account executive|account development|sales development|inside sales|sales lead|sales engineer|solutions engineer|customer solutions|field engineer|pre-?sales|\bsdr\b|\bbdr\b|gtm|revenue operations|revops|recruiter|recruiting|talent acquisition|paralegal|counsel|legal|attorney|policy|payroll|accountant|accounting|controller|office manager|executive assistant|receptionist|customer support|customer success|contact cent(?:re|er)|marketing|hr business partner|people operations|workplace|facilities|real estate|collections?|investigation|cluster head|graphic designer|content\s*-?\s*intern|animation art|proofreading|localization|writer|partnerships|business development|enablement|procurement|supply chain|warehouse|operations manager|community manager)\b/i;

const INDIA_RE =
  /\b(india|bangalore|bengaluru|pune|mumbai|hyderabad|delhi|gurugram|gurgaon|noida|chennai|kolkata|ahmedabad|ist\b)\b/i;

const WORLDWIDE_RE = /\b(worldwide|global|anywhere|apac|international)\b/i;

const RESTRICTED_REGION_RE =
  /\b(us only|usa only|u\.s\. only|us-only|united states only|europe only|eu only|uk only|canada only|north america only|us\/canada|us \/ canada|americas only|emea only)\b/i;

function isTechTitle(title) {
  if (EXCLUDE_ROLE_RE.test(title)) return false;
  return TECH_ROLE_RE.test(title);
}

function isRemote(text) {
  if (/\b(no remote|not remote|remote not|onsite only|on-site only|in-office only)\b/i.test(text)) return false;
  return /\bremote\b/i.test(text);
}

function computeRegionFlags(location, text, remote, boardHq = '') {
  const effectiveLoc = location || boardHq;
  const indiaOnSite = INDIA_RE.test(effectiveLoc);
  const combined = `${location} ${text.slice(0, 600)}`;
  const indiaFriendly =
    indiaOnSite ||
    WORLDWIDE_RE.test(effectiveLoc) ||
    (remote && !RESTRICTED_REGION_RE.test(combined) && !/\b(united states|usa|us only|san francisco|new york|austin|seattle|london|berlin|paris|canada)\b/i.test(location));
  return { indiaOnSite, indiaFriendly };
}

const STIPEND_CTX_RE = /\b(stipend|allowance|wellness|learning|education|reimbursement|perk|credit|home office|commuter|monthly|\/mo\b|\/month|per month|sign-?on|signing|relocation|bonus)\b/i;

function extractSalaryFromText(text) {
  const flat = String(text || '');

  // 1. Indian INR / LPA ranges (e.g. "₹18 - 30 LPA", "INR 20-35 LPA", "18 to 30 Lakhs", "₹20L - ₹35L")
  const inrRe =
    /(?:(?:₹|INR\s*)\s?\d{1,3}(?:\.\d+)?\s*(?:L|LPA|Lakhs?)?\s*(?:-|–|—|to)\s*(?:₹|INR\s*)?\s?\d{1,3}(?:\.\d+)?\s*(?:L|LPA|Lakhs?)\b|\b\d{1,3}(?:\.\d+)?\s*(?:-|–|—|to)\s*\d{1,3}(?:\.\d+)?\s*(?:LPA|Lakhs?)\b)/gi;
  for (const m of flat.matchAll(inrRe)) {
    const raw = m[0].trim();
    const nums = raw.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    if (nums.length >= 2 && nums[0] >= 4 && nums[1] <= 300 && nums[0] <= nums[1]) {
      return raw.slice(0, 50);
    }
  }

  // 2. USD / EUR / GBP / CAD / SGD annual or hourly ranges (excluding wellness/learning stipends)
  const fxRe =
    /(?:\$|USD\s*\$?|€|£|CA\$|SGD\s*\$?)\s?\d{2,3}(?:,\d{3}|\.\d+)?\s?[kK]?\s*(?:-|–|—|to)\s*(?:\$|USD\s*\$?|€|£|CA\$|SGD\s*\$?)?\s?\d{2,3}(?:,\d{3}|\.\d+)?\s?[kK]?(?:\s*(?:USD|EUR|GBP|CAD|SGD|\/yr|\/year|\/hr))?/g;
  for (const m of flat.matchAll(fxRe)) {
    const raw = m[0].trim();
    const idx = m.index ?? 0;
    const around = flat.slice(Math.max(0, idx - 40), idx + raw.length + 55);
    if (STIPEND_CTX_RE.test(around)) continue;

    // Require annual-scale magnitude (>= 30k or >= 30,000) unless explicitly hourly (/hr)
    const isHourly = /\/hr\b/i.test(raw);
    const hasKOrComma = /[kK]|,\d{3}/.test(raw);
    if (!isHourly && !hasKOrComma) continue;

    return raw.slice(0, 50);
  }

  return '';
}

function enrichFromFullText(title, fullPlain) {
  const skills = extractSkills(`${title} ${fullPlain}`);
  const { minYoe, maxYoe } = extractYoe(title, fullPlain);
  const { requiredSkills, niceToHaveSkills } = splitSkillsDeterministic({ title, skills }, fullPlain);
  return { skills, requiredSkills, niceToHaveSkills, minYoe, maxYoe };
}

// ---------------------------------------------------------------------------
// 1. HACKER NEWS "WHO IS HIRING?"
// ---------------------------------------------------------------------------
const ROLE_WORD =
  /engineer|developer|designer|scientist|architect|manager|lead|head of|founding|intern|sre|devops|analyst|researcher|swe|programmer|cto|staff|principal/i;
const LOCATION_WORD =
  /remote|onsite|on-site|hybrid|\b(sf|san francisco|bay area|nyc|new york|los angeles|la|seattle|austin|boston|chicago|denver|miami|london|berlin|paris|amsterdam|zurich|dublin|munich|stockholm|bangalore|bengaluru|pune|mumbai|hyderabad|delhi|gurugram|noida|india|usa|us|uk|eu|europe|canada|toronto|vancouver|singapore|tokyo|sydney|worldwide|global|emea|apac|latam)\b|, [A-Z]{2}\b/i;
const SALARY_WORD = /[$€£₹]\s?\d|\d\s?(k|K)\s?(-|–|to)|\bLPA\b|\bCTC\b/;
const URL_RE = /https?:\/\/[^\s)>,]+/g;
const APPLY_URL_HINT = /careers|jobs|apply|greenhouse|lever|ashby|workable|notion\.site|ycombinator|wellfound|breezy|rippling|bamboohr/i;
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const MAX_ATS_AGE_DAYS = 45;

const BLOCKED_EMAIL_LOCAL_RE =
  /^(?:no-?reply|donotreply|privacy|legal|security|accommodations?|accessibility|support|help|press|media|pr|dpo|gdpr|compliance|eeo|diversity|inclusion|benefits|payroll|billing|invoices?|abuse|postmaster|webmaster|admin|info|sales|marketing|hello-support)$/i;

const BLOCKED_EMAIL_DOMAIN_RE =
  /(?:example\.(?:com|org|net|dev)|greenhouse\.io|lever\.co|ashbyhq\.com|workday\.com|icims\.com|sentry\.io|w3\.org|schema\.org|google\.com|apple\.com|github\.com|linkedin\.com)$/i;

function extractHiringEmail(text) {
  const matches = String(text || '').match(EMAIL_RE) || [];
  for (const raw of matches) {
    const email = raw.replace(/[.,;:!?]+$/, '');
    const [local = '', domain = ''] = email.split('@');
    if (!local || !domain) continue;
    if (BLOCKED_EMAIL_LOCAL_RE.test(local)) continue;
    if (BLOCKED_EMAIL_DOMAIN_RE.test(domain)) continue;
    if (/accommodation|accessibility|privacy|gdpr|legal|noreply|no-reply|eeo/i.test(local)) continue;
    return email;
  }
  return '';
}

function isWithinMaxAge(iso, maxDays = MAX_ATS_AGE_DAYS) {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return true;
  const ageDays = (Date.now() - ts) / 86_400_000;
  return ageDays <= maxDays;
}

function cleanUrl(u) {
  return u.replace(/[.,;:!?]+$/, '');
}

function ensureHttps(u) {
  return String(u || '').trim().replace(/^http:\/\//i, 'https://');
}

function parseHnHeader(firstLine) {
  const parts = firstLine
    .split(/\s*\|\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  const company = (parts[0] || '')
    .replace(URL_RE, '')
    .replace(/\(\s*\)/, '')
    .trim()
    .slice(0, 80);
  const rest = parts.slice(1);
  const title = rest.find((p) => ROLE_WORD.test(p) && !/^https?:\/\//.test(p)) || '';
  const location =
    rest.find((p) => p !== title && LOCATION_WORD.test(p) && !/^https?:\/\//.test(p) && !SALARY_WORD.test(p)) || '';
  const salary = rest.find((p) => p.length <= 45 && SALARY_WORD.test(p) && !/^https?:\/\//.test(p)) || '';
  return {
    company,
    title: title.slice(0, 140),
    location: location.slice(0, 120),
    salary: salary.slice(0, 80),
  };
}

function titleFromBody(text) {
  const lines = text
    .split('\n')
    .slice(1)
    .map((l) => l.replace(/^[\s*•\-–·]+/, '').replace(/^\[\d+\]\s*/, '').trim());
  const roles = [];
  for (const l of lines) {
    const hiring = l.match(
      /hiring (?:an? |for )?([A-Z][\w\s/&+-]{3,60}?(?:engineer|developer|designer|scientist|architect|manager|lead))/i,
    );
    if (hiring) roles.push(hiring[1].trim());
    else if (l.length > 3 && l.length < 70 && ROLE_WORD.test(l) && !URL_RE.test(l) && !/[.!?]$/.test(l)) {
      roles.push(l);
    }
    if (roles.length === 2) break;
  }
  return roles.join(' · ');
}

function pickBestLink(text) {
  const matches = [...text.matchAll(URL_RE)].map((m) => cleanUrl(m[0]));
  if (!matches.length) return '';
  return matches.find((u) => APPLY_URL_HINT.test(u)) || matches[0];
}

async function fetchHnJobs() {
  const search = await getJson(`${HN_API}/search_by_date?tags=story,author_whoishiring&hitsPerPage=10`);
  const stories = search.hits.filter((h) => /who is hiring/i.test(h.title)).slice(0, 2);
  const all = [];

  for (const story of stories) {
    const item = await getJson(`${HN_API}/items/${story.objectID}`);
    const month = story.title.match(/\(([^)]+)\)/)?.[1] ?? '';
    for (const c of item.children || []) {
      if (!c.text || !c.author) continue;
      const text = htmlToText(c.text);
      const firstLine = text.split('\n')[0];
      const header = parseHnHeader(firstLine);
      if (!header.company || firstLine.split('|').length < 2) continue;

      const remote = isRemote(firstLine) || isRemote(text.slice(0, 400));
      const contactEmail = extractHiringEmail(text);
      const ycBacked = /\b(y combinator|yc\s*[wsf]\d{2}|yc-backed|yc company)\b/i.test(text);
      const { indiaOnSite, indiaFriendly } = computeRegionFlags(header.location, text, remote);
      const title = header.title || titleFromBody(text) || 'Engineering roles';
      const enriched = enrichFromFullText(title, text);

      all.push({
        id: `hn-${c.id}`,
        company: header.company,
        title,
        location: header.location || (remote ? 'Remote' : ''),
        salary: header.salary || extractSalaryFromText(text),
        remote,
        indiaOnSite,
        indiaFriendly,
        ycBacked,
        contactEmail,
        link: pickBestLink(text),
        sourceUrl: `https://news.ycombinator.com/item?id=${c.id}`,
        source: `HN Who's Hiring · ${month}`,
        sourceType: 'hn',
        postedAt: c.created_at,
        ...enriched,
        text: text.slice(0, 2200),
      });
    }
  }

  // Deduplicate HN by company keeping newest
  const byCompany = new Map();
  for (const job of all.sort((a, b) => b.postedAt.localeCompare(a.postedAt))) {
    const key = job.company.toLowerCase();
    if (!byCompany.has(key)) byCompany.set(key, job);
  }
  return {
    jobs: [...byCompany.values()],
    sources: stories.map((s) => ({
      title: s.title,
      url: `https://news.ycombinator.com/item?id=${s.objectID}`,
    })),
  };
}

// ---------------------------------------------------------------------------
// 2. PUBLIC ATS BOARDS (GREENHOUSE, LEVER, ASHBY)
// ---------------------------------------------------------------------------
function prioritizeAndCap(jobs, board) {
  return jobs
    .sort((a, b) => {
      // Prioritize India-located roles for boards with India hubs, then newest
      if (board.indiaPriority && a.indiaOnSite !== b.indiaOnSite) {
        return a.indiaOnSite ? -1 : 1;
      }
      if (a.remote !== b.remote) return a.remote ? -1 : 1;
      return b.postedAt.localeCompare(a.postedAt);
    })
    .slice(0, board.maxJobs || 35);
}

async function fetchGreenhouseBoard(board) {
  const data = await getJson(`https://boards-api.greenhouse.io/v1/boards/${board.slug}/jobs?content=true`);
  const parsed = [];
  for (const j of data.jobs || []) {
    const title = String(j.title || '').trim();
    if (!title || !isTechTitle(title)) continue;
    const location = String(j.location?.name || board.hq || '').trim();
    const plain = htmlToText(j.content || '');
    const postedAt = j.first_published || j.updated_at || new Date().toISOString();
    if (!isWithinMaxAge(postedAt)) continue;
    const remote = isRemote(`${location} ${title} ${plain.slice(0, 400)}`);
    const { indiaOnSite, indiaFriendly } = computeRegionFlags(location, plain, remote, board.hq);
    const enriched = enrichFromFullText(title, plain);

    parsed.push({
      id: `gh-${board.slug}-${j.id}`,
      company: board.name,
      title: title.slice(0, 140),
      location: location.slice(0, 110),
      salary: extractSalaryFromText(plain),
      remote,
      indiaOnSite,
      indiaFriendly,
      ycBacked: Boolean(board.yc),
      contactEmail: extractHiringEmail(plain),
      link: ensureHttps(j.absolute_url || ''),
      sourceUrl: ensureHttps(j.absolute_url || `https://boards.greenhouse.io/${board.slug}`),
      source: 'Greenhouse ATS',
      sourceType: 'ats',
      postedAt,
      ...enriched,
      text: plain.slice(0, 950),
    });
  }
  return prioritizeAndCap(parsed, board);
}

async function fetchLeverBoard(board) {
  const list = await getJson(`https://api.lever.co/v0/postings/${board.slug}?mode=json`);
  const parsed = [];
  for (const j of Array.isArray(list) ? list : []) {
    const title = String(j.text || '').trim();
    if (!title || !isTechTitle(title)) continue;
    const location = String(j.categories?.location || board.hq || '').trim();
    const commitment = j.categories?.commitment ? ` (${j.categories.commitment})` : '';
    const listsText = (j.lists || [])
      .map((l) => `${l.text || ''}\n${htmlToText(l.content || '')}`)
      .join('\n\n');
    const additionalText = htmlToText(j.additionalPlain || j.additional || '');
    const plain = [htmlToText(j.descriptionPlain || j.description || ''), listsText, additionalText]
      .filter(Boolean)
      .join('\n\n')
      .trim();
    const remote = isRemote(`${location} ${j.workplaceType || ''} ${title}`);
    const { indiaOnSite, indiaFriendly } = computeRegionFlags(location, plain, remote, board.hq);
    const postedAt = j.createdAt ? new Date(j.createdAt).toISOString() : new Date().toISOString();
    if (!isWithinMaxAge(postedAt)) continue;
    const enriched = enrichFromFullText(title, plain);

    let salary = '';
    if (j.salaryRange?.min && j.salaryRange?.max) {
      const cur = j.salaryRange.currency || 'USD';
      const sym = cur === 'INR' ? '₹' : cur === 'EUR' ? '€' : cur === 'GBP' ? '£' : '$';
      const minStr = Number(j.salaryRange.min).toLocaleString('en-US');
      const maxStr = Number(j.salaryRange.max).toLocaleString('en-US');
      salary = `${sym}${minStr} – ${sym}${maxStr}${cur !== 'USD' ? ` ${cur}` : ''}`.slice(0, 50);
    } else {
      salary = extractSalaryFromText(plain);
    }

    parsed.push({
      id: `lv-${board.slug}-${j.id}`,
      company: board.name,
      title: title.slice(0, 140),
      location: `${location}${commitment}`.slice(0, 110),
      salary,
      remote,
      indiaOnSite,
      indiaFriendly,
      ycBacked: Boolean(board.yc),
      contactEmail: extractHiringEmail(plain),
      link: ensureHttps(j.hostedUrl || j.applyUrl || ''),
      sourceUrl: ensureHttps(j.hostedUrl || `https://jobs.lever.co/${board.slug}`),
      source: 'Lever ATS',
      sourceType: 'ats',
      postedAt,
      ...enriched,
      text: plain.slice(0, 950),
    });
  }
  return prioritizeAndCap(parsed, board);
}

async function fetchAshbyBoard(board) {
  const data = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${board.slug}`);
  const parsed = [];
  for (const j of data.jobs || []) {
    if (j.isListed === false) continue;
    const title = String(j.title || '').trim();
    if (!title || !isTechTitle(title)) continue;
    const location = String(j.location || board.hq || '').trim();
    const plain = String(j.descriptionPlain || htmlToText(j.descriptionHtml || '')).trim();
    const postedAt = j.publishedAt || new Date().toISOString();
    if (!isWithinMaxAge(postedAt)) continue;
    const remote = Boolean(j.isRemote) || isRemote(`${location} ${j.workplaceType || ''} ${title}`);
    const { indiaOnSite, indiaFriendly } = computeRegionFlags(location, plain, remote, board.hq);
    const enriched = enrichFromFullText(title, plain);

    let salary = '';
    if (j.compensation?.compensationTierSummary) {
      salary = String(j.compensation.compensationTierSummary).slice(0, 60);
    } else {
      salary = extractSalaryFromText(plain);
    }

    parsed.push({
      id: `ab-${board.slug}-${j.id}`,
      company: board.name,
      title: title.slice(0, 140),
      location: location.slice(0, 110),
      salary,
      remote,
      indiaOnSite,
      indiaFriendly,
      ycBacked: Boolean(board.yc),
      contactEmail: extractHiringEmail(plain),
      link: ensureHttps(j.jobUrl || j.applyUrl || ''),
      sourceUrl: ensureHttps(j.jobUrl || `https://jobs.ashbyhq.com/${board.slug}`),
      source: 'Ashby ATS',
      sourceType: 'ats',
      postedAt,
      ...enriched,
      text: plain.slice(0, 950),
    });
  }
  return prioritizeAndCap(parsed, board);
}

async function fetchAtsBoard(board) {
  try {
    if (board.ats === 'greenhouse') return await fetchGreenhouseBoard(board);
    if (board.ats === 'lever') return await fetchLeverBoard(board);
    if (board.ats === 'ashby') return await fetchAshbyBoard(board);
    return [];
  } catch (err) {
    console.warn(`  [skip] ${board.name} (${board.ats}/${board.slug}): ${err.message}`);
    return [];
  }
}

async function main() {
  const boards = JSON.parse(await readFile(BOARDS_PATH, 'utf8'));

  // Run HN + all public ATS boards concurrently in polite batches
  const [hnResult, atsBatches] = await Promise.all([
    fetchHnJobs().catch((err) => {
      console.warn(`  [skip] HN Who's Hiring: ${err.message}`);
      return { jobs: [], sources: [] };
    }),
    (async () => {
      const results = [];
      const BATCH = 14;
      for (let i = 0; i < boards.length; i += BATCH) {
        const chunk = await Promise.all(boards.slice(i, i + BATCH).map(fetchAtsBoard));
        results.push(...chunk);
      }
      return results;
    })(),
  ]);

  const atsJobs = atsBatches.flat();
  const activeBoardsCount = atsBatches.filter((b) => b.length > 0).length;

  // Merge and deduplicate by (company + normalized title + location)
  const seen = new Set();
  const merged = [];
  for (const job of [...hnResult.jobs, ...atsJobs]) {
    const key = `${job.company.toLowerCase()}|${job.title.toLowerCase().replace(/[^a-z0-9]/g, '')}|${job.location.toLowerCase().slice(0, 24)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(job);
  }

  merged.sort((a, b) => b.postedAt.localeCompare(a.postedAt));

  if (merged.length < 100) {
    throw new Error(`Only ${merged.length} jobs fetched, refusing to overwrite existing jobs.json`);
  }

  const payload = {
    fetchedAt: new Date().toISOString(),
    sources: [
      ...hnResult.sources,
      {
        title: `${activeBoardsCount} public startup ATS boards (Greenhouse, Lever, Ashby)`,
        url: 'https://github.com/SAJAL-MALHOTRA/jobpilot/blob/master/scripts/startup-boards.json',
      },
    ],
    stats: {
      total: merged.length,
      hnCount: merged.filter((j) => j.sourceType === 'hn').length,
      atsCount: merged.filter((j) => j.sourceType === 'ats').length,
      atsBoardsActive: activeBoardsCount,
      indiaCount: merged.filter((j) => j.indiaOnSite).length,
      remoteCount: merged.filter((j) => j.remote).length,
    },
    count: merged.length,
    jobs: merged,
  };

  await writeFile(OUT, JSON.stringify(payload));
  console.log(
    `Wrote ${merged.length} real jobs (${hnResult.jobs.length} HN + ${atsJobs.length} across ${activeBoardsCount} ATS boards · ${payload.stats.indiaCount} India on-site · ${payload.stats.remoteCount} remote)`,
  );
}

main().catch(async (err) => {
  console.error('fetch-jobs failed, keeping existing jobs.json:', err.message);
  try {
    await readFile(OUT);
  } catch {
    process.exitCode = 1;
  }
});
