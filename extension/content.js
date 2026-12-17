(() => {
  'use strict';

  // JobPilot — Honest Fit, Human-in-the-Loop Autofill & Tracker Companion (Content Script)
  // Runs strictly on Greenhouse, Lever, and Ashby job pages.
  // Explicitly ZERO auto-submit, ZERO LinkedIn scraping, ZERO background network calls.

  const HOST_ID = 'jobpilot-honest-fit-host';
  const STORAGE_KEY = 'jobpilotSkills';
  const PROFILE_STORAGE_KEY = 'jobpilotProfile';
  const JOBPILOT_TRACKER_BASE = 'https://sajal-malhotra.github.io/jobpilot/#/tracker';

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

  const FILLABLE_INPUT_TYPES = new Set(['', 'text', 'email', 'tel', 'url', 'search']);

  let userSkills = [];
  let userProfile = {};
  let isExpanded = false;
  let isDismissed = false;
  let lastUrl = window.location.href;
  let lastSignature = '';
  let lastJobSkills = [];
  let lastEligibility = [];
  let autofillFeedback = '';
  let autofillFeedbackTone = 'neutral';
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

  function detectEligibilitySignals(text) {
    if (!text) return [];
    const normalized = text.replace(/\s+/g, ' ');
    const signals = [];

    const hasUsOnly =
      /\b(?:us\s+only|united\s+states\s+only|u\.s\.\s+only)\b/i.test(normalized);
    if (hasUsOnly) {
      signals.push({ tone: 'warn', label: 'US-only remote' });
    }

    const hasCitizenship =
      /\b(?:u\.?s\.?\s+citizen(?:ship)?|security\s+clearance)\b/i.test(normalized);
    const hasNoSponsorship =
      /\b(?:cannot\s+sponsor|no\s+visa\s+sponsorship|will\s+not\s+sponsor|won't\s+sponsor|unable\s+to\s+sponsor|do\s+not\s+(?:offer|provide)\s+(?:visa\s+)?sponsorship|does\s+not\s+(?:offer|provide)\s+(?:visa\s+)?sponsorship|without\s+(?:requiring\s+)?(?:visa\s+)?sponsorship)\b/i.test(
        normalized
      );

    if (hasCitizenship) {
      signals.push({ tone: 'warn', label: 'US citizen / clearance req.' });
    }
    if (hasNoSponsorship) {
      signals.push({ tone: 'warn', label: 'No visa sponsorship' });
    }

    if (!hasNoSponsorship) {
      const hasSponsorship =
        /\b(?:visa\s+sponsorship|we\s+sponsor|sponsorship\s+(?:is\s+)?available|offer\s+visa\s+sponsorship)\b/i.test(
          normalized
        );
      if (hasSponsorship) {
        signals.push({ tone: 'positive', label: 'Visa sponsorship mentioned' });
      }
    }

    return signals;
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

  function formatSlugToCompany(slug) {
    if (!slug) return '';
    return slug
      .replace(/[-_]+/g, ' ')
      .trim()
      .split(/\s+/)
      .map((word) => {
        if (!word) return '';
        if (word.length <= 2 && /^[a-z]+$/i.test(word)) {
          return word.toUpperCase();
        }
        return word.charAt(0).toUpperCase() + word.slice(1);
      })
      .join(' ');
  }

  function extractJobMetadata() {
    const url = window.location.href;
    const host = window.location.hostname.toLowerCase();
    const pathSegments = window.location.pathname
      .split('/')
      .map((seg) => seg.trim())
      .filter(Boolean);

    const slug = pathSegments.length > 0 ? decodeURIComponent(pathSegments[0]) : '';
    const genericAtsNames = new Set(['greenhouse', 'lever', 'ashby', 'job boards', 'jobs']);

    let company = '';
    let role = '';

    // 1. Try ATS-specific company selectors
    const ghCompanyEl = document.querySelector('.company-name');
    if (ghCompanyEl && ghCompanyEl.textContent) {
      const cleaned = ghCompanyEl.textContent.replace(/^\s*at\s+/i, '').trim();
      if (cleaned && !genericAtsNames.has(cleaned.toLowerCase())) {
        company = cleaned;
      }
    }

    if (!company) {
      const ogSite = document.querySelector('meta[property="og:site_name"]');
      const siteVal = ogSite ? (ogSite.getAttribute('content') || '').trim() : '';
      if (siteVal && !genericAtsNames.has(siteVal.toLowerCase())) {
        company = siteVal;
      }
    }

    // 2. Try primary heading for role title
    const roleSelectors = [
      '.posting-headline h2',
      'h1.app-title',
      '.job__title h1',
      'h1[class*="posting"]',
      'h1[class*="title"]',
      'main h1',
      'h1',
    ];
    for (let i = 0; i < roleSelectors.length; i += 1) {
      const heading = document.querySelector(roleSelectors[i]);
      if (heading && heading.id !== HOST_ID) {
        const candidate = (heading.innerText || heading.textContent || '').replace(/\s+/g, ' ').trim();
        if (candidate.length >= 2 && candidate.length <= 140) {
          if (!company || candidate.toLowerCase() !== company.toLowerCase()) {
            role = candidate;
            break;
          }
        }
      }
    }

    // 3. Parse document.title fallbacks
    const rawTitle = (document.title || '').replace(/\s+/g, ' ').trim();
    if (rawTitle) {
      if (host.includes('greenhouse.io')) {
        const ghMatch = rawTitle.match(/^(?:Job Application for\s+)?(.+?)\s+at\s+(.+?)(?:\s*[-|].*)?$/i);
        if (ghMatch) {
          if (!role) role = ghMatch[1].trim();
          if (!company) company = ghMatch[2].trim();
        }
      } else if (host.includes('lever.co')) {
        const parts = rawTitle.split(/\s+-\s+/);
        if (parts.length >= 2) {
          if (!company) company = parts[0].trim();
          if (!role) role = parts.slice(1).join(' - ').trim();
        }
      } else if (host.includes('ashbyhq.com')) {
        const ashbyAt = rawTitle.match(/^(.+?)\s*@\s*(.+)$/);
        if (ashbyAt) {
          if (!role) role = ashbyAt[1].trim();
          if (!company) company = ashbyAt[2].trim();
        } else {
          const parts = rawTitle.split(/\s+[-|]\s+/);
          if (parts.length >= 2) {
            if (!role) role = parts[0].trim();
            if (!company) company = parts[parts.length - 1].trim();
          }
        }
      }
    }

    if (!company && slug) {
      company = formatSlugToCompany(slug);
    }
    if (!role && rawTitle) {
      role = rawTitle.replace(/^Job Application for\s+/i, '').trim();
    }

    return {
      company: company || detectAtsLabel(),
      role: role || 'Software Engineer',
      url,
    };
  }

  function buildTrackerUrl() {
    const meta = extractJobMetadata();
    return (
      `${JOBPILOT_TRACKER_BASE}` +
      `?addCompany=${encodeURIComponent(meta.company)}` +
      `&addRole=${encodeURIComponent(meta.role)}` +
      `&addLink=${encodeURIComponent(meta.url)}` +
      `&addChannel=portal`
    );
  }

  function splitFullName(fullName) {
    const trimmed = (fullName || '').trim().replace(/\s+/g, ' ');
    if (!trimmed) return { firstName: '', lastName: '' };
    const parts = trimmed.split(' ');
    if (parts.length === 1) {
      return { firstName: parts[0], lastName: '' };
    }
    return {
      firstName: parts[0],
      lastName: parts.slice(1).join(' '),
    };
  }

  function hasAnyProfileData(profile) {
    if (!profile || typeof profile !== 'object') return false;
    const keys = [
      'fullName',
      'email',
      'phone',
      'location',
      'linkedinUrl',
      'githubUrl',
      'portfolioUrl',
    ];
    for (let i = 0; i < keys.length; i += 1) {
      if (typeof profile[keys[i]] === 'string' && profile[keys[i]].trim().length > 0) {
        return true;
      }
    }
    return false;
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      parseFloat(style.opacity || '1') === 0
    ) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isFillableElement(el) {
    if (!el) return false;
    const tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') return false;

    if (tag === 'INPUT') {
      const inputType = (el.getAttribute('type') || el.type || 'text').toLowerCase();
      if (!FILLABLE_INPUT_TYPES.has(inputType)) return false;
    }

    if (el.disabled || el.readOnly || el.getAttribute('aria-disabled') === 'true') {
      return false;
    }

    if ((el.value || '').trim().length > 0) {
      return false;
    }

    return isElementVisible(el);
  }

  function getAssociatedLabelText(el) {
    const texts = [];

    if (el.labels && el.labels.length > 0) {
      for (let i = 0; i < el.labels.length; i += 1) {
        const txt = (el.labels[i].innerText || el.labels[i].textContent || '').trim();
        if (txt) texts.push(txt);
      }
    }

    if (el.id) {
      try {
        const escapedId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(el.id) : el.id;
        const explicitLabel = document.querySelector(`label[for="${escapedId}"]`);
        if (explicitLabel) {
          const txt = (explicitLabel.innerText || explicitLabel.textContent || '').trim();
          if (txt) texts.push(txt);
        }
      } catch {
        // Ignore invalid selector characters
      }
    }

    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const ids = labelledBy.split(/\s+/).filter(Boolean);
      for (let i = 0; i < ids.length; i += 1) {
        const ref = document.getElementById(ids[i]);
        if (ref) {
          const txt = (ref.innerText || ref.textContent || '').trim();
          if (txt) texts.push(txt);
        }
      }
    }

    const closestLabel = el.closest('label');
    if (closestLabel) {
      const txt = (closestLabel.innerText || closestLabel.textContent || '').trim();
      if (txt) texts.push(txt);
    }

    // Check immediate ATS question/field container if it wraps a single text input
    const wrapper = el.closest(
      '.field, .application-question, .application-field, [class*="fieldEntry"], [class*="ashby-application-form-field-entry"], [class*="form-field"], [class*="input-wrapper"]'
    );
    if (wrapper) {
      const wrapperInputs = wrapper.querySelectorAll('input:not([type="hidden"]), textarea');
      if (wrapperInputs.length === 1) {
        const labelEl = wrapper.querySelector('label, .label, [class*="label"], legend');
        if (labelEl) {
          const txt = (labelEl.innerText || labelEl.textContent || '').trim();
          if (txt) texts.push(txt);
        }
      }
    }

    return texts.join(' ').replace(/\s+/g, ' ').trim();
  }

  function matchProfileField(el, profile, splitName) {
    const idAttr = (el.id || '').toLowerCase();
    const nameAttr = (el.getAttribute('name') || '').toLowerCase();
    const autocomplete = (el.getAttribute('autocomplete') || '').toLowerCase();
    const placeholder = (el.getAttribute('placeholder') || '').toLowerCase();
    const ariaLabel = (el.getAttribute('aria-label') || '').toLowerCase();
    const inputType = (el.getAttribute('type') || el.type || '').toLowerCase();
    const labelText = getAssociatedLabelText(el).toLowerCase();

    const haystack = [idAttr, nameAttr, autocomplete, placeholder, ariaLabel, labelText]
      .filter(Boolean)
      .join(' ');

    if (!haystack && inputType !== 'email' && inputType !== 'tel') {
      return '';
    }

    // Never touch search boxes or non-candidate fields
    if (
      el.getAttribute('role') === 'searchbox' ||
      /\b(?:referrer|referred\s+by|reference|emergency|manager|supervisor|current\s+company|employer|school|university|degree|salary|compensation|desired\s+pay|notice\s+period|pronoun|captcha)\b/i.test(
        haystack
      )
    ) {
      return '';
    }

    // 1. LinkedIn
    if (/linkedin/i.test(haystack)) {
      return (profile.linkedinUrl || '').trim();
    }

    // 2. GitHub
    if (/github/i.test(haystack)) {
      return (profile.githubUrl || '').trim();
    }

    // 3. Portfolio / Website (exclude social handles or company website)
    if (
      /(?:portfolio|website|personal\s+site|personal\s+url|homepage|\bblog\b|urls\[other\]|urls\[portfolio\]|urls\[website\])/i.test(
        haystack
      ) &&
      !/(?:twitter|x\.com|dribbble|behance|stackoverflow|company\s+website)/i.test(haystack)
    ) {
      return (profile.portfolioUrl || '').trim();
    }

    // 4. Email
    if (
      inputType === 'email' ||
      autocomplete === 'email' ||
      nameAttr === '_systemfield_email' ||
      /\be-?mail\b/i.test(haystack)
    ) {
      return (profile.email || '').trim();
    }

    // 5. Phone
    if (
      inputType === 'tel' ||
      autocomplete === 'tel' ||
      (/\b(?:phone|mobile|telephone|cell)\b/i.test(haystack) &&
        !/\b(?:country\s+code|extension|ext)\b/i.test(haystack))
    ) {
      return (profile.phone || '').trim();
    }

    // 6. First name
    if (
      autocomplete === 'given-name' ||
      /\b(?:first[\s_-]?name|given[\s_-]?name|fname)\b/i.test(haystack)
    ) {
      return splitName.firstName;
    }

    // 7. Last name
    if (
      autocomplete === 'family-name' ||
      /\b(?:last[\s_-]?name|family[\s_-]?name|surname|lname)\b/i.test(haystack)
    ) {
      return splitName.lastName;
    }

    // 8. Full name (Lever `name`, Ashby `_systemfield_name`, explicit full name inputs)
    const cleanLabel = labelText.replace(/[*:()]/g, '').trim();
    if (
      autocomplete === 'name' ||
      nameAttr === 'name' ||
      nameAttr === '_systemfield_name' ||
      cleanLabel === 'name' ||
      cleanLabel === 'full name' ||
      (/\b(?:full[\s_-]?name|your[\s_-]?name|candidate[\s_-]?name|legal[\s_-]?name)\b/i.test(
        haystack
      ) &&
        !/\b(?:first|last|preferred|company|org|organization|school|file|user)\b/i.test(haystack))
    ) {
      return (profile.fullName || '').trim();
    }

    // 9. Location / City
    if (
      (autocomplete === 'address-level2' ||
        nameAttr === 'location' ||
        idAttr === 'candidate-location' ||
        /\b(?:location|current[\s_-]?city|\bcity\b|where\s+are\s+you\s+(?:based|located))\b/i.test(
          haystack
        )) &&
      !/\b(?:relocat|office|work\s+authorization|visa|prefer|country\s+code)\b/i.test(haystack)
    ) {
      return (profile.location || '').trim();
    }

    return '';
  }

  function setNativeFieldValue(el, value) {
    const proto =
      el instanceof HTMLTextAreaElement
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && typeof descriptor.set === 'function') {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function runHumanInTheLoopAutofill() {
    if (!hasAnyProfileData(userProfile)) {
      autofillFeedback = 'Save your autofill profile in the JobPilot toolbar popup first';
      autofillFeedbackTone = 'warn';
      render(lastJobSkills, lastEligibility);
      return;
    }

    const splitName = splitFullName(userProfile.fullName);
    const candidates = document.querySelectorAll('input, textarea');
    let filledCount = 0;

    for (let i = 0; i < candidates.length; i += 1) {
      const el = candidates[i];
      if (!isFillableElement(el)) continue;

      const value = matchProfileField(el, userProfile, splitName);
      if (!value) continue;

      setNativeFieldValue(el, value);
      filledCount += 1;
    }

    if (filledCount > 0) {
      autofillFeedback = `Filled ${filledCount} field${filledCount === 1 ? '' : 's'} — review before submitting`;
      autofillFeedbackTone = 'success';
    } else {
      autofillFeedback = 'No empty matching fields found on this step';
      autofillFeedbackTone = 'neutral';
    }

    render(lastJobSkills, lastEligibility);
  }

  function copyIntroSnippet() {
    const snippet =
      userProfile && typeof userProfile.introSnippet === 'string'
        ? userProfile.introSnippet.trim()
        : '';
    if (!snippet) return;

    const finishCopy = (ok) => {
      autofillFeedback = ok ? 'Copied intro snippet to clipboard' : 'Could not access clipboard';
      autofillFeedbackTone = ok ? 'success' : 'warn';
      render(lastJobSkills, lastEligibility);
    };

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard
        .writeText(snippet)
        .then(() => finishCopy(true))
        .catch(() => {
          try {
            const temp = document.createElement('textarea');
            temp.value = snippet;
            temp.setAttribute('readonly', '');
            temp.style.position = 'fixed';
            temp.style.opacity = '0';
            document.body.appendChild(temp);
            temp.select();
            const ok = document.execCommand('copy');
            temp.remove();
            finishCopy(ok);
          } catch {
            finishCopy(false);
          }
        });
    } else {
      finishCopy(false);
    }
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
        width: 344px;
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
        gap: 11px;
        max-height: 420px;
        overflow-y: auto;
      }

      .jp-eligibility-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .jp-eligibility-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 8px;
        border-radius: 999px;
        font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1.25;
        border: 1px solid transparent;
      }

      .jp-eligibility-pill--warn {
        background: #FFFBEB;
        color: #B45309;
        border-color: #FDE68A;
      }

      .jp-eligibility-pill--positive {
        background: #ECFDF5;
        color: #047857;
        border-color: #A7F3D0;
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

      .jp-autofill-card {
        background: #F9FAFB;
        border: 1px solid #E5E7EB;
        border-radius: 8px;
        padding: 10px 11px;
        display: flex;
        flex-direction: column;
        gap: 7px;
      }

      .jp-autofill-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .jp-autofill-badge {
        font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 9.5px;
        color: #65656E;
      }

      .jp-autofill-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }

      .jp-fill-btn {
        appearance: none;
        flex: 1;
        min-width: 150px;
        border: 1px solid #111111;
        background: #111111;
        color: #FFFFFF;
        border-radius: 7px;
        padding: 7px 11px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition: opacity 140ms ease;
      }

      .jp-fill-btn:hover {
        opacity: 0.9;
      }

      .jp-copy-btn {
        appearance: none;
        border: 1px solid #D4D7DD;
        background: #FFFFFF;
        color: #111111;
        border-radius: 7px;
        padding: 7px 10px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
        transition: border-color 140ms ease, background-color 140ms ease;
      }

      .jp-copy-btn:hover {
        border-color: #9CA3AF;
        background: #F4F5F7;
      }

      .jp-feedback {
        font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 10.5px;
        line-height: 1.4;
        color: #4B4B52;
      }

      .jp-feedback--success {
        color: #047857;
      }

      .jp-feedback--warn {
        color: #B45309;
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

  function render(jobSkills, eligibilitySignals) {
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
      drawer.setAttribute('aria-label', 'JobPilot Honest Fit & Autofill');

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
      subtitle.textContent = 'Local-only · Human-in-the-loop · Zero auto-submit';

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
        render(jobSkills, eligibilitySignals);
      });

      const dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'jp-icon-btn';
      dismissBtn.title = 'Dismiss on this page';
      dismissBtn.setAttribute('aria-label', 'Dismiss JobPilot');
      dismissBtn.textContent = '×';
      dismissBtn.addEventListener('click', () => {
        isDismissed = true;
        render(jobSkills, eligibilitySignals);
      });

      actions.appendChild(collapseBtn);
      actions.appendChild(dismissBtn);

      header.appendChild(titleGroup);
      header.appendChild(actions);
      drawer.appendChild(header);

      // Body
      const body = document.createElement('div');
      body.className = 'jp-body';

      // 1. Eligibility Quick-Scan Line (only shown when non-neutral)
      if (eligibilitySignals && eligibilitySignals.length > 0) {
        const eligRow = document.createElement('div');
        eligRow.className = 'jp-eligibility-row';
        eligRow.setAttribute('aria-label', 'Eligibility signals');

        for (let i = 0; i < eligibilitySignals.length; i += 1) {
          const sig = eligibilitySignals[i];
          const pill = document.createElement('span');
          pill.className =
            'jp-eligibility-pill ' +
            (sig.tone === 'positive'
              ? 'jp-eligibility-pill--positive'
              : 'jp-eligibility-pill--warn');
          pill.textContent = sig.tone === 'positive' ? `✓ ${sig.label}` : `! ${sig.label}`;
          eligRow.appendChild(pill);
        }

        body.appendChild(eligRow);
      }

      // 2. Honest Skill Match Readout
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

      // 3. Human-in-the-Loop Autofill Section
      const autofillCard = document.createElement('div');
      autofillCard.className = 'jp-autofill-card';

      const autofillHeader = document.createElement('div');
      autofillHeader.className = 'jp-autofill-header';

      const autofillLabel = document.createElement('span');
      autofillLabel.className = 'jp-section-label';
      autofillLabel.textContent = 'Direct-ATS Autofill';

      const autofillBadge = document.createElement('span');
      autofillBadge.className = 'jp-autofill-badge';
      autofillBadge.textContent = 'Never auto-submits';

      autofillHeader.appendChild(autofillLabel);
      autofillHeader.appendChild(autofillBadge);

      const autofillActions = document.createElement('div');
      autofillActions.className = 'jp-autofill-actions';

      const fillBtn = document.createElement('button');
      fillBtn.type = 'button';
      fillBtn.className = 'jp-fill-btn';
      fillBtn.textContent = 'Fill application fields';
      fillBtn.addEventListener('click', runHumanInTheLoopAutofill);
      autofillActions.appendChild(fillBtn);

      const hasIntroSnippet =
        userProfile &&
        typeof userProfile.introSnippet === 'string' &&
        userProfile.introSnippet.trim().length > 0;
      if (hasIntroSnippet) {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'jp-copy-btn';
        copyBtn.textContent = 'Copy intro snippet';
        copyBtn.addEventListener('click', copyIntroSnippet);
        autofillActions.appendChild(copyBtn);
      }

      autofillCard.appendChild(autofillHeader);
      autofillCard.appendChild(autofillActions);

      if (autofillFeedback) {
        const feedbackEl = document.createElement('div');
        feedbackEl.className =
          'jp-feedback' +
          (autofillFeedbackTone === 'success'
            ? ' jp-feedback--success'
            : autofillFeedbackTone === 'warn'
              ? ' jp-feedback--warn'
              : '');
        feedbackEl.setAttribute('aria-live', 'polite');
        feedbackEl.textContent = autofillFeedback;
        autofillCard.appendChild(feedbackEl);
      }

      body.appendChild(autofillCard);
      drawer.appendChild(body);

      // Footer: 1-Click Tracker Logging + Dismiss
      const footer = document.createElement('div');
      footer.className = 'jp-footer';

      const trackerLink = document.createElement('a');
      trackerLink.className = 'jp-cta';
      trackerLink.href = buildTrackerUrl();
      trackerLink.target = '_blank';
      trackerLink.rel = 'noopener noreferrer';
      trackerLink.textContent = 'Log in JobPilot Tracker';

      const closeFooterBtn = document.createElement('button');
      closeFooterBtn.type = 'button';
      closeFooterBtn.className = 'jp-dismiss-text';
      closeFooterBtn.textContent = '× Dismiss';
      closeFooterBtn.addEventListener('click', () => {
        isDismissed = true;
        render(jobSkills, eligibilitySignals);
      });

      footer.appendChild(trackerLink);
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
      render(jobSkills, eligibilitySignals);
    });

    rootContainer.appendChild(pill);
  }

  function scanAndRender(force) {
    if (isDismissed) return;

    const currentUrl = window.location.href;
    if (currentUrl !== lastUrl) {
      lastUrl = currentUrl;
      lastSignature = '';
      autofillFeedback = '';
      autofillFeedbackTone = 'neutral';
    }

    const text = getVisibleJobText();
    const jobSkills = extractSkills(text);
    const eligibilitySignals = detectEligibilitySignals(text);
    const eligSig = eligibilitySignals.map((s) => `${s.tone}:${s.label}`).join(',');
    const profileSig =
      userProfile && typeof userProfile.introSnippet === 'string' && userProfile.introSnippet.trim()
        ? '1'
        : '0';
    const sig = `${userSkills.join(',')}||${jobSkills.join(',')}||${eligSig}||${profileSig}`;

    lastJobSkills = jobSkills;
    lastEligibility = eligibilitySignals;

    if (!force && sig === lastSignature) {
      return;
    }

    lastSignature = sig;
    render(jobSkills, eligibilitySignals);
  }

  function loadStorageAndInit() {
    let pending = 0;
    const onPartDone = () => {
      pending -= 1;
      if (pending <= 0) {
        scanAndRender(true);
      }
    };

    if (typeof chrome !== 'undefined' && chrome.storage) {
      if (chrome.storage.sync) {
        pending += 1;
        chrome.storage.sync.get([STORAGE_KEY], (result) => {
          const stored = result && Array.isArray(result[STORAGE_KEY]) ? result[STORAGE_KEY] : [];
          userSkills = stored.filter((item) => typeof item === 'string' && item.trim().length > 0);
          onPartDone();
        });
      }

      if (chrome.storage.local) {
        pending += 1;
        chrome.storage.local.get([PROFILE_STORAGE_KEY], (result) => {
          const stored =
            result && result[PROFILE_STORAGE_KEY] && typeof result[PROFILE_STORAGE_KEY] === 'object'
              ? result[PROFILE_STORAGE_KEY]
              : {};
          userProfile = stored;
          onPartDone();
        });
      }

      if (pending === 0) {
        scanAndRender(true);
      }

      if (chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener((changes, areaName) => {
          if (areaName === 'sync' && changes[STORAGE_KEY]) {
            const nextVal = changes[STORAGE_KEY].newValue;
            userSkills = Array.isArray(nextVal)
              ? nextVal.filter((item) => typeof item === 'string' && item.trim().length > 0)
              : [];
            scanAndRender(true);
          } else if (areaName === 'local' && changes[PROFILE_STORAGE_KEY]) {
            const nextProfile = changes[PROFILE_STORAGE_KEY].newValue;
            userProfile =
              nextProfile && typeof nextProfile === 'object' ? nextProfile : {};
            scanAndRender(true);
          }
        });
      }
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
  loadStorageAndInit();
})();
