/* NEET Study Hub — Shared Chapter Runtime
 * Sub-path safe localStorage resume tracking + hi-IN / en-IN speechSynthesis enhancer
 * Works on https://<OWNER>.github.io/neet-study-hub/, localhost, and offline PWA cache.
 */
(function () {
  'use strict';

  const STORAGE_PROGRESS = 'neet_study_hub_v1:progress';
  const STORAGE_LAST = 'neet_study_hub_v1:last_opened';
  const STORAGE_SETTINGS = 'neet_study_hub_v1:settings';

  // Read script tag metadata (works with defer)
  const scriptEl =
    document.currentScript ||
    document.querySelector('script[data-hub-chapter][data-hub-tool]');
  const chapterId = scriptEl ? scriptEl.getAttribute('data-hub-chapter') || '' : '';
  const chapterTitle = scriptEl ? scriptEl.getAttribute('data-hub-chapter-title') || chapterId : '';
  const toolFile = scriptEl ? scriptEl.getAttribute('data-hub-tool') || '' : '';
  const flowCode = scriptEl ? scriptEl.getAttribute('data-hub-flow') || '' : '';
  const toolLabel = scriptEl ? scriptEl.getAttribute('data-hub-label') || toolFile : '';
  const isChapterPage = Boolean(chapterId && toolFile);
  const relPath = isChapterPage ? `./Chapters/${chapterId}/${toolFile}` : './index.html';
  const itemKey = isChapterPage ? `${chapterId}/${toolFile}` : '';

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

  // ---------- Enhanced hi-IN / en-IN speechSynthesis ----------
  const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
  let cachedVoices = [];

  function refreshVoices() {
    if (!synth || typeof synth.getVoices !== 'function') return [];
    const list = synth.getVoices() || [];
    if (list.length > 0) cachedVoices = list;
    return cachedVoices;
  }

  if (synth) {
    refreshVoices();
    try {
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', refreshVoices);
      } else {
        const prev = synth.onvoiceschanged;
        synth.onvoiceschanged = function (ev) {
          refreshVoices();
          if (typeof prev === 'function') prev.call(this, ev);
        };
      }
    } catch (_) {}
  }

  function hasDevanagari(text) {
    return /[\u0900-\u097F]/.test(String(text || ''));
  }

  function findVoice(predicates, voices) {
    for (let i = 0; i < predicates.length; i++) {
      const found = voices.find(predicates[i]);
      if (found) return found;
    }
    return null;
  }

  function getBestVoice(text, overrideMode) {
    const voices = refreshVoices();
    if (!voices.length) return { voice: null, lang: overrideMode === 'en-IN' ? 'en-IN' : 'hi-IN' };

    const mode = overrideMode || getSettings().ttsMode || 'auto';
    const isHindiText = hasDevanagari(text);
    const norm = (v) => String(v.lang || '').toLowerCase().replace('_', '-');

    const hiPrefs = [
      (v) => norm(v) === 'hi-in' && /google|microsoft|natural|lekha/i.test(v.name),
      (v) => norm(v) === 'hi-in',
      (v) => norm(v).startsWith('hi'),
      (v) => /hindi|हिन्दी|हिंदी/i.test(v.name),
      (v) => norm(v) === 'en-in',
      (v) => norm(v).endsWith('-in'),
    ];
    const enPrefs = [
      (v) => norm(v) === 'en-in' && /google|microsoft|natural|rishi|veena/i.test(v.name),
      (v) => norm(v) === 'en-in',
      (v) => norm(v).startsWith('en-'),
      (v) => norm(v) === 'hi-in',
      (v) => norm(v).startsWith('hi'),
    ];

    let preds = hiPrefs;
    let fallbackLang = 'hi-IN';
    if (mode === 'en-IN' || (mode === 'auto' && !isHindiText && /[a-zA-Z]{3,}/.test(String(text || '')))) {
      preds = enPrefs;
      fallbackLang = 'en-IN';
    }
    const voice = findVoice(preds, voices) || voices[0] || null;
    return { voice, lang: voice ? (voice.lang || fallbackLang) : fallbackLang };
  }

  // Wrap speechSynthesis.speak so legacy chapter tools gain robust hi-IN/en-IN fallback
  if (synth && !synth.__neetHubPatched) {
    const origSpeak = synth.speak.bind(synth);
    synth.speak = function (utterance) {
      try {
        if (utterance && typeof utterance === 'object') {
          const mode = getSettings().ttsMode || 'auto';
          const text = utterance.text || '';
          const pick = getBestVoice(text, mode);
          if (mode !== 'auto') {
            utterance.lang = mode;
            if (pick.voice) utterance.voice = pick.voice;
          } else {
            // Respect tool's explicit voice only if it actually exists, otherwise pick best hi-IN/en-IN
            if (!utterance.lang) utterance.lang = pick.lang;
            if (!utterance.voice && pick.voice) {
              utterance.voice = pick.voice;
              // Keep utterance.lang compatible with chosen voice when voices exist
              if (pick.voice.lang) utterance.lang = pick.voice.lang;
            }
          }
          if (synth.paused) {
            try { synth.resume(); } catch (_) {}
          }
        }
      } catch (_) {}
      return origSpeak(utterance);
    };
    synth.__neetHubPatched = true;
  }

  // Expose helper API for index.html and chapter dock
  window.NEET_HUB_TTS = {
    isSupported: Boolean(synth),
    listIndianVoices: function () {
      const voices = refreshVoices();
      return voices.filter((v) => {
        const l = String(v.lang || '').toLowerCase().replace('_', '-');
        return l.startsWith('hi') || l === 'en-in' || l.endsWith('-in') || /hindi|india/i.test(v.name);
      });
    },
    getAllVoices: refreshVoices,
    getBestVoice: getBestVoice,
    getMode: function () {
      return getSettings().ttsMode || 'auto';
    },
    setMode: function (mode) {
      saveSettings({ ttsMode: mode });
      return mode;
    },
    testSpeak: function (langChoice, sampleText) {
      if (!synth) return false;
      try { synth.cancel(); } catch (_) {}
      const mode = langChoice || getSettings().ttsMode || 'auto';
      const text =
        sampleText ||
        (mode === 'en-IN'
          ? 'NEET Study Hub audio is ready in Indian English.'
          : 'नीट स्टडी हब ऑडियो तैयार है। चलिए अपनी पढ़ाई जारी रखते हैं।');
      const u = new SpeechSynthesisUtterance(text);
      const pick = getBestVoice(text, mode);
      u.lang = mode === 'auto' ? pick.lang : mode;
      if (pick.voice) u.voice = pick.voice;
      u.rate = 0.98;
      synth.speak(u);
      return true;
    },
  };

  // Register Service Worker quietly from root only
  if (!isChapterPage && 'serviceWorker' in navigator && /^https?:$/i.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () {});
    });
  }

  // Stop here if loaded on index.html (hub.js handles UI there)
  if (!isChapterPage) return;

  // ---------- Chapter Page Resume Tracking ----------
  function getScrollPct() {
    const doc = document.documentElement;
    const max = Math.max(1, doc.scrollHeight - window.innerHeight);
    const y = Math.max(0, window.scrollY || doc.scrollTop || 0);
    return { y: Math.round(y), pct: Math.min(100, Math.round((y / max) * 100)) };
  }

  const allProgress = readJSON(STORAGE_PROGRESS, {});
  const prevRecord = Object.assign({}, allProgress[itemKey] || {});
  const prevScrollY = prevRecord.scrollY || 0;
  const prevScrollPct = prevRecord.scrollPct || 0;

  function saveProgress(extra) {
    const progress = readJSON(STORAGE_PROGRESS, {});
    const cur = progress[itemKey] || {};
    const scr = getScrollPct();
    const updated = Object.assign(
      {
        key: itemKey,
        chapter: chapterId,
        chapterTitle: chapterTitle,
        tool: toolFile,
        flow: flowCode,
        label: toolLabel,
        path: relPath,
        visitCount: cur.visitCount || 0,
        completed: Boolean(cur.completed),
        maxScrollPct: 0,
      },
      cur,
      {
        scrollY: scr.y,
        scrollPct: scr.pct,
        maxScrollPct: Math.max(cur.maxScrollPct || 0, scr.pct),
        lastVisited: new Date().toISOString(),
      },
      extra || {}
    );
    progress[itemKey] = updated;
    writeJSON(STORAGE_PROGRESS, progress);
    writeJSON(STORAGE_LAST, updated);
    return updated;
  }

  // Mark initial visit immediately
  saveProgress({ visitCount: (prevRecord.visitCount || 0) + 1 });

  // Throttled scroll tracking
  let scrollTimer = null;
  window.addEventListener(
    'scroll',
    function () {
      if (scrollTimer) return;
      scrollTimer = window.setTimeout(function () {
        scrollTimer = null;
        saveProgress();
        updateDockProgress();
      }, 600);
    },
    { passive: true }
  );

  // Save before leaving / switching tabs
  window.addEventListener('pagehide', function () {
    saveProgress();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') saveProgress();
  });

  // ---------- Inject Compact Floating Hub Bar ----------
  function injectStyles() {
    if (document.getElementById('neet-hub-dock-style')) return;
    const style = document.createElement('style');
    style.id = 'neet-hub-dock-style';
    style.textContent = `
      body { padding-bottom: 68px !important; }
      #neet-hub-dock {
        position: fixed;
        bottom: 12px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 99999;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 6px 10px;
        background: rgba(24, 32, 38, 0.94);
        color: #f8f6f2;
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 999px;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans Devanagari", sans-serif;
        font-size: 12.5px;
        line-height: 1.2;
        backdrop-filter: blur(10px);
        max-width: calc(100vw - 16px);
        box-sizing: border-box;
      }
      #neet-hub-dock a, #neet-hub-dock button, #neet-hub-dock select {
        font: inherit;
        color: #f8f6f2;
        background: rgba(255, 255, 255, 0.1);
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 999px;
        padding: 5px 10px;
        text-decoration: none;
        cursor: pointer;
        white-space: nowrap;
        transition: background 0.15s ease, transform 0.15s ease;
      }
      #neet-hub-dock a:hover, #neet-hub-dock button:hover, #neet-hub-dock select:hover {
        background: rgba(255, 255, 255, 0.2);
      }
      #neet-hub-dock .nh-home {
        background: #0f6b5c;
        border-color: rgba(255, 255, 255, 0.2);
        font-weight: 600;
      }
      #neet-hub-dock .nh-home:hover { background: #148573; }
      #neet-hub-dock .nh-done.is-done {
        background: #1a7f4b;
        border-color: #6ee7b7;
      }
      #neet-hub-dock .nh-meta {
        color: #d6dde3;
        padding: 0 4px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 170px;
        font-weight: 500;
      }
      #neet-hub-dock select {
        padding-right: 6px;
        color: #f8f6f2;
        background: #28333b;
      }
      #neet-hub-dock .nh-pct {
        font-variant-numeric: tabular-nums;
        color: #f5b963;
        font-weight: 600;
        padding: 0 2px;
      }
      #neet-hub-dock.nh-collapsed > *:not(.nh-toggle) {
        display: none;
      }
      #neet-hub-dock.nh-collapsed {
        left: auto;
        right: 12px;
        transform: none;
        padding: 4px;
      }
      #neet-hub-resume-toast {
        position: fixed;
        bottom: 66px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 99998;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 12px;
        background: #0f6b5c;
        color: #fff;
        border-radius: 12px;
        box-shadow: 0 8px 24px rgba(0,0,0,0.24);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans Devanagari", sans-serif;
        font-size: 13px;
        max-width: calc(100vw - 24px);
      }
      #neet-hub-resume-toast button {
        font: inherit;
        border: none;
        border-radius: 8px;
        padding: 5px 10px;
        cursor: pointer;
        font-weight: 600;
      }
      #neet-hub-resume-toast .nh-go {
        background: #f59e0b;
        color: #182026;
      }
      #neet-hub-resume-toast .nh-dismiss {
        background: rgba(255,255,255,0.18);
        color: #fff;
        padding: 5px 8px;
      }
      @media (max-width: 560px) {
        #neet-hub-dock .nh-meta { display: none; }
        #neet-hub-dock { font-size: 11.5px; gap: 4px; padding: 5px 8px; }
      }
    `;
    document.head.appendChild(style);
  }

  let pctEl = null;
  function updateDockProgress() {
    if (!pctEl) return;
    pctEl.textContent = getScrollPct().pct + '%';
  }

  function buildDock() {
    injectStyles();
    if (document.getElementById('neet-hub-dock')) return;

    const dock = document.createElement('nav');
    dock.id = 'neet-hub-dock';
    dock.setAttribute('aria-label', 'NEET Study Hub navigation');

    const homeLink = document.createElement('a');
    homeLink.className = 'nh-home';
    homeLink.href = '../../index.html';
    homeLink.textContent = '← Hub';
    homeLink.title = 'NEET Study Hub होम पेज पर वापस जाएं';

    const meta = document.createElement('span');
    meta.className = 'nh-meta';
    meta.textContent = `${chapterTitle} • ${flowCode}`;
    meta.title = `${chapterTitle} — ${toolLabel}`;

    pctEl = document.createElement('span');
    pctEl.className = 'nh-pct';
    pctEl.textContent = getScrollPct().pct + '%';
    pctEl.title = 'पढ़ने की प्रगति (scroll %)';

    const ttsSelect = document.createElement('select');
    ttsSelect.title = 'Audio Voice (hi-IN / en-IN)';
    ttsSelect.setAttribute('aria-label', 'Audio Voice Language');
    [
      ['auto', 'Auto TTS'],
      ['hi-IN', 'hi-IN'],
      ['en-IN', 'en-IN'],
    ].forEach(([val, lbl]) => {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = lbl;
      ttsSelect.appendChild(opt);
    });
    ttsSelect.value = getSettings().ttsMode || 'auto';
    ttsSelect.addEventListener('change', function () {
      saveSettings({ ttsMode: ttsSelect.value });
    });

    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'nh-done';
    let isDone = Boolean(prevRecord.completed);
    function renderDone() {
      doneBtn.textContent = isDone ? '✓ पूर्ण' : '○ पूर्ण';
      doneBtn.classList.toggle('is-done', isDone);
    }
    renderDone();
    doneBtn.addEventListener('click', function () {
      isDone = !isDone;
      saveProgress({ completed: isDone });
      renderDone();
    });

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'nh-toggle';
    toggleBtn.textContent = '—';
    toggleBtn.title = 'Dock छोटा / बड़ा करें';
    toggleBtn.addEventListener('click', function () {
      const collapsed = dock.classList.toggle('nh-collapsed');
      toggleBtn.textContent = collapsed ? 'Hub' : '—';
    });

    dock.append(homeLink, meta, pctEl, ttsSelect, doneBtn, toggleBtn);
    document.body.appendChild(dock);

    // Show Resume toast if previous scroll position was meaningful (> 8% and > 150px)
    if (prevScrollY > 150 && prevScrollPct >= 8) {
      const toast = document.createElement('div');
      toast.id = 'neet-hub-resume-toast';
      toast.innerHTML = `<span>पिछली बार <strong>${prevScrollPct}%</strong> तक पढ़ा था</span>`;

      const goBtn = document.createElement('button');
      goBtn.type = 'button';
      goBtn.className = 'nh-go';
      goBtn.textContent = 'जारी रखें';
      goBtn.addEventListener('click', function () {
        window.scrollTo({ top: prevScrollY, behavior: 'smooth' });
        toast.remove();
      });

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'nh-dismiss';
      closeBtn.textContent = '×';
      closeBtn.setAttribute('aria-label', 'Dismiss resume notice');
      closeBtn.addEventListener('click', function () {
        toast.remove();
      });

      toast.append(goBtn, closeBtn);
      document.body.appendChild(toast);
      window.setTimeout(function () {
        if (toast.parentNode) toast.remove();
      }, 12000);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildDock);
  } else {
    buildDock();
  }
})();
