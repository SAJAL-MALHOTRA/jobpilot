// POST /api/reality-check/share
// Persists an anonymized Career Reality Check verdict snapshot (zero PII) and
// returns a clean 8-character short slug + canonical /r/:slug URL.

interface MissingSkillInput {
  skill?: unknown;
  demandCount?: unknown;
  demandPct?: unknown;
  unlocksCount?: unknown;
}

interface SanitizedMissingSkill {
  skill: string;
  demandCount: number;
  demandPct: number;
  unlocksCount: number;
}

interface ShareRequestBody {
  editionNumber?: unknown;
  role?: unknown;
  verdictHeadline?: unknown;
  verdictSubline?: unknown;
  shareOneLiner?: unknown;
  strongFitCount?: unknown;
  goodFitCount?: unknown;
  totalJobsScanned?: unknown;
  topMissingSkills?: unknown;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// Unambiguous lowercase alphanumeric alphabet (omits 0, o, 1, l, i)
const SLUG_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{3,4}/g;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

function stripPii(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(EMAIL_RE, '[redacted]')
    .replace(PHONE_RE, (match) => {
      const digits = match.replace(/\D/g, '');
      // Preserve short counts/years (e.g. "2026" or "3-5") while redacting phone numbers (8+ digits)
      return digits.length >= 8 ? '[redacted]' : match;
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function toNonNegativeInt(value: unknown, max = 1_000_000): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(max, Math.round(num));
}

function sanitizeMissingSkills(raw: unknown): SanitizedMissingSkill[] {
  if (!Array.isArray(raw)) return [];
  const results: SanitizedMissingSkill[] = [];
  for (const item of raw.slice(0, 6)) {
    if (typeof item === 'string') {
      const skill = stripPii(item, 48);
      if (skill) {
        results.push({ skill, demandCount: 0, demandPct: 0, unlocksCount: 0 });
      }
      continue;
    }
    if (item && typeof item === 'object') {
      const rec = item as MissingSkillInput;
      const skill = stripPii(rec.skill, 48);
      if (!skill) continue;
      results.push({
        skill,
        demandCount: toNonNegativeInt(rec.demandCount, 100_000),
        demandPct: toNonNegativeInt(rec.demandPct, 100),
        unlocksCount: toNonNegativeInt(rec.unlocksCount, 100_000),
      });
    }
  }
  return results;
}

function generateSlug(length = 8): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += SLUG_ALPHABET[bytes[i] % SLUG_ALPHABET.length];
  }
  return out;
}

function resolvePublicOrigin(request: Request): string {
  const configured = process.env.PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');
  return new URL(request.url).origin;
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: Request): Promise<Response> {
  let body: ShareRequestBody;
  try {
    body = (await request.json()) as ShareRequestBody;
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body' }, 400);
  }

  if (!body || typeof body !== 'object') {
    return jsonResponse({ ok: false, error: 'Expected JSON object payload' }, 400);
  }

  const editionNumber = stripPii(body.editionNumber, 32) || '001';
  const role = stripPii(body.role, 80) || 'Software Engineer';
  const verdictHeadline = stripPii(body.verdictHeadline, 200);
  const verdictSubline = stripPii(body.verdictSubline, 320);
  const shareOneLiner = stripPii(body.shareOneLiner, 280);
  const strongFitCount = toNonNegativeInt(body.strongFitCount, 100_000);
  const goodFitCount = toNonNegativeInt(body.goodFitCount, 100_000);
  const totalJobsScanned = toNonNegativeInt(body.totalJobsScanned, 500_000);
  const topMissingSkills = sanitizeMissingSkills(body.topMissingSkills);

  if (!verdictHeadline) {
    return jsonResponse({ ok: false, error: 'verdictHeadline is required' }, 400);
  }

  const slug = generateSlug(8);
  const origin = resolvePublicOrigin(request);
  const shareUrl = `${origin}/r/${slug}`;

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !serviceKey) {
    return jsonResponse(
      {
        ok: true,
        slug,
        url: shareUrl,
        persisted: false,
        mode: 'ephemeral',
      },
      200,
    );
  }

  const record = {
    short_slug: slug,
    edition_number: editionNumber,
    role,
    verdict_headline: verdictHeadline,
    verdict_subline: verdictSubline,
    share_one_liner: shareOneLiner,
    strong_fit_count: strongFitCount,
    good_fit_count: goodFitCount,
    total_jobs_scanned: totalJobsScanned,
    top_missing_skills: topMissingSkills,
  };

  try {
    const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/reality_checks`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(record),
      signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return jsonResponse(
        {
          ok: false,
          error: 'Could not store reality check snapshot',
          status: res.status,
          detail: detail.slice(0, 200),
        },
        502,
      );
    }

    return jsonResponse(
      {
        ok: true,
        slug,
        url: shareUrl,
        persisted: true,
        mode: 'supabase',
      },
      201,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected persistence error';
    return jsonResponse({ ok: false, error: message }, 502);
  }
}
