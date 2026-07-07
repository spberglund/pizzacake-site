'use strict';
/* ============================================================
   captures.js — "Saved Captures" data + recall UI
   The Projects channel recalls prior-work projects like saved
   oscilloscope screens: a selectable filmstrip lives in the
   bottom strip (where the waveform normally is); the chosen
   capture is shown large in the main view.

   To ADD a project later: append an entry below and drop a
   matching photo at assets/projects/<img>.jpg (it auto-replaces
   the generated .svg placeholder).
   ============================================================ */
window.CAPTURES = [
  { img: 'three-point-bending-apparatus', title: 'Simple Custom 3-Point Bending Apparatus', org: 'Uppsala University', loc: 'Sweden' },
  { img: 'laser-geometry-measurement-device', title: 'Laser-Based Geometry Measurement Device', org: '', loc: 'Winona, Minnesota' },
  { img: 'wrist-biomechanics-device', title: 'Wrist Biomechanics Experimental Device', org: 'Hospital for Special Surgery', loc: 'New York' },
  { img: 'test-adapter', title: 'Test Adapter', org: '', loc: 'Rochester, MN' },
  { img: 'universal-clamp', title: 'Universal Clamp', org: 'Michigan Tech University', loc: '' },
  { img: 'friction-measurement-device', title: 'Biomechanics Friction Measurement Device', org: '', loc: 'Japan & Singapore' },
  { img: 'multi-axis-test-machine', title: 'Custom Multi-Axis Test Machine', org: 'Mayo Clinic', loc: 'Rochester, MN', note: 'Similar devices built for universities in Finland and Sweden.' },
  { img: 'universal-test-machine', title: 'Custom Universal Test Machine', org: 'Texas Tech University', loc: '' },
  { img: 'six-dof-force-wireless-logger', title: 'Six DOF Force Measurement with Wireless Data Logger', org: 'Tainan University', loc: 'Taiwan' },
  { img: 'femur-torque-test-adapters', title: 'Rat / Mouse Femur Torque Test Adapters', org: 'Mayo Clinic', loc: 'Rochester, MN' },
  { img: 'hdd-disk-polisher-calibration', title: 'HDD Disk Polisher Calibration Device', org: 'IBM', loc: 'Rochester, MN' },
  { img: 'anatomical-shoulder-test-device', title: 'Anatomical Shoulder Test Device', org: 'University of Texas, San Antonio', loc: '' },
  { img: 'kinematic-motion-capture-breakout', title: 'Breakout Panel for 3D Kinematic Motion Capture Device', org: 'Texas Tech University', loc: '' },
  { img: 'tendon-bioreactor', title: 'Tendon Bioreactor', org: '', loc: 'Changsha, Hunan Province, China' },
  { img: 'femur-fracture-test-fixture', title: 'Femur Fracture Test Fixture', org: 'University of Texas, San Antonio', loc: '' },
  { img: 'cartilage-bioreactor', title: '3-Axis Bioreactor for Cartilage Research', org: '', loc: 'Rochester, Minnesota' },
  { img: 'dry-ice-freeze-clamps', title: 'Dry Ice Soft Tissue Freeze Clamps', org: 'University of Texas, San Antonio', loc: '' },
  { img: 'multi-axis-spine-simulator', title: 'Multi-Axis Spine Simulator', org: 'University of South Florida', loc: '' },
];

(function () {
  const byId = (id) => document.getElementById(id);
  const data = window.CAPTURES;
  const filmstrip = byId('filmstrip');
  const stage = byId('capture-stage');
  const counter = byId('capture-counter');
  if (!filmstrip || !stage) return;

  // image element with automatic .jpg -> .svg placeholder fallback
  function imgTag(c, cls) {
    return `<img class="${cls}" loading="lazy" decoding="async" alt="${esc(c.title)}"
      src="assets/projects/${c.img}.jpg"
      onerror="this.onerror=null;this.src='assets/projects/${c.img}.svg'">`;
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function meta(c) {
    return [c.org, c.loc].filter(Boolean).join(' &middot; ');
  }

  let selected = 0;

  // build filmstrip thumbnails
  filmstrip.innerHTML = data.map((c, i) => `
    <button class="thumb" data-i="${i}" role="tab" aria-selected="${i === 0}" title="${esc(c.title)}">
      <span class="thumb-tab">MEM ${String(i + 1).padStart(2, '0')}</span>
      ${imgTag(c, 'thumb-img')}
    </button>`).join('');

  const thumbs = Array.from(filmstrip.querySelectorAll('.thumb'));

  function render(i) {
    selected = (i % data.length + data.length) % data.length;
    const c = data[selected];
    stage.innerHTML = `
      <figure class="capture-figure">
        ${imgTag(c, 'capture-img')}
      </figure>
      <div class="capture-info">
        <span class="capture-ref">RECALL &middot; MEM ${String(selected + 1).padStart(2, '0')} / ${data.length}</span>
        <h3>${esc(c.title)}</h3>
        ${meta(c) ? `<p class="capture-meta">${meta(c)}</p>` : ''}
        ${c.note ? `<p class="capture-note">${esc(c.note)}</p>` : ''}
      </div>`;
    if (counter) counter.textContent = `MEM ${String(selected + 1).padStart(2, '0')}/${data.length}`;
    thumbs.forEach((t, ti) => {
      const on = ti === selected;
      t.setAttribute('aria-selected', String(on));
      t.classList.toggle('active', on);
    });
    const el = thumbs[selected];
    if (el) el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }

  thumbs.forEach((t) => t.addEventListener('click', () => render(Number(t.dataset.i))));

  // arrow-key navigation while focused inside the filmstrip
  filmstrip.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); render(selected + 1); thumbs[selected].focus(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); render(selected - 1); thumbs[selected].focus(); }
  });

  // --- mouse wheel steps through captures while the Projects view is showing ---
  const viewArea = byId('view-area');
  const projView = document.querySelector('.view-projects');
  let wheelAccum = 0, wheelHold = 0;
  function onWheel(e) {
    if (!projView || projView.hidden) return;
    // if the view genuinely overflows (small screens), let it scroll normally
    if (e.currentTarget === viewArea && viewArea.scrollHeight > viewArea.clientHeight + 4) return;
    e.preventDefault();
    const now = performance.now();
    if (now < wheelHold) return; // swallow trackpad momentum after a step
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1; // lines/pages -> px
    wheelAccum += (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * unit;
    if (Math.abs(wheelAccum) < 40) return; // ~one wheel notch
    const next = selected + (wheelAccum > 0 ? 1 : -1);
    wheelAccum = 0;
    if (next < 0 || next >= data.length) return; // no wrap-around on scroll
    wheelHold = now + 260;
    render(next);
  }
  if (viewArea) viewArea.addEventListener('wheel', onWheel, { passive: false });
  const capturesStrip = byId('captures-strip');
  if (capturesStrip) capturesStrip.addEventListener('wheel', onWheel, { passive: false });

  render(0);

  // expose for nav.js to step captures (e.g., from on-screen prev/next)
  window.PizzaCaptures = { next: () => render(selected + 1), prev: () => render(selected - 1), count: data.length };
})();
