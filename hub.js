/* MedSutra Core — Locked SPA Controller (Midnight Indigo)
 * Single source of truth: ./catalog.json
 * Locked scope: ONLY Biology Class 12 (13 read-only /preview PDFs).
 * Manual Submit tracker key: localStorage["medsutra_auto_tracker_v1"]
 * Zero pre-checked marks, zero auto-progress bars, zero add/delete runtime UI.
 */
(function () {
  'use strict';

  const TRACKER_KEY = 'medsutra_auto_tracker_v1';
  const ZOOM_KEY = 'medsutra_zoom_v1';
  const ANN_PREFIX = 'medsutra_ann_v1:';
  const PURGE_FLAG = 'medsutra_v14_purged';

  let catalog = null;
  let state = {
    view: 'bio12', // Default active: जीव विज्ञान 12 ('bio12' | 'home' | 'chapter')
    chapterId: null,
    folderOpen: true,
  };

  function readTracker() {
    try {
      const raw = window.localStorage.getItem(TRACKER_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === 'object' ? obj : {};
    } catch (_) {
      return {};
    }
  }

  function writeTracker(obj) {
    try {
      window.localStorage.setItem(TRACKER_KEY, JSON.stringify(obj));
    } catch (_) {}
  }

  // Evict any obsolete non-Class-12 keys from localStorage while keeping all Class 12 progress intact
  function evictStaleLocalEntries() {
    try {
      const validItemIds = new Set();
      allChapters().forEach((ch) => (ch.items || []).forEach((it) => validItemIds.add(it.id)));

      const tracker = readTracker();
      let changed = false;
      Object.keys(tracker).forEach((k) => {
        if (k === '_lastOpened') {
          if (!tracker._lastOpened || !validItemIds.has(tracker._lastOpened.itemId)) {
            delete tracker._lastOpened;
            changed = true;
          }
        } else if (!validItemIds.has(k)) {
          delete tracker[k];
          changed = true;
        }
      });
      if (changed) writeTracker(tracker);

      const rawZoom = window.localStorage.getItem(ZOOM_KEY);
      if (rawZoom) {
        const z = JSON.parse(rawZoom);
        if (z && typeof z === 'object') {
          let zChanged = false;
          Object.keys(z).forEach((k) => {
            if (!validItemIds.has(k)) {
              delete z[k];
              zChanged = true;
            }
          });
          if (zChanged) window.localStorage.setItem(ZOOM_KEY, JSON.stringify(z));
        }
      }

      const toRemove = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith(ANN_PREFIX)) {
          const itemId = key.slice(ANN_PREFIX.length);
          if (!validItemIds.has(itemId)) toRemove.push(key);
        }
      }
      toRemove.forEach((k) => window.localStorage.removeItem(k));
      window.localStorage.setItem(PURGE_FLAG, '1');
    } catch (_) {}
  }

  function fmtDur(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    if (s < 60) return `${s}s`;
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return h > 0 ? `${h}h ${m}m` : `${m}m ${r}s`;
  }

  function getItemRec(tracker, itemId) {
    const rec = tracker[itemId];
    return rec && typeof rec === 'object' && rec.completed
      ? rec
      : { completed: false, durationSeconds: 0, completionCount: 0, history: [] };
  }

  function recordManualSubmit(itemId, chapterId, sessionSeconds) {
    const tracker = readTracker();
    const prev = tracker[itemId] && typeof tracker[itemId] === 'object' ? tracker[itemId] : {};
    const now = new Date().toISOString();
    const addSec = Math.max(1, Math.floor(sessionSeconds || 0));
    const history = Array.isArray(prev.history) ? prev.history.slice() : [];
    history.push({ submittedAt: now, durationSeconds: addSec });

    tracker[itemId] = {
      completed: true,
      submittedAt: now,
      durationSeconds: (prev.durationSeconds || 0) + addSec,
      completionCount: (prev.completionCount || 0) + 1,
      history,
    };
    tracker._lastOpened = { itemId, chapterId, section: 'bio12', updatedAt: now };
    writeTracker(tracker);
    return tracker;
  }

  function recordLastOpened(itemId, chapterId) {
    const tracker = readTracker();
    tracker._lastOpened = { itemId, chapterId, section: 'bio12', updatedAt: new Date().toISOString() };
    writeTracker(tracker);
  }

  function allChapters() {
    return (catalog && catalog.tracks && catalog.tracks.neet && catalog.tracks.neet.chapters) || [];
  }

  function computeMarks(tracker) {
    const chList = allChapters();
    const maxMarks = (catalog && catalog.neetSections && catalog.neetSections[0] && catalog.neetSections[0].maxMarks) || 180;
    let totalItems = 0;
    let doneItems = 0;
    let completedChapters = 0;

    chList.forEach((ch) => {
      const its = ch.items || [];
      totalItems += its.length;
      const chDone = its.filter((it) => getItemRec(tracker, it.id).completed).length;
      doneItems += chDone;
      if (its.length > 0 && chDone === its.length) completedChapters += 1;
    });

    const covered = totalItems > 0 ? Math.min(720, Math.round((doneItems / totalItems) * maxMarks)) : 0;
    return {
      covered,
      total: 720,
      doneItems,
      totalItems,
      completedChapters,
      totalChapters: chList.length,
    };
  }

  function findChapterById(chapterId) {
    return allChapters().find((c) => c.id === chapterId) || null;
  }

  function findItem(itemId) {
    for (const ch of allChapters()) {
      const it = (ch.items || []).find((x) => x.id === itemId);
      if (it) return { chapter: ch, item: it };
    }
    return null;
  }

  function chevron() {
    return `<svg class="ms-chevron" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>`;
  }

  function openItemReader(chapter, item) {
    recordLastOpened(item.id, chapter.id);
    window.MEDSUTRA_READER.open({
      itemId: item.id,
      chapterId: chapter.id,
      title: item.title,
      url: item.url,
      onSubmit: ({ itemId, chapterId, durationSeconds }) => {
        const tracker = recordManualSubmit(itemId, chapterId, durationSeconds);
        render();
        const allDone =
          chapter.items.length > 0 &&
          chapter.items.every((x) => getItemRec(tracker, x.id).completed);
        if (allDone) {
          const totalSec = chapter.items.reduce(
            (sum, x) => sum + (getItemRec(tracker, x.id).durationSeconds || 0),
            0
          );
          showCongrats(chapter, totalSec);
        }
      },
    });
  }

  function showCongrats(chapter, totalSec) {
    const ov = document.getElementById('congratsOverlay');
    document.getElementById('congratsTitle').textContent = 'बधाई हो! 🎉';
    document.getElementById('congratsBody').textContent = `आपने "${chapter.code} · ${chapter.title}" पूरा कर लिया है।`;
    document.getElementById('congratsMeta').textContent = `कुल समय: ${fmtDur(totalSec)} • ${chapter.items.length}/${chapter.items.length} पूर्ण`;
    ov.hidden = false;
  }

  function updateNav() {
    const homeBtn = document.getElementById('homeTopBtn');
    if (homeBtn) homeBtn.classList.toggle('is-active', state.view === 'home');
    document.querySelectorAll('.ms-nav-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-nav') === 'bio12' && state.view !== 'home');
    });
  }

  function renderHome(root) {
    const tracker = readTracker();
    const marks = computeMarks(tracker);

    root.innerHTML = `
      <section class="ms-marks-card">
        <div>
          <div class="ms-marks-kicker">Biology Class 12 Live Tracker</div>
          <div class="ms-marks-value">${marks.covered} / 720 अंक कवर (अनुमानित)</div>
          <div class="ms-marks-sub">जीव विज्ञान 12 • ${marks.completedChapters}/${marks.totalChapters} अध्याय पूर्ण • ${marks.doneItems}/${marks.totalItems} आइटम</div>
        </div>
        <span class="ms-marks-chip">${marks.covered} / 720</span>
      </section>

      <div class="ms-section-head"><span>Active Section</span><span>MedSutra Core</span></div>
      <div class="ms-tracks-grid is-single">
        <button class="ms-track-card" type="button" id="openBio12Card">
          <div class="ms-track-left">
            <span class="ms-track-icon is-cyan">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 016.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z"/></svg>
            </span>
            <div>
              <div class="ms-track-title">जीव विज्ञान 12</div>
              <div class="ms-track-sub">CH20–CH32 · ${marks.completedChapters}/${marks.totalChapters} अध्याय पूर्ण • ${marks.totalItems} आइटम</div>
            </div>
          </div>
          ${chevron()}
        </button>
      </div>
    `;

    document.getElementById('openBio12Card')?.addEventListener('click', () => {
      state.view = 'bio12';
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  }

  function renderBio12(root) {
    const tracker = readTracker();
    const marks = computeMarks(tracker);
    const chs = allChapters();

    root.innerHTML = `
      <section class="ms-marks-card">
        <div>
          <div class="ms-marks-kicker">जीव विज्ञान 12</div>
          <div class="ms-marks-value">${marks.covered} / 720 अंक कवर (अनुमानित)</div>
          <div class="ms-marks-sub">CH20–CH32 • ${marks.completedChapters}/${chs.length} अध्याय पूर्ण • ${marks.doneItems}/${marks.totalItems} आइटम</div>
        </div>
        <span class="ms-marks-chip">${marks.covered} / 720</span>
      </section>

      <div class="ms-section-head"><span>जीव विज्ञान 12</span><span>${chs.length} अध्याय • ${marks.totalItems} आइटम</span></div>
      <div class="ms-chapter-list" id="chList"></div>
    `;

    const list = document.getElementById('chList');
    chs.forEach((ch) => {
      const done = ch.items.filter((x) => getItemRec(tracker, x.id).completed).length;
      const rem = ch.items.length - done;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'ms-chapter-row';
      row.innerHTML = `
        <div class="ms-ch-left">
          <span class="ms-ch-code">${ch.code}</span>
          <div class="ms-ch-info">
            <div class="ms-ch-title">${ch.code} · ${ch.title}</div>
            <div class="ms-ch-meta"><strong>${done}/${ch.items.length}</strong> पूर्ण • बाक़ी: ${rem}</div>
          </div>
        </div>
        ${chevron()}
      `;
      row.addEventListener('click', () => {
        state.view = 'chapter';
        state.chapterId = ch.id;
        state.folderOpen = true;
        render();
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
      list.appendChild(row);
    });
  }

  function renderChapter(root) {
    const chapter = findChapterById(state.chapterId);
    if (!chapter) {
      state.view = 'bio12';
      render();
      return;
    }
    const tracker = readTracker();
    const totalItems = chapter.items.length;
    const doneItems = chapter.items.filter((x) => getItemRec(tracker, x.id).completed).length;
    const remaining = totalItems - doneItems;
    const totalSec = chapter.items.reduce(
      (sum, x) => sum + (getItemRec(tracker, x.id).durationSeconds || 0),
      0
    );

    root.innerHTML = `
      <button id="chBackBtn" class="ms-inline-back" type="button">← जीव विज्ञान 12</button>

      <section class="ms-chapter-banner">
        <h2>${chapter.code} · ${chapter.title}</h2>
        <div class="ms-chapter-banner-meta">
          <span class="ms-badge-violet">${doneItems}/${totalItems} पूर्ण</span>
          <span class="ms-badge-cyan">बाक़ी: ${remaining}</span>
          <span>कुल समय: ${fmtDur(totalSec)}</span>
        </div>
      </section>

      <section class="ms-folder">
        <button id="folderToggleBtn" class="ms-folder-head" type="button" aria-expanded="${state.folderOpen}">
          <div class="ms-folder-left">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#22d3ee" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/></svg>
            <span class="ms-folder-title">क्लास नोट्स</span>
          </div>
          <div class="ms-folder-stats">
            <span>${doneItems}/${totalItems} पूर्ण</span>
            <span>• बाक़ी: ${remaining}</span>
            <span>${state.folderOpen ? '▾' : '▸'}</span>
          </div>
        </button>
        <div id="folderBody" class="ms-folder-body" ${state.folderOpen ? '' : 'hidden'}></div>
      </section>
    `;

    document.getElementById('chBackBtn').addEventListener('click', () => {
      state.view = 'bio12';
      render();
    });
    document.getElementById('folderToggleBtn').addEventListener('click', () => {
      state.folderOpen = !state.folderOpen;
      render();
    });

    const body = document.getElementById('folderBody');
    chapter.items.forEach((it) => {
      const rec = getItemRec(tracker, it.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ms-item-row';
      const pillCls = it.type === 'pdf' ? 'ms-type-pill is-pdf' : 'ms-type-pill';
      const pillTxt = it.type === 'pdf' ? 'PDF' : 'HTML';
      btn.innerHTML = `
        <div class="ms-item-main">
          <div class="ms-item-title"><span class="${pillCls}">${pillTxt}</span>${it.title}</div>
          <div class="ms-item-sub">${it.subtitle}</div>
        </div>
        <div class="ms-item-right">
          <span class="ms-item-count${rec.completionCount ? '' : ' is-zero'}">${rec.completionCount}× पूर्ण</span>
          <span>${fmtDur(rec.durationSeconds)}</span>
        </div>
      `;
      btn.addEventListener('click', () => openItemReader(chapter, it));
      body.appendChild(btn);
    });
  }

  function render() {
    updateNav();
    const root = document.getElementById('appView');
    if (!root || !catalog) return;
    if (state.view === 'home') renderHome(root);
    else if (state.view === 'chapter') renderChapter(root);
    else renderBio12(root);
  }

  function bindGlobal() {
    document.getElementById('homeTopBtn')?.addEventListener('click', () => {
      state.view = 'home';
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
    });

    document.querySelectorAll('.ms-nav-btn').forEach((btn) =>
      btn.addEventListener('click', () => {
        state.view = 'bio12';
        render();
        window.scrollTo({ top: 0, behavior: 'instant' });
      })
    );

    document.getElementById('resumeTopBtn')?.addEventListener('click', () => {
      const tracker = readTracker();
      const last = tracker._lastOpened;
      if (last && last.itemId) {
        const found = findItem(last.itemId);
        if (found) {
          state.view = 'chapter';
          state.chapterId = found.chapter.id;
          state.folderOpen = true;
          render();
          openItemReader(found.chapter, found.item);
          return;
        }
      }
      state.view = 'bio12';
      render();
    });

    document.getElementById('congratsCloseBtn')?.addEventListener('click', () => {
      document.getElementById('congratsOverlay').hidden = true;
    });
  }

  async function init() {
    bindGlobal();
    try {
      const res = await fetch('./catalog.json?v=16', { cache: 'no-cache' });
      catalog = await res.json();
      evictStaleLocalEntries();
      state.view = 'bio12';
      render();
    } catch (_) {
      document.getElementById('appView').innerHTML =
        '<div class="ms-empty">कैटलॉग लोड नहीं हो सका। कृपया HTTP / GitHub Pages से खोलें।</div>';
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
