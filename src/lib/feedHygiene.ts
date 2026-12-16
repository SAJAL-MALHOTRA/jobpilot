import type { RealJob } from '../types';

/** HN "Who's Hiring" threads occasionally include candidate posts ("SEEKING WORK") or filled-role updates. */
const NON_ROLE_RE = /\bseeking\s+(work|freelanc\w*|contract\w*|job)\b/i;

const CLOSED_POST_RE =
  /\b(?:position\s+has\s+been\s+filled|no\s+longer\s+(?:taking|accepting)\s+applications|roles?\s+(?:have|has)\s+been\s+filled)\b/i;

/**
 * Non-India geographic & timezone restrictions (case-insensitive names, regions & cities).
 * Note: `\bU\.S\.(?!\w)` intentionally avoids a trailing `\b` after `.`.
 */
const REGION_RESTRICTED_RE =
  /\b(?:United States|Canada|Waterloo|Toronto|Vancouver|Montreal|United Kingdom|London|Europe|EMEA|Germany|Berlin|Munich|France|Paris|Spain|Madrid|Barcelona|Poland|Warsaw|Sweden|Stockholm|Ireland|Dublin|Netherlands|Amsterdam|Austria|Vienna|Israel|Tel Aviv|Japan|Tokyo|Australia|Sydney|Melbourne|New Zealand|Auckland|Wellington|Singapore|South Korea|Korea|Seoul|Saudi Arabia|Riyadh|Dubai|Abu Dhabi|Philippines|Manila|Vietnam|Taiwan|Taipei|Hong Kong|Indonesia|Jakarta|Malaysia|Kuala Lumpur|Thailand|Bangkok|North America|Americas?|LATAM|Brazil|Colombia|Mexico|Switzerland|Zurich|Maryland|Virginia|Florida|California|Texas|Utah|Nevada|NYC|New York|San Francisco|SF Bay|Bay Area|Seattle|Bellevue|Austin|Boston|Chicago|Denver|Los Angeles|Atlanta|Miami|Portland|San Diego|Cape Coral|Fort Myers|Gainesville|Malibu|Reno|Washington,?\s*DC|East Coast|West Coast|Eastern\s+time|Central\s+time|Pacific\s+time|Mountain\s+time|PT\s+to\s+ET|US-only|US\s+only|U\.S\.\s+only|EU-only|EU\s+only|UK-only|UK\s+only|CET-only|EST-only|PST-only|EST\s+hours|PST\s+hours)\b|\bU\.S\.(?!\w)|\bUS-[A-Z]{2}\b/i;

/**
 * Case-sensitive region, US state, Canadian province & timezone abbreviations so English words
 * like "us", "in", or "on" in job descriptions do not false-trigger.
 */
const REGION_RESTRICTED_CODE_RE =
  /\b(?:US|USA|UK|EU|NL|ISR|CET|EST|EDT|PST|PDT|CST|MST|AMER|KSA|UAE|NZ|SG|KR|JP|AU)\b|\bPT\s+to\s+ET\b|(?:,\s*|\(\s*)(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC|ON|BC|QC)\b/;

/** Explicit hard exclusions inside opening snippet text (e.g., "100% US Remote" inside a "Remote" listing) */
const SNIPPET_HARD_REGION_RE =
  /\b(?:us[\s-]only|u\.s\.[\s-]only|usa[\s-]only|eu[\s-]only|uk[\s-]only|100%\s+us\s+remote|us\s+remote|remote\s*\(\s*us\s*\)|remote\s+within\s+(?:the\s+)?(?:us|united\s+states|canada)|americas?\s+or\s+europe|north\s+america\s+(?:&|and)\s+europe|est\s+hours|pst\s+hours|pt\s+to\s+et)\b/i;

/** Explicit India city/country eligibility signals (generic APAC/Asia does NOT override Singapore/NZ/Japan/Korea restrictions) */
const INDIA_EXPLICIT_RE =
  /\b(india|bengaluru|bangalore|pune|mumbai|hyderabad|delhi|gurugram|gurgaon|noida|chennai|kolkata)\b/i;

/** Generic global/APAC remote signals (valid only when no explicit non-India country/region restriction is present) */
const GLOBAL_REMOTE_RE = /\b(worldwide|global|anywhere|apac|apj|asia)\b/i;

/**
 * Generic recruiting, HR, EEO, and support mailboxes scraped from public ATS footers.
 * Stripped from `sourceType === 'ats'` roles so they do not get promoted as direct founder cold-pitch targets.
 */
const GENERIC_ATS_MAILBOX_RE =
  /^(?:hr|careers|jobs|recruiting|talent|ta-ops|wwrecruitingteam|resume|nextbit|accommodations|accessibility|privacy|legal|support|info|no-?reply|donotreply|people|peopleops|hiring|hello|contact|team)@/i;

/**
 * Non-engineering roles that must be excluded BEFORE checking the engineering keyword guard
 * (e.g. "Developer Relations" contains "developer", "Technical Support Engineer" contains "engineer",
 * and "Product Designer, Design AI / Mobile" contains engineering domain terms despite being a design role).
 */
const STRICT_NON_ENGINEERING_ROLE_RE =
  /\b(?:developer\s+relations|developer\s+advocate|devrel|brand\s+rep(?:resentative)?|twitter\s+brand|product\s+designer|(?:ux|ui)(?:\s*\/\s*(?:ux|ui))?\s+designer|brand\s+designer|founding\s+sales|founding\s+ae|sales\s+lead|regional\s+sales|head\s+of\s+(?:global\s+)?gtm|technical\s+sales\s+manager|(?:technical|cloud|customer|product|application|it)\s+support(?:\s+engineer)?|support\s+engineer|technical\s+services\s+engineer|qa\s+engineer|quality\s+assurance(?:\s+engineer)?|business\s+consulting|commission[\s-]+only|solutions?\s+(?:engineer|consultant)|sales\s+engineer|customer\s+engineer|field\s+engineer)\b/i;

/** Clearly non-engineering job titles to exclude when no explicit engineering keyword is present */
const NON_ENGINEERING_ROLE_RE =
  /\b(?:accounting|account\s+executive|sales\s+development|content\s+writer|recruiter|people\s+ops|hr\s+manager|legal\s+counsel|customer\s+success|product\s+manager|technical\s+program\s+manager|product\s+designer|(?:ux|ui)(?:\s*\/\s*(?:ux|ui))?\s+designer|brand\s+designer|developer\s+relations|devrel|brand\s+rep(?:resentative)?|twitter\s+brand|marketing|growth\s+manager|business\s+development|operations\s+manager|finance|executive\s+assistant|solutions\s+consultant)\b/i;

/** Explicit engineering keywords that keep hybrid titles (e.g. "Platform Engineer", "Finance Engineer") */
const ENGINEERING_TITLE_RE =
  /\b(?:engineers?|developers?|swe|sre|devops|architects?|scientists?|frontend|backend|fullstack|full-stack|mobile|ios|android|security|infrastructure|platform)\b/i;

const HN_SENTENCE_NOISE_RE =
  /\b(?:we['’]re|we are|our\s+\w+|is\s+(?:a|an|one|the)\b|builds\b|building\b|lets\s+users|provides\b|accelerates\b|protects\b|empowers?\b|hiring\s+for|looking\s+for|based\s+in|who['’]ve|who\s+have)\b|https?:\/\//i;

const HN_BAD_PREFIX_RE =
  /^(?:\$|£|€|\d+k|full[\s-]?time\b|part[\s-]?time\b|contract\b|onsite\b|remote\b|hybrid\b|apply\b|equity\b|visa\b|base\+)/i;

const MISPARSED_HN_COMPANY_RE =
  /^(?:location:|remote\b|onsite\b|hybrid\b|backed\s+by\b|software\s+engineer\b|\*?[\w-]+\s+is\s+hiring:)/i;

function matchesRegionRestriction(text: string): boolean {
  return REGION_RESTRICTED_RE.test(text) || REGION_RESTRICTED_CODE_RE.test(text);
}

export function isNonRolePost(job: RealJob): boolean {
  return (
    NON_ROLE_RE.test(job.company) ||
    NON_ROLE_RE.test(job.title) ||
    CLOSED_POST_RE.test(job.company) ||
    CLOSED_POST_RE.test(job.title) ||
    /\bcommission[\s-]+only\b/i.test(job.text.slice(0, 240)) ||
    (job.sourceType === 'hn' && MISPARSED_HN_COMPANY_RE.test(job.company))
  );
}

export function isNonEngineeringRole(title: string): boolean {
  if (!title) return false;
  if (STRICT_NON_ENGINEERING_ROLE_RE.test(title)) return true;
  return NON_ENGINEERING_ROLE_RE.test(title) && !ENGINEERING_TITLE_RE.test(title);
}

export function isUsOnlyLocation(location: string): boolean {
  if (!location) return false;
  return matchesRegionRestriction(location) && !INDIA_EXPLICIT_RE.test(location);
}

export function isRegionRestrictedJob(job: RealJob): boolean {
  const titleAndLocation = `${job.title} ${job.location}`;
  // If title or location itself explicitly restricts to a non-India region or timezone,
  // only an explicit India/APAC/Asia mention overrides it — generic "Worldwide:" or "anywhere" does NOT.
  if (matchesRegionRestriction(titleAndLocation) && !INDIA_EXPLICIT_RE.test(titleAndLocation)) {
    return true;
  }
  const snippet = job.text.slice(0, 280);
  const combined = `${titleAndLocation} ${snippet}`;
  if (SNIPPET_HARD_REGION_RE.test(combined) && !INDIA_EXPLICIT_RE.test(combined)) {
    return true;
  }
  if (GLOBAL_REMOTE_RE.test(titleAndLocation)) {
    return false;
  }
  return (
    matchesRegionRestriction(combined) &&
    !INDIA_EXPLICIT_RE.test(combined) &&
    !GLOBAL_REMOTE_RE.test(combined)
  );
}

/** Cleans stray prefixes from HN company strings. */
export function cleanHnCompany(job: RealJob): string {
  if (job.sourceType !== 'hn') return job.company;
  return job.company
    .replace(/^apply\s+here:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Cleans template placeholders (e.g. `[Location / Remote Policy]`) and prevents HN opening paragraphs
 * from leaking into `job.location` when the author omitted a `|` delimiter.
 */
export function cleanHnLocation(job: RealJob): string {
  if (!job.location) return job.location;
  const trimmedLoc = job.location.trim();
  if (/^\[[^\]]+\]$/.test(trimmedLoc) || /^location\s*\/\s*remote/i.test(trimmedLoc)) {
    return job.remote ? 'Remote' : '';
  }
  if (job.sourceType !== 'hn' || trimmedLoc.length <= 65) {
    return trimmedLoc;
  }
  const leadingTag = trimmedLoc.match(
    /^(?:100%\s+)?(?:remote|hybrid|onsite|on-site|in-person)(?:\s*\([^)]{1,45}\))?/i,
  );
  if (leadingTag) {
    return leadingTag[0].trim();
  }
  const cut = trimmedLoc.split(
    /\s+(?:we['’]?re\b|we\s+are\b|we\s+build\b|our\s+|full[\s-]?time\b|fluency\s+|join\s+|build\s+ai\b|send\s+\d)/i,
  )[0];
  const trimmed = (cut || trimmedLoc).replace(/[\s,;:\-–—]+$/, '').trim();
  if (trimmed.length <= 55) return trimmed;
  return `${trimmed.slice(0, 52).replace(/\s+\S*$/, '')}…`;
}

/**
 * Cleans malformed HN paragraph titles into a concise role title so full sentences
 * never render as a job title.
 */
export function cleanHnJobTitle(job: RealJob): string {
  if (job.sourceType !== 'hn') return job.title;
  if (job.title.length <= 90 && !/\bis building\b/i.test(job.title)) return job.title;

  let candidate = job.title.split(/\s*(?:[—|]|is\s+building\b)/i)[0].trim();
  candidate = candidate
    .replace(/^two\s+roles:\s*/i, '')
    .replace(/[\s\-–,:]+$/, '')
    .trim();

  if (candidate.length > 64) {
    candidate = candidate.split(/\s*(?:,|\+|·)\s*/)[0].trim();
  }
  // Drop any dangling unclosed parenthesis after comma/plus splitting
  candidate = candidate.replace(/\s*\([^)]*$/, '').trim();

  const isConciseRole =
    candidate.length >= 6 &&
    candidate.length <= 64 &&
    ENGINEERING_TITLE_RE.test(candidate) &&
    !HN_SENTENCE_NOISE_RE.test(candidate) &&
    !HN_BAD_PREFIX_RE.test(candidate);

  return isConciseRole ? candidate : 'Software Engineer';
}

/**
 * Drops candidate posts, filled posts & non-engineering roles, cleans malformed HN fields,
 * and enforces accurate `indiaFriendly` flags so "India & Global" never surfaces roles
 * restricted to non-India regions.
 */
export function sanitizeFeedJobs(jobs: RealJob[]): RealJob[] {
  const out: RealJob[] = [];
  for (const job of jobs) {
    if (isNonRolePost(job)) continue;
    if (isNonEngineeringRole(job.title) || isNonEngineeringRole(job.company)) continue;

    const cleanedCompany = cleanHnCompany(job);
    const cleanedTitle = cleanHnJobTitle(job);
    const cleanedLocation = cleanHnLocation(job);
    const cleanedContactEmail =
      job.sourceType === 'ats' &&
      job.contactEmail &&
      GENERIC_ATS_MAILBOX_RE.test(job.contactEmail.trim())
        ? ''
        : job.contactEmail;
    // Evaluate region restriction against original text & location BEFORE truncating location
    const indiaFriendly = Boolean(
      job.indiaOnSite || (job.indiaFriendly && !isRegionRestrictedJob(job)),
    );

    if (
      cleanedCompany !== job.company ||
      cleanedTitle !== job.title ||
      cleanedLocation !== job.location ||
      cleanedContactEmail !== job.contactEmail ||
      indiaFriendly !== job.indiaFriendly
    ) {
      out.push({
        ...job,
        company: cleanedCompany,
        title: cleanedTitle,
        location: cleanedLocation,
        contactEmail: cleanedContactEmail,
        indiaFriendly,
      });
    } else {
      out.push(job);
    }
  }
  return out;
}

/** Single-role titles read cleanly in showcases (no "A + B / C" multi-role HN strings). */
export function isCleanRoleTitle(title: string): boolean {
  if (title.length > 55) return false;
  if (/\s\+\s/.test(title)) return false;
  if ((title.match(/\//g) ?? []).length > 1) return false;
  return true;
}
