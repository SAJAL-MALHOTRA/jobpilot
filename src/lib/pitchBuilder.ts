// Honest, role-specific direct outreach draft generator for HN & public ATS roles.
// Grounds every note in the candidate's #1 role-relevant resume bullet (via tailorEngine)
// and provides deterministic hiring-manager search links when no email is posted.

import type { CandidateResume, JobMatchResult, RealJob } from '../types';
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

function detectRoleContext(postText: string): string | null {
  const cleaned = postText
    .replace(/\s+/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .trim();

  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 28 && s.length <= 140);

  const match = sentences.find(
    (s) =>
      /\b(we build|we['’]re building|building|platform for|infrastructure for|you will|own the|scale|powering|mission is to)\b/i.test(
        s,
      ) && !/\b(equal opportunity|benefits|401k|visa|salary range|apply here|privacy policy)\b/i.test(s),
  );
  if (!match) return null;
  return match.replace(/^[^a-zA-Z]+/, '').trim();
}

function pickBestProofBullet(match: JobMatchResult, candidate: CandidateResume | null): string | null {
  if (!candidate) return null;
  try {
    const tailored = buildTailoredResume(candidate, match.job, [], true);
    const best = tailored.rankedBullets[0];
    if (best && best.text.length >= 24) {
      const cleaned = best.text.replace(/^[•\-–]\s*/, '').trim();
      return cleaned.length > 165 ? `${cleaned.slice(0, 162).replace(/\s+\S*$/, '')}…` : cleaned;
    }
  } catch {
    // fallback to metricSnippets below
  }
  const fallback = candidate.metricSnippets[0]?.replace(/^[•\-–]\s*/, '').trim();
  if (!fallback) return null;
  return fallback.length > 165 ? `${fallback.slice(0, 162).replace(/\s+\S*$/, '')}…` : fallback;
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

export function buildHonestPitch(match: JobMatchResult, candidate: CandidateResume | null): PitchDraft {
  const { job, matchedSkills, missingSkills } = match;
  const isHn = job.sourceType !== 'ats';
  const posterName = isHn ? detectPosterName(job.text) : null;
  const greeting = posterName ? `Hi ${posterName},` : `Hi ${job.company} team,`;

  const roleShort = job.title.length > 52 ? `${job.title.slice(0, 49)}…` : job.title;
  const candName = candidate?.name && candidate.name !== 'Candidate' ? candidate.name : 'Engineer';
  const subjectSkills = matchedSkills.slice(0, 2).join(' / ');
  const subject = isHn
    ? `${roleShort} — ${candName} (HN)`
    : subjectSkills
      ? `${roleShort} — ${candName} (${subjectSkills})`
      : `${roleShort} — ${candName}`;

  const roleContext = detectRoleContext(job.text);
  const opener = isHn
    ? roleContext
      ? `Saw your HN post for ${job.company} (${roleShort}) — ${roleContext.charAt(0).toLowerCase()}${roleContext.slice(1)}`
      : `Saw your HN post for ${roleShort} at ${job.company}.`
    : roleContext
      ? `Reaching out regarding ${roleShort} at ${job.company} — ${roleContext.charAt(0).toLowerCase()}${roleContext.slice(1)}`
      : `Reaching out regarding the ${roleShort} role at ${job.company}${job.location ? ` (${job.location})` : ''}.`;

  const stackLine =
    matchedSkills.length > 0
      ? `I ship production ${matchedSkills.slice(0, 3).join(', ')} daily.`
      : `I'm a ${candidate?.roles[0] ?? 'software engineer'} focused on production systems.`;

  const bestBullet = pickBestProofBullet(match, candidate);
  const proofLine = bestBullet
    ? `Relevant work: ${bestBullet.endsWith('.') ? bestBullet : `${bestBullet}.`}`
    : `Happy to send a short repo or production write-up relevant to ${matchedSkills[0] ?? 'this role'}.`;

  const gapLine =
    missingSkills.length > 0 && matchedSkills.length > 0
      ? `\nUpfront: ${missingSkills[0]} is newer for me in production, though my core stack maps directly.`
      : '';

  const linkLine = candidate?.githubUrl ? `\nCode: ${candidate.githubUrl}` : '';
  const signoff = candidate?.name && candidate.name !== 'Candidate' ? candidate.name : '[Your name]';

  const body = `${greeting}

${opener}

${stackLine} ${proofLine}${gapLine}${linkLine}

Open to a 15-minute chat this week if you're still reviewing candidates?

Best,
${signoff}`;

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
): OutreachTouch[] {
  const opening = buildHonestPitch(match, candidate);
  const { job, matchedSkills, missingSkills } = match;
  const isHn = job.sourceType !== 'ats';
  const posterName = isHn ? detectPosterName(job.text) : null;
  const greeting = posterName ? `Hi ${posterName},` : `Hi ${job.company} team,`;
  const roleShort = job.title.length > 52 ? `${job.title.slice(0, 49)}…` : job.title;
  const signoff = candidate?.name && candidate.name !== 'Candidate' ? candidate.name : '[Your name]';

  // Day 4: 3-sentence concrete technical follow-up (zero "just bumping" clichés)
  const day4Sentence1 =
    matchedSkills.length >= 2
      ? `Spent time looking closer at how ${job.company} uses ${matchedSkills[0]} and ${matchedSkills[1]} for ${roleShort}.`
      : matchedSkills.length === 1
        ? `Spent time thinking through the ${matchedSkills[0]} scope behind ${roleShort} at ${job.company}.`
        : `Spent time reviewing ${job.company}'s product surface for the ${roleShort} role.`;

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

Closing the loop so I don't crowd your inbox — assuming timing for ${roleShort} isn't aligned right now. Wishing the ${job.company} team a strong quarter, and if ${article} ${focusTrack} need opens up later, feel free to reply anytime.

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
