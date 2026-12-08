// Canonical engineering skill dictionary for build-time extraction.
// Mirrors src/lib/resumeDetector.ts so job skills and resume skills match 1:1.

export const SKILL_PATTERNS = [
  ['Python', /\bpython\b/i],
  ['TypeScript', /\btypescript\b/i],
  ['JavaScript', /\bjavascript\b|\bes6\b|\becmascript\b/i],
  ['Go', /\bgolang\b|\bgo\b(?=\s*[,/&+)]|\s+(?:developer|engineer|backend|services|lang|programming))/i],
  ['Rust', /\brust\b/i],
  ['Java', /\bjava\b(?!\s*script)/i],
  ['C++', /\bc\+\+/i],
  ['C#', /\bc#|\b\.net\b/i],
  ['Ruby', /\bruby\b|\brails\b/i],
  ['Kotlin', /\bkotlin\b/i],
  ['Swift', /\bswift\b/i],
  ['PHP', /\bphp\b|\blaravel\b/i],
  ['SQL', /\bsql\b/i],
  ['React', /\breact(?:\.?js)?\b(?!\s*native)/i],
  ['React Native', /react\s*native/i],
  ['Next.js', /\bnext\.?js\b/i],
  ['Vue', /\bvue(?:\.?js)?\b/i],
  ['Angular', /\bangular\b/i],
  ['Svelte', /\bsvelte\b/i],
  ['Tailwind CSS', /\btailwind\b/i],
  ['Flutter', /\bflutter\b/i],
  ['Node.js', /\bnode(?:\.?js)?\b/i],
  ['FastAPI', /\bfastapi\b/i],
  ['Django', /\bdjango\b/i],
  ['Flask', /\bflask\b/i],
  ['Spring Boot', /\bspring\s*boot\b|\bspring\b(?=\s+(?:framework|java|cloud))/i],
  ['GraphQL', /\bgraphql\b/i],
  ['gRPC', /\bgrpc\b/i],
  ['PostgreSQL', /\bpostgres(?:ql)?\b/i],
  ['MySQL', /\bmysql\b/i],
  ['MongoDB', /\bmongo(?:db)?\b/i],
  ['Redis', /\bredis\b/i],
  ['ClickHouse', /\bclickhouse\b/i],
  ['Kafka', /\bkafka\b/i],
  ['Elasticsearch', /\belasticsearch\b/i],
  ['AWS', /\baws\b|amazon web services/i],
  ['GCP', /\bgcp\b|google cloud/i],
  ['Azure', /\bazure\b/i],
  ['Cloudflare', /\bcloudflare\b/i],
  ['Docker', /\bdocker\b/i],
  ['Kubernetes', /\bkubernetes\b|\bk8s\b/i],
  ['Terraform', /\bterraform\b/i],
  ['Linux', /\blinux\b/i],
  ['CI/CD', /\bci\/cd\b|github actions/i],
  ['LLM / AI', /\bllms?\b|large language model|\bgen\s?ai\b|generative ai|\bopenai\b|\banthropic\b|\bclaude\b|\bevals?\b|\brag\b|\bagentic\b|\bai agents?\b/i],
  ['PyTorch', /\bpytorch\b/i],
  ['TensorFlow', /\btensorflow\b/i],
  ['Machine Learning', /\bmachine learning\b|\bdeep learning\b/i],
  ['Spark', /\b(?:apache\s+)?spark\b|\bpyspark\b/i],
  ['Distributed Systems', /\bdistributed systems?\b/i],
  ['Playwright', /\bplaywright\b/i],
];

export function extractSkills(text) {
  const flat = text.replace(/\s+/g, ' ');
  const found = [];
  for (const [name, re] of SKILL_PATTERNS) {
    if (re.test(flat)) found.push(name);
  }
  return found;
}
