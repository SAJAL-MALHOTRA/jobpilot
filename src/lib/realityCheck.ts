// Deterministic Reality Check & Live Job Matching Engine.
// Zero LLM hallucination: every number, percentage, and missing-skill rank
// is computed directly against the real HN "Who is hiring?" postings in public/jobs.json.

import type {
  CandidateResume,
  JobMatchResult,
  MissingSkillStat,
  RealJob,
  RealityCheckReport,
  RoleFitEvidence,
  SignalCheckItem,
} from '../types';
import { extractSkillsFromText, ROLE_OPTIONS } from './resumeDetector';

export const SCORING_WEIGHTS_LABEL = '64 skill + 18 role + 12 depth + 6 direct';

/**
 * True when the user entered a quick 1-line stack prompt (e.g. "3 yrs TypeScript, React, PostgreSQL")
 * rather than uploading/pasting a full CV. Quick-stack runs in honest Stack Explorer mode.
 */
export function isQuickStackProfile(candidate: CandidateResume | null): boolean {
  if (!candidate) return false;
  return candidate.sourceLabel === 'Chat prompt' || candidate.wordCount < 35;
}

const INDIA_CANDIDATE_LOCATION_RE =
  /\b(india|bengaluru|bangalore|pune|mumbai|hyderabad|delhi|gurugram|gurgaon|noida|chennai|kolkata)\b/i;

export function isIndiaCandidate(candidate: CandidateResume | null): boolean {
  if (candidate?.locations?.some((loc) => INDIA_CANDIDATE_LOCATION_RE.test(loc))) {
    return true;
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta') {
      return true;
    }
  } catch {
    // Intl may be unavailable in restricted environments
  }
  return false;
}

const ROLE_SKILL_HINTS: Record<string, string[]> = {
  'Full-Stack Engineer': ['TypeScript', 'React', 'Next.js', 'Node.js', 'PostgreSQL', 'Python', 'AWS', 'Docker'],
  'Backend Engineer': ['Python', 'Go', 'Rust', 'Java', 'Node.js', 'PostgreSQL', 'Redis', 'Kafka', 'AWS', 'Docker', 'Kubernetes'],
  'Frontend Engineer': ['TypeScript', 'JavaScript', 'React', 'Next.js', 'Tailwind CSS', 'Vue', 'GraphQL', 'Playwright'],
  'AI / ML Engineer': ['Python', 'LLM / AI', 'PyTorch', 'FastAPI', 'PostgreSQL', 'Docker', 'AWS', 'Machine Learning'],
  'Infrastructure / DevOps': ['AWS', 'GCP', 'Docker', 'Kubernetes', 'Terraform', 'Linux', 'Go', 'Python', 'CI/CD'],
  'Data Engineer': ['Python', 'SQL', 'PostgreSQL', 'Spark', 'Kafka', 'ClickHouse', 'AWS', 'GCP'],
  'Mobile Engineer': ['Swift', 'Kotlin', 'React Native', 'Flutter', 'TypeScript'],
  'Software Engineer': ['TypeScript', 'Python', 'Go', 'SQL', 'PostgreSQL', 'Docker', 'AWS'],
};

const ACTIONABLE_PROJECT_IDEAS: Record<string, string> = {
  Docker: 'Containerize one existing repo with a multi-stage Dockerfile + docker-compose.yml and deploy it live — add the production URL to your top bullet.',
  Kubernetes: 'Deploy one service to a free k3s/Fly/GKE sandbox with health checks, Helm chart, and a short architecture note in your README.',
  AWS: 'Move one side project onto AWS (ECS/Lambda + RDS/S3) provisioned via IaC, and cite the real latency or cost metric on your resume.',
  PostgreSQL: 'Build a real query-optimization case study (EXPLAIN ANALYZE + proper indexing) on a 1M-row Postgres dataset and link the writeup.',
  TypeScript: 'Convert your strongest JS/React repository to strict TypeScript (`strict: true`) with typed API contracts end-to-end.',
  Python: 'Ship a fast, typed Python service (FastAPI + Pydantic + pytest) solving a real workflow problem and link it at the top of your CV.',
  Go: 'Write one small high-concurrency Go service (worker pool, benchmarked p99 latency) and publish the numbers in your README.',
  Rust: 'Build a small CLI or parser in Rust with Criterion benchmarks comparing throughput against a Node/Python baseline.',
  React: 'Ship one polished, interactive React + TypeScript app with real state management and zero boilerplate — put the live link in line 2 of your CV.',
  'Next.js': 'Ship a full-stack Next.js app with server actions/API routes, auth, and Postgres so teams see end-to-end ownership.',
  'LLM / AI': 'Ship one small agent or RAG tool with an actual eval harness (not just a wrapper) and report precision/latency on 50 test cases.',
  Terraform: 'Check in a clean Terraform module defining VPC + compute + DB for one of your projects to prove reproducible infra.',
  Redis: 'Add Redis caching or rate-limiting to an API project and document the before/after p95 latency drop.',
  Kafka: 'Build an event-driven consumer/producer pipeline with idempotent retries and dead-letter handling, then document the throughput.',
  GraphQL: 'Add a typed GraphQL schema with DataLoader batching to prevent N+1 queries and note the query reduction.',
  'Node.js': 'Build a production-grade Node.js API with structured logging, graceful shutdown, and integration tests.',
  PyTorch: 'Fine-tune or benchmark a compact open model in PyTorch and publish an honest eval table in your repo.',
  GCP: 'Deploy a Cloud Run + Cloud SQL service on GCP with CI/CD via GitHub Actions and cite uptime/cold-start metrics.',
};

/** Non-software / non-engineering discipline titles that should never match software engineering roles. */
const NON_ENGINEERING_DISCIPLINE_RE =
  /\b(?:designer|brand|relations|marketing|sales|recruiter|manager|hardware|rf|mechanical|electrical|civil|pcb|manufacturing|structural|chemical|thermal|optical|acoustics?|mechatronics|salesforce|workday|servicenow|gtm|qa|quality\s+assurance)\b/i;

function isNonEngineeringDisciplineTitle(title: string): boolean {
  return NON_ENGINEERING_DISCIPLINE_RE.test(title);
}

function jobMatchesRole(job: RealJob, role: string): boolean {
  if (isNonEngineeringDisciplineTitle(job.title)) return false;
  const combined = `${job.title} ${job.text.slice(0, 600)}`;
  const def = ROLE_OPTIONS.find((r) => r.role === role);
  if (def && def.re.test(combined)) return true;
  if (role === 'Software Engineer') return /engineer|developer|swe|sde|founding/i.test(job.title);
  return false;
}

function jobMatchesRoleTitle(job: RealJob, role: string): boolean {
  if (isNonEngineeringDisciplineTitle(job.title)) return false;
  const def = ROLE_OPTIONS.find((r) => r.role === role);
  if (def && def.re.test(job.title)) return true;
  if (role === 'Software Engineer') return /engineer|developer|swe|sde|founding/i.test(job.title);
  return false;
}

const TIER_SORT_RANK: Record<JobMatchResult['tier'], number> = {
  strong: 3,
  good: 2,
  stretch: 1,
};

/**
 * Consistent match comparator used across Match Report and Live Feed:
 * 1) Skill-matched roles always outrank unlisted-stack (0-skill) roles, which outrank 0-overlap listed-stack roles.
 * 2) Within skill-matched roles, tier (`Strong fit` > `Good fit` > `Stretch`) wins before raw numeric score.
 */
export function compareJobMatches(a: JobMatchResult, b: JobMatchResult): number {
  const rankGroup = (m: JobMatchResult): number => {
    if (!m.unlistedStack && m.matchedSkills.length > 0) return 3;
    if (m.unlistedStack) return 2;
    return 1;
  };
  const groupDiff = rankGroup(b) - rankGroup(a);
  if (groupDiff !== 0) return groupDiff;

  if (rankGroup(a) === 3) {
    const tierDiff = TIER_SORT_RANK[b.tier] - TIER_SORT_RANK[a.tier];
    if (tierDiff !== 0) return tierDiff;
    if (b.score !== a.score) return b.score - a.score;
    if (b.matchedSkills.length !== a.matchedSkills.length) {
      return b.matchedSkills.length - a.matchedSkills.length;
    }
    return b.job.postedAt.localeCompare(a.job.postedAt);
  }

  if (rankGroup(a) === 2) {
    const roleDiff = Number(b.roleMatched) - Number(a.roleMatched);
    if (roleDiff !== 0) return roleDiff;
    if (b.score !== a.score) return b.score - a.score;
    return b.job.postedAt.localeCompare(a.job.postedAt);
  }

  if (b.score !== a.score) return b.score - a.score;
  return b.job.postedAt.localeCompare(a.job.postedAt);
}

const SPECIALIST_TITLE_TOKENS: { re: RegExp; skillKeys: string[] }[] = [
  { re: /\brust\b/i, skillKeys: ['rust'] },
  { re: /\b(?:go|golang)\b/i, skillKeys: ['go'] },
  { re: /\b(?:ios|swift)\b/i, skillKeys: ['swift'] },
  { re: /\b(?:android|kotlin)\b/i, skillKeys: ['kotlin'] },
  { re: /\bc\+\+/i, skillKeys: ['c++'] },
  { re: /\b(?:embedded|firmware|kernel)\b/i, skillKeys: ['c++', 'rust', 'linux'] },
  { re: /\b(?:ml|ai|llm|genai|machine\s+learning|computer\s+vision)\b(?!-first\b)/i, skillKeys: ['llm / ai', 'machine learning', 'pytorch', 'tensorflow'] },
  { re: /\b(?:devops|sre|site\s+reliability)\b/i, skillKeys: ['kubernetes', 'terraform', 'docker'] },
  { re: /\b(?:security|secops|appsec|infosec)\b/i, skillKeys: ['security'] },
  { re: /\b(?:mobile|flutter|react\s+native)\b/i, skillKeys: ['react native', 'flutter', 'swift', 'kotlin'] },
];

/**
 * Returns true when a role title explicitly calls for a specialist discipline or language
 * (e.g., AI/ML, SecOps, Rust, Go, iOS/Android, DevOps) that is absent from the candidate's stack.
 */
export function hasSpecialistTitleMismatch(
  title: string,
  candidateSkillsLower: Set<string>,
  missingSkills: string[],
): boolean {
  const titleLower = title.toLowerCase();
  for (const sk of missingSkills) {
    const tokens = sk
      .toLowerCase()
      .split(/\s*\/\s*/)
      .filter((t) => t.length >= 2);
    for (const tok of tokens) {
      const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundaryEnd = /\w$/.test(tok) ? '\\b' : '(?!\\w)';
      if (new RegExp(`\\b${escaped}${boundaryEnd}`, 'i').test(titleLower)) {
        return true;
      }
    }
  }
  for (const { re, skillKeys } of SPECIALIST_TITLE_TOKENS) {
    if (re.test(title) && !skillKeys.some((k) => candidateSkillsLower.has(k))) {
      return true;
    }
  }
  return false;
}

const INTERN_TITLE_RE = /\b(?:intern|internship|co-?op|trainee|summer\s+analyst|winter\s+intern)\b/i;
const STAFF_PLUS_TITLE_RE =
  /\b(?:staff|principal|distinguished|director|vp|vice\s+president|head\s+of|engineering\s+manager|tech(?:nical)?\s+lead|product\s+engineering\s+lead|engineering\s+lead|cto|chief\s+architect)\b/i;

export function getSeniorityMismatchKind(
  title: string,
  candidateYoe: number | null,
): 'intern' | 'staff_plus' | null {
  if (candidateYoe === null) return null;
  if (candidateYoe >= 2 && INTERN_TITLE_RE.test(title)) {
    return 'intern';
  }
  if (candidateYoe <= 4 && STAFF_PLUS_TITLE_RE.test(title)) {
    return 'staff_plus';
  }
  return null;
}

export function scoreJobAgainstResume(job: RealJob, candidate: CandidateResume, precomputedSkills?: string[]): JobMatchResult {
  const jobSkills = precomputedSkills ?? job.skills ?? extractSkillsFromText(`${job.title} ${job.text}`);
  const candSet = new Set(candidate.skills.map((s) => s.toLowerCase()));

  const matchedSkills = jobSkills.filter((s) => candSet.has(s.toLowerCase()));
  const missingSkills = jobSkills.filter((s) => !candSet.has(s.toLowerCase()));
  const unlistedStack = jobSkills.length === 0;
  const specialistMismatch = hasSpecialistTitleMismatch(job.title, candSet, missingSkills);
  const seniorityMismatch = getSeniorityMismatchKind(job.title, candidate.yearsOfExperience);

  const titleMatched = !specialistMismatch && candidate.roles.some((r) => jobMatchesRoleTitle(job, r));
  const roleMatched = titleMatched || (!specialistMismatch && candidate.roles.some((r) => jobMatchesRole(job, r)));

  // Differentiated deterministic score (clamped 8-98):
  // Skill overlap (up to 64 pts) + role fit (18 title / 12 desc) + stack depth (up to 12 pts) + directness (up to 6 pts) = 100 max
  const quickStackMode = isQuickStackProfile(candidate) && candidate.skills.length > 0 && candidate.skills.length <= 5;
  let score = 0;
  if (unlistedStack) {
    // Stack-agnostic posting: capped below Good fit (48) and displayed as "Unlisted stack · Role fit" (no numeric %)
    score = titleMatched ? 44 : roleMatched ? 38 : 24;
  } else {
    const coverage = matchedSkills.length / jobSkills.length;
    // In quick-stack mode, score against the breadth the user actually typed (capped by jobSkills)
    // so a 3-skill prompt isn't unfairly crushed by 8-skill job posts while missingSkills stays honest.
    const effectiveCoverage = quickStackMode
      ? matchedSkills.length / Math.min(jobSkills.length, Math.max(candidate.skills.length + 0.8, 3))
      : jobSkills.length <= 3
        ? matchedSkills.length / (jobSkills.length + 1.2)
        : coverage;
    const rawSkillPts = Math.round(Math.min(1, effectiveCoverage) * 64);
    const depthBonus = Math.min(12, Math.round(matchedSkills.length * 1.8));
    const rolePts = titleMatched ? 18 : roleMatched ? 12 : 0;
    const directnessPts =
      (job.contactEmail ? 3 : 0) +
      (job.salary ? 2 : 0) +
      (matchedSkills.length >= 3 && missingSkills.length === 0 ? 1 : 0);
    score = rawSkillPts + depthBonus + rolePts + directnessPts;
  }

  // Honest cap: if a job lists 3+ skills and user has 0 matches, keep score low
  if (jobSkills.length >= 3 && matchedSkills.length === 0) {
    score = Math.min(score, 26);
  }
  if (seniorityMismatch) {
    // Intern roles for >=2 YOE or Staff+/EM roles for <=4 YOE are explicit level stretches (never Good/Strong fit)
    score = Math.min(score, seniorityMismatch === 'intern' ? 40 : 45);
  }
  const canEarnStrong = !unlistedStack && !specialistMismatch && !seniorityMismatch && matchedSkills.length >= 2;
  if (!canEarnStrong && score >= 70) {
    score = specialistMismatch ? 68 : 69;
  }
  score = Math.max(8, Math.min(98, score));

  const tier: JobMatchResult['tier'] = unlistedStack || seniorityMismatch
    ? 'stretch'
    : score >= 70 && canEarnStrong
      ? 'strong'
      : score >= 48 && matchedSkills.length >= 1
        ? 'good'
        : 'stretch';

  const tierLabel: JobMatchResult['tierLabel'] =
    tier === 'strong' ? 'Strong fit' : tier === 'good' ? 'Good fit' : 'Stretch';

  // Plain-English honest reason line
  const parts: string[] = [];
  if (!unlistedStack) {
    if (missingSkills.length === 0) {
      parts.push(`All ${matchedSkills.length} listed skills matched`);
    } else if (matchedSkills.length === 0) {
      parts.push(`0 of ${jobSkills.length} listed skills matched (asks for ${missingSkills.slice(0, 3).join(', ')})`);
    } else {
      const gapPreview = missingSkills.slice(0, 2).join(', ');
      parts.push(
        `${matchedSkills.length} of ${jobSkills.length} skills matched (missing ${gapPreview}${missingSkills.length > 2 ? ` +${missingSkills.length - 2}` : ''})`,
      );
    }
  } else {
    parts.push(roleMatched ? 'Unlisted stack · Role fit' : 'Unlisted stack (no specific tools listed)');
  }

  if (seniorityMismatch === 'intern') parts.push('Level mismatch (intern role)');
  else if (seniorityMismatch === 'staff_plus') parts.push('Seniority stretch (Staff/Lead)');
  if (job.remote) parts.push('Remote');
  if (job.contactEmail) parts.push('Listed hiring email');
  else if (job.ycBacked) parts.push('YC-backed');

  return {
    job,
    score,
    tier,
    tierLabel,
    unlistedStack,
    jobSkills,
    matchedSkills,
    missingSkills,
    roleMatched,
    reasonLine: parts.join(' · '),
  };
}

export function generateRealityCheck(candidate: CandidateResume, jobs: RealJob[]): RealityCheckReport {
  // Reuse build-time extracted skills when available so ~1,000 jobs score in <4ms
  const matches = jobs
    .map((job) =>
      scoreJobAgainstResume(
        job,
        candidate,
        job.skills ?? extractSkillsFromText(`${job.title} ${job.text}`),
      ),
    )
    .sort(compareJobMatches);

  const strongFitCount = matches.filter((m) => m.tier === 'strong').length;
  const goodFitCount = matches.filter((m) => m.tier === 'good').length;
  const viableMatches = matches.filter((m) => m.tier === 'strong' || m.tier === 'good');
  const remoteFitCount = viableMatches.filter((m) => m.job.remote).length;
  const directEmailFitCount = viableMatches.filter((m) => Boolean(m.job.contactEmail)).length;

  // Relevant pool for computing missing-skill demand:
  // jobs matching the candidate's target roles OR already having >=1 skill overlap
  const relevantPool = matches.filter((m) => m.roleMatched || m.matchedSkills.length >= 1);
  const poolSize = Math.max(1, relevantPool.length);

  const missingFreq = new Map<string, number>();
  const unlocksMap = new Map<string, number>();

  for (const m of relevantPool) {
    for (const sk of m.missingSkills) {
      missingFreq.set(sk, (missingFreq.get(sk) ?? 0) + 1);
      // Would adding this single skill promote a stretch/good match upward?
      if (m.tier !== 'strong' && m.jobSkills.length > 0) {
        const nextMatched = m.matchedSkills.length + 1;
        const nextCoverage =
          m.jobSkills.length <= 2
            ? nextMatched / (m.jobSkills.length + 1.5)
            : nextMatched / m.jobSkills.length;
        const projected =
          Math.round(nextCoverage * 64) +
          Math.min(12, Math.round(nextMatched * 1.8)) +
          (m.roleMatched ? 18 : 0);
        if (
          (m.tier === 'stretch' && projected >= 48) ||
          (m.tier === 'good' && projected >= 70 && nextMatched >= 2)
        ) {
          unlocksMap.set(sk, (unlocksMap.get(sk) ?? 0) + 1);
        }
      }
    }
  }

  const topMissingSkills: MissingSkillStat[] = [...missingFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([skill, demandCount]) => ({
      skill,
      demandCount,
      demandPct: Math.round((demandCount / poolSize) * 100),
      unlocksCount: unlocksMap.get(skill) ?? 0,
    }));

  // Roles You Actually Fit (with real evidence from resume)
  const topRoles: RoleFitEvidence[] = candidate.roles.slice(0, 3).map((role) => {
    const hints = new Set((ROLE_SKILL_HINTS[role] ?? []).map((s) => s.toLowerCase()));
    const evidenceSkills = candidate.skills.filter((s) => hints.has(s.toLowerCase())).slice(0, 5);
    const matchingJobsCount = viableMatches.filter((m) => jobMatchesRole(m.job, role)).length;
    const note =
      evidenceSkills.length >= 3
        ? `Backed by ${evidenceSkills.slice(0, 4).join(', ')} on your resume.`
        : evidenceSkills.length > 0
          ? `Partial stack match (${evidenceSkills.join(', ')}). Adding adjacent tools will widen this pool.`
          : `Role title appears in your resume, though few matching stack keywords were detected.`;
    return {
      role,
      matchingJobsCount,
      evidenceSkills: evidenceSkills.length > 0 ? evidenceSkills : candidate.skills.slice(0, 3),
      note,
    };
  });

  // 4-point honest Resume Signal Audit (skipped with honest guidance in Quick-Stack Explorer mode)
  const quickStack = isQuickStackProfile(candidate);
  const hasMetrics = candidate.metricSnippets.length >= 2;
  const hasProofLink = Boolean(candidate.githubUrl) || /https?:\/\/[^\s]+/i.test(candidate.rawText);
  const hasStackDepth = candidate.skills.length >= 6;
  const hasCleanLength = candidate.wordCount >= 140 && candidate.wordCount <= 950;

  const signalAudit: SignalCheckItem[] = quickStack
    ? [
        {
          label: 'Quantified impact',
          passed: false,
          detail: 'Requires a full CV — drop your PDF or TXT resume to audit shipped latency, scale, or revenue metrics.',
        },
        {
          label: 'Public proof of work',
          passed: hasProofLink,
          detail: hasProofLink
            ? 'Detected a link in your prompt. Upload a full CV to tie it to your top shipped projects.'
            : 'Requires a full CV — upload your PDF/TXT resume to check for GitHub or live project links.',
        },
        {
          label: 'Stack clarity',
          passed: candidate.skills.length >= 3,
          detail: `Exploring with ${candidate.skills.length} typed skill${candidate.skills.length === 1 ? '' : 's'}. Upload a full CV to extract your complete backend, infra, and database footprint.`,
        },
        {
          label: 'Scannable length',
          passed: false,
          detail: 'Not scored on a 1-line stack prompt. Upload your full resume to check founder 15-second scan length.',
        },
      ]
    : [
        {
          label: 'Quantified impact',
          passed: hasMetrics,
          detail: hasMetrics
            ? `Found ${candidate.metricSnippets.length} concrete metric lines (e.g. "${candidate.metricSnippets[0].slice(0, 72)}…").`
            : 'Found fewer than 2 measurable outcomes. Startups skim for latency, revenue, or scale numbers — not duty lists.',
        },
        {
          label: 'Public proof of work',
          passed: hasProofLink,
          detail: candidate.githubUrl
            ? `Linked ${candidate.githubUrl.replace(/^https?:\/\//, '')}. Founders click code links before reading bullet 4.`
            : hasProofLink
              ? 'Detected a URL in your resume. Make sure it points directly to live work or code.'
              : 'No GitHub or live project URL found. In 2026 startup hiring, no link means instant skepticism.',
        },
        {
          label: 'Stack clarity',
          passed: hasStackDepth,
          detail: hasStackDepth
            ? `${candidate.skills.length} recognized engineering tools extracted cleanly from your text.`
            : `Only ${candidate.skills.length} concrete tools detected. Name the exact DB, cloud, and runtime you shipped with.`,
        },
        {
          label: 'Scannable length',
          passed: hasCleanLength,
          detail: hasCleanLength
            ? `${candidate.wordCount} words — comfortably within a founder's 15-second first pass.`
            : candidate.wordCount < 140
              ? `${candidate.wordCount} words is thin; add specific projects and metrics.`
              : `${candidate.wordCount} words is dense — tighten to ~450–700 words so your best proof doesn't get buried.`,
        },
      ];

  // One Concrete Next Step
  const topGap = topMissingSkills[0];
  let nextStepTitle: string;
  let nextStepBody: string;

  if (quickStack) {
    nextStepTitle = 'Upload your full CV to unlock proof-backed pitches and a full readiness audit.';
    nextStepBody = topGap
      ? `Stack Explorer matches live roles using the ${candidate.skills.length} skills you typed (${candidate.skills.join(', ')}). Drop your PDF/TXT resume locally (0 KB uploaded) to pull your full stack, audit bullets, and anchor cold pitches in real metrics — ${topGap.skill} also appears in ${topGap.demandPct}% of matching roles.`
      : `Stack Explorer matches live roles using the ${candidate.skills.length} skills you typed. Drop your PDF/TXT resume locally (0 KB uploaded) to surface full stack depth and fact-locked cold pitch openers.`;
  } else if (!hasMetrics && candidate.skills.length >= 4) {
    nextStepTitle = 'Rewrite your top 3 bullets with real numbers before applying anywhere.';
    nextStepBody = topGap
      ? `Your stack (${candidate.skills.slice(0, 3).join(', ')}) already matches ${viableMatches.length} live posts, but without quantified outcomes founders lump your CV with AI spam. After that, adding ${topGap.skill} (asked for in ${topGap.demandPct}% of matching roles) is your highest-leverage gap.`
      : `Your stack matches ${viableMatches.length} live posts, but without latency, user, or revenue numbers your resume reads like a template. Add 2 real metrics first.`;
  } else if (topGap) {
    nextStepTitle = `Close your #1 gap: ${topGap.skill} (${topGap.demandPct}% of matching roles ask for it).`;
    nextStepBody =
      ACTIONABLE_PROJECT_IDEAS[topGap.skill] ??
      `Build and ship one verifiable project using ${topGap.skill} and link it at the top of your resume — it appears in ${topGap.demandCount} of ${poolSize} relevant postings right now.`;
  } else if (!hasProofLink) {
    nextStepTitle = 'Put one live GitHub repo or shipped URL right under your name.';
    nextStepBody =
      'Startup founders on Hacker News explicitly skip resumes without verifiable code. Pin your best repo with a crisp README and architecture diagram.';
  } else {
    nextStepTitle = `Skip job boards — pitch the ${Math.max(1, directEmailFitCount)} matching teams with listed hiring emails first.`;
    nextStepBody =
      'Your stack and proof signals are already sharp. Send 5 short, post-specific notes referencing the exact problem the founder wrote about — not a generic cover letter.';
  }

  // Editorial Verdict Headline & Share One-Liner (honest, crisp, mildly sharp)
  const primaryRole = candidate.roles[0] ?? 'Software Engineer';
  const fitTotal = strongFitCount + goodFitCount;
  let verdictHeadline: string;
  let verdictSubline: string;
  let shareOneLiner: string;

  if (candidate.skills.length === 0) {
    verdictHeadline = 'Too vague to score yet.';
    verdictSubline =
      'We could not detect specific engineering tools in this text. Add concrete languages, frameworks, and databases to see where you stand.';
    shareOneLiner = 'My resume had zero detectable stack keywords. Time for an honest rewrite.';
  } else if (quickStack) {
    verdictHeadline =
      fitTotal > 0
        ? `Stack Explorer: ${fitTotal} matching ${primaryRole} ${fitTotal === 1 ? 'role' : 'roles'} right now.`
        : `No close matches for that quick stack yet — add adjacent tools or upload your CV.`;
    verdictSubline =
      fitTotal > 0
        ? `Matched against ${jobs.length} live roles using ${candidate.skills.join(', ')}${candidate.yearsOfExperience !== null ? ` (~${candidate.yearsOfExperience} yrs exp)` : ''}. Upload your full PDF/TXT resume for full stack depth, bullet checks, and proof-backed cold pitches.`
        : `Scanned ${jobs.length} live roles for ${candidate.skills.join(', ')}. Adding your runtime, database, or cloud tool — or uploading your full CV — will surface wider matches.`;
    shareOneLiner = `Explored ${jobs.length} live startup roles with ${candidate.skills.join(', ')}: ${fitTotal} matching ${primaryRole} ${fitTotal === 1 ? 'role' : 'roles'} live right now.`;
  } else if (strongFitCount >= 20) {
    verdictHeadline = `High-demand ${primaryRole} stack.`;
    verdictSubline = topGap
      ? `You strongly match ${strongFitCount} live startup roles today (${goodFitCount} more solid fits). ${topGap.skill} is the one gap showing up in ${topGap.demandPct}% of relevant openings.`
      : `You strongly match ${strongFitCount} live startup roles today, including ${directEmailFitCount} teams with listed hiring emails.`;
    shareOneLiner = topGap
      ? `${strongFitCount} strong fits out of ${jobs.length} live startup roles — and ${topGap.skill} is the #1 skill separating me from ${topGap.demandCount} more.`
      : `${strongFitCount} strong fits out of ${jobs.length} live startup roles right now. No fluff, just real stack overlap.`;
  } else if (fitTotal >= 12) {
    verdictHeadline = topGap
      ? `Solid ${primaryRole} core — ${topGap.skill} is holding back your ceiling.`
      : `Solid ${primaryRole} core with clear traction.`;
    verdictSubline = topGap
      ? `You fit ${fitTotal} real roles today (${strongFitCount} strong), while ${topGap.demandPct}% of matching teams also expect ${topGap.skill}.`
      : `You fit ${fitTotal} live roles out of ${jobs.length}, with ${remoteFitCount} open to remote work.`;
    shareOneLiner = topGap
      ? `Checked my resume against ${jobs.length} live startup roles: ${fitTotal} solid matches, and ${topGap.skill} (${topGap.demandPct}% demand) is my #1 missing skill.`
      : `Checked my resume against ${jobs.length} live startup roles: ${fitTotal} real fits, ${remoteFitCount} remote.`;
  } else {
    verdictHeadline = topGap
      ? `Niche stack right now — adding ${topGap.skill} opens up the board.`
      : 'Thin match against today’s startup stack.';
    verdictSubline = topGap
      ? `Only ${fitTotal} of ${jobs.length} live roles match your current resume well. ${topGap.skill} (${topGap.demandPct}%) and ${topMissingSkills[1]?.skill ?? 'cloud deployment'} show up most often in roles near your profile.`
      : `Only ${fitTotal} of ${jobs.length} live roles match your current resume. Add specific production tools and shipped projects.`;
    shareOneLiner = topGap
      ? `Brutally honest resume reality check: ${fitTotal}/${jobs.length} live startup matches today. Missing ${topGap.skill} costs me ${topGap.demandPct}% of relevant roles.`
      : `Brutally honest resume reality check: ${fitTotal}/${jobs.length} live startup matches today. Now I know exactly what to build next.`;
  }

  // Deterministic issue number based on current date (e.g., "NO. 2026-1208")
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const editionNumber = `NO. ${now.getFullYear()}-${mm}${dd}`;

  return {
    editionNumber,
    verdictHeadline,
    verdictSubline,
    shareOneLiner,
    totalJobsScanned: jobs.length,
    relevantPoolCount: relevantPool.length,
    strongFitCount,
    goodFitCount,
    remoteFitCount,
    directEmailFitCount,
    topRoles,
    topMissingSkills,
    nextStepTitle,
    nextStepBody,
    signalAudit,
    matches,
  };
}

export interface SampleResumePreset {
  id: string;
  label: string;
  subtitle: string;
  text: string;
}

export const SAMPLE_RESUMES: SampleResumePreset[] = [
  {
    id: 'fullstack-3y',
    label: 'Full-Stack Dev · 3 yrs',
    subtitle: 'React, TypeScript, Node.js, Postgres — missing cloud/infra',
    text: `Rohan Kulkarni
Bengaluru, India · Remote · rohan@example.dev · github.com/rohankulkarni

Full-Stack Software Engineer with 3 years of experience shipping B2B web products.

EXPERIENCE
Senior Frontend / Full-Stack Engineer — FinLedger (2024 – 2026)
- Built the real-time invoice reconciliation workspace in React, TypeScript, and Tailwind CSS used by 14,000 SMB finance teams.
- Reduced p95 dashboard load latency by 58% by refactoring PostgreSQL queries and adding Redis caching.
- Owned Node.js REST APIs and Stripe billing webhooks processing $4.2M monthly volume with 99.95% uptime.

Software Engineer — CartPulse (2023 – 2024)
- Shipped Next.js storefront builder and GraphQL checkout layer, improving mobile conversion by 19%.

SKILLS
TypeScript, JavaScript, React, Next.js, Node.js, PostgreSQL, Redis, Tailwind CSS, GraphQL, Git, SQL`,
  },
  {
    id: 'backend-ai-4y',
    label: 'Backend & AI · 4 yrs',
    subtitle: 'Python, FastAPI, LLM evals, Postgres, Docker, AWS',
    text: `Ananya Nair
Pune, India · Open to Remote · ananya.nair@example.dev · github.com/ananyanair

Backend & AI Engineer with 4.5 years of experience building production data and LLM systems.

EXPERIENCE
Founding AI & Backend Engineer — DocFlow Labs (2024 – 2026)
- Architected multi-step LLM document extraction pipeline in Python and FastAPI processing 85,000 contracts/month with 94% precision on custom eval suites.
- Containerized inference workers with Docker on AWS ECS and PostgreSQL (pgvector), cutting per-document compute cost by 41%.
- Built TypeScript internal review console for legal analysts to inspect citations and confidence flags.

Backend Engineer — FleetGrid (2022 – 2024)
- Designed Go and Kafka telemetry ingestion pipeline handling 35k events/sec across 120k connected vehicles.

SKILLS
Python, FastAPI, LLM / AI, PyTorch, Go, TypeScript, PostgreSQL, Redis, Kafka, Docker, AWS, Linux, CI/CD`,
  },
  {
    id: 'early-career',
    label: 'Early-Career SWE · 1 yr',
    subtitle: 'JavaScript, React, Python — needs metrics & production depth',
    text: `Kabir Sharma
Hyderabad, India · kabir.sharma@example.dev

Software Developer with 1 year of experience building web applications.

EXPERIENCE
Junior Software Developer — WebCraft Studio (2025 – 2026)
- Worked on client web applications using JavaScript, React, and Express.
- Helped maintain MySQL databases and fixed frontend UI bugs across multiple sprints.
- Collaborated with designers to implement responsive layouts in HTML and CSS.

PROJECTS
TaskBoard App — Built a personal task tracker with React, Node.js, and MongoDB.
Weather CLI — Small Python script fetching forecast APIs.

SKILLS
JavaScript, React, Node.js, Python, MySQL, MongoDB, Git`,
  },
];
