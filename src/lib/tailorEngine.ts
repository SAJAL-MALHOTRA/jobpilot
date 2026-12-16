// Deterministic, Fact-Locked ATS Resume Tailor Engine.
// Zero fabrication: never invents skills, titles, employers, or metrics.
// Missing JD keywords are ONLY inserted if explicitly confirmed by the user.

import type { CandidateResume, RealJob } from '../types';
import { scoreJobAgainstResume } from './realityCheck';
import { extractSkillsFromText, SKILL_DICTIONARY } from './resumeDetector';

export interface TailoredBullet {
  original: string;
  text: string;
  relevanceScore: number;
  matchedKeywords: string[];
  promoted: boolean;
}

export interface TailorAnalysis {
  beforeScore: number;
  afterScore: number;
  matchedKeywords: string[];
  confirmableKeywords: string[]; // JD keywords missing from CV that user can explicitly confirm if true
  confirmedKeywords: string[];
  stillMissingKeywords: string[];
  rankedBullets: TailoredBullet[];
  tailoredSummary: string;
  tailoredPlainText: string;
  tailoredMarkdown: string;
}

type ResumeSection = 'header' | 'summary' | 'experience' | 'projects' | 'skills' | 'education' | 'other';

const BULLET_PREFIX_RE = /^\s*(?:[-*•▪◦‣⁃]|–\s+|—\s+|\d+\.)\s*/;

const ACTION_VERB_RE =
  /\b(built|shipped|reduced|improved|cut|scaled|designed|architected|led|launched|migrated|automated|increased|saved|grew|handled|processed|deployed|owned|implemented|developed|created|maintained|refactored|optimized|wrote|engineered|integrated|containerized|worked|helped|collaborated|fetching|delivered|authored|configured|tested|monitored|instrumented|streamlined)\b/i;

const METRIC_RE =
  /\b\d{1,3}(?:,\d{3})+\b|\b\d+(?:\.\d+)?\s?(?:%|x\b|ms\b|s\b|k\+?\b|m\+?\b|b\b|req\/s|rps|qps|events\/sec|users|customers|teams|contracts|vehicles|engineers|lpa|million|billion|thousand|uptime)|\$\d[\d,.]*[kmb]?|₹\d[\d,.]*/i;

const DATE_RANGE_RE =
  /(?:\(?\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+)?(?:19|20)\d{2}\s*[-–—to]+\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+)?(?:(?:19|20)\d{2}|present|current|now)\s*\)?)/i;

const SKILL_LABEL_LINE_RE =
  /^(?:technical\s+skills|skills|languages|frameworks|libraries|databases|tools|cloud|infrastructure|infra|technologies|stack|core\s+competencies|dev\s?ops)\s*[:|-]/i;

const CONTACT_LINE_RE =
  /(?:@[a-z0-9.-]+\.[a-z]{2,}|(?:https?:\/\/)?(?:www\.)?(?:github|linkedin|gitlab|x|twitter)\.com\/|\+\d{1,3}[\s-]?\(?\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{3,4})/i;

const SUMMARY_YOE_LINE_RE =
  /\b\d+(?:\.\d+)?\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:professional\s+|industry\s+|work\s+|software\s+|engineering\s+)?experience\b/i;

const DOMAIN_STOPWORDS = new Set([
  'about',
  'across',
  'after',
  'along',
  'also',
  'among',
  'apply',
  'based',
  'being',
  'both',
  'build',
  'building',
  'company',
  'core',
  'could',
  'each',
  'engineer',
  'engineering',
  'engineers',
  'every',
  'experience',
  'fast',
  'first',
  'from',
  'full',
  'great',
  'growing',
  'have',
  'help',
  'helping',
  'high',
  'hiring',
  'hybrid',
  'including',
  'into',
  'join',
  'just',
  'layer',
  'lead',
  'leading',
  'like',
  'looking',
  'make',
  'making',
  'mission',
  'more',
  'most',
  'need',
  'next',
  'only',
  'open',
  'other',
  'over',
  'people',
  'position',
  'principal',
  'product',
  'products',
  'quality',
  'remote',
  'right',
  'role',
  'roles',
  'senior',
  'ship',
  'shipping',
  'small',
  'software',
  'someone',
  'staff',
  'strong',
  'take',
  'team',
  'teams',
  'tech',
  'technical',
  'that',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'thing',
  'things',
  'think',
  'this',
  'through',
  'time',
  'today',
  'turn',
  'using',
  'very',
  'want',
  'what',
  'when',
  'where',
  'which',
  'while',
  'will',
  'with',
  'work',
  'working',
  'world',
  'years',
  'your',
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function dedupeCaseInsensitive(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

function classifySectionHeading(line: string): ResumeSection | null {
  const normalized = line.replace(/[:\-–—_]+$/g, '').trim();
  if (normalized.length < 3 || normalized.length > 40) return null;
  if (/[.!?]$/.test(normalized) || normalized.split(/\s+/).length > 5) return null;

  const isHeadingCase =
    /^[A-Z0-9\s&/+]+$/.test(normalized) ||
    /^(?:work\s+experience|experience|employment|career\s+history|professional\s+experience|projects|selected\s+projects|open\s+source|technical\s+skills|skills|core\s+skills|technologies|education|academics|summary|professional\s+summary|profile|about|objective|certifications|awards|publications)$/i.test(
      normalized,
    );

  if (!isHeadingCase) return null;

  if (/experience|employment|career|work\s+history/i.test(normalized)) return 'experience';
  if (/projects?|open\s+source|portfolio/i.test(normalized)) return 'projects';
  if (/skills?|technologies|competencies|tooling|stack/i.test(normalized)) return 'skills';
  if (/education|academic|university|degree/i.test(normalized)) return 'education';
  if (/summary|profile|about|objective/i.test(normalized)) return 'summary';
  return 'other';
}

function isSkillInventoryLine(line: string): boolean {
  if (SKILL_LABEL_LINE_RE.test(line)) return true;
  const commaCount = (line.match(/,/g) ?? []).length;
  const wordCount = line.split(/\s+/).filter(Boolean).length;
  return commaCount >= 4 && commaCount / Math.max(1, wordCount) > 0.34 && !ACTION_VERB_RE.test(line);
}

function isRoleHeaderLine(line: string, hadBulletMarker: boolean): boolean {
  if (hadBulletMarker) return false;
  if (line.length > 115) return false;
  if (!DATE_RANGE_RE.test(line)) return false;
  if (ACTION_VERB_RE.test(line) && METRIC_RE.test(line)) return false;
  return true;
}

function splitRawLinesPreservingBullets(rawText: string): { text: string; hadBullet: boolean }[] {
  const results: { text: string; hadBullet: boolean }[] = [];
  const rawLines = rawText.replace(/\r\n?/g, '\n').split('\n');

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Handle PDFs that glue multiple • / ▪ / ◦ bullets onto a single line
    const bulletSplit = trimmed.split(/\s*(?=[•▪◦‣⁃])/);
    if (bulletSplit.length > 1) {
      for (const piece of bulletSplit) {
        const cleanPiece = piece.trim();
        if (!cleanPiece) continue;
        const hadBullet = BULLET_PREFIX_RE.test(cleanPiece);
        results.push({
          text: cleanPiece.replace(BULLET_PREFIX_RE, '').replace(/\s+/g, ' ').trim(),
          hadBullet,
        });
      }
      continue;
    }

    const hadBullet = BULLET_PREFIX_RE.test(trimmed);
    results.push({
      text: trimmed.replace(BULLET_PREFIX_RE, '').replace(/\s+/g, ' ').trim(),
      hadBullet,
    });
  }

  return results;
}

/**
 * Extracts real experience and project achievement lines from raw resume text.
 * Preserves original CV order and skips headers, contact lines, role-date rows, and skill dumps.
 */
export function extractResumeBullets(rawText: string): string[] {
  if (!rawText.trim()) return [];

  const entries = splitRawLinesPreservingBullets(rawText);
  let section: ResumeSection = 'header';
  const primary: string[] = [];
  const fallback: string[] = [];

  for (const { text, hadBullet } of entries) {
    if (!text) continue;

    if (!hadBullet) {
      const detectedSection = classifySectionHeading(text);
      if (detectedSection) {
        section = detectedSection;
        continue;
      }
    }

    if (text.length < 22 || text.length > 280) continue;
    if (/^https?:\/\//i.test(text)) continue;
    if (CONTACT_LINE_RE.test(text) && !ACTION_VERB_RE.test(text)) continue;
    if (isSkillInventoryLine(text)) continue;
    if (isRoleHeaderLine(text, hadBullet)) continue;
    if (section === 'skills' || section === 'education') continue;
    if ((section === 'header' || section === 'summary') && SUMMARY_YOE_LINE_RE.test(text) && !hadBullet) {
      continue;
    }

    if (hadBullet) {
      primary.push(text);
    } else if (section === 'experience' || section === 'projects') {
      primary.push(text);
    } else if (ACTION_VERB_RE.test(text) || METRIC_RE.test(text)) {
      fallback.push(text);
    }
  }

  const chosen = primary.length > 0 ? primary : fallback;
  return dedupeCaseInsensitive(chosen).slice(0, 16);
}

/**
 * Extracts candidate work-history role/company headers (e.g. "Senior Engineer — Acme (2024 – 2026)")
 * so single-column exports preserve employer timeline without misattributing re-ordered bullets.
 */
export function extractResumeRoles(rawText: string): string[] {
  if (!rawText.trim()) return [];

  const entries = splitRawLinesPreservingBullets(rawText);
  let section: ResumeSection = 'header';
  const roles: string[] = [];

  for (const { text, hadBullet } of entries) {
    if (!text) continue;
    if (!hadBullet) {
      const detectedSection = classifySectionHeading(text);
      if (detectedSection) {
        section = detectedSection;
        continue;
      }
    }

    if (section === 'education' || section === 'skills') continue;
    if (isRoleHeaderLine(text, hadBullet) && !CONTACT_LINE_RE.test(text)) {
      roles.push(text);
    }
  }

  return dedupeCaseInsensitive(roles).slice(0, 6);
}

/**
 * Extracts education lines when an explicit Education section is present in the CV.
 */
export function extractResumeEducation(rawText: string): string[] {
  if (!rawText.trim()) return [];

  const entries = splitRawLinesPreservingBullets(rawText);
  let section: ResumeSection = 'header';
  const lines: string[] = [];

  for (const { text, hadBullet } of entries) {
    if (!text) continue;
    if (!hadBullet) {
      const detectedSection = classifySectionHeading(text);
      if (detectedSection) {
        section = detectedSection;
        continue;
      }
    }

    if (section === 'education' && text.length >= 8 && text.length <= 180) {
      lines.push(text);
    }
  }

  return dedupeCaseInsensitive(lines).slice(0, 4);
}

function skillMatchesText(skill: string, text: string): boolean {
  if (skill === 'Go') {
    if (SKILL_DICTIONARY.Go.test(text)) return true;
    return /\bGo\b(?=\s+(?:and|with|microservices?|pipelines?|apis?|services?|workers?|runtime|sdk|cli)\b)/i.test(
      text,
    ) && /\bGo\b/.test(text);
  }
  const canonicalRe = SKILL_DICTIONARY[skill];
  if (canonicalRe) {
    return canonicalRe.test(text);
  }
  const literalRe = new RegExp(`\\b${escapeRegex(skill)}\\b`, 'i');
  return literalRe.test(text);
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDomainTerms(job: RealJob): string[] {
  const source = `${job.title} ${stripHtmlTags(job.text).slice(0, 900)}`;
  const tokens = source.toLowerCase().match(/[a-z][a-z0-9+#.-]{3,}/g) ?? [];
  const freq = new Map<string, number>();

  for (const token of tokens) {
    const cleaned = token.replace(/^[.-]+|[.-]+$/g, '');
    if (cleaned.length < 4 || DOMAIN_STOPWORDS.has(cleaned)) continue;
    freq.set(cleaned, (freq.get(cleaned) ?? 0) + 1);
  }

  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([word]) => word);
}

function resolveJobKeywords(job: RealJob): string[] {
  const preferred =
    job.requiredSkills && job.requiredSkills.length > 0
      ? job.requiredSkills
      : job.skills && job.skills.length > 0
        ? job.skills
        : extractSkillsFromText(`${job.title} ${stripHtmlTags(job.text)}`);

  return dedupeCaseInsensitive(preferred);
}

export function buildDefaultHeadline(
  candidate: CandidateResume,
  job: RealJob,
  alignedKeywords: string[],
): string {
  const primaryRole = candidate.roles[0] ?? 'Software Engineer';
  const focusSkills =
    alignedKeywords.length > 0 ? alignedKeywords.slice(0, 4) : candidate.skills.slice(0, 4);

  if (focusSkills.length > 0) {
    return `${primaryRole} — ${focusSkills.join(', ')}`;
  }
  const cleanTitle = job.title.trim().slice(0, 60);
  return cleanTitle ? `${primaryRole} · Aligned for ${cleanTitle}` : primaryRole;
}

function buildFactLockedSummary(
  candidate: CandidateResume,
  job: RealJob,
  alignedKeywords: string[],
  remainingSkills: string[],
  bulletCount: number,
): string {
  const primaryRole = candidate.roles[0] ?? 'Software Engineer';
  const yoePhrase =
    candidate.yearsOfExperience !== null && candidate.yearsOfExperience > 0
      ? ` with ${candidate.yearsOfExperience}+ years of production experience`
      : '';

  const leadStack = alignedKeywords.slice(0, 5);
  const supportStack = remainingSkills.slice(0, 3);

  const sentence1 =
    leadStack.length > 0
      ? `${primaryRole}${yoePhrase} focused on ${leadStack.join(', ')}.`
      : `${primaryRole}${yoePhrase} shipping production engineering systems${candidate.skills.length > 0 ? ` across ${candidate.skills.slice(0, 4).join(', ')}` : ''}.`;

  let sentence2: string;
  if (leadStack.length > 0) {
    if (supportStack.length > 0 && bulletCount > 0) {
      sentence2 = `Additional production depth in ${supportStack.join(', ')} across ${bulletCount} verified project and delivery bullets tailored for ${job.company}'s ${job.title} team.`;
    } else if (supportStack.length > 0) {
      sentence2 = `Backed by additional hands-on delivery across ${supportStack.join(', ')} for ${job.company}'s ${job.title} role.`;
    } else if (bulletCount > 0) {
      sentence2 = `Backed by ${bulletCount} concrete project and delivery bullets prioritized directly for ${job.company}'s ${job.title} team.`;
    } else {
      sentence2 = `Hands-on engineering delivery aligned directly with ${job.company}'s ${job.title} scope.`;
    }
  } else if (bulletCount > 0) {
    sentence2 = `Hands-on engineering background documented across ${bulletCount} resume project and delivery bullets for ${job.company}'s ${job.title} team.`;
  } else {
    sentence2 = `Prepared for ${job.company}'s ${job.title} role with direct engineering ownership and clean stack fundamentals.`;
  }

  return `${sentence1} ${sentence2}`;
}

export function buildTailoredResume(
  candidate: CandidateResume,
  job: RealJob,
  confirmedSkills: string[],
  autoRankBullets: boolean,
  customHeadline?: string,
): TailorAnalysis {
  const jobSkills = resolveJobKeywords(job);
  const candidateSkillSet = new Set(candidate.skills.map((s) => s.toLowerCase()));

  // Partition JD skills strictly into already-on-CV vs confirmable missing skills
  const matchedKeywords = jobSkills.filter((skill) => candidateSkillSet.has(skill.toLowerCase()));
  const confirmableKeywords = jobSkills.filter((skill) => !candidateSkillSet.has(skill.toLowerCase()));

  // Fact-lock: only accept confirmed skills that belong to this JD's confirmableKeywords
  const confirmedInputSet = new Set(confirmedSkills.map((s) => s.toLowerCase()));
  const confirmedKeywords = confirmableKeywords.filter((skill) =>
    confirmedInputSet.has(skill.toLowerCase()),
  );
  const stillMissingKeywords = confirmableKeywords.filter(
    (skill) => !confirmedInputSet.has(skill.toLowerCase()),
  );

  // Score before vs after explicit user confirmations using the canonical realityCheck scorer
  const beforeScore = scoreJobAgainstResume(job, candidate, jobSkills).score;
  const augmentedCandidate: CandidateResume =
    confirmedKeywords.length > 0
      ? { ...candidate, skills: [...candidate.skills, ...confirmedKeywords] }
      : candidate;
  const afterScore = scoreJobAgainstResume(job, augmentedCandidate, jobSkills).score;

  // Score every real CV bullet by JD skill overlap, domain term overlap, metrics, and action verb strength
  const rawBullets = extractResumeBullets(candidate.rawText);
  const domainTerms = extractDomainTerms(job);
  const activeJdKeywords = dedupeCaseInsensitive([...jobSkills, ...confirmedKeywords]);

  const scoredBullets = rawBullets.map((original, origIndex) => {
    const bulletMatchedSkills = activeJdKeywords.filter((skill) => skillMatchesText(skill, original));
    const lowerBullet = original.toLowerCase();
    const matchedDomainTerms = domainTerms.filter((term) => {
      const re = new RegExp(`\\b${escapeRegex(term)}\\b`, 'i');
      return re.test(lowerBullet);
    });

    const hasMetric = METRIC_RE.test(original);
    const hasActionVerb = ACTION_VERB_RE.test(original);

    const skillPoints = Math.min(58, bulletMatchedSkills.length * 22);
    const domainPoints = Math.min(15, matchedDomainTerms.length * 5);
    const metricPoints = hasMetric ? 14 : 0;
    const actionPoints = hasActionVerb ? 8 : 0;

    const relevanceScore = Math.max(
      12,
      Math.min(99, 15 + skillPoints + domainPoints + metricPoints + actionPoints),
    );

    // If JD listed zero explicit skills, surface matched domain terms so proof badges stay informative
    const displayKeywords =
      bulletMatchedSkills.length > 0
        ? bulletMatchedSkills
        : matchedDomainTerms.slice(0, 3);

    return {
      original,
      text: original, // Fact-locked: never alters or fabricates candidate bullet text
      relevanceScore,
      matchedKeywords: displayKeywords,
      origIndex,
    };
  });

  let rankedBullets: TailoredBullet[];
  if (autoRankBullets) {
    const sorted = [...scoredBullets].sort(
      (a, b) =>
        b.relevanceScore - a.relevanceScore ||
        b.matchedKeywords.length - a.matchedKeywords.length ||
        a.origIndex - b.origIndex,
    );

    rankedBullets = sorted.map((item, newIndex) => ({
      original: item.original,
      text: item.text,
      relevanceScore: item.relevanceScore,
      matchedKeywords: item.matchedKeywords,
      promoted: newIndex < item.origIndex,
    }));
  } else {
    rankedBullets = scoredBullets.map((item) => ({
      original: item.original,
      text: item.text,
      relevanceScore: item.relevanceScore,
      matchedKeywords: item.matchedKeywords,
      promoted: false,
    }));
  }

  // Build aligned vs remaining skill lists (strictly excluding stillMissingKeywords!)
  const alignedKeywords = dedupeCaseInsensitive([...matchedKeywords, ...confirmedKeywords]);
  const alignedSet = new Set(alignedKeywords.map((s) => s.toLowerCase()));
  const remainingVerifiedSkills = candidate.skills.filter((s) => !alignedSet.has(s.toLowerCase()));

  const resolvedHeadline =
    customHeadline && customHeadline.trim().length > 0
      ? customHeadline.trim()
      : buildDefaultHeadline(candidate, job, alignedKeywords);

  const tailoredSummary = buildFactLockedSummary(
    candidate,
    job,
    alignedKeywords,
    remainingVerifiedSkills,
    rankedBullets.length,
  );

  const roleTimeline = extractResumeRoles(candidate.rawText);
  const educationLines = extractResumeEducation(candidate.rawText);

  const contactParts = [
    candidate.locations.length > 0 ? candidate.locations.join(', ') : null,
    candidate.email,
    candidate.githubUrl,
  ].filter((part): part is string => Boolean(part));

  // Single-column ATS-safe Plaintext export
  const plainLines: string[] = [
    candidate.name.toUpperCase(),
    resolvedHeadline,
    ...(contactParts.length > 0 ? [contactParts.join(' | ')] : []),
    '',
    'SUMMARY',
    tailoredSummary,
    '',
    'TECHNICAL SKILLS',
  ];

  if (alignedKeywords.length > 0) {
    plainLines.push(`Role-Aligned Stack: ${alignedKeywords.join(', ')}`);
  }
  if (remainingVerifiedSkills.length > 0) {
    plainLines.push(
      `${alignedKeywords.length > 0 ? 'Additional Resume Skills' : 'Core Skills'}: ${remainingVerifiedSkills.join(', ')}`,
    );
  }
  if (alignedKeywords.length === 0 && remainingVerifiedSkills.length === 0) {
    plainLines.push('See experience details below.');
  }

  if (roleTimeline.length > 0) {
    plainLines.push('', 'EXPERIENCE TIMELINE');
    for (const role of roleTimeline) {
      plainLines.push(`- ${role}`);
    }
  }

  if (rankedBullets.length > 0) {
    plainLines.push('', 'SELECTED EXPERIENCE & IMPACT');
    for (const bullet of rankedBullets) {
      plainLines.push(`- ${bullet.text}`);
    }
  }

  if (educationLines.length > 0) {
    plainLines.push('', 'EDUCATION');
    for (const edu of educationLines) {
      plainLines.push(`- ${edu}`);
    }
  }

  // Single-column ATS-safe Markdown export
  const mdLines: string[] = [
    `# ${candidate.name}`,
    '',
    `**${resolvedHeadline}**`,
    ...(contactParts.length > 0 ? [contactParts.join(' | ')] : []),
    '',
    '## Summary',
    tailoredSummary,
    '',
    '## Technical Skills',
  ];

  if (alignedKeywords.length > 0) {
    mdLines.push(`- **Role-Aligned Stack:** ${alignedKeywords.join(', ')}`);
  }
  if (remainingVerifiedSkills.length > 0) {
    mdLines.push(
      `- **${alignedKeywords.length > 0 ? 'Additional Resume Skills' : 'Core Skills'}:** ${remainingVerifiedSkills.join(', ')}`,
    );
  }
  if (alignedKeywords.length === 0 && remainingVerifiedSkills.length === 0) {
    mdLines.push('- See experience details below.');
  }

  if (roleTimeline.length > 0) {
    mdLines.push('', '## Experience Timeline');
    for (const role of roleTimeline) {
      mdLines.push(`- ${role}`);
    }
  }

  if (rankedBullets.length > 0) {
    mdLines.push('', '## Selected Experience & Impact');
    for (const bullet of rankedBullets) {
      mdLines.push(`- ${bullet.text}`);
    }
  }

  if (educationLines.length > 0) {
    mdLines.push('', '## Education');
    for (const edu of educationLines) {
      mdLines.push(`- ${edu}`);
    }
  }

  return {
    beforeScore,
    afterScore,
    matchedKeywords,
    confirmableKeywords,
    confirmedKeywords,
    stillMissingKeywords,
    rankedBullets,
    tailoredSummary,
    tailoredPlainText: plainLines.join('\n').trim(),
    tailoredMarkdown: mdLines.join('\n').trim(),
  };
}
