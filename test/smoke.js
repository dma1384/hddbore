/* Headless smoke test: boots the real app in jsdom, exercises every view
   and tab, and fails on any thrown error.  Run: npm test */
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.join(__dirname, '..');
let failures = 0;
const queue = [];
function ok(name, fn) { queue.push([name, fn]); }

// jsdom can't navigate to the blob: URLs the CSV/JSON download anchors use —
// that "Not implemented: navigation" warning is noise, so filter just that.
const vc = new VirtualConsole();
vc.sendTo(console, { omitJSDOMErrors: true });
vc.on('jsdomError', (e) => {
  // harmless jsdom gaps: blob: download anchors + window.print (real PDF path)
  if (/Not implemented: (navigation|window\.print)/.test(e.message)) return;
  console.error(e);
});

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const dom = new JSDOM(html, {
  runScripts: 'outside-only',
  pretendToBeVisual: true,
  url: 'http://localhost:8091/',
  virtualConsole: vc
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
  value: { getCurrentPosition: (cb) => cb({ coords: { latitude: -33.97, longitude: 151.17, lng: 151.17, accuracy: 4 } }) }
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

ok('preliminary rod marks drawn on the design profile', () => {
  HB.renderBore(bore, { tab: 'plan' });
  const svg = w.document.querySelector('#plan-profile svg');
  const rings = svg.querySelectorAll('.rod-prelim');
  const planned = G.progress(bore).plannedRods;
  if (rings.length !== planned) throw new Error('prelim rings ' + rings.length + ' != planned rods ' + planned);
  if (!svg.querySelector('.prelim-lbl')) throw new Error('no rod-number labels on the profile');
  // first ring must carry rod 1's target depth in its tooltip
  const first = G.computeRods(bore)[0];
  const title = rings[0].querySelector('title');
  if (!title || title.textContent.indexOf(HB.fmt.len(first.planned, bore.units, 2)) < 0) {
    throw new Error('ring tooltip missing target depth');
  }
});

ok('profile is zoomable with a reset button', () => {
  HB.renderBore(bore, { tab: 'plan' });
  const host = w.document.querySelector('#plan-profile');
  const svg = host.querySelector('svg');
  const btn = host.querySelector('.p-reset');
  if (!btn) throw new Error('no reset button on the profile');
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 760, height: 340, right: 760, bottom: 340 });
  const vb0 = svg.getAttribute('viewBox');
  svg.dispatchEvent(new w.WheelEvent('wheel', { clientX: 380, clientY: 170, deltaY: -120, bubbles: true, cancelable: true }));
  const vb1 = svg.getAttribute('viewBox');
  if (vb1 === vb0) throw new Error('wheel did not zoom the profile');
  if (!btn.classList.contains('on')) throw new Error('reset button not marked active while zoomed');
  btn.click();
  if (svg.getAttribute('viewBox') !== vb0) throw new Error('reset did not restore the original view');
  if (btn.classList.contains('on')) throw new Error('reset button still active after reset');
});

ok('PDF export keeps the app theme', () => {
  w.document.documentElement.setAttribute('data-theme', 'dark');
  HB.printBore(bore);
  if (w.document.documentElement.getAttribute('data-theme') !== 'dark') throw new Error('printBore changed the app theme');
  w.document.documentElement.setAttribute('data-theme', 'light');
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

ok('OCR reads Echo 505X feet/inches + % pitch, and refuses non-locator photos', () => {
  const p = HB.viz._parseLocator;
  // DCI Echo 505X screen shape (see field photo): target / distance / sonde
  // depth in ft-in plus pitch as % grade, temperature + signal digits as decoys
  const r = p('9\' 0"  29\' 1"  9\' 9"  77\u00B0F  -2.6%  68  926');
  if (!r) throw new Error('Echo-style screen rejected');
  if (r.depth !== 9.75) throw new Error('sonde depth should be the LAST ft-in value, got ' + r.depth);
  if (r.angle == null || Math.abs(r.angle - -1.49) > 0.02) throw new Error('-2.6% pitch should read \u2248 -1.49\u00B0, got ' + r.angle);
  if (r.nums.indexOf(9.75) < 0 || r.nums.indexOf(29.08) < 0) throw new Error('ft-in candidates missing from chips');
  // non-locator content must yield NOTHING (the face-photo complaint)
  if (p('the 23 quick 45.5 brown fox 12') !== null) throw new Error('plain text without a locator signal was accepted');
  if (p('88 12.4 30.9 5') !== null) throw new Error('bare numbers must not guess a depth');
  if (p('DEPTH 12.34 m ANGLE 6.2', 10) !== null) throw new Error('low OCR confidence must be rejected');
  if (p('') !== null) throw new Error('empty text must yield null');
});

ok('Crossings tab lists utility AND creek/feature crossings', () => {
  HB.renderBore(bore, { tab: 'utilities' });
  const d = w.document;
  if (!d.querySelector('#tab-body #ut-list')) throw new Error('utility crossings missing');
  if (!d.querySelector('#tab-body #tg-list2')) throw new Error('creek/feature crossings missing from the Crossings tab');
  const tgName = ((bore.plan.targets || [])[0] || {}).name;
  if (tgName && !d.querySelector('#tg-list2').textContent.includes(tgName)) throw new Error('feature crossing name not shown');
  const btn = d.querySelector('#tg-list2 [data-tg-del]');
  const before = (bore.plan.targets || []).length;
  if (btn && before) {
    btn.click();
    if (bore.plan.targets.length !== before - 1) throw new Error('feature delete on the Crossings tab did nothing');
    HB.renderBore(bore, { tab: 'plan' });   // restore dropdown guard state below
    HB.renderBore(bore, { tab: 'utilities' });
  }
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
  b.plan.maxRodBend = 8;                        // restore demo value
  // rod 1 follows the rig (exempt); the bend limit catches a kink from rod 2 on
  const rl = G.rodLength(b);
  const aim = 4 * Math.PI / 180;
  const kb = {
    units: 'm',
    plan: { rodLength: rl, horizontalLength: 60, entryDepth: 2, exitDepth: 4, entryAngle: 4, exitAngle: -4, maxRodBend: 5 },
    rods: [
      { n: 1, depth: +(2 + rl * Math.tan(aim)).toFixed(4) },           // on the rig line
      { n: 2, depth: +(2 + rl * Math.tan(aim) + rl * 0.4).toFixed(4) } // sudden 40% grade
    ]
  };
  const krows = G.computeRods(kb);
  if (krows[0].bendOk !== true) throw new Error('rod 1 follows the rig — never flagged');
  if (krows[1].bendOk !== false) throw new Error('rod 2 kink must be flagged');
  if (!(krows[1].bendPct > 30)) throw new Error('bendPct should be the angle change: ' + krows[1].bendPct);
});

ok('entry-angle feasibility maths', () => {
  const b = HB.store.getBore(bore.id);
  const sp = G.startPlan(b);
  const d0 = G.num(b.plan.entryDepth, 0), d1 = G.num(b.plan.exitDepth, 0);
  const L = G.num(b.plan.horizontalLength, 0);
  const wantG = ((d1 - d0) / L) * 100;                 // average grade to the exit
  // recommendation = average grade, floored at the 8° pit-string minimum
  const wantRecA = Math.max(Math.atan(wantG / 100) / G.DEG, d0 > 0.001 ? 8 : Math.atan(wantG / 100) / G.DEG);
  if (!sp.feasible) throw new Error('demo bore should be feasible: ' + JSON.stringify(sp));
  if (Math.abs(sp.recAngle - wantRecA) > 1e-9) throw new Error('rec angle ' + sp.recAngle + ' != ' + wantRecA);
  if (Math.abs(sp.recGrade - Math.tan(wantRecA * G.DEG) * 100) > 1e-6) throw new Error('rec grade mismatch: ' + sp.recGrade);
  // the bend cap is a CHANGE RATE on the rods — a steep entry is allowed,
  // it just takes more rods to straighten out
  b.plan.entryAngle = 45;
  if (G.startPlan(b).userOk !== true) throw new Error('45° entry should be steerable (more rods to straighten)');
  b.plan.entryAngle = +sp.recAngle.toFixed(2);  // the recommended aim must land
  if (G.startPlan(b).userOk !== true) throw new Error('recommended aim should be feasible');
  b.plan.entryAngle = 0;
  const keep = b.plan.maxRodBend;
  b.plan.maxRodBend = 0.5;                      // gentle change rate — still reaches a dropping exit
  if (G.startPlan(b).feasible !== true) throw new Error('tiny change-rate cap should still be feasible');
  b.plan.maxRodBend = keep;
  // ...but a steep entry in a SHORT hole can't straighten in time
  const shortB = { units: 'ft', plan: { rodLength: 3, horizontalLength: 6, entryDepth: 1, exitDepth: 1, entryAngle: 45, exitAngle: -45, maxRodBend: 10 } };
  if (G.startPlan(shortB).userOk !== false) throw new Error('45° entry in a 2-rod hole cannot climb back');
});

ok('utility crossing auto-calculates the bore depth', () => {
  const b = HB.store.getBore(bore.id);
  const ut = b.utilities[0];
  ut.crossing = 'under'; ut.cover = 1.5; ut.depth = 60;   // 60 in, stored in inches
  const U = G.inchTo(b.units, ut.depth);
  let c = G.utilityCover(b, ut);
  if (Math.abs(c.requiredBoreDepth - (U + ut.cover)) > 1e-6) throw new Error('under reqD wrong: ' + c.requiredBoreDepth);
  ut.crossing = 'over'; ut.cover = 1.0;
  c = G.utilityCover(b, ut);
  if (Math.abs(c.requiredBoreDepth - (U - ut.cover)) > 1e-6) throw new Error('over reqD wrong: ' + c.requiredBoreDepth);
});

ok('utility proximity radius alerts', () => {
  const b = HB.store.getBore(bore.id);
  const ut = b.utilities[0];
  const ll = G.stationToLatLng(b, ut.station);
  ut.gps = ll;
  ut.radius = 0;
  if (G.utilityProximity(b, ut).hit !== false) throw new Error('radius 0 should never hit');
  ut.radius = 50;                       // on-line: separation is just the depth gap
  if (!G.utilityProximity(b, ut).hit) throw new Error('on-line utility inside 50 should hit');
  // ~1.1 km perpendicular to the entry→exit line (same equirectangular space)
  const e0 = b.plan.entryGPS, x0 = b.plan.exitGPS;
  const k0 = Math.cos(e0.lat * Math.PI / 180);
  const exv = x0.lat - e0.lat, eyv = (x0.lng - e0.lng) * k0;
  const len0 = Math.hypot(exv, eyv) || 1;
  ut.gps = { lat: ll.lat + (-eyv / len0) * 0.01, lng: ll.lng + (exv / len0) * 0.01 / k0 };
  if (G.utilityProximity(b, ut).hit) throw new Error('1 km lateral should not hit a 50 radius');
  ut.radius = 0; ut.gps = ll;
});

ok('control points flag crossings + deepest rod', () => {
  const b = HB.store.getBore(bore.id);
  const cp = G.controlPoints(b);
  if (!(cp.maxDepthRod >= 1)) throw new Error('maxDepthRod bad');
  if (!cp.crossRods.length) throw new Error('demo utility should cross a rod');
});

ok('prelim shows rig row + pitch column + straight rod-1 penetration', () => {
  const b = HB.store.getBore(bore.id);
  HB.renderBore(b, { tab: 'plan' });
  const tbl = w.document.querySelector('#rod-schedule table');
  if (!tbl) throw new Error('no schedule table');
  if (tbl.querySelector('thead').textContent.indexOf('Pitch') < 0) throw new Error('no pitch column');
  if (!tbl.querySelector('.row-rig')) throw new Error('no rig reference row');
  // rod 1 must penetrate a STRAIGHT ramp at the effective entry angle —
  // RIG DATUM: it starts at the rig and travels rodLength along the string
  // angle (regression: the old half-scale Hermite tangent, then the clamp
  // that flattened symmetric bores)
  b.plan.entryAngle = 5;
  const effPen = G.effAngles(b.plan).a0;    // the pit lifts a 5° aim to the 8° minimum
  if (Math.abs(effPen - 8) > 1e-9) throw new Error('pit minimum should lift a 5° aim to 8°, got ' + effPen);
  const r1 = G.computeRods(b)[0];
  const straight = Math.sin(effPen * Math.PI / 180) * G.rodLength(b);
  const pen = r1.planned;                    // depth below ground at rod 1's end (rig at 0)
  if (!(pen > straight * 0.95)) throw new Error('rod-1 penetration ' + pen + ' too short vs straight ' + straight);
  b.plan.entryAngle = 0;
});

ok('assisted plan wizard creates a filled bore', () => {
  const before = HB.store.bores().length;
  HB.renderDashboard();
  w.document.querySelector('#btn-assist').click();   // the real button, not the function
  const doc = w.document;
  const modal = doc.querySelector('#modal-root .modal, #modal-root > *');
  if (!modal) throw new Error('assist modal did not open');
  const next = () => { doc.querySelector('[data-asnext]').click(); };
  if (!doc.querySelector('#as-elat')) {
    const ab = doc.querySelector('#as-body');
    throw new Error('no step-1 inputs; as-body=' + (ab ? ab.innerHTML.slice(0, 200) : '(missing)') + '; modals=' + doc.querySelectorAll('#modal-root').length);
  }
  // step 1: entry coords + pit
  doc.querySelector('#as-elat').value = '-33.86';
  doc.querySelector('#as-elng').value = '151.2';
  doc.querySelector('#as-epit').value = '3';
  next();
  // step 2: exit coords + pit
  doc.querySelector('#as-xlat').value = '-33.865';
  doc.querySelector('#as-xlng').value = '151.203';
  doc.querySelector('#as-xpit').value = '8';
  next();
  // step 3: leave angle blank (auto), rod length
  doc.querySelector('#as-rodlen').value = '10';
  next();
  // step 4: sizes, run left to GPS
  next();
  // step 5: add one utility with GPS — station must auto-fill
  doc.querySelector('#as-u-name').value = 'DN90 gas';
  doc.querySelector('#as-u-depth').value = '36';
  doc.querySelector('[data-asugps]').click();
  if (!(parseFloat(doc.querySelector('#as-u-st').value) > 0)) throw new Error('wizard utility GPS did not fill station');
  doc.querySelector('[data-asuadd]').click();
  next();
  // step 6: review + create
  const review = doc.querySelector('#as-body').textContent;
  if (review.indexOf('Run (horiz)') < 0) throw new Error('review summary missing');
  doc.querySelector('[data-ascreate]').click();
  const after = HB.store.bores();
  if (after.length !== before + 1) throw new Error('bore not created');
  const b = after.find(function (x) { return x.name === 'Assisted bore'; });
  if (!b) throw new Error('created bore not found in store');
  if (!b.plan.entryGPS || !b.plan.exitGPS) throw new Error('GPS not carried through wizard');
  if (!(b.plan.horizontalLength > 0)) throw new Error('run not derived from GPS');
  if (b.plan.entryDepth !== 3 || b.plan.exitDepth !== 8) throw new Error('pit depths lost between steps');
  if (b.plan.entryAngle !== null || b.plan.exitAngle !== null) throw new Error('blank angle should stay recommendation-following');
  if (b.plan.reamerDiameter !== null) throw new Error('blank reamer should stay recommendation-following');
  if (b.plan.rodLength !== 10) throw new Error('rod length lost between steps');
  if (b.utilities.length !== 1 || !(b.utilities[0].station > 0)) throw new Error('wizard utility not carried through');
  if (b.utilities[0].depth !== 36) throw new Error('wizard utility depth not inches');
});

ok('assisted plan: typed run length survives to the created bore plan', async () => {
  await new Promise((r) => setTimeout(r, 250));   // let the previous test's modal finish fading (one #modal-root!)
  const prevIds = HB.store.bores().map(function (x) { return x.id; });
  HB.renderDashboard();
  w.document.querySelector('#btn-assist').click();
  const doc = w.document;
  const next = () => { doc.querySelector('[data-asnext]').click(); };
  // steps 1-3: no GPS, defaults (pit depths stay 0 → no pit-reachability interference)
  next(); next(); next();
  // step 4: TYPE a run length — must survive the step re-renders to create()
  doc.querySelector('#as-run').value = '77';
  next();
  next(); // step 5: no utilities
  const review = doc.querySelector('#as-body').textContent;
  if (review.indexOf('77') < 0) throw new Error('review summary shows the GPS/zero fallback, not the typed run');
  doc.querySelector('[data-ascreate]').click();
  const nb = HB.store.bores().filter(function (x) { return prevIds.indexOf(x.id) < 0 && x.name === 'Assisted bore'; })[0];
  if (!nb) throw new Error('manual-run wizard bore not created');
  if (nb.plan.horizontalLength !== 77) throw new Error('typed run length lost — plan got ' + nb.plan.horizontalLength);
  if (!nb.plan._runManual) throw new Error('hand-set run must flag _runManual so GPS auto-plan cannot clobber it');
});

ok('manual surveyed coords + deep links on the plan tab', () => {
  HB.renderBore(bore, { tab: 'plan' });
  const doc = w.document;
  doc.querySelector('#gps-entry-lat').value = '-33.86';
  doc.querySelector('#gps-entry-lng').value = '151.2';
  doc.querySelector('#gps-entry-lat').dispatchEvent(new w.Event('change', { bubbles: true }));
  const b = HB.store.getBore(bore.id);
  if (!b.plan.entryGPS || b.plan.entryGPS.lat !== -33.86 || b.plan.entryGPS.lng !== 151.2) throw new Error('manual coords not saved');
  if (!doc.querySelector('[data-dir]') || !doc.querySelector('[data-sat]')) throw new Error('deep-link buttons missing');
});

ok('angle readout toggle prefers percent', () => {
  const b = HB.store.getBore(bore.id);
  if (HB.fmt.angle(5).indexOf('%') < 0) throw new Error('default readout should be percent-first');
  HB.renderBore(b, { tab: 'plan' });
  const inp = w.document.querySelector('[data-plan="entryAngle"]');
  if (!inp) throw new Error('no angle input on plan tab');
  inp.value = HB.degToPct(5).toFixed(2);            // 5° expressed as % grade
  inp.dispatchEvent(new w.Event('change', { bubbles: true }));
  if (Math.abs(b.plan.entryAngle - 5) > 0.05) throw new Error('pct input not stored as degrees: ' + b.plan.entryAngle);
  HB.store.data.settings.anglePct = false;
  if (HB.fmt.angle(5).indexOf('%') >= 0) throw new Error('deg mode should hide percent');
  HB.renderBore(b, { tab: 'plan' });
  if (w.document.querySelector('[data-plan="entryAngle"]').value.indexOf('%') >= 0) throw new Error('deg mode input wrong');
  HB.store.data.settings.anglePct = true;
});

ok('811 / One Call ticket flows to header and report', () => {
  const b = HB.store.getBore(bore.id);
  b.ticket = 'OC-12345';
  HB.renderBore(b, { tab: 'plan' });
  if (w.document.querySelector('#view').textContent.indexOf('OC-12345') < 0) throw new Error('ticket not in header');
  HB.printBore(b);
  if (w.document.querySelector('#report-root').textContent.indexOf('OC-12345') < 0) throw new Error('ticket not in PDF report');
  b.ticket = '';
});

ok('crossing targets shape the design curve', () => {
  const b = HB.store.getBore(bore.id);
  const L = G.num(b.plan.horizontalLength, 0);
  b.plan.targets = [{ id: 't1', name: 'Creek', type: 'creek', horiz: L / 2, depth: 12 }];
  const mid = G.plannedDepthAtStation(b.plan, G.stationFromHorizontal(b.plan, L / 2));
  if (Math.abs(mid - 12) > 0.01) throw new Error('design misses target depth: ' + mid);
  // entry/exit ends must stay put
  if (Math.abs(G.makeDepthFn(b.plan)(0) - G.num(b.plan.entryDepth, 0)) > 1e-6) throw new Error('entry moved');
  if (Math.abs(G.makeDepthFn(b.plan)(1) - G.num(b.plan.exitDepth, 0)) > 1e-6) throw new Error('exit moved');
  b.plan.targets = [];
});

ok('recommended entry angle uses the whole bore (targets + bend budget)', () => {
  const base = { rodLength: 10, horizontalLength: 240, entryDepth: 3, exitDepth: 4, entryAngle: null, exitAngle: null, maxRodBend: 8 };
  const flat = G.recEntry(base);
  if (Math.abs(flat.angle - 8) > 1e-9 || flat.why !== 'flat') throw new Error('flat bore rec should be the 8° floor, got ' + JSON.stringify(flat));
  // a deep early crossing must LIFT the aim to the clean secant through it
  const creek = Object.assign({}, base, { targets: [{ id: 'x', name: 'Creek', horiz: 60, depth: 14 }] });
  const r = G.recEntry(creek);
  if (r.why !== 'target' || !r.feasible || !(r.angle > 8.5)) throw new Error('binding crossing should raise a clean aim, got ' + JSON.stringify(r));
  // a blank entry angle follows the smart recommendation through effAngles
  const ea = G.effAngles(creek);
  if (Math.abs(ea.a0 - r.angle) > 1e-9 || ea.recWhy !== 'target') throw new Error('blank entry must follow the smart rec');
  // an honest impossible bore is FLAGGED, not hidden behind the 8° default
  const tight = Object.assign({}, base, { horizontalLength: 40, exitDepth: 20, maxRodBend: 1, targets: [{ id: 'x', name: 'River', horiz: 35, depth: 22 }] });
  const rt = G.recEntry(tight);
  if (rt.feasible) throw new Error('impossible bore must flag tight');
  // startPlan carries the same verdict
  const sp = G.startPlan({ units: 'ft', plan: creek });
  if (Math.abs(sp.recAngle - r.angle) > 1e-9 || sp.recWhy !== 'target') throw new Error('startPlan must carry the smart rec');
});

ok('crossing target composes design depth = actual + required-below', () => {
  const b = HB.store.getBore(bore.id);
  HB.renderBore(b, { tab: 'plan' });
  const doc = w.document;
  doc.querySelector('#tg-name').value = 'Test Creek';
  doc.querySelector('#tg-horiz').value = '60';
  doc.querySelector('#tg-feat').value = '4';
  doc.querySelector('#tg-below').value = '1.5';
  doc.querySelector('#tg-feat').dispatchEvent(new w.Event('input', { bubbles: true }));
  const auto = parseFloat(doc.querySelector('#tg-depth').value);
  if (Math.abs(auto - 5.5) > 0.01) throw new Error('design depth not auto-composed, got ' + auto);
  doc.querySelector('#tg-add').click();
  const t = HB.store.getBore(bore.id).plan.targets.filter((x) => x.name === 'Test Creek')[0];
  if (!t || Math.abs(t.depth - 5.5) > 1e-9 || t.featDepth !== 4 || t.below !== 1.5) throw new Error('target fields not saved: ' + JSON.stringify(t));
  const bb = HB.store.getBore(bore.id);
  bb.plan.targets = (bb.plan.targets || []).filter((x) => x.name !== 'Test Creek');
  HB.store.updateBore(bb);
});

ok('blank angle/reamer follow recommendations', () => {
  const b = HB.newBore({ name: 'rec-test' });
  if (b.plan.entryAngle !== null || b.plan.exitAngle !== null || b.plan.reamerDiameter !== null) throw new Error('new bore should leave angle/reamer to the recommendation');
  const ea = G.effAngles(b.plan);
  if (!(Math.abs(ea.a0) > 0)) throw new Error('recommended entry angle should be non-zero for a dropping bore');
  if (Math.abs(ea.a1 + ea.a0) > 1e-9) throw new Error('recommended exit should mirror entry');
  if (HB.recReamer({ pipeDiameter: 12 }) !== 18) throw new Error('rec reamer should be 1.5x pipe');
  // with blank angles the design still drops: mid-curve deeper than entry
  b.plan.entryDepth = 0; b.plan.exitDepth = 9; b.plan.horizontalLength = 100;
  const f = G.makeDepthFn(b.plan);
  if (!(f(0.5) > f(0))) throw new Error('recommended angles should produce a dropping curve');
});

ok('utilities plot inside the profile (inches converted)', () => {
  HB.renderBore(bore, { tab: 'utilities' });
  const svg = w.document.querySelector('#ut-profile svg');
  if (!svg) throw new Error('no profile svg');
  const utDots = [...svg.querySelectorAll('circle')].filter((c) => c.getAttribute('r') === '5');
  if (!utDots.length) throw new Error('no utility dots on profile');
  const vb = (svg.getAttribute('viewBox') || '').split(/\s+/).map(Number);
  const h = vb[3] || 300;
  utDots.forEach((c) => {
    const cy = parseFloat(c.getAttribute('cy'));
    if (!(cy >= 0 && cy <= h + 1)) throw new Error('utility dot outside plot: cy=' + cy);
  });
});

ok('auto-avoid reroutes clashing utilities, never proximity-only ones', () => {
  const b = HB.store.getBore(bore.id);
  const origU = b.utilities, origT = b.plan.targets;
  try {
    const L = G.num(b.plan.horizontalLength, 0);
    const horiz = L * 0.4;
    const st = G.stationFromHorizontal(b.plan, horiz);
    const D = G.plannedDepthAtStation(b.plan, st);
    // clash (wrong-way under): utility 1 unit ABOVE the design path (depths in inches)
    b.utilities = [{ id: 'u2', name: 'sewer', type: 'sewer', station: st, depth: (D + 1) * 12, crossing: 'under', cover: 1, diameter: 6, radius: 0 }];
    b.plan.targets = [];
    G.syncAutoTargets(b);
    const auto = (b.plan.targets || []).filter((t) => t.auto === 'u2');
    if (auto.length !== 1) throw new Error('auto-avoid target missing for clashing utility');
    const at = G.plannedDepthAtStation(b.plan, G.stationFromHorizontal(b.plan, horiz));
    if (Math.abs(at - auto[0].depth) > 0.01) throw new Error('design misses avoid depth: ' + at + ' vs ' + auto[0].depth);
    const probe = { plan: b.plan, rods: [], units: b.units };   // design path, no actuals
    const c2 = G.utilityCover(probe, b.utilities[0]);
    if (c2.status === 'clash' || c2.status === 'wrong-way') throw new Error('still clashing after reroute: ' + c2.status);
    // proximity-only: clearance fine, inside alert radius -> no reroute
    b.utilities = [{ id: 'u3', name: 'deep', type: 'other', station: st, depth: (D - 3) * 12, crossing: 'under', cover: 1, diameter: 4, radius: 50, gps: G.stationToLatLng(b, st) }];
    b.plan.targets = [];
    G.syncAutoTargets(b);
    if ((b.plan.targets || []).length) throw new Error('proximity-only utility must not reroute the path');
  } finally {
    b.utilities = origU; b.plan.targets = origT;
  }
});

ok('rig + rod 1 are one assembly at the entry angle', () => {
  const plan = { rodLength: 10, entryDepth: 4, entryAngle: 45, exitDepth: 8, horizontalLength: 100 };
  const ep = G.entryPitch(plan);
  // one straight line: the assembly angle IS the entry angle (no string/rod split)
  if (Math.abs(ep.deg - 45) > 1e-9) throw new Error('assembly angle wrong: ' + ep.deg);
  if (Math.abs(ep.pct - 100) > 1e-9) throw new Error('pitch pct wrong: ' + ep.pct);
  // the rig pivot sits where that line meets the surface: setback = pit ÷ tan(A)
  if (Math.abs(ep.setback - 4) > 1e-9) throw new Error('setback wrong: ' + ep.setback);
  // blank angle → the recommendation drives the whole assembly
  const p2 = { rodLength: 10, entryDepth: 4, entryAngle: null, exitDepth: 8, horizontalLength: 100, maxRodBend: 8 };
  const ep2 = G.entryPitch(p2);
  if (Math.abs(ep2.deg - G.effAngles(p2).a0) > 1e-9) throw new Error('blank aim should follow the recommendation');
});

ok('TAT design curve: straight ramps + bend-rate transitions (BoreWise-style)', () => {
  // symmetric in/out bore must BULGE (regression: the old Hermite tangent
  // clamp 3×|d1−d0| drew a flat-in/flat-out ±10° bore almost level)
  const plan = { rodLength: 10, horizontalLength: 67, entryDepth: 4, exitDepth: 4, entryAngle: 10, exitAngle: -10, maxRodBend: 8 };
  const f = G.makeDepthFn(plan);
  if (!(f(0.5) > 5)) throw new Error('symmetric ±10° bore should bulge deep, got mid ' + f(0.5));
  if (Math.abs(f(0) - 4) > 1e-9 || Math.abs(f(1) - 4) > 1e-9) throw new Error('endpoints moved');
  // the rig string leg is the straight part (rig datum): a rod inside the
  // string sits EXACTLY on the entry line…
  const sl = G.stringLen(plan);
  if (Math.abs(G.plannedDepthAtStation(plan, 20) - 20 * Math.sin(10 * Math.PI / 180)) > 1e-6) throw new Error('string rod off the entry line');
  // …and STEERING STARTS AT THE PIT WALL: just past the bit the design is
  // already BELOW the straight extension of the string (regression: the old
  // full-rod straight ramp after the bit delayed every bend by ~2 rods)
  const probe = sl + 6, straightExt = 4 + 6 * Math.sin(10 * Math.PI / 180);
  if (!(G.plannedDepthAtStation(plan, probe) < straightExt - 0.05))
    throw new Error('curve still runs straight past the pit wall: ' + G.plannedDepthAtStation(plan, probe) + ' vs ' + straightExt);
  // the design never changes grade faster than the cap (change-rate, %/rod)
  let prevG = Math.tan(10 * Math.PI / 180) * 100, worst = 0;
  for (let n = 3; n <= 7; n++) {
    const g = (G.plannedDepthAtStation(plan, n * 10) - G.plannedDepthAtStation(plan, (n - 1) * 10)) / 10 * 100;
    worst = Math.max(worst, Math.abs(g - prevG)); prevG = g;
  }
  if (worst > 11.5) throw new Error('design exceeds the bend change-rate: ' + worst);
});

ok('entry pit enforces the 8° collinear string (kink fix)', () => {
  const base = { rodLength: 10, horizontalLength: 67, entryDepth: 4, exitDepth: 4 };
  const blank = G.effAngles(Object.assign({}, base, { entryAngle: null }));
  if (Math.abs(blank.a0 - 8) > 1e-9) throw new Error('blank aim + pit should aim 8°, got ' + blank.a0);
  const flat = G.effAngles(Object.assign({}, base, { entryAngle: 0 }));
  if (Math.abs(flat.a0 - 8) > 1e-9 || !flat.lifted) throw new Error('a flat aim with a pit must lift to 8°');
  const steep = G.effAngles(Object.assign({}, base, { entryAngle: 15 }));
  if (Math.abs(steep.a0 - 15) > 1e-9 || steep.lifted) throw new Error('a 15° aim must stay 15°');
  const noPit = G.effAngles(Object.assign({}, base, { entryDepth: 0, entryAngle: 0 }));
  if (Math.abs(noPit.a0) > 1e-9 || noPit.lifted) throw new Error('no pit — a level aim is legal');
  // the rig setback stays FINITE → rig → bit → rod 1 is one straight leg
  const ep = G.entryPitch(Object.assign({}, base, { entryAngle: 0 }));
  if (!(ep.setback > 28 && ep.setback < 29)) throw new Error('rig setback should be 4/tan(8°) ≈ 28.5, got ' + ep.setback);
  const sp = G.startPlan({ units: 'ft', plan: Object.assign({}, base, { maxRodBend: 8 }) });
  if (!(sp.recAngle >= 8 - 1e-9 && sp.recLift)) throw new Error('startPlan rec must carry the pit minimum');
});

ok('rig-setback lever shows the trig and steeper-angle chips re-aim the rig', () => {
  const b = HB.store.getBore(bore.id);
  const old = { d: b.plan.entryDepth, a: b.plan.entryAngle };
  b.plan.entryDepth = 3; b.plan.entryAngle = 8;
  HB.renderBore(b, { tab: 'plan' });
  const lv = w.document.querySelector('#rig-lever .rig-lever');
  if (!lv) throw new Error('no rig-lever row with a pit set');
  if (lv.textContent.indexOf('21') < 0) throw new Error('setback 3/tan(8°) ≈ 21.4 not shown: ' + lv.textContent);
  const chip = w.document.querySelector('#rig-lever [data-lever="ang"]');
  if (!chip) throw new Error('no steeper-angle lever chips');
  chip.click();
  if (Math.abs(+HB.store.getBore(bore.id).plan.entryAngle - 10) > 1e-9) throw new Error('chip should set entry angle 10°');
  const rec = w.document.querySelector('#rig-lever [data-lever="rec"]');
  if (!rec) throw new Error('no back-to-recommendation chip after a typed angle');
  rec.click();
  if (HB.store.getBore(bore.id).plan.entryAngle !== null) throw new Error('rec chip should clear the typed angle');
  b.plan.entryDepth = 0;
  HB.renderBore(b, { tab: 'plan' });
  if (w.document.querySelector('#rig-lever .rig-lever')) throw new Error('lever must hide without a pit (rig = bit)');
  b.plan.entryDepth = old.d; b.plan.entryAngle = old.a;
});

ok('drawn design curve passes exactly through its prelim rings', () => {
  const b = HB.store.getBore(bore.id);
  const old = { a: b.plan.entryAngle, x: b.plan.exitAngle, L: b.plan.horizontalLength, d: b.plan.entryDepth };
  // steep grades maximise the arc-vs-horizontal mismatch the old sampling had
  b.plan.entryAngle = 25; b.plan.exitAngle = -25; b.plan.entryDepth = 2; b.plan.horizontalLength = 60;
  HB.renderBore(b, { tab: 'plan' });
  const svg = w.document.querySelector('#plan-profile svg');
  const pl = svg && svg.querySelector('polyline.planned');
  if (!pl) throw new Error('no planned polyline');
  const pts = pl.getAttribute('points').trim().split(/\s+/).map(s => s.split(',').map(Number));
  const rings = [...svg.querySelectorAll('circle.rod-prelim')];
  if (rings.length < 3) throw new Error('need prelim rings, got ' + rings.length);
  for (const ri of [0, 1, Math.floor(rings.length / 2), rings.length - 2]) {
    const c = rings[ri];
    const cx = +c.getAttribute('cx'), cy = +c.getAttribute('cy');
    let on = null;
    for (let i = 1; i < pts.length; i++)
      if (pts[i - 1][0] <= cx && cx <= pts[i][0]) {
        const f = (cx - pts[i - 1][0]) / ((pts[i][0] - pts[i - 1][0]) || 1);
        on = pts[i - 1][1] + f * (pts[i][1] - pts[i - 1][1]);
      }
    if (on == null) throw new Error('ring ' + ri + ' outside the polyline span');
    if (Math.abs(on - cy) > 1.5) throw new Error('ring ' + ri + ' off the drawn curve by ' + (on - cy).toFixed(2) + 'px');
  }
  b.plan.entryAngle = old.a; b.plan.exitAngle = old.x; b.plan.horizontalLength = old.L; b.plan.entryDepth = old.d;
});

ok('entry pit is CUT OUT of the ground line (open excavation rig→bit)', () => {
  const b = HB.store.getBore(bore.id);
  const old = { d: b.plan.entryDepth };
  b.plan.entryDepth = 2;
  HB.renderBore(b, { tab: 'plan' });
  const svg = w.document.querySelector('#plan-profile svg');
  const g = svg.querySelector('path.ground');
  if (!g) throw new Error('ground not cut around the pit (still a full-width lid)');
  const d = g.getAttribute('d');
  if ((d.match(/L/g) || []).length < 4) throw new Error('ground path degenerate: ' + d);
  if (!svg.querySelector('polygon.pit')) throw new Error('no fill-only pit void polygon');
  // no-pit bore must fall back to the plain continuous ground line
  b.plan.entryDepth = 0;
  HB.renderBore(b, { tab: 'plan' });
  const svg2 = w.document.querySelector('#plan-profile svg');
  if (svg2.querySelector('path.ground') || !svg2.querySelector('line.ground')) throw new Error('no-pit bore must keep the plain ground line');
  b.plan.entryDepth = old.d;
});

ok('rod stations are rig-datum: rod 1 ends one rod length FROM THE RIG', () => {
  // the user's field rule: "starting from the rig the rods are every 10 ft —
  // the 1st rod starts 10 after the rig" — the rig string IS rods 1..k
  const plan = { rodLength: 10, horizontalLength: 67, entryDepth: 4, exitDepth: 4, entryAngle: 0, exitAngle: null, maxRodBend: 8 };
  const sl = G.stringLen(plan);                           // 8° pit minimum → 4/sin(8°) ≈ 28.6
  if (!(sl > 28 && sl < 29)) throw new Error('rig string length wrong: ' + sl);
  const sin8 = Math.sin(8 * Math.PI / 180);
  if (Math.abs(G.plannedDepthAtStation(plan, 10) - 10 * sin8) > 1e-6) throw new Error('rod 1 (10 from rig) is not on the string line');
  if (Math.abs(G.plannedDepthAtStation(plan, sl) - 4) > 1e-6) throw new Error('bit depth wrong at the end of the string');
  if (!(G.alongHoleLength(plan) > sl + 67)) throw new Error('total hole length must include the rig string');
  const prog = G.progress({ units: 'ft', plan: plan, rods: [] });
  if (prog.plannedRods !== Math.ceil(G.alongHoleLength(plan) / 10)) throw new Error('planned rod count must start at the rig');
  const sp = G.startPlan({ units: 'ft', plan: plan });
  if (!(sp.stringRods === Math.floor(sl / 10) && sp.totalRods > sp.stringRods)) throw new Error('string/total rod split wrong');
  // first prelim ring on the profile sits exactly one rod length from the rig
  const b = HB.store.getBore(bore.id);
  HB.renderBore(b, { tab: 'plan' });
  const svg = w.document.querySelector('#plan-profile svg');
  const ring1 = svg.querySelector('.rod-prelim');
  if (!ring1 || ring1.getAttribute('data-rod') !== '1') throw new Error('first prelim ring missing');
  const tot = G.alongHoleLength(b.plan);
  const cxWant = 46 + (G.rodLength(b) / tot) * (760 - 46 - 18);
  if (Math.abs(parseFloat(ring1.getAttribute('cx')) - cxWant) > 0.6) throw new Error('ring 1 not one rod from the rig: ' + ring1.getAttribute('cx') + ' vs ' + cxWant.toFixed(1));
});

ok('design curve starts at the rig (point 0)', () => {
  const b = HB.store.getBore(bore.id);
  HB.renderBore(b, { tab: 'plan' });
  const svg = w.document.querySelector('#plan-profile svg');
  const pts = svg.querySelector('.planned').getAttribute('points').split(' ');
  // first point = the rig: plot left edge (padL 46) at ground (padT 30)
  if (pts[0] !== '46.0,30.0') throw new Error('curve should start at the rig (point 0), got ' + pts[0]);
  if (!svg.querySelector('.rig-box')) throw new Error('no rig box at point 0');
  if (svg.querySelector('.rig-string')) throw new Error('separate string line should be gone — the curve covers it');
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
  ['Bore plan', 'Rod log', 'Utilities', 'Reaming', 'Mud', 'Site map'].forEach((s) => {
    if (html.indexOf(s) < 0) throw new Error('report missing section: ' + s);
  });
  if (!root.querySelector('#report-profile svg')) throw new Error('report has no profile');
  const rm = root.querySelector('#report-map');
  if (!rm) throw new Error('report has no map host');
  if (!rm._map && !rm.classList.contains('leaflet-container')) throw new Error('report map did not build a Leaflet map: ' + rm.innerHTML.slice(0, 80));
  if (html.indexOf('inches') < 0) throw new Error('report should note inch diameters');
});

ok('demo diameters are in inches + utilities have crossing', () => {
  const b = HB.store.getBore(bore.id);
  if (!(b.plan.pipeDiameter > 3)) throw new Error('pipe diameter should be inches, got ' + b.plan.pipeDiameter);
  const u = b.utilities[0];
  if (!(u.diameter > 3)) throw new Error('utility diameter should be inches');
  if (typeof u.crossing !== 'string') throw new Error('utility missing crossing');
});

ok('plan tab shows preliminary rod schedule', () => {
  HB.renderBore(bore, { tab: 'plan' });
  const host = w.document.querySelector('#rod-schedule');
  if (!host) throw new Error('no #rod-schedule in plan tab');
  const rows = host.querySelectorAll('tbody tr:not(.row-rig)');
  const expectRows = G.computeRods(bore).length;   // planned rods (incl. any logged beyond plan)
  if (rows.length !== expectRows) throw new Error('schedule rows ' + rows.length + ' != expected ' + expectRows);
  // first row target depth must match the design curve at 1 rod station
  const first = G.computeRods(bore)[0];
  const html = rows[0].textContent;
  if (html.indexOf(HB.fmt.len(first.planned, bore.units, 2)) < 0) throw new Error('row 1 missing target depth ' + first.planned);
  const anyOpen = G.computeRods(bore).some((r) => !r.done);
  if (anyOpen && !host.querySelector('.row-next')) throw new Error('no next-rod highlight');
  if (!anyOpen && host.querySelector('.row-next')) throw new Error('unexpected next-rod highlight on finished bore');
});

ok('utility GPS auto-measures station from entry', () => {
  // pure maths: point at fraction f along entry→exit maps to f × along-hole station
  const b = HB.store.getBore(bore.id);
  const e = b.plan.entryGPS, x = b.plan.exitGPS;
  if (!e || !x) throw new Error('demo bore needs entry+exit GPS');
  const mid = { lat: (e.lat + x.lat) / 2, lng: (e.lng + x.lng) / 2 };
  const half = G.stationFromLatLng(b, mid);
  const total = G.alongHoleLength(b.plan);
  const sl2 = G.stringLen(b.plan);                       // rig datum: string first
  if (half == null || Math.abs(half - (sl2 + (total - sl2) / 2)) > total * 0.02) {
    throw new Error('midpoint station ' + half + ' not ~half of ' + total);
  }
  if (Math.abs(G.stationFromLatLng(b, e) - sl2) > 1e-6) throw new Error('entry should map to the bit (end of the rig string)');
  // UI: adding a utility with GPS pins its station automatically (form lives
  // in the plan-tab Utilities dropdown now)
  HB.renderBore(b, { tab: 'plan' });
  const before = b.utilities.length;
  w.document.querySelector('#ut-name').value = 'GPS test main';
  w.document.querySelector('#ut-depth').value = '1.2';
  w.document.querySelector('#ut-gps').click();          // stubbed geolocation fires
  w.document.querySelector('#ut-add').click();
  if (b.utilities.length !== before + 1) throw new Error('utility not added');
  const ut = b.utilities[b.utilities.length - 1];
  const expect = G.stationFromLatLng(b, ut.gps);
  if (Math.abs(ut.station - expect) > 0.11) throw new Error('station ' + ut.station + ' != measured ' + expect);
});

ok('theme toggle + demo geo-anchor', () => {
  const el = w.document.documentElement;
  if (el.getAttribute('data-theme') !== 'light') throw new Error('default theme should be light, got ' + el.getAttribute('data-theme'));
  const btn = w.document.querySelector('#btn-theme');
  if (!btn) throw new Error('no theme toggle button');
  btn.click();
  if (el.getAttribute('data-theme') !== 'dark') throw new Error('theme did not switch to dark');
  if (HB.store.data.settings.theme !== 'dark') throw new Error('theme not persisted to settings');
  if (btn.textContent.indexOf('\u2600') !== 0) throw new Error('toggle icon not updated for dark');
  btn.click();
  if (el.getAttribute('data-theme') !== 'light') throw new Error('theme did not switch back to light');
  if (HB.store.data.settings.theme !== 'light') throw new Error('toggle-back not persisted');
  // demo bores should sit near the (stubbed) device location, not fixed Sydney coords
  const dev = { lat: -33.97, lng: 151.17 };
  HB.store.bores().filter(function (b) { return b._demo; }).forEach((b) => {
    if (!b.plan.entryGPS) throw new Error('demo bore missing entryGPS');
    if (Math.abs(b.plan.entryGPS.lat - dev.lat) > 0.15 || Math.abs(b.plan.entryGPS.lng - dev.lng) > 0.15) {
      throw new Error('demo not anchored near device: ' + JSON.stringify(b.plan.entryGPS));
    }
  });
});

ok('crossing-targets + utilities sections are whole-section dropdowns on the plan tab', () => {
  HB.renderBore(bore, { tab: 'plan' });
  const d = w.document;
  const drops = d.querySelectorAll('#tab-body details.add-drop');
  if (drops.length !== 4) throw new Error('plan tab should hold 4 dropdown sections (plan, GPS, targets, utilities), got ' + drops.length);
  const td = drops[2], ud = drops[3];
  if (!td.querySelector('#tg-name') || !td.querySelector('#tg-list')) throw new Error('target section must contain list + add-form inside the fold');
  if (!ud.querySelector('#ut-name') || !ud.querySelector('#ut-list')) throw new Error('utilities section must contain list + add-form inside the fold');
  if ((bore.plan.targets || []).length && td.hasAttribute('open')) throw new Error('target section should start collapsed when targets exist');
  if ((bore.utilities || []).length && ud.hasAttribute('open')) throw new Error('utilities section should start collapsed when crossings exist');
  if (bore.plan.entryGPS && drops[1].hasAttribute('open')) throw new Error('GPS section should collapse once both survey points are known');
  if (drops[0].hasAttribute('open')) throw new Error('bore plan section should collapse once the plan is set');
  // opening it and adding must refresh IN PLACE (dropdown stays open, no re-render)
  ud.setAttribute('open', '');
  const uCount = (bore.utilities || []).length;
  d.querySelector('#ut-name').value = 'Plan-tab test main';
  d.querySelector('#ut-station').value = '10';
  d.querySelector('#ut-depth').value = '20';
  d.querySelector('#ut-add').click();
  if (bore.utilities.length !== uCount + 1) throw new Error('plan-tab utility add failed');
  if (!d.body.contains(ud) || !ud.hasAttribute('open')) throw new Error('plan tab re-rendered after utility add \u2014 dropdown must stay open');
  if (!d.querySelector('#ut-list').textContent.includes('Plan-tab test main')) throw new Error('crossings list not refreshed in place');
  if (d.querySelector('#ut-pill').textContent !== String(uCount + 1)) throw new Error('utilities summary pill not updated after add');
  // utilities tab: form moved out, list + profile stay, with a jump-to-plan button
  HB.renderBore(bore, { tab: 'utilities' });
  if (w.document.querySelector('#tab-body #ut-name')) throw new Error('utility add-form should have moved to the plan tab');
  if (!w.document.querySelector('#tab-body #ut-list')) throw new Error('crossings list missing from the utilities tab');
  if (!w.document.querySelector('#ut-goto-plan')) throw new Error('utilities tab missing its jump-to-plan button');
});

ok('utility alert radius draws a clearance window on the profile', () => {
  const ut = bore.utilities[0];
  ut.radius = 8;
  HB.renderBore(bore, { tab: 'plan' });
  if (!w.document.querySelectorAll('#plan-profile ellipse.ut-window').length) throw new Error('no clearance window drawn for a filled alert radius');
  ut.radius = 0;
  HB.renderBore(bore, { tab: 'plan' });
  if (w.document.querySelectorAll('#plan-profile ellipse.ut-window').length) throw new Error('window drawn when radius is 0');
});

ok('map re-fits when the device resizes', async () => {
  HB.renderBore(bore, { tab: 'map' });
  const host = w.document.querySelector('#map-host');
  if (!host || !host._map) throw new Error('map missing');
  w.dispatchEvent(new w.Event('resize'));
  await new Promise((r) => setTimeout(r, 320));   // debounce is 220ms
  if (!host._map) throw new Error('map lost after resize');
  const z = host._map.getZoom();
  if (typeof z !== 'number' || !isFinite(z)) throw new Error('zoom invalid after resize: ' + z);
});

ok('PWA manifest + platform icons complete', () => {
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  const has = (sizes, purpose) => man.icons.some((i) => i.sizes === sizes && (i.purpose || 'any') === purpose);
  if (!has('192x192', 'any')) throw new Error('manifest missing 192 PNG (Android/desktop install)');
  if (!has('512x512', 'any')) throw new Error('manifest missing 512 PNG');
  if (!has('512x512', 'maskable')) throw new Error('no maskable icon (adaptive launchers)');
  ['icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'].forEach((f) => {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p)) throw new Error('missing ' + f);
    const buf = fs.readFileSync(p);
    if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error(f + ' is not a PNG');
    const wpx = buf.readUInt32BE(16), hpx = buf.readUInt32BE(20);
    if (wpx !== hpx || wpx < 180) throw new Error(f + ' bad dimensions ' + wpx + 'x' + hpx);
  });
  if (man.display !== 'standalone') throw new Error('manifest not standalone');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  if (html.indexOf('apple-touch-icon') < 0) throw new Error('no apple-touch-icon link');
  if (html.indexOf('apple-mobile-web-app-capable') < 0) throw new Error('no apple web-app meta');
});

ok('standalone single-file build boots', () => {
  const html = fs.readFileSync(path.join(ROOT, 'hddbore-standalone.html'), 'utf8');
  if (html.length < 200000) throw new Error('standalone looks too small: ' + html.length);
  const dom2 = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost:8092/' });
  const w2 = dom2.window;
  return new Promise((res) => setTimeout(() => {
    if (!w2.HB || !w2.HB.store) throw new Error('standalone did not boot HB');
    w2.HB.store.load();
    w2.HB.seedDemo();
    if (w2.HB.store.bores().length < 2) throw new Error('standalone demo seed failed');
    w2.HB.renderDashboard();
    if (!w2.document.querySelector('.bore-card')) throw new Error('standalone dashboard empty');
    res();
  }, 150));
});

ok('install button + help modal in settings', () => {
  HB.openSettings();
  const btn = w.document.querySelector('#st-install');
  if (!btn) throw new Error('no install button in settings');
  if (btn.hidden) throw new Error('install button should always be available');
  // no beforeinstallprompt in jsdom → hint shown
  const hint = w.document.querySelector('#st-install-hint');
  if (!hint || hint.hidden) throw new Error('install hint should show without a prompt event');
  btn.click();   // no event + not standalone → help modal
  if (!w.document.querySelector('#inst-refresh')) throw new Error('install help modal did not open');
  HB.closeModal();
});

ok('delete-bore confirm closes the modal', async () => {
  await new Promise((r) => setTimeout(r, 250));   // let any prior modal finish fading
  HB.renderDashboard();
  const before = HB.store.bores().length;
  w.document.querySelector('[data-del]').click();
  if (w.document.querySelectorAll('#modal-root').length !== 1) throw new Error('delete opened more than one modal (listener accumulation?)');
  w.document.querySelector('[data-yes]').click();
  await new Promise((r) => setTimeout(r, 10));          // let the ask() promise resolve
  if (HB.store.bores().length !== before - 1) throw new Error('bore not deleted');
  await new Promise((r) => setTimeout(r, 250));         // let the fade-out timer fire
  if (w.document.querySelector('#modal-root')) throw new Error('modal still open after confirm');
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