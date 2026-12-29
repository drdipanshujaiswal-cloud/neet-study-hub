/* MedSutra Core — Minimal Chapter Runtime (Midnight Indigo)
 * Keeps hi-IN / en-IN speechSynthesis working on sub-paths without auto-progress bars,
 * auto-completion triggers, or manual completion checkboxes inside chapters.
 */
(function () {
  'use strict';

  const scriptEl =
    document.currentScript ||
    document.querySelector('script[data-hub-chapter][data-hub-tool]');
  const chapterTitle = scriptEl ? scriptEl.getAttribute('data-hub-chapter-title') || '' : '';
  const isChapterPage = Boolean(scriptEl && scriptEl.getAttribute('data-hub-chapter'));

  // ---------- hi-IN / en-IN speechSynthesis Enhancement ----------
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
      }
    } catch (_) {}
  }

  function hasDevanagari(text) {
    return /[\u0900-\u097F]/.test(String(text || ''));
  }

  function getBestVoice(text) {
    const voices = refreshVoices();
    if (!voices.length) return { voice: null, lang: hasDevanagari(text) ? 'hi-IN' : 'en-IN' };
    const norm = (v) => String(v.lang || '').toLowerCase().replace('_', '-');
    const isHi = hasDevanagari(text);
    const preds = isHi
      ? [
          (v) => norm(v) === 'hi-in' && /google|microsoft|natural|lekha/i.test(v.name),
          (v) => norm(v) === 'hi-in',
          (v) => norm(v).startsWith('hi'),
          (v) => /hindi|हिन्दी|हिंदी/i.test(v.name),
          (v) => norm(v) === 'en-in',
        ]
      : [
          (v) => norm(v) === 'en-in' && /google|microsoft|natural|rishi|veena/i.test(v.name),
          (v) => norm(v) === 'en-in',
          (v) => norm(v).startsWith('en-'),
          (v) => norm(v) === 'hi-in',
        ];
    for (let i = 0; i < preds.length; i++) {
      const found = voices.find(preds[i]);
      if (found) return { voice: found, lang: found.lang || (isHi ? 'hi-IN' : 'en-IN') };
    }
    return { voice: voices[0], lang: voices[0].lang || 'hi-IN' };
  }

  if (synth && !synth.__medSutraPatched) {
    const origSpeak = synth.speak.bind(synth);
    synth.speak = function (utterance) {
      try {
        if (utterance && typeof utterance === 'object') {
          const pick = getBestVoice(utterance.text || '');
          if (!utterance.lang) utterance.lang = pick.lang;
          if (!utterance.voice && pick.voice) {
            utterance.voice = pick.voice;
            if (pick.voice.lang) utterance.lang = pick.voice.lang;
          }
          if (synth.paused) {
            try { synth.resume(); } catch (_) {}
          }
        }
      } catch (_) {}
      return origSpeak(utterance);
    };
    synth.__medSutraPatched = true;
  }

  window.MEDSUTRA_TTS = { isSupported: Boolean(synth), getBestVoice: getBestVoice, refreshVoices: refreshVoices };

  // Register Service Worker from root only
  if (!isChapterPage && 'serviceWorker' in navigator && /^https?:$/i.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () {});
    });
  }

  // Only inject a clean Back link if opened standalone outside the MedSutra Reader iframe
  if (!isChapterPage || window.self !== window.top) return;

  function mountStandaloneBar() {
    if (document.getElementById('medsutra-back-pill')) return;
    const style = document.createElement('style');
    style.textContent = `
      body { padding-bottom: 62px !important; }
      #medsutra-back-pill {
        position: fixed;
        bottom: 12px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 99999;
        display: inline-flex;
        align-items: center;
        gap: 10px;
        padding: 7px 14px;
        background: rgba(6, 6, 13, 0.94);
        color: #f1f5f9;
        border: 1px solid #272c4e;
        border-radius: 999px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans Devanagari", sans-serif;
        font-size: 12.5px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      }
      #medsutra-back-pill a {
        color: #22d3ee;
        font-weight: 700;
        text-decoration: none;
        white-space: nowrap;
      }
      #medsutra-back-pill span {
        color: #94a3b8;
        max-width: 190px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    `;
    document.head.appendChild(style);
    const bar = document.createElement('nav');
    bar.id = 'medsutra-back-pill';
    bar.setAttribute('aria-label', 'MedSutra Core return');
    const a = document.createElement('a');
    a.href = '../../index.html';
    a.textContent = '← MedSutra Core';
    bar.appendChild(a);
    if (chapterTitle) {
      const s = document.createElement('span');
      s.textContent = chapterTitle;
      bar.appendChild(s);
    }
    document.body.appendChild(bar);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountStandaloneBar);
  } else {
    mountStandaloneBar();
  }
})();
