/* MedSutra Core — Locked SPA Controller (Midnight Indigo)
 * Single source of truth: ./catalog.json
 * Locked scope: Class 11 (CH01–CH04) & Class 12 Biology (13 PDFs).
 * Manual Submit tracker key: localStorage["medsutra_auto_tracker_v1"]
 * Zero pre-checked marks, zero auto-progress bars, zero add/delete runtime UI.
 */
(function () {
  'use strict';

  const TRACKER_KEY = 'medsutra_auto_tracker_v1';

  let catalog = null;
  let state = {
    view: 'home', // 'home' | 'bio11' | 'bio12' | 'chapter'
    chapterId: null,
    chapterSection: 'bio11',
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
    tracker._lastOpened = { itemId, chapterId, section: state.chapterSection, updatedAt: now };
    writeTracker(tracker);
    return tracker;
  }

  function recordLastOpened(itemId, chapterId, section) {
    const tracker = readTracker();
    tracker._lastOpened = { itemId, chapterId, section, updatedAt: new Date().toISOString() };
    writeTracker(tracker);
  }

  function allChapters() {
    return (catalog && catalog.tracks && catalog.tracks.neet && catalog.tracks.neet.chapters) || [];
  }

  function computeNeetMarks(tracker) {
    if (!catalog) return { covered: 0, total: 720, completedChapters: 0, totalChapters: 0 };
    const sections = catalog.neetSections || [];
    const chList = allChapters();
    let covered = 0;
    let completedChapters = 0;
    const totalChapters = chList.length;

    sections.forEach((sec) => {
      const chs = chList.filter((c) => c.section === sec.id);
      if (!chs.length) return;
      let totalItems = 0;
      let doneItems = 0;
      chs.forEach((ch) => {
        const its = ch.items || [];
        totalItems += its.length;
        const chDone = its.filter((it) => getItemRec(tracker, it.id).completed).length;
        doneItems += chDone;
        if (its.length > 0 && chDone === its.length) completedChapters += 1;
      });
      if (totalItems > 0) {
        covered += (doneItems / totalItems) * (sec.maxMarks || 0);
      }
    });

    return {
      covered: Math.min(720, Math.round(covered)),
      total: 720,
      completedChapters,
      totalChapters,
    };
  }

  function getSectionMeta(sectionId) {
    const sections = (catalog && catalog.neetSections) || [];
    return sections.find((s) => s.id === sectionId) || sections[0] || { id: sectionId, label: sectionId, shortLabel: sectionId, maxMarks: 180 };
  }

  function findChapterById(chapterId) {
    const ch = allChapters().find((c) => c.id === chapterId);
    return ch || null;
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
    recordLastOpened(item.id, chapter.id, chapter.section);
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
    document.getElementById('congratsBody').textContent = `आपने "${chapter.code} · ${chapter.title}" के सभी आइटम पूरे कर लिए हैं।`;
    document.getElementById('congratsMeta').textContent = `कुल समय: ${fmtDur(totalSec)} • ${chapter.items.length}/${chapter.items.length} पूर्ण`;
    ov.hidden = false;
  }

  function updateBottomNav() {
    const active = state.view === 'chapter' ? state.chapterSection : state.view;
    document.querySelectorAll('.ms-nav-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-nav') === active);
    });
  }

  function renderHome(root) {
    const tracker = readTracker();
    const marks = computeNeetMarks(tracker);
    const chList = allChapters();
    const bio11Chs = chList.filter((c) => c.section === 'bio11');
    const bio12Chs = chList.filter((c) => c.section === 'bio12');
    const bio11Done = bio11Chs.filter((c) => c.items.length > 0 && c.items.every((x) => getItemRec(tracker, x.id).completed)).length;
    const bio12Done = bio12Chs.filter((c) => c.items.length > 0 && c.items.every((x) => getItemRec(tracker, x.id).completed)).length;

    root.innerHTML = `
      <section class="ms-marks-card">
        <div>
          <div class="ms-marks-kicker">NEET Biology Live Tracker</div>
          <div class="ms-marks-value">${marks.covered} / 720 अंक कवर (अनुमानित)</div>
          <div class="ms-marks-sub">कक्षा 11 (CH01–CH04) एवं कक्षा 12 (13 PDF) से सिंक • ${marks.completedChapters}/${marks.totalChapters} अध्याय पूर्ण</div>
        </div>
        <span class="ms-marks-chip">${marks.covered} / 720</span>
      </section>

      <div class="ms-section-head"><span>Sections</span><span>MedSutra Core</span></div>
      <div class="ms-tracks-grid">
        <button class="ms-track-card" type="button" data-open-view="bio11">
          <div class="ms-track-left">
            <span class="ms-track-icon">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3c0 5 10 5 10 10s-10 5-10 10"/><path d="M17 3c0 5-10 5-10 10s10 5 10 10"/><path d="M8.5 7h7M8.5 17h7M7.2 12h9.6"/></svg>
            </span>
            <div>
              <div class="ms-track-title">जीव विज्ञान 11</div>
              <div class="ms-track-sub">CH01–CH04 · ${bio11Done}/${bio11Chs.length} अध्याय पूर्ण</div>
            </div>
          </div>
          ${chevron()}
        </button>

        <button class="ms-track-card" type="button" data-open-view="bio12">
          <div class="ms-track-left">
            <span class="ms-track-icon is-cyan">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 016.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z"/></svg>
            </span>
            <div>
              <div class="ms-track-title">जीव विज्ञान 12</div>
              <div class="ms-track-sub">CH20–CH32 · ${bio12Done}/${bio12Chs.length} PDF पूर्ण</div>
            </div>
          </div>
          ${chevron()}
        </button>
      </div>
    `;

    root.querySelectorAll('[data-open-view]').forEach((btn) =>
      btn.addEventListener('click', () => {
        state.view = btn.getAttribute('data-open-view');
        render();
        window.scrollTo({ top: 0, behavior: 'instant' });
      })
    );
  }

  function renderSection(root, sectionId) {
    const tracker = readTracker();
    const marks = computeNeetMarks(tracker);
    const sections = catalog.neetSections || [];
    const activeSecObj = getSectionMeta(sectionId);
    const chs = allChapters().filter((c) => c.section === sectionId);

    root.innerHTML = `
      <section class="ms-marks-card">
        <div>
          <div class="ms-marks-kicker">NEET Biology Tracker</div>
          <div class="ms-marks-value">${marks.covered} / 720 अंक कवर (अनुमानित)</div>
          <div class="ms-marks-sub">${activeSecObj.label} • ${chs.length} अध्याय</div>
        </div>
        <span class="ms-marks-chip">${marks.covered} / 720</span>
      </section>

      <div class="ms-sec-grid" role="tablist" aria-label="Biology Sections">
        ${sections
          .map(
            (s) =>
              `<button class="ms-sec-chip${s.id === sectionId ? ' is-active' : ''}" type="button" role="tab" aria-selected="${s.id === sectionId}" data-sec="${s.id}">${s.label}</button>`
          )
          .join('')}
      </div>

      <div class="ms-section-head"><span>${activeSecObj.label}</span><span>${chs.length} अध्याय</span></div>
      <div class="ms-chapter-list" id="chList"></div>
    `;

    root.querySelectorAll('[data-sec]').forEach((btn) =>
      btn.addEventListener('click', () => {
        state.view = btn.getAttribute('data-sec');
        render();
      })
    );

    const list = document.getElementById('chList');
    if (!chs.length) {
      list.innerHTML = `<div class="ms-empty">${activeSecObj.label} — अभी कोई अध्याय उपलब्ध नहीं है।</div>`;
      return;
    }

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
        state.chapterSection = ch.section;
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
      state.view = 'home';
      render();
      return;
    }
    const secMeta = getSectionMeta(chapter.section);
    const tracker = readTracker();
    const totalItems = chapter.items.length;
    const doneItems = chapter.items.filter((x) => getItemRec(tracker, x.id).completed).length;
    const remaining = totalItems - doneItems;
    const totalSec = chapter.items.reduce(
      (sum, x) => sum + (getItemRec(tracker, x.id).durationSeconds || 0),
      0
    );

    root.innerHTML = `
      <button id="chBackBtn" class="ms-inline-back" type="button">← ${secMeta.label}</button>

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
      state.view = chapter.section;
      render();
    });
    document.getElementById('folderToggleBtn').addEventListener('click', () => {
      state.folderOpen = !state.folderOpen;
      render();
    });

    const body = document.getElementById('folderBody');
    chapter.items.forEach((it) => {
      const rec = getItemRec(tracker, it.id);
      const pillCls =
        it.type === 'pdf'
          ? 'ms-type-pill is-pdf'
          : it.type === 'lecture'
          ? 'ms-type-pill is-lecture'
          : 'ms-type-pill';
      const pillTxt = it.type === 'pdf' ? 'PDF' : it.type === 'lecture' ? 'LECTURE' : 'TOOL';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ms-item-row';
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
    updateBottomNav();
    const root = document.getElementById('appView');
    if (!root || !catalog) return;
    if (state.view === 'home') renderHome(root);
    else if (state.view === 'bio11') renderSection(root, 'bio11');
    else if (state.view === 'bio12') renderSection(root, 'bio12');
    else if (state.view === 'chapter') renderChapter(root);
  }

  function bindGlobal() {
    document.querySelectorAll('.ms-nav-btn').forEach((btn) =>
      btn.addEventListener('click', () => {
        state.view = btn.getAttribute('data-nav');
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
          state.chapterSection = found.chapter.section;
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
      const res = await fetch('./catalog.json?v=13', { cache: 'no-cache' });
      catalog = await res.json();
      render();
    } catch (_) {
      document.getElementById('appView').innerHTML =
        '<div class="ms-empty">कैटलॉग लोड नहीं हो सका। कृपया HTTP / GitHub Pages से खोलें।</div>';
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
