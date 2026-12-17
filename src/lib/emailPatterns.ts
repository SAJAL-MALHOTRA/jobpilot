import type { ContactConfidence, StartupLeadContact } from '../types';

/**
 * Browser-native port of upstream `Apollo/apollo_tool/patterns.py`.
 * Infers a startup's email naming pattern from one known employee email + full name,
 * and derives clearly labeled unverified guesses for teammates (skipping role mailboxes & free domains).
 */

const ROLE_LOCAL_PARTS = new Set([
  'info',
  'hello',
  'contact',
  'sales',
  'support',
  'admin',
  'team',
  'careers',
  'jobs',
  'hr',
  'recruiting',
  'people',
  'office',
  'billing',
  'accounts',
  'marketing',
  'press',
  'legal',
  'privacy',
  'security',
  'noreply',
  'no-reply',
  'webmaster',
  'postmaster',
  'enquiries',
  'inquiries',
  'help',
  'service',
  'mail',
]);

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.uk',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'protonmail.com',
  'proton.me',
  'gmx.com',
  'gmx.net',
  'mail.com',
  'zoho.com',
]);

export interface EmailPatternOption {
  template: string;
  description: string;
  common: boolean;
}

export const EMAIL_PATTERN_SPECS: EmailPatternOption[] = [
  { template: '{first}.{last}', description: 'first.last', common: true },
  { template: '{first}_{last}', description: 'first_last', common: true },
  { template: '{first}-{last}', description: 'first-last', common: true },
  { template: '{first}{last}', description: 'firstlast', common: true },
  { template: '{f}.{last}', description: 'f.last', common: true },
  { template: '{f}_{last}', description: 'f_last', common: true },
  { template: '{f}-{last}', description: 'f-last', common: true },
  { template: '{f}{last}', description: 'flast', common: true },
  { template: '{first}.{l}', description: 'first.l', common: true },
  { template: '{first}_{l}', description: 'first_l', common: true },
  { template: '{first}{l}', description: 'firstl', common: true },
  { template: '{first}', description: 'first', common: true },
  { template: '{last}.{first}', description: 'last.first', common: false },
  { template: '{last}_{first}', description: 'last_first', common: false },
  { template: '{last}{first}', description: 'lastfirst', common: false },
  { template: '{l}{first}', description: 'lfirst', common: false },
  { template: '{last}.{f}', description: 'last.f', common: false },
  { template: '{last}{f}', description: 'lastf', common: false },
  { template: '{last}', description: 'last', common: false },
];

export const COMMON_PATTERN_CHOICES = EMAIL_PATTERN_SPECS.filter((p) =>
  ['{first}', '{first}.{last}', '{f}{last}', '{first}{last}', '{f}.{last}'].includes(p.template),
);

export interface NameParts {
  first: string;
  last: string;
  firstInitial: string;
  lastInitial: string;
  usable: boolean;
}

export function splitFullName(rawName: string): NameParts {
  const cleaned = rawName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-zA-Z\s'-]/g, ' ')
    .trim();
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.replace(/^[-']+|[-']+$/g, '').toLowerCase())
    .filter((t) => t.length > 0 && !['dr', 'mr', 'ms', 'mrs', 'jr', 'sr', 'ii', 'iii', 'phd'].includes(t));

  const first = (tokens[0] ?? '').replace(/['-]/g, '');
  const last = tokens.length >= 2 ? (tokens[tokens.length - 1] ?? '').replace(/['-]/g, '') : '';
  return {
    first,
    last,
    firstInitial: first[0] ?? '',
    lastInitial: last[0] ?? '',
    usable: first.length >= 1 && last.length >= 2,
  };
}

function canonical(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function renderEmailLocal(template: string, parts: NameParts): string | null {
  if (!parts.first) return null;
  if (template.includes('{last}') && !parts.usable) return null;
  if (template.includes('{l}') && !parts.lastInitial) return null;

  const rendered = template
    .replace('{first}', parts.first)
    .replace('{last}', parts.last)
    .replace('{f}', parts.firstInitial)
    .replace('{l}', parts.lastInitial)
    .replace(/[-_.]{2,}/g, (m) => m[0])
    .toLowerCase();

  if (!rendered || /^[._-]|[._-]$/.test(rendered) || rendered.length > 64) {
    return null;
  }
  return rendered;
}

export interface InferredEmailPattern {
  template: string;
  description: string;
  domain: string;
  exampleEmail: string;
  sourceName: string;
  confidence: ContactConfidence;
  note: string;
}

export function inferEmailPattern(
  email: string,
  fullName: string,
): InferredEmailPattern | null {
  const trimmed = email.trim().toLowerCase();
  const atIdx = trimmed.lastIndexOf('@');
  if (atIdx <= 0) return null;
  const localRaw = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1).replace(/\.+$/, '');
  if (!localRaw || !domain || ROLE_LOCAL_PARTS.has(localRaw) || FREE_EMAIL_DOMAINS.has(domain)) {
    return null;
  }

  // Strip trailing numeric disambiguator (e.g. john.smith2 -> john.smith)
  const base = localRaw.replace(/\d+$/, '');
  const parts = splitFullName(fullName);
  if (!base || !parts.usable) return null;

  let best: { score: number; spec: EmailPatternOption; exact: boolean } | null = null;
  for (const spec of EMAIL_PATTERN_SPECS) {
    const rendered = renderEmailLocal(spec.template, parts);
    if (!rendered) continue;
    let score = 0;
    let exact = false;
    if (base === rendered) {
      score = 1000 + rendered.length;
      exact = true;
    } else if (canonical(base) === canonical(rendered)) {
      score = 500 + rendered.length;
    } else {
      continue;
    }
    if (!best || score > best.score) {
      best = { score, spec, exact };
    }
  }

  if (!best) return null;

  return {
    template: best.spec.template,
    description: best.spec.description,
    domain,
    exampleEmail: trimmed,
    sourceName: fullName.trim(),
    confidence: best.exact && best.spec.common ? 'high' : 'low',
    note: best.exact
      ? `Matched ${best.spec.description}@${domain} from ${fullName.trim()}`
      : `Inferred ${best.spec.description}@${domain} from ${fullName.trim()}`,
  };
}

/**
 * Finds the strongest inferred pattern from a lead's known contacts (preferring verified contacts).
 */
export function inferPatternFromLeadContacts(
  contacts: StartupLeadContact[],
): InferredEmailPattern | null {
  const ordered = [...contacts].sort((a, b) => {
    const aVer = a.source === 'verified' ? 0 : 1;
    const bVer = b.source === 'verified' ? 0 : 1;
    return aVer - bVer;
  });
  for (const c of ordered) {
    if (!c.fullName || !c.email) continue;
    const inferred = inferEmailPattern(c.email, c.fullName);
    if (inferred) return inferred;
  }
  return null;
}

export function guessTeammateEmail(
  template: string,
  fullName: string,
  domain: string,
  existingEmails: string[] = [],
): { email: string | null; collision: boolean; reason?: string } {
  const cleanDomain = domain.trim().toLowerCase().replace(/\.+$/, '');
  if (!cleanDomain || FREE_EMAIL_DOMAINS.has(cleanDomain)) {
    return { email: null, collision: false, reason: 'Requires a company work domain.' };
  }
  const parts = splitFullName(fullName);
  if (!parts.first) {
    return { email: null, collision: false, reason: 'Enter at least a first name.' };
  }
  if (template.includes('{last}') && !parts.usable) {
    return { email: null, collision: false, reason: 'Pattern needs both first and last name.' };
  }
  const local = renderEmailLocal(template, parts);
  if (!local) {
    return { email: null, collision: false, reason: 'Could not render email from this name.' };
  }
  const email = `${local}@${cleanDomain}`;
  const existingSet = new Set(existingEmails.map((e) => e.trim().toLowerCase()));
  if (existingSet.has(email)) {
    return {
      email,
      collision: true,
      reason: 'Address matches an existing contact on this lead.',
    };
  }
  return { email, collision: false };
}
