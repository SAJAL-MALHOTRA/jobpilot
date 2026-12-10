(() => {
  'use strict';

  // JobPilot — Honest Fit Companion (Content Script)
  // Read-only skill match overlay for Greenhouse, Lever, and Ashby job pages.
  // Explicitly ZERO form-filling, ZERO auto-applying, ZERO network calls.

  const HOST_ID = 'jobpilot-honest-fit-host';
  const STORAGE_KEY = 'jobpilotSkills';
  const JOBPILOT_URL = 'https://sajal-malhotra.github.io/jobpilot/';

  // Canonical engineering skill dictionary — mirrors scripts/skills.mjs and src/lib/resumeDetector.ts
  const SKILL_PATTERNS = [
    ['Python', /\bpython\b/i],
    ['TypeScript', /\btypescript\b/i],
    ['JavaScript', /\bjavascript\b|\bes6\b|\becmascript\b/i],
    ['Go', /\bgolang\b|\bgo\b(?=\s*[,/&+)]|\s+(?:developer|engineer|backend|services|lang|programming))/i],
    ['Rust', /\brust\b/i],
    ['Java', /\bjava\b(?!\s*script)/i],
    ['C++', /\bc\+\+/i],
    ['C#', /\bc#|\b\.net\b/i],
    ['Ruby', /\bruby\b|\brails\b/i],
    ['Kotlin', /\bkotlin\b/i],
    ['Swift', /\bswift\b/i],
    ['PHP', /\bphp\b|\blaravel\b/i],
    ['SQL', /\bsql\b/i],
    ['React', /\breact(?:\.?js)?\b(?!\s*native)/i],
    ['React Native', /react\s*native/i],
    ['Next.js', /\bnext\.?js\b/i],
    ['Vue', /\bvue(?:\.?js)?\b/i],
    ['Angular', /\bangular\b/i],
    ['Svelte', /\bsvelte\b/i],
    ['Tailwind CSS', /\btailwind\b/i],
    ['Flutter', /\bflutter\b/i],
    ['Node.js', /\bnode(?:\.?js)?\b/i],
    ['FastAPI', /\bfastapi\b/i],
    ['Django', /\bdjango\b/i],
    ['Flask', /\bflask\b/i],
    ['Spring Boot', /\bspring\s*boot\b|\bspring\b(?=\s+(?:framework|java|cloud))/i],
    ['GraphQL', /\bgraphql\b/i],
    ['gRPC', /\bgrpc\b/i],
    ['PostgreSQL', /\bpostgres(?:ql)?\b/i],
    ['MySQL', /\bmysql\b/i],
    ['MongoDB', /\bmongo(?:db)?\b/i],
    ['Redis', /\bredis\b/i],
    ['ClickHouse', /\bclickhouse\b/i],
    ['Kafka', /\bkafka\b/i],
    ['Elasticsearch', /\belasticsearch\b/i],
    ['AWS', /\baws\b|amazon web services/i],
    ['GCP', /\bgcp\b|google cloud/i],
    ['Azure', /\bazure\b/i],
    ['Cloudflare', /\bcloudflare\b/i],
    ['Docker', /\bdocker\b/i],
    ['Kubernetes', /\bkubernetes\b|\bk8s\b/i],
    ['Terraform', /\bterraform\b/i],
    ['Linux', /\blinux\b/i],
    ['CI/CD', /\bci\/cd\b|github actions/i],
    ['LLM / AI', /\bllms?\b|large language model|\bgen\s?ai\b|generative ai|\bopenai\b|\banthropic\b|\bclaude\b|\bevals?\b|\brag\b|\bagentic\b|\bai agents?\b/i],
    ['PyTorch', /\bpytorch\b/i],
    ['TensorFlow', /\btensorflow\b/i],
    ['Machine Learning', /\bmachine learning\b|\bdeep learning\b/i],
    ['Spark', /\b(?:apache\s+)?spark\b|\bpyspark\b/i],
    ['Distributed Systems', /\bdistributed systems?\b/i],
    ['Playwright', /\bplaywright\b/i],
  ];

  const ATS_SELECTORS = [
    // Greenhouse (classic + new job-boards)
    '.job__description',
    '#content',
    '.job-post',
    // Lever
    '.posting-page',
    '.section-wrapper',
    // Ashby
    '[class*="jobPosting"]',
    '.ashby-job-posting-brief-description',
    // Generic semantic fallback
    'main',
    '[role="main"]',
    'article',
  ];

  let userSkills = [];
  let isExpanded = false;
  let isDismissed = false;
  let lastUrl = window.location.href;
  let lastSignature = '';
  let shadowRoot = null;
  let rootContainer = null;

  function extractSkills(text) {
    if (!text) return [];
    const normalized = text.replace(/\s+/g, ' ');
    const found = [];
    for (let i = 0; i < SKILL_PATTERNS.length; i += 1) {
      const name = SKILL_PATTERNS[i][0];
      const pattern = SKILL_PATTERNS[i][1];
      if (pattern.test(normalized)) {
        found.push(name);
      }
    }
    return found;
  }

  function getVisibleJobText() {
    for (let i = 0; i < ATS_SELECTORS.length; i += 1) {
      const el = document.querySelector(ATS_SELECTORS[i]);
      if (el && el.id !== HOST_ID) {
        const text = (el.innerText || '').trim();
        if (text.length >= 200) {
          return text;
        }
      }
    }
    return document.body ? (document.body.innerText || '').trim() : '';
  }

  function detectAtsLabel() {
    const host = window.location.hostname.toLowerCase();
    if (host.includes('greenhouse.io')) return 'Greenhouse';
    if (host.includes('lever.co')) return 'Lever';
    if (host.includes('ashbyhq.com')) return 'Ashby';
    return 'ATS Page';
  }

  function createStyles() {
    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        position: fixed;
        right: 20px;
        bottom: 20px;
        z-index: 2147483647;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #141413;
        -webkit-font-smoothing: antialiased;
      }

      *, *::before, *::after {
        box-sizing: border-box;
      }

      .jp-root {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 10px;
      }

      .jp-pill {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 9px 14px;
        background: #F7F5F0;
        color: #141413;
        border: 1px solid #E2DDD3;
        border-radius: 999px;
        box-shadow: 0 8px 24px rgba(20, 20, 19, 0.12), 0 1px 2px rgba(20, 20, 19, 0.06);
        cursor: pointer;
        font-size: 13px;
        line-height: 1;
        font-weight: 500;
        transition: border-color 140ms ease, background-color 140ms ease, transform 140ms ease;
      }

      .jp-pill:hover {
        background: #F4F5F7;
        border-color: #9CA3AF;
        transform: translateY(-1px);
      }

      .jp-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        flex-shrink: 0;
        background: #65656E;
      }

      .jp-dot--match {
        background: #047857;
      }

      .jp-dot--gap {
        background: #B45309;
      }

      .jp-brand {
        font-family: "Roobert", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-weight: 700;
        font-size: 13.5px;
        color: #111111;
        letter-spacing: -0.025em;
      }

      .jp-sep {
        color: #9CA3AF;
      }

      .jp-pill-label {
        font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 12px;
        color: #111111;
      }

      .jp-pill-label--match {
        color: #047857;
      }

      .jp-pill-label--gap {
        color: #B45309;
      }

      .jp-drawer {
        width: 332px;
        max-width: calc(100vw - 32px);
        background: #FFFFFF;
        border: 1px solid #D4D7DD;
        border-radius: 12px;
        box-shadow: 0 16px 40px rgba(17, 17, 17, 0.16), 0 2px 6px rgba(17, 17, 17, 0.06);
        overflow: hidden;
      }

      .jp-drawer-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        padding: 12px 14px;
        background: #060911;
        color: #FFFFFF;
        border-bottom: 1px solid #1E2433;
      }

      .jp-title-group {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .jp-title-row {
        display: flex;
        align-items: baseline;
        gap: 6px;
      }

      .jp-drawer-title {
        font-family: "Roobert", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 15px;
        font-weight: 700;
        letter-spacing: -0.025em;
        color: #FFFFFF;
      }

      .jp-ats-tag {
        font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 10px;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: #60A5FA;
      }

      .jp-subtitle {
        font-size: 11px;
        color: rgba(255, 255, 255, 0.68);
      }

      .jp-header-actions {
        display: flex;
        align-items: center;
        gap: 4px;
      }

      .jp-icon-btn {
        appearance: none;
        border: 1px solid transparent;
        background: transparent;
        color: rgba(255, 255, 255, 0.72);
        width: 24px;
        height: 24px;
        border-radius: 6px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        font-size: 15px;
        line-height: 1;
        padding: 0;
      }

      .jp-icon-btn:hover {
        background: rgba(255, 255, 255, 0.12);
        color: #FFFFFF;
      }

      .jp-body {
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        max-height: 360px;
        overflow-y: auto;
      }

      .jp-summary-card {
        background: #F4F5F7;
        border: 1px solid #E5E7EB;
        border-radius: 8px;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 7px;
      }

      .jp-summary-top {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
      }

      .jp-summary-count {
        font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 13px;
        font-weight: 600;
        color: #111111;
      }

      .jp-summary-pct {
        font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 12px;
        font-weight: 600;
      }

      .jp-summary-pct--match {
        color: #047857;
      }

      .jp-summary-pct--gap {
        color: #B45309;
      }

      .jp-bar-track {
        width: 100%;
        height: 5px;
        border-radius: 999px;
        background: #E5E7EB;
        overflow: hidden;
      }

      .jp-bar-fill {
        height: 100%;
        border-radius: 999px;
        background: #1D4ED8;
        transition: width 180ms ease;
      }

      .jp-bar-fill--low {
        background: #B45309;
      }

      .jp-section {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .jp-section-label {
        font-size: 11px;
        font-weight: 600;
        color: #4B4B52;
      }

      .jp-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .jp-chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 3px 8px;
        border-radius: 6px;
        font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11.5px;
        font-weight: 500;
        line-height: 1.3;
        border: 1px solid transparent;
      }

      .jp-chip--match {
        background: #ECFDF5;
        color: #047857;
        border-color: #A7F3D0;
      }

      .jp-chip--gap {
        background: #FFFBEB;
        color: #B45309;
        border-color: #FDE68A;
      }

      .jp-empty {
        font-size: 12.5px;
        line-height: 1.5;
        color: #4B4B52;
        background: #F4F5F7;
        border: 1px solid #E5E7EB;
        border-radius: 8px;
        padding: 10px 12px;
      }

      .jp-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 14px;
        background: #F4F5F7;
        border-top: 1px solid #E5E7EB;
      }

      .jp-cta {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        flex: 1;
        padding: 7px 12px;
        border-radius: 7px;
        background: #1D4ED8;
        color: #FFFFFF;
        text-decoration: none;
        font-size: 12px;
        font-weight: 600;
        transition: background-color 140ms ease;
      }

      .jp-cta:hover {
        background: #1E40AF;
      }

      .jp-dismiss-text {
        appearance: none;
        border: 1px solid #D4D7DD;
        background: #FFFFFF;
        color: #4B4B52;
        border-radius: 7px;
        padding: 7px 10px;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
      }

      .jp-dismiss-text:hover {
        color: #111111;
        border-color: #9CA3AF;
      }
    `;
    return style;
  }

  function ensureHost() {
    if (shadowRoot && rootContainer && document.getElementById(HOST_ID)) {
      return;
    }

    const existing = document.getElementById(HOST_ID);
    if (existing) {
      existing.remove();
    }

    const host = document.createElement('div');
    host.id = HOST_ID;
    shadowRoot = host.attachShadow({ mode: 'open' });
    shadowRoot.appendChild(createStyles());

    rootContainer = document.createElement('div');
    rootContainer.className = 'jp-root';
    shadowRoot.appendChild(rootContainer);

    (document.body || document.documentElement).appendChild(host);
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function render(jobSkills) {
    if (isDismissed) {
      const existing = document.getElementById(HOST_ID);
      if (existing) existing.remove();
      shadowRoot = null;
      rootContainer = null;
      return;
    }

    ensureHost();
    clearNode(rootContainer);

    const hasUserSkills = userSkills.length > 0;
    const userSkillSet = new Set(userSkills.map((s) => s.toLowerCase()));

    const matched = [];
    const missing = [];
    for (let i = 0; i < jobSkills.length; i += 1) {
      const skill = jobSkills[i];
      if (userSkillSet.has(skill.toLowerCase())) {
        matched.push(skill);
      } else {
        missing.push(skill);
      }
    }

    const totalDetected = jobSkills.length;
    const matchPct = totalDetected > 0 ? Math.round((matched.length / totalDetected) * 100) : 0;

    if (isExpanded) {
      const drawer = document.createElement('section');
      drawer.className = 'jp-drawer';
      drawer.setAttribute('aria-label', 'JobPilot Honest Fit Analysis');

      // Header
      const header = document.createElement('div');
      header.className = 'jp-drawer-header';

      const titleGroup = document.createElement('div');
      titleGroup.className = 'jp-title-group';

      const titleRow = document.createElement('div');
      titleRow.className = 'jp-title-row';

      const drawerTitle = document.createElement('span');
      drawerTitle.className = 'jp-drawer-title';
      drawerTitle.textContent = 'JobPilot';

      const atsTag = document.createElement('span');
      atsTag.className = 'jp-ats-tag';
      atsTag.textContent = detectAtsLabel();

      titleRow.appendChild(drawerTitle);
      titleRow.appendChild(atsTag);

      const subtitle = document.createElement('span');
      subtitle.className = 'jp-subtitle';
      subtitle.textContent = 'Local-only fit check · Zero auto-apply';

      titleGroup.appendChild(titleRow);
      titleGroup.appendChild(subtitle);

      const actions = document.createElement('div');
      actions.className = 'jp-header-actions';

      const collapseBtn = document.createElement('button');
      collapseBtn.type = 'button';
      collapseBtn.className = 'jp-icon-btn';
      collapseBtn.title = 'Collapse';
      collapseBtn.setAttribute('aria-label', 'Collapse panel');
      collapseBtn.textContent = '−';
      collapseBtn.addEventListener('click', () => {
        isExpanded = false;
        render(jobSkills);
      });

      const dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'jp-icon-btn';
      dismissBtn.title = 'Dismiss on this page';
      dismissBtn.setAttribute('aria-label', 'Dismiss JobPilot');
      dismissBtn.textContent = '×';
      dismissBtn.addEventListener('click', () => {
        isDismissed = true;
        render(jobSkills);
      });

      actions.appendChild(collapseBtn);
      actions.appendChild(dismissBtn);

      header.appendChild(titleGroup);
      header.appendChild(actions);
      drawer.appendChild(header);

      // Body
      const body = document.createElement('div');
      body.className = 'jp-body';

      if (!hasUserSkills) {
        const empty = document.createElement('div');
        empty.className = 'jp-empty';
        empty.textContent =
          'No stack saved yet. Click the JobPilot icon in your Chrome toolbar to paste or pick your skills. Everything stays local in Chrome storage.';
        body.appendChild(empty);

        if (totalDetected > 0) {
          const detectedSection = document.createElement('div');
          detectedSection.className = 'jp-section';

          const label = document.createElement('div');
          label.className = 'jp-section-label';
          label.textContent = `Detected on this page (${totalDetected})`;

          const chips = document.createElement('div');
          chips.className = 'jp-chips';
          for (let i = 0; i < jobSkills.length; i += 1) {
            const chip = document.createElement('span');
            chip.className = 'jp-chip jp-chip--gap';
            chip.textContent = jobSkills[i];
            chips.appendChild(chip);
          }

          detectedSection.appendChild(label);
          detectedSection.appendChild(chips);
          body.appendChild(detectedSection);
        }
      } else if (totalDetected === 0) {
        const empty = document.createElement('div');
        empty.className = 'jp-empty';
        empty.textContent =
          'No canonical engineering stack keywords detected in this page text yet. Open a specific job posting to compare against your saved stack.';
        body.appendChild(empty);
      } else {
        const summary = document.createElement('div');
        summary.className = 'jp-summary-card';

        const summaryTop = document.createElement('div');
        summaryTop.className = 'jp-summary-top';

        const countEl = document.createElement('span');
        countEl.className = 'jp-summary-count';
        countEl.textContent = `${matched.length}/${totalDetected} skills matched`;

        const pctEl = document.createElement('span');
        pctEl.className =
          'jp-summary-pct ' + (matchPct >= 50 ? 'jp-summary-pct--match' : 'jp-summary-pct--gap');
        pctEl.textContent = `${matchPct}%`;

        summaryTop.appendChild(countEl);
        summaryTop.appendChild(pctEl);

        const track = document.createElement('div');
        track.className = 'jp-bar-track';

        const fill = document.createElement('div');
        fill.className = 'jp-bar-fill' + (matchPct < 50 ? ' jp-bar-fill--low' : '');
        fill.style.width = `${matchPct}%`;

        track.appendChild(fill);
        summary.appendChild(summaryTop);
        summary.appendChild(track);
        body.appendChild(summary);

        if (matched.length > 0) {
          const matchSection = document.createElement('div');
          matchSection.className = 'jp-section';

          const label = document.createElement('div');
          label.className = 'jp-section-label';
          label.textContent = `Matched (${matched.length})`;

          const chips = document.createElement('div');
          chips.className = 'jp-chips';
          for (let i = 0; i < matched.length; i += 1) {
            const chip = document.createElement('span');
            chip.className = 'jp-chip jp-chip--match';
            chip.textContent = `✓ ${matched[i]}`;
            chips.appendChild(chip);
          }

          matchSection.appendChild(label);
          matchSection.appendChild(chips);
          body.appendChild(matchSection);
        }

        if (missing.length > 0) {
          const gapSection = document.createElement('div');
          gapSection.className = 'jp-section';

          const label = document.createElement('div');
          label.className = 'jp-section-label';
          label.textContent = `Missing (${missing.length})`;

          const chips = document.createElement('div');
          chips.className = 'jp-chips';
          for (let i = 0; i < missing.length; i += 1) {
            const chip = document.createElement('span');
            chip.className = 'jp-chip jp-chip--gap';
            chip.textContent = `Missing: ${missing[i]}`;
            chips.appendChild(chip);
          }

          gapSection.appendChild(label);
          gapSection.appendChild(chips);
          body.appendChild(gapSection);
        }
      }

      drawer.appendChild(body);

      // Footer
      const footer = document.createElement('div');
      footer.className = 'jp-footer';

      const openLink = document.createElement('a');
      openLink.className = 'jp-cta';
      openLink.href = JOBPILOT_URL;
      openLink.target = '_blank';
      openLink.rel = 'noopener noreferrer';
      openLink.textContent = 'Open JobPilot';

      const closeFooterBtn = document.createElement('button');
      closeFooterBtn.type = 'button';
      closeFooterBtn.className = 'jp-dismiss-text';
      closeFooterBtn.textContent = '× Dismiss';
      closeFooterBtn.addEventListener('click', () => {
        isDismissed = true;
        render(jobSkills);
      });

      footer.appendChild(openLink);
      footer.appendChild(closeFooterBtn);
      drawer.appendChild(footer);

      rootContainer.appendChild(drawer);
    }

    // Collapsed / Toggle Pill
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'jp-pill';
    pill.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');

    const dot = document.createElement('span');
    dot.className = 'jp-dot';
    if (hasUserSkills && totalDetected > 0) {
      dot.classList.add(matched.length > 0 ? 'jp-dot--match' : 'jp-dot--gap');
    }

    const brand = document.createElement('span');
    brand.className = 'jp-brand';
    brand.textContent = 'JobPilot';

    const sep = document.createElement('span');
    sep.className = 'jp-sep';
    sep.textContent = '·';

    const label = document.createElement('span');
    label.className = 'jp-pill-label';
    if (!hasUserSkills) {
      label.textContent = 'Set your skills';
    } else if (totalDetected === 0) {
      label.textContent = 'No stack listed';
    } else {
      label.textContent = `${matched.length}/${totalDetected} skills matched`;
      label.classList.add(matched.length > 0 ? 'jp-pill-label--match' : 'jp-pill-label--gap');
    }

    pill.appendChild(dot);
    pill.appendChild(brand);
    pill.appendChild(sep);
    pill.appendChild(label);

    pill.addEventListener('click', () => {
      isExpanded = !isExpanded;
      render(jobSkills);
    });

    rootContainer.appendChild(pill);
  }

  function scanAndRender(force) {
    if (isDismissed) return;

    const currentUrl = window.location.href;
    if (currentUrl !== lastUrl) {
      lastUrl = currentUrl;
      lastSignature = '';
    }

    const text = getVisibleJobText();
    const jobSkills = extractSkills(text);
    const sig = `${userSkills.join(',')}||${jobSkills.join(',')}`;

    if (!force && sig === lastSignature) {
      return;
    }

    lastSignature = sig;
    render(jobSkills);
  }

  function loadUserSkillsAndInit() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.get([STORAGE_KEY], (result) => {
        const stored = result && Array.isArray(result[STORAGE_KEY]) ? result[STORAGE_KEY] : [];
        userSkills = stored.filter((item) => typeof item === 'string' && item.trim().length > 0);
        scanAndRender(true);
      });

      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'sync' && changes[STORAGE_KEY]) {
          const nextVal = changes[STORAGE_KEY].newValue;
          userSkills = Array.isArray(nextVal)
            ? nextVal.filter((item) => typeof item === 'string' && item.trim().length > 0)
            : [];
          scanAndRender(true);
        }
      });
    } else {
      scanAndRender(true);
    }
  }

  // Debounced observer to handle SPA navigation on Ashby & Greenhouse
  let debounceTimer = null;
  function scheduleScan() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      scanAndRender(false);
    }, 350);
  }

  if (typeof MutationObserver !== 'undefined' && document.body) {
    const observer = new MutationObserver((mutations) => {
      for (let i = 0; i < mutations.length; i += 1) {
        const target = mutations[i].target;
        if (target && target.id === HOST_ID) {
          return;
        }
      }
      scheduleScan();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  window.addEventListener('popstate', scheduleScan);
  loadUserSkillsAndInit();
})();
