# HDD Bore

A field-ready web app for **horizontal directional drilling (HDD)** — log bores
straight off the locator display, plan bore paths, track utility crossings and
see every bore on a satellite (SkyView / Esri imagery) map.

Everything runs in the browser and saves to `localStorage`, so it works offline
on a tablet at the site. No account, no server required.

---

## Run it

```bash
npm start          # → https://localhost:8443  (camera + GPS work)
npm run start:http # → http://localhost:8080   (no camera/GPS on phones)
# or any static server, e.g.
npx serve .
```

Then open the URL it prints. On a phone, open the **`https://<lan-ip>:8443`**
line and accept the certificate warning once.

> Camera and GPS need a *secure context* — `https` or `localhost`. Over plain
> `http` on a LAN IP, Chrome blocks them, which is why the default is HTTPS.

**Try it instantly:** on the empty dashboard click **Load demo data** — it seeds
two real-world bores (a river crossing mid-drive and a completed highway casing)
with rods, utilities and GPS already in place.

```bash
npm test           # headless smoke test (jsdom) — exercises every tab
```

---

## What it does

### 📷 Log a bore from the locator display
- **Rod Log** tab: a big *depth* field, an optional inclination field, a note,
  and a **📷 Photo of locator** button.
- Snap (or upload) a photo of the locator screen — the app runs OCR
  (Tesseract.js) and **reads the depth *and* angle off the display for you**,
  filling the fields automatically (with tappable number chips if it misreads).
- **◀ Prev / Next ▶** (or the ← → arrow keys) step between rods without leaving
  the panel; clicking a row in the table loads it too.
- **📍 Pin GPS at rod** stamps the rod's position so the map shows the *actual*
  tracked path, not just the straight line.
- **⚡ +1 rod at planned depth** for fast logging when you're chasing the design.
- Edit or delete any rod; every photo is kept and shown in the **Photos** tab.

### 📊 Per-rod percentages (the boring-but-important maths)
For every logged rod the app computes and shows:

| Column | Meaning |
|---|---|
| **Station** | distance along the hole (`rod # × rod length`) |
| **Planned** | design depth at that station (S-curve) |
| **Depth** | what the locator actually read |
| **Var** | logged − planned (colour-coded green/amber/red) |
| **Incl.** | inclination of that rod vs the previous one |
| **Bend %** | how hard that rod bends — flagged ⚠ if over your **max rod bend** |
| **Bore %** | bore completion at that rod — `station ÷ total hole length` |
| **Depth %** | how far down you are vs the target exit depth |

Plus a live header bar: **X% complete · rods logged · metres drilled · metres to go**.

### 📐 Bore plan
- Entry/exit **cover depths**, optional **entry/exit angles**, rod length, run
  length, **pipe & reamer diameter (in inches)** and a **max rod bend %** that
  flags over-bent rods in the log.
- The design profile is a smooth HDD **S-curve** (Hermite, clamped so it never
  overshoots). Leave angles at 0 for a clean curve; the app also reports the
  **true along-hole length** (longer than the horizontal run) and **max depth**.
- **Use my location** grabs entry/exit GPS; **Measure run from GPS** fills the
  run length from the two points.

### 🔧 Utilities
- Add the pipes/cables the bore crosses (water, sewer, storm, gas, power,
  telecom) with their **station**, **depth** and **diameter (inches)**.
- Choose whether the bore passes **under** or **over** the utility and set the
  **cover** between them — the app then auto-calculates the **bore depth needed**
  at that station, the **clearance**, and flags `OK / Low cover / Clash / Wrong side`.
- Pin a **GPS** per utility to place it at its real-world located position.
- Utilities are drawn on the profile and on the map.

### 🗺️ Map (SkyView / Esri satellite imagery)
- Leaflet map on **Esri World Imagery** (the SkyView/Maxar satellite layer),
  with switchable **Topo / Street** bases and a **labels** overlay.
- Draws the **bore path** from entry to exit, with **rod markers colour-coded by
  depth** (blue → red) and tooltips showing rod, station, depth and % of bore.
  If you pinned per-rod GPS, it follows the *real* tracked path instead.
- Entry (green) / exit (red) markers, utility markers, and a **⌖ my location**
  button. Auto-fits to the bore.

### 📈 Profile
- Interactive depth-section SVG: ground surface, design curve (dashed) vs
  **drilled path** (solid), rod markers, utility drops, entry/exit.
- Hover/tap for a live station + depth readout; click a rod to jump to it.
- Redraws crisply on resize; print-friendly.

### 🖨️ PDF / print
- The **🖨️** button in the bore header builds a complete report — title block,
  plan summary, the profile, the full rod log, utilities (crossing + clearance),
  reaming, mud log, locator photos and notes — then opens the print dialog.
  **Save as PDF** and you've got the whole job record.

### 💾 Data
- Auto-saved to `localStorage` (works offline; installable as a PWA).
- **Export / import backup** (JSON), **Export CSV** per bore (rod log + utilities
  + reaming + mud), and the **PDF** report above.
- Metres **or** feet for lengths (global default + per-bore override);
  **diameters are always in inches**.

---

## File map

```
index.html            app shell
styles.css            all styling
manifest.webmanifest  PWA manifest
sw.js                 service worker (offline cache)
icon.svg              app icon
server.js             zero-dependency dev server   (npm start)
js/geom.js            pure calculation core — S-curve, arc length,
                      per-rod %, utility cover, GPS helpers
js/app.js             store, router, dashboard, settings, import/export, demo
js/bore.js            bore header + tabs: plan, rod log, utilities, photos
js/viz.js             SVG profile, Leaflet map, camera + OCR, lightbox
test/smoke.js         jsdom smoke test              (npm test)
```

`js/geom.js` is DOM-free and unit-testable — it's the brain (curve geometry,
rod percentages, cover/clearance maths). The rest is presentation.

---

## Conventions

- **Depth** = below ground surface, positive down.
- **Angle** = degrees, positive = drilling *downward* (so an exit angle is
  usually negative — the bore angles back up to daylight).
- **Station** = distance *along the hole* from the entry point
  (rod *n* ends at `n × rod length`).

---

## Notes & limits

- Photos are downscaled to ~1100 px JPEG before storage to keep `localStorage`
  small; very many photos may hit the ~5 MB quota — the app warns you and you can
  export a JSON backup.
- OCR quality depends on the locator display (brightness/contrast). It suggests a
  depth; you always confirm it.
- The map needs internet for tiles (cached once viewed). The rest works offline.