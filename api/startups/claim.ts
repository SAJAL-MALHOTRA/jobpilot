// POST /api/startups/claim
// Validates that the founder's work email domain matches the company website domain
// (rejecting consumer/free email domains), validates optional Greenhouse/Lever/Ashby
// ATS board slug, and persists the claim to Supabase startup_claims when configured.

type AtsProvider = 'greenhouse' | 'lever' | 'ashby' | 'none';

interface StartupClaimBody {
  companyName?: unknown;
  websiteUrl?: unknown;
  founderName?: unknown;
  founderEmail?: unknown;
  atsProvider?: unknown;
  atsSlug?: unknown;
  roleTitle?: unknown;
  roleLocation?: unknown;
  roleSalary?: unknown;
  roleUrl?: unknown;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})$/;
const ATS_SLUG_RE = /^[a-zA-Z0-9_-]{2,64}$/;

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.co.uk',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
  'gmx.com',
  'zoho.com',
  'yandex.com',
  'rediffmail.com',
  'hey.com',
  'fastmail.com',
  'pm.me',
]);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function normalizeWebsite(raw: string): { url: string; domain: string } | null {
  if (!raw) return null;
  const prefixed = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(prefixed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!host || !host.includes('.') || host.length > 253) return null;
    return { url: `${parsed.protocol}//${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`, domain: host };
  } catch {
    return null;
  }
}

function emailDomainMatchesSite(emailDomain: string, websiteDomain: string): boolean {
  const cleanEmail = emailDomain.toLowerCase().replace(/^www\./, '');
  const cleanSite = websiteDomain.toLowerCase().replace(/^www\./, '');
  return cleanEmail === cleanSite || cleanEmail.endsWith(`.${cleanSite}`);
}

function parseAtsProvider(raw: unknown): AtsProvider | null {
  if (raw === undefined || raw === null || raw === '') return 'none';
  if (raw === 'greenhouse' || raw === 'lever' || raw === 'ashby' || raw === 'none') {
    return raw;
  }
  return null;
}

async function verifyAtsBoardReachable(provider: AtsProvider, slug: string): Promise<boolean> {
  if (provider === 'none' || !slug) return true;
  let url = '';
  if (provider === 'greenhouse') {
    url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs`;
  } else if (provider === 'lever') {
    url = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;
  } else if (provider === 'ashby') {
    url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`;
  }

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { 'User-Agent': 'jobpilot-verifier' },
      signal: AbortSignal.timeout(5_000),
    });
    return res.ok;
  } catch {
    // Do not hard-fail on transient upstream timeouts; keep claim in pending_verification
    return false;
  }
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: Request): Promise<Response> {
  let body: StartupClaimBody;
  try {
    body = (await request.json()) as StartupClaimBody;
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body' }, 400);
  }

  if (!body || typeof body !== 'object') {
    return jsonResponse({ ok: false, error: 'Expected JSON object payload' }, 400);
  }

  const companyName = cleanText(body.companyName, 100);
  if (!companyName) {
    return jsonResponse({ ok: false, error: 'companyName is required' }, 400);
  }

  const website = normalizeWebsite(cleanText(body.websiteUrl, 200));
  if (!website) {
    return jsonResponse({ ok: false, error: 'Please enter a valid company website URL' }, 400);
  }

  const founderEmail = cleanText(body.founderEmail, 254).toLowerCase();
  const emailMatch = founderEmail.match(EMAIL_RE);
  if (!emailMatch) {
    return jsonResponse({ ok: false, error: 'Please provide a valid work email address' }, 400);
  }

  const emailDomain = emailMatch[1].toLowerCase();
  if (FREE_EMAIL_DOMAINS.has(emailDomain)) {
    return jsonResponse(
      {
        ok: false,
        error: `Free email providers (${emailDomain}) cannot be used to claim a startup. Use your company domain email.`,
      },
      400,
    );
  }

  if (!emailDomainMatchesSite(emailDomain, website.domain)) {
    return jsonResponse(
      {
        ok: false,
        error: `Work email domain (${emailDomain}) must match your company website domain (${website.domain}).`,
      },
      400,
    );
  }

  const atsProvider = parseAtsProvider(body.atsProvider);
  if (!atsProvider) {
    return jsonResponse(
      { ok: false, error: "atsProvider must be 'greenhouse', 'lever', 'ashby', or 'none'" },
      400,
    );
  }

  const atsSlug = cleanText(body.atsSlug, 64);
  if (atsProvider !== 'none') {
    if (!atsSlug || !ATS_SLUG_RE.test(atsSlug)) {
      return jsonResponse(
        {
          ok: false,
          error: 'ATS board slug must be 2–64 characters using letters, numbers, hyphens, or underscores.',
        },
        400,
      );
    }
  } else if (atsSlug && !ATS_SLUG_RE.test(atsSlug)) {
    return jsonResponse(
      {
        ok: false,
        error: 'Optional ATS board slug contains invalid characters.',
      },
      400,
    );
  }

  const roleUrlRaw = cleanText(body.roleUrl, 300);
  let normalizedRoleUrl: string | null = null;
  if (roleUrlRaw) {
    const parsedRole = normalizeWebsite(roleUrlRaw);
    if (!parsedRole) {
      return jsonResponse({ ok: false, error: 'roleUrl must be a valid http(s) URL' }, 400);
    }
    normalizedRoleUrl = parsedRole.url;
  }

  const atsVerified =
    atsProvider !== 'none' && atsSlug ? await verifyAtsBoardReachable(atsProvider, atsSlug) : false;

  const claimRecord = {
    company_name: companyName,
    website_url: website.url,
    website_domain: website.domain,
    founder_name: cleanText(body.founderName, 80),
    founder_email: founderEmail,
    ats_provider: atsProvider,
    ats_slug: atsSlug || null,
    role_title: cleanText(body.roleTitle, 120) || null,
    role_location: cleanText(body.roleLocation, 100) || null,
    role_salary: cleanText(body.roleSalary, 60) || null,
    role_url: normalizedRoleUrl,
    status: atsVerified ? 'verified' : 'pending_verification',
  };

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !serviceKey) {
    return jsonResponse(
      {
        ok: true,
        persisted: false,
        mode: 'unconfigured',
        atsVerified,
        claim: {
          companyName: claimRecord.company_name,
          websiteUrl: claimRecord.website_url,
          websiteDomain: claimRecord.website_domain,
          founderName: claimRecord.founder_name,
          founderEmail: claimRecord.founder_email,
          atsProvider: claimRecord.ats_provider,
          atsSlug: claimRecord.ats_slug,
          roleTitle: claimRecord.role_title,
          roleLocation: claimRecord.role_location,
          roleSalary: claimRecord.role_salary,
          roleUrl: claimRecord.role_url,
          status: claimRecord.status,
        },
      },
      200,
    );
  }

  try {
    const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/startup_claims`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify(claimRecord),
      signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return jsonResponse(
        {
          ok: false,
          error: 'Could not save startup claim',
          status: res.status,
          detail: detail.slice(0, 200),
        },
        502,
      );
    }

    const rows = (await res.json().catch(() => [])) as Array<Record<string, unknown>>;
    const saved = rows[0];

    return jsonResponse(
      {
        ok: true,
        persisted: true,
        mode: 'supabase',
        atsVerified,
        claim: {
          id: typeof saved?.id === 'string' ? saved.id : undefined,
          companyName: claimRecord.company_name,
          websiteUrl: claimRecord.website_url,
          websiteDomain: claimRecord.website_domain,
          founderName: claimRecord.founder_name,
          founderEmail: claimRecord.founder_email,
          atsProvider: claimRecord.ats_provider,
          atsSlug: claimRecord.ats_slug,
          roleTitle: claimRecord.role_title,
          roleLocation: claimRecord.role_location,
          roleSalary: claimRecord.role_salary,
          roleUrl: claimRecord.role_url,
          status: claimRecord.status,
          createdAt: typeof saved?.created_at === 'string' ? saved.created_at : new Date().toISOString(),
        },
      },
      201,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected persistence error';
    return jsonResponse({ ok: false, error: message }, 502);
  }
}
