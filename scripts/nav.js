'use strict';
/* ============================================================
   nav.js — scope-as-navigation controller (view-switcher)
   The website lives inside the CRT screen. Selecting a channel
   (knob, arc label, or on-screen menu) swaps the active view
   directly — no page scroll. The waveform strip + on-screen
   "settings" reflect the current channel. Depends on `Scope`.
   ============================================================ */
(function () {
  const CHANNELS = [
    { id: 'home',     label: 'HOME',     wave: 'composite' },
    { id: 'services', label: 'SERVICES', wave: 'square' },
    { id: 'projects', label: 'PROJECTS', wave: 'ramp', captures: true },
    { id: 'fun',      label: 'FUN',      wave: 'burst' },
    { id: 'about',    label: 'ABOUT',    wave: 'dual' },
    { id: 'contact',  label: 'CONTACT',  wave: 'i2c' },
  ];
  const LAST = CHANNELS.length - 1;
  const MIN_A = -125, MAX_A = 125;
  const angleFor = (i) => MIN_A + (MAX_A - MIN_A) * (i / LAST);
  const indexOfId = (id) => CHANNELS.findIndex((c) => c.id === id);
  const byId = (id) => document.getElementById(id);
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- elements ---
  const canvas      = byId('scope-canvas');
  const knob        = byId('knob');
  const pointer     = byId('knob-pointer');
  const waveLabel   = byId('wave-label');
  const breadcrumb  = byId('breadcrumb');
  const runBtn      = byId('run-btn');
  const runTag      = byId('run-tag');
  const viewArea    = byId('view-area');
  const waveMode    = byId('wave-mode');
  const capturesStrip = byId('captures-strip');
  const views       = Array.from(document.querySelectorAll('.view'));
  const chButtons   = Array.from(document.querySelectorAll('.ch'));
  const osdItems    = Array.from(document.querySelectorAll('.osd-item'));
  const gotoButtons = Array.from(document.querySelectorAll('[data-goto]'));

  // --- waveform engine (single strip canvas) ---
  let scope = null;
  if (canvas && window.Scope) scope = new Scope(canvas, { cols: 14, rows: 4 });

  let active = -1;

  function setActive(i) {
    i = (i % CHANNELS.length + CHANNELS.length) % CHANNELS.length;
    if (i === active) return;
    const first = active === -1;
    active = i;
    const ch = CHANNELS[i];

    // keep the URL in sync (replace, not push — knob drags shouldn't spam history)
    // and record a section "pageview"; count.js counts the landing view itself,
    // so the initial render is skipped to avoid double-counting
    if (!first) {
      if (window.history && history.replaceState) history.replaceState(null, '', '#' + ch.id);
      if (window.goatcounter && window.goatcounter.count) {
        window.goatcounter.count({ path: location.pathname + '#' + ch.id, title: ch.label });
      }
    }

    // swap the visible view + replay the CRT redraw animation
    views.forEach((v) => {
      const on = v.dataset.view === ch.id;
      v.hidden = !on;
      if (on) {
        v.classList.remove('anim');
        if (!reduced()) { void v.offsetWidth; v.classList.add('anim'); }
      }
    });
    if (viewArea) viewArea.scrollTop = 0;

    // bottom strip: waveform for most channels, saved-captures filmstrip for Projects
    if (waveMode) waveMode.hidden = !!ch.captures;
    if (capturesStrip) capturesStrip.hidden = !ch.captures;
    // don't burn frames rendering the scope while the filmstrip covers it
    if (scope) { if (ch.captures) scope.suspend(); else scope.resume(); }
    if (!ch.captures && scope) scope.setWave(ch.wave);
    if (waveLabel && !ch.captures) waveLabel.textContent = ch.wave.toUpperCase();
    if (breadcrumb) breadcrumb.textContent = 'MENU ▸ ' + ch.label;

    // control + menu state
    if (pointer) pointer.style.transform = `rotate(${angleFor(i)}deg)`;
    if (knob) {
      knob.setAttribute('aria-valuenow', String(i));
      knob.setAttribute('aria-valuetext', ch.label);
    }
    chButtons.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.i) === i)));
    osdItems.forEach((it) => {
      if (it.dataset.view === ch.id) it.setAttribute('aria-current', 'page');
      else it.removeAttribute('aria-current');
    });
  }

  // --- selectors that change channel ---
  chButtons.forEach((b) => b.addEventListener('click', () => setActive(Number(b.dataset.i))));
  osdItems.forEach((it) => it.addEventListener('click', () => setActive(indexOfId(it.dataset.view))));
  gotoButtons.forEach((b) => b.addEventListener('click', () => setActive(indexOfId(b.dataset.goto))));

  // --- run / stop ---
  if (runBtn) {
    runBtn.addEventListener('click', () => {
      const running = scope ? scope.toggle() : false;
      runBtn.innerHTML = running ? '&#9632; STOP' : '&#9654; RUN';
      runBtn.setAttribute('aria-pressed', String(!running));
      if (runTag) runTag.textContent = running ? 'SWEEP · RUNNING' : 'SWEEP · HELD';
    });
  }

  // --- knob: keyboard + drag ---
  if (knob) {
    knob.addEventListener('keydown', (e) => {
      const k = e.key;
      if (k === 'ArrowRight' || k === 'ArrowUp') { e.preventDefault(); setActive(active + 1); }
      else if (k === 'ArrowLeft' || k === 'ArrowDown') { e.preventDefault(); setActive(active - 1); }
      else if (k === 'Home') { e.preventDefault(); setActive(0); }
      else if (k === 'End') { e.preventDefault(); setActive(LAST); }
    });

    let dragging = false;
    const angleAt = (ev) => {
      const r = knob.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      // 0deg points up (12 o'clock), positive clockwise toward the right
      return Math.atan2(ev.clientX - cx, -(ev.clientY - cy)) * 180 / Math.PI;
    };
    const toIndex = (deg) => {
      const clamped = Math.max(MIN_A, Math.min(MAX_A, deg));
      return Math.round((clamped - MIN_A) / (MAX_A - MIN_A) * LAST);
    };
    knob.addEventListener('pointerdown', (e) => {
      dragging = true;
      if (knob.setPointerCapture && e.pointerId != null) {
        try { knob.setPointerCapture(e.pointerId); } catch (_) {}
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      setActive(toIndex(angleAt(e)));
    });
    window.addEventListener('pointerup', () => { dragging = false; });
  }

  // --- rotary controls: persistence + horizontal/vertical zoom ---
  function makeRotary(el, valEl, opts) {
    if (!el) return;
    const ind = el.querySelector ? el.querySelector('.mk-ind') : null;
    const clamp01 = (n) => Math.max(0, Math.min(1, n));
    const toNorm = (v) => opts.log ? Math.log(v / opts.min) / Math.log(opts.max / opts.min) : (v - opts.min) / (opts.max - opts.min);
    const toVal = (n) => { n = clamp01(n); return opts.log ? opts.min * Math.pow(opts.max / opts.min, n) : opts.min + (opts.max - opts.min) * n; };
    const stripTags = (s) => String(s).replace(/&times;/g, 'x').replace(/<[^>]*>/g, '');
    let norm = clamp01(toNorm(opts.def));

    function apply() {
      const v = toVal(norm);
      if (ind) ind.style.transform = `rotate(${-135 + 270 * norm}deg)`;
      const txt = opts.format(v);
      if (valEl) valEl.innerHTML = txt;
      el.setAttribute('aria-valuenow', String(Math.round(v * 100) / 100));
      el.setAttribute('aria-valuetext', stripTags(txt));
      opts.onChange(v);
    }

    let dragging = false, startY = 0, startNorm = 0;
    el.addEventListener('pointerdown', (e) => {
      dragging = true; startY = e.clientY; startNorm = norm;
      if (el.setPointerCapture && e.pointerId != null) { try { el.setPointerCapture(e.pointerId); } catch (_) {} }
      e.preventDefault();
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      norm = clamp01(startNorm + (startY - e.clientY) / 180); // drag up = increase
      apply();
    });
    window.addEventListener('pointerup', () => { dragging = false; });
    el.addEventListener('keydown', (e) => {
      const k = e.key; let d = 0;
      if (k === 'ArrowUp' || k === 'ArrowRight') d = 0.05;
      else if (k === 'ArrowDown' || k === 'ArrowLeft') d = -0.05;
      else if (k === 'Home') { norm = 0; apply(); e.preventDefault(); return; }
      else if (k === 'End') { norm = 1; apply(); e.preventDefault(); return; }
      if (d) { norm = clamp01(norm + d); apply(); e.preventDefault(); }
    });
    apply();
  }

  const tdReadout = byId('td-readout');
  const fmtZoom = (v) => (v >= 1 ? v.toFixed(1) : v.toFixed(2)) + '&times;';
  makeRotary(byId('knob-persist'), byId('persist-val'), {
    min: 0, max: 10, def: 1, log: false,
    format: (v) => (v < 0.05 ? 'OFF' : v >= 9.95 ? '10s' : v.toFixed(1) + 's'),
    onChange: (v) => { if (scope) scope.setPersistence(v); },
  });
  makeRotary(byId('knob-horiz'), byId('horiz-val'), {
    min: 0.25, max: 4, def: 1, log: true,
    format: fmtZoom,
    onChange: (v) => { if (scope) scope.setHZoom(v); if (tdReadout) tdReadout.textContent = (40 / v).toFixed(1) + ' ms/div'; },
  });
  makeRotary(byId('knob-vert'), byId('vert-val'), {
    min: 0.25, max: 4, def: 1, log: true,
    format: fmtZoom,
    onChange: (v) => { if (scope) scope.setVZoom(v); },
  });

  // --- deep-link + back/forward via hash (e.g. #projects) ---
  function fromHash() {
    const id = (window.location.hash || '').replace('#', '');
    const i = indexOfId(id);
    if (i >= 0) setActive(i);
  }
  window.addEventListener('hashchange', fromHash);

  // --- init ---
  const startId = indexOfId((window.location.hash || '').replace('#', ''));
  setActive(startId >= 0 ? startId : 0);
})();
