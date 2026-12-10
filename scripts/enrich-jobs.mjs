// Offline Job Enrichment Pipeline
// Reads public/jobs.json and enriches each listing with:
//   - minYoe (number | null)
//   - maxYoe (number | null)
//   - requiredSkills (string[])
//   - niceToHaveSkills (string[])
//
// Pass 1 (always runs, deterministic, zero network):
//   Parses YOE expressions and splits canonical skills across required vs
//   "nice to have" / "bonus" / "preferred" sections in the listing text.
//
// Pass 2 (optional, when GEMINI_API_KEY is set):
//   Refines up to 50 un-enriched jobs per run via Gemini Flash REST API,
//   strictly grounded in the listing text.
//
// Writes updated public/jobs.json atomically via a temp file + rename.

import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { extractSkills, SKILL_PATTERNS } from './skills.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const JOBS_PATH = path.join(DIR, '..', 'public', 'jobs.json');
const TEMP_PATH = path.join(DIR, '..', 'public', 'jobs.json.tmp');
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
  const refNowMs = Date.parse(payload.fetchedAt || new Date().toISOString()) || Date.now();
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

  // Atomic write to prevent corrupted public/jobs.json on interruption
  const serialized = JSON.stringify(payload);
  await writeFile(TEMP_PATH, serialized, 'utf8');
  try {
    await rename(TEMP_PATH, JOBS_PATH);
  } catch (err) {
    await unlink(TEMP_PATH).catch(() => undefined);
    throw err;
  }

  console.log(
    `[enrich-jobs] Done. Jobs: ${payload.jobs.length} (dropped ${staleDropped} stale >${MAX_ATS_AGE_DAYS}d) | ATS emails extracted: ${atsEmailsExtracted} | YOE extracted: ${yoeDetectedCount} | Nice-to-have splits: ${niceToHaveSplitCount} | Gemini enriched: ${geminiEnrichedCount} (errors: ${geminiErrors})`,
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
