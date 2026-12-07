# JobPilot — Honest Resume Reality Check & Real Startup Jobs

Drop your PDF resume with no signup and get an honest read in seconds: what roles you actually fit, your top missing skills ranked by live market demand, one concrete next step, and a shareable report card — all compared against real Hacker News “Who is hiring?” startup posts.

**Live:** [https://sajal-malhotra.github.io/jobpilot/](https://sajal-malhotra.github.io/jobpilot/)

---

## Why this exists

Auto-apply bots flooded startup hiring, founders now reject templated applications on sight, and most job tools show inflated match scores without telling you what you’re missing.

JobPilot does the opposite:
- **100% in-browser PDF parsing (`pdfjs-dist`):** Your resume never leaves your browser tab. No accounts, no backend, no database.
- **Real, public startup data only:** Daily GitHub Actions job fetches the latest Hacker News “Ask HN: Who is hiring?” threads via the public Algolia HN API into `public/jobs.json`. Every listing links straight back to its source HN post. No invented companies or guessed founder emails.
- **Transparent match reasoning:** Every job shows matched skills, missing skills, and a plain-English reason line.
- **Interactive stack simulator:** Add or remove skills on your Reality Check to see which single skill unlocks the most live roles.
- **Shareable newspaper-style report card:** Export a clean 1200×675 PNG (zero personal email/phone included) for LinkedIn, X, or WhatsApp.
- **Honest pitch drafts & local shortlist:** Short, non-spammy pitch drafts tailored to what the poster actually wrote, plus a local-only shortlist with CSV export.

---

## Development

```bash
npm install
npm run fetch-jobs   # pulls latest HN Who's Hiring threads into public/jobs.json
npm run dev          # starts Vite dev server at http://localhost:5173
```

### Build & Lint

```bash
npm run lint         # oxlint (0 warnings)
npm run build        # tsc -b && vite build
```

---

## Automated Daily Feed

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs daily at `03:00 UTC` (and on every push to `master`), refreshes `public/jobs.json` via `scripts/fetch-jobs.mjs`, lints, builds, and deploys to GitHub Pages.

---

## License

MIT
