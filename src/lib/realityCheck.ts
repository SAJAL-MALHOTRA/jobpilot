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

function jobMatchesRole(job: RealJob, role: string): boolean {
  const combined = `${job.title} ${job.text.slice(0, 600)}`;
  const def = ROLE_OPTIONS.find((r) => r.role === role);
  if (def && def.re.test(combined)) return true;
  if (role === 'Software Engineer') return /engineer|developer|swe|sde|founding/i.test(job.title);
  return false;
}

function jobMatchesRoleTitle(job: RealJob, role: string): boolean {
  const def = ROLE_OPTIONS.find((r) => r.role === role);
  if (def && def.re.test(job.title)) return true;
  if (role === 'Software Engineer') return /engineer|developer|swe|sde|founding/i.test(job.title);
  return false;
}

export function scoreJobAgainstResume(job: RealJob, candidate: CandidateResume, precomputedSkills?: string[]): JobMatchResult {
  const jobSkills = precomputedSkills ?? job.skills ?? extractSkillsFromText(`${job.title} ${job.text}`);
  const candSet = new Set(candidate.skills.map((s) => s.toLowerCase()));

  const matchedSkills = jobSkills.filter((s) => candSet.has(s.toLowerCase()));
  const missingSkills = jobSkills.filter((s) => !candSet.has(s.toLowerCase()));

  const titleMatched = candidate.roles.some((r) => jobMatchesRoleTitle(job, r));
  const roleMatched = titleMatched || candidate.roles.some((r) => jobMatchesRole(job, r));

  // Differentiated deterministic score (clamped 8-98):
  // Skill overlap (up to 64 pts) + role fit (16 title / 11 desc) + stack depth (up to 12 pts) + directness (up to 6 pts)
  let score = 0;
  if (jobSkills.length === 0) {
    // Generalist / stack-agnostic posting (some founders write "we care about judgment, not stack")
    score = titleMatched ? 66 : roleMatched ? 58 : 38;
  } else {
    const coverage = matchedSkills.length / jobSkills.length;
    const rawSkillPts = Math.round(coverage * 64);
    const depthBonus = Math.min(12, Math.round(matchedSkills.length * 1.8));
    const rolePts = titleMatched ? 16 : roleMatched ? 11 : 0;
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
  score = Math.max(8, Math.min(98, score));

  const tier: JobMatchResult['tier'] =
    score >= 70 && (matchedSkills.length >= 2 || jobSkills.length <= 2)
      ? 'strong'
      : score >= 48 && matchedSkills.length >= 1
        ? 'good'
        : 'stretch';

  const tierLabel: JobMatchResult['tierLabel'] =
    tier === 'strong' ? 'Strong fit' : tier === 'good' ? 'Good fit' : 'Stretch';

  // Plain-English honest reason line
  const parts: string[] = [];
  if (jobSkills.length > 0) {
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
    parts.push('Stack-agnostic post (no specific tools listed)');
  }

  if (job.remote) parts.push('Remote');
  if (job.contactEmail) parts.push('Direct email in post');
  else if (job.ycBacked) parts.push('YC-backed');

  return {
    job,
    score,
    tier,
    tierLabel,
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
    .sort((a, b) => b.score - a.score || b.matchedSkills.length - a.matchedSkills.length);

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
        const nextCoverage = (m.matchedSkills.length + 1) / m.jobSkills.length;
        const projected = Math.round(nextCoverage * 72) + Math.min(8, (m.matchedSkills.length + 1) * 2) + (m.roleMatched ? 18 : 0);
        if ((m.tier === 'stretch' && projected >= 48) || (m.tier === 'good' && projected >= 70)) {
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

  // 4-point honest Resume Signal Audit
  const hasMetrics = candidate.metricSnippets.length >= 2;
  const hasProofLink = Boolean(candidate.githubUrl) || /https?:\/\/[^\s]+/i.test(candidate.rawText);
  const hasStackDepth = candidate.skills.length >= 6;
  const hasCleanLength = candidate.wordCount >= 140 && candidate.wordCount <= 950;

  const signalAudit: SignalCheckItem[] = [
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

  if (!hasMetrics && candidate.skills.length >= 4) {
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
    nextStepTitle = `Skip job boards — pitch the ${Math.max(1, directEmailFitCount)} matching teams with direct emails first.`;
    nextStepBody =
      'Your stack and proof signals are already sharp. Send 5 short, post-specific notes referencing the exact problem the founder wrote about — not a generic cover letter.';
  }

  // Editorial Verdict Headline & Share One-Liner (honest, crisp, mildly sharp)
  const primaryRole = candidate.roles[0] ?? 'Software Engineer';
  let verdictHeadline: string;
  let verdictSubline: string;
  let shareOneLiner: string;

  if (candidate.skills.length === 0) {
    verdictHeadline = 'Too vague to score yet.';
    verdictSubline =
      'We could not detect specific engineering tools in this text. Add concrete languages, frameworks, and databases to see where you stand.';
    shareOneLiner = 'My resume had zero detectable stack keywords. Time for an honest rewrite.';
  } else if (strongFitCount >= 20) {
    verdictHeadline = `High-demand ${primaryRole} stack.`;
    verdictSubline = topGap
      ? `You strongly match ${strongFitCount} live startup roles today (${goodFitCount} more solid fits). ${topGap.skill} is the one gap showing up in ${topGap.demandPct}% of relevant openings.`
      : `You strongly match ${strongFitCount} live startup roles today, including ${directEmailFitCount} teams with direct founder or hiring emails.`;
    shareOneLiner = topGap
      ? `${strongFitCount} strong fits out of ${jobs.length} live startup roles — and ${topGap.skill} is the #1 skill separating me from ${topGap.demandCount} more.`
      : `${strongFitCount} strong fits out of ${jobs.length} live startup roles right now. No fluff, just real stack overlap.`;
  } else if (strongFitCount + goodFitCount >= 12) {
    verdictHeadline = topGap
      ? `Solid ${primaryRole} core — ${topGap.skill} is holding back your ceiling.`
      : `Solid ${primaryRole} core with clear traction.`;
    verdictSubline = topGap
      ? `You fit ${strongFitCount + goodFitCount} real roles today (${strongFitCount} strong), while ${topGap.demandPct}% of matching teams also expect ${topGap.skill}.`
      : `You fit ${strongFitCount + goodFitCount} live roles out of ${jobs.length}, with ${remoteFitCount} open to remote work.`;
    shareOneLiner = topGap
      ? `Checked my resume against ${jobs.length} live startup roles: ${strongFitCount + goodFitCount} solid matches, and ${topGap.skill} (${topGap.demandPct}% demand) is my #1 missing skill.`
      : `Checked my resume against ${jobs.length} live startup roles: ${strongFitCount + goodFitCount} real fits, ${remoteFitCount} remote.`;
  } else {
    verdictHeadline = topGap
      ? `Niche stack right now — adding ${topGap.skill} opens up the board.`
      : 'Thin match against today’s startup stack.';
    verdictSubline = topGap
      ? `Only ${strongFitCount + goodFitCount} of ${jobs.length} live roles match your current resume well. ${topGap.skill} (${topGap.demandPct}%) and ${topMissingSkills[1]?.skill ?? 'cloud deployment'} show up most often in roles near your profile.`
      : `Only ${strongFitCount + goodFitCount} of ${jobs.length} live roles match your current resume. Add specific production tools and shipped projects.`;
    shareOneLiner = topGap
      ? `Brutally honest resume reality check: ${strongFitCount + goodFitCount}/${jobs.length} live startup matches today. Missing ${topGap.skill} costs me ${topGap.demandPct}% of relevant roles.`
      : `Brutally honest resume reality check: ${strongFitCount + goodFitCount}/${jobs.length} live startup matches today. Now I know exactly what to build next.`;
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
