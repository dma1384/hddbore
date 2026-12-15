/* ============================================================
   HDD Bore — single-file build.
   Inlines CSS + all JS + icons into ONE portable HTML file:
   email it, AirDrop it, put it on a USB stick, open it from
   disk — no server, no network (except optional OCR CDN).
   Run: node tools/make-single.js   →  hddbore-standalone.html
   ============================================================ */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const readB64 = (p) => fs.readFileSync(path.join(ROOT, p)).toString('base64');

// NB: use function replacements everywhere — a string replacement would
// interpret $&, $', $$ etc. inside the inlined code and corrupt it.
let html = read('index.html');

// ---- styles: leaflet.css + styles.css -> one <style> ----
const css = read('vendor/leaflet.css') + '\n' + read('styles.css');
html = html.replace(
  /<link rel="stylesheet" href="vendor\/leaflet\.css">\s*<link rel="stylesheet" href="styles\.css">/,
  function () { return '<style>\n' + css + '\n</style>'; }
);

// ---- icons: manifest as data-URI, apple-touch-icon as data-URI ----
const icon192 = 'data:image/png;base64,' + readB64('icons/icon-192.png');
const icon512 = 'data:image/png;base64,' + readB64('icons/icon-512.png');
const iconMask = 'data:image/png;base64,' + readB64('icons/icon-maskable-512.png');
const iconApple = 'data:image/png;base64,' + readB64('icons/apple-touch-icon.png');
const manifest = {
  name: 'HDD Bore — bore logging & planning',
  short_name: 'HDD Bore',
  description: 'Log horizontal directional drilling bores from the locator display, plan bore paths, track utilities and see every bore on a satellite map.',
  start_url: '.',
  scope: '.',
  display: 'standalone',
  orientation: 'any',
  theme_color: '#0f2a43',
  background_color: '#eef2f6',
  icons: [
    { src: icon192, sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: icon512, sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: iconMask, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    { src: iconApple, sizes: '180x180', type: 'image/png', purpose: 'any' }
  ]
};
html = html.replace(
  /<link rel="manifest" href="manifest\.webmanifest">/,
  function () { return '<link rel="manifest" href=\'data:application/manifest+json,' + encodeURIComponent(JSON.stringify(manifest)) + '\'>' }
);
html = html.replace(
  /<link rel="apple-touch-icon" href="icons\/apple-touch-icon\.png">/,
  '<link rel="apple-touch-icon" href="' + iconApple + '">'
);
html = html.replace(
  /<link rel="icon" type="image\/png" sizes="192x192" href="icons\/icon-192\.png">/,
  '<link rel="icon" type="image\/png" sizes="192x192" href="' + icon192 + '">'
);

// ---- scripts: inline everything except the Tesseract CDN ----
const inline = {
  'vendor/leaflet.js': read('vendor/leaflet.js'),
  'js/geom.js': read('js/geom.js'),
  'js/app.js': read('js/app.js'),
  'js/bore.js': read('js/bore.js'),
  'js/viz.js': read('js/viz.js')
};
let missing = [];
Object.keys(inline).forEach((src) => {
  const tag = new RegExp('<script src="' + src.replace(/\./g, '\\.') + '" defer></script>');
  if (tag.test(html)) html = html.replace(tag, function () { return '<script>\n' + inline[src] + '\n</script>'; });
  else missing.push(src);
});
if (missing.length) {
  console.error('MISSING script tags for: ' + missing.join(', '));
  process.exit(1);
}

const OUT = path.join(ROOT, 'hddbore-standalone.html');
fs.writeFileSync(OUT, html);
console.log('wrote hddbore-standalone.html (' + (html.length / 1024).toFixed(0) + ' KB)');