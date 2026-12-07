// Fetches real, public startup job posts from Hacker News "Ask HN: Who is hiring?"
// via the public Algolia HN API and writes them to public/jobs.json.
//
// Runs daily in GitHub Actions before each build. If fetching fails, the existing
// public/jobs.json is preserved so the app always has real data.
//
// Nothing is invented: every job links directly back to the HN comment it came from,
// and contact emails are included ONLY when explicitly written in the public post.

import { writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'jobs.json');
const API = 'https://hn.algolia.com/api/v1';
const MONTHS_TO_INCLUDE = 2;
const MAX_TEXT = 2600;

async function getJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'jobpilot-feed (github.com/SAJAL-MALHOTRA/jobpilot)' },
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
};

function decode(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&[a-z]+;/gi, (m) => ENTITIES[m] ?? m);
}

function htmlToText(html) {
  return decode(
    html
      .replace(/<p>/gi, '\n\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<a [^>]*href="([^"]+)"[^>]*>.*?<\/a>/gi, (_, href) => decode(href))
      .replace(/<[^>]+>/g, ''),
  ).trim();
}

const ROLE_WORD =
  /engineer|developer|designer|scientist|architect|manager|lead|head of|founding|intern|sre|devops|analyst|researcher|swe|programmer|cto|staff|principal/i;
const LOCATION_WORD =
  /remote|onsite|on-site|hybrid|\b(sf|san francisco|bay area|nyc|new york|los angeles|la|seattle|austin|boston|chicago|denver|miami|london|berlin|paris|amsterdam|zurich|dublin|munich|stockholm|bangalore|bengaluru|pune|mumbai|hyderabad|delhi|gurugram|noida|india|usa|us|uk|eu|europe|canada|toronto|vancouver|singapore|tokyo|sydney|worldwide|global|emea|apac|latam)\b|, [A-Z]{2}\b/i;
const SALARY_WORD = /[$€£₹]\s?\d|\d\s?(k|K)\s?(-|–|to)|\bLPA\b|\bCTC\b/;
const URL_RE = /https?:\/\/[^\s)>,]+/g;
const APPLY_URL_HINT = /careers|jobs|apply|greenhouse|lever|ashby|workable|notion\.site|ycombinator|wellfound|breezy|rippling|bamboohr/i;
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

function cleanUrl(u) {
  return u.replace(/[.,;:!?]+$/, '');
}

function parseHeader(firstLine) {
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
  const salary = rest.find((p) => SALARY_WORD.test(p) && !/^https?:\/\//.test(p)) || '';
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

function isRemote(text) {
  if (/\b(no remote|not remote|remote not|onsite only|on-site only)\b/i.test(text)) return false;
  return /\bremote\b/i.test(text);
}

function isIndiaFriendly(location, text, remote) {
  const combined = `${location} ${text.slice(0, 800)}`;
  if (/\b(india|bangalore|bengaluru|pune|mumbai|hyderabad|delhi|gurugram|gurgaon|noida|ist\b|apac|worldwide|global|anywhere)\b/i.test(combined)) {
    return true;
  }
  if (remote && !/\b(us only|usa only|u\.s\. only|us-only|europe only|eu only|uk only|canada only|north america only|us\/canada|us \/ canada)\b/i.test(combined)) {
    return true;
  }
  return false;
}

async function threadJobs(story) {
  const item = await getJson(`${API}/items/${story.objectID}`);
  const month = story.title.match(/\(([^)]+)\)/)?.[1] ?? '';
  return (item.children || [])
    .filter((c) => c.text && c.author)
    .map((c) => {
      const text = htmlToText(c.text);
      const firstLine = text.split('\n')[0];
      const header = parseHeader(firstLine);
      if (!header.company || firstLine.split('|').length < 2) return null;
      const remote = isRemote(firstLine) || isRemote(text.slice(0, 400));
      const emailMatch = text.match(EMAIL_RE);
      const ycBacked = /\b(y combinator|yc\s*[wsf]\d{2}|yc-backed|yc company)\b/i.test(text);
      return {
        id: `hn-${c.id}`,
        company: header.company,
        title: header.title || titleFromBody(text) || 'Engineering roles',
        location: header.location || (remote ? 'Remote' : ''),
        salary: header.salary,
        remote,
        indiaFriendly: isIndiaFriendly(header.location, text, remote),
        ycBacked,
        contactEmail: emailMatch ? emailMatch[0] : '',
        link: pickBestLink(text),
        sourceUrl: `https://news.ycombinator.com/item?id=${c.id}`,
        source: `HN Who's Hiring · ${month}`,
        postedAt: c.created_at,
        text: text.slice(0, MAX_TEXT),
      };
    })
    .filter(Boolean);
}

async function main() {
  const search = await getJson(`${API}/search_by_date?tags=story,author_whoishiring&hitsPerPage=12`);
  const stories = search.hits.filter((h) => /who is hiring/i.test(h.title)).slice(0, MONTHS_TO_INCLUDE);
  if (!stories.length) throw new Error('No "Who is hiring" threads found');

  const all = (await Promise.all(stories.map(threadJobs))).flat();

  // Deduplicate by company name, keeping the newest post
  const byCompany = new Map();
  for (const job of all.sort((a, b) => b.postedAt.localeCompare(a.postedAt))) {
    const key = job.company.toLowerCase();
    if (!byCompany.has(key)) byCompany.set(key, job);
  }
  const jobs = [...byCompany.values()];
  if (jobs.length < 50) throw new Error(`Only ${jobs.length} jobs parsed, refusing to overwrite`);

  const payload = {
    fetchedAt: new Date().toISOString(),
    sources: stories.map((s) => ({
      title: s.title,
      url: `https://news.ycombinator.com/item?id=${s.objectID}`,
    })),
    count: jobs.length,
    jobs,
  };
  await writeFile(OUT, JSON.stringify(payload));
  console.log(`Wrote ${jobs.length} jobs from ${stories.map((s) => s.title).join(' + ')}`);
}

main().catch(async (err) => {
  console.error('fetch-jobs failed, keeping existing jobs.json:', err.message);
  try {
    await readFile(OUT);
  } catch {
    process.exitCode = 1;
  }
});
