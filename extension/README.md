# JobPilot — Honest Fit & Autofill Companion (MV3 Chrome Extension v2)

Honest engineering skill fit, eligibility quick-scan, human-in-the-loop profile autofill, and 1-click Tracker logging directly on Greenhouse, Lever, and Ashby job pages. Local-only, zero build step, zero auto-submit.

## 30-Second Install (Unpacked)

1. Open `chrome://extensions` in Chrome (or Brave / Edge / Arc).
2. Enable **Developer mode** using the toggle in the top-right corner.
3. Click **Load unpacked** and select this `extension/` folder.
4. Click the **JobPilot** icon in your browser toolbar:
   - **Stack tab:** Paste your resume/stack or toggle canonical engineering skills (saved in `chrome.storage.sync`).
   - **Autofill Profile tab:** Save your name, email, phone, location, LinkedIn, GitHub, portfolio URL, and short intro snippet (saved strictly in `chrome.storage.local`).
5. Visit any job posting on:
   - `https://boards.greenhouse.io/*`
   - `https://job-boards.greenhouse.io/*`
   - `https://jobs.lever.co/*`
   - `https://jobs.ashbyhq.com/*`

## What Appears on ATS Pages

A quiet Shadow-DOM pill sits in the bottom-right corner (`JobPilot · 4/5 skills matched`). Click it to expand the drawer:

- **Eligibility Quick-Scan:** Surfaces subtle inline callouts when visible job text mentions US-only remote restrictions, US citizenship/security clearance, no visa sponsorship, or explicit visa sponsorship (hidden when neutral).
- **Honest Skill Fit:** Shows exact matched and missing canonical skills plus a match bar.
- **Human-in-the-Loop Autofill:** Click **Fill application fields** to populate visible, empty inputs across Greenhouse, Lever, and Ashby using React-safe native value setters (`input` + `change` events). Automatically splits full name into first/last name when needed, never touches file/hidden inputs, and **never clicks Submit**. If you saved an intro snippet, click **Copy intro snippet** to copy it to your clipboard for open-ended questions.
- **1-Click Tracker Sync:** Click **Log in JobPilot Tracker** to open JobPilot's local Tracker pre-filled with the detected company, role, and job link.

## Privacy & Anti-Spam Guarantee

- **Minimal permission (`["storage"]` only):** No `host_permissions`, no `tabs`, no `cookies`, no `webRequest`, no `<all_urls>`. Content scripts run strictly on the 4 Greenhouse, Lever, and Ashby match patterns.
- **0 KB server uploads & zero network calls:** Skill matching, eligibility scanning, and autofill run 100% locally in-page. Your autofill profile stays strictly in `chrome.storage.local` and is never uploaded or synced to any external server.
- **Zero auto-submit & zero LinkedIn scraping:** Autofill only runs when you explicitly click **Fill application fields**, and submitting every application always remains strictly up to you.
