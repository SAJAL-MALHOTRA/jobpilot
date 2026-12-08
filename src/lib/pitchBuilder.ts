// Honest, non-spammy direct outreach draft generator for real HN "Who is hiring?" posts.
// Extracts the actual poster's name when they introduce themselves ("I'm Xander, CTO...")
// and writes a short, proof-first 4-line note with zero AI clichés.

import type { CandidateResume, JobMatchResult } from '../types';

function detectPosterName(postText: string): string | null {
  const m = postText.match(/\b(?:i['’]m|i am|my name is)\s+([A-Z][a-z]{2,18})(?=[,\s.]|$)/);
  if (!m) return null;
  const word = m[1];
  const ignore = new Set(['Hiring', 'Looking', 'Building', 'Working', 'Based', 'Founder', 'CTO', 'CEO', 'Here', 'Happy']);
  return ignore.has(word) ? null : word;
}

function detectWhatTheyBuild(postText: string, company: string): string {
  const paragraphs = postText
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 35 && !/^https?:\/\//.test(p));

  // Skip the pipe-delimited header line
  const body = paragraphs.slice(1).join(' ') || paragraphs[0] || '';
  const sentences = body
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .filter((s) => s.length >= 25 && s.length <= 180 && !/https?:\/\//.test(s));

  const builderSentence = sentences.find((s) =>
    /\b(we build|we['’]re building|we make|we help|builds|building|platform for|layer for|stack for)\b/i.test(s),
  );
  if (builderSentence) {
    return builderSentence.replace(/^[^a-zA-Z]+/, '').trim();
  }
  return `your post for ${company} on Hacker News`;
}

export interface PitchDraft {
  subject: string;
  body: string;
  mailtoHref: string | null;
}

export function buildHonestPitch(match: JobMatchResult, candidate: CandidateResume | null): PitchDraft {
  const { job, matchedSkills, missingSkills } = match;
  const isHn = job.sourceType !== 'ats';
  const posterName = isHn ? detectPosterName(job.text) : null;
  const greeting = posterName ? `Hi ${posterName},` : `Hi ${job.company} team,`;

  const whatTheyBuild = detectWhatTheyBuild(job.text, job.company);
  const roleShort = job.title.length > 52 ? `${job.title.slice(0, 49)}…` : job.title;
  const candName = candidate?.name && candidate.name !== 'Candidate' ? candidate.name : 'Engineer';
  const subject = isHn
    ? `${roleShort} — ${candName} (saw your HN post)`
    : `${roleShort} — ${candName}`;

  const stackLine =
    matchedSkills.length > 0
      ? `I work daily with ${matchedSkills.slice(0, 4).join(', ')}`
      : `I'm a ${candidate?.roles[0] ?? 'software engineer'}`;

  const proofLine = candidate?.metricSnippets[0]
    ? `Most recently: ${candidate.metricSnippets[0].replace(/^[•\-–]\s*/, '')}`
    : `Happy to share a short code sample or live link relevant to ${matchedSkills[0] ?? 'your stack'}.`;

  const gapHonesty =
    missingSkills.length > 0 && matchedSkills.length > 0
      ? `\nUpfront: I haven't shipped production ${missingSkills[0]} yet, though I've ramped quickly on adjacent tools.`
      : '';

  const linkLine = candidate?.githubUrl ? `\nCode / profile: ${candidate.githubUrl}` : '';
  const signoff = candidate?.name && candidate.name !== 'Candidate' ? candidate.name : '[Your name]';

  const opener = isHn
    ? `Saw your Hacker News post about ${job.company} — caught my eye because ${whatTheyBuild.charAt(0).toLowerCase()}${whatTheyBuild.slice(1)}`
    : `Saw the ${roleShort} opening at ${job.company} (${job.location || 'Remote'}) and wanted to reach out directly with a short note instead of only sitting in the ATS queue.`;

  const body = `${greeting}

${opener}

${stackLine}. ${proofLine}${gapHonesty}${linkLine}

If you're still speaking with candidates for ${roleShort}, would you be open to a 15-minute call this week?

Best,
${signoff}`;

  const mailtoHref = job.contactEmail
    ? `mailto:${encodeURIComponent(job.contactEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    : null;

  return { subject, body, mailtoHref };
}
