#!/usr/bin/env node
// Automated Platform Verification Suite for JobPilot
// Uses only Node built-ins (node:assert/strict, node:fs/promises, node:path, node:url).

import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const results = [];

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function runCheck(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, status: 'PASS', detail: detail || '' });
  } catch (err) {
    results.push({
      name,
      status: 'FAIL',
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

// 1. Verify public/jobs.json
await runCheck('public/jobs.json integrity (>= 500 real jobs)', async () => {
  const jobsPath = path.join(ROOT, 'public', 'jobs.json');
  assert.equal(await fileExists(jobsPath), true, 'public/jobs.json does not exist');

  const raw = await readFile(jobsPath, 'utf8');
  const data = JSON.parse(raw);

  assert.equal(typeof data, 'object', 'public/jobs.json must parse to an object');
  assert.ok(Array.isArray(data.jobs), 'public/jobs.json must contain a jobs array');
  assert.ok(
    data.jobs.length >= 500,
    `Expected >= 500 jobs in public/jobs.json, found ${data.jobs.length}`
  );

  const seenIds = new Set();
  for (let i = 0; i < data.jobs.length; i += 1) {
    const job = data.jobs[i];
    const ctx = `jobs[${i}] (${job?.id ?? 'unknown'})`;

    assert.equal(typeof job.id, 'string', `${ctx}: id must be a string`);
    assert.ok(job.id.trim().length > 0, `${ctx}: id must be non-empty`);
    assert.ok(!seenIds.has(job.id), `${ctx}: duplicate job id "${job.id}"`);
    seenIds.add(job.id);

    assert.equal(typeof job.company, 'string', `${ctx}: company must be a string`);
    assert.ok(job.company.trim().length > 0, `${ctx}: company must be non-empty`);

    assert.equal(typeof job.title, 'string', `${ctx}: title must be a string`);
    assert.ok(job.title.trim().length > 0, `${ctx}: title must be non-empty`);

    assert.equal(typeof job.sourceUrl, 'string', `${ctx}: sourceUrl must be a string`);
    assert.ok(
      job.sourceUrl.startsWith('https://'),
      `${ctx}: sourceUrl must start with https:// (got "${job.sourceUrl}")`
    );
    let parsedUrl;
    try {
      parsedUrl = new URL(job.sourceUrl);
    } catch {
      assert.fail(`${ctx}: sourceUrl is not a valid URL ("${job.sourceUrl}")`);
    }
    assert.equal(parsedUrl.protocol, 'https:', `${ctx}: sourceUrl protocol must be https:`);

    assert.ok(Array.isArray(job.skills), `${ctx}: skills must be an array`);
    for (let s = 0; s < job.skills.length; s += 1) {
      assert.equal(typeof job.skills[s], 'string', `${ctx}: skills[${s}] must be a string`);
      assert.ok(job.skills[s].trim().length > 0, `${ctx}: skills[${s}] must be non-empty`);
    }

    if (job.contactEmail) {
      assert.equal(
        /(?:noreply|no-reply|privacy|accommodations?|accessibility|gdpr|legal|eeo)/i.test(job.contactEmail),
        false,
        `${ctx}: blocked non-hiring contactEmail "${job.contactEmail}"`,
      );
    }
  }

  if (data.stats) {
    assert.equal(
      data.stats.hnCount + data.stats.atsCount,
      data.jobs.length,
      `stats mismatch: hnCount(${data.stats.hnCount}) + atsCount(${data.stats.atsCount}) !== jobs.length(${data.jobs.length})`,
    );
  }

  return `${data.jobs.length} valid jobs verified`;
});

// 2. Verify scripts/startup-boards.json
await runCheck('scripts/startup-boards.json unique (ats, slug) pairs', async () => {
  const boardsPath = path.join(ROOT, 'scripts', 'startup-boards.json');
  assert.equal(await fileExists(boardsPath), true, 'scripts/startup-boards.json does not exist');

  const raw = await readFile(boardsPath, 'utf8');
  const boards = JSON.parse(raw);

  assert.ok(Array.isArray(boards), 'startup-boards.json must be a JSON array');
  assert.ok(boards.length > 0, 'startup-boards.json must not be empty');

  const seen = new Set();
  for (let i = 0; i < boards.length; i += 1) {
    const board = boards[i];
    assert.equal(typeof board.ats, 'string', `boards[${i}].ats must be a string`);
    assert.ok(board.ats.trim().length > 0, `boards[${i}].ats must be non-empty`);
    assert.equal(typeof board.slug, 'string', `boards[${i}].slug must be a string`);
    assert.ok(board.slug.trim().length > 0, `boards[${i}].slug must be non-empty`);

    const key = `${board.ats.trim().toLowerCase()}::${board.slug.trim().toLowerCase()}`;
    assert.ok(!seen.has(key), `Duplicate (ats, slug) pair found: ${key}`);
    seen.add(key);
  }

  return `${boards.length} unique startup boards verified`;
});

// 3. Verify extension/manifest.json (MV3, minimal permissions, valid content_scripts)
await runCheck('extension/manifest.json Manifest V3 & minimal permissions', async () => {
  const manifestPath = path.join(ROOT, 'extension', 'manifest.json');
  assert.equal(await fileExists(manifestPath), true, 'extension/manifest.json does not exist');

  const raw = await readFile(manifestPath, 'utf8');
  const manifest = JSON.parse(raw);

  assert.equal(manifest.manifest_version, 3, 'manifest_version must be 3');
  assert.ok(
    typeof manifest.name === 'string' && manifest.name.trim().length > 0,
    'manifest.name must be non-empty'
  );
  assert.ok(Array.isArray(manifest.permissions), 'manifest.permissions must be an array');
  assert.deepEqual(
    manifest.permissions,
    ['storage'],
    `manifest.permissions must be strictly ["storage"], got ${JSON.stringify(manifest.permissions)}`
  );
  assert.equal(
    manifest.host_permissions,
    undefined,
    'manifest must not request broad host_permissions'
  );

  assert.ok(
    Array.isArray(manifest.content_scripts) && manifest.content_scripts.length > 0,
    'manifest.content_scripts must be a non-empty array'
  );

  const primaryScript = manifest.content_scripts[0];
  assert.ok(
    Array.isArray(primaryScript.js) && primaryScript.js.includes('content.js'),
    'content_scripts[0].js must include "content.js"'
  );
  assert.ok(
    Array.isArray(primaryScript.matches) && primaryScript.matches.length >= 4,
    'content_scripts[0].matches must cover Greenhouse, Lever, and Ashby'
  );

  const requiredPatterns = [
    'https://boards.greenhouse.io/*',
    'https://job-boards.greenhouse.io/*',
    'https://jobs.lever.co/*',
    'https://jobs.ashbyhq.com/*',
  ];
  for (const pattern of requiredPatterns) {
    assert.ok(
      primaryScript.matches.includes(pattern),
      `content_scripts[0].matches missing required pattern: ${pattern}`
    );
  }

  assert.equal(
    await fileExists(path.join(ROOT, 'extension', 'content.js')),
    true,
    'extension/content.js referenced by manifest does not exist'
  );
  assert.equal(
    manifest.action?.default_popup,
    'popup.html',
    'manifest.action.default_popup must be "popup.html"'
  );
  assert.equal(
    await fileExists(path.join(ROOT, 'extension', 'popup.html')),
    true,
    'extension/popup.html referenced by manifest does not exist'
  );

  return 'MV3 valid · permissions=["storage"] · 4 ATS match patterns';
});

// 4. Verify supabase/migrations/001_init.sql (if present)
const migrationPath = path.join(ROOT, 'supabase', 'migrations', '001_init.sql');
if (await fileExists(migrationPath)) {
  await runCheck('supabase/migrations/001_init.sql schema & RLS', async () => {
    const sql = await readFile(migrationPath, 'utf8');
    assert.ok(/create\s+table/i.test(sql), '001_init.sql must contain CREATE TABLE definitions');
    assert.ok(
      /enable\s+row\s+level\s+security/i.test(sql),
      '001_init.sql must enable Row Level Security (enable row level security)'
    );
    const tableCount = (sql.match(/create\s+table/gi) || []).length;
    const rlsCount = (sql.match(/enable\s+row\s+level\s+security/gi) || []).length;
    return `${tableCount} table(s), ${rlsCount} RLS statement(s) verified`;
  });
} else {
  results.push({
    name: 'supabase/migrations/001_init.sql schema & RLS',
    status: 'SKIP',
    detail: 'File not present yet',
  });
}

// 5. Verify index.html contains zero old hype strings
await runCheck('index.html free of legacy hype copy', async () => {
  const indexPath = path.join(ROOT, 'index.html');
  assert.equal(await fileExists(indexPath), true, 'index.html does not exist');

  const html = await readFile(indexPath, 'utf8');
  const bannedStrings = [
    '80% response',
    '43K+',
    '4,850+',
    'Autonomous Reverse Recruiter',
  ];

  const lowerHtml = html.toLowerCase();
  for (const phrase of bannedStrings) {
    assert.equal(
      lowerHtml.includes(phrase.toLowerCase()),
      false,
      `index.html contains banned legacy hype string: "${phrase}"`
    );
  }

  return `${bannedStrings.length} legacy hype strings confirmed absent`;
});

// Print summary
console.log('\nJobPilot Platform Verification Suite');
console.log('====================================');
let failedCount = 0;
let passedCount = 0;
let skippedCount = 0;

for (const r of results) {
  if (r.status === 'PASS') passedCount += 1;
  else if (r.status === 'SKIP') skippedCount += 1;
  else failedCount += 1;

  const detailSuffix = r.detail ? ` — ${r.detail}` : '';
  console.log(`[${r.status}] ${r.name}${detailSuffix}`);
}

console.log('------------------------------------');
console.log(`Summary: ${passedCount} passed, ${skippedCount} skipped, ${failedCount} failed\n`);

if (failedCount > 0) {
  process.exit(1);
}
process.exit(0);
