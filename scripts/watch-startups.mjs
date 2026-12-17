#!/usr/bin/env node
/**
 * Daily Startup Hiring Watcher for JobPilot (zero-dependency Node ESM).
 *
 * Reads `scripts/watched-startups.json` (exported from JobPilot's Startup leads tab),
 * polls each startup's public Greenhouse, Lever, or Ashby board, diffs against
 * `scripts/watched-startups-state.json`, and sends a Telegram alert when new
 * engineering or internship openings appear (when TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID are set).
 *
 * Usage:
 *   node scripts/watch-startups.mjs
 *   node scripts/watch-startups.mjs --dry-run
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = resolve(__dirname, 'watched-startups.json');
const STATE_PATH = resolve(__dirname, 'watched-startups-state.json');
const DRY_RUN = process.argv.includes('--dry-run');

const INTERNSHIP_RE = /\b(intern|internship|co-op|coop|trainee|summer analyst)\b/i;
const ENGINEERING_RE =
  /\b(engineer|developer|swe|sre|devops|architect|scientist|frontend|backend|fullstack|full-stack|mobile|ios|android|security|infrastructure|platform|software|ml|ai|data|systems|research)\b/i;
const STRICT_NON_ENG_RE =
  /\b(account executive|sales|recruiter|people ops|marketing|legal|finance|customer success|support engineer|product designer|brand designer)\b/i;

function isRelevantRole(title, internshipsOnly) {
  const isInternship = INTERNSHIP_RE.test(title);
  if (internshipsOnly) return { keep: isInternship, isInternship };
  if (isInternship) return { keep: true, isInternship: true };
  if (STRICT_NON_ENG_RE.test(title)) return { keep: false, isInternship: false };
  return { keep: ENGINEERING_RE.test(title), isInternship: false };
}

async function fetchBoardOpenings(entry) {
  const { ats, slug, internshipsOnly = false } = entry;
  let url = '';
  if (ats === 'greenhouse') {
    url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs`;
  } else if (ats === 'lever') {
    url = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;
  } else if (ats === 'ashby') {
    url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`;
  } else {
    throw new Error(`Unsupported ATS "${ats}"`);
  }

  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'JobPilot-StartupWatch/1.0' },
  });
  if (!res.ok) {
    throw new Error(`${ats} (${slug}) returned HTTP ${res.status}`);
  }
  const data = await res.json();
  const openings = [];

  if (ats === 'greenhouse') {
    for (const j of data?.jobs ?? []) {
      const title = String(j?.title ?? '').trim();
      if (!title) continue;
      const rel = isRelevantRole(title, internshipsOnly);
      if (!rel.keep) continue;
      openings.push({
        id: `gh:${j.id}`,
        title,
        location: j?.location?.name ?? 'Location unlisted',
        url: j?.absolute_url ?? `https://boards.greenhouse.io/${slug}`,
        isInternship: rel.isInternship,
      });
    }
  } else if (ats === 'lever') {
    for (const j of Array.isArray(data) ? data : []) {
      const title = String(j?.text ?? '').trim();
      if (!title) continue;
      const rel = isRelevantRole(title, internshipsOnly);
      if (!rel.keep) continue;
      openings.push({
        id: `lv:${j.id}`,
        title,
        location: j?.categories?.location ?? 'Location unlisted',
        url: j?.hostedUrl ?? j?.applyUrl ?? `https://jobs.lever.co/${slug}`,
        isInternship: rel.isInternship,
      });
    }
  } else if (ats === 'ashby') {
    for (const j of data?.jobs ?? []) {
      const title = String(j?.title ?? '').trim();
      if (!title) continue;
      const rel = isRelevantRole(title, internshipsOnly);
      if (!rel.keep) continue;
      openings.push({
        id: `ab:${j.id}`,
        title,
        location: j?.location ?? 'Location unlisted',
        url: j?.jobUrl ?? j?.applyUrl ?? `https://jobs.ashbyhq.com/${slug}`,
        isInternship: rel.isInternship,
      });
    }
  }

  return openings;
}

async function sendTelegramAlert(message) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) {
    console.log('[watch-startups] TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set — printing alert to stdout only.');
    console.log(message);
    return;
  }
  if (DRY_RUN) {
    console.log('[watch-startups] --dry-run enabled; skipping Telegram POST.');
    console.log(message);
    return;
  }

  const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: message.slice(0, 3900),
      disable_web_page_preview: true,
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Telegram sendMessage failed (${res.status}): ${errText}`);
  }
  console.log('[watch-startups] Telegram alert sent.');
}

async function main() {
  if (!existsSync(CONFIG_PATH)) {
    console.log('[watch-startups] No scripts/watched-startups.json found — nothing to check.');
    return;
  }

  const config = JSON.parse(readFileSync(CONFIG_PATH, 'utf-8'));
  const startups = Array.isArray(config?.startups) ? config.startups : [];
  if (startups.length === 0) {
    console.log('[watch-startups] watched-startups.json has 0 startups.');
    return;
  }

  const prevState = existsSync(STATE_PATH)
    ? JSON.parse(readFileSync(STATE_PATH, 'utf-8'))
    : { boards: {} };
  const nextBoards = { ...(prevState.boards ?? {}) };
  const newAlerts = [];
  let checked = 0;
  let errors = 0;

  for (const entry of startups) {
    const key = `${entry.ats}:${entry.slug}`;
    try {
      const openings = await fetchBoardOpenings(entry);
      checked += 1;
      const prevSeen = Array.isArray(nextBoards[key]?.seenIds) ? nextBoards[key].seenIds : [];
      const hasBaseline = prevSeen.length > 0;
      const seenSet = new Set(prevSeen);

      const newlyPosted = openings.filter((o) => !seenSet.has(o.id));
      for (const o of openings) seenSet.add(o.id);

      nextBoards[key] = {
        company: entry.company,
        lastCheckedAt: new Date().toISOString(),
        openCount: openings.length,
        seenIds: Array.from(seenSet).slice(-500),
      };

      if (hasBaseline && newlyPosted.length > 0) {
        newAlerts.push({ company: entry.company, openings: newlyPosted });
      }
      console.log(
        `[watch-startups] ${entry.company} (${key}): ${openings.length} relevant roles${
          hasBaseline ? ` · ${newlyPosted.length} new` : ' (baseline recorded)'
        }`,
      );
    } catch (err) {
      errors += 1;
      console.warn(`[watch-startups] WARN ${entry.company} (${key}): ${err.message}`);
    }
  }

  if (!DRY_RUN) {
    writeFileSync(
      STATE_PATH,
      `${JSON.stringify({ updatedAt: new Date().toISOString(), boards: nextBoards }, null, 2)}\n`,
      'utf-8',
    );
  }

  console.log(`[watch-startups] Done: checked ${checked}, new alerts ${newAlerts.length}, errors ${errors}.`);

  if (newAlerts.length > 0) {
    const lines = ['JobPilot Startup Watch — New openings detected:', ''];
    for (const group of newAlerts) {
      lines.push(`${group.company}:`);
      for (const role of group.openings.slice(0, 6)) {
        const tag = role.isInternship ? '[Intern] ' : '';
        lines.push(`- ${tag}${role.title} (${role.location}) -> ${role.url}`);
      }
      lines.push('');
    }
    await sendTelegramAlert(lines.join('\n').trim());
  }
}

main().catch((err) => {
  console.error('[watch-startups] Fatal error:', err);
  process.exit(1);
});
