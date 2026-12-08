// POST /api/digest/subscribe
// Validates email, target skills, roles, region preference, and frequency ('daily' | 'twice_weekly'),
// persisting to Supabase digest_subscriptions when configured.

type DigestRegion = 'all' | 'india' | 'india_global' | 'remote';
type DigestFrequency = 'daily' | 'twice_weekly';

interface SubscribeBody {
  email?: unknown;
  skills?: unknown;
  roles?: unknown;
  region?: unknown;
  frequency?: unknown;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

function sanitizeStringList(raw: unknown, maxItems: number, maxItemLength: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.replace(/\s+/g, ' ').trim().slice(0, maxItemLength);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

function parseRegion(raw: unknown): DigestRegion | null {
  if (raw === undefined || raw === null || raw === '') return 'all';
  if (raw === 'all' || raw === 'india' || raw === 'india_global' || raw === 'remote') {
    return raw;
  }
  return null;
}

function parseFrequency(raw: unknown): DigestFrequency | null {
  if (raw === undefined || raw === null || raw === '') return 'daily';
  if (raw === 'daily' || raw === 'twice_weekly') return raw;
  return null;
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: Request): Promise<Response> {
  let body: SubscribeBody;
  try {
    body = (await request.json()) as SubscribeBody;
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body' }, 400);
  }

  if (!body || typeof body !== 'object') {
    return jsonResponse({ ok: false, error: 'Expected JSON object payload' }, 400);
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return jsonResponse({ ok: false, error: 'Please provide a valid email address' }, 400);
  }

  const region = parseRegion(body.region);
  if (!region) {
    return jsonResponse(
      { ok: false, error: "region must be one of 'all', 'india', 'india_global', or 'remote'" },
      400,
    );
  }

  const frequency = parseFrequency(body.frequency);
  if (!frequency) {
    return jsonResponse(
      { ok: false, error: "frequency must be 'daily' or 'twice_weekly'" },
      400,
    );
  }

  const skills = sanitizeStringList(body.skills, 30, 48);
  const roles = sanitizeStringList(body.roles, 10, 64);

  if (skills.length === 0 && roles.length === 0) {
    return jsonResponse(
      { ok: false, error: 'Provide at least one target skill or role so we can filter Strong Fits' },
      400,
    );
  }

  const subscription = {
    email,
    skills,
    roles,
    region,
    frequency,
    active: true,
  };

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !serviceKey) {
    return jsonResponse(
      {
        ok: true,
        persisted: false,
        mode: 'unconfigured',
        subscription,
      },
      200,
    );
  }

  try {
    const endpoint = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/digest_subscriptions?on_conflict=email`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
      },
      body: JSON.stringify(subscription),
      signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return jsonResponse(
        {
          ok: false,
          error: 'Could not save digest subscription',
          status: res.status,
          detail: detail.slice(0, 200),
        },
        502,
      );
    }

    const savedRows = (await res.json().catch(() => [])) as Array<Record<string, unknown>>;

    return jsonResponse(
      {
        ok: true,
        persisted: true,
        mode: 'supabase',
        subscription: savedRows[0] ?? subscription,
      },
      200,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected persistence error';
    return jsonResponse({ ok: false, error: message }, 502);
  }
}
