/* Study Hub — Full Screen PDF Preview & S Pen / Touch Annotation Engine
 * Coordinate-locked vector annotations stored safely under neet_study_hub_v1:annotations:<docId>
 * Preserves existing progress, last_opened, settings, and hi-IN / en-IN TTS keys.
 */
(function () {
  'use strict';

  const ANN_PREFIX = 'neet_study_hub_v1:annotations:';
  const LOAD_TIMEOUT_MS = 3500;
  const LASER_LIFE_MS = 1100;

  let els = null;
  let state = {
    open: false,
    docId: '',
    url: '',
    isVideo: false,
    isFullscreen: false,
    nativeFullscreenActive: false,
    nativeEnteredAt: 0,
    annotateOpen: false,
    drawOn: true,
    tool: 'pen', // 'pen' | 'highlighter' | 'laser' | 'erase'
    color: '#14b8a6',
    zoom: 1,
    rotation: 0, // 0, 90, 180, 270
    strokes: [],
    activeStroke: null,
    activePointerId: null,
    laserPts: [],
    laserRaf: null,
    loadTimer: null,
    reloadTimer: null,
    resizeObs: null,
  };

  function getEls() {
    if (els) return els;
    els = {
      modal: document.getElementById('embedModal'),
      sheet: document.getElementById('embedSheet'),
      backBtn: document.getElementById('closeEmbedBtn'),
      title: document.getElementById('embedModalTitle'),
      sub: document.getElementById('embedModalSub'),
      annotateBtn: document.getElementById('embedAnnotateBtn'),
      reloadBtn: document.getElementById('embedReloadBtn'),
      fsBtn: document.getElementById('embedFullscreenBtn'),
      fsLabel: document.getElementById('embedFullscreenLabel'),
      fsEnterIcon: document.getElementById('fsIconEnter'),
      fsExitIcon: document.getElementById('fsIconExit'),
      toolbar: document.getElementById('annotateToolbar'),
      drawBtn: document.getElementById('drawToggleBtn'),
      colorDot: document.getElementById('colorDotBtn'),
      palette: document.getElementById('colorPalette'),
      undoBtn: document.getElementById('annUndoBtn'),
      clearBtn: document.getElementById('annClearBtn'),
      zoomOutBtn: document.getElementById('zoomOutBtn'),
      zoomInBtn: document.getElementById('zoomInBtn'),
      zoomLabel: document.getElementById('zoomLabel'),
      rotateBtn: document.getElementById('rotateBtn'),
      wrap: document.getElementById('embedFrameWrap'),
      stage: document.getElementById('embedTransformStage'),
      iframe: document.getElementById('embedIframe'),
      canvas: document.getElementById('annotateCanvas'),
      laserCanvas: document.getElementById('laserCanvas'),
      loading: document.getElementById('embedLoadingOverlay'),
      loadingText: document.getElementById('embedLoadingText'),
      badge: document.getElementById('embedTypeBadge'),
      status: document.getElementById('embedStatusText'),
      extLink: document.getElementById('embedExtLink'),
    };
    return els;
  }

  function loadStrokes(docId) {
    if (!docId) return [];
    try {
      const raw = window.localStorage.getItem(ANN_PREFIX + docId);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveStrokes() {
    if (!state.docId) return;
    try {
      const key = ANN_PREFIX + state.docId;
      if (!state.strokes.length) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(state.strokes));
    } catch (_) {}
    updateStatus();
  }

  function updateStatus(overrideMsg) {
    const e = getEls();
    if (!e.status) return;
    if (overrideMsg) {
      e.status.textContent = overrideMsg;
      return;
    }
    if (state.isVideo) {
      e.status.textContent = 'YouTube Embed • Ready';
      return;
    }
    const n = state.strokes.length;
    e.status.textContent = n > 0 ? `Google Drive • ${n} stroke${n > 1 ? 's' : ''} saved` : 'Google Drive • Ready';
  }

  function showLoading(msg) {
    const e = getEls();
    clearTimeout(state.loadTimer);
    if (e.loading) {
      e.loadingText.textContent = msg || (state.isVideo ? 'Loading lecture...' : 'Loading PDF notes...');
      e.loading.hidden = false;
    }
    updateStatus(state.isVideo ? 'Loading lecture...' : 'Loading PDF notes...');
    // Safety timeout so loading overlay NEVER stays stuck
    state.loadTimer = window.setTimeout(hideLoading, LOAD_TIMEOUT_MS);
  }

  function hideLoading() {
    const e = getEls();
    clearTimeout(state.loadTimer);
    state.loadTimer = null;
    if (e.loading) e.loading.hidden = true;
    updateStatus();
  }

  function applyStageTransform() {
    const e = getEls();
    if (!e.stage || !e.wrap) return;
    const z = state.zoom;
    const rot = state.rotation;
    // Size stage proportionally to zoom so native container scrollbars track smoothly
    if (rot === 90 || rot === 270) {
      const w = e.wrap.clientWidth || 1;
      const h = e.wrap.clientHeight || 1;
      e.stage.style.width = `${Math.round(h * z)}px`;
      e.stage.style.height = `${Math.round(w * z)}px`;
      e.stage.style.transformOrigin = 'top left';
      e.stage.style.transform =
        rot === 90
          ? `translate(${Math.round(w * z)}px, 0) rotate(90deg)`
          : `translate(0, ${Math.round(h * z)}px) rotate(270deg)`;
      // Swap internal canvas box to match pre-rotation iframe
      e.iframe.style.width = `${Math.round(h * z)}px`;
      e.iframe.style.height = `${Math.round(w * z)}px`;
    } else {
      e.stage.style.width = `${Math.round(z * 100)}%`;
      e.stage.style.height = `${Math.round(z * 100)}%`;
      e.stage.style.transformOrigin = 'center center';
      e.stage.style.transform = rot === 180 ? 'rotate(180deg)' : 'none';
      e.iframe.style.width = '100%';
      e.iframe.style.height = '100%';
    }
    if (e.zoomLabel) e.zoomLabel.textContent = `${Math.round(z * 100)}%`;
    window.requestAnimationFrame(resizeAndRedraw);
  }

  function syncCanvasSize(canvas) {
    if (!canvas) return { w: 0, h: 0, dpr: 1 };
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    return { w, h, dpr };
  }

  function drawOneStroke(ctx, stroke, w, h) {
    const pts = stroke.pts;
    if (!pts || !pts.length) return;

    ctx.save();
    const isHi = stroke.tool === 'highlighter';
    ctx.globalAlpha = isHi ? 0.34 : 1;
    ctx.strokeStyle = stroke.color || '#14b8a6';
    ctx.fillStyle = stroke.color || '#14b8a6';
    ctx.lineCap = isHi ? 'butt' : 'round';
    ctx.lineJoin = 'round';
    const baseW = (stroke.width || (isHi ? 16 : 2.8)) * Math.max(0.85, Math.min(2.2, state.zoom));

    if (pts.length === 1) {
      const r = Math.max(1.2, (baseW * (pts[0].p || 1)) / 2);
      ctx.beginPath();
      ctx.arc(pts[0].x * w, pts[0].y * h, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    // Smooth curve with S Pen pressure awareness
    ctx.beginPath();
    ctx.moveTo(pts[0].x * w, pts[0].y * h);
    let avgP = 0;
    for (let i = 1; i < pts.length; i++) {
      avgP += pts[i].p || 1;
      const mx = ((pts[i - 1].x + pts[i].x) / 2) * w;
      const my = ((pts[i - 1].y + pts[i].y) / 2) * h;
      ctx.quadraticCurveTo(pts[i - 1].x * w, pts[i - 1].y * h, mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x * w, last.y * h);
    avgP = pts.length > 1 ? avgP / (pts.length - 1) : 1;
    ctx.lineWidth = isHi ? baseW : Math.max(1.4, baseW * avgP);
    ctx.stroke();
    ctx.restore();
  }

  function resizeAndRedraw() {
    const e = getEls();
    if (!e.canvas || !e.laserCanvas || !state.open) return;
    const { w, h, dpr } = syncCanvasSize(e.canvas);
    syncCanvasSize(e.laserCanvas);
    const ctx = e.canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < state.strokes.length; i++) {
      drawOneStroke(ctx, state.strokes[i], w, h);
    }
    if (state.activeStroke) {
      drawOneStroke(ctx, state.activeStroke, w, h);
    }
  }

  function renderLaserLoop() {
    const e = getEls();
    if (!e.laserCanvas) return;
    const { w, h, dpr } = syncCanvasSize(e.laserCanvas);
    const ctx = e.laserCanvas.getContext('2d');
    const now = performance.now();
    state.laserPts = state.laserPts.filter((p) => now - p.t < LASER_LIFE_MS);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    for (let i = 1; i < state.laserPts.length; i++) {
      const p0 = state.laserPts[i - 1];
      const p1 = state.laserPts[i];
      if (p1.break || p0.t > p1.t) continue;
      const age = (now - p1.t) / LASER_LIFE_MS;
      const alpha = Math.max(0, 1 - age);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 59, 48, ${alpha.toFixed(3)})`;
      ctx.shadowColor = 'rgba(255, 59, 48, 0.9)';
      ctx.shadowBlur = 12 * alpha;
      ctx.lineWidth = Math.max(1.5, 5 * alpha);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p0.x * w, p0.y * h);
      ctx.lineTo(p1.x * w, p1.y * h);
      ctx.stroke();
      ctx.restore();
    }

    if (state.laserPts.length > 0) {
      const head = state.laserPts[state.laserPts.length - 1];
      const a = Math.max(0, 1 - (now - head.t) / LASER_LIFE_MS);
      ctx.save();
      ctx.fillStyle = `rgba(255, 255, 255, ${a.toFixed(3)})`;
      ctx.shadowColor = 'rgba(255, 59, 48, 1)';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(head.x * w, head.y * h, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      state.laserRaf = window.requestAnimationFrame(renderLaserLoop);
    } else {
      state.laserRaf = null;
    }
  }

  function pushLaserPoint(x, y, isBreak) {
    state.laserPts.push({ x, y, t: performance.now(), break: Boolean(isBreak) });
    if (!state.laserRaf) {
      state.laserRaf = window.requestAnimationFrame(renderLaserLoop);
    }
  }

  function getNormCoords(ev) {
    const e = getEls();
    const rect = e.canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
    // Pressure factor (S Pen sends 0..1; mouse/touch sends 0 or 0.5)
    let p = 1;
    if (ev.pointerType === 'pen' && typeof ev.pressure === 'number' && ev.pressure > 0) {
      p = 0.5 + ev.pressure * 1.15;
    }
    return { x, y, p };
  }

  function eraseAt(nx, ny) {
    const tol = 0.028 / Math.max(1, state.zoom * 0.75);
    const tolSq = tol * tol;
    const before = state.strokes.length;
    state.strokes = state.strokes.filter((s) => {
      for (let i = 0; i < s.pts.length; i++) {
        const dx = s.pts[i].x - nx;
        const dy = s.pts[i].y - ny;
        if (dx * dx + dy * dy <= tolSq) return false;
      }
      return true;
    });
    if (state.strokes.length !== before) {
      resizeAndRedraw();
      saveStrokes();
    }
  }

  function syncToolbarUI() {
    const e = getEls();
    if (!e.toolbar) return;
    e.annotateBtn.hidden = state.isVideo;
    e.annotateBtn.classList.toggle('is-active', !state.isVideo && state.annotateOpen);
    e.annotateBtn.setAttribute('aria-pressed', String(!state.isVideo && state.annotateOpen));
    e.toolbar.hidden = state.isVideo || !state.annotateOpen;

    e.drawBtn.classList.toggle('is-active', state.drawOn);
    e.drawBtn.setAttribute('aria-pressed', String(state.drawOn));
    e.colorDot.style.background = state.color;

    e.toolbar.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-tool') === state.tool);
    });
    e.palette.querySelectorAll('[data-color]').forEach((sw) => {
      sw.classList.toggle('is-active', sw.getAttribute('data-color') === state.color);
    });

    const canDraw = !state.isVideo && state.annotateOpen && state.drawOn;
    e.canvas.classList.toggle('is-drawing', canDraw);
    e.canvas.classList.toggle('is-erasing', canDraw && state.tool === 'erase');
    e.canvas.style.pointerEvents = canDraw ? 'auto' : 'none';
  }

  function syncFullscreenUI() {
    const e = getEls();
    e.modal.classList.toggle('is-fullscreen', state.isFullscreen);
    e.fsBtn.setAttribute('aria-pressed', String(state.isFullscreen));
    e.fsLabel.textContent = state.isFullscreen ? 'Exit Full Screen' : 'Full Screen';
    e.fsEnterIcon.hidden = state.isFullscreen;
    e.fsExitIcon.hidden = !state.isFullscreen;
    window.requestAnimationFrame(resizeAndRedraw);
    window.setTimeout(resizeAndRedraw, 120);
  }

  function enterFullscreen() {
    const e = getEls();
    state.isFullscreen = true;
    state.nativeEnteredAt = Date.now();
    syncFullscreenUI();
    try {
      const target = e.modal;
      const canNative = Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled);
      if (canNative && target && typeof target.requestFullscreen === 'function' && !document.fullscreenElement) {
        target.requestFullscreen().then(() => {
          state.nativeFullscreenActive = true;
          state.nativeEnteredAt = Date.now();
        }).catch(() => {
          state.nativeFullscreenActive = false;
        });
      } else if (canNative && target && typeof target.webkitRequestFullscreen === 'function' && !document.webkitFullscreenElement) {
        target.webkitRequestFullscreen();
        state.nativeFullscreenActive = true;
        state.nativeEnteredAt = Date.now();
      }
    } catch (_) {
      state.nativeFullscreenActive = false;
    }
  }

  function exitFullscreen() {
    const hadNative = state.nativeFullscreenActive;
    state.isFullscreen = false;
    state.nativeFullscreenActive = false;
    state.nativeEnteredAt = 0;
    syncFullscreenUI();
    if (!hadNative && !document.fullscreenElement && !document.webkitFullscreenElement) return;
    try {
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        document.exitFullscreen().catch(() => {});
      } else if (document.webkitFullscreenElement && typeof document.webkitExitFullscreen === 'function') {
        document.webkitExitFullscreen();
      }
    } catch (_) {}
  }

  function toggleFullscreen() {
    if (state.isFullscreen) exitFullscreen();
    else enterFullscreen();
  }

  function reloadEmbed() {
    const e = getEls();
    if (!state.url) return;
    clearTimeout(state.reloadTimer);
    showLoading(state.isVideo ? 'Reloading lecture...' : 'Loading PDF notes...');
    e.iframe.src = 'about:blank';
    state.reloadTimer = window.setTimeout(() => {
      if (state.open && state.url) {
        e.iframe.src = state.url;
      }
    }, 60);
  }

  function openViewer(opts) {
    const e = getEls();
    if (!e.modal || !opts || !opts.url) return;

    state.open = true;
    state.docId = opts.docId || opts.url;
    state.url = opts.url;
    state.isVideo = Boolean(opts.isVideo);
    state.zoom = 1;
    state.rotation = 0;
    state.activeStroke = null;
    state.activePointerId = null;
    state.strokes = state.isVideo ? [] : loadStrokes(state.docId);

    e.title.textContent = opts.title || 'Preview';
    e.sub.textContent = opts.subtitle || '';
    e.badge.textContent = state.isVideo ? 'LECTURE VIDEO' : 'PDF PREVIEW';
    e.sheet.classList.toggle('is-video-mode', state.isVideo);
    e.wrap.classList.toggle('is-video', state.isVideo);
    e.extLink.href = state.url.includes('/embed/')
      ? state.url.replace('/embed/', '/watch?v=')
      : state.url;

    // Reset viewport scroll & transform
    e.wrap.scrollTop = 0;
    e.wrap.scrollLeft = 0;
    applyStageTransform();
    syncToolbarUI();
    syncFullscreenUI();

    e.modal.hidden = false;
    document.body.style.overflow = 'hidden';
    showLoading(state.isVideo ? 'Loading lecture...' : 'Loading PDF notes...');
    e.iframe.src = state.url;

    window.requestAnimationFrame(resizeAndRedraw);
  }

  function closeViewer() {
    const e = getEls();
    if (!state.open) return;
    if (state.isFullscreen) {
      exitFullscreen();
    }
    state.open = false;
    state.activeStroke = null;
    state.activePointerId = null;
    clearTimeout(state.loadTimer);
    clearTimeout(state.reloadTimer);
    if (state.laserRaf) {
      window.cancelAnimationFrame(state.laserRaf);
      state.laserRaf = null;
    }
    state.laserPts = [];
    if (e.iframe) e.iframe.src = 'about:blank';
    if (e.loading) e.loading.hidden = true;
    if (e.modal) e.modal.hidden = true;
    document.body.style.overflow = '';
  }

  function bindEvents() {
    const e = getEls();
    if (!e.modal || e.modal.__viewerBound) return;
    e.modal.__viewerBound = true;

    e.backBtn?.addEventListener('click', closeViewer);
    e.modal.addEventListener('click', (ev) => {
      if (ev.target === e.modal && !state.isFullscreen) closeViewer();
    });

    e.iframe?.addEventListener('load', () => {
      if (e.iframe.src && e.iframe.src !== 'about:blank') {
        hideLoading();
      }
    });

    e.reloadBtn?.addEventListener('click', reloadEmbed);
    e.fsBtn?.addEventListener('click', toggleFullscreen);

    e.annotateBtn?.addEventListener('click', () => {
      state.annotateOpen = !state.annotateOpen;
      if (state.annotateOpen && !state.drawOn) state.drawOn = true;
      syncToolbarUI();
      resizeAndRedraw();
    });

    e.drawBtn?.addEventListener('click', () => {
      state.drawOn = !state.drawOn;
      syncToolbarUI();
    });

    e.colorDot?.addEventListener('click', () => {
      const nextHidden = !e.palette.hidden;
      e.palette.hidden = nextHidden;
      e.colorDot.setAttribute('aria-expanded', String(!nextHidden));
    });

    e.palette?.querySelectorAll('[data-color]').forEach((sw) => {
      sw.addEventListener('click', () => {
        state.color = sw.getAttribute('data-color') || '#14b8a6';
        e.palette.hidden = true;
        e.colorDot.setAttribute('aria-expanded', 'false');
        syncToolbarUI();
      });
    });

    e.toolbar?.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tool = btn.getAttribute('data-tool') || 'pen';
        state.drawOn = true;
        syncToolbarUI();
      });
    });

    e.undoBtn?.addEventListener('click', () => {
      if (!state.strokes.length) return;
      state.strokes.pop();
      resizeAndRedraw();
      saveStrokes();
    });

    e.clearBtn?.addEventListener('click', () => {
      if (!state.strokes.length) return;
      if (!confirm('इस PDF के सभी strokes साफ़ करें?')) return;
      state.strokes = [];
      resizeAndRedraw();
      saveStrokes();
    });

    e.zoomInBtn?.addEventListener('click', () => {
      state.zoom = Math.min(2.5, Math.round((state.zoom + 0.25) * 100) / 100);
      applyStageTransform();
    });

    e.zoomOutBtn?.addEventListener('click', () => {
      state.zoom = Math.max(0.75, Math.round((state.zoom - 0.25) * 100) / 100);
      applyStageTransform();
    });

    e.rotateBtn?.addEventListener('click', () => {
      state.rotation = (state.rotation + 90) % 360;
      applyStageTransform();
    });

    // Pointer Events (S Pen, Touch, Mouse)
    e.canvas?.addEventListener('pointerdown', (ev) => {
      if (!state.annotateOpen || !state.drawOn || state.isVideo) return;
      if (state.activePointerId !== null) return;
      ev.preventDefault();
      state.activePointerId = ev.pointerId;
      try { e.canvas.setPointerCapture(ev.pointerId); } catch (_) {}

      const pt = getNormCoords(ev);
      const isPenErase = ev.pointerType === 'pen' && (ev.buttons === 32 || ev.button === 5);
      const activeTool = isPenErase ? 'erase' : state.tool;

      if (activeTool === 'erase') {
        state.activeStroke = { tool: '__erase__' };
        eraseAt(pt.x, pt.y);
      } else if (activeTool === 'laser') {
        state.activeStroke = { tool: '__laser__' };
        pushLaserPoint(pt.x, pt.y, true);
      } else {
        state.activeStroke = {
          tool: activeTool,
          color: state.color,
          width: activeTool === 'highlighter' ? 16 : 2.8,
          pts: [pt],
        };
        resizeAndRedraw();
      }
    });

    e.canvas?.addEventListener('pointermove', (ev) => {
      if (state.activePointerId !== ev.pointerId || !state.activeStroke) return;
      ev.preventDefault();
      const pt = getNormCoords(ev);
      if (state.activeStroke.tool === '__erase__') {
        eraseAt(pt.x, pt.y);
      } else if (state.activeStroke.tool === '__laser__') {
        pushLaserPoint(pt.x, pt.y, false);
      } else {
        state.activeStroke.pts.push(pt);
        resizeAndRedraw();
      }
    });

    function finishPointer(ev) {
      if (state.activePointerId !== ev.pointerId) return;
      try { e.canvas.releasePointerCapture(ev.pointerId); } catch (_) {}
      const s = state.activeStroke;
      state.activeStroke = null;
      state.activePointerId = null;
      if (s && s.tool !== '__erase__' && s.tool !== '__laser__' && s.pts && s.pts.length) {
        state.strokes.push(s);
        resizeAndRedraw();
        saveStrokes();
      }
    }
    e.canvas?.addEventListener('pointerup', finishPointer);
    e.canvas?.addEventListener('pointercancel', finishPointer);

    // Sync fullscreen & canvas on browser fullscreen / ESC / resize / orientation change
    function onFsChange() {
      const nativeFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      if (nativeFs) {
        state.nativeFullscreenActive = true;
        state.nativeEnteredAt = Date.now();
        if (!state.isFullscreen) {
          state.isFullscreen = true;
          syncFullscreenUI();
        }
      } else if (state.nativeFullscreenActive) {
        const elapsed = Date.now() - state.nativeEnteredAt;
        state.nativeFullscreenActive = false;
        // Ignore immediate WebView/sandbox bounce (<1200ms) so CSS 100dvh Full Screen remains active!
        if (elapsed > 1200) {
          state.isFullscreen = false;
          syncFullscreenUI();
        }
      }
      window.requestAnimationFrame(resizeAndRedraw);
    }
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    window.addEventListener('resize', resizeAndRedraw);
    window.addEventListener('orientationchange', () => window.setTimeout(resizeAndRedraw, 180));

    // ESC exits Full Screen first while preserving PDF + annotations; second ESC closes viewer
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || !state.open) return;
      if (state.isFullscreen) {
        ev.preventDefault();
        ev.stopPropagation();
        exitFullscreen();
      } else {
        closeViewer();
      }
    }, true);

    if (typeof ResizeObserver === 'function' && e.wrap) {
      state.resizeObs = new ResizeObserver(() => resizeAndRedraw());
      state.resizeObs.observe(e.wrap);
    }
  }

  window.STUDY_HUB_VIEWER = {
    open: function (opts) {
      bindEvents();
      openViewer(opts);
    },
    close: closeViewer,
    isOpen: function () {
      return state.open;
    },
    getState: function () {
      return {
        open: state.open,
        docId: state.docId,
        isFullscreen: state.isFullscreen,
        annotateOpen: state.annotateOpen,
        drawOn: state.drawOn,
        tool: state.tool,
        color: state.color,
        zoom: state.zoom,
        rotation: state.rotation,
        strokeCount: state.strokes.length,
      };
    },
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindEvents);
  } else {
    bindEvents();
  }
})();
