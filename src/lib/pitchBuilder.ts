// Honest, role-specific direct outreach draft generator for HN & public ATS roles.
// Grounds every note in the candidate's #1 role-relevant resume bullet (via tailorEngine)
// and provides deterministic hiring-manager search links when no email is posted.

import type { CandidateResume, JobMatchResult, RealJob, StartupLead } from '../types';
import { buildTailoredResume } from './tailorEngine';

export interface HiringContactLinks {
  linkedinPeopleUrl: string;
  xSearchUrl: string;
}

/**
 * Deterministic 1-click hiring-manager / founder lookup links for ATS postings without a listed email.
 */
export function buildHiringContactLinks(job: RealJob): HiringContactLinks {
  const locationHint = job.indiaOnSite ? ' India' : '';
  const liKeywords = `"${job.company}" (Founder OR CTO OR "VP Engineering" OR "Engineering Manager")${locationHint}`;
  const xQuery = `"${job.company}" (hiring OR engineer OR CTO OR founder) -filter:retweets`;
  return {
    linkedinPeopleUrl: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(liKeywords)}`,
    xSearchUrl: `https://x.com/search?q=${encodeURIComponent(xQuery)}&f=live`,
  };
}

function detectPosterName(postText: string): string | null {
  const m = postText.match(/\b(?:i['’]m|i am|my name is)\s+([A-Z][a-z]{2,18})(?=[,\s.]|$)/);
  if (!m) return null;
  const word = m[1];
  const ignore = new Set([
    'Hiring',
    'Looking',
    'Building',
    'Working',
    'Based',
    'Founder',
    'CTO',
    'CEO',
    'Here',
    'Happy',
  ]);
  return ignore.has(word) ? null : word;
}

const COMPANY_FIRST_PERSON_RE =
  /\b(we|we['’]re|we['’]ve|our|us)\s+(are|build|building|help|helping|have|offer|make|create|power|powering|work|working|looking|hiring|seek|seeking|believe|develop|provide|serve|enable|empower|transform|ship|run|use)\b|\bour\s+(mission|team|platform|product|customers|users|vision|company|engineering|goal|clients)\b|^\s*[—–-]\s*we\b/i;

const SECOND_PERSON_JD_RE = /\byou(?:'ll|’ll|\s+(?:will|are|should|have|can))\b/i;

const BANNED_SNIPPET_RE =
  /\b(equal opportunity|benefits|401k|visa|salary range|apply here|privacy policy|sitting in the ats queue|compensation|dental|medical)\b/i;

function sanitizeScrapedSnippet(snippet: string): string | null {
  if (/^\s*[—–-]\s*we\b/i.test(snippet)) return null;
  const cleaned = snippet.replace(/^[^a-zA-Z]+/, '').trim();
  if (!cleaned) return null;
  if (COMPANY_FIRST_PERSON_RE.test(cleaned)) return null;
  if (SECOND_PERSON_JD_RE.test(cleaned)) return null;
  if (BANNED_SNIPPET_RE.test(cleaned)) return null;
  return cleaned;
}

function isCompanySelfDescription(sentence: string, companyName: string): boolean {
  const escapedCompany = companyName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (
    escapedCompany &&
    new RegExp(`^${escapedCompany}\\s+(?:is|builds|enables|helps|provides|powers|offers|delivers|connects|transforms|simplifies)\\b`, 'i').test(sentence)
  ) {
    return true;
  }
  return /^[A-Z][\w.-]*(?:\s+[A-Z][\w.-]*)?\s+is\s+(?:the|a|an)\s+[\w\s-]{0,40}\b(?:platform|leader|company|solution|workspace|engine|suite)\b/i.test(
    sentence,
  );
}

function detectRoleContext(postText: string, companyName: string, isHn: boolean): string | null {
  // ATS job descriptions almost always open with corporate brand boilerplate that sounds robotic when echoed back.
  if (!isHn) return null;

  const cleaned = postText
    .replace(/\s+/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .trim();

  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 24 && s.length <= 92);

  for (const s of sentences) {
    if (
      !/\b(platform for|infrastructure for|powering|builds|developer|database|analytics|payments|security|workflow|engine)\b/i.test(
        s,
      )
    ) {
      continue;
    }
    if (isCompanySelfDescription(s, companyName)) continue;
    const safe = sanitizeScrapedSnippet(s);
    if (safe) return safe;
  }
  return null;
}

function cleanRoleTitle(title: string): string {
  const normalized = title.replace(/\s+/g, ' ').trim();
  if (normalized.length <= 52) return normalized;

  // Prefer splitting cleanly on a delimiter before hard word-truncation so titles never end with "…."
  for (const sep of [' — ', ' – ', ' | ', ' - ', ' (']) {
    const idx = normalized.indexOf(sep);
    if (idx >= 12 && idx <= 52) {
      return normalized.slice(0, idx).replace(/[\s,;:\-–—(]+$/, '').trim();
    }
  }

  return normalized
    .slice(0, 52)
    .replace(/\s+\S*$/, '')
    .replace(/[\s,;:\-–—(…]+$/, '')
    .trim();
}

const GENERIC_CANDIDATE_NAME_RE = /^(candidate|engineer|anonymous|user)$/i;

/**
 * Resolves the candidate's real display name for pitch subjects and sign-offs,
 * preferring an explicit persisted override, then parsed CV name (excluding placeholders).
 */
export function resolveEffectiveSenderName(
  candidate: CandidateResume | null,
  senderNameOverride?: string,
): string {
  const override = senderNameOverride?.trim() ?? '';
  if (override && !GENERIC_CANDIDATE_NAME_RE.test(override)) {
    return override;
  }
  const saved = candidate?.senderName?.trim() ?? '';
  if (saved && !GENERIC_CANDIDATE_NAME_RE.test(saved)) {
    return saved;
  }
  const parsed = candidate?.name?.trim() ?? '';
  if (parsed && !GENERIC_CANDIDATE_NAME_RE.test(parsed)) {
    return parsed;
  }
  return '';
}

function buildPitchSubject(
  cleanTitle: string,
  matchedSkills: string[],
  candidate: CandidateResume | null,
  senderNameOverride?: string,
): string {
  const rawName = resolveEffectiveSenderName(candidate, senderNameOverride);
  const topSkills = matchedSkills.slice(0, 2).join(' / ');
  const topRole = candidate?.roles?.[0]?.trim() || null;

  if (rawName) {
    return topSkills ? `${cleanTitle} — ${rawName} (${topSkills})` : `${cleanTitle} — ${rawName}`;
  }
  if (topSkills) {
    return `${cleanTitle} — ${topSkills} engineer`;
  }
  if (topRole) {
    return `${cleanTitle} — ${topRole}`;
  }
  return `${cleanTitle} — direct application`;
}

const TRAILING_DANGLING_WORD_RE =
  /\b(?:in|by|for|with|and|or|of|to|on|at|a|an|the|from|into|using|via|across|through|that|which|where|while|as)\s*$/i;

/**
 * Truncates a resume proof bullet at a clean clause or word boundary so generated pitches
 * never end mid-preposition ("...adding Redis caching in…") or with a ragged ellipsis.
 */
export function truncateCleanClause(raw: string, maxLen: number): string {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';

  const finishSentence = (text: string): string => {
    const cleaned = text.replace(/[\s,;:\-–—…]+$/, '').trim();
    if (!cleaned) return '';
    return /[.!?]$/.test(cleaned) ? cleaned : `${cleaned}.`;
  };

  if (normalized.length <= maxLen) {
    return finishSentence(normalized);
  }

  const limit = Math.max(20, maxLen - 1);
  let slice = normalized.slice(0, limit);

  if (normalized[limit] && !/\s/.test(normalized[limit])) {
    const lastSpace = slice.lastIndexOf(' ');
    if (lastSpace > 0) {
      slice = slice.slice(0, lastSpace);
    }
  }
  slice = slice.trimEnd();

  const minClauseLen = Math.floor(maxLen * 0.65);
  let bestBoundary = -1;
  for (const sep of ['; ', ' — ', ' – ', ', ']) {
    const idx = slice.lastIndexOf(sep);
    if (idx >= minClauseLen && idx > bestBoundary) {
      bestBoundary = idx;
    }
  }
  if (bestBoundary >= minClauseLen) {
    slice = slice.slice(0, bestBoundary);
  }

  let prev = '';
  while (slice !== prev) {
    prev = slice;
    slice = slice
      .replace(/\s*\([^)]*$/, '')
      .replace(/[\s,;:\-–—…]+$/, '')
      .replace(TRAILING_DANGLING_WORD_RE, '')
      .replace(/[\s,;:\-–—…]+$/, '')
      .trim();
  }

  return finishSentence(slice);
}

function pickBestProofBullet(match: JobMatchResult, candidate: CandidateResume | null): string | null {
  if (!candidate) return null;
  try {
    const tailored = buildTailoredResume(candidate, match.job, [], true);
    const best = tailored.rankedBullets[0];
    if (best && best.text.length >= 24) {
      const cleaned = best.text.replace(/^[•\-–]\s*/, '').trim();
      return truncateCleanClause(cleaned, 165);
    }
  } catch {
    // fallback to metricSnippets below
  }
  const fallback = candidate.metricSnippets[0]?.replace(/^[•\-–]\s*/, '').trim();
  if (!fallback) return null;
  return truncateCleanClause(fallback, 165);
}

export function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export interface PitchDraft {
  subject: string;
  body: string;
  mailtoHref: string | null;
  wordCount: number;
}

function cleanCompanyName(company: string): string {
  const cleaned = company
    .replace(/^apply\s+here:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || company;
}

export function buildHonestPitch(
  match: JobMatchResult,
  candidate: CandidateResume | null,
  senderNameOverride?: string,
): PitchDraft {
  const { job, matchedSkills, missingSkills } = match;
  const companyName = cleanCompanyName(job.company);
  const isHn = job.sourceType !== 'ats';
  const posterName = isHn ? detectPosterName(job.text) : null;
  const greeting = posterName ? `Hi ${posterName},` : `Hi ${companyName} team,`;

  const roleShort = cleanRoleTitle(job.title);
  const subject = buildPitchSubject(roleShort, matchedSkills, candidate, senderNameOverride);

  const roleContext = detectRoleContext(job.text, companyName, isHn);

  const stackLine =
    matchedSkills.length > 0
      ? `I ship production ${matchedSkills.slice(0, 3).join(', ')} daily.`
      : `I'm a ${candidate?.roles[0] ?? 'software engineer'} focused on production systems.`;

  const bestBullet = pickBestProofBullet(match, candidate);
  const linkLine = candidate?.githubUrl ? `\nCode: ${candidate.githubUrl}` : '';
  const effectiveName = resolveEffectiveSenderName(candidate, senderNameOverride);
  const signoff = effectiveName || '[Your name]';

  const composeBody = (opts: { includeContext: boolean; includeGap: boolean; bulletMaxChars: number }) => {
    const opener = isHn
      ? opts.includeContext && roleContext
        ? `Saw your HN post for ${roleShort} at ${companyName}. ${roleContext}`
        : `Saw your HN post for ${roleShort} at ${companyName}.`
      : opts.includeContext && roleContext
        ? `Reaching out regarding ${roleShort} at ${companyName}. ${roleContext}`
        : `Reaching out regarding the ${roleShort} role at ${companyName}${job.location ? ` (${job.location})` : ''}.`;

    const trimmedBullet = bestBullet ? truncateCleanClause(bestBullet, opts.bulletMaxChars) : null;

    const proofLine = trimmedBullet
      ? `Relevant work: ${trimmedBullet}`
      : `Happy to send a short repo or write-up relevant to ${matchedSkills[0] ?? 'this role'}.`;

    const gapLine =
      opts.includeGap && missingSkills.length > 0 && matchedSkills.length > 0
        ? `\nUpfront: ${missingSkills[0]} is newer for me in production, though my core stack maps directly.`
        : '';

    return `${greeting}

${opener}

${stackLine} ${proofLine}${gapLine}${linkLine}

Open to a 15-minute chat this week if you're still reviewing candidates?

Best,
${signoff}`;
  };

  let body = composeBody({ includeContext: true, includeGap: true, bulletMaxChars: 140 });
  if (countWords(body) > 95) {
    body = composeBody({ includeContext: false, includeGap: true, bulletMaxChars: 140 });
  }
  if (countWords(body) > 95) {
    body = composeBody({ includeContext: false, includeGap: false, bulletMaxChars: 120 });
  }
  if (countWords(body) > 95) {
    body = composeBody({ includeContext: false, includeGap: false, bulletMaxChars: 80 });
  }

  const mailtoHref = job.contactEmail
    ? `mailto:${encodeURIComponent(job.contactEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    : null;

  return { subject, body, mailtoHref, wordCount: countWords(body) };
}

export interface OutreachTouch {
  day: number;
  label: string;
  subject: string;
  body: string;
}

function indefiniteArticle(phrase: string): 'a' | 'an' {
  return /^[aeiou]/i.test(phrase.trim()) ? 'an' : 'a';
}

export function buildOutreachSequence(
  match: JobMatchResult,
  candidate: CandidateResume | null,
  senderNameOverride?: string,
): OutreachTouch[] {
  const opening = buildHonestPitch(match, candidate, senderNameOverride);
  const { job, matchedSkills, missingSkills } = match;
  const companyName = cleanCompanyName(job.company);
  const isHn = job.sourceType !== 'ats';
  const posterName = isHn ? detectPosterName(job.text) : null;
  const greeting = posterName ? `Hi ${posterName},` : `Hi ${companyName} team,`;
  const roleShort = cleanRoleTitle(job.title);
  const effectiveName = resolveEffectiveSenderName(candidate, senderNameOverride);
  const signoff = effectiveName || '[Your name]';

  // Day 4: 3-sentence concrete technical follow-up (zero "just bumping" clichés)
  const day4Sentence1 =
    matchedSkills.length >= 2
      ? `Spent time looking closer at how ${companyName} uses ${matchedSkills[0]} and ${matchedSkills[1]} for ${roleShort}.`
      : matchedSkills.length === 1
        ? `Spent time thinking through the ${matchedSkills[0]} scope behind ${roleShort} at ${companyName}.`
        : `Spent time reviewing ${companyName}'s product surface for the ${roleShort} role.`;

  const bestBullet = pickBestProofBullet(match, candidate)?.replace(/\.$/, '');
  const day4Sentence2 =
    candidate?.githubUrl && matchedSkills[0]
      ? `I have ${matchedSkills[0]} code live at ${candidate.githubUrl} and can share a 5-bullet note on how I'd ramp in week one.`
      : bestBullet
        ? `Given my recent work (${bestBullet}), I can send a 5-bullet technical note on how I'd approach your immediate roadmap.`
        : missingSkills[0]
          ? `While ${missingSkills[0]} is newer for me in production, I can share a short 5-bullet plan on how my core stack maps to the role.`
          : `Happy to send a short code sample or 5-bullet note on how I'd ramp in the first 30 days.`;

  const day4Sentence3 = `Let me know if useful — otherwise no worries if you've already moved ahead.`;

  const day4Body = `${greeting}

${day4Sentence1} ${day4Sentence2} ${day4Sentence3}

Best,
${signoff}`;

  // Day 9: 2-sentence polite close-the-loop that respects the founder's time
  const focusTrack = matchedSkills[0]
    ? `${matchedSkills[0]} engineering`
    : (candidate?.roles[0]?.toLowerCase() ?? 'engineering');
  const article = indefiniteArticle(focusTrack);

  const day9Body = `${greeting}

Closing the loop so I don't crowd your inbox — assuming timing for ${roleShort} isn't aligned right now. Wishing the ${companyName} team a strong quarter, and if ${article} ${focusTrack} need opens up later, feel free to reply anytime.

Best,
${signoff}`;

  return [
    {
      day: 0,
      label: 'Day 0 — Proof-First Opening',
      subject: opening.subject,
      body: opening.body,
    },
    {
      day: 4,
      label: 'Day 4 — Concrete Technical Follow-Up',
      subject: `Re: ${opening.subject}`,
      body: day4Body,
    },
    {
      day: 9,
      label: 'Day 9 — Polite Close-the-Loop',
      subject: `Re: ${opening.subject}`,
      body: day9Body,
    },
  ];
}

/**
 * Generates a concise, role-specific follow-up draft for manually logged Tracker applications
 * (campus, referral, portal, or cold pitch) that are not linked to a jobs.json feed record.
 */
export function buildManualFollowUpDraft(
  record: { company: string; role: string; followUpCount?: number },
  candidate: CandidateResume | null,
  senderNameOverride?: string,
): { subject: string; body: string } {
  const companyName = cleanCompanyName(record.company || 'your team');
  const roleShort = cleanRoleTitle(record.role || 'the open role');
  const effectiveName = resolveEffectiveSenderName(candidate, senderNameOverride);
  const signoff = effectiveName || '[Your name]';
  const topSkills = candidate?.skills.slice(0, 3) ?? [];
  const isCloseLoop = (record.followUpCount ?? 0) >= 1;

  const subject = effectiveName
    ? `Following up: ${roleShort} — ${effectiveName}`
    : `Following up: ${roleShort} at ${companyName}`;

  if (isCloseLoop) {
    const focusTrack = topSkills[0]
      ? `${topSkills[0]} engineering`
      : (candidate?.roles[0]?.toLowerCase() ?? 'engineering');
    const article = indefiniteArticle(focusTrack);
    return {
      subject,
      body: `Hi ${companyName} team,

Closing the loop on my ${roleShort} application so I don't crowd your inbox. Wishing the team a strong quarter, and if ${article} ${focusTrack} need opens up later, feel free to reply anytime.

Best,
${signoff}`,
    };
  }

  const stackPhrase =
    topSkills.length >= 2
      ? `My recent work in ${topSkills.slice(0, 2).join(' and ')} maps closely to the role.`
      : topSkills.length === 1
        ? `My recent work in ${topSkills[0]} maps closely to the role.`
        : `Happy to share a short code sample or 5-bullet note on how I'd ramp in week one.`;

  const linkSentence = candidate?.githubUrl
    ? ` Live code is up at ${candidate.githubUrl}.`
    : '';

  return {
    subject,
    body: `Hi ${companyName} team,

Following up on my application for ${roleShort}. ${stackPhrase}${linkSentence} Let me know if a 15-minute chat this week works — otherwise no worries if you've already moved ahead.

Best,
${signoff}`,
  };
}

export interface InternshipInquiryInput {
  targetRole: string;
  highlight: string;
  recipientName?: string;
}

/**
 * Generates an honest, concise internship inquiry sequence for an imported company lead
 * (without assuming an open posting exists). Relies strictly on details the user provides
 * or confirms, explicitly asks whether the startup takes interns, and keeps Day 0 <= 95 words.
 */
export function buildInternshipInquirySequence(
  lead: Pick<StartupLead, 'companyName' | 'niche'>,
  input: InternshipInquiryInput,
  candidate: CandidateResume | null,
  senderNameOverride?: string,
): OutreachTouch[] {
  const companyName = cleanCompanyName(lead.companyName || 'your team');
  const roleShort = cleanRoleTitle(input.targetRole.trim() || 'Software Engineering Intern');
  const effectiveName = resolveEffectiveSenderName(candidate, senderNameOverride);
  const signoff = effectiveName || '[Your name]';
  const rawRecipientFirst = (input.recipientName ?? '').trim().split(/\s+/)[0] ?? '';
  const safeRecipientFirst = /^[A-Z][a-zA-Z'-]{1,20}$/.test(rawRecipientFirst)
    ? rawRecipientFirst
    : '';
  const greeting = safeRecipientFirst ? `Hi ${safeRecipientFirst},` : `Hi ${companyName} team,`;
  const rawHighlight = input.highlight.replace(/\s+/g, ' ').trim();
  const cleanHighlight = rawHighlight ? truncateCleanClause(rawHighlight, 155) : '';
  const cleanNiche = (lead.niche ?? '').replace(/\s+/g, ' ').trim();
  const nichePhrase =
    cleanNiche && cleanNiche.length <= 48 && !/[|;]/.test(cleanNiche)
      ? ` in ${cleanNiche}`
      : '';
  const linkLine = candidate?.githubUrl ? `\nCode: ${candidate.githubUrl}` : '';

  const subject = effectiveName
    ? `Internship inquiry (${roleShort}) — ${effectiveName}`
    : `Internship inquiry — ${roleShort}`;

  const composeDay0 = (includeNiche: boolean, highlightMaxChars: number): string => {
    const highlightText = rawHighlight ? truncateCleanClause(rawHighlight, highlightMaxChars) : '';
    const opener = `I came across ${companyName}${includeNiche ? nichePhrase : ''} and wanted to ask whether your team takes interns for ${roleShort} work.`;
    const proofParagraph = highlightText
      ? `Relevant background: ${highlightText}`
      : `I'd be glad to share a short project link and resume tailored to what your team is building.`;

    return `${greeting}

${opener}

${proofParagraph}${linkLine}

Would you be open to a quick 15-minute chat, or pointing me to the right person if you take interns?

Best,
${signoff}`;
  };

  let day0Body = composeDay0(true, 155);
  if (countWords(day0Body) > 95) {
    day0Body = composeDay0(false, 130);
  }
  if (countWords(day0Body) > 95) {
    day0Body = composeDay0(false, 90);
  }

  const day4Highlight = cleanHighlight
    ? ` My background (${cleanHighlight.replace(/\.$/, '')}) maps closely to hands-on ${roleShort} work.`
    : '';
  const day4Body = `${greeting}

Following up briefly on my note asking whether ${companyName} takes interns for ${roleShort} work.${day4Highlight} Happy to send a short repo link or resume if useful — otherwise no worries if you aren't taking interns right now.

Best,
${signoff}`;

  const day9Body = `${greeting}

Closing the loop so I don't crowd your inbox — assuming timing for an internship isn't aligned right now. Wishing the ${companyName} team a strong quarter, and if an ${roleShort} spot opens up later, feel free to reply anytime.

Best,
${signoff}`;

  return [
    {
      day: 0,
      label: 'Day 0 — Internship Inquiry',
      subject,
      body: day0Body,
    },
    {
      day: 4,
      label: 'Day 4 — Short Follow-Up',
      subject: `Re: ${subject}`,
      body: day4Body,
    },
    {
      day: 9,
      label: 'Day 9 — Polite Close-the-Loop',
      subject: `Re: ${subject}`,
      body: day9Body,
    },
  ];
}
