# JobPilot — Honest Resume Reality Check & Real Startup Hiring Platform

Drop your PDF resume with no signup and get an honest read in seconds: what roles you actually fit, your top missing skills ranked by live market demand, a fact-locked bullet rewrite lab, a shareable report card, and ~1,000 real startup roles refreshed from 30 verified ATS boards (Greenhouse, Lever, Ashby) + Hacker News “Who is hiring?”.

**Live:** [https://sajal-malhotra.github.io/jobpilot/](https://sajal-malhotra.github.io/jobpilot/)

---

## Platform Architecture (Two Modes)

JobPilot runs cleanly in **Zero-Config Static Mode** (GitHub Pages today) and scales seamlessly into **Full Platform Mode** (Vercel + Supabase Postgres/`pgvector` + Resend + optional Gemini Flash offline enrichment) as soon as environment variables are added.

| Layer | Files | Purpose |
|---|---|---|
| **Local PDF & Reality Check** | `src/lib/pdfParser.ts`, `src/lib/realityCheck.ts`, `src/components/RealityCheckView.tsx` | 100% in-browser `pdfjs-dist` extraction, deterministic matching, interactive skill simulator, and 1200×675 canvas PNG report card |
| **Multi-Source Legal Ingestion** | `scripts/fetch-jobs.mjs`, `scripts/enrich-jobs.mjs`, `scripts/startup-boards.json` | Pulls real engineering/AI/data/product roles from HN Who's Hiring + 30 Greenhouse/Lever/Ashby boards; splits required vs nice-to-have skills & YOE offline |
| **Fact-Locked Bullet Lab** | `src/components/BulletRewriteModal.tsx` | Rewrites weak bullets into Google X-Y-Z format strictly from user-supplied facts, flagging AI fluff words |
| **Live Feed & Digest** | `src/components/LiveFeedView.tsx`, `src/components/DigestCard.tsx`, `src/components/JobDetailSheet.tsx` | Filter by India, Remote, Source (`HN Direct` / `ATS`), Direct Email, YC; draft short proof-first pitches; opt into Honest Match Digests |
| **Hiring Index & Founder Portal** | `src/components/MarketIndexView.tsx`, `src/components/FounderPortalView.tsx` | Live State of Startup Hiring data report + two-sided Founder Claim & domain verification workflow |
| **Postgres + Serverless API** | `supabase/migrations/001_init.sql`, `api/*`, `vercel.json`, `.env.example` | Postgres + `pgvector` schema with RLS, `/api/jobs`, `/api/r/[slug]` dynamic OG cards, `/api/digest/*` Resend cron, `/api/startups/claim` |
| **Anti-Spam Chrome Extension** | `extension/` | Manifest V3 companion for Greenhouse, Lever & Ashby showing your stack fit & missing skills locally (`storage` permission only; zero auto-apply) |

---

## Local Development & Verification

```bash
npm install
npm run fetch-jobs   # pulls ~1,000 live roles from HN + 30 ATS boards into public/jobs.json
npm run enrich-jobs  # extracts required vs nice-to-have skills & YOE offline
npm run dev          # starts Vite at http://localhost:5173
```

### Quality Gates

```bash
npm run lint         # oxlint (0 warnings)
npm run build        # fetch-jobs + enrich-jobs + tsc -b + vite build
npm run verify       # automated platform verification suite
```

---

## Deploying Full Platform Mode (Vercel + Supabase + Resend)

1. Create a Supabase project and run [`supabase/migrations/001_init.sql`](supabase/migrations/001_init.sql).
2. Copy [`.env.example`](.env.example) into Vercel Project Environment Variables (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `DIGEST_CRON_SECRET`, `VITE_API_BASE_URL`, optional `GEMINI_API_KEY`).
3. Deploy the repository to Vercel — [`vercel.json`](vercel.json) automatically configures `/api/*`, `/r/:slug` Open Graph share cards, SPA routing, and the daily `04:00 UTC` Resend match digest cron.

---

## Chrome Extension (Load Unpacked)

See [`extension/README.md`](extension/README.md) to install the anti-spam Greenhouse/Lever/Ashby fit companion in 30 seconds.

## License

MIT
