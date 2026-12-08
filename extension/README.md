# JobPilot — Honest Fit Companion (Chrome Extension)

See your exact engineering stack match and missing skills directly on Greenhouse, Lever, and Ashby job pages. Local-only, zero build step, zero auto-apply spam.

## 30-Second Install (Unpacked)

1. Open `chrome://extensions` in Chrome (or Brave / Edge / Arc).
2. Enable **Developer mode** using the toggle in the top-right corner.
3. Click **Load unpacked** and select this `extension/` folder.
4. Click the **JobPilot** icon in your browser toolbar and paste or toggle your skills.
5. Visit any job posting on:
   - `https://boards.greenhouse.io/*`
   - `https://job-boards.greenhouse.io/*`
   - `https://jobs.lever.co/*`
   - `https://jobs.ashbyhq.com/*`

A quiet floating pill appears in the bottom-right corner (`JobPilot · 4/5 skills matched`). Click it to expand your matched and missing skills, or click `×` to dismiss it on that page.

## Privacy & Anti-Spam Guarantee

- **Minimal permission (`storage` only):** The manifest requests only `chrome.storage` to save your selected skills locally in Chrome sync storage. No `tabs`, no `cookies`, no `webRequest`, no broad `<all_urls>` host access.
- **Zero background network calls:** Skill extraction runs 100% deterministically in-page using the same canonical regex dictionary as JobPilot. Nothing is uploaded, tracked, or sent to any server.
- **Zero auto-apply spam:** This extension never fills forms, never modifies job application inputs, and never submits applications on your behalf. It only renders an isolated Shadow DOM readout so you can decide honestly where to apply.
