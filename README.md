# Pizzacake Industries — Website

A modern, dark-mode site for Pizzacake Industries LLC, presented as a **lab-bench oscilloscope**:
the entire website is rendered *through the CRT screen*, with physical-style controls to the right.
A live waveform runs along the bottom quarter of the screen, and navigation is handled as on-screen
"settings." Built with plain HTML/CSS/JS — no build step, no dependencies.

## Run locally

Open `index.html` directly, or serve it (recommended so all paths resolve cleanly):

```sh
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Deploy

Pushing to `main` publishes the site to GitHub Pages via `.github/workflows/deploy.yml`
(the whole repo root is the site). In the repo settings, set **Pages → Build and deployment
→ Source** to **GitHub Actions**.

## Structure

| File | Purpose |
| --- | --- |
| `index.html` | The scope device: screen (on-screen menu + stacked content views + waveform strip) and the right-hand control panel |
| `styles/main.css` | Theme tokens, device chassis/screen, view + waveform layout, responsive + reduced-motion rules |
| `scripts/scope.js` | `Scope` class — canvas waveform engine (one generator per channel; configurable grid) |
| `scripts/captures.js` | "Saved Captures" — prior-work data + the recall filmstrip/stage UI |
| `scripts/nav.js` | View-switcher: wires the knob / on-screen menu / run-stop to channels |
| `assets/favicon.svg` | Phosphor waveform favicon |
| `assets/projects/NN.svg` | Generated placeholder "captures" — replaced automatically by `NN.jpg` photos |

## How navigation works

This is **not** a scrolling page. Each section is a **channel** (`scripts/nav.js` → `CHANNELS`) that
maps to a `<section class="view" data-view="…">` inside the screen and a signature waveform.

- Select a channel three ways — the **CHANNEL knob** (click an arc label, drag it, or focus it and
  use arrow keys / Home / End), the **on-screen menu** soft-keys at the top of the screen, or the
  in-content buttons. The chosen view swaps in instantly with a brief CRT redraw animation; long
  views scroll *inside* the screen.
- The on-screen breadcrumb and waveform strip always reflect the active channel. Each channel has its
  own signature waveform; two are special — **Projects** swaps the strip for a saved-captures filmstrip,
  and **Contact** shows a triggered I2C bus (SCL/SDA) that encodes the About-page text.
- **RUN/STOP** pauses the sweep. `prefers-reduced-motion` freezes the trace, scanline, and view
  transition.
- The display is **triggered** (stationary trace, rising edge at screen centre), not scrolling.
  Persistence is a vector history of recent sweeps, each dimmer with age and dropped once past the
  window, so trails fade fully to background (no ghosting). Three rotary knobs (drag vertically, or
  focus + arrow keys) control it: **PERSIST** (0–10 s fade, default 1 s; 0 = OFF), **HORIZ**
  and **VERT** zoom (0.25–4×, default 1×) about the centre. Zoom changes keep the trace
  history so persistence keeps working while you adjust. See `Scope.setPersistence/setHZoom/setVZoom`.
- Deep-linking: `#projects` (etc.) selects that channel on load, and the browser back/forward buttons
  work via `hashchange`.

## Saved Captures (Prior Work)

The **Projects** channel is special: instead of a waveform, the bottom strip shows a selectable
filmstrip of "saved captures," and the chosen project is recalled into the main view. The project
list lives in `scripts/captures.js` (`window.CAPTURES`) — to add a project, append an entry and drop a
photo at `assets/projects/<img>.jpg`.

### Photos

Each entry's `img` is a descriptive slug (e.g. `tendon-bioreactor`). The UI loads
`assets/projects/<slug>.jpg` and falls back to `<slug>.svg` (a generated placeholder) if the photo is
missing. The real 1280-px photos from the original site are already in place; the `.svg` placeholders
remain only as fallbacks. To add or replace a project photo, drop `assets/projects/<slug>.jpg` (any
aspect ratio — the UI crops to 4:3) and reference its slug in `scripts/captures.js`.

## Editing content

Section copy lives in the matching `.view` block in `index.html`. To add/rename a section, update the
`CHANNELS` array in `scripts/nav.js`, add a `.view` with the same `data-view`, an `.osd-item` menu
button, and a `.ch` knob label (with its `--a` arc angle) so the knob, menu, and waveform stay in sync.
