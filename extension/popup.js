(() => {
  'use strict';

  const STORAGE_KEY = 'jobpilotSkills';
  const PROFILE_STORAGE_KEY = 'jobpilotProfile';

  const PROFILE_FIELDS = [
    'fullName',
    'email',
    'phone',
    'location',
    'linkedinUrl',
    'githubUrl',
    'portfolioUrl',
    'introSnippet',
  ];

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

  const ALL_SKILLS = SKILL_PATTERNS.map((entry) => entry[0]);

  // Header & tab elements
  const activeCountEl = document.getElementById('active-count');
  const tabStackEl = document.getElementById('tab-stack');
  const tabProfileEl = document.getElementById('tab-profile');
  const panelStackEl = document.getElementById('panel-stack');
  const panelProfileEl = document.getElementById('panel-profile');
  const footerPrivacyEl = document.getElementById('footer-privacy-note');

  // Stack tab elements
  const saveStatusEl = document.getElementById('save-status');
  const pasteInputEl = document.getElementById('paste-input');
  const extractBtnEl = document.getElementById('extract-btn');
  const clearBtnEl = document.getElementById('clear-btn');
  const searchInputEl = document.getElementById('search-input');
  const skillsGridEl = document.getElementById('skills-grid');

  // Profile tab elements
  const profileFormEl = document.getElementById('profile-form');
  const profileStatusEl = document.getElementById('profile-status');
  const clearProfileBtnEl = document.getElementById('clear-profile-btn');
  const profileInputMap = {};
  for (let i = 0; i < PROFILE_FIELDS.length; i += 1) {
    const field = PROFILE_FIELDS[i];
    profileInputMap[field] = document.getElementById(`profile-${field}`);
  }

  let activeTab = 'stack';
  let selectedSkills = new Set();
  let savedProfile = {};
  let statusTimer = null;
  let profileStatusTimer = null;

  function extractSkillsFromText(raw) {
    const normalized = raw.replace(/\s+/g, ' ').trim();
    if (!normalized) return [];

    const found = new Set();

    // Exact canonical pattern pass
    for (let i = 0; i < SKILL_PATTERNS.length; i += 1) {
      const name = SKILL_PATTERNS[i][0];
      const pattern = SKILL_PATTERNS[i][1];
      if (pattern.test(normalized)) {
        found.add(name);
      }
    }

    // Also match exact comma/newline tokens (handles standalone "Go")
    const tokens = raw
      .split(/[,;\n|/]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    const tokenSet = new Set(tokens);
    for (let i = 0; i < ALL_SKILLS.length; i += 1) {
      if (tokenSet.has(ALL_SKILLS[i].toLowerCase())) {
        found.add(ALL_SKILLS[i]);
      }
    }

    return ALL_SKILLS.filter((skill) => found.has(skill));
  }

  function showStatus(message) {
    if (!saveStatusEl) return;
    saveStatusEl.textContent = message;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      saveStatusEl.textContent = '';
    }, 2200);
  }

  function showProfileStatus(message) {
    if (!profileStatusEl) return;
    profileStatusEl.textContent = message;
    if (profileStatusTimer) clearTimeout(profileStatusTimer);
    profileStatusTimer = setTimeout(() => {
      profileStatusEl.textContent = '';
    }, 2400);
  }

  function countPopulatedProfileFields(profile) {
    let count = 0;
    for (let i = 0; i < PROFILE_FIELDS.length; i += 1) {
      const key = PROFILE_FIELDS[i];
      if (profile && typeof profile[key] === 'string' && profile[key].trim().length > 0) {
        count += 1;
      }
    }
    return count;
  }

  function updateCountBadge() {
    if (!activeCountEl) return;
    if (activeTab === 'profile') {
      const filled = countPopulatedProfileFields(savedProfile);
      activeCountEl.textContent = `${filled}/${PROFILE_FIELDS.length} saved`;
      activeCountEl.classList.toggle('is-empty', filled === 0);
    } else {
      const count = selectedSkills.size;
      activeCountEl.textContent = `${count} active`;
      activeCountEl.classList.toggle('is-empty', count === 0);
    }
  }

  function setActiveTab(nextTab) {
    activeTab = nextTab === 'profile' ? 'profile' : 'stack';
    const isStack = activeTab === 'stack';

    if (tabStackEl) {
      tabStackEl.classList.toggle('is-active', isStack);
      tabStackEl.setAttribute('aria-selected', isStack ? 'true' : 'false');
    }
    if (tabProfileEl) {
      tabProfileEl.classList.toggle('is-active', !isStack);
      tabProfileEl.setAttribute('aria-selected', !isStack ? 'true' : 'false');
    }
    if (panelStackEl) {
      panelStackEl.hidden = !isStack;
    }
    if (panelProfileEl) {
      panelProfileEl.hidden = isStack;
    }
    if (footerPrivacyEl) {
      footerPrivacyEl.textContent = isStack
        ? 'Stored locally in Chrome sync · 0 KB uploaded'
        : 'Stored locally in chrome.storage.local · Never uploaded · Never auto-submits.';
    }

    updateCountBadge();
  }

  function persistSkills(statusMessage) {
    const ordered = ALL_SKILLS.filter((skill) => selectedSkills.has(skill));
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.set({ [STORAGE_KEY]: ordered }, () => {
        showStatus(statusMessage || 'Saved');
      });
    } else {
      showStatus(statusMessage || 'Saved');
    }
  }

  function renderSkillChips() {
    if (!skillsGridEl) return;
    const query = searchInputEl ? searchInputEl.value.trim().toLowerCase() : '';

    while (skillsGridEl.firstChild) {
      skillsGridEl.removeChild(skillsGridEl.firstChild);
    }

    // Show selected skills first when no search query is active
    const filtered = ALL_SKILLS.filter((skill) =>
      query ? skill.toLowerCase().includes(query) : true
    ).sort((a, b) => {
      const aActive = selectedSkills.has(a) ? 0 : 1;
      const bActive = selectedSkills.has(b) ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return ALL_SKILLS.indexOf(a) - ALL_SKILLS.indexOf(b);
    });

    for (let i = 0; i < filtered.length; i += 1) {
      const skill = filtered[i];
      const isActive = selectedSkills.has(skill);

      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'skill-chip' + (isActive ? ' is-active' : '');
      chip.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      chip.textContent = isActive ? `✓ ${skill}` : skill;

      chip.addEventListener('click', () => {
        if (selectedSkills.has(skill)) {
          selectedSkills.delete(skill);
        } else {
          selectedSkills.add(skill);
        }
        updateCountBadge();
        renderSkillChips();
        persistSkills('Saved');
      });

      skillsGridEl.appendChild(chip);
    }
  }

  function readProfileFromForm() {
    const profile = {};
    for (let i = 0; i < PROFILE_FIELDS.length; i += 1) {
      const key = PROFILE_FIELDS[i];
      const input = profileInputMap[key];
      const raw = input && typeof input.value === 'string' ? input.value : '';
      profile[key] = key === 'introSnippet' ? raw.trim() : raw.trim();
    }
    return profile;
  }

  function populateProfileForm(profile) {
    const safe = profile && typeof profile === 'object' ? profile : {};
    for (let i = 0; i < PROFILE_FIELDS.length; i += 1) {
      const key = PROFILE_FIELDS[i];
      const input = profileInputMap[key];
      if (input) {
        input.value = typeof safe[key] === 'string' ? safe[key] : '';
      }
    }
  }

  function persistProfile(profile, statusMessage) {
    savedProfile = profile;
    updateCountBadge();

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ [PROFILE_STORAGE_KEY]: profile }, () => {
        showProfileStatus(statusMessage || 'Saved locally in Chrome');
      });
    } else {
      showProfileStatus(statusMessage || 'Saved locally in Chrome');
    }
  }

  // Tab bindings
  if (tabStackEl) {
    tabStackEl.addEventListener('click', () => setActiveTab('stack'));
  }
  if (tabProfileEl) {
    tabProfileEl.addEventListener('click', () => setActiveTab('profile'));
  }

  // Stack bindings
  if (extractBtnEl && pasteInputEl) {
    extractBtnEl.addEventListener('click', () => {
      const raw = pasteInputEl.value || '';
      const detected = extractSkillsFromText(raw);
      if (detected.length === 0) {
        showStatus('No canonical skills found');
        return;
      }

      let added = 0;
      for (let i = 0; i < detected.length; i += 1) {
        if (!selectedSkills.has(detected[i])) {
          selectedSkills.add(detected[i]);
          added += 1;
        }
      }

      pasteInputEl.value = '';
      updateCountBadge();
      renderSkillChips();
      persistSkills(added > 0 ? `Added ${added} skill${added === 1 ? '' : 's'}` : 'Already saved');
    });
  }

  if (clearBtnEl) {
    clearBtnEl.addEventListener('click', () => {
      if (selectedSkills.size === 0) return;
      selectedSkills.clear();
      updateCountBadge();
      renderSkillChips();
      persistSkills('Cleared');
    });
  }

  if (searchInputEl) {
    searchInputEl.addEventListener('input', renderSkillChips);
  }

  // Autofill Profile bindings
  if (profileFormEl) {
    profileFormEl.addEventListener('submit', (event) => {
      event.preventDefault();
      const nextProfile = readProfileFromForm();
      persistProfile(nextProfile, 'Saved locally in Chrome');
    });
  }

  if (clearProfileBtnEl) {
    clearProfileBtnEl.addEventListener('click', () => {
      const emptyProfile = {};
      for (let i = 0; i < PROFILE_FIELDS.length; i += 1) {
        emptyProfile[PROFILE_FIELDS[i]] = '';
      }
      populateProfileForm(emptyProfile);
      savedProfile = emptyProfile;
      updateCountBadge();

      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.remove([PROFILE_STORAGE_KEY], () => {
          showProfileStatus('Profile cleared');
        });
      } else {
        showProfileStatus('Profile cleared');
      }
    });
  }

  function init() {
    // Load canonical skills from chrome.storage.sync
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.get([STORAGE_KEY], (result) => {
        const stored = result && Array.isArray(result[STORAGE_KEY]) ? result[STORAGE_KEY] : [];
        selectedSkills = new Set(stored.filter((s) => ALL_SKILLS.includes(s)));
        updateCountBadge();
        renderSkillChips();
      });
    } else {
      updateCountBadge();
      renderSkillChips();
    }

    // Load local-only autofill profile from chrome.storage.local
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get([PROFILE_STORAGE_KEY], (result) => {
        const stored =
          result && result[PROFILE_STORAGE_KEY] && typeof result[PROFILE_STORAGE_KEY] === 'object'
            ? result[PROFILE_STORAGE_KEY]
            : {};
        savedProfile = stored;
        populateProfileForm(savedProfile);
        updateCountBadge();
      });
    }
  }

  init();
})();
