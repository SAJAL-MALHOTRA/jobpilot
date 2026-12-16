// Deterministic Skill, Role, Experience & Proof-Signal Extractor.
// Shared across both user resumes and live Hacker News "Who is hiring?" job posts
// so skill matching uses one consistent canonical vocabulary.

import type { CandidateResume } from '../types';

export const SKILL_DICTIONARY: Record<string, RegExp> = {
  Python: /\bpython\b/i,
  TypeScript: /\btypescript\b/i,
  JavaScript: /\bjavascript\b|\bes6\b|\becmascript\b/i,
  Go: /\bgolang\b|\bgo\b(?=\s*[,/&+)]|\s+(?:developer|engineer|backend|services|lang|programming))/i,
  Rust: /\brust\b/i,
  Java: /\bjava\b(?!\s*script)/i,
  'C++': /\bc\+\+/i,
  'C#': /\bc#|\b\.net\b/i,
  Ruby: /\bruby\b|\brails\b/i,
  Kotlin: /\bkotlin\b/i,
  Swift: /\bswift\b/i,
  PHP: /\bphp\b|\blaravel\b/i,
  SQL: /\bsql\b/i,

  React: /\breact(?:\.?js)?\b(?!\s*native)/i,
  'React Native': /react\s*native/i,
  'Next.js': /\bnext\.?js\b/i,
  Vue: /\bvue(?:\.?js)?\b/i,
  Angular: /\bangular\b/i,
  Svelte: /\bsvelte\b/i,
  'Tailwind CSS': /\btailwind\b/i,
  Flutter: /\bflutter\b/i,

  'Node.js': /\bnode(?:\.?js)?\b/i,
  FastAPI: /\bfastapi\b/i,
  Django: /\bdjango\b/i,
  Flask: /\bflask\b/i,
  'Spring Boot': /\bspring\s*boot\b|\bspring\b(?=\s+(?:framework|java|cloud))/i,
  GraphQL: /\bgraphql\b/i,
  gRPC: /\bgrpc\b/i,

  PostgreSQL: /\bpostgres(?:ql)?\b/i,
  MySQL: /\bmysql\b/i,
  MongoDB: /\bmongo(?:db)?\b/i,
  Redis: /\bredis\b/i,
  ClickHouse: /\bclickhouse\b/i,
  Kafka: /\bkafka\b/i,
  Elasticsearch: /\belasticsearch\b/i,

  AWS: /\baws\b|amazon web services/i,
  GCP: /\bgcp\b|google cloud/i,
  Azure: /\bazure\b/i,
  Cloudflare: /\bcloudflare\b/i,
  Docker: /\bdocker\b/i,
  Kubernetes: /\bkubernetes\b|\bk8s\b/i,
  Terraform: /\bterraform\b/i,
  Linux: /\blinux\b/i,
  'CI/CD': /\bci\/cd\b|github actions/i,

  'LLM / AI': /\bllms?\b|large language model|\bgen\s?ai\b|generative ai|\bopenai\b|\banthropic\b|\bclaude\b|\bevals?\b|\brag\b|\bagentic\b|\bai agents?\b/i,
  PyTorch: /\bpytorch\b/i,
  TensorFlow: /\btensorflow\b/i,
  'Machine Learning': /\bmachine learning\b|\bdeep learning\b/i,
  Spark: /\b(?:apache\s+)?spark\b|\bpyspark\b/i,
  'Distributed Systems': /\bdistributed systems?\b/i,
  Playwright: /\bplaywright\b/i,
};

export const ALL_CANONICAL_SKILLS = Object.keys(SKILL_DICTIONARY);

export const ROLE_OPTIONS: { role: string; re: RegExp }[] = [
  { role: 'Full-Stack Engineer', re: /full[\s-]?stack|\bmern\b|\bmean\b/i },
  { role: 'Backend Engineer', re: /back[\s-]?end|server[\s-]side|platform engineer|systems engineer|api engineer/i },
  { role: 'Frontend Engineer', re: /front[\s-]?end|design engineer|ui engineer|react developer/i },
  { role: 'AI / ML Engineer', re: /\bai\s+(?:product\s+)?engineer|\bml\s+engineer|machine learning|llm|agentic|deep learning|pytorch/i },
  { role: 'Infrastructure / DevOps', re: /\bdevops\b|\bsre\b|site reliability|infrastructure engineer|cloud engineer|kubernetes|terraform/i },
  { role: 'Data Engineer', re: /data engineer|analytics engineer|data scientist|spark|etl pipeline|data warehouse/i },
  { role: 'Mobile Engineer', re: /mobile engineer|ios engineer|android engineer|react native|flutter|kotlin|swift/i },
  { role: 'Software Engineer', re: /software (?:engineer|developer)|\bsde\b|\bswe\b|founding engineer/i },
];

export const CITY_OPTIONS: [string, RegExp][] = [
  ['Bengaluru', /\bbengaluru\b|\bbangalore\b/i],
  ['Pune', /\bpune\b/i],
  ['Mumbai', /\bmumbai\b/i],
  ['Hyderabad', /\bhyderabad\b/i],
  ['Delhi NCR', /\bdelhi\b|\bgurugram\b|\bgurgaon\b|\bnoida\b/i],
  ['San Francisco', /\bsan francisco\b|\bbay area\b|\bsf\b/i],
  ['New York', /\bnew york\b|\bnyc\b/i],
  ['London', /\blondon\b/i],
  ['Berlin', /\bberlin\b/i],
];

export function extractSkillsFromText(raw: string): string[] {
  const normalized = raw.replace(/\s+/g, ' ');
  const found: string[] = [];
  for (const [name, re] of Object.entries(SKILL_DICTIONARY)) {
    if (re.test(normalized)) {
      found.push(name);
    }
  }
  return found;
}

// Extracts quantified achievement lines (e.g. "reduced p95 latency by 42%", "120k daily users")
export function extractMetricSnippets(raw: string): string[] {
  const lines = raw
    .split(/[\n•·]+/)
    .map((l) => l.replace(/^[\s\-*]+/, '').trim())
    .filter((l) => l.length >= 24 && l.length <= 220);

  const metricRe =
    /\b\d+(?:\.\d+)?\s?(?:%|x\b|ms\b|s\b|k\b|m\b|b\b|req\/s|rps|qps|users|customers|engineers|lpa|million|billion|thousand)|\$\d[\d,.]*[kmb]?|₹\d[\d,.]*/i;
  const actionRe =
    /\b(built|shipped|reduced|improved|cut|scaled|designed|architected|led|launched|migrated|automated|increased|saved|grew|handled|processed|deployed|owned)\b/i;

  const scored = lines
    .filter((l) => metricRe.test(l) && actionRe.test(l))
    .slice(0, 5);

  if (scored.length > 0) return scored;

  // Fallback: any line with a concrete metric number that isn't a phone number or date range
  return lines
    .filter((l) => /\b\d+(?:\.\d+)?\s?(?:%|x\b|ms\b|k\+?\b|m\+?\b)/i.test(l) && !/\b20\d{2}\s*[-–]\s*20\d{2}\b/.test(l))
    .slice(0, 3);
}

// Estimate YOE either from explicit statement ("4+ years experience" or quick-stack "3 yrs ...") or earliest work year (excluding education)
function detectYearsOfExperience(raw: string): number | null {
  const explicit = raw.match(
    /(\d{1,2}(?:\.\d)?)\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:professional\s+|industry\s+|work\s+|software\s+|engineering\s+)?experience\b/i,
  );
  if (explicit) return Math.min(35, parseFloat(explicit[1]));

  const shortExp = raw.match(
    /(?:^\s*|\b)(\d{1,2}(?:\.\d)?)\+?\s*(?:years?|yrs?)\s*(?:exp\b|yoe\b)/i,
  );
  if (shortExp) return Math.min(35, parseFloat(shortExp[1]));

  // Quick-stack prompt pattern: "3 yrs TypeScript, React, PostgreSQL"
  const leadingYrs = raw.match(/^\s*(\d{1,2}(?:\.\d)?)\+?\s*(?:years?|yrs?)\b(?:\s+|$)/i);
  if (leadingYrs && raw.length <= 280) {
    return Math.min(35, parseFloat(leadingYrs[1]));
  }

  const currentYear = new Date().getFullYear();

  // Exclude Education / Academic sections and degree lines so graduation years don't inflate YOE
  const lines = raw.split('\n');
  const workLines: string[] = [];
  let inEducation = false;
  const eduStartRe = /^\s*(?:education|academic(?:s|\s+background)?|qualifications?)\s*:?\s*$/i;
  const otherSectionRe = /^\s*(?:experience|work\s+history|employment|projects?|skills?|technical\s+skills?|summary|publications?|awards?)\b/i;
  const degreeLineRe = /\b(b\.?tech|b\.?e\.?|b\.?s\.?c?|m\.?tech|m\.?s\.?c?|mba|ph\.?d|bachelor|master|university|college|institute\s+of|iit\b|nit\b|iiit\b|graduated|cgpa|gpa)\b/i;

  for (const line of lines) {
    const trimmed = line.trim();
    if (eduStartRe.test(trimmed)) {
      inEducation = true;
      continue;
    }
    if (inEducation && otherSectionRe.test(trimmed) && trimmed.length < 48) {
      inEducation = false;
    }
    if (inEducation) continue;
    // If a degree line is interleaved with work experience on the same row, strip only the degree clause rather than dropping the whole row
    if (degreeLineRe.test(trimmed)) {
      const cleanedLine = trimmed.replace(/[^|•;]*(?:b\.?tech|b\.?e\.?|b\.?s\.?c?|m\.?tech|m\.?s\.?c?|mba|ph\.?d|bachelor|master|university|college|institute\s+of|iit\b|nit\b|iiit\b|graduated)[^|•;]*\(?20\d{2}\s*[-–]\s*20\d{2}\)?/gi, '');
      if (cleanedLine.trim() && cleanedLine.trim() !== trimmed) {
        workLines.push(cleanedLine);
      }
      continue;
    }
    workLines.push(line);
  }

  const workText = workLines.join('\n');
  const years = [...workText.matchAll(/\b(199\d|20[0-3]\d)\b/g)]
    .map((m) => Number(m[1]))
    .filter((yr) => yr >= 1995 && yr <= currentYear);

  if (years.length >= 2) {
    const earliest = Math.min(...years);
    const span = currentYear - earliest;
    if (span >= 1 && span <= 25) return span;
  }
  return null;
}

export function buildCandidateResume(raw: string, sourceLabel: string): CandidateResume {
  const cleaned = raw.trim();
  const flat = cleaned.replace(/\s+/g, ' ');

  const skills = extractSkillsFromText(flat);

  const roles = ROLE_OPTIONS.filter((r) => r.re.test(flat)).map((r) => r.role);
  const has = (s: string) => skills.includes(s);
  if (!roles.includes('Full-Stack Engineer') && (has('React') || has('Next.js') || has('Vue')) && (has('Node.js') || has('Python') || has('Go') || has('PostgreSQL'))) {
    roles.unshift('Full-Stack Engineer');
  }
  if (!roles.includes('AI / ML Engineer') && (has('LLM / AI') || has('PyTorch') || has('Machine Learning'))) {
    roles.push('AI / ML Engineer');
  }
  if (!roles.includes('Backend Engineer') && (has('Go') || has('Rust') || has('FastAPI') || has('Kafka') || has('PostgreSQL'))) {
    roles.push('Backend Engineer');
  }
  if (roles.length === 0) {
    roles.push('Software Engineer');
  }

  const locations = CITY_OPTIONS.filter(([, re]) => re.test(flat)).map(([c]) => c);
  if (/\bremote\b/i.test(flat)) locations.push('Remote');

  const emailMatch = flat.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const githubMatch = flat.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[a-zA-Z0-9_-]+/i);

  const firstLines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  let name = 'Candidate';
  const isQuickStackPrompt = /chat\s+prompt|quick\s+stack/i.test(sourceLabel);
  const nonNameTokenRe =
    /\b(?:resume|curriculum|vitae|engineer|developer|swe|sde|architect|intern|stack|backend|frontend|fullstack|full-stack|years?|yrs?|exp|yoe|remote|bengaluru|bangalore|india|skills?|experience|summary|profile)\b/i;

  if (!isQuickStackPrompt && firstLines.length > 0) {
    const candidateLine = firstLines[0];
    const lineWords = candidateLine.split(/\s+/).filter(Boolean);
    if (
      candidateLine.length >= 3 &&
      candidateLine.length <= 42 &&
      lineWords.length >= 1 &&
      lineWords.length <= 4 &&
      !candidateLine.includes('@') &&
      !candidateLine.includes('http') &&
      !/[\d/,|:]/.test(candidateLine) &&
      !nonNameTokenRe.test(candidateLine) &&
      extractSkillsFromText(candidateLine).length === 0
    ) {
      const cleanedName = candidateLine.replace(/[^\p{L}\p{M}.\-\s]/gu, '').trim();
      if (cleanedName.length >= 2) name = cleanedName;
    }
  }

  return {
    sourceLabel,
    rawText: cleaned,
    name,
    email: emailMatch ? emailMatch[0] : null,
    skills: [...new Set(skills)],
    roles: [...new Set(roles)].slice(0, 4),
    locations: [...new Set(locations)],
    yearsOfExperience: detectYearsOfExperience(cleaned),
    githubUrl: githubMatch ? (githubMatch[0].startsWith('http') ? githubMatch[0] : `https://${githubMatch[0]}`) : null,
    metricSnippets: extractMetricSnippets(cleaned),
    wordCount: flat.split(' ').filter(Boolean).length,
    parsedAt: new Date().toISOString(),
  };
}
