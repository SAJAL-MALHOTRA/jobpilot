// GET /api/r/[slug] (rewritten from /r/:slug)
// Returns:
//   - ?format=svg -> 1200x630 Honest Paper newspaper clipping SVG card (image/svg+xml)
//   - default     -> Editorial HTML page with Open Graph tags pointing og:image to ?format=svg

interface MissingSkillSnapshot {
  skill: string;
  demandCount?: number;
  demandPct?: number;
  unlocksCount?: number;
}

interface RealityCheckSnapshot {
  short_slug: string;
  edition_number: string;
  role: string;
  verdict_headline: string;
  verdict_subline: string;
  share_one_liner: string;
  strong_fit_count: number;
  good_fit_count: number;
  total_jobs_scanned: number;
  top_missing_skills: MissingSkillSnapshot[];
  created_at?: string;
}

function escapeXml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) {
        break;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  // Append ellipsis if text exceeded maxLines
  const consumedWords = lines.join(' ').split(/\s+/).length;
  if (consumedWords < words.length && lines.length > 0) {
    const lastIdx = lines.length - 1;
    lines[lastIdx] = `${lines[lastIdx].slice(0, Math.max(0, maxCharsPerLine - 1)).trimEnd()}…`;
  }

  return lines;
}

function extractSlug(requestUrl: URL): string {
  const paramSlug = requestUrl.searchParams.get('slug');
  if (paramSlug) return paramSlug.trim().toLowerCase();
  const segments = requestUrl.pathname.split('/').filter(Boolean);
  const last = segments[segments.length - 1] ?? '';
  return last.trim().toLowerCase();
}

function resolveOrigin(request: Request): string {
  const configured = process.env.PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');
  return new URL(request.url).origin;
}

async function fetchSnapshot(slug: string): Promise<{
  mode: 'supabase' | 'unconfigured';
  snapshot: RealityCheckSnapshot | null;
}> {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.VITE_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !supabaseKey) {
    return {
      mode: 'unconfigured',
      snapshot: {
        short_slug: slug,
        edition_number: 'LIVE',
        role: 'Software Engineer',
        verdict_headline: 'JobPilot Career Reality Check',
        verdict_subline:
          'Audited directly against live Hacker News Who is Hiring threads and verified startup ATS boards.',
        share_one_liner:
          'Honest, deterministic skill-gap analysis against real startup engineering roles.',
        strong_fit_count: 0,
        good_fit_count: 0,
        total_jobs_scanned: 0,
        top_missing_skills: [],
      },
    };
  }

  const endpoint = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/reality_checks?short_slug=eq.${encodeURIComponent(slug)}&limit=1`;
  const res = await fetch(endpoint, {
    method: 'GET',
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
    },
    signal: AbortSignal.timeout(8_000),
  });

  if (!res.ok) {
    return { mode: 'supabase', snapshot: null };
  }

  const rows = (await res.json()) as RealityCheckSnapshot[];
  return { mode: 'supabase', snapshot: rows[0] ?? null };
}

function renderClippingSvg(snapshot: RealityCheckSnapshot): string {
  const editionLabel = escapeXml(`EDITION #${snapshot.edition_number || '001'}`);
  const roleLabel = escapeXml((snapshot.role || 'Software Engineer').toUpperCase());
  const headlineLines = wrapText(snapshot.verdict_headline || 'Career Reality Check', 38, 2);
  const sublineLines = wrapText(
    snapshot.verdict_subline || snapshot.share_one_liner || 'Audited against verified startup roles.',
    78,
    2,
  );

  const missingSkills = Array.isArray(snapshot.top_missing_skills)
    ? snapshot.top_missing_skills
        .map((item) => (typeof item === 'string' ? item : item?.skill))
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .slice(0, 4)
    : [];

  let pillCursorX = 88;
  const skillPillsSvg = missingSkills
    .map((skill) => {
      const safe = escapeXml(skill.slice(0, 22));
      const pillWidth = Math.max(108, safe.length * 10 + 36);
      if (pillCursorX + pillWidth > 1112) return '';
      const x = pillCursorX;
      pillCursorX += pillWidth + 12;
      return `
        <rect x="${x}" y="478" width="${pillWidth}" height="34" rx="4" fill="#FEF3EC" stroke="#E2DDD3" stroke-width="1"/>
        <text x="${x + pillWidth / 2}" y="500" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14" font-weight="600" fill="#9A3412">${safe}</text>
      `;
    })
    .join('');

  const headlineTspans = headlineLines
    .map(
      (line, idx) =>
        `<tspan x="88" dy="${idx === 0 ? 0 : 54}">${escapeXml(line)}</tspan>`,
    )
    .join('');

  const sublineY = headlineLines.length > 1 ? 268 : 226;
  const sublineTspans = sublineLines
    .map(
      (line, idx) =>
        `<tspan x="88" dy="${idx === 0 ? 0 : 28}">${escapeXml(line)}</tspan>`,
    )
    .join('');

  const strongCount = Number.isFinite(snapshot.strong_fit_count) ? snapshot.strong_fit_count : 0;
  const goodCount = Number.isFinite(snapshot.good_fit_count) ? snapshot.good_fit_count : 0;
  const scannedCount = Number.isFinite(snapshot.total_jobs_scanned) ? snapshot.total_jobs_scanned : 0;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${escapeXml(snapshot.verdict_headline)}">
  <rect width="1200" height="630" fill="#F7F5F0"/>
  <rect x="44" y="38" width="1112" height="554" rx="6" fill="#FDFBF7" stroke="#E2DDD3" stroke-width="1.5"/>

  <!-- Masthead -->
  <text x="88" y="88" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14" font-weight="700" letter-spacing="2" fill="#141413">JOBPILOT · CAREER REALITY CHECK</text>
  <text x="1112" y="88" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" font-weight="600" letter-spacing="1.4" fill="#78716C">${editionLabel} · ${roleLabel}</text>
  <line x1="88" y1="106" x2="1112" y2="106" stroke="#141413" stroke-width="2"/>
  <line x1="88" y1="112" x2="1112" y2="112" stroke="#E2DDD3" stroke-width="1"/>

  <!-- Editorial Headline -->
  <text x="88" y="178" font-family="Georgia, 'Times New Roman', serif" font-size="44" font-weight="700" fill="#141413">${headlineTspans}</text>

  <!-- Verdict Subline -->
  <text x="88" y="${sublineY}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="20" fill="#57534E">${sublineTspans}</text>

  <!-- Stat Ledger -->
  <rect x="88" y="330" width="320" height="106" rx="4" fill="#E8F3EC" stroke="#E2DDD3" stroke-width="1"/>
  <text x="112" y="362" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="700" letter-spacing="1.4" fill="#0F5132">STRONG FITS</text>
  <text x="112" y="416" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="44" font-weight="700" fill="#0F5132">${strongCount}</text>

  <rect x="440" y="330" width="320" height="106" rx="4" fill="#FFFFFF" stroke="#E2DDD3" stroke-width="1"/>
  <text x="464" y="362" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="700" letter-spacing="1.4" fill="#57534E">GOOD FITS</text>
  <text x="464" y="416" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="44" font-weight="700" fill="#141413">${goodCount}</text>

  <rect x="792" y="330" width="320" height="106" rx="4" fill="#FFFFFF" stroke="#E2DDD3" stroke-width="1"/>
  <text x="816" y="362" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="700" letter-spacing="1.4" fill="#57534E">LIVE ROLES SCANNED</text>
  <text x="816" y="416" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="44" font-weight="700" fill="#141413">${scannedCount}</text>

  <!-- Missing Skill Gaps -->
  ${
    missingSkills.length > 0
      ? `
  <text x="88" y="466" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="700" letter-spacing="1.4" fill="#9A3412">HIGHEST-LEVERAGE SKILL GAPS</text>
  ${skillPillsSvg}
  `
      : `
  <text x="88" y="486" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" fill="#57534E">ANONYMIZED VERDICT · DIRECTLY FROM LIVE HN &amp; STARTUP ATS BOARDS</text>
  `
  }

  <!-- Colophon -->
  <line x1="88" y1="538" x2="1112" y2="538" stroke="#E2DDD3" stroke-width="1"/>
  <text x="88" y="566" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" letter-spacing="1.2" fill="#78716C">100% LIVE STARTUP ROLES · ANONYMIZED SNAPSHOT · ZERO FABRICATED CLAIMS</text>
  <text x="1112" y="566" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="700" fill="#141413">/r/${escapeXml(snapshot.short_slug)}</text>
</svg>`;
}

function renderHtmlPage(snapshot: RealityCheckSnapshot, origin: string, found: boolean): string {
  const canonicalUrl = `${origin}/r/${encodeURIComponent(snapshot.short_slug)}`;
  const ogImageUrl = `${canonicalUrl}?format=svg`;
  const title = found
    ? `${snapshot.verdict_headline} — JobPilot Reality Check`
    : 'Edition Not Found — JobPilot Reality Check';
  const description =
    snapshot.share_one_liner ||
    snapshot.verdict_subline ||
    'Honest Career Reality Check audited against live startup roles.';

  const missingPillsHtml = (snapshot.top_missing_skills ?? [])
    .slice(0, 5)
    .map((item) => {
      const label = typeof item === 'string' ? item : item.skill;
      if (!label) return '';
      const suffix =
        typeof item === 'object' && item.demandPct
          ? ` <span style="opacity:.75">${item.demandPct}%</span>`
          : '';
      return `<span class="gap-pill">${escapeXml(label)}${suffix}</span>`;
    })
    .filter(Boolean)
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeXml(title)}</title>
  <meta name="description" content="${escapeXml(description)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="JobPilot" />
  <meta property="og:title" content="${escapeXml(title)}" />
  <meta property="og:description" content="${escapeXml(description)}" />
  <meta property="og:url" content="${escapeXml(canonicalUrl)}" />
  <meta property="og:image" content="${escapeXml(ogImageUrl)}" />
  <meta property="og:image:type" content="image/svg+xml" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeXml(title)}" />
  <meta name="twitter:description" content="${escapeXml(description)}" />
  <meta name="twitter:image" content="${escapeXml(ogImageUrl)}" />
  <style>
    :root {
      color-scheme: light;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: #F7F5F0;
      color: #141413;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 32px 16px;
    }
    .sheet {
      width: 100%;
      max-width: 780px;
      background: #FDFBF7;
      border: 1px solid #E2DDD3;
      border-radius: 6px;
      padding: 36px 40px;
    }
    .masthead {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #57534E;
      padding-bottom: 14px;
      border-bottom: 2px solid #141413;
      margin-bottom: 28px;
    }
    .masthead strong { color: #141413; }
    h1 {
      font-family: Georgia, "Times New Roman", serif;
      font-size: clamp(28px, 4vw, 40px);
      line-height: 1.15;
      margin: 0 0 14px;
      color: #141413;
    }
    .subline {
      font-size: 17px;
      line-height: 1.55;
      color: #57534E;
      margin: 0 0 28px;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 14px;
      margin-bottom: 28px;
    }
    .stat {
      background: #FFFFFF;
      border: 1px solid #E2DDD3;
      border-radius: 4px;
      padding: 16px 18px;
    }
    .stat.strong {
      background: #E8F3EC;
      border-color: #C7E0D0;
    }
    .stat-label {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #57534E;
      margin-bottom: 6px;
    }
    .stat.strong .stat-label, .stat.strong .stat-value { color: #0F5132; }
    .stat-value {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 32px;
      font-weight: 700;
      color: #141413;
    }
    .gaps {
      margin-bottom: 28px;
    }
    .gaps-label {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #9A3412;
      margin-bottom: 10px;
      font-weight: 700;
    }
    .gap-list {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .gap-pill {
      display: inline-block;
      background: #FEF3EC;
      color: #9A3412;
      border: 1px solid #E2DDD3;
      border-radius: 4px;
      padding: 6px 12px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      font-weight: 600;
    }
    .footer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-top: 22px;
      border-top: 1px solid #E2DDD3;
    }
    .colophon {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      color: #78716C;
    }
    .cta {
      display: inline-block;
      background: #141413;
      color: #FDFBF7;
      text-decoration: none;
      font-size: 14px;
      font-weight: 600;
      padding: 11px 18px;
      border-radius: 4px;
    }
    .cta:hover { background: #292524; }
  </style>
</head>
<body>
  <article class="sheet">
    <header class="masthead">
      <strong>JobPilot · Career Reality Check</strong>
      <span>Edition #${escapeXml(snapshot.edition_number || '001')} · ${escapeXml(snapshot.role || 'Software Engineer')}</span>
    </header>
    <h1>${escapeXml(snapshot.verdict_headline)}</h1>
    <p class="subline">${escapeXml(snapshot.verdict_subline || snapshot.share_one_liner)}</p>
    <section class="stats" aria-label="Reality Check counts">
      <div class="stat strong">
        <div class="stat-label">Strong Fits</div>
        <div class="stat-value">${snapshot.strong_fit_count}</div>
      </div>
      <div class="stat">
        <div class="stat-label">Good Fits</div>
        <div class="stat-value">${snapshot.good_fit_count}</div>
      </div>
      <div class="stat">
        <div class="stat-label">Live Roles Scanned</div>
        <div class="stat-value">${snapshot.total_jobs_scanned}</div>
      </div>
    </section>
    ${
      missingPillsHtml
        ? `<section class="gaps"><div class="gaps-label">Highest-Leverage Skill Gaps</div><div class="gap-list">${missingPillsHtml}</div></section>`
        : ''
    }
    <footer class="footer">
      <span class="colophon">Anonymized snapshot · Zero PII · Live HN &amp; ATS roles</span>
      <a class="cta" href="${escapeXml(origin)}/">Run your own Reality Check</a>
    </footer>
  </article>
</body>
</html>`;
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const slug = extractSlug(url);
  const wantSvg = url.searchParams.get('format') === 'svg';
  const origin = resolveOrigin(request);

  if (!slug || !/^[a-z0-9_-]{3,32}$/.test(slug)) {
    const fallback: RealityCheckSnapshot = {
      short_slug: 'invalid',
      edition_number: '404',
      role: 'Unknown',
      verdict_headline: 'Reality Check edition not found',
      verdict_subline: 'This share link is invalid or malformed.',
      share_one_liner: 'Run a fresh Career Reality Check against live startup roles.',
      strong_fit_count: 0,
      good_fit_count: 0,
      total_jobs_scanned: 0,
      top_missing_skills: [],
    };
    return new Response(wantSvg ? renderClippingSvg(fallback) : renderHtmlPage(fallback, origin, false), {
      status: 404,
      headers: {
        'Content-Type': wantSvg ? 'image/svg+xml; charset=utf-8' : 'text/html; charset=utf-8',
      },
    });
  }

  const { mode, snapshot } = await fetchSnapshot(slug);

  if (!snapshot) {
    const missing: RealityCheckSnapshot = {
      short_slug: slug,
      edition_number: '404',
      role: 'Archive',
      verdict_headline: 'Reality Check edition not found',
      verdict_subline: 'No anonymized verdict exists for this slug.',
      share_one_liner: 'Run a fresh Career Reality Check on JobPilot.',
      strong_fit_count: 0,
      good_fit_count: 0,
      total_jobs_scanned: 0,
      top_missing_skills: [],
    };
    return new Response(wantSvg ? renderClippingSvg(missing) : renderHtmlPage(missing, origin, false), {
      status: 404,
      headers: {
        'Content-Type': wantSvg ? 'image/svg+xml; charset=utf-8' : 'text/html; charset=utf-8',
      },
    });
  }

  const cacheHeader =
    mode === 'supabase'
      ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'
      : 'public, max-age=60';

  if (wantSvg) {
    return new Response(renderClippingSvg(snapshot), {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': cacheHeader,
      },
    });
  }

  return new Response(renderHtmlPage(snapshot, origin, true), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': cacheHeader,
    },
  });
}
