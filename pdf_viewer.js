/* MedSutra Core — Reader, Transform-Origin Top-Center Zoom, Annotate, Full Screen & Timer
 * - Single-line reader header (flex-wrap: nowrap): < Back | title | Zoom (−, 100%/presets, +, Fit W/P), Annotate, Reload, Full Screen
 * - Cross-origin Drive /preview safe: NEVER reads iframe.contentDocument
 * - True visual zoom via transform-origin: top center on #readerStage inside pixel-sized #readerSizer
 *   -> guaranteed visual zoom on Drive /preview, exact scroll bounds, zero left/top clipping
 * - Canvases re-render at min(devicePixelRatio * zoom, 4) for crisp strokes with zero drift
 * - Annotate: DRAW toggle, 5 color dots, Pen, Hi, ~2.2s non-saved Laser trail, Erase, Undo, Clear
 * - Gestures: 2-finger pinch-to-zoom & pan, Ctrl/Cmd+Wheel, Ctrl/Cmd±/0
 * - Subtle Drive fallback note + clean "Open in New Tab" link for Drive /preview PDFs
 * - Full Screen: requestFullscreen() + fixed inset-0 z-[9999] bg-[#06060d] fallback
 * - Active visible reading seconds timer (pauses on visibilitychange === 'hidden')
 * - Manual right-aligned "सबमिट करें" -> medsutra_auto_tracker_v1
 */
(function () {
  'use strict';

  const ANN_PREFIX = 'medsutra_ann_v1:';
  const ZOOM_KEY = 'medsutra_zoom_v1';
  const MIN_ZOOM = 0.5;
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
    isDrive: false,
    isFullscreen: false,
    nativeFsActive: false,
    nativeEnteredAt: 0,
    annotateOpen: false,
    drawOn: true,
    tool: 'pen', // 'pen' | 'highlighter' | 'laser' | 'erase'
    color: '#22d3ee',
    fitMode: 'width', // 'width' | 'page'
    zoom: 1,
    baseW: 0,
    baseH: 0,
    strokes: [],
    activeStroke: null,
    activePointerId: null,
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
      sizer: document.getElementById('readerSizer'),
      stage: document.getElementById('readerStage'),
      iframe: document.getElementById('readerIframe'),
      canvas: document.getElementById('annotateCanvas'),
      laserCanvas: document.getElementById('laserCanvas'),
      loading: document.getElementById('readerLoading'),
      timerPill: document.getElementById('readerTimerPill'),
      driveNote: document.getElementById('driveZoomNote'),
      openTabBtn: document.getElementById('readerOpenTabBtn'),
      zoomOutBtn: document.getElementById('zoomOutBtn'),
      zoomInBtn: document.getElementById('zoomInBtn'),
      zoomResetBtn: document.getElementById('zoomResetBtn'),
      zoomFitBtn: document.getElementById('zoomFitBtn'),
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

  function measureBase() {
    const e = getEls();
    if (!e.wrap) return { w: 800, h: 600 };
    const w = Math.max(200, Math.round(e.wrap.clientWidth));
    const h = Math.max(200, Math.round(e.wrap.clientHeight));
    state.baseW = w;
    state.baseH = h;
    return { w, h };
  }

  function computeFitPageZoom() {
    const { w, h } = measureBase();
    // Target A4 portrait ratio (1 : 1.38) centered inside the reader viewport
    const targetPageW = h / 1.38;
    return clampZoom(Math.min(1, targetPageW / Math.max(1, w)));
  }

  // Transform-origin: top center zoom with exact pixel sizer & scroll bounds
  function applyZoom(nextZoom, anchorClientX, anchorClientY, persist) {
    const e = getEls();
    const { w: baseW, h: baseH } = measureBase();
    const prevZ = state.zoom;
    const z = clampZoom(nextZoom);
    state.zoom = z;

    if (e.wrap && e.sizer && e.stage) {
      const wrapRect = e.wrap.getBoundingClientRect();
      const fx = typeof anchorClientX === 'number' ? anchorClientX - wrapRect.left : wrapRect.width / 2;
      const fy = typeof anchorClientY === 'number' ? anchorClientY - wrapRect.top : 0;
      const prevScaledW = Math.max(1, baseW * prevZ);
      const prevScaledH = Math.max(1, baseH * prevZ);
      const relX = (e.wrap.scrollLeft + fx) / prevScaledW;
      const relY = (e.wrap.scrollTop + fy) / prevScaledH;

      const scaledW = Math.round(baseW * z);
      const scaledH = Math.round(baseH * z);

      // Spacer owns exact scrollable bounds -> zero left/top clipping & never stuck at top!
      e.sizer.style.width = `${scaledW}px`;
      e.sizer.style.height = `${scaledH}px`;

      // Stage keeps natural baseW x baseH coordinate box and scales smoothly from top center
      e.stage.style.width = `${baseW}px`;
      e.stage.style.height = `${baseH}px`;
      e.stage.style.transformOrigin = 'top center';
      e.stage.style.transform = `translateX(-50%) scale(${z})`;

      if (prevZ !== z) {
        if (scaledW > baseW) {
          e.wrap.scrollLeft = Math.max(0, Math.min(scaledW - baseW, relX * scaledW - fx));
        } else {
          e.wrap.scrollLeft = 0;
        }
        if (scaledH > baseH) {
          e.wrap.scrollTop = Math.max(0, Math.min(scaledH - baseH, relY * scaledH - fy));
        } else {
          e.wrap.scrollTop = 0;
        }
      }
    }

    if (e.zoomResetBtn) {
      e.zoomResetBtn.textContent = `${Math.round(z * 100)}%`;
    }
    if (e.zoomFitBtn) {
      e.zoomFitBtn.textContent = state.fitMode === 'page' ? 'Fit P' : 'Fit W';
      e.zoomFitBtn.classList.toggle('is-page', state.fitMode === 'page');
    }
    if (e.zoomMenu) {
      e.zoomMenu.querySelectorAll('[data-zoom]').forEach((b) => {
        const val = parseFloat(b.getAttribute('data-zoom'));
        b.classList.toggle('is-active', Math.abs(val - z) < 0.01);
      });
      e.zoomMenu.querySelectorAll('[data-zoom-mode]').forEach((b) => {
        const m = b.getAttribute('data-zoom-mode');
        b.classList.toggle('is-active', m === state.fitMode && (m === 'page' || Math.abs(z - 1) < 0.02));
      });
    }
    if (persist !== false) saveZoom();
    window.requestAnimationFrame(redraw);
  }

  function applyFitMode(mode) {
    state.fitMode = mode === 'page' ? 'page' : 'width';
    if (state.fitMode === 'page') {
      applyZoom(computeFitPageZoom());
    } else {
      applyZoom(1);
    }
  }

  function positionZoomMenu() {
    const e = getEls();
    if (!e.zoomResetBtn || !e.zoomMenu) return;
    const r = e.zoomResetBtn.getBoundingClientRect();
    const menuW = 152;
    const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, r.left + r.width / 2 - menuW / 2));
    e.zoomMenu.style.top = `${Math.round(r.bottom + 6)}px`;
    e.zoomMenu.style.left = `${Math.round(left)}px`;
  }

  function closeZoomMenu() {
    const e = getEls();
    if (e.zoomMenu && !e.zoomMenu.hidden) {
      e.zoomMenu.hidden = true;
      e.zoomResetBtn?.setAttribute('aria-expanded', 'false');
    }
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

  // Re-render canvases at devicePixelRatio * zoom (capped at 4x) for razor-sharp ink while zoomed
  function syncCanvas(c) {
    const w = Math.max(1, state.baseW || Math.round(c.clientWidth));
    const h = Math.max(1, state.baseH || Math.round(c.clientHeight));
    const dpr = Math.min((window.devicePixelRatio || 1) * Math.max(1, state.zoom), 4);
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
    // Stage itself is visually scaled by transform: scale(zoom), so unscaled stroke width stays locked & natural!
    const baseW = isHi ? 16 : 2.6;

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
    ctx.lineWidth = isHi ? baseW : Math.max(1.2, baseW * (sumP / Math.max(1, pts.length - 1)));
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

  // getBoundingClientRect() already accounts for CSS transform: scale(z) -> 100% zero drift!
  function normPt(ev) {
    const rect = getEls().canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
    const p = ev.pointerType === 'pen' && ev.pressure > 0 ? 0.5 + ev.pressure * 1.15 : 1;
    return { x, y, p };
  }

  function eraseAt(nx, ny) {
    const tol = 0.028 / Math.max(0.75, state.zoom * 0.85);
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
    closeZoomMenu();
    window.requestAnimationFrame(() => applyZoom(state.zoom, undefined, undefined, false));
    window.setTimeout(() => applyZoom(state.zoom, undefined, undefined, false), 140);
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
    state.isDrive = /drive\.google\.com/i.test(opts.url || '');
    state.sessionSeconds = 0;
    state.fitMode = 'width';
    state.activeStroke = null;
    state.activePointerId = null;
    state.touchPts.clear();
    state.strokes = loadStrokes(opts.itemId);
    state.zoom = loadZoom(opts.itemId);
    onSubmitCb = typeof opts.onSubmit === 'function' ? opts.onSubmit : null;

    e.title.textContent = opts.title || 'Reader';
    if (e.driveNote && e.openTabBtn) {
      e.driveNote.hidden = !state.isDrive;
      e.openTabBtn.href = state.isDrive ? state.url.replace('/preview', '/view') : state.url;
    }

    e.modal.hidden = false;
    document.body.style.overflow = 'hidden';
    closeZoomMenu();
    syncToolbar();
    syncFullscreen();
    showLoading();
    e.iframe.src = opts.url;
    startTimer();
    window.requestAnimationFrame(() => applyZoom(state.zoom, undefined, undefined, false));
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

    // Zoom Controls + Fit Width/Page Toggle + Fixed Preset Menu
    e.zoomOutBtn?.addEventListener('click', () => {
      closeZoomMenu();
      state.fitMode = 'width';
      applyZoom(state.zoom - ZOOM_STEP);
    });
    e.zoomInBtn?.addEventListener('click', () => {
      closeZoomMenu();
      state.fitMode = 'width';
      applyZoom(state.zoom + ZOOM_STEP);
    });
    e.zoomFitBtn?.addEventListener('click', () => {
      closeZoomMenu();
      applyFitMode(state.fitMode === 'width' ? 'page' : 'width');
    });
    e.zoomResetBtn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const willOpen = e.zoomMenu.hidden;
      e.zoomMenu.hidden = !willOpen;
      e.zoomResetBtn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) positionZoomMenu();
    });
    e.zoomMenu?.querySelectorAll('[data-zoom-mode]').forEach((btn) =>
      btn.addEventListener('click', () => {
        applyFitMode(btn.getAttribute('data-zoom-mode'));
        closeZoomMenu();
      })
    );
    e.zoomMenu?.querySelectorAll('[data-zoom]').forEach((btn) =>
      btn.addEventListener('click', () => {
        state.fitMode = 'width';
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
      state.fitMode = 'width';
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

    // Pointer Events on #annotateCanvas (S Pen / Touch drawing + 2-finger pinch & pan)
    e.canvas.addEventListener('pointerdown', (ev) => {
      if (!state.annotateOpen || !state.drawOn) return;
      ev.preventDefault();

      if (ev.pointerType === 'touch') {
        state.touchPts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (state.touchPts.size === 2) {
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
          state.fitMode = 'width';
          const m = twoFingerMetrics();
          applyZoom(state.pinchStartZoom * (m.dist / state.pinchStartDist), m.mid.x, m.mid.y);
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

    // Outer wrapper touch pinch fallback when DRAW is off
    e.wrap?.addEventListener('touchstart', (ev) => {
      if (ev.touches.length === 2) {
        const dx = ev.touches[1].clientX - ev.touches[0].clientX;
        const dy = ev.touches[1].clientY - ev.touches[0].clientY;
        state.pinchStartDist = Math.max(10, Math.hypot(dx, dy));
        state.pinchStartZoom = state.zoom;
        state.pinchLastMid = {
          x: (ev.touches[0].clientX + ev.touches[1].clientX) / 2,
          y: (ev.touches[0].clientY + ev.touches[1].clientY) / 2,
        };
      }
    }, { passive: true });
    e.wrap?.addEventListener('touchmove', (ev) => {
      if (ev.touches.length === 2 && state.pinchStartDist > 0) {
        ev.preventDefault();
        state.fitMode = 'width';
        const dx = ev.touches[1].clientX - ev.touches[0].clientX;
        const dy = ev.touches[1].clientY - ev.touches[0].clientY;
        const dist = Math.max(10, Math.hypot(dx, dy));
        const mid = {
          x: (ev.touches[0].clientX + ev.touches[1].clientX) / 2,
          y: (ev.touches[0].clientY + ev.touches[1].clientY) / 2,
        };
        applyZoom(state.pinchStartZoom * (dist / state.pinchStartDist), mid.x, mid.y);
        if (state.pinchLastMid) {
          e.wrap.scrollLeft -= mid.x - state.pinchLastMid.x;
          e.wrap.scrollTop -= mid.y - state.pinchLastMid.y;
        }
        state.pinchLastMid = mid;
      }
    }, { passive: false });
    e.wrap?.addEventListener('touchend', (ev) => {
      if (ev.touches.length < 2) {
        state.pinchStartDist = 0;
        state.pinchLastMid = null;
      }
    }, { passive: true });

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
      window.requestAnimationFrame(() => applyZoom(state.zoom, undefined, undefined, false));
    });

    window.addEventListener('resize', () => {
      if (!state.open) return;
      closeZoomMenu();
      if (state.fitMode === 'page') applyZoom(computeFitPageZoom(), undefined, undefined, false);
      else applyZoom(state.zoom, undefined, undefined, false);
    });

    window.addEventListener('keydown', (ev) => {
      if (!state.open) return;
      if ((ev.ctrlKey || ev.metaKey) && (ev.key === '+' || ev.key === '=')) {
        ev.preventDefault();
        state.fitMode = 'width';
        applyZoom(state.zoom + ZOOM_STEP);
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key === '-') {
        ev.preventDefault();
        state.fitMode = 'width';
        applyZoom(state.zoom - ZOOM_STEP);
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key === '0') {
        ev.preventDefault();
        applyFitMode('width');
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

    if (typeof ResizeObserver === 'function' && e.wrap) {
      state.resizeObs = new ResizeObserver(() => {
        if (!state.open) return;
        const w = Math.round(e.wrap.clientWidth);
        const h = Math.round(e.wrap.clientHeight);
        if (w !== state.baseW || h !== state.baseH) {
          applyZoom(state.zoom, undefined, undefined, false);
        }
      });
      state.resizeObs.observe(e.wrap);
    }
  }

  window.MEDSUTRA_READER = {
    open: function (opts) { bind(); openReader(opts); },
    close: closeReader,
    setZoom: function (z) { state.fitMode = 'width'; applyZoom(z); },
    setFit: applyFitMode,
    getState: function () {
      return {
        open: state.open,
        itemId: state.itemId,
        zoom: state.zoom,
        fitMode: state.fitMode,
        baseW: state.baseW,
        baseH: state.baseH,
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
