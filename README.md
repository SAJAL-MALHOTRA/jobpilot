# JobPilot — Local-First Resume Matcher & Startup Engineering Job Desk

Drop a PDF or plain-text resume with zero signup to match it locally in your browser against startup engineering roles fetched from public Greenhouse, Lever, and Ashby boards plus Hacker News "Who is hiring?".

**Live (Static GitHub Pages):** [https://sajal-malhotra.github.io/jobpilot/](https://sajal-malhotra.github.io/jobpilot/)

---

## What Works Live Today (Static GitHub Pages)

Every core candidate workflow runs 100% client-side with zero resume upload (`0` network POSTs on PDF drop — verifiable in DevTools → Network):

| Feature | Files | What It Actually Does Today |
|---|---|---|
| **Local PDF Match & Gap Demand** | `src/lib/pdfParser.ts`, `src/lib/resumeDetector.ts`, `src/lib/realityCheck.ts`, `src/components/RealityCheckView.tsx` | In-browser `pdfjs-dist` extraction (best with single-column English PDFs; flags scanned/multi-column/non-English PDFs), deterministic per-job scoring, live missing-skill demand over relevant roles, 1200×675 anonymized PNG card, and `#rc=` static share links |
| **Multi-Source Feed Ingestion** | `scripts/fetch-jobs.mjs`, `scripts/enrich-jobs.mjs`, `scripts/startup-boards.json`, `public/jobs.json` | Fetches public engineering/AI/data/product postings from `164` curated Greenhouse/Lever/Ashby slugs (`160` active in current snapshot, capped at 24–30 roles/board) + 2 recent HN "Who is hiring?" threads (`2,511` deduplicated roles in the Dec 8, 2026 snapshot: `326` HN + `2,185` ATS; `524` India on-site, `1,269` remote) |
| **Fact-Locked ATS Resume Tailor** | `src/lib/tailorEngine.ts`, `src/components/ResumeTailorView.tsx` | Adds missing keywords only when explicitly confirmed by the user, reorders verbatim bullets by overlap, and exports single-column Print-to-PDF, Markdown, and plaintext |
| **Interview Prep Bank** | `src/lib/interviewEngine.ts`, `src/components/InterviewPrepView.tsx` | `62` deterministic Senior/Staff technical questions across `28` primary domains (`56` gap/core + `6` system design; secondary skills clearly note adjacent domain aliases) + `4` job-context founder questions |
| **Offer & ESOP Calculator** | `src/lib/compEngine.ts`, `src/components/CompNegotiatorView.tsx` | Compares INR LPA and USD packages with stage dilution, fixed option strike exercise math (`max(0, paper*(1-dilution)*multiple - paper*strike%)`), editable illustrative Bear/Base/Bull multiples, editable manual FX reference rate, and posted-range salary benchmarks (hidden below `n=10`) |
| **Hiring Trends Index** | `src/components/MarketIndexView.tsx` | Live skill-frequency counts computed directly from `public/jobs.json` with `n=` sample sizes, snapshot date, posting-age count (`>30d`), and per-board cap disclosures |
| **Manual Outreach Drafts** | `src/lib/pitchBuilder.ts`, `src/components/JobDetailSheet.tsx` | Generates editable Day 0 / Day 4 / Day 9 copy-and-`mailto:` drafts locally (never sends emails automatically) |
| **Chrome Extension (Unpacked)** | `extension/` | Manifest V3 extension (`storage` permission only, 4 ATS patterns, local Shadow DOM badge). Available in this repo via **Load unpacked** — not published on the Chrome Web Store |

---

## Optional Backend (Supabase + Resend) — Not Live on GitHub Pages

The GitHub Pages deployment is strictly static and sets no backend, database, email, or checkout environment variables:

- **Email Match Digests (`api/digest/*`, `DigestCard.tsx`):** Coming soon on static hosting (plain-text format preview only; no emails are sent).
- **Founder Board Claims (`api/startups/claim.ts`, `FounderPortalView.tsx`):** Coming soon on static hosting (local preview only; submit public ATS boards via GitHub issues/PRs on `scripts/startup-boards.json`).
- **Paid Checkout (`PricingModal.tsx`):** No payment provider is connected on GitHub Pages — all local browser tools are unlocked free today.
- **Analytics (`src/lib/analytics.ts`):** Local `localStorage` event counts only (Plausible script is not loaded).

To self-host optional backend routes on Vercel + Supabase + Resend:

1. Create a Supabase project and apply [`supabase/migrations/001_init.sql`](supabase/migrations/001_init.sql).
2. Configure environment variables from [`.env.example`](.env.example) (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `DIGEST_CRON_SECRET`, `VITE_API_BASE_URL`).
3. Deploy to Vercel using [`vercel.json`](vercel.json).

---

## Local Development & Verification

```bash
npm install
npm run fetch-jobs   # pulls public roles from HN + 164 ATS boards into public/jobs.json
npm run enrich-jobs  # extracts required vs nice-to-have skills & YOE offline
npm run dev          # starts Vite at http://localhost:5173
```

### Quality Gates

```bash
npm run lint         # oxlint
npm exec -- tsc -b   # TypeScript strict project check
npm exec -- vite build
npm run verify       # node scripts/verify-platform.mjs
```

---

## Chrome Extension (Load Unpacked)

See [`extension/README.md`](extension/README.md) to load the Manifest V3 Greenhouse/Lever/Ashby fit companion locally from `extension/`.

## Audit

See [`AUDIT.md`](AUDIT.md) for the full feature-by-feature engineering and honesty audit.

## License

MIT
