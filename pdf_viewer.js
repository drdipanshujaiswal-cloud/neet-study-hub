/* MedSutra Core — Reader, Annotate, Reload, Full Screen & Active Reading Timer
 * - Single-line reader bar: Back + title | Annotate, Reload, Full Screen
 * - Annotate toolbar: DRAW toggle, 5 color dots, Pen, Hi, ~2.2s non-saved Laser, Erase, Undo, Clear
 * - Full Screen: requestFullscreen() + fixed inset-0 z-[9999] CSS fallback
 * - Active visible reading seconds timer (pauses when visibilitychange === 'hidden')
 * - Manual Submit ("सबमिट करें") triggers tracker save via callback
 */
(function () {
  'use strict';

  const ANN_PREFIX = 'medsutra_ann_v1:';
  const LASER_LIFE_MS = 2200; // ~2.2s non-saved Laser trail
  const LOAD_TIMEOUT_MS = 3500;

  let els = null;
  let onSubmitCb = null;

  const state = {
    open: false,
    itemId: '',
    chapterId: '',
    url: '',
    isFullscreen: false,
    nativeFsActive: false,
    nativeEnteredAt: 0,
    annotateOpen: false,
    drawOn: true,
    tool: 'pen', // 'pen' | 'highlighter' | 'laser' | 'erase'
    color: '#22d3ee',
    strokes: [],
    activeStroke: null,
    activePointerId: null,
    laserPts: [],
    laserRaf: null,
    sessionSeconds: 0,
    timerId: null,
    loadTimer: null,
    reloadTimer: null,
    resizeObs: null,
  };

  function getEls() {
    if (els) return els;
    els = {
      modal: document.getElementById('readerModal'),
      backBtn: document.getElementById('readerBackBtn'),
      title: document.getElementById('readerTitle'),
      annotateBtn: document.getElementById('readerAnnotateBtn'),
      reloadBtn: document.getElementById('readerReloadBtn'),
      fsBtn: document.getElementById('readerFullscreenBtn'),
      toolbar: document.getElementById('annotateToolbar'),
      drawBtn: document.getElementById('drawToggleBtn'),
      undoBtn: document.getElementById('annUndoBtn'),
      clearBtn: document.getElementById('annClearBtn'),
      wrap: document.getElementById('readerWrap'),
      iframe: document.getElementById('readerIframe'),
      canvas: document.getElementById('annotateCanvas'),
      laserCanvas: document.getElementById('laserCanvas'),
      loading: document.getElementById('readerLoading'),
      timerPill: document.getElementById('readerTimerPill'),
      submitBtn: document.getElementById('readerSubmitBtn'),
    };
    return els;
  }

  function fmtMMSS(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const mm = String(m).padStart(2, '0');
    const rr = String(r).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${rr}` : `${mm}:${rr}`;
  }

  function loadStrokes(id) {
    if (!id) return [];
    try {
      const raw = window.localStorage.getItem(ANN_PREFIX + id);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveStrokes() {
    if (!state.itemId) return;
    try {
      if (!state.strokes.length) window.localStorage.removeItem(ANN_PREFIX + state.itemId);
      else window.localStorage.setItem(ANN_PREFIX + state.itemId, JSON.stringify(state.strokes));
    } catch (_) {}
  }

  function showLoading() {
    const e = getEls();
    clearTimeout(state.loadTimer);
    if (e.loading) e.loading.hidden = false;
    state.loadTimer = window.setTimeout(hideLoading, LOAD_TIMEOUT_MS);
  }

  function hideLoading() {
    const e = getEls();
    clearTimeout(state.loadTimer);
    state.loadTimer = null;
    if (e.loading) e.loading.hidden = true;
  }

  function startTimer() {
    stopTimer();
    const e = getEls();
    if (e.timerPill) e.timerPill.textContent = fmtMMSS(state.sessionSeconds);
    state.timerId = window.setInterval(() => {
      if (!state.open || document.visibilityState === 'hidden') return;
      state.sessionSeconds += 1;
      if (e.timerPill) e.timerPill.textContent = fmtMMSS(state.sessionSeconds);
    }, 1000);
  }

  function stopTimer() {
    if (state.timerId) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function syncCanvas(c) {
    const rect = c.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const tw = Math.round(w * dpr);
    const th = Math.round(h * dpr);
    if (c.width !== tw || c.height !== th) {
      c.width = tw;
      c.height = th;
    }
    return { w, h, dpr };
  }

  function paintStroke(ctx, stroke, w, h) {
    const pts = stroke.pts;
    if (!pts || !pts.length) return;
    ctx.save();
    const isHi = stroke.tool === 'highlighter';
    ctx.globalAlpha = isHi ? 0.34 : 1;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineCap = isHi ? 'butt' : 'round';
    ctx.lineJoin = 'round';
    const baseW = isHi ? 16 : 2.8;

    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x * w, pts[0].y * h, (baseW * (pts[0].p || 1)) / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(pts[0].x * w, pts[0].y * h);
    let sumP = 0;
    for (let i = 1; i < pts.length; i++) {
      sumP += pts[i].p || 1;
      const mx = ((pts[i - 1].x + pts[i].x) / 2) * w;
      const my = ((pts[i - 1].y + pts[i].y) / 2) * h;
      ctx.quadraticCurveTo(pts[i - 1].x * w, pts[i - 1].y * h, mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x * w, last.y * h);
    ctx.lineWidth = isHi ? baseW : Math.max(1.4, baseW * (sumP / Math.max(1, pts.length - 1)));
    ctx.stroke();
    ctx.restore();
  }

  function redraw() {
    const e = getEls();
    if (!state.open || !e.canvas || !e.laserCanvas) return;
    const { w, h, dpr } = syncCanvas(e.canvas);
    syncCanvas(e.laserCanvas);
    const ctx = e.canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < state.strokes.length; i++) paintStroke(ctx, state.strokes[i], w, h);
    if (state.activeStroke && state.activeStroke.pts) paintStroke(ctx, state.activeStroke, w, h);
  }

  function laserFrame() {
    const e = getEls();
    if (!e.laserCanvas) return;
    const { w, h, dpr } = syncCanvas(e.laserCanvas);
    const ctx = e.laserCanvas.getContext('2d');
    const now = performance.now();
    state.laserPts = state.laserPts.filter((p) => now - p.t < LASER_LIFE_MS);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    for (let i = 1; i < state.laserPts.length; i++) {
      const a = state.laserPts[i - 1];
      const b = state.laserPts[i];
      if (b.brk || a.t > b.t) continue;
      const alpha = Math.max(0, 1 - (now - b.t) / LASER_LIFE_MS);
      ctx.save();
      ctx.strokeStyle = `rgba(34, 211, 238, ${alpha.toFixed(3)})`;
      ctx.shadowColor = 'rgba(139, 92, 246, 0.95)';
      ctx.shadowBlur = 14 * alpha;
      ctx.lineWidth = Math.max(1.5, 5.5 * alpha);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x * w, a.y * h);
      ctx.lineTo(b.x * w, b.y * h);
      ctx.stroke();
      ctx.restore();
    }

    if (state.laserPts.length) {
      const head = state.laserPts[state.laserPts.length - 1];
      const a = Math.max(0, 1 - (now - head.t) / LASER_LIFE_MS);
      ctx.save();
      ctx.fillStyle = `rgba(255, 255, 255, ${a.toFixed(3)})`;
      ctx.shadowColor = 'rgba(34, 211, 238, 1)';
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(head.x * w, head.y * h, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      state.laserRaf = window.requestAnimationFrame(laserFrame);
    } else {
      state.laserRaf = null;
    }
  }

  function pushLaser(x, y, brk) {
    state.laserPts.push({ x, y, t: performance.now(), brk: Boolean(brk) });
    if (!state.laserRaf) state.laserRaf = window.requestAnimationFrame(laserFrame);
  }

  function normPt(ev) {
    const rect = getEls().canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
    const p = ev.pointerType === 'pen' && ev.pressure > 0 ? 0.5 + ev.pressure * 1.15 : 1;
    return { x, y, p };
  }

  function eraseAt(nx, ny) {
    const tolSq = 0.028 * 0.028;
    const prev = state.strokes.length;
    state.strokes = state.strokes.filter((s) =>
      !s.pts.some((pt) => (pt.x - nx) ** 2 + (pt.y - ny) ** 2 <= tolSq)
    );
    if (state.strokes.length !== prev) {
      redraw();
      saveStrokes();
    }
  }

  function syncToolbar() {
    const e = getEls();
    e.annotateBtn.classList.toggle('is-active', state.annotateOpen);
    e.annotateBtn.setAttribute('aria-pressed', String(state.annotateOpen));
    e.toolbar.hidden = !state.annotateOpen;
    e.drawBtn.classList.toggle('is-active', state.drawOn);
    e.drawBtn.setAttribute('aria-pressed', String(state.drawOn));
    e.toolbar.querySelectorAll('[data-tool]').forEach((b) =>
      b.classList.toggle('is-active', b.getAttribute('data-tool') === state.tool)
    );
    e.toolbar.querySelectorAll('[data-color]').forEach((c) =>
      c.classList.toggle('is-active', c.getAttribute('data-color') === state.color)
    );
    const active = state.annotateOpen && state.drawOn;
    e.canvas.classList.toggle('is-drawing', active);
    e.canvas.style.pointerEvents = active ? 'auto' : 'none';
  }

  function syncFullscreen() {
    const e = getEls();
    e.modal.classList.toggle('is-fullscreen', state.isFullscreen);
    e.fsBtn.setAttribute('aria-pressed', String(state.isFullscreen));
    e.fsBtn.textContent = state.isFullscreen ? 'Exit Full Screen' : 'Full Screen';
    window.requestAnimationFrame(redraw);
    window.setTimeout(redraw, 100);
  }

  function enterFs() {
    const e = getEls();
    state.isFullscreen = true;
    state.nativeEnteredAt = Date.now();
    syncFullscreen();
    try {
      const canNative = Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled);
      if (canNative && e.modal.requestFullscreen && !document.fullscreenElement) {
        e.modal.requestFullscreen().then(() => {
          state.nativeFsActive = true;
          state.nativeEnteredAt = Date.now();
        }).catch(() => {
          state.nativeFsActive = false;
        });
      }
    } catch (_) {
      state.nativeFsActive = false;
    }
  }

  function exitFs() {
    const hadNative = state.nativeFsActive;
    state.isFullscreen = false;
    state.nativeFsActive = false;
    state.nativeEnteredAt = 0;
    syncFullscreen();
    if (!hadNative && !document.fullscreenElement) return;
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    } catch (_) {}
  }

  function reload() {
    const e = getEls();
    if (!state.url) return;
    clearTimeout(state.reloadTimer);
    showLoading();
    e.iframe.src = 'about:blank';
    state.reloadTimer = window.setTimeout(() => {
      if (state.open && state.url) e.iframe.src = state.url;
    }, 60);
  }

  function openReader(opts) {
    const e = getEls();
    state.open = true;
    state.itemId = opts.itemId;
    state.chapterId = opts.chapterId;
    state.url = opts.url;
    state.sessionSeconds = 0;
    state.activeStroke = null;
    state.activePointerId = null;
    state.strokes = loadStrokes(opts.itemId);
    onSubmitCb = typeof opts.onSubmit === 'function' ? opts.onSubmit : null;

    e.title.textContent = opts.title || 'Reader';
    e.modal.hidden = false;
    document.body.style.overflow = 'hidden';
    syncToolbar();
    syncFullscreen();
    showLoading();
    e.iframe.src = opts.url;
    startTimer();
    window.requestAnimationFrame(redraw);
  }

  function closeReader() {
    const e = getEls();
    if (!state.open) return;
    if (state.isFullscreen) exitFs();
    stopTimer();
    clearTimeout(state.loadTimer);
    clearTimeout(state.reloadTimer);
    if (state.laserRaf) {
      window.cancelAnimationFrame(state.laserRaf);
      state.laserRaf = null;
    }
    state.laserPts = [];
    state.open = false;
    state.activeStroke = null;
    state.activePointerId = null;
    e.iframe.src = 'about:blank';
    e.loading.hidden = true;
    e.modal.hidden = true;
    document.body.style.overflow = '';
  }

  function bind() {
    const e = getEls();
    if (!e.modal || e.modal.__msBound) return;
    e.modal.__msBound = true;

    e.backBtn.addEventListener('click', closeReader);
    e.reloadBtn.addEventListener('click', reload);
    e.fsBtn.addEventListener('click', () => (state.isFullscreen ? exitFs() : enterFs()));
    e.annotateBtn.addEventListener('click', () => {
      state.annotateOpen = !state.annotateOpen;
      if (state.annotateOpen) state.drawOn = true;
      syncToolbar();
      redraw();
    });
    e.drawBtn.addEventListener('click', () => {
      state.drawOn = !state.drawOn;
      syncToolbar();
    });
    e.toolbar.querySelectorAll('[data-tool]').forEach((btn) =>
      btn.addEventListener('click', () => {
        state.tool = btn.getAttribute('data-tool');
        state.drawOn = true;
        syncToolbar();
      })
    );
    e.toolbar.querySelectorAll('[data-color]').forEach((c) =>
      c.addEventListener('click', () => {
        state.color = c.getAttribute('data-color');
        syncToolbar();
      })
    );
    e.undoBtn.addEventListener('click', () => {
      if (!state.strokes.length) return;
      state.strokes.pop();
      redraw();
      saveStrokes();
    });
    e.clearBtn.addEventListener('click', () => {
      state.strokes = [];
      redraw();
      saveStrokes();
    });
    e.iframe.addEventListener('load', () => {
      if (e.iframe.src && e.iframe.src !== 'about:blank') hideLoading();
    });

    // Manual Submit ("सबमिट करें") -> save, exit fullscreen, close reader, trigger callback
    e.submitBtn.addEventListener('click', () => {
      const payload = {
        itemId: state.itemId,
        chapterId: state.chapterId,
        durationSeconds: Math.max(1, state.sessionSeconds),
      };
      const cb = onSubmitCb;
      exitFs();
      closeReader();
      if (cb) cb(payload);
    });

    // Pointer Events (S Pen, Touch, Mouse)
    e.canvas.addEventListener('pointerdown', (ev) => {
      if (!state.annotateOpen || !state.drawOn || state.activePointerId !== null) return;
      ev.preventDefault();
      state.activePointerId = ev.pointerId;
      try { e.canvas.setPointerCapture(ev.pointerId); } catch (_) {}
      const pt = normPt(ev);
      const tool = ev.pointerType === 'pen' && (ev.buttons === 32 || ev.button === 5) ? 'erase' : state.tool;
      if (tool === 'erase') {
        state.activeStroke = { tool: '__erase__' };
        eraseAt(pt.x, pt.y);
      } else if (tool === 'laser') {
        state.activeStroke = { tool: '__laser__' };
        pushLaser(pt.x, pt.y, true);
      } else {
        state.activeStroke = { tool, color: state.color, pts: [pt] };
        redraw();
      }
    });

    e.canvas.addEventListener('pointermove', (ev) => {
      if (state.activePointerId !== ev.pointerId || !state.activeStroke) return;
      ev.preventDefault();
      const pt = normPt(ev);
      if (state.activeStroke.tool === '__erase__') eraseAt(pt.x, pt.y);
      else if (state.activeStroke.tool === '__laser__') pushLaser(pt.x, pt.y, false);
      else {
        state.activeStroke.pts.push(pt);
        redraw();
      }
    });

    function endPtr(ev) {
      if (state.activePointerId !== ev.pointerId) return;
      try { e.canvas.releasePointerCapture(ev.pointerId); } catch (_) {}
      const s = state.activeStroke;
      state.activeStroke = null;
      state.activePointerId = null;
      if (s && s.pts && s.pts.length) {
        state.strokes.push(s);
        redraw();
        saveStrokes();
      }
    }
    e.canvas.addEventListener('pointerup', endPtr);
    e.canvas.addEventListener('pointercancel', endPtr);

    document.addEventListener('fullscreenchange', () => {
      const native = Boolean(document.fullscreenElement);
      if (native) {
        state.nativeFsActive = true;
        state.nativeEnteredAt = Date.now();
        if (!state.isFullscreen) {
          state.isFullscreen = true;
          syncFullscreen();
        }
      } else if (state.nativeFsActive) {
        const elapsed = Date.now() - state.nativeEnteredAt;
        state.nativeFsActive = false;
        if (elapsed > 1200) {
          state.isFullscreen = false;
          syncFullscreen();
        }
      }
      window.requestAnimationFrame(redraw);
    });

    window.addEventListener('resize', redraw);
    window.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || !state.open) return;
      if (state.isFullscreen) {
        ev.preventDefault();
        exitFs();
      } else {
        closeReader();
      }
    }, true);

    if (typeof ResizeObserver === 'function' && e.wrap) {
      state.resizeObs = new ResizeObserver(redraw);
      state.resizeObs.observe(e.wrap);
    }
  }

  window.MEDSUTRA_READER = {
    open: function (opts) { bind(); openReader(opts); },
    close: closeReader,
    getState: function () {
      return {
        open: state.open,
        itemId: state.itemId,
        isFullscreen: state.isFullscreen,
        annotateOpen: state.annotateOpen,
        sessionSeconds: state.sessionSeconds,
        strokeCount: state.strokes.length,
      };
    },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
