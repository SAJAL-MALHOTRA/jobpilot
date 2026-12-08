// GET | POST /api/digest/send
// Protected by Authorization: Bearer ${DIGEST_CRON_SECRET} (Vercel Cron uses GET).
// Loads active subscribers + open jobs posted in the last 24h, computes Strong Fits,
// strictly SKIPS any subscriber with 0 Strong Fits (never sends filler emails),
// and sends crisp plain-text editorial dispatches via Resend REST API.

interface SubscriberRow {
  id: string;
  email: string;
  skills: string[] | null;
  roles: string[] | null;
  region: 'all' | 'india' | 'india_global' | 'remote';
  frequency: 'daily' | 'twice_weekly';
  last_sent_at: string | null;
  unsubscribe_token: string;
}

interface RecentJobRow {
  id: string;
  external_id: string;
  company_name: string;
  title: string;
  location: string;
  salary: string;
  remote: boolean;
  india_on_site: boolean;
  india_friendly: boolean;
  contact_email: string;
  link: string;
  source_url: string;
  source: string;
  posted_at: string;
  skills: string[] | null;
  required_skills: string[] | null;
}

interface ScoredDigestJob {
  job: RecentJobRow;
  score: number;
  matchedSkills: string[];
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function isAuthorized(request: Request): boolean {
  const expected = process.env.DIGEST_CRON_SECRET?.trim() || process.env.CRON_SECRET?.trim();
  if (!expected) return false;
  const authHeader = request.headers.get('authorization')?.trim() ?? '';
  if (!authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice('Bearer '.length).trim();
  return constantTimeEquals(provided, expected);
}

function isDueForDigest(subscriber: SubscriberRow, nowMs: number): boolean {
  if (!subscriber.last_sent_at) return true;
  const lastMs = Date.parse(subscriber.last_sent_at);
  if (!Number.isFinite(lastMs)) return true;
  const elapsedHours = (nowMs - lastMs) / (1000 * 60 * 60);
  const minHours = subscriber.frequency === 'twice_weekly' ? 72 : 20;
  return elapsedHours >= minHours;
}

function matchesRegion(job: RecentJobRow, region: SubscriberRow['region']): boolean {
  if (region === 'india') return job.india_on_site;
  if (region === 'india_global') return job.india_friendly;
  if (region === 'remote') return job.remote;
  return true;
}

function findStrongFits(subscriber: SubscriberRow, jobs: RecentJobRow[]): ScoredDigestJob[] {
  const userSkills = (subscriber.skills ?? []).map((s) => s.toLowerCase().trim()).filter(Boolean);
  const userSkillSet = new Set(userSkills);
  const userRoles = (subscriber.roles ?? []).map((r) => r.toLowerCase().trim()).filter(Boolean);

  const strongFits: ScoredDigestJob[] = [];

  for (const job of jobs) {
    if (!matchesRegion(job, subscriber.region)) continue;

    const targetSkills =
      job.required_skills && job.required_skills.length > 0
        ? job.required_skills
        : (job.skills ?? []);

    const matchedSkills = targetSkills.filter((skill) => userSkillSet.has(skill.toLowerCase()));
    const titleLower = job.title.toLowerCase();
    const roleMatched =
      userRoles.length > 0 &&
      userRoles.some((role) => {
        const tokens = role.split(/\s+/).filter((t) => t.length >= 3);
        return titleLower.includes(role) || (tokens.length > 0 && tokens.every((t) => titleLower.includes(t)));
      });

    let score = 0;
    if (targetSkills.length > 0) {
      const overlapRatio = matchedSkills.length / targetSkills.length;
      score = Math.round(overlapRatio * 75) + (roleMatched ? 20 : 0) + Math.min(matchedSkills.length * 3, 15);
    } else if (roleMatched) {
      score = 68;
    }

    // Strong Fit bar: meaningful overlap (score >= 70) and at least 2 matched skills (or role match + 1 skill)
    const qualifies =
      score >= 70 &&
      (matchedSkills.length >= 2 || (roleMatched && matchedSkills.length >= 1) || (targetSkills.length === 1 && matchedSkills.length === 1 && roleMatched));

    if (qualifies) {
      strongFits.push({ job, score: Math.min(100, score), matchedSkills });
    }
  }

  strongFits.sort((a, b) => b.score - a.score);
  return strongFits.slice(0, 8);
}

function buildPlainTextEmail(
  subscriber: SubscriberRow,
  matches: ScoredDigestJob[],
  appUrl: string,
  dateLabel: string,
): { subject: string; text: string } {
  const count = matches.length;
  const subject = `JobPilot Dispatch (${dateLabel}): ${count} new Strong Fit ${count === 1 ? 'role' : 'roles'}`;

  const lines: string[] = [
    `JOBPILOT · DAILY STRONG-FIT DISPATCH`,
    `Date: ${dateLabel} · Region: ${subscriber.region}`,
    `============================================================`,
    ``,
    `${count} verified startup ${count === 1 ? 'role posted' : 'roles posted'} in the last 24 hours matched your stack.`,
    `We only send this dispatch when real Strong Fits appear — zero filler.`,
    ``,
  ];

  matches.forEach((item, idx) => {
    const { job, matchedSkills } = item;
    const applyTarget = job.link || job.source_url || appUrl;
    const metaParts = [job.location || (job.remote ? 'Remote' : 'Location on listing')];
    if (job.salary) metaParts.push(job.salary);
    if (job.source) metaParts.push(job.source);

    lines.push(`${idx + 1}. ${job.company_name} — ${job.title}`);
    lines.push(`   ${metaParts.join(' · ')}`);
    if (matchedSkills.length > 0) {
      lines.push(`   Matched stack: ${matchedSkills.join(', ')}`);
    }
    if (job.contact_email) {
      lines.push(`   Direct contact: ${job.contact_email}`);
    }
    lines.push(`   Apply / source: ${applyTarget}`);
    lines.push(``);
  });

  lines.push(`------------------------------------------------------------`);
  lines.push(`Open full Career Reality Check: ${appUrl}`);
  lines.push(`Manage or pause alerts by replying with token: ${subscriber.unsubscribe_token.slice(0, 12)}`);

  return { subject, text: lines.join('\n') };
}

async function handleDigestRun(request: Request): Promise<Response> {
  if (!isAuthorized(request)) {
    return jsonResponse({ ok: false, error: 'Unauthorized: invalid or missing Bearer token' }, 401);
  }

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.DIGEST_FROM_EMAIL?.trim() || 'JobPilot <digest@jobpilot.example.com>';
  const appUrl = (process.env.PUBLIC_APP_URL?.trim() || new URL(request.url).origin).replace(/\/$/, '');

  if (!supabaseUrl || !serviceKey) {
    return jsonResponse(
      { ok: false, skipped: true, reason: 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not configured' },
      200,
    );
  }

  if (!resendApiKey) {
    return jsonResponse(
      { ok: false, skipped: true, reason: 'RESEND_API_KEY is not configured' },
      200,
    );
  }

  const baseSupabase = supabaseUrl.replace(/\/$/, '');
  const nowMs = Date.now();
  const sinceIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
  const dateLabel = new Date(nowMs).toISOString().slice(0, 10);

  const supabaseHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };

  try {
    const [subsRes, jobsRes] = await Promise.all([
      fetch(
        `${baseSupabase}/rest/v1/digest_subscriptions?active=eq.true&select=id,email,skills,roles,region,frequency,last_sent_at,unsubscribe_token`,
        { headers: supabaseHeaders, signal: AbortSignal.timeout(10_000) },
      ),
      fetch(
        `${baseSupabase}/rest/v1/jobs?closed_at=is.null&posted_at=gte.${encodeURIComponent(sinceIso)}&order=posted_at.desc&limit=500&select=id,external_id,company_name,title,location,salary,remote,india_on_site,india_friendly,contact_email,link,source_url,source,posted_at,skills,required_skills`,
        { headers: supabaseHeaders, signal: AbortSignal.timeout(10_000) },
      ),
    ]);

    if (!subsRes.ok || !jobsRes.ok) {
      return jsonResponse(
        {
          ok: false,
          error: 'Failed to load subscribers or recent jobs from Supabase',
          subscribersStatus: subsRes.status,
          jobsStatus: jobsRes.status,
        },
        502,
      );
    }

    const subscribers = (await subsRes.json()) as SubscriberRow[];
    const recentJobs = (await jobsRes.json()) as RecentJobRow[];

    let sentCount = 0;
    let skippedZeroStrongFits = 0;
    let skippedCadence = 0;
    const errors: string[] = [];

    for (const subscriber of subscribers) {
      if (!isDueForDigest(subscriber, nowMs)) {
        skippedCadence += 1;
        continue;
      }

      const strongFits = findStrongFits(subscriber, recentJobs);
      // Never send filler emails when there are 0 Strong Fits
      if (strongFits.length === 0) {
        skippedZeroStrongFits += 1;
        continue;
      }

      const { subject, text } = buildPlainTextEmail(subscriber, strongFits, appUrl, dateLabel);

      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [subscriber.email],
          subject,
          text,
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!resendRes.ok) {
        const detail = await resendRes.text().catch(() => '');
        errors.push(`resend_${resendRes.status}:${subscriber.id}:${detail.slice(0, 80)}`);
        continue;
      }

      sentCount += 1;

      // Record dispatch timestamp
      await fetch(`${baseSupabase}/rest/v1/digest_subscriptions?id=eq.${encodeURIComponent(subscriber.id)}`, {
        method: 'PATCH',
        headers: {
          ...supabaseHeaders,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({ last_sent_at: new Date(nowMs).toISOString() }),
        signal: AbortSignal.timeout(6_000),
      }).catch(() => undefined);
    }

    return jsonResponse({
      ok: true,
      since: sinceIso,
      recentJobsCount: recentJobs.length,
      subscribersChecked: subscribers.length,
      sentCount,
      skippedZeroStrongFits,
      skippedCadence,
      errors,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected digest dispatch error';
    return jsonResponse({ ok: false, error: message }, 502);
  }
}

export async function GET(request: Request): Promise<Response> {
  return handleDigestRun(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleDigestRun(request);
}
