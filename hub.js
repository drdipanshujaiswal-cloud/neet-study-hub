/* Study Hub — SPA Router & Dark App Controller (Sub-path Safe, v2)
 * Preserves existing localStorage keys:
 *   neet_study_hub_v1:progress
 *   neet_study_hub_v1:last_opened
 *   neet_study_hub_v1:settings
 */
(function () {
  'use strict';

  const STORAGE_PROGRESS = 'neet_study_hub_v1:progress';
  const STORAGE_LAST = 'neet_study_hub_v1:last_opened';
  const STORAGE_SETTINGS = 'neet_study_hub_v1:settings';

  let catalog = { tracks: [] };
  let driveData = { items: [] };
  let deferredInstallPrompt = null;

  // Navigation state driven by URL hash so back/forward works cleanly on sub-path
  let state = {
    view: 'home', // 'home' | 'track' | 'chapter'
    trackId: 'neet',
    chapterId: null,
    chapterTab: 'question', // 'question' | 'book' | 'lecture'
    neetFilter: 'All Tracks',
  };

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
    return Object.assign({ ttsMode: 'auto', theme: 'dark' }, readJSON(STORAGE_SETTINGS, {}));
  }

  function saveSettings(patch) {
    const next = Object.assign(getSettings(), patch);
    writeJSON(STORAGE_SETTINGS, next);
    return next;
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

  function trackIconSVG(icon) {
    if (icon === 'shield') {
      return `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l7 3v6c0 5-3.4 9.5-7 11-3.6-1.5-7-6-7-11V5l7-3z"/><path d="M12 8v6M9 11h6"/></svg>`;
    }
    if (icon === 'stethoscope') {
      return `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3v6a4 4 0 008 0V3"/><path d="M10 13v2a5 5 0 0010 0v-2"/><circle cx="20" cy="11" r="2"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3c0 5 10 5 10 10s-10 5-10 10"/><path d="M17 3c0 5-10 5-10 10s10 5 10 10"/><path d="M8.5 7h7M8.5 17h7M7.2 12h9.6"/></svg>`;
  }

  function chevronSVG() {
    return `<svg class="chevron" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>`;
  }

  function findTrack(id) {
    return (catalog.tracks || []).find((t) => t.id === id) || null;
  }

  function findChapter(trackId, chapterId) {
    const t = findTrack(trackId);
    if (t) {
      const ch = t.chapters.find((c) => c.id === chapterId);
      if (ch) return { track: t, chapter: ch };
    }
    for (const tr of catalog.tracks || []) {
      const ch = tr.chapters.find((c) => c.id === chapterId);
      if (ch) return { track: tr, chapter: ch };
    }
    return null;
  }

  function getProgressStats() {
    const progress = readJSON(STORAGE_PROGRESS, {});
    let totalTools = 0;
    let doneTools = 0;
    let totalChapters = 0;
    (catalog.tracks || []).forEach((tr) => {
      totalChapters += tr.chapters.length;
      tr.chapters.forEach((ch) => {
        (ch.questions || []).forEach((q) => {
          totalTools++;
          if (progress[`${ch.id}/${q.file}`]?.completed) doneTools++;
        });
      });
    });
    return { totalChapters, totalTools, doneTools, progress };
  }

  function getChapterProgress(ch, progress) {
    const qs = ch.questions || [];
    if (!qs.length) return { done: 0, total: 0, pct: 0 };
    let done = 0;
    qs.forEach((q) => {
      if (progress[`${ch.id}/${q.file}`]?.completed) done++;
    });
    return { done, total: qs.length, pct: Math.round((done / qs.length) * 100) };
  }

  // Hash Routing
  function parseHash() {
    const raw = (window.location.hash || '').replace(/^#\/?/, '');
    if (!raw || raw === 'home') {
      state.view = 'home';
      return;
    }
    const parts = raw.split('/');
    if (parts[0] === 'track' && parts[1]) {
      const tr = findTrack(parts[1]);
      if (tr) {
        state.view = 'track';
        state.trackId = tr.id;
        return;
      }
    }
    if (parts[0] === 'chapter' && parts[1]) {
      const found = findChapter(state.trackId, parts[1]);
      if (found) {
        state.view = 'chapter';
        state.trackId = found.track.id;
        state.chapterId = found.chapter.id;
        if (parts[2] && ['question', 'book', 'lecture'].includes(parts[2])) {
          state.chapterTab = parts[2];
        } else {
          state.chapterTab = 'question';
        }
        return;
      }
    }
    state.view = 'home';
  }

  function navigate(hash) {
    if (window.location.hash === hash) {
      parseHash();
      render();
    } else {
      window.location.hash = hash;
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function updateHeaderAndNav() {
    const backBtn = document.getElementById('backBtn');
    const brandLogo = document.getElementById('brandLogo');
    const titleEl = document.getElementById('headerTitle');
    const subEl = document.getElementById('headerSub');

    document.body.setAttribute('data-view', state.view);

    let activeNav = 'home';
    if (state.view === 'home') {
      backBtn.hidden = true;
      backBtn.setAttribute('hidden', '');
      backBtn.setAttribute('aria-hidden', 'true');
      brandLogo.hidden = false;
      brandLogo.removeAttribute('hidden');
      brandLogo.setAttribute('aria-hidden', 'false');
      titleEl.textContent = 'Study Hub';
      subEl.textContent = 'CCH · NEET · MBBS • Offline PWA';
      document.title = 'Study Hub — CCH · NEET · MBBS';
      activeNav = 'home';
    } else if (state.view === 'track') {
      const tr = findTrack(state.trackId);
      backBtn.hidden = false;
      backBtn.removeAttribute('hidden');
      backBtn.setAttribute('aria-hidden', 'false');
      brandLogo.hidden = true;
      brandLogo.setAttribute('hidden', '');
      brandLogo.setAttribute('aria-hidden', 'true');
      const trLabel = tr ? `${tr.title} Track` : 'Chapters';
      titleEl.textContent = trLabel;
      subEl.textContent = tr ? tr.subtitle : '';
      document.title = `${trLabel} — Study Hub`;
      activeNav = tr ? tr.id : 'home';
    } else if (state.view === 'chapter') {
      const found = findChapter(state.trackId, state.chapterId);
      backBtn.hidden = false;
      backBtn.removeAttribute('hidden');
      backBtn.setAttribute('aria-hidden', 'false');
      brandLogo.hidden = true;
      brandLogo.setAttribute('hidden', '');
      brandLogo.setAttribute('aria-hidden', 'true');
      const chLabel = found ? `${found.chapter.code} · ${found.chapter.title_hi}` : 'Chapter';
      titleEl.textContent = chLabel;
      subEl.textContent = found ? `${found.track.title} • ${found.chapter.title_en}` : '';
      document.title = `${chLabel} · ${state.chapterTab.toUpperCase()} — Study Hub`;
      activeNav = found ? found.track.id : 'home';
    }

    document.querySelectorAll('.bnav-item').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-nav') === activeNav);
    });
  }

  function updateNetworkDot() {
    const dot = document.getElementById('offlineChip');
    if (!dot) return;
    dot.classList.toggle('is-offline', !navigator.onLine);
    dot.title = navigator.onLine ? 'Online • Offline PWA Ready' : 'Offline Mode Active';
  }

  function renderDriveItems(targetEl) {
    if (!targetEl) return;
    const items = (driveData && driveData.items) || [];
    targetEl.innerHTML = '';
    items.forEach((item) => {
      const hasUrl = Boolean(item.url && item.url.trim());
      const row = document.createElement('div');
      row.className = 'drive-mini-item' + (hasUrl ? ' is-linked' : '');
      row.innerHTML = `
        <div style="min-width:0">
          <div class="drive-mini-title">${item.title}</div>
          <div class="drive-mini-sub">${item.description}</div>
        </div>
        ${
          hasUrl
            ? `<a class="slot-pill slot-pill-link" href="${item.url}" target="_blank" rel="noopener noreferrer">Open ↗</a>`
            : `<span class="slot-pill" title="${item.placeholder_hint || ''}">Slot</span>`
        }
      `;
      targetEl.appendChild(row);
    });
  }

  function openSlotModal(title, subtitle, hint) {
    const modal = document.getElementById('slotModal');
    document.getElementById('slotModalTitle').textContent = title;
    document.getElementById('slotModalBody').textContent = `${subtitle} — ${hint || 'Google Drive placeholder slot तैयार है।'}`;
    modal.hidden = false;
  }

  function openEmbedModal(title, subtitle, url, isVideo) {
    const modal = document.getElementById('embedModal');
    const wrap = document.getElementById('embedFrameWrap');
    const iframe = document.getElementById('embedIframe');
    const extLink = document.getElementById('embedExtLink');
    document.getElementById('embedModalTitle').textContent = title;
    document.getElementById('embedModalSub').textContent = subtitle || '';
    wrap.classList.toggle('is-video', Boolean(isVideo));
    iframe.src = url;
    extLink.href = url.includes('/embed/') ? url.replace('/embed/', '/watch?v=') : url;
    modal.hidden = false;
  }

  function closeEmbedModal() {
    const modal = document.getElementById('embedModal');
    const iframe = document.getElementById('embedIframe');
    if (iframe) iframe.src = 'about:blank';
    if (modal) modal.hidden = true;
  }

  // ---------- View 1: Home / Tracks ----------
  function renderHome(root) {
    const { totalChapters, totalTools, doneTools } = getProgressStats();
    const last = readJSON(STORAGE_LAST, null);

    let html = `
      <div class="home-hero">
        <h2>Your Study Tracks</h2>
        <p>सभी ऑफलाइन HTML टूल्स, ऑडियो गाइड और resume प्रगति एक ही जगह।</p>
      </div>
    `;

    if (last && last.path) {
      const pct = Math.min(100, Math.max(0, last.scrollPct || 0));
      html += `
        <a class="resume-strip" href="${last.path}">
          <div class="resume-left">
            <div class="resume-kicker">जहाँ छोड़ा था वहाँ से जारी रखें</div>
            <div class="resume-title">${last.chapterTitle || last.chapter} — ${last.flow || last.tool}</div>
            <div class="resume-meta">${last.label || last.tool} • ${pct}% पढ़ा • ${formatRelTime(last.lastVisited)}</div>
            <div class="resume-bar"><div class="resume-bar-fill" style="width:${pct}%"></div></div>
          </div>
          <span class="resume-cta">▶ Resume</span>
        </a>
      `;
    }

    html += `<div class="section-kicker"><span>Tracks</span><span>${totalChapters} Chapters</span></div>`;
    html += `<div class="tracks-stack" id="tracksStack"></div>`;

    html += `
      <div class="summary-grid">
        <div class="summary-tile">
          <div class="summary-val">${(catalog.tracks || []).length}</div>
          <div class="summary-lbl">Active Tracks</div>
        </div>
        <div class="summary-tile">
          <div class="summary-val">${totalTools}</div>
          <div class="summary-lbl">Live Offline Tools</div>
        </div>
        <div class="summary-tile">
          <div class="summary-val">${doneTools}/${totalTools}</div>
          <div class="summary-lbl">Completed</div>
        </div>
      </div>

      <section class="drive-card">
        <div class="drive-card-head">
          <h3>Google Drive Heavy Resources</h3>
          <span class="slot-pill">No .zip/video in Git</span>
        </div>
        <div class="drive-mini-list" id="driveHomeList"></div>
      </section>
    `;

    root.innerHTML = html;

    const stack = document.getElementById('tracksStack');
    (catalog.tracks || []).forEach((tr) => {
      const iconCls = tr.id === 'cch' ? 'track-icon' : tr.id === 'neet' ? 'track-icon track-icon-blue' : 'track-icon track-icon-purple';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'track-card';
      btn.setAttribute('data-track-id', tr.id);
      btn.innerHTML = `
        <div class="track-left">
          <span class="${iconCls}">${trackIconSVG(tr.icon)}</span>
          <div>
            <div class="track-title">${tr.title}</div>
            <div class="track-sub">${tr.subtitle}</div>
          </div>
        </div>
        ${chevronSVG()}
      `;
      btn.addEventListener('click', () => navigate(`#track/${tr.id}`));
      stack.appendChild(btn);
    });

    renderDriveItems(document.getElementById('driveHomeList'));
  }

  // ---------- View 2: Chapter List ----------
  function renderTrack(root) {
    const tr = findTrack(state.trackId);
    if (!tr) {
      navigate('#home');
      return;
    }
    const { progress } = getProgressStats();

    let html = '';
    if (tr.id === 'neet' && Array.isArray(tr.filters)) {
      html += `<div class="chip-row" role="tablist" aria-label="Subject filters">`;
      tr.filters.forEach((f) => {
        const active = state.neetFilter === f ? ' is-active' : '';
        html += `<button class="filter-chip${active}" type="button" data-filter="${f}">${f}</button>`;
      });
      html += `</div>`;
    }

    html += `<div class="section-kicker"><span>${tr.title} Chapters</span><span>${tr.subtitle}</span></div>`;
    html += `<div class="chapter-list" id="chapterList"></div>`;
    root.innerHTML = html;

    root.querySelectorAll('.filter-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.neetFilter = chip.getAttribute('data-filter') || 'All Tracks';
        renderTrack(root);
      });
    });

    const listEl = document.getElementById('chapterList');
    const filtered = tr.chapters.filter((ch) => {
      if (tr.id !== 'neet' || state.neetFilter === 'All Tracks') return true;
      return ch.subject === state.neetFilter;
    });

    if (!filtered.length) {
      listEl.innerHTML = `
        <div class="empty-box">
          <strong>${state.neetFilter} — जल्द आ रहा है</strong>
          अभी <strong>Biology</strong> के सभी 4 अध्याय (CH01–CH04) लाइव हैं। Physics और Chemistry के HTML टूल्स जुड़ते ही यहाँ दिखेंगे।
        </div>
      `;
      return;
    }

    filtered.forEach((ch) => {
      const stats = getChapterProgress(ch, progress);
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'chapter-row';
      row.setAttribute('data-chapter-id', ch.id);
      row.innerHTML = `
        <div class="chapter-row-left">
          <span class="ch-badge">${ch.code}</span>
          <div class="chapter-row-info">
            <div class="chapter-row-title">${ch.code} · ${ch.title_hi}</div>
            <div class="chapter-row-meta">
              <span class="live-tag">${ch.status}</span>
              <span>${ch.subject}</span>
              <span>${stats.done}/${stats.total} done</span>
            </div>
            <div class="ch-mini-bar"><div class="ch-mini-fill" style="width:${stats.pct}%"></div></div>
          </div>
        </div>
        ${chevronSVG()}
      `;
      row.addEventListener('click', () => navigate(`#chapter/${ch.id}/question`));
      listEl.appendChild(row);
    });
  }

  // ---------- View 3: Chapter Detail (QUESTION | BOOK | LECTURE) ----------
  function renderChapter(root) {
    const found = findChapter(state.trackId, state.chapterId);
    if (!found) {
      navigate('#home');
      return;
    }
    const { track, chapter } = found;
    const progress = readJSON(STORAGE_PROGRESS, {});
    const stats = getChapterProgress(chapter, progress);

    const tabs = [
      ['question', 'QUESTION'],
      ['book', 'BOOK'],
      ['lecture', 'LECTURE'],
    ];

    let html = `
      <div class="chapter-hero-card">
        <div style="min-width:0">
          <div class="ch-hero-title">${chapter.code} · ${chapter.title_hi}</div>
          <div class="ch-hero-sub">${track.title} · ${chapter.title_en} · ./Chapters/${chapter.id}/</div>
        </div>
        <div class="ch-hero-pct">${stats.pct}%<div style="font-size:10.5px;color:var(--muted);font-weight:600">${stats.done}/${stats.total}</div></div>
      </div>

      <div class="segmented-tabs" role="tablist" aria-label="Chapter content tabs">
        ${tabs
          .map(
            ([id, label]) =>
              `<button class="seg-tab${state.chapterTab === id ? ' is-active' : ''}" type="button" role="tab" aria-selected="${state.chapterTab === id}" data-tab="${id}">${label}</button>`
          )
          .join('')}
      </div>

      <div class="cards-grid-2" id="chapterCardsGrid"></div>
    `;

    root.innerHTML = html;

    root.querySelectorAll('.seg-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.getAttribute('data-tab') || 'question';
        state.chapterTab = nextTab;
        navigate(`#chapter/${chapter.id}/${nextTab}`);
      });
    });

    const grid = document.getElementById('chapterCardsGrid');
    const items =
      state.chapterTab === 'question'
        ? chapter.questions || []
        : state.chapterTab === 'book'
        ? chapter.books || []
        : chapter.lectures || [];

    items.forEach((item) => {
      const card = document.createElement('article');
      card.className = 'preview-card';

      let badgeText = 'PENDING';
      let badgeCls = 'status-badge';
      if (state.chapterTab === 'question' && item.file) {
        const rec = progress[`${chapter.id}/${item.file}`];
        if (rec?.completed) {
          badgeText = 'DONE ✓';
          badgeCls = 'status-badge is-done';
        } else if (rec && (rec.scrollPct || 0) > 0) {
          badgeText = `${rec.scrollPct}%`;
          badgeCls = 'status-badge is-progress';
        }
      } else if (item.url && item.url.trim()) {
        badgeText = 'LIVE';
        badgeCls = 'status-badge is-live';
      } else if (item.flagged_url) {
        badgeText = 'DRIVE 404';
        badgeCls = 'status-badge is-flagged';
      } else {
        badgeText = 'PENDING';
        badgeCls = 'status-badge is-slot';
      }

      const btnCls = `action-btn btn-${item.color || 'teal'}`;
      let actionHtml = '';
      if (state.chapterTab === 'question' && item.path) {
        actionHtml = `<a class="${btnCls}" href="${item.path}">${item.btn || 'Open Preview'}</a>`;
      } else if (item.url && item.url.trim()) {
        actionHtml = `<button class="${btnCls}" type="button" data-embed="1">${item.btn || 'Open Preview'}</button>`;
      } else {
        actionHtml = `<button class="${btnCls}" type="button" data-slot="1">${item.btn || 'Open Preview'}</button>`;
      }

      card.innerHTML = `
        <div class="preview-card-top">
          <div style="min-width:0">
            <div class="preview-title">${item.title}</div>
            <div class="preview-sub">${item.subtitle}</div>
          </div>
          <span class="${badgeCls}">${badgeText}</span>
        </div>
        ${actionHtml}
      `;

      const embedBtn = card.querySelector('[data-embed="1"]');
      if (embedBtn) {
        embedBtn.addEventListener('click', () =>
          openEmbedModal(
            `${chapter.code} · ${item.title}`,
            `${track.title} • ${item.subtitle}`,
            item.url,
            state.chapterTab === 'lecture'
          )
        );
      }

      const slotBtn = card.querySelector('[data-slot="1"]');
      if (slotBtn) {
        slotBtn.addEventListener('click', () =>
          openSlotModal(`${chapter.code} · ${item.title}`, item.subtitle, item.slot_hint)
        );
      }

      grid.appendChild(card);
    });
  }

  function render() {
    updateHeaderAndNav();
    const root = document.getElementById('viewRoot');
    if (!root) return;
    if (state.view === 'home') renderHome(root);
    else if (state.view === 'track') renderTrack(root);
    else if (state.view === 'chapter') renderChapter(root);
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
        ? `hi-IN/en-IN voice नहीं मिली; ${all.length} device voices उपलब्ध हैं (Auto fallback सक्रिय)।`
        : 'Voices लोड हो रही हैं — कुछ सेकंड बाद Test दबाएं।';
    }
  }

  function setupEvents() {
    // Bottom nav
    document.querySelectorAll('.bnav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nav = btn.getAttribute('data-nav');
        if (nav === 'home') navigate('#home');
        else navigate(`#track/${nav}`);
      });
    });

    // Header Back
    document.getElementById('backBtn')?.addEventListener('click', () => {
      if (state.view === 'chapter') navigate(`#track/${state.trackId}`);
      else navigate('#home');
    });

    // Settings Modal
    const settingsModal = document.getElementById('settingsModal');
    document.getElementById('settingsBtn')?.addEventListener('click', () => {
      renderVoices();
      renderDriveItems(document.getElementById('driveSlotsModal'));
      settingsModal.hidden = false;
    });
    document.getElementById('closeSettingsBtn')?.addEventListener('click', () => {
      settingsModal.hidden = true;
    });
    settingsModal?.addEventListener('click', (e) => {
      if (e.target === settingsModal) settingsModal.hidden = true;
    });

    // Slot Modal
    const slotModal = document.getElementById('slotModal');
    document.getElementById('closeSlotBtn')?.addEventListener('click', () => (slotModal.hidden = true));
    document.getElementById('slotOkBtn')?.addEventListener('click', () => (slotModal.hidden = true));
    slotModal?.addEventListener('click', (e) => {
      if (e.target === slotModal) slotModal.hidden = true;
    });

    // Embed Modal (PDF / YouTube)
    const embedModal = document.getElementById('embedModal');
    document.getElementById('closeEmbedBtn')?.addEventListener('click', closeEmbedModal);
    embedModal?.addEventListener('click', (e) => {
      if (e.target === embedModal) closeEmbedModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (embedModal && !embedModal.hidden) closeEmbedModal();
        if (slotModal && !slotModal.hidden) slotModal.hidden = true;
        if (settingsModal && !settingsModal.hidden) settingsModal.hidden = true;
      }
    });

    // TTS Controls
    const ttsModeSel = document.getElementById('ttsModeSel');
    if (ttsModeSel && window.NEET_HUB_TTS) {
      ttsModeSel.value = window.NEET_HUB_TTS.getMode();
      ttsModeSel.addEventListener('change', () => window.NEET_HUB_TTS.setMode(ttsModeSel.value));
    }
    document.getElementById('testHiBtn')?.addEventListener('click', () => {
      window.NEET_HUB_TTS?.testSpeak('hi-IN', 'नमस्ते! स्टडी हब हिन्दी आवाज़ में तैयार है।');
    });
    document.getElementById('testEnBtn')?.addEventListener('click', () => {
      window.NEET_HUB_TTS?.testSpeak('en-IN', 'Hello! Study Hub Indian English audio is ready.');
    });

    if ('speechSynthesis' in window && typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', renderVoices);
    }

    // Export / Import / Reset localStorage progress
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
          if (parsed.settings) writeJSON(STORAGE_SETTINGS, parsed.settings);
          render();
        } catch (_) {
          alert('अमान्य JSON फ़ाइल।');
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
      render();
    });

    // Install PWA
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

    window.addEventListener('hashchange', () => {
      parseHash();
      render();
    });
    window.addEventListener('online', updateNetworkDot);
    window.addEventListener('offline', updateNetworkDot);
    window.addEventListener('pageshow', () => {
      if (catalog.tracks.length) render();
    });
  }

  async function init() {
    setupEvents();
    updateNetworkDot();
    try {
      const [catRes, driveRes] = await Promise.all([
        fetch('./catalog.json'),
        fetch('./drive_links.json'),
      ]);
      catalog = await catRes.json();
      driveData = await driveRes.json();
      parseHash();
      render();
    } catch (_) {
      const root = document.getElementById('viewRoot');
      if (root) {
        root.innerHTML = '<div class="empty-box"><strong>लोड नहीं हो सका</strong>कृपया इसे HTTP / GitHub Pages से खोलें।</div>';
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
