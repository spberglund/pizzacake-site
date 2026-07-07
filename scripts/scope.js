'use strict';
/* ============================================================
   scope.js — triggered oscilloscope with fading persistence
   - Triggered (stationary) trace; the trigger sits at screen
     centre on a rising edge, so zoom is about the middle.
   - Persistence is a vector history of recent sweeps, each
     drawn dimmer with age and DROPPED once older than the
     persistence window — so trails fade fully to background
     (no 8-bit accumulation-buffer ghosting).
   - Horizontal/vertical zoom + persistence are live-settable.
   Exposes a global `Scope`. No modules so it also runs file://.
   ============================================================ */
(function () {
  const TWO_PI = Math.PI * 2;
  const frac = (x) => x - Math.floor(x);
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MAX_HIST = 80;   // cap on stored sweeps regardless of persistence
  const HSPREAD = 4;     // cycles shown at 1x zoom (= 4x the per-channel `cycles` base)
  const STEP = 2;        // px between sweep samples; 1px doubles the geometry for no visible gain

  function hash(n) { return frac(Math.sin(n * 12.9898) * 43758.5453) * 2 - 1; }
  function vnoise(x) {
    const i = Math.floor(x), f = frac(x);
    const a = hash(i), b = hash(i + 1), u = f * f * (3 - 2 * f);
    return a + (b - a) * u;
  }
  function ecg(u) {
    let y = 0;
    y += 0.12 * Math.exp(-Math.pow((u - 0.20) / 0.030, 2));
    y -= 0.18 * Math.exp(-Math.pow((u - 0.47) / 0.012, 2));
    y += 1.00 * Math.exp(-Math.pow((u - 0.50) / 0.012, 2));
    y -= 0.28 * Math.exp(-Math.pow((u - 0.54) / 0.014, 2));
    y += 0.20 * Math.exp(-Math.pow((u - 0.74) / 0.045, 2));
    return y;
  }

  // base waveforms as a function of phase u (in cycles); y in ~[-1,1]
  const BASE = {
    sine:   (u) => Math.sin(TWO_PI * u),
    // band-limited square (odd harmonics) -> Gibbs over/undershoot + edge ringing
    square: (u) => { let s = 0; for (let k = 1; k <= 9; k += 2) s += Math.sin(TWO_PI * k * u) / k; return s * (4 / Math.PI) * 0.78; },
    ramp:   (u) => (2 * frac(u) - 1) * 0.9,
    pulse:  (u) => (frac(u) < 0.12 ? 0.82 : -0.62),
    ecg:    (u) => ecg(frac(u)) * 0.95,
  };

  const PHOS = '#36ff9a', AMBER = '#ffb454';

  // per channel: traces (fn, colour, cycles across screen, phase puts a rising
  // edge at centre, amp, drift = cycles/sec the trace slides relative to trigger)
  const CHAN = {
    composite: [{ fn: 'ecg',    color: PHOS,  cycles: 2, phase: 0.50 }],
    square:    [{ fn: 'square', color: PHOS,  cycles: 3, phase: 0.00 }],
    ramp:      [{ fn: 'ramp',   color: AMBER, cycles: 3, phase: 0.50 }],
    burst:     [{ fn: 'noise',  color: PHOS,  cycles: 1, phase: 0.00 }],
    pulse:     [{ fn: 'pulse',  color: PHOS,  cycles: 4, phase: 0.00 }],
    // two sines whose amplitudes trade back and forth (0.5 Hz vs 0.4 Hz, anti-phase);
    // orange also scrolls right (negative drift)
    dual:      [{ fn: 'sine',   color: PHOS,  cycles: 3, phase: 0.00, ampMod: { f: 0.5, ph: 0 } },
                { fn: 'sine',   color: AMBER, cycles: 3, phase: 0.25, drift: -0.22, ampMod: { f: 0.4, ph: Math.PI } }],
    // simulated I2C bus: SCL (green) clock + SDA (orange) data; computed in computeI2C()
    i2c:       [{ line: 'scl', color: PHOS }, { line: 'sda', color: AMBER }],
  };

  // SDA carries the About-page content (super meta): each byte sent MSB-first + a low ACK bit
  const I2C_TEXT = 'SPENCER BERGLUND - FOUNDER, DIRECTOR OF ENGINEERING. LAWRENCE BERGLUND - MECHATRONICS, EXPERIMENTAL DESIGN, FABRICATION. ';
  const I2C_BYTES_PER_SEC = 4;  // how fast successive bytes re-trigger
  const I2C_TAU_RISE = 0.10;    // open-drain RC rise time (in bit periods)
  const I2C_UNDER = 0.16;       // falling-edge undershoot depth
  const I2C_TAU_UNDER = 0.05;   // undershoot recovery (in bit periods)

  class Scope {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.cols = opts.cols || 14;
      this.rows = opts.rows || 4;
      this.traces = CHAN.composite;
      this.persistence = opts.persistence || 1; // seconds for a sweep to fade out
      this.hZoom = 1;
      this.vZoom = 1;
      this.running = false;
      this.sweep = 0;
      this.tElapsed = 0;
      this.history = [];
      this._sinceSample = 0;
      this._raf = null;
      this._last = 0;
      window.addEventListener('resize', () => this.resize());
      // browser zoom changes CSS size / devicePixelRatio without always firing window 'resize'
      if (typeof ResizeObserver !== 'undefined') {
        try { this._ro = new ResizeObserver(() => this.resize()); this._ro.observe(canvas); } catch (_) {}
      }
      this.resize();
      if (reduceMotion()) this.drawStatic(); else this.start();
    }

    clearHistory() { this.history = []; this._sinceSample = 0; }
    // wipe the FULL backing store in device pixels, independent of this.w/h (which may be
    // momentarily stale across a browser-zoom DPR change) so the trace can't accumulate
    clearAll() {
      const c = this.ctx;
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, this.canvas.width || 0, this.canvas.height || 0);
      c.restore();
    }
    setWave(name) { this.traces = CHAN[name] || CHAN.composite; this.i2c = (name === 'i2c'); this.clearHistory(); if (!this.running || reduceMotion()) this.drawStatic(); }
    setPersistence(s) { this.persistence = Math.max(0, s); }
    // note: zoom changes keep the trace history so persistence keeps working while adjusting
    setHZoom(z) { this.hZoom = z; if (!this.running || reduceMotion()) this.drawStatic(); }
    setVZoom(z) { this.vZoom = z; if (!this.running || reduceMotion()) this.drawStatic(); }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = this.canvas.getBoundingClientRect();
      this.w = Math.max(1, r.width);
      this.h = Math.max(1, r.height);
      this.canvas.width = Math.round(this.w * dpr);
      this.canvas.height = Math.round(this.h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this._grid = null; // cached graticule regenerates at the new size
      this.clearHistory();
      if (!this.running || reduceMotion()) this.drawStatic();
    }

    start() { this.running = true; this._startLoop(); }
    _startLoop() {
      if (this._raf || this._suspended) return;
      this._last = 0;
      const loop = (ts) => {
        if (!this._last) this._last = ts;
        const dt = Math.min((ts - this._last) / 1000, 0.05);
        this._last = ts;
        this.frame(dt);
        this._raf = requestAnimationFrame(loop);
      };
      this._raf = requestAnimationFrame(loop);
    }
    stop() { this.running = false; if (this._raf) { cancelAnimationFrame(this._raf); this._raf = null; } }
    toggle() { if (this.running) this.stop(); else this.start(); return this.running; }
    // pause rendering while the strip is hidden (e.g. Projects filmstrip) without
    // touching the user's RUN/STOP intent; resume() honours it
    suspend() { this._suspended = true; if (this._raf) { cancelAnimationFrame(this._raf); this._raf = null; } }
    resume() { this._suspended = false; if (this.running) this._startLoop(); }

    // compute one sweep -> array (per trace) of flat point arrays [x0,y0,x1,y1,...]
    computeSweep(lively) {
      if (this.i2c) return this.computeI2C(lively);
      const w = this.w, amp = this.h * 0.30 * this.vZoom, cy = this.h / 2, step = STEP;
      const jitter = lively ? hash(this.sweep * 3.7) * 0.004 : 0;
      return this.traces.map((tr) => {
        const pts = [];
        // slow amplitude modulation (per-trace LFO) -> traces trade amplitude over time
        const aMul = tr.ampMod ? 0.9 + 0.1 * Math.sin(TWO_PI * tr.ampMod.f * this.tElapsed + (tr.ampMod.ph || 0)) : 1;
        for (let x = 0; x <= w; x += step) {
          const p = x / w;
          // trigger at centre (rising edge via per-trace phase); zoom about middle
          const u = (p - 0.5) * (tr.cycles * HSPREAD / this.hZoom) + (tr.phase || 0) + (tr.drift ? tr.drift * this.tElapsed : 0) + jitter;
          let y = tr.fn === 'noise' ? vnoise(u * 40 + this.sweep * 7) * 0.7 : BASE[tr.fn](u) * (tr.amp || 1) * aMul;
          if (lively) y += vnoise(x * 0.7 + this.sweep * 11) * 0.04 + vnoise(x * 2.3 + this.sweep * 5) * 0.022;
          pts.push(x, cy - y * amp);
        }
        return pts;
      });
    }

    // simulated I2C: SCL clock + SDA data (the About text), TRIGGERED on each byte's START,
    // so the byte holds still and the message steps through. Open-drain RC rise + sharp fall.
    computeI2C(lively) {
      const w = this.w, h = this.h, step = STEP;
      const vis = 14 / this.hZoom;            // ~ one byte frame, with room before/after
      const swing = Math.min(h * 0.22 * this.vZoom, h * 0.26);
      const lead = 0.28 * vis - 0.25;         // place the START (bt = 0.25) at p = 0.28 (the trigger)
      const nbytes = I2C_TEXT.length;
      const base = Math.floor(this.tElapsed * I2C_BYTES_PER_SEC) % nbytes; // byte sitting at the trigger

      // logic [scl, sda] at bit-time bt. Each byte frame is 10 bit periods and they repeat across
      // slots (negative too), so zooming out reveals the message bytes both before and after the
      // triggered one, with the bus streaming continuously rather than idling.
      const frame = (bt) => {
        const slot = Math.floor(bt / 10), lbt = bt - slot * 10;
        const bv = I2C_TEXT.charCodeAt((((base + slot) % nbytes) + nbytes) % nbytes) & 0xff;
        if (lbt < 0.5) return [1, lbt < 0.25 ? 1 : 0];        // START: SDA falls while SCL high
        if (lbt < 9.5) {                                      // 8 data bits + ACK, one SCL clock each
          const k = Math.floor(lbt - 0.5), f = (lbt - 0.5) - k;
          const scl = (f >= 0.30 && f < 0.70) ? 1 : 0;        // clock pulse, SDA stable while high
          const sda = k < 8 ? ((bv >> (7 - k)) & 1) : 0;      // MSB-first; ACK (k=8) pulled low
          return [scl, sda];
        }
        return [1, 1];                                        // half-bit idle separation, then next byte
      };

      const lines = [{ base: h * 0.40, idx: 0 }, { base: h * 0.92, idx: 1 }]; // SCL green, SDA orange
      return lines.map((L) => {
        const pts = [];
        let edgeX = 0, dir = 0, prev = frame(-lead)[L.idx];
        for (let x = 0; x <= w; x += step) {
          const bt = (x / w) * vis - lead;
          const lv = frame(bt)[L.idx];
          if (lv !== prev) { edgeX = x; dir = lv > prev ? 1 : -1; prev = lv; }
          const dts = (x - edgeX) * (vis / w); // bit periods since the last edge
          let v;
          if (dir === 1) v = 1 - Math.exp(-dts / I2C_TAU_RISE);                 // RC rise (slow)
          else if (dir === -1) v = -I2C_UNDER * Math.exp(-dts / I2C_TAU_UNDER); // sharp fall + undershoot
          else v = lv;                                                         // settled
          let y = L.base - v * swing;
          if (lively) y += vnoise(x * 0.6 + this.sweep * 9) * 0.012 * h;
          pts.push(x, y);
        }
        return pts;
      });
    }

    drawPoly(g, pts, color, alpha, glow) {
      g.beginPath();
      g.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
      g.strokeStyle = color;
      if (glow) {
        // phosphor bloom as a wide translucent under-stroke; shadowBlur re-blurs
        // the whole trace every frame and dominates the frame budget
        g.lineWidth = 6;
        g.globalAlpha = alpha * 0.22;
        g.stroke();
      }
      g.lineWidth = glow ? 2 : 1.5;
      g.globalAlpha = alpha;
      g.stroke();
      g.globalAlpha = 1;
    }

    frame(dt) {
      this.tElapsed += dt;
      this.sweep++;

      // age history and drop anything past the persistence window (full fade, no residue)
      for (const s of this.history) s.age += dt;
      while (this.history.length && this.history[0].age > this.persistence) this.history.shift();

      const live = this.computeSweep(true);

      // store a history sample at an even cadence, capped at MAX_HIST sweeps
      const interval = Math.max(this.persistence / MAX_HIST, 0.02);
      this._sinceSample += dt;
      if (this.persistence > 0 && this._sinceSample >= interval) { this._sinceSample = 0; this.history.push({ age: 0, polys: live }); }

      // NOTE: trails are restroked directly every frame on purpose. Caching them on
      // an offscreen canvas and drawImage()-ing it per frame benchmarks ~20x SLOWER
      // in Chrome when the source canvas mutates between blits.
      this.clearAll();
      this.drawGrid();
      const denom = this.persistence > 0 ? this.persistence : 1e-6;
      for (const s of this.history) {
        const a = 1 - s.age / denom;
        if (a <= 0) continue;
        const alpha = a * a * 0.8; // ease-out falloff
        for (let i = 0; i < s.polys.length; i++) this.drawPoly(this.ctx, s.polys[i], this.traces[i].color, alpha, false);
      }
      for (let i = 0; i < live.length; i++) this.drawPoly(this.ctx, live[i], this.traces[i].color, 0.95, true);
    }

    drawStatic() {
      this.clearAll();
      this.drawGrid();
      const polys = this.computeSweep(false);
      for (let i = 0; i < polys.length; i++) this.drawPoly(this.ctx, polys[i], this.traces[i].color, 0.95, true);
    }

    // graticule is static per size — build it once offscreen, blit it per frame
    drawGrid() {
      const dw = this.canvas.width, dh = this.canvas.height;
      if (!this._grid || this._grid.width !== dw || this._grid.height !== dh) {
        const { w, h, cols, rows } = this;
        this._grid = document.createElement('canvas');
        this._grid.width = dw; this._grid.height = dh;
        const g = this._grid.getContext('2d');
        g.setTransform(dw / w, 0, 0, dh / h, 0, 0);
        g.lineWidth = 1;
        g.strokeStyle = 'rgba(54,255,154,0.10)';
        for (let i = 0; i <= cols; i++) { const x = Math.round((i / cols) * w) + 0.5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
        for (let i = 0; i <= rows; i++) { const y = Math.round((i / rows) * h) + 0.5; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
        g.strokeStyle = 'rgba(54,255,154,0.22)';
        g.beginPath();
        g.moveTo(0, Math.round(h / 2) + 0.5); g.lineTo(w, Math.round(h / 2) + 0.5);
        g.moveTo(Math.round(w / 2) + 0.5, 0); g.lineTo(Math.round(w / 2) + 0.5, h);
        g.stroke();
      }
      const c = this.ctx;
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(this._grid, 0, 0);
      c.restore();
    }
  }

  window.Scope = Scope;
})();
