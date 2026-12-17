// Offline Job Enrichment Pipeline
// Reads public/jobs.json and enriches each listing with:
//   - minYoe (number | null)
//   - maxYoe (number | null)
//   - requiredSkills (string[])
//   - niceToHaveSkills (string[])
//   - firstSeenAt (ISO string, immutable across daily snapshots)
//   - repostedCount (number of times this company+title reappeared with a new ID)
//   - remoteEligibility ('worldwide' | 'india_onsite' | 'india_overlap' | 'us_only' | 'regional_only' | 'onsite')
//   - visaSignal ('sponsorship' | 'citizenship_required' | 'unknown')
//
// Pass 1 (always runs, deterministic, zero network):
//   Parses YOE expressions, splits canonical skills across required vs
//   "nice to have" / "bonus" / "preferred" sections, tracks first-seen/repost
//   history in scripts/jobs-history.json, classifies remote eligibility and visa
//   signals, and emits an RSS 2.0 feed at public/feed.xml.
//
// Pass 2 (optional, when GEMINI_API_KEY is set):
//   Refines up to 50 un-enriched jobs per run via Gemini Flash REST API,
//   strictly grounded in the listing text.
//
// Writes updated public/jobs.json, scripts/jobs-history.json, and public/feed.xml
// atomically via temp files + rename.

import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { extractSkills, SKILL_PATTERNS } from './skills.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const JOBS_PATH = path.join(DIR, '..', 'public', 'jobs.json');
const TEMP_PATH = path.join(DIR, '..', 'public', 'jobs.json.tmp');
const HISTORY_PATH = path.join(DIR, 'jobs-history.json');
const HISTORY_TEMP_PATH = path.join(DIR, 'jobs-history.json.tmp');
const RSS_PATH = path.join(DIR, '..', 'public', 'feed.xml');
const RSS_TEMP_PATH = path.join(DIR, '..', 'public', 'feed.xml.tmp');
const HISTORY_PRUNE_DAYS = 120;
const RSS_MAX_ITEMS = 60;
const SITE_URL = 'https://sajal-malhotra.github.io/jobpilot/';
const MAX_GEMINI_JOBS_PER_RUN = 50;
const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-2.0-flash';

const CANONICAL_SKILL_MAP = new Map(
  SKILL_PATTERNS.map(([canonical]) => [canonical.toLowerCase(), canonical]),
);

const HTML_ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&nbsp;': ' ',
  '&ndash;': '–',
  '&mdash;': '—',
};

function stripHtml(raw) {
  return String(raw || '')
    .replace(/<(?:\/p|\/div|\/li|\/h[1-6]|\/tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&[a-z]+;/gi, (m) => HTML_ENTITIES[m.toLowerCase()] ?? ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const MAX_ATS_AGE_DAYS = 45;

const BLOCKED_EMAIL_LOCAL_RE =
  /^(?:no-?reply|donotreply|privacy|legal|security|accommodations?|accessibility|support|help|press|media|pr|dpo|gdpr|compliance|eeo|diversity|inclusion|benefits|payroll|billing|invoices?|abuse|postmaster|webmaster|admin|info|sales|marketing|hello-support)$/i;

const BLOCKED_EMAIL_DOMAIN_RE =
  /(?:example\.(?:com|org|net|dev)|greenhouse\.io|lever\.co|ashbyhq\.com|workday\.com|icims\.com|sentry\.io|w3\.org|schema\.org|google\.com|apple\.com|github\.com|linkedin\.com)$/i;

export function extractHiringEmail(text) {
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

function clampYoe(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  const rounded = Math.round(val);
  if (rounded < 0 || rounded > 20) return null;
  return rounded;
}

// Ignore company-age and historical phrases like "for more than 10 years" or "over the last 5 years"
const COMPANY_AGE_RE =
  /(?:for\s+(?:more\s+than|over)\s+\d+\s+years|founded\s+\d+\s+years|\d+\+?\s+years?\s+(?:in\s+business|of\s+history|strong|old|as\s+a\s+company)|(?:over|in|for|within)\s+the\s+(?:last|past|next)\s+\d+\+?\s+years?)/gi;

export function extractYoe(title, plainText) {
  const combined = `${title || ''}\n${plainText || ''}`.replace(COMPANY_AGE_RE, ' ');

  // 1. Explicit range: "3-5 years of experience", "2 to 4 YOE", "4–7+ yrs building production..."
  const rangePatterns = [
    /\b(\d{1,2})\+?\s*(?:-|–|—|to)\s*(\d{1,2})\+?\s*(?:years?'?|yrs?)\b(?:\s+of)?(?:\s+[a-z/+.-]+){0,6}\s+(?:experience|exp\b|building|working|developing|shipping|engineering|designing|leading|managing|writing|operating|architecting|production|professional|software|industry|relevant|hands-on|in\b)/i,
    /\b(\d{1,2})\s*(?:-|–|—|to)\s*(\d{1,2})\+?\s*yoe\b/i,
    /\b(?:experience|yoe)\s*[:(]?\s*~?(\d{1,2})\s*(?:-|–|—|to)\s*(\d{1,2})\+?\s*(?:years?|yrs?)?\b/i,
  ];

  for (const re of rangePatterns) {
    const m = combined.match(re);
    if (m) {
      const low = clampYoe(Number(m[1]));
      const high = clampYoe(Number(m[2]));
      if (low !== null && high !== null && low <= high) {
        return { minYoe: low, maxYoe: high };
      }
    }
  }

  // 2. Minimum or approximate single number: "5+ years of experience", "4+ years building...", "at least 3 years"
  const minPatterns = [
    /(?:~|at\s+least\s+|minimum\s+(?:of\s+)?)(\d{1,2})\+?\s*(?:years?'?|yrs?)\b(?:\s+of)?(?:\s+[a-z/+.-]+){0,6}\s+(?:experience|exp\b|building|working|developing|shipping|engineering|designing|leading|managing|writing|operating|architecting|production|professional|software|industry|relevant|hands-on|in\b)/i,
    /\b(\d{1,2})\+\s*(?:years?'?|yrs?)\b(?:\s+of)?(?:\s+[a-z/+.-]+){0,6}\s+(?:experience|exp\b|building|working|developing|shipping|engineering|designing|leading|managing|writing|operating|architecting|production|professional|software|industry|relevant|hands-on|in\b)/i,
    /(?:~|min(?:imum)?\.?\s*)?(\d{1,2})\+?\s*yoe\b/i,
    /\b(\d{1,2})\+?\s*(?:years?'?|yrs?)\s+(?:of\s+)?(?:relevant\s+|hands-on\s+|professional\s+|industry\s+|software\s+|engineering\s+|production\s+|commercial\s+|full-time\s+|direct\s+|proven\s+|demonstrated\s+)?experience\b/i,
  ];

  for (const re of minPatterns) {
    const m = combined.match(re);
    if (m) {
      const minVal = clampYoe(Number(m[1]));
      if (minVal !== null) {
        return { minYoe: minVal, maxYoe: null };
      }
    }
  }

  return { minYoe: null, maxYoe: null };
}

const NICE_TO_HAVE_SECTION_RE =
  /(?:^|\n)\s*(?:#{1,4}\s*)?(?:nice[\s-]+to[\s-]+haves?|bonus(?:\s+points?)?|preferred(?:\s+(?:qualifications?|skills?|experience))?|extra\s+credit|plus(?:es)?\s+if\s+you|what\s+makes\s+you\s+stand\s+out|even\s+better\s+if|ideal\s+but\s+not\s+required)\s*[:\-–—]?\s*(?:\n|$)/i;

const NEXT_SECTION_RE =
  /(?:^|\n)\s*(?:#{1,4}\s*)?(?:about\s+us|benefits|perks|compensation|salary|how\s+to\s+apply|interview\s+process|equal\s+opportunity|our\s+values|what\s+we\s+offer|why\s+join)\s*[:\-–—]?\s*(?:\n|$)/i;

const INLINE_BONUS_CUE_RE =
  /\b(?:nice[\s-]+to[\s-]+have|bonus(?:\s+points?)?|preferred|is\s+a\s+plus|are\s+a\s+plus|a\s+big\s+plus|not\s+required|optional|would\s+be\s+(?:great|helpful|a\s+plus)|familiarity\s+with)\b/i;

export function splitSkillsDeterministic(job, plainText) {
  const existingSkills = Array.isArray(job.skills) ? job.skills : [];
  const extractedAll = extractSkills(`${job.title || ''} ${plainText}`);
  const unionSkills = [];
  const seenUnion = new Set();

  for (const skill of [...existingSkills, ...extractedAll]) {
    const canonical = CANONICAL_SKILL_MAP.get(String(skill).toLowerCase()) ?? String(skill).trim();
    if (!canonical || seenUnion.has(canonical.toLowerCase())) continue;
    seenUnion.add(canonical.toLowerCase());
    unionSkills.push(canonical);
  }

  if (unionSkills.length === 0) {
    return { requiredSkills: [], niceToHaveSkills: [] };
  }

  let primaryText = `${job.title || ''}\n${plainText}`;
  let bonusText = '';

  const sectionMatch = NICE_TO_HAVE_SECTION_RE.exec(plainText);
  if (sectionMatch) {
    const splitStart = sectionMatch.index;
    const afterStart = splitStart + sectionMatch[0].length;
    const remainder = plainText.slice(afterStart);
    const nextSection = NEXT_SECTION_RE.exec(remainder);
    const bonusSlice = nextSection ? remainder.slice(0, nextSection.index) : remainder;
    const tailSlice = nextSection ? remainder.slice(nextSection.index) : '';

    primaryText = `${job.title || ''}\n${plainText.slice(0, splitStart)}\n${tailSlice}`;
    bonusText = bonusSlice;
  } else {
    // Sentence-level detection for inline "bonus / preferred / nice to have" mentions
    const sentences = plainText.split(/(?<=[.!?\n])\s+/);
    const primarySentences = [job.title || ''];
    const bonusSentences = [];
    for (const sentence of sentences) {
      if (INLINE_BONUS_CUE_RE.test(sentence)) {
        bonusSentences.push(sentence);
      } else {
        primarySentences.push(sentence);
      }
    }
    primaryText = primarySentences.join(' ');
    bonusText = bonusSentences.join(' ');
  }

  if (!bonusText.trim()) {
    return { requiredSkills: unionSkills, niceToHaveSkills: [] };
  }

  const primarySkillSet = new Set(extractSkills(primaryText).map((s) => s.toLowerCase()));
  const bonusSkillSet = new Set(extractSkills(bonusText).map((s) => s.toLowerCase()));

  const requiredSkills = [];
  const niceToHaveSkills = [];

  for (const skill of unionSkills) {
    const key = skill.toLowerCase();
    if (bonusSkillSet.has(key) && !primarySkillSet.has(key)) {
      niceToHaveSkills.push(skill);
    } else {
      requiredSkills.push(skill);
    }
  }

  return { requiredSkills, niceToHaveSkills };
}

function normalizeGeminiSkillList(rawList, allowedSet) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const canonical = CANONICAL_SKILL_MAP.get(item.trim().toLowerCase());
    if (!canonical) continue;
    // Keep strictly grounded in skills actually detected or in dictionary
    if (allowedSet.size > 0 && !allowedSet.has(canonical.toLowerCase())) continue;
    if (seen.has(canonical.toLowerCase())) continue;
    seen.add(canonical.toLowerCase());
    out.push(canonical);
  }
  return out;
}

async function enrichWithGemini(job, plainText, apiKey) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const knownSkills = Array.isArray(job.skills) ? job.skills : [];

  const prompt = [
    'Extract structured job requirements strictly from the provided job listing.',
    'Do NOT invent skills or experience requirements that are not explicitly stated.',
    'Return valid JSON matching exactly:',
    '{"minYoe": number|null, "maxYoe": number|null, "requiredSkills": string[], "niceToHaveSkills": string[]}',
    `Allowed canonical skill names: ${knownSkills.join(', ') || 'none'}`,
    `Title: ${job.title || ''}`,
    `Description:\n${plainText.slice(0, 2800)}`,
  ].join('\n\n');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) return null;

  const parsed = JSON.parse(rawText);
  const minYoe = clampYoe(parsed.minYoe);
  let maxYoe = clampYoe(parsed.maxYoe);
  if (minYoe !== null && maxYoe !== null && maxYoe < minYoe) {
    maxYoe = null;
  }

  const allowedSet = new Set(knownSkills.map((s) => s.toLowerCase()));
  const requiredSkills = normalizeGeminiSkillList(parsed.requiredSkills, allowedSet);
  const niceToHaveRaw = normalizeGeminiSkillList(parsed.niceToHaveSkills, allowedSet);
  const reqSet = new Set(requiredSkills.map((s) => s.toLowerCase()));
  const niceToHaveSkills = niceToHaveRaw.filter((s) => !reqSet.has(s.toLowerCase()));

  // Preserve any known skills not placed by the model in requiredSkills
  const placed = new Set([...requiredSkills, ...niceToHaveSkills].map((s) => s.toLowerCase()));
  for (const skill of knownSkills) {
    if (!placed.has(skill.toLowerCase())) {
      requiredSkills.push(skill);
    }
  }

  return { minYoe, maxYoe, requiredSkills, niceToHaveSkills };
}

// ---------------------------------------------------------------------------
// Deterministic History, Eligibility, Visa & RSS 2.0 Helpers (Pass 1)
// ---------------------------------------------------------------------------

export function buildHistoryKey(company, title) {
  const normCompany = String(company || '').trim().toLowerCase();
  const normTitle = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `${normCompany}|${normTitle}`;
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

export function classifyRemoteEligibility(job, plainText) {
  if (job.indiaOnSite) return 'india_onsite';
  if (!job.remote) return 'onsite';

  const loc = String(job.location || '');
  const body = String(plainText ?? job.text ?? '');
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

const CITIZENSHIP_REQUIRED_RE =
  /\b(?:u\.?s\.?\s+citizens?(?:hip)?|security\s+clearance|top\s+secret|ts\/sci|\bitar\b|export\s+control|no\s+(?:visa\s+)?sponsorship|not\s+(?:able\s+to\s+)?sponsor|unable\s+to\s+sponsor|cannot\s+sponsor|can\s+not\s+sponsor|will\s+not\s+sponsor|won't\s+sponsor|does\s+not\s+sponsor|do\s+not\s+sponsor|without\s+(?:visa\s+)?sponsorship)\b/i;

const VISA_SPONSORSHIP_RE =
  /\b(?:visa\s+sponsorship\s+(?:is\s+)?available|we\s+(?:do\s+)?sponsor|sponsorship\s+(?:is\s+)?(?:provided|available|offered)|h-?1b|relocation\s+and\s+visa|sponsor\s+visas?)\b/i;

const VISA_NEGATION_PREFIX_RE =
  /\b(?:no|not|unable|cannot|can't|won't|without|don't|doesn't|will\s+not|does\s+not|unable\s+to)\s+(?:\w+\s+){0,4}$/i;

export function classifyVisaSignal(plainText) {
  const text = String(plainText || '');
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

function stripInvalidXmlControlChars(str) {
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    ) {
      continue;
    }
    out += str[i];
  }
  return out;
}

function escapeXml(raw) {
  return stripInvalidXmlControlChars(String(raw || ''))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const ELIGIBILITY_LABELS = {
  worldwide: 'Worldwide / EOR',
  india_overlap: 'IST / APAC remote',
  india_onsite: 'India on-site',
  us_only: 'US-only remote',
  regional_only: 'Regional remote',
  onsite: 'On-site',
};

const VISA_LABELS = {
  sponsorship: 'Sponsors visa',
  citizenship_required: 'No sponsorship / Citizenship req.',
};

export function buildRssFeedXml(jobs, refNowMs) {
  const sorted = [...jobs]
    .sort((a, b) => {
      const ta = Date.parse(a.postedAt || '') || 0;
      const tb = Date.parse(b.postedAt || '') || 0;
      return tb - ta;
    })
    .slice(0, RSS_MAX_ITEMS);

  const buildDate = new Date(refNowMs || Date.now()).toUTCString();
  const feedSelfUrl = `${SITE_URL}feed.xml`;

  const itemsXml = sorted
    .map((job) => {
      const titleText = `[${job.company}] ${job.title}${job.location ? ` — ${job.location}` : ''}`;
      const linkUrl = job.link || job.sourceUrl || SITE_URL;
      const pubMs = Date.parse(job.postedAt || '') || refNowMs || Date.now();
      const pubDate = new Date(pubMs).toUTCString();

      const metaParts = [];
      const eligLabel = ELIGIBILITY_LABELS[job.remoteEligibility] || (job.remote ? 'Remote' : 'On-site');
      metaParts.push(`Eligibility: ${eligLabel}`);
      if (job.salary) metaParts.push(`Comp: ${job.salary}`);
      if (typeof job.minYoe === 'number') {
        const yoeStr =
          typeof job.maxYoe === 'number' && job.maxYoe > job.minYoe
            ? `${job.minYoe}–${job.maxYoe} yrs`
            : `${job.minYoe}+ yrs`;
        metaParts.push(`Exp: ${yoeStr}`);
      }
      if (job.visaSignal && VISA_LABELS[job.visaSignal]) {
        metaParts.push(`Visa: ${VISA_LABELS[job.visaSignal]}`);
      }
      const skillList = (Array.isArray(job.requiredSkills) && job.requiredSkills.length > 0
        ? job.requiredSkills
        : Array.isArray(job.skills)
          ? job.skills
          : []
      ).slice(0, 8);
      if (skillList.length > 0) {
        metaParts.push(`Skills: ${skillList.join(', ')}`);
      }

      const excerpt = String(job.text || '').replace(/\s+/g, ' ').trim().slice(0, 260);
      const descriptionText = excerpt
        ? `${metaParts.join(' | ')}\n\n${excerpt}${String(job.text || '').length > 260 ? '…' : ''}`
        : metaParts.join(' | ');

      return [
        '    <item>',
        `      <title>${escapeXml(titleText)}</title>`,
        `      <link>${escapeXml(linkUrl)}</link>`,
        `      <guid isPermaLink="false">${escapeXml(job.id)}</guid>`,
        `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
        `      <description>${escapeXml(descriptionText)}</description>`,
        '    </item>',
      ].join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    '    <title>JobPilot — Fresh Startup Engineering &amp; Internship Roles</title>',
    `    <link>${escapeXml(SITE_URL)}</link>`,
    `    <atom:link href="${escapeXml(feedSelfUrl)}" rel="self" type="application/rss+xml" />`,
    '    <description>Latest verified engineering and internship roles from public startup ATS boards and Hacker News Who is Hiring.</description>',
    '    <language>en-us</language>',
    `    <lastBuildDate>${escapeXml(buildDate)}</lastBuildDate>`,
    '    <generator>JobPilot enrich-jobs.mjs</generator>',
    itemsXml,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

async function writeFileAtomic(targetPath, tempPath, content) {
  await writeFile(tempPath, content, 'utf8');
  try {
    await rename(tempPath, targetPath);
  } catch (err) {
    await unlink(tempPath).catch(() => undefined);
    throw err;
  }
}

async function loadHistory() {
  try {
    const raw = await readFile(HISTORY_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return {};
    }
    console.warn(`[enrich-jobs] Could not parse jobs-history.json, starting fresh: ${err instanceof Error ? err.message : String(err)}`);
  }
  return {};
}

async function main() {
  const rawJson = await readFile(JOBS_PATH, 'utf8');
  const payload = JSON.parse(rawJson);

  if (!payload || !Array.isArray(payload.jobs)) {
    throw new Error('public/jobs.json does not contain a valid jobs array');
  }

  let yoeDetectedCount = 0;
  let niceToHaveSplitCount = 0;
  let geminiEnrichedCount = 0;
  let geminiErrors = 0;

  const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const geminiCandidates = [];
  const snapshotIso = payload.fetchedAt || new Date().toISOString();
  const refNowMs = Date.parse(snapshotIso) || Date.now();
  const keptJobs = [];
  let staleDropped = 0;
  let atsEmailsExtracted = 0;

  for (let i = 0; i < payload.jobs.length; i += 1) {
    const job = payload.jobs[i];

    // Drop stale ghost ATS postings older than MAX_ATS_AGE_DAYS relative to snapshot timestamp
    if (job.sourceType === 'ats' && job.postedAt) {
      const postedMs = Date.parse(job.postedAt);
      if (!Number.isNaN(postedMs) && (refNowMs - postedMs) / 86_400_000 > MAX_ATS_AGE_DAYS) {
        staleDropped += 1;
        continue;
      }
    }

    const plainText = stripHtml(job.text || '');

    // Sanitize existing contactEmail or extract real hiring email from posting text
    if (job.contactEmail) {
      job.contactEmail = extractHiringEmail(job.contactEmail);
    } else {
      const foundEmail = extractHiringEmail(plainText);
      if (foundEmail) {
        job.contactEmail = foundEmail;
        if (job.sourceType === 'ats') atsEmailsExtracted += 1;
      }
    }

    const hasExistingYoe = typeof job.minYoe === 'number';
    const parsedYoe = hasExistingYoe ? { minYoe: job.minYoe, maxYoe: job.maxYoe ?? null } : extractYoe(job.title, plainText);

    const hasExistingSkillSplit =
      (Array.isArray(job.requiredSkills) && job.requiredSkills.length > 0) ||
      (Array.isArray(job.niceToHaveSkills) && job.niceToHaveSkills.length > 0);
    const parsedSplit = hasExistingSkillSplit
      ? {
          requiredSkills: Array.isArray(job.requiredSkills) ? job.requiredSkills : [],
          niceToHaveSkills: Array.isArray(job.niceToHaveSkills) ? job.niceToHaveSkills : [],
        }
      : splitSkillsDeterministic(job, plainText);

    job.minYoe = parsedYoe.minYoe;
    job.maxYoe = parsedYoe.maxYoe;
    job.requiredSkills = parsedSplit.requiredSkills;
    job.niceToHaveSkills = parsedSplit.niceToHaveSkills;

    // Classify remote/geo eligibility and visa signal on full plainText before compacting job.text
    job.remoteEligibility = classifyRemoteEligibility(job, plainText);
    job.visaSignal = classifyVisaSignal(plainText);

    // Compact verbose HTML/whitespace into clean readable text (max 900 chars) after full-text extraction
    if (plainText.length > 900) {
      const cut = plainText.slice(0, 900).replace(/\s+\S*$/, '').trim();
      job.text = `${cut}…`;
    } else {
      job.text = plainText;
    }

    if (job.minYoe !== null) yoeDetectedCount += 1;
    if (job.niceToHaveSkills.length > 0) niceToHaveSplitCount += 1;

    if (
      geminiApiKey &&
      job.enrichedBy !== 'gemini' &&
      (job.minYoe === null || (Array.isArray(job.skills) && job.skills.length >= 3 && job.niceToHaveSkills.length === 0))
    ) {
      geminiCandidates.push({ job, plainText });
    }

    keptJobs.push(job);
  }

  // Track immutable firstSeenAt and repostedCount across snapshots via scripts/jobs-history.json
  const history = await loadHistory();
  const runIdsByKey = new Map();
  for (const job of keptJobs) {
    const key = buildHistoryKey(job.company, job.title);
    let idSet = runIdsByKey.get(key);
    if (!idSet) {
      idSet = new Set();
      runIdsByKey.set(key, idSet);
    }
    idSet.add(job.id);
  }

  const seenKeysInRun = new Set();
  let repostedJobsCount = 0;
  for (const job of keptJobs) {
    const key = buildHistoryKey(job.company, job.title);
    const existing = history[key];

    if (!existing || typeof existing !== 'object') {
      const postedMs = Date.parse(job.postedAt || '');
      const firstSeenAt = !Number.isNaN(postedMs) ? job.postedAt : snapshotIso;
      history[key] = {
        firstSeenAt,
        lastJobId: job.id,
        repostedCount: 0,
        lastSeenAt: snapshotIso,
      };
      seenKeysInRun.add(key);
    } else if (!seenKeysInRun.has(key)) {
      seenKeysInRun.add(key);
      // Preserve immutable firstSeenAt; only count as reposted when prior lastJobId is gone and replaced by a new ID
      const activeIds = runIdsByKey.get(key);
      if (existing.lastJobId !== job.id && !(activeIds && activeIds.has(existing.lastJobId))) {
        existing.repostedCount = (Number(existing.repostedCount) || 0) + 1;
        existing.lastJobId = job.id;
      }
      existing.lastSeenAt = snapshotIso;
    }

    const entry = history[key];
    job.firstSeenAt = entry.firstSeenAt;
    job.repostedCount = Number(entry.repostedCount) || 0;
    if (job.repostedCount > 0) repostedJobsCount += 1;
  }

  // Prune stale history entries not seen in this run and older than HISTORY_PRUNE_DAYS
  let historyPruned = 0;
  for (const [key, entry] of Object.entries(history)) {
    if (seenKeysInRun.has(key)) continue;
    const lastMs = Date.parse(entry?.lastSeenAt || entry?.firstSeenAt || '');
    if (Number.isNaN(lastMs) || (refNowMs - lastMs) / 86_400_000 > HISTORY_PRUNE_DAYS) {
      delete history[key];
      historyPruned += 1;
    }
  }

  payload.jobs = keptJobs;
  payload.count = keptJobs.length;
  const atsCompanies = new Set(keptJobs.filter((j) => j.sourceType === 'ats').map((j) => j.company));
  payload.stats = {
    total: keptJobs.length,
    hnCount: keptJobs.filter((j) => j.sourceType !== 'ats').length,
    atsCount: keptJobs.filter((j) => j.sourceType === 'ats').length,
    atsBoardsActive: atsCompanies.size,
    indiaCount: keptJobs.filter((j) => j.indiaOnSite).length,
    remoteCount: keptJobs.filter((j) => j.remote).length,
  };

  if (geminiApiKey && geminiCandidates.length > 0) {
    const batch = geminiCandidates.slice(0, MAX_GEMINI_JOBS_PER_RUN);
    console.log(`[enrich-jobs] Running Gemini Flash enrichment on ${batch.length} un-enriched jobs...`);

    for (const { job, plainText } of batch) {
      try {
        const result = await enrichWithGemini(job, plainText, geminiApiKey);
        if (result) {
          if (result.minYoe !== null) job.minYoe = result.minYoe;
          if (result.maxYoe !== null) job.maxYoe = result.maxYoe;
          if (result.requiredSkills.length > 0 || result.niceToHaveSkills.length > 0) {
            job.requiredSkills = result.requiredSkills;
            job.niceToHaveSkills = result.niceToHaveSkills;
          }
          job.enrichedBy = 'gemini';
          geminiEnrichedCount += 1;
        }
      } catch (err) {
        geminiErrors += 1;
        if (geminiErrors <= 5) {
          console.warn(`[enrich-jobs] Gemini skipped ${job.id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
  }

  payload.enrichedAt = new Date().toISOString();

  // Atomic writes for public/jobs.json, scripts/jobs-history.json, and public/feed.xml
  await writeFileAtomic(JOBS_PATH, TEMP_PATH, JSON.stringify(payload));
  await writeFileAtomic(HISTORY_PATH, HISTORY_TEMP_PATH, `${JSON.stringify(history, null, 2)}\n`);
  const rssXml = buildRssFeedXml(keptJobs, refNowMs);
  await writeFileAtomic(RSS_PATH, RSS_TEMP_PATH, rssXml);

  const eligibilityCounts = keptJobs.reduce((acc, j) => {
    const k = j.remoteEligibility || 'onsite';
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});
  const visaCounts = keptJobs.reduce((acc, j) => {
    const k = j.visaSignal || 'unknown';
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});

  console.log(
    `[enrich-jobs] Done. Jobs: ${payload.jobs.length} (dropped ${staleDropped} stale >${MAX_ATS_AGE_DAYS}d) | History: ${Object.keys(history).length} keys (reposted: ${repostedJobsCount}, pruned: ${historyPruned}) | Eligibility: ${JSON.stringify(eligibilityCounts)} | Visa: ${JSON.stringify(visaCounts)} | RSS: ${Math.min(keptJobs.length, RSS_MAX_ITEMS)} items | ATS emails: ${atsEmailsExtracted} | YOE: ${yoeDetectedCount} | Nice-to-have splits: ${niceToHaveSplitCount} | Gemini: ${geminiEnrichedCount} (errors: ${geminiErrors})`,
  );
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  main().catch((err) => {
    console.error('[enrich-jobs] Fatal:', err);
    process.exit(1);
  });
}
