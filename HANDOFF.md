# HDD Bore — Handoff

> Read this first in a new session. It's everything needed to pick the project up cold.

**HDD Bore** is a field-ready, offline-first web app for logging & planning
**horizontal directional drilling (HDD)** bores. You snap a photo of the drilling
locator's display, it OCR-reads the depth/angle and fills the form, calculates
per-rod percentages, tracks utility crossings / reaming / mud, draws the bore on a
satellite map + depth profile, and exports a CSV or a full PDF report. Everything
lives in `localStorage` (installable PWA). Vanilla JS, no build step, no framework.

---

## Run & test

```bash
npm start            # HTTPS on :8443  → camera + GPS work (default; use this)
npm run start:http   # HTTP  on :8080  → no camera/GPS on phones
npm test             # jsdom smoke test (27 checks, runs REAL Leaflet)
```

- Open the URL the server prints. On a phone use the **`https://<lan-ip>:8443`**
  line and accept the self-signed-cert warning once (cert is cached in `.cert/`).
- Camera + GPS need a **secure context** (https or localhost) — that's why the
  default server is HTTPS. Over plain `http` on a LAN IP Chrome silently blocks them.
- Empty dashboard → **Load demo data** seeds two realistic bores.
- `node server.js [port] [http|https]` — zero-dependency static server.

---

## File map

```
index.html            app shell (loads vendor/leaflet, tesseract CDN, js/*)
styles.css            all styling (incl. print/PDF report styles)
manifest.webmanifest  PWA manifest
sw.js                 service worker — network-first + tile cache-first, auto-reload on update
icon.svg              app icon
server.js             dev server (HTTPS default, self-signed cert via `selfsigned`)
vendor/leaflet.js     Leaflet 1.9.4 (vendored so the app works offline + tests use it)
vendor/leaflet.css
js/geom.js            PURE calculation core (no DOM) — the "brain". Unit-testable.
js/app.js             store, router, dashboard, settings, import/export, demo seed, CSV
js/bore.js            bore header + tabs: plan, rod log, utilities, reaming, mud, map, photos + PDF report
js/viz.js             SVG profile, Leaflet map, camera + OCR (Tesseract), lightbox
test/smoke.js         jsdom smoke test — boots the real app, exercises every tab
```

Load order matters (all `defer`): `vendor/leaflet` → `geom` → `app` → `bore` → `viz`.
`app.js` exposes the `HB` namespace; `bore.js`/`viz.js` hang render/draw fns off `HB`.

---

## Data model  (localStorage key `hddbore.v1`)

```js
store.data = {
  version: 1,
  settings: { units:'m'|'ft', contractor, defaultSite, imagery:'satellite'|'topo'|'street' },
  bores: [ bore ]
}

bore = {
  id, name, site, customer, date, rig, operator,
  status: 'planned'|'drilling'|'complete'|'aborted',
  units: 'm'|'ft',                       // per-bore length unit
  plan: {
    rodLength, horizontalLength,          // in bore units
    entryDepth, exitDepth,                // cover, in bore units
    entryAngle, exitAngle,                // degrees, + = drilling DOWN
    pipeDiameter, reamerDiameter,         // INCHES  (always)
    maxRodBend,                           // % — 0 = off
    product,                              // free text
    entryGPS:{lat,lng}|null, exitGPS:{lat,lng}|null
  },
  rods:      [ { n, depth, angle, note, photo(dataURL), gps:{lat,lng}|null, ts } ],
  utilities: [ { id, name, type, station, depth,
                 crossing:'under'|'over', cover,   // cover = soil gap bore↔utility
                 diameter /*in*/, note, gps:{lat,lng}|null } ],
  reaming:   [ { id, diameter /*in*/, type:'pilot'|'preream'|'final', rod, date, note } ],
  mud:       [ { id, rod, fluid, sg, viscosity, volume, additives, note, ts } ],
  notes, photos:[ {url,label,ts} ],
  _inchDia: true,                         // migration flag (see below)
  created, updated
}
```

**Migration:** `migrate()` in `app.js` runs once on load. Bore-level `_inchDia`
flag; per-value rule `v>0 && v<3 → ×39.37` converts legacy metre diameters to
inches (pipe/reamer/reaming/utility). New bores get `_inchDia:true` so they're skipped.

---

## Conventions & key decisions

- **Depth** = below ground, positive down. **Station** = distance *along the hole*
  from entry (rod *n* ends at `n × rodLength`). **Angle** = degrees, **+ = down**
  (so an exit angle is usually negative — the bore angles back up to daylight).
- **Units:** lengths are m **or** ft (global default + per-bore override).
  **Diameters are ALWAYS inches** (pipe, reamer, reaming stages, utility ⌀).
  `HB.fmt.dia(v)` → `12"`. `G.inchTo(units, inches)` converts for clearance maths.
- **Design profile** = a clamped cubic Hermite S-curve (`G.makeDepthFn`). Tangents
  scaled `0.5×L` and clamped to `±3Δ` so it never wildly overshoots. Angles 0 →
  a clean smoothstep. `G.alongHoleLength` integrates the true curved length
  (longer than the horizontal run); `G.maxDepth` gives the deepest point.
- **Per-rod percentages** (`G.computeRods`): `borePct` = station ÷ along-hole length
  (completion); `depthPct` = depth ÷ target exit depth; plus variance, inclination,
  grade, and `bendPct`/`bendOk` (flagged ⚠ if over `plan.maxRodBend`).
- **Utility crossing** (`G.utilityCover`): user picks **under/over** + a **cover**
  (soil gap). App auto-calcs `requiredBoreDepth` (= depth ± cover by crossing),
  the actual `boreDepth` at that station, `clearance` (= gap − pipe radius), and a
  status `ok / low / clash / wrong-way`.
- **PDF** = print-to-PDF. `HB.printBore(b)` builds `renderReport(b)` into
  `#report-root`, renders the profile off-screen at 720px, adds `body.printing`,
  calls `window.print()`. Print CSS hides the app + shows the report. (No jsPDF —
  keeps it dependency-free and gives a real multi-page PDF with everything.)
- **OCR** = Tesseract.js (CDN, cached by SW). `HB.viz.readLocator(dataURL)` returns
  `{depth, angle, rod, text, nums}` — parses labelled values (`DEPTH`/`ANGLE`/`ROD`)
  with heuristic fallbacks. `runOcrFill` in `bore.js` fills the fields + shows
  tappable number chips to correct.
- **Map** = Leaflet on **Esri World Imagery** (that *is* the SkyView/Maxar satellite
  layer — SkyView has no separate public tile endpoint). Switchable Topo/Street +
  labels overlay. Rod markers colour-coded by depth; per-rod GPS → tracked path.
- **Service worker** = **network-first** for app shell/libs (fresh when online,
  cache when offline) + **cache-first** for map tiles. `updatefound → reload once`
  so asset updates land without a manual hard-reload. Bump `CACHE` when needed.

---

## Bugs already fixed (don't re-introduce)

1. **"Blank on refresh"** — was the SW serving stale assets + Leaflet rendering into
   a 0-size container. Fixed by: SW cache version bumps + **network-first**, a
   **route try/catch** (error card instead of blank), and **`map.invalidateSize()`**
   after the map builds.
2. **Map tab error** — `.bringToBack()` on the bore-path halo polyline threw in
   Leaflet (`_bringToBack` → `parentNode` of undefined). Fixed by drawing the halo
   **first** (naturally behind) and dropping `bringToBack`; the whole overlay build
   is now wrapped in a try/catch that toasts instead of blanking.
3. **Listener accumulation** — `renderTab` recreates `#tab-body` every time so
   delegated `HB.on` listeners never pile up. Re-render a tab via `renderTab(b,tab)`,
   not by calling the render fn directly with the old `#tab-body`.

---

## Testing

`test/smoke.js` boots the real app in **jsdom** with **real Leaflet** (vendored) —
it forces `L.Browser.svg = true` because jsdom lacks SVG/Canvas, so the vector
renderer actually runs and map errors surface. Tesseract + geolocation + canvas are
stubbed. It seeds demo data, renders **every tab**, and asserts the maths
(per-rod %, utility crossing, rod bend, rod navigation, PDF report, OCR, CSV,
inches). **Run `npm test` after any change** — it's the safety net.

> jsdom gotcha: the deferred `init()`→`route()` fires on `DOMContentLoaded` *after*
> synchronous script eval, so in ad-hoc node scripts `setTimeout(...,60)` before
> driving the app (the committed test already handles this via its async runner).

---

## Tooling gotcha (for the assistant)

The `edit` tool **intermittently fails on large multi-edit payloads** — it sometimes
serialises the whole `edits` array as a string and drops `path`
("edits.0: expected object, got string"). **Workaround:** keep edits to 1–2 per
call, or fire several **single-edit** calls in parallel. Single edits are reliable.
Also: `/tmp/...` paths differ between the bash shell and node on Windows — write
temp files inside the project dir if node needs to read them.

---

## Ideas / next steps (not started)

- PDF: company/logo header + signature line.
- Reaming stages tied to specific rods ("rod 18 = where pre-ream 2 finished").
- Mud entries surfaced on the profile/map, or a per-rod "losses" flag inline.
- Snap a utility's GPS to the nearest bore station automatically.
- PWA: real 192/512 PNG icons (currently SVG-only) for broader install support.
- Multi-bore dashboard analytics (totals by site/customer), or shareable read-only link.

---

## Backup

- **Git repo** initialised in this folder (history lives in `.git`).
- **Portable snapshot:** `backups/hddbore-<date>.tar.gz` (everything except
  `node_modules`). Restore with `tar xzf backups/hddbore-<date>.tar.gz`.
- `node_modules` is dev-only (jsdom, selfsigned) — recreate with `npm install`.