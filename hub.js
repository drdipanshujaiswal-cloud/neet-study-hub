/* NEET Study Hub — Root Portal Controller (Sub-path Safe) */
(function () {
  'use strict';

  const STORAGE_PROGRESS = 'neet_study_hub_v1:progress';
  const STORAGE_LAST = 'neet_study_hub_v1:last_opened';
  const STORAGE_SETTINGS = 'neet_study_hub_v1:settings';

  let catalog = [];
  let activeFilter = 'ALL';
  let searchQuery = '';
  let deferredInstallPrompt = null;

  function readJSON(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJSON(key, val) {
    try {
      window.localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (_) {
      return false;
    }
  }

  function getSettings() {
    return Object.assign({ ttsMode: 'auto', theme: 'light' }, readJSON(STORAGE_SETTINGS, {}));
  }

  function saveSettings(patch) {
    const next = Object.assign(getSettings(), patch);
    writeJSON(STORAGE_SETTINGS, next);
    return next;
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
    const btn = document.getElementById('themeToggleBtn');
    if (btn) btn.textContent = theme === 'dark' ? '☀ लाइट' : '◐ डार्क';
  }

  function formatRelTime(iso) {
    if (!iso) return '';
    const diffMs = Date.now() - new Date(iso).getTime();
    const min = Math.floor(diffMs / 60000);
    if (min < 1) return 'अभी-अभी';
    if (min < 60) return `${min} मिनट पहले`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr} घंटे पहले`;
    const days = Math.floor(hr / 24);
    return `${days} दिन पहले`;
  }

  function updateNetworkChip() {
    const chip = document.getElementById('offlineChip');
    if (!chip) return;
    if (navigator.onLine) {
      chip.classList.remove('is-offline');
      chip.textContent = '● Offline Ready PWA';
    } else {
      chip.classList.add('is-offline');
      chip.textContent = '● Offline Mode';
    }
  }

  function renderStatsAndResume() {
    const progress = readJSON(STORAGE_PROGRESS, {});
    const totalChapters = catalog.length;
    const totalTools = catalog.reduce((sum, ch) => sum + ch.tools.length, 0);
    let completedCount = 0;

    catalog.forEach((ch) => {
      ch.tools.forEach((t) => {
        const rec = progress[`${ch.id}/${t.file}`];
        if (rec && rec.completed) completedCount++;
      });
    });

    const elCh = document.getElementById('statChapters');
    const elTools = document.getElementById('statTools');
    const elDone = document.getElementById('statDone');
    if (elCh) elCh.textContent = String(totalChapters);
    if (elTools) elTools.textContent = String(totalTools);
    if (elDone) elDone.textContent = `${completedCount}/${totalTools}`;

    const last = readJSON(STORAGE_LAST, null);
    const resumeKicker = document.getElementById('resumeKicker');
    const resumeTitle = document.getElementById('resumeTitle');
    const resumeMeta = document.getElementById('resumeMeta');
    const resumeFill = document.getElementById('resumeFill');
    const resumeLink = document.getElementById('resumeLink');

    if (last && last.path) {
      const pct = Math.min(100, Math.max(0, last.scrollPct || 0));
      resumeKicker.textContent = 'जहाँ छोड़ा था वहाँ से जारी रखें';
      resumeTitle.textContent = `${last.chapterTitle || last.chapter} — ${last.flow || ''}`;
      resumeMeta.textContent = `${last.label || last.tool} • ${pct}% पढ़ा • ${formatRelTime(last.lastVisited)}`;
      resumeFill.style.width = `${pct}%`;
      resumeLink.href = last.path;
      resumeLink.textContent = '▶ जारी रखें';
    } else if (catalog.length && catalog[0].tools.length) {
      const firstCh = catalog[0];
      const firstTool = firstCh.tools[0];
      resumeKicker.textContent = 'पढ़ाई शुरू करें';
      resumeTitle.textContent = `${firstCh.title_hi} — ${firstTool.flow}`;
      resumeMeta.textContent = `${firstTool.label} • सभी 24 ऑफलाइन टूल्स तैयार`;
      resumeFill.style.width = '0%';
      resumeLink.href = firstTool.path;
      resumeLink.textContent = '▶ अध्याय 1 खोलें';
    }
  }

  function renderChapters() {
    const container = document.getElementById('chaptersContainer');
    if (!container) return;
    const progress = readJSON(STORAGE_PROGRESS, {});
    const q = searchQuery.trim().toLowerCase();

    container.innerHTML = '';
    let renderedCount = 0;

    catalog.forEach((ch) => {
      const chapterMatches =
        !q ||
        ch.id.toLowerCase().includes(q) ||
        ch.title_hi.toLowerCase().includes(q) ||
        ch.title_en.toLowerCase().includes(q) ||
        ch.num.includes(q);

      const tools = ch.tools.filter((t) => {
        const flowMatch = activeFilter === 'ALL' || t.flow === activeFilter;
        const textMatch =
          chapterMatches ||
          t.label.toLowerCase().includes(q) ||
          t.file.toLowerCase().includes(q) ||
          t.flow.toLowerCase().includes(q) ||
          (t.page_title || '').toLowerCase().includes(q);
        return flowMatch && textMatch;
      });

      if (!tools.length) return;
      renderedCount++;

      // Overall chapter completion %
      let chDone = 0;
      ch.tools.forEach((t) => {
        if (progress[`${ch.id}/${t.file}`]?.completed) chDone++;
      });
      const chPct = Math.round((chDone / Math.max(1, ch.tools.length)) * 100);

      const card = document.createElement('article');
      card.className = 'chapter-card';
      card.id = `chapter-${ch.id}`;

      const head = document.createElement('div');
      head.className = 'chapter-head';
      head.innerHTML = `
        <div>
          <div class="chapter-id-row">
            <span class="ch-num">CH ${ch.num}</span>
            <span class="ch-slug">./Chapters/${ch.id}/</span>
          </div>
          <h3 class="chapter-title-hi">${ch.title_hi}</h3>
          <div class="chapter-title-en">${ch.title_en} • ${ch.unit}</div>
        </div>
        <div class="chapter-progress-wrap">
          <div class="chapter-progress-label">${chDone}/${ch.tools.length} पूर्ण (${chPct}%)</div>
          <div class="progress-track"><div class="progress-fill" style="width:${chPct}%"></div></div>
        </div>
      `;

      const grid = document.createElement('div');
      grid.className = 'tools-grid';

      tools.forEach((t) => {
        const rec = progress[`${ch.id}/${t.file}`];
        const isDone = Boolean(rec && rec.completed);
        const pct = rec ? rec.scrollPct || 0 : 0;
        const statusText = isDone ? '✓ पूर्ण' : pct > 0 ? `${pct}%` : 'नया';

        const a = document.createElement('a');
        a.className = 'tool-tile' + (isDone ? ' is-completed' : '');
        a.href = t.path; // Strictly relative ./Chapters/... path
        a.title = t.page_title || t.label;
        a.innerHTML = `
          <div class="tool-top">
            <span class="flow-tag">${t.flow}</span>
            <span class="tool-status">${statusText}</span>
          </div>
          <div class="tool-name">${t.label}</div>
          <div class="tool-meta">
            <span>${t.file}</span>
            <span>${t.size_kb} KB</span>
          </div>
        `;
        grid.appendChild(a);
      });

      card.append(head, grid);
      container.appendChild(card);
    });

    if (!renderedCount) {
      container.innerHTML = '<div class="empty-state">इस फ़िल्टर या खोज के लिए कोई टूल नहीं मिला। कृपया खोज बदलकर देखें।</div>';
    }
  }

  function renderDriveSlots(data) {
    const list = document.getElementById('driveList');
    if (!list || !data || !Array.isArray(data.items)) return;
    list.innerHTML = '';

    data.items.forEach((item) => {
      const hasUrl = Boolean(item.url && item.url.trim());
      const row = document.createElement('div');
      row.className = 'drive-slot' + (hasUrl ? ' is-linked' : '');
      row.innerHTML = `
        <div>
          <div class="drive-slot-title">${item.title}</div>
          <div class="drive-slot-desc">${item.description}</div>
        </div>
        ${
          hasUrl
            ? `<a class="drive-link-btn" href="${item.url}" target="_blank" rel="noopener noreferrer">Drive खोलें ↗</a>`
            : `<span class="drive-badge" title="${item.placeholder_hint || ''}">Slot Ready</span>`
        }
      `;
      list.appendChild(row);
    });
  }

  function renderVoices() {
    const box = document.getElementById('voiceListBox');
    const tts = window.NEET_HUB_TTS;
    if (!box) return;
    if (!tts || !tts.isSupported) {
      box.textContent = 'इस ब्राउज़र में Web Speech (speechSynthesis) उपलब्ध नहीं है।';
      return;
    }
    const indian = tts.listIndianVoices();
    if (indian.length) {
      box.innerHTML = indian
        .map((v) => `• <strong>${v.name}</strong> (${v.lang})${v.localService ? ' • local' : ''}`)
        .join('<br>');
    } else {
      const all = tts.getAllVoices();
      box.textContent = all.length
        ? `hi-IN/en-IN voice नहीं मिली; ${all.length} अन्य device voices उपलब्ध हैं (Auto fallback सक्रिय रहेगा)।`
        : 'ब्राउज़र voices लोड हो रही हैं — कुछ सेकंड बाद Test Audio दबाएं।';
    }
  }

  function setupEvents() {
    // Theme toggle
    const themeBtn = document.getElementById('themeToggleBtn');
    applyTheme(getSettings().theme);
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const next = getSettings().theme === 'dark' ? 'light' : 'dark';
        saveSettings({ theme: next });
        applyTheme(next);
      });
    }

    // Search
    const searchInput = document.getElementById('searchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value || '';
        renderChapters();
      });
    }

    // Flow filters
    document.querySelectorAll('.filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.getAttribute('data-filter') || 'ALL';
        document.querySelectorAll('.filter-pill').forEach((b) => b.classList.toggle('is-active', b === btn));
        renderChapters();
      });
    });

    // TTS Controls
    const ttsModeSel = document.getElementById('ttsModeSel');
    if (ttsModeSel && window.NEET_HUB_TTS) {
      ttsModeSel.value = window.NEET_HUB_TTS.getMode();
      ttsModeSel.addEventListener('change', () => {
        window.NEET_HUB_TTS.setMode(ttsModeSel.value);
      });
    }
    document.getElementById('testHiBtn')?.addEventListener('click', () => {
      window.NEET_HUB_TTS?.testSpeak('hi-IN', 'नमस्ते! नीट स्टडी हब हिन्दी आवाज़ में तैयार है।');
    });
    document.getElementById('testEnBtn')?.addEventListener('click', () => {
      window.NEET_HUB_TTS?.testSpeak('en-IN', 'Hello! NEET Study Hub Indian English audio is working.');
    });

    if ('speechSynthesis' in window && typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', renderVoices);
    }

    // Progress Export / Import / Reset
    document.getElementById('exportProgressBtn')?.addEventListener('click', () => {
      const payload = {
        app: 'neet-study-hub',
        exportedAt: new Date().toISOString(),
        progress: readJSON(STORAGE_PROGRESS, {}),
        lastOpened: readJSON(STORAGE_LAST, null),
        settings: getSettings(),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'neet_study_hub_progress.json';
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById('importProgressInput')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || '{}'));
          if (parsed.progress) writeJSON(STORAGE_PROGRESS, parsed.progress);
          if (parsed.lastOpened) writeJSON(STORAGE_LAST, parsed.lastOpened);
          if (parsed.settings) {
            writeJSON(STORAGE_SETTINGS, parsed.settings);
            applyTheme(parsed.settings.theme);
          }
          renderStatsAndResume();
          renderChapters();
        } catch (_) {
          alert('अमान्य JSON फ़ाइल। कृपया सही बैकअप चुनें।');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    document.getElementById('resetProgressBtn')?.addEventListener('click', () => {
      if (!confirm('क्या आप सभी resume प्रगति रीसेट करना चाहते हैं?')) return;
      try {
        window.localStorage.removeItem(STORAGE_PROGRESS);
        window.localStorage.removeItem(STORAGE_LAST);
      } catch (_) {}
      renderStatsAndResume();
      renderChapters();
    });

    // Install PWA button
    const installBtn = document.getElementById('installBtn');
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (installBtn) installBtn.hidden = false;
    });
    installBtn?.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      installBtn.hidden = true;
    });

    // Network status & bfcache refresh (when returning via Back button from a chapter)
    window.addEventListener('online', updateNetworkChip);
    window.addEventListener('offline', updateNetworkChip);
    window.addEventListener('pageshow', () => {
      if (catalog.length) {
        renderStatsAndResume();
        renderChapters();
      }
    });
  }

  async function init() {
    setupEvents();
    updateNetworkChip();
    renderVoices();

    try {
      const [catRes, driveRes] = await Promise.all([
        fetch('./catalog.json'),
        fetch('./drive_links.json'),
      ]);
      catalog = await catRes.json();
      const driveData = await driveRes.json();
      renderStatsAndResume();
      renderChapters();
      renderDriveSlots(driveData);
    } catch (_) {
      const container = document.getElementById('chaptersContainer');
      if (container) {
        container.innerHTML =
          '<div class="empty-state">डेटा लोड नहीं हो सका। कृपया इसे HTTP/GitHub Pages से खोलें।</div>';
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
