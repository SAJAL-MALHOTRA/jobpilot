// GET /api/jobs
// Query params:
//   q      - optional full-text substring search (title, company, location, description)
//   region - 'all' | 'india' | 'india_global' | 'remote'
//   source - 'all' | 'hn' | 'ats'
//   limit  - 1..200 (default 50)
//   offset - >= 0 (default 0)

type RegionFilter = 'all' | 'india' | 'india_global' | 'remote';
type SourceFilter = 'all' | 'hn' | 'ats';

interface DbJobRow {
  id: string;
  external_id: string;
  company_name: string;
  title: string;
  location: string;
  salary: string;
  salary_min_usd: number | null;
  salary_max_usd: number | null;
  remote: boolean;
  india_on_site: boolean;
  india_friendly: boolean;
  yc_backed: boolean;
  contact_email: string;
  link: string;
  source_url: string;
  source: string;
  source_type: 'hn' | 'ats' | 'founder';
  posted_at: string;
  skills: string[] | null;
  required_skills: string[] | null;
  nice_to_have_skills: string[] | null;
  min_yoe: number | null;
  max_yoe: number | null;
  description: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function parseRegion(raw: string | null): RegionFilter {
  if (raw === 'india' || raw === 'india_global' || raw === 'remote') return raw;
  return 'all';
}

function parseSource(raw: string | null): SourceFilter {
  if (raw === 'hn' || raw === 'ats') return raw;
  return 'all';
}

function parseBoundedInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function sanitizePostgrestLike(raw: string): string {
  // Strip PostgREST logic delimiters and wildcard injections
  return raw.replace(/[,()*%\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function parseContentRangeTotal(header: string | null, fallback: number): number {
  if (!header) return fallback;
  const slashIdx = header.indexOf('/');
  if (slashIdx === -1) return fallback;
  const total = Number.parseInt(header.slice(slashIdx + 1), 10);
  return Number.isFinite(total) ? total : fallback;
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request): Promise<Response> {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.VITE_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !supabaseKey) {
    return jsonResponse(
      {
        mode: 'static',
        message: 'Use /jobs.json in static mode',
      },
      200,
    );
  }

  const url = new URL(request.url);
  const q = sanitizePostgrestLike(url.searchParams.get('q') ?? '');
  const region = parseRegion(url.searchParams.get('region'));
  const source = parseSource(url.searchParams.get('source'));
  const limit = parseBoundedInt(url.searchParams.get('limit'), 50, 1, 200);
  const offset = parseBoundedInt(url.searchParams.get('offset'), 0, 0, 50_000);

  const selectColumns = [
    'id',
    'external_id',
    'company_name',
    'title',
    'location',
    'salary',
    'salary_min_usd',
    'salary_max_usd',
    'remote',
    'india_on_site',
    'india_friendly',
    'yc_backed',
    'contact_email',
    'link',
    'source_url',
    'source',
    'source_type',
    'posted_at',
    'skills',
    'required_skills',
    'nice_to_have_skills',
    'min_yoe',
    'max_yoe',
    'description',
  ].join(',');

  const query = new URLSearchParams();
  query.set('select', selectColumns);
  query.set('closed_at', 'is.null');
  query.set('order', 'posted_at.desc');
  query.set('limit', String(limit));
  query.set('offset', String(offset));

  if (region === 'india') {
    query.set('india_on_site', 'eq.true');
  } else if (region === 'india_global') {
    query.set('india_friendly', 'eq.true');
  } else if (region === 'remote') {
    query.set('remote', 'eq.true');
  }

  if (source === 'hn' || source === 'ats') {
    query.set('source_type', `eq.${source}`);
  }

  if (q.length > 0) {
    const pattern = `*${q}*`;
    query.set(
      'or',
      `(title.ilike.${pattern},company_name.ilike.${pattern},location.ilike.${pattern},description.ilike.${pattern})`,
    );
  }

  const endpoint = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/jobs?${query.toString()}`;

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Prefer: 'count=exact',
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return jsonResponse(
        {
          mode: 'supabase',
          error: 'Failed to query jobs from Supabase',
          status: res.status,
          detail: detail.slice(0, 240),
        },
        502,
      );
    }

    const rows = (await res.json()) as DbJobRow[];
    const total = parseContentRangeTotal(res.headers.get('content-range'), rows.length);

    const jobs = rows.map((row) => ({
      id: row.external_id || row.id,
      company: row.company_name,
      title: row.title,
      location: row.location,
      salary: row.salary,
      salaryMinUsd: row.salary_min_usd,
      salaryMaxUsd: row.salary_max_usd,
      remote: row.remote,
      indiaOnSite: row.india_on_site,
      indiaFriendly: row.india_friendly,
      ycBacked: row.yc_backed,
      contactEmail: row.contact_email,
      link: row.link,
      sourceUrl: row.source_url,
      source: row.source,
      sourceType: row.source_type === 'hn' ? 'hn' : 'ats',
      postedAt: row.posted_at,
      skills: row.skills ?? [],
      requiredSkills: row.required_skills ?? [],
      niceToHaveSkills: row.nice_to_have_skills ?? [],
      minYoe: row.min_yoe,
      maxYoe: row.max_yoe,
      text: row.description,
    }));

    return jsonResponse(
      {
        mode: 'supabase',
        total,
        count: jobs.length,
        limit,
        offset,
        filters: { q, region, source },
        jobs,
      },
      200,
      { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected upstream error';
    return jsonResponse({ mode: 'supabase', error: message }, 502);
  }
}
