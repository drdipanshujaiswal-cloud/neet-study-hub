/* MedSutra Core — Reader, Zoom, Annotate, Reload, Full Screen & Active Reading Timer
 * - Single-line reader bar: Back + title | Annotate, Reload, Full Screen
 * - Annotate toolbar: DRAW toggle, 5 color dots, Pen, Hi, ~2.2s non-saved Laser, Erase, Undo, Clear
 * - Zoom: −, 100% (Fit Width + presets 125%/150%/200%), +, Ctrl/Cmd+Wheel, Ctrl/Cmd±/0, 2-finger pinch & pan
 * - Zoom saved per itemId under localStorage["medsutra_zoom_v1"]
 * - Annotations coordinate-locked inside #readerStage so strokes never drift on zoom, pan, or Reload
 * - Full Screen: requestFullscreen() + fixed inset-0 z-[9999] CSS fallback
 * - Active visible reading seconds timer (pauses when visibilitychange === 'hidden')
 * - Manual Submit ("सबमिट करें") triggers tracker save via callback
 */
(function () {
  'use strict';

  const ANN_PREFIX = 'medsutra_ann_v1:';
  const ZOOM_KEY = 'medsutra_zoom_v1';
  const MIN_ZOOM = 0.75;
  const MAX_ZOOM = 3.0;
  const ZOOM_STEP = 0.25;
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
    zoom: 1,
    strokes: [],
    activeStroke: null,
    activePointerId: null,
    // Multi-touch pinch-to-zoom & two-finger pan state
    touchPts: new Map(),
    pinchStartDist: 0,
    pinchStartZoom: 1,
    pinchLastMid: null,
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
      stage: document.getElementById('readerStage'),
      iframe: document.getElementById('readerIframe'),
      canvas: document.getElementById('annotateCanvas'),
      laserCanvas: document.getElementById('laserCanvas'),
      loading: document.getElementById('readerLoading'),
      timerPill: document.getElementById('readerTimerPill'),
      zoomOutBtn: document.getElementById('zoomOutBtn'),
      zoomInBtn: document.getElementById('zoomInBtn'),
      zoomResetBtn: document.getElementById('zoomResetBtn'),
      zoomMenu: document.getElementById('zoomPresetsMenu'),
      submitBtn: document.getElementById('readerSubmitBtn'),
    };
    return els;
  }

  function clampZoom(z) {
    return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(z * 100) / 100));
  }

  function loadZoom(id) {
    if (!id) return 1;
    try {
      const map = JSON.parse(window.localStorage.getItem(ZOOM_KEY) || '{}');
      const v = map && typeof map[id] === 'number' ? map[id] : 1;
      return clampZoom(v);
    } catch (_) {
      return 1;
    }
  }

  function saveZoom() {
    if (!state.itemId) return;
    try {
      const map = JSON.parse(window.localStorage.getItem(ZOOM_KEY) || '{}') || {};
      if (Math.abs(state.zoom - 1) < 0.005) delete map[state.itemId];
      else map[state.itemId] = state.zoom;
      window.localStorage.setItem(ZOOM_KEY, JSON.stringify(map));
    } catch (_) {}
  }

  function applyZoom(nextZoom, anchorClientX, anchorClientY, persist) {
    const e = getEls();
    const prev = state.zoom;
    const z = clampZoom(nextZoom);
    state.zoom = z;

    if (e.wrap && e.stage) {
      const rect = e.wrap.getBoundingClientRect();
      const fx = typeof anchorClientX === 'number' ? anchorClientX - rect.left : rect.width / 2;
      const fy = typeof anchorClientY === 'number' ? anchorClientY - rect.top : rect.height / 2;
      const relX = (e.wrap.scrollLeft + fx) / Math.max(1, e.stage.scrollWidth);
      const relY = (e.wrap.scrollTop + fy) / Math.max(1, e.stage.scrollHeight);

      const pct = `${Math.round(z * 100)}%`;
      e.stage.style.width = pct;
      e.stage.style.height = pct;

      if (prev !== z && z > 1) {
        e.wrap.scrollLeft = Math.max(0, relX * e.stage.scrollWidth - fx);
        e.wrap.scrollTop = Math.max(0, relY * e.stage.scrollHeight - fy);
      } else if (z <= 1) {
        e.wrap.scrollLeft = 0;
        e.wrap.scrollTop = 0;
      }
    }

    if (e.zoomResetBtn) {
      e.zoomResetBtn.textContent = `${Math.round(z * 100)}%`;
    }
    if (e.zoomMenu) {
      e.zoomMenu.querySelectorAll('[data-zoom]').forEach((b) => {
        const val = parseFloat(b.getAttribute('data-zoom'));
        b.classList.toggle('is-active', Math.abs(val - z) < 0.01);
      });
    }
    if (persist !== false) saveZoom();
    window.requestAnimationFrame(redraw);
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
    const scaleW = Math.max(0.9, Math.min(2.4, state.zoom));
    const baseW = (isHi ? 16 : 2.8) * scaleW;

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
    const tol = 0.028 / Math.max(0.85, state.zoom * 0.8);
    const tolSq = tol * tol;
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

  function closeZoomMenu() {
    const e = getEls();
    if (e.zoomMenu && !e.zoomMenu.hidden) {
      e.zoomMenu.hidden = true;
      e.zoomResetBtn?.setAttribute('aria-expanded', 'false');
    }
  }

  function reload() {
    const e = getEls();
    if (!state.url) return;
    clearTimeout(state.reloadTimer);
    showLoading();
    e.iframe.src = 'about:blank';
    state.reloadTimer = window.setTimeout(() => {
      if (state.open && state.url) {
        e.iframe.src = state.url;
        applyZoom(state.zoom, undefined, undefined, false);
      }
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
    state.touchPts.clear();
    state.strokes = loadStrokes(opts.itemId);
    state.zoom = loadZoom(opts.itemId);
    onSubmitCb = typeof opts.onSubmit === 'function' ? opts.onSubmit : null;

    e.title.textContent = opts.title || 'Reader';
    e.modal.hidden = false;
    document.body.style.overflow = 'hidden';
    closeZoomMenu();
    syncToolbar();
    syncFullscreen();
    applyZoom(state.zoom, undefined, undefined, false);
    showLoading();
    e.iframe.src = opts.url;
    startTimer();
    window.requestAnimationFrame(redraw);
  }

  function closeReader() {
    const e = getEls();
    if (!state.open) return;
    if (state.isFullscreen) exitFs();
    closeZoomMenu();
    stopTimer();
    clearTimeout(state.loadTimer);
    clearTimeout(state.reloadTimer);
    if (state.laserRaf) {
      window.cancelAnimationFrame(state.laserRaf);
      state.laserRaf = null;
    }
    state.laserPts = [];
    state.touchPts.clear();
    state.open = false;
    state.activeStroke = null;
    state.activePointerId = null;
    e.iframe.src = 'about:blank';
    e.loading.hidden = true;
    e.modal.hidden = true;
    document.body.style.overflow = '';
  }

  function twoFingerMetrics() {
    const arr = Array.from(state.touchPts.values());
    const dx = arr[1].x - arr[0].x;
    const dy = arr[1].y - arr[0].y;
    return {
      dist: Math.max(10, Math.hypot(dx, dy)),
      mid: { x: (arr[0].x + arr[1].x) / 2, y: (arr[0].y + arr[1].y) / 2 },
    };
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

    // Zoom Buttons & Presets Popover
    e.zoomOutBtn?.addEventListener('click', () => {
      closeZoomMenu();
      applyZoom(state.zoom - ZOOM_STEP);
    });
    e.zoomInBtn?.addEventListener('click', () => {
      closeZoomMenu();
      applyZoom(state.zoom + ZOOM_STEP);
    });
    e.zoomResetBtn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const willOpen = e.zoomMenu.hidden;
      e.zoomMenu.hidden = !willOpen;
      e.zoomResetBtn.setAttribute('aria-expanded', String(willOpen));
    });
    e.zoomMenu?.querySelectorAll('[data-zoom]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const val = parseFloat(btn.getAttribute('data-zoom')) || 1;
        applyZoom(val);
        closeZoomMenu();
      })
    );
    document.addEventListener('click', (ev) => {
      if (!e.zoomMenu || e.zoomMenu.hidden) return;
      if (!e.zoomMenu.contains(ev.target) && ev.target !== e.zoomResetBtn) {
        closeZoomMenu();
      }
    });

    // Desktop Ctrl/Cmd + Wheel Zoom
    e.wrap?.addEventListener('wheel', (ev) => {
      if (!state.open || !(ev.ctrlKey || ev.metaKey)) return;
      ev.preventDefault();
      const delta = ev.deltaY < 0 ? 0.15 : -0.15;
      applyZoom(state.zoom + delta, ev.clientX, ev.clientY);
    }, { passive: false });

    // Manual Submit ("सबमिट करें")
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

    // Pointer Events (S Pen / Touch drawing + 2-finger pinch-to-zoom & pan)
    e.canvas.addEventListener('pointerdown', (ev) => {
      if (!state.annotateOpen || !state.drawOn) return;
      ev.preventDefault();

      if (ev.pointerType === 'touch') {
        state.touchPts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (state.touchPts.size === 2) {
          // Cancel single-finger accidental stroke when entering 2-finger pinch/pan
          state.activeStroke = null;
          state.activePointerId = null;
          const m = twoFingerMetrics();
          state.pinchStartDist = m.dist;
          state.pinchStartZoom = state.zoom;
          state.pinchLastMid = m.mid;
          redraw();
          return;
        }
        if (state.touchPts.size > 2) return;
      }

      if (state.activePointerId !== null) return;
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
      if (ev.pointerType === 'touch' && state.touchPts.has(ev.pointerId)) {
        state.touchPts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (state.touchPts.size === 2 && state.pinchStartDist > 0) {
          ev.preventDefault();
          const m = twoFingerMetrics();
          const ratio = m.dist / state.pinchStartDist;
          applyZoom(state.pinchStartZoom * ratio, m.mid.x, m.mid.y);
          if (state.pinchLastMid) {
            e.wrap.scrollLeft -= m.mid.x - state.pinchLastMid.x;
            e.wrap.scrollTop -= m.mid.y - state.pinchLastMid.y;
          }
          state.pinchLastMid = m.mid;
          return;
        }
      }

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
      if (ev.pointerType === 'touch') {
        state.touchPts.delete(ev.pointerId);
        if (state.touchPts.size < 2) {
          state.pinchStartDist = 0;
          state.pinchLastMid = null;
        }
      }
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
      if (!state.open) return;
      if ((ev.ctrlKey || ev.metaKey) && (ev.key === '+' || ev.key === '=')) {
        ev.preventDefault();
        applyZoom(state.zoom + ZOOM_STEP);
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key === '-') {
        ev.preventDefault();
        applyZoom(state.zoom - ZOOM_STEP);
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key === '0') {
        ev.preventDefault();
        applyZoom(1);
        return;
      }
      if (ev.key === 'Escape') {
        if (e.zoomMenu && !e.zoomMenu.hidden) {
          ev.preventDefault();
          closeZoomMenu();
        } else if (state.isFullscreen) {
          ev.preventDefault();
          exitFs();
        } else {
          closeReader();
        }
      }
    }, true);

    if (typeof ResizeObserver === 'function' && e.stage) {
      state.resizeObs = new ResizeObserver(redraw);
      state.resizeObs.observe(e.stage);
    }
  }

  window.MEDSUTRA_READER = {
    open: function (opts) { bind(); openReader(opts); },
    close: closeReader,
    setZoom: function (z) { applyZoom(z); },
    getState: function () {
      return {
        open: state.open,
        itemId: state.itemId,
        zoom: state.zoom,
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
