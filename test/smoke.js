/* Headless smoke test: boots the real app in jsdom, exercises every view
   and tab, and fails on any thrown error.  Run: npm test */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
let failures = 0;
const queue = [];
function ok(name, fn) { queue.push([name, fn]); }

// (Leaflet is loaded for real below — no stub needed)

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const dom = new JSDOM(html, {
  runScripts: 'outside-only',
  pretendToBeVisual: true,
  url: 'http://localhost:8091/'
});
const w = dom.window;

// --- real Leaflet (vendored); force SVG so jsdom can run the renderer ---
w.eval(fs.readFileSync(path.join(ROOT, 'vendor/leaflet.js'), 'utf8'));
w.L.Browser.svg = true;
w.L.Browser.canvas = false;

// --- stubs ---
w.Tesseract = {
  createWorker: () => Promise.resolve({
    recognize: () => Promise.resolve({ data: { text: 'DEPTH 12.34 m   ANGLE 6.2' } })
  })
};
Object.defineProperty(w.navigator, 'geolocation', {
  configurable: true,
  value: { getCurrentPosition: (cb) => cb({ coords: { latitude: -33.97, lng: 151.17, accuracy: 4 } }) }
});
w.URL.createObjectURL = () => 'blob:stub';
w.URL.revokeObjectURL = () => {};
w.HTMLElement.prototype.scrollIntoView = function () {};

// --- load the app ---
['js/geom.js', 'js/app.js', 'js/bore.js', 'js/viz.js'].forEach((f) => {
  w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
});

const HB = w.HB;
const G = HB.geom;

console.log('HDD Bore smoke test\n');

ok('namespace + geometry loaded', () => {
  if (!HB || !G) throw new Error('HB/geom missing');
  if (typeof G.alongHoleLength !== 'function') throw new Error('geom incomplete');
});

ok('store + seed demo', () => {
  HB.store.load();
  HB.seedDemo();
  bore = HB.store.bores()[0];
  if (HB.store.bores().length < 2) throw new Error('expected demo bores');
});

ok('dashboard renders', () => {
  HB.renderDashboard();
  const v = w.document.querySelector('#view');
  if (!v || !v.querySelector('.bore-card')) throw new Error('no bore cards');
  if (!v.querySelector('.stats-strip')) throw new Error('no stats');
});

let bore;

['plan', 'log', 'reaming', 'mud', 'utilities', 'map', 'photos'].forEach((tab) => {
  ok('bore tab: ' + tab, () => {
    HB.renderBore(bore, { tab });
    const body = w.document.querySelector('#tab-body');
    if (!body || !body.innerHTML.trim()) throw new Error('empty tab body');
  });
});

ok('plan profile draws design + drilled curves', () => {
  HB.renderBore(bore, { tab: 'plan' });
  const svg = w.document.querySelector('#plan-profile svg');
  if (!svg) throw new Error('no profile svg');
  if (!svg.innerHTML.includes('class="planned"')) throw new Error('no planned curve');
  if (!svg.innerHTML.includes('class="actual"')) throw new Error('no drilled path');
});

ok('rod log computes per-rod percentages', () => {
  const rows = G.computeRods(bore);
  const logged = rows.filter((r) => r.logged);
  if (!logged.length) throw new Error('no logged rods');
  const r = logged[0];
  if (typeof r.borePct !== 'number' || r.borePct <= 0) throw new Error('borePct bad');
  if (typeof r.depthPct !== 'number') throw new Error('depthPct bad');
  if (r.variance == null) throw new Error('variance missing');
});

ok('utility cover + clearance calculated', () => {
  if (!bore.utilities.length) throw new Error('no utilities in demo');
  const c = G.utilityCover(bore, bore.utilities[0]);
  if (typeof c.cover !== 'number' || typeof c.clearance !== 'number') throw new Error('cover calc bad');
});

ok('utilities carry GPS (demo)', () => {
  const withGps = bore.utilities.filter((u) => u.gps);
  if (!withGps.length) throw new Error('no utility GPS in demo');
  if (typeof withGps[0].gps.lat !== 'number' || typeof withGps[0].gps.lng !== 'number') throw new Error('bad gps');
});

ok('progress summary sane', () => {
  const p = G.progress(bore);
  if (!(p.pct >= 0 && p.pct <= 100)) throw new Error('pct out of range: ' + p.pct);
  if (p.alongHole <= 0) throw new Error('alongHole <= 0');
});

ok('log a rod end-to-end', () => {
  HB.renderBore(bore, { tab: 'log' });
  const before = bore.rods.length;
  const btn = w.document.querySelector('[data-addrod-at-plan]');
  if (!btn) throw new Error('quick-add button missing');
  btn.click();
  if (bore.rods.length !== before + 1) throw new Error('rod not added');
});

ok('auto-plan generates reaming stages', () => {
  HB.renderBore(bore, { tab: 'reaming' });
  const btn = w.document.querySelector('#rs-auto');
  if (!btn) throw new Error('auto-plan button missing');
  btn.click();
  if (!bore.reaming || bore.reaming.length < 3) throw new Error('stages not generated');
  const types = bore.reaming.map((s) => s.type);
  if (!types.includes('pilot') || !types.includes('final')) throw new Error('missing pilot/final');
});

ok('add a mud entry', () => {
  HB.renderBore(bore, { tab: 'mud' });
  const before = bore.mud.length;
  w.document.querySelector('#md-vol').value = '2.5';
  w.document.querySelector('#md-add').click();
  if (bore.mud.length !== before + 1) throw new Error('mud entry not added');
});

ok('CSV export builds without throwing', () => { HB.exportCSV(bore); });

ok('OCR reads depth + angle from the photo', () => {
  return HB.viz.readLocator('data:image/jpeg;base64,x').then((r) => {
    if (!r) throw new Error('no OCR result');
    if (r.depth !== 12.34) throw new Error('depth wrong: ' + r.depth);
    if (r.angle !== 6.2) throw new Error('angle wrong: ' + r.angle);
    if (!Array.isArray(r.nums) || !r.nums.length) throw new Error('no candidate numbers');
  });
});

ok('map builds overlays for a GPS bore', () => {
  HB.renderBore(bore, { tab: 'map' });
  const host = w.document.querySelector('#map-host');
  if (!host) throw new Error('no map host');
  if (!host._overlays || !host._overlays.length) throw new Error('no overlays drawn');
});

ok('second bore + ft units path', () => {
  const b2 = HB.store.bores()[1];
  b2.units = 'ft';
  HB.renderBore(b2, { tab: 'plan' });
  if (!w.document.querySelector('#plan-profile svg')) throw new Error('no profile in ft (plan)');
  HB.renderBore(b2, { tab: 'log' });
  if (!w.document.querySelector('#log-profile svg')) throw new Error('no profile in ft (log)');
});

ok('max rod bend flags over-bend rods', () => {
  const b = HB.store.getBore(bore.id);
  b.plan.maxRodBend = 0;                        // off
  if (!G.computeRods(b).every((r) => r.bendOk === true)) throw new Error('bend should be off at 0');
  b.plan.maxRodBend = 0.05;                     // very tight
  const over = G.computeRods(b).filter((r) => r.bendOk === false);
  if (!over.length) throw new Error('expected rods over a 0.05% bend limit');
  if (over[0].bendPct == null) throw new Error('bendPct missing');
  b.plan.maxRodBend = 4;                        // restore demo value
});

ok('utility crossing auto-calculates the bore depth', () => {
  const b = HB.store.getBore(bore.id);
  const ut = b.utilities[0];
  ut.crossing = 'under'; ut.cover = 1.5; ut.depth = 5;
  let c = G.utilityCover(b, ut);
  if (Math.abs(c.requiredBoreDepth - (ut.depth + ut.cover)) > 1e-6) throw new Error('under reqD wrong: ' + c.requiredBoreDepth);
  ut.crossing = 'over'; ut.cover = 1.0;
  c = G.utilityCover(b, ut);
  if (Math.abs(c.requiredBoreDepth - (ut.depth - ut.cover)) > 1e-6) throw new Error('over reqD wrong: ' + c.requiredBoreDepth);
});

ok('rod navigation switches between rods', () => {
  HB.renderBore(bore, { tab: 'log' });
  const d = w.document;
  const readN = () => parseInt(d.querySelector('.rod-nav-pos b').textContent, 10);
  const startN = readN();
  d.querySelector('[data-rod-prev]').click();
  if (readN() !== startN - 1) throw new Error('prev failed: ' + startN + ' -> ' + readN());
  d.querySelector('[data-rod-next]').click();   // re-queried fresh element
  if (readN() !== startN) throw new Error('next failed: -> ' + readN());
});

ok('PDF report renders every section', () => {
  HB.printBore(bore);
  const root = w.document.querySelector('#report-root');
  if (!root) throw new Error('no #report-root');
  const html = root.innerHTML;
  ['Bore plan', 'Rod log', 'Utilities', 'Reaming', 'Mud'].forEach((s) => {
    if (html.indexOf(s) < 0) throw new Error('report missing section: ' + s);
  });
  if (!root.querySelector('#report-profile svg')) throw new Error('report has no profile');
  if (html.indexOf('inches') < 0) throw new Error('report should note inch diameters');
});

ok('demo diameters are in inches + utilities have crossing', () => {
  const b = HB.store.getBore(bore.id);
  if (!(b.plan.pipeDiameter > 3)) throw new Error('pipe diameter should be inches, got ' + b.plan.pipeDiameter);
  const u = b.utilities[0];
  if (!(u.diameter > 3)) throw new Error('utility diameter should be inches');
  if (typeof u.crossing !== 'string') throw new Error('utility missing crossing');
});

(async function run() {
  for (const [name, fn] of queue) {
    try { await fn(); console.log('  \u2713 ' + name); }
    catch (e) {
      failures++;
      console.log('  \u2717 ' + name + '\n      ' +
        (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n      ') : e));
    }
  }
  console.log(failures ? '\nFAILED: ' + failures + ' step(s)' : '\nAll smoke tests passed \u2713');
  process.exit(failures ? 1 : 0);
})();