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
npm test             # jsdom smoke test (38 checks, runs REAL Leaflet)
```

- Open the URL the server prints. On a phone use the **`https://<lan-ip>:8443`**
  line and accept the self-signed-cert warning once (cert is cached in `.cert/`).
- **The cert follows the LAN** as a proper **CA → leaf chain** (`server.js` via
  node-forge): a local CA (`.cert/ca.pem`, generated once) signs leaf server
  certs that regenerate whenever the addresses change (`.cert/ips.json` tracks
  `{ips, caFp}`) — so **devices trust the CA once** and IP changes never need
  re-trusting. `ca.crt` (= the CA) is served at `/ca.crt`; Settings links it as
  "Trust the certificate" (iPhone: profile + Certificate Trust Settings;
  Android: Settings → Security → CA cert, then force-stop Chrome). The iOS path
  is a **`/trust.mobileconfig`** route (cached plist embedding the CA DER) — a
  bare `.crt` tap doesn't always raise iOS's "Profile Downloaded" sheet, a
  mobileconfig always does. Settings also shows a **diagnostics line**
  (`#st-diag`): secure · standalone · service-worker state · whether
  `beforeinstallprompt` fired · manifest icon count — read it first when a
  device "won't install".
  **Gotchas, both verified empirically:** (1) `selfsigned` only honours SANs via
  `extensions: [{name:'subjectAltName', altNames:[…]}]` with `ip:` keys — a
  top-level `opts.altNames` silently yields a bogus example.org SAN;
  (2) node's TLS `cert: [a, b]` pairs the private key with the **last** entry,
  so the chain is passed root-first: `cert: [caPem, leafPem]`. Check any cert
  with `new crypto.X509Certificate(fs.readFileSync('ca.crt')).subjectAltName`.
- Camera + GPS need a **secure context** (https or localhost) — that's why the
  default server is HTTPS. Over plain `http` on a LAN IP Chrome silently blocks them.
- Empty dashboard → **Load demo data** seeds two realistic bores — **geo-anchored**:
  if the device gives a GPS fix within ~4s the demo bores are translated to sit
  near you (else they fall back to their Sydney positions). Map fit is capped at
  zoom 16 with generous padding so views don't come out over-zoomed.

## Distribution — three tiers

1. **LAN dev** — `npm start` + `https://<lan-ip>:8443`. Camera/GPS/install all
   work; great for development and same-Wi-Fi phones.
2. **Standalone single file** — `npm run build:single` (or `npm run build` for
   icons too) → **`hddbore-standalone.html`** (~371 KB): every CSS/JS/icon
   inlined, manifest as a data-URI. Email it, AirDrop it, USB it, double-tap it
   — **no server, no network** (OCR's Tesseract CDN is the only optional fetch;
   `readLocator` degrades to `null` without it). Settings has an **"App file
   (1 HTML)"** download link. Built by `tools/make-single.js` — **gotcha:** its
   `String.replace` calls must use *function* replacements, because the inlined
   code contains `$`/`$$` (e.g. `HB.$$`) which string replacements would eat.
   Smoke-tested by booting the built file in jsdom ("standalone single-file
   build boots").
3. **Public URL** (share a link / install from anywhere): the repo is plain
   static files — push to GitHub and enable **Pages** (or drop the folder into
   Netlify). `start_url`/`scope` are relative (`"."`) so it works under a
   subpath like `/hddbore/`. From a public https origin the full PWA installs
   (banner + offline SW) and the same URL is the share link; the cert pain and
   the LAN cert story (`.cert/`, `ca.crt`, mobileconfig) only matter for tier 1.
- `node server.js [port] [http|https]` — zero-dependency static server.

---

## File map

```
index.html            app shell (loads vendor/leaflet, tesseract CDN, js/*)
styles.css            all styling (incl. print/PDF report styles)
manifest.webmanifest  PWA manifest (id, standalone, PNG any/maskable icons)
sw.js                 service worker — network-first + tile cache-first, auto-reload on update
icon.svg              app icon (vector source of truth)
icons/                generated PNGs: icon-192, icon-512, icon-maskable-512,
                      apple-touch-icon (180) — regenerate with `node tools/make-icons.js`
tools/make-icons.js   zero-dep PNG rasteriser for the icons (zlib only)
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
  settings: { units:'m'|'ft', contractor, defaultSite, imagery:'satellite'|'topo'|'street',
              theme:null|'light'|'dark' },   // null = follow OS (prefers-color-scheme)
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
  `#report-root`, renders the profile off-screen at 720px **plus a quiet Leaflet
  site map** (`HB.viz.map(host, b, { quiet: true })` — no locate button/hints),
  adds `body.printing`, calls `window.print()` (500ms delay when a map is present
  so tiles render). Print CSS hides the app + shows the report. (No jsPDF —
  keeps it dependency-free and gives a real multi-page PDF with everything.)
- **OCR** = Tesseract.js (CDN, cached by SW). `HB.viz.readLocator(dataURL)` returns
  `{depth, angle, rod, text, nums}` — parses labelled values (`DEPTH`/`ANGLE`/`ROD`)
  with heuristic fallbacks. `runOcrFill` in `bore.js` fills the fields + shows
  tappable number chips to correct.
- **Preliminary rod schedule** (Plan tab) = per-rod field aid from the design curve:
  station, horizontal distance from entry, **target depth**, % of bore, logged ✓.
  Next rod highlighted; live-refreshes with plan edits (`renderRodSchedule`).
  The same targets are **drawn on every depth profile** (`viz.js drawProfile`):
  hollow `rod-prelim` rings at each planned rod's design-curve depth, clickable
  (same `data-rod` → highlight as logged rods), with rod-number labels auto-spaced
  (`lblEvery` ≈ every 46px of plot). Final partial rod included (depth clamps to
  the exit) — ring count always equals `G.progress(bore).plannedRods`. Opt out
  with `opts.showPrelimRods: false`.
- **Utility GPS → station** = `G.horizontalOfLatLng` projects a GPS point onto the
  entry→exit line (great-circle fallback w/o exit GPS); `G.stationFromLatLng` maps
  it to an along-hole station. Auto-applied on utility add, edit-save, and the
  Plan tab's "Measure run from GPS" (re-measures all GPS-pinned utilities).
- **Map** = Leaflet on **Esri World Imagery** (that *is* the SkyView/Maxar satellite
  layer — SkyView has no separate public tile endpoint). Switchable Topo/Street +
  labels overlay. Rod markers colour-coded by depth; per-rod GPS → tracked path.
- **Service worker** = **network-first** for app shell/libs (fresh when online,
  cache when offline) + **cache-first** for map tiles. `updatefound → reload once`
  so asset updates land without a manual hard-reload. Bump `CACHE` when needed.
  Icons are in PRECACHE too.
- **PWA install** = works on every platform: manifest has `id` + standalone +
  PNG 192/512 (any) + 512 maskable + SVG any (Chrome/Edge/Android install banner
  via `beforeinstallprompt`); iPhone/iPad use the PNG `apple-touch-icon` (180,
  full-bleed — iOS ignores SVG icons) + `apple-mobile-web-app-capable` meta
  (Share → Add to Home Screen); macOS Safari docks it via the same manifest.
  Chromium can stay quiet about `beforeinstallprompt` until engaged / a second
  visit, so the **Settings install button is 3-state** (`HB.installState`):
  `prompt` → native `prompt()`; `installed` (display-mode standalone) → toast;
  `manual` → help modal with per-platform steps + **Refresh & re-check**
  (forces `reg.update()` + reload, which unsticks Chrome's installability).
  Init also nudges `getRegistration().update()` on every load. Icons come from
  `tools/make-icons.js` (zero-dep rasteriser — edit the brand geometry there and
  re-run, don't hand-edit PNGs).
- **Theme** = light / dark / auto. `HB.theme` in `app.js`: `resolved()` honours
  `settings.theme` (null = OS `prefers-color-scheme`), `apply()` sets
  `data-theme` on `<html>` + updates the header toggle icon + `theme-color` meta.
  Header ☾/☀ button toggles; Settings has an Auto/Light/Dark select. All colours
  are CSS vars under `:root` / `[data-theme="dark"]` (plus a `--field` var for
  inputs/buttons — don't hardcode `#fff` in components). **The whole dark block
  is wrapped in `@media screen`** so print/PDF is always light without any JS
  theme swap (printBore used to flip + restore the attribute; that stranded the
  app in day mode whenever `afterprint` didn't fire).
- **Profile zoom** = the SVG profile is zoomable: wheel / pinch (1–10×), drag or
  1-finger pan, double-click zoom, and a ↺ reset button (`.p-reset`, bottom-right,
  hidden in print + compact). View state lives on `host._pv` ({s, fx, fy}) so it
  survives re-renders (resize, rod highlight); implemented as a `viewBox` swap in
  `drawProfile` — `toVb()` maps pointer coords through the current viewBox, and
  clicks after a >8px drag are suppressed so pans don't trigger rod highlights.
- **Map fit** = `fitBounds(pad .32, maxZoom 16)` — deliberate: short bores used to
  zoom to 17–18 and look "very zoomed in".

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
4. **Dashboard listener accumulation + stuck delete modal** — `renderDashboard`
   re-binds `HB.on(view, ...)` every render but `#view` persists, so clicks fired
   N times (N = render count) → N stacked `HB.ask` modals, and `closeModal`
   (`HB.$('#modal-root')`) closed the *oldest* one, leaving the visible modal
   stuck until ✕. Fixed with a one-time `view._hbWired` guard + `HB._modalEl`
   tracking the live modal. Watch for the same pattern if you add delegated
   listeners to any element that outlives a render.
5. **Page stretched wider than the device ("had to zoom out to fit")** — grid
   items default to `min-width: auto` (= content min-width), so the wide
   `.rod-table` (min-width 640px) inside a `.tab-grid`/`.log-layout` panel
   stretched the whole page past the phone width. Fixed with
   `.tab-grid > *, .log-layout > * { min-width: 0 }` (tables scroll inside
   `.table-wrap` instead) + `#rod-schedule .rod-table { min-width: 0 }`.
   **Convention:** any grid/flex child that can contain a wide table needs
   `min-width: 0`. Also: the map now **re-fits on window resize/rotation**
   (debounced `invalidateSize` + `mapFollow` in `viz.js`) so it always follows
   the device.

---

## Testing

`test/smoke.js` boots the real app in **jsdom** with **real Leaflet** (vendored) —
it forces `L.Browser.svg = true` because jsdom lacks SVG/Canvas, so the vector
renderer actually runs and map errors surface. Tesseract + geolocation + canvas are
stubbed (note: the geolocation stub must provide `coords.longitude`, not `lng`).
It seeds demo data, renders **every tab**, and asserts the maths (per-rod %,
utility crossing, rod bend, rod navigation, PDF report + site map, rod schedule,
utility GPS auto-station, delete-bore modal, OCR, CSV, inches). **Run `npm test`
after any change** — it's the safety net. A VirtualConsole filters jsdom's
"Not implemented: navigation" warning (harmless blob: download anchors).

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
- Multi-bore dashboard analytics (totals by site/customer), or shareable read-only link.
- PWA screenshots for the richer Android/desktop install UI (optional, not started).

---

## Backup

- **Git repo** initialised in this folder (history lives in `.git`).
- **Portable snapshot:** `backups/hddbore-<date>.tar.gz` (everything except
  `node_modules`). Restore with `tar xzf backups/hddbore-<date>.tar.gz`.
- `node_modules` is dev-only (jsdom, selfsigned) — recreate with `npm install`.