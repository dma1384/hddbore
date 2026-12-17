/* ============================================================
   HDD Bore — core: store, utils, router, dashboard, settings
   ============================================================ */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};
  var G = HB.geom;

  /* ---------------- tiny helpers ---------------- */

  HB.uid = function () {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  };

  HB.esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  HB.$ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  HB.$$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };

  HB.on = function (ctx, ev, sel, fn) {
    ctx.addEventListener(ev, function (e) {
      var t = e.target.closest(sel);
      if (t && ctx.contains(t)) fn(e, t);
    });
  };

  /* ---------------- units ---------------- */

  var CONV = { m: 1, ft: 3.28084 };
  HB.unitLabel = function (u) { return u === 'ft' ? 'ft' : 'm'; };
  HB.toDisp = function (metres, u) { return metres * (CONV[u] || 1); };
  HB.fromDisp = function (value, u) { return value / (CONV[u] || 1); };
  // convert a distance that was produced in metres (e.g. GPS haversine)
  HB.dist = function (metres, u) { return HB.toDisp(metres, u); };

  HB.fmt = {
    len: function (v, u, dp) {
      if (v == null || !isFinite(v)) return '—';
      dp = dp == null ? (u === 'ft' ? 1 : 2) : dp;
      return (+v).toFixed(dp) + ' ' + HB.unitLabel(u);
    },
    num: function (v, dp) {
      if (v == null || !isFinite(v)) return '—';
      return (+v).toFixed(dp == null ? 2 : dp);
    },
    pct: function (v, dp) {
      if (v == null || !isFinite(v)) return '—';
      return (+v).toFixed(dp == null ? 0 : dp) + '%';
    },
    angle: function (v) {
      if (v == null || !isFinite(v)) return '—';
      // percent-first when the settings toggle is on (its default)
      if (HB.anglePct()) {
        return (Math.tan((+v) * Math.PI / 180) * 100).toFixed(1) + '% (' + (+v).toFixed(1) + '\u00B0)';
      }
      return (+v).toFixed(1) + '\u00B0';
    },
    dia: function (v) {
      if (v == null || !isFinite(v)) return '—';
      var n = Math.round(+v * 100) / 100;
      return (n % 1 === 0 ? n.toFixed(0) : String(n)) + '"';
    },
    date: function (iso) {
      if (!iso) return '—';
      var d = new Date(iso);
      if (isNaN(d)) return '—';
      return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
    },
    dateTime: function (iso) {
      if (!iso) return '—';
      var d = new Date(iso);
      return d.toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    }
  };

  /* ---------------- utility catalogue ---------------- */

  HB.UTIL_TYPES = {
    water:  { label: 'Water',   color: '#2f80ed', icon: '\uD83D\uDCA7' },
    sewer:  { label: 'Sewer',   color: '#8b5e34', icon: '\uD83D\uDEBD' },
    storm:  { label: 'Storm',   color: '#56ccf2', icon: '\uD83C\uDF27\uFE0F' },
    gas:    { label: 'Gas',     color: '#f2c94c', icon: '\uD83D\uDD25' },
    power:  { label: 'Power',   color: '#eb5757', icon: '\u26A1' },
    telecom:{ label: 'Telecom', color: '#9b51e0', icon: '\uD83D\uDCDE' },
    other:  { label: 'Other',   color: '#828282', icon: '\u2022' }
  };

  HB.FLUIDS = {
    bentonite: { label: 'Bentonite', color: '#9a7b2f' },
    polymer:   { label: 'Polymer',   color: '#27ae60' },
    water:     { label: 'Water',     color: '#2f80ed' },
    mix:       { label: 'Mix',       color: '#8b5cf6' },
    other:     { label: 'Other',     color: '#828282' }
  };

  HB.STATUS = {
    planned:  { label: 'Planned',  color: '#98a2b3' },
    drilling: { label: 'Drilling', color: '#f2994a' },
    complete: { label: 'Complete', color: '#27ae60' },
    aborted:  { label: 'Aborted',  color: '#eb5757' }
  };

  /* ---------------- store ---------------- */

  var KEY = 'hddbore.v1';

  function defaults() {
    return {
      version: 1,
      settings: { units: 'ft', contractor: '', defaultSite: '', imagery: 'satellite', theme: null, _unitsUntouched: true, defRodLength: null, defMaxRodBend: null, defPipeDia: null, anglePct: true },
      bores: []
    };
  }

  // one-time migration: convert metre-based diameters to inches, backfill new fields
  function migrate(data) {
    var changed = false;
    (data.bores || []).forEach(function (b) {
      // utility depths moved from bore units to INCHES — convert once
      if (!b._inchUt) {
        (b.utilities || []).forEach(function (u) {
          u.depth = +(G.num(u.depth, 0) * (b.units === 'ft' ? 12 : 39.37)).toFixed(2);
        });
        b._inchUt = true;
        changed = true;
      }
      if (!b.plan.targets) { b.plan.targets = []; changed = true; }
      if (G.syncAutoTargets(b).length) changed = true;
      if (b._inchDia) return;
      var conv = function (v) {
        v = G.num(v, 0);
        return (v > 0 && v < 3) ? +(v * 39.37).toFixed(2) : v;  // metres → inches
      };
      if (b.plan) {
        if (b.plan.pipeDiameter != null) b.plan.pipeDiameter = conv(b.plan.pipeDiameter);
        if (b.plan.reamerDiameter != null) b.plan.reamerDiameter = conv(b.plan.reamerDiameter);
        if (b.plan.maxRodBend == null) b.plan.maxRodBend = 0;
      }
      (b.reaming || []).forEach(function (s) { if (s.diameter != null) s.diameter = conv(s.diameter); });
      (b.utilities || []).forEach(function (u) {
        if (u.diameter != null) u.diameter = conv(u.diameter);
        if (u.crossing == null) u.crossing = 'under';
        if (u.cover == null) u.cover = 1;
      });
      b._inchDia = true;
      changed = true;
    });
    if (changed) { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {} }
  }

  /* ---------------- assisted plan (guided field wizard) ---------------- */

  // A step-by-step interview: entry, exit, shot, sizes, optional utility
  // crossings, then a review that calculates the whole plan (run, rods,
  // recommended entry angle, projected exit depth) and creates the bore.
  HB.assist = function () {
    var s = HB.store.data.settings;
    var st = { step: 0, entryGPS: null, exitGPS: null, utils: [] };
    var TITLES = ['Entry point', 'Exit point', 'The shot', 'Sizes & lengths', 'Utility crossings', 'Review & create'];

    var saved = {};
    function capture(w) { w.querySelectorAll('#as-body .input').forEach(function (el) { saved[el.id] = el.value; }); }
    function numv(w, id, dflt) {
      var v = saved[id];
      if (v === undefined) { var el = w.querySelector('#' + id); v = el ? el.value : ''; }
      return (v === '' || v == null) ? dflt : G.num(v, dflt);
    }
    function si(label, value) { return '<div class="sum-item"><span>' + label + '</span><b>' + value + '</b></div>'; }
    function coords(w, p) {
      var laEl = w.querySelector('#as-' + p + 'lat');
      var lnEl = w.querySelector('#as-' + p + 'lng');
      if (!laEl || !lnEl) return;   // step not rendered yet
      var la = parseFloat(laEl.value);
      var ln = parseFloat(lnEl.value);
      if (isFinite(la) && isFinite(ln)) st[p === 'e' ? 'entryGPS' : 'exitGPS'] = { lat: la, lng: ln };
    }
    function gpsLine(p, label, g) {
      return '<div class="gps-row"><div class="gps-cell"><b>' + label + '</b>' +
        '<div class="gps-val small">' + (g ? g.lat.toFixed(5) + ', ' + g.lng.toFixed(5) : 'not set') + '</div></div>' +
        '<button class="btn small" data-asgps="' + p + '">Use my location</button></div>' +
        '<div class="grid2">' +
        '<label class="field"><span>Latitude</span><input class="input" id="as-' + p + 'lat" type="number" step="0.00001" value="' + (g ? g.lat : '') + '"></label>' +
        '<label class="field"><span>Longitude</span><input class="input" id="as-' + p + 'lng" type="number" step="0.00001" value="' + (g ? g.lng : '') + '"></label>' +
        '</div>';
    }
    function gpsWire(w) {
      w.querySelectorAll('[data-asgps]').forEach(function (btn) {
        btn.onclick = function () {
          if (!navigator.geolocation) { HB.toast('Geolocation not supported', 'warn'); return; }
          HB.geoBest(function (pos) {
      if (!pos) { HB.toast('No GPS fix', 'warn'); return; }
            var p = btn.dataset.asgps;
            st[p === 'e' ? 'entryGPS' : 'exitGPS'] = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            render(w);
          });
        };
      });
    }
    function planStub() {
      return {
        units: s.units,
        plan: {
          rodLength: numv(cur, 'as-rodlen', s.defRodLength != null ? s.defRodLength : 3),
          horizontalLength: runLen(),
          entryDepth: numv(cur, 'as-epit', 0),
          exitDepth: numv(cur, 'as-xpit', 0),
          entryAngle: (function () { var v = numv(cur, 'as-angle', ''); return v === '' ? null : (HB.anglePct() ? HB.pctToDeg(G.num(v, 0)) : G.num(v, 0)); })(),
          maxRodBend: numv(cur, 'as-maxbend', s.defMaxRodBend != null ? s.defMaxRodBend : 0),
          pipeDiameter: numv(cur, 'as-pipe', s.defPipeDia != null ? s.defPipeDia : 9),
          reamerDiameter: (function () { var v = numv(cur, 'as-reamer', ''); return v === '' ? null : G.num(v, 0); })(),
          entryGPS: st.entryGPS, exitGPS: st.exitGPS
        },
        rods: [], utilities: []
      };
    }
    function runLen() {
      var v = saved['as-run'];                       // typed run survives step re-renders
      if (v === undefined) { var el = cur && cur.querySelector('#as-run'); v = el ? el.value : ''; }
      if (v !== '' && v != null) return G.num(v, 0);
      if (st.entryGPS && st.exitGPS) return +HB.dist(G.haversine(st.entryGPS, st.exitGPS), s.units).toFixed(1);
      return 0;
    }
    var cur = null;

    function bodyFor(w) {
      var i = st.step, h = '';
      if (i === 0) {
        h = gpsLine('e', 'Entry (survey point)', st.entryGPS) +
          '<label class="field"><span>Entry pit depth (' + HB.unitLabel(s.units) + ')</span><input class="input" id="as-epit" type="number" step="0.1" value="' + numv(w, 'as-epit', 0) + '" placeholder="bit enters ground here"></label>' +
          '<p class="hint">The drill sits at ground level and angles into the pit; the bit enters the ground at the pit floor.</p>';
      } else if (i === 1) {
        h = gpsLine('x', 'Exit (survey point)', st.exitGPS) +
          '<label class="field"><span>Exit pit depth (' + HB.unitLabel(s.units) + ')</span><input class="input" id="as-xpit" type="number" step="0.1" value="' + numv(w, 'as-xpit', 0) + '" placeholder="depth at the exit stake"></label>';
      } else if (i === 2) {
        var sp = G.startPlan(planStub());
        h = '<div class="grid2">' +
          '<label class="field"><span>Entry angle (' + (HB.anglePct() ? '% grade, down +' : '\u00B0, down +') + ')</span><input class="input" id="as-angle" type="number" step="0.5" value="' + (numv(w, 'as-angle', '') === '' ? '' : (HB.anglePct() ? +HB.degToPct(numv(w, 'as-angle', 0)).toFixed(2) : numv(w, 'as-angle', 0))) + '" placeholder="auto ' + (HB.anglePct() ? HB.degToPct(sp.recAngle).toFixed(1) + '%' : sp.recAngle.toFixed(1) + '\u00B0') + '"></label>' +
          '<label class="field"><span>Max rod bend (%)</span><input class="input" id="as-maxbend" type="number" step="0.5" value="' + numv(w, 'as-maxbend', s.defMaxRodBend != null ? s.defMaxRodBend : 0) + '"></label>' +
          '</div>' +
          '<label class="field"><span>Rod length (' + HB.unitLabel(s.units) + ')</span><input class="input" id="as-rodlen" type="number" step="0.1" value="' + numv(w, 'as-rodlen', s.defRodLength != null ? s.defRodLength : 3) + '"></label>' +
          '<p class="hint">Leave the angle blank to use the recommended entry angle — rod 1 then penetrates a straight tan(angle) × rod length from the pit floor.</p>';
      } else if (i === 3) {
        var sp2 = G.startPlan(planStub());
        h = '<label class="field"><span>Run length (' + HB.unitLabel(s.units) + ')</span><input class="input" id="as-run" type="number" step="0.1" value="' + (numv(w, 'as-run', '') === '' ? '' : numv(w, 'as-run', 0)) + '" placeholder="' + (st.entryGPS && st.exitGPS ? 'from GPS ' + runLen() : 'horizontal distance') + '"></label>' +
          '<div class="grid2">' +
          '<label class="field"><span>Product / pipe ⌀ (in)</span><input class="input" id="as-pipe" type="number" step="0.25" value="' + numv(w, 'as-pipe', s.defPipeDia != null ? s.defPipeDia : 9) + '"></label>' +
          '<label class="field"><span>Final hole ⌀ (in)</span><input class="input" id="as-reamer" type="number" step="0.25" value="' + (numv(w, 'as-reamer', '') === '' ? '' : numv(w, 'as-reamer', 0)) + '" placeholder="' + HB.recReamer({ pipeDiameter: numv(w, 'as-pipe', s.defPipeDia != null ? s.defPipeDia : 9) }) + ' rec"></label>' +
          '</div>' +
          '<p class="hint">Clearances are checked against the final (reamed) hole, not the pilot.</p>';
      } else if (i === 4) {
        h = '<div class="grid2">' +
          '<label class="field"><span>Name</span><input class="input" id="as-u-name" placeholder="e.g. 150 sewer main"></label>' +
          '<label class="field"><span>Depth (in)</span><input class="input" id="as-u-depth" type="number" step="0.1"></label>' +
          '</div>' +
          '<div class="grid2">' +
          '<label class="field"><span>Required clearance (' + HB.unitLabel(s.units) + ')</span><input class="input" id="as-u-clear" type="number" step="0.1" value="1"></label>' +
          '<label class="field"><span>Crossing</span><select class="input" id="as-u-side"><option value="under">bore UNDER it</option><option value="over">bore OVER it</option></select></label>' +
          '</div>' +
          '<div class="gps-row"><div class="gps-cell"><b>Position</b><div class="gps-val small" id="as-u-gpsval">not set — enter station</div></div>' +
          '<button class="btn small" data-asugps>Use my location</button></div>' +
          '<label class="field"><span>Station (' + HB.unitLabel(s.units) + ', from rig)</span><input class="input" id="as-u-st" type="number" step="0.1"></label>' +
          '<button class="btn ghost small" data-asuadd>+ Add this crossing</button>' +
          (st.utils.length ? '<div class="ut-list" style="margin-top:8px">' + st.utils.map(function (x) { return '<div class="ut-item"><div class="ut-main"><div class="ut-name">' + HB.esc(x.name) + '</div><div class="ut-sub">station ' + HB.fmt.len(x.station, s.units, 1) + ' · depth ' + HB.fmt.dia(x.depth) + (x.gps ? ' · located' : '') + '</div></div></div>'; }).join('') + '</div>' : '') +
          '<p class="hint">Optional — add as many verified crossings as you like, or skip.</p>';
      } else {
        var b = planStub();
        var sp3 = G.startPlan(b);
        var okAll = sp3.feasible;
        h = '<div class="summary-strip">' +
          si('Run (horiz)', HB.fmt.len(runLen(), s.units, 1)) +
          si('Rods', sp3.rods) +
          si('Entry angle', numv(w, 'as-angle', '') === '' ? (HB.anglePct() ? HB.degToPct(sp3.recAngle).toFixed(1) + '% rec' : sp3.recAngle.toFixed(1) + '\u00B0 rec') : (HB.anglePct() ? HB.degToPct(numv(w, 'as-angle', 0)).toFixed(1) + '%' : numv(w, 'as-angle', 0) + '\u00B0')) +
          si('Projected exit', HB.fmt.len(sp3.projected, s.units, 2)) +
          si('Exit target', HB.fmt.len(G.num(b.plan.exitDepth, 0), s.units, 2)) +
          si('Crossings', st.utils.length) +
          '</div>' +
          (okAll ? '<div class="bend-ok">Plan is workable within the max rod bend — projected depth lands in the exit pit.</div>'
                 : '<div class="bend-warn"><b>Check before drilling:</b> at max rod bend ' + HB.fmt.pct(G.num(b.plan.maxRodBend, 0), 1) + ' the hole projects to ' + HB.fmt.len(sp3.projected, s.units, 2) + ' vs a target of ' + HB.fmt.len(G.num(b.plan.exitDepth, 0), s.units, 2) + '.</div>') +
          '<p class="hint">Creating fills every plan field — you can still adjust anything afterwards on the plan tab.</p>';
      }
      return '<div class="stepper">' + TITLES.map(function (t, k) { return '<span class="step' + (k === i ? ' on' : '') + (k < i ? ' done' : '') + '">' + (k + 1) + ' ' + t + '</span>'; }).join('') + '</div>' + h +
        '<div class="row-btns" style="margin-top:12px">' +
        (i > 0 ? '<button class="btn ghost" data-asback>Back</button>' : '<button class="btn ghost" data-close>Cancel</button>') +
        (i < 5 ? '<button class="btn primary" data-asnext>Next</button>' : '<button class="btn primary" data-ascreate>Create bore</button>') +
        '</div>';
    }

    function create(w) {
      coords(w, 'e'); coords(w, 'x');
      var stub = planStub();
      var b = HB.newBore({ name: 'Assisted bore', _inchUt: true });
      Object.assign(b.plan, stub.plan);
      if (saved['as-run'] !== undefined && saved['as-run'] !== '') b.plan._runManual = true;
      var angV = saved['as-angle'];
      var spc = G.startPlan(b);
      var blankAng = (angV === undefined || angV === '');
      b.plan.entryAngle = blankAng ? null : +(HB.anglePct() ? HB.pctToDeg(G.num(angV, 0)) : G.num(angV, 0)).toFixed(2);
      b.plan.exitAngle = b.plan.entryAngle == null ? null : -b.plan.entryAngle;
      b.utilities = st.utils.slice();
      G.syncAutoTargets(b);
      var created = HB.store.addBore(b);
      HB.closeModal();
      HB.go('#/bore/' + created.id + '?tab=plan');
      HB.toast('Bore created from the assisted plan');
    }

    function render(w) {
      capture(w);
      cur = w;
      var host = w.querySelector('#as-body');
      if (!host) return;
      host.innerHTML = bodyFor(w);
      gpsWire(w);
      var ug = w.querySelector('[data-asugps]');
      if (ug) ug.onclick = function () {
        if (!navigator.geolocation) { HB.toast('Geolocation not supported', 'warn'); return; }
        HB.geoBest(function (pos) {
      if (!pos) { HB.toast('No GPS fix', 'warn'); return; }
          var g = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy) };
          w.querySelector('#as-u-gpsval').textContent = g.lat.toFixed(6) + ', ' + g.lng.toFixed(6) + ' \u00B1' + g.acc + ' m';
          w._asUgps = g;
          if (g.acc > 10) HB.toast('GPS \u00B1' + g.acc + ' m \u2014 weak fix; hold still, re-pin, or type surveyed coords', 'warn', 4000);
          var m = G.stationFromLatLng({ plan: planStub().plan, units: s.units }, g);
          if (m != null) {
            w.querySelector('#as-u-st').value = m.toFixed(1);
            HB.toast('Utility GPS set — station auto-measured');
          } else {
            HB.toast('Utility GPS set — entry GPS missing, station not measured', 'warn');
          }
        });
      };
      var ua = w.querySelector('[data-asuadd]');
      if (ua) ua.onclick = function () {
        var name = w.querySelector('#as-u-name').value.trim();
        if (!name) { HB.toast('Name the crossing first', 'warn'); return; }
        var g = w._asUgps || null;
        var station = parseFloat(w.querySelector('#as-u-st').value);
        if (g && st.entryGPS) { var m = G.stationFromLatLng({ plan: planStub().plan, units: s.units }, g); if (m != null) station = m; }
        var depth = parseFloat(w.querySelector('#as-u-depth').value);
        if (!isFinite(depth)) { HB.toast('Depth required', 'warn'); return; }
        if (!isFinite(station)) { HB.toast('Station required (or pin a GPS)', 'warn'); return; }
        st.utils.push({
          id: HB.uid(), name: name, type: 'other', station: +station.toFixed(1), depth: depth,
          crossing: w.querySelector('#as-u-side').value, cover: G.num(w.querySelector('#as-u-clear').value, 1),
          diameter: 0, note: '', gps: g, radius: 0
        });
        st.utils.sort(function (x, z) { return x.station - z.station; });
        render(w);
      };
      var nb = w.querySelector('[data-asnext]');
      if (nb) nb.onclick = function () { coords(w, 'e'); coords(w, 'x'); st.step++; render(w); };
      var bb = w.querySelector('[data-asback]');
      if (bb) bb.onclick = function () { coords(w, 'e'); coords(w, 'x'); st.step--; render(w); };
      var cb = w.querySelector('[data-ascreate]');
      if (cb) cb.onclick = function () { create(w); };
    }

    HB.modal({
      title: 'Assisted plan',
      width: '560px',
      body: '<div id="as-body"></div>',
      footer: '',
      onOpen: function (w) { render(w); }
    });
  };

  HB.store = {
    data: null,
    load: function () {
      try {
        var raw = localStorage.getItem(KEY);
        this.data = raw ? JSON.parse(raw) : defaults();
      } catch (e) { this.data = defaults(); }
      if (!this.data || !this.data.bores) this.data = defaults();
      if (!this.data.settings) this.data.settings = defaults().settings;
      // units factory-default flip: old installs started in metres; the app
      // now defaults to feet. Migrate once unless the user chose metres.
      var st = this.data.settings;
      if (st.units === 'm' && st._unitsUntouched !== false) st.units = 'ft';
      st._unitsUntouched = false;
      migrate(this.data);
      return this.data;
    },
    save: function () {
      try {
        localStorage.setItem(KEY, JSON.stringify(this.data));
        return true;
      } catch (e) {
        HB.toast('Storage full — try deleting old bores or exporting a backup', 'warn', 5000);
        return false;
      }
    },
    bores: function () { return this.data.bores.slice().sort(function (a, b) { return (b.created || 0) - (a.created || 0); }); },
    getBore: function (id) { return this.data.bores.find(function (b) { return b.id === id; }); },
    addBore: function (b) { this.data.bores.push(b); this.save(); return b; },
    updateBore: function (b) { b.updated = Date.now(); this.save(); },
    removeBore: function (id) {
      this.data.bores = this.data.bores.filter(function (b) { return b.id !== id; });
      this.save();
    }
  };

  /* ---------------- bore factory ---------------- */

  // angle readout: percent-first (default) or degrees
  HB.anglePct = function () { return (HB.store.data.settings || {}).anglePct !== false; };
  HB.version = '2026.12.16.23';   // shown in Settings → diagnostics; check it when "nothing changed"
  // fresh, high-accuracy fixes only — never a cached low-accuracy one
  HB.geoOpts = function () { return { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }; };

  // Accuracy-first pin helper: watchPosition samples for up to ~4.5 s, keep
  // the fixes near the best accuracy seen and AVERAGE them (kills single-fix
  // jitter), and return early the moment a fix is strong (≤4 m). Falls back
  // to one getCurrentPosition when watch is unavailable. cb gets a position
  // object shaped like the geolocation callback ({coords:{...}}) or null.
  HB.geoBest = function (cb, opts) {
    opts = opts || {};
    var good = opts.good != null ? opts.good : 4, ms = opts.ms || 4500;
    if (!navigator.geolocation || !navigator.geolocation.getCurrentPosition) { cb(null); return; }
    var done = false, wid = null, best = null, samples = [];
    function finish() {
      if (done) return; done = true;
      try { if (wid != null) navigator.geolocation.clearWatch(wid); } catch (e) { /* noop */ }
      if (!samples.length) { cb(null); return; }
      var keep = samples.filter(function (s) { return s.acc <= Math.max(best * 1.6, 4); });
      var lat = 0, lng = 0, acc = 0;
      keep.forEach(function (s) { lat += s.lat; lng += s.lng; acc += s.acc; });
      cb({ coords: { latitude: lat / keep.length, longitude: lng / keep.length, accuracy: acc / keep.length } });
    }
    function onFix(pos) {
      var c = pos && pos.coords;
      if (!c || !isFinite(c.latitude) || !isFinite(c.longitude)) return;
      var a = isFinite(c.accuracy) && c.accuracy > 0 ? c.accuracy : 60;
      samples.push({ lat: c.latitude, lng: c.longitude, acc: a });
      best = best == null ? a : Math.min(best, a);
      if (best <= good) finish();               // strong fix — don't make the field wait
    }
    try { wid = navigator.geolocation.watchPosition(onFix, finish, HB.geoOpts()); }
    catch (e) { wid = null; navigator.geolocation.getCurrentPosition(onFix, finish, HB.geoOpts()); }
    setTimeout(function () {
      if (!done && wid == null) navigator.geolocation.getCurrentPosition(onFix, finish, HB.geoOpts());
      finish();
    }, ms);
  };
  // recommended final-hole size: 1.5× the product ⌀ (rounded to ½ in)
  HB.recReamer = function (plan) {
    var p = G.num(plan.pipeDiameter, 0);
    return p > 0 ? Math.round(p * 1.5 * 2) / 2 : 0;
  };
  HB.degToPct = function (deg) { return Math.tan(deg * Math.PI / 180) * 100; };
  HB.pctToDeg = function (p) { return Math.atan(p / 100) * 180 / Math.PI; };

  HB.newBore = function (seed) {
    var s = HB.store.data.settings;
    var b = {
      id: HB.uid(),
      name: (seed && seed.name) || 'New bore',
      site: (seed && seed.site) || s.defaultSite || '',
      customer: (seed && seed.customer) || '',
      date: (seed && seed.date) || new Date().toISOString().slice(0, 10),
      rig: (seed && seed.rig) || '',
      operator: (seed && seed.operator) || '',
      ticket: (seed && seed.ticket) || '',
      status: 'planned',
      units: s.units,
      plan: {
        rodLength: s.defRodLength != null ? s.defRodLength : 3,
        horizontalLength: 100,
        entryDepth: 2,
        exitDepth: 6,
        entryAngle: null,      // blank = follow the app recommendation
        exitAngle: null,
        pipeDiameter: s.defPipeDia != null ? s.defPipeDia : 9,        // inches
        reamerDiameter: null,  // blank = recommended (1.5× pipe ⌀)
        maxRodBend: s.defMaxRodBend != null ? s.defMaxRodBend : 0,    // % — 0 = off
        product: '',
        entryGPS: null,
        exitGPS: null
      },
      rods: [],
      utilities: [],
      targets: [],
      reaming: [],
      mud: [],
      notes: '',
      photos: [],
      _inchDia: true,
      created: Date.now(),
      updated: Date.now()
    };
    if (seed) Object.keys(seed).forEach(function (k) {
      if (k === 'plan') Object.assign(b.plan, seed.plan);
      else b[k] = seed[k];
    });
    return b;
  };

  /* ---------------- toast / modal ---------------- */

  HB.toast = function (msg, kind, ms) {
    var host = HB.$('#toast-root');
    if (!host) return;
    var t = document.createElement('div');
    t.className = 'toast toast-' + (kind || 'info');
    t.innerHTML = '<span>' + HB.esc(msg) + '</span>';
    host.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('show'); });
    setTimeout(function () {
      t.classList.remove('show');
      setTimeout(function () { t.remove(); }, 300);
    }, ms || 2600);
  };

  HB.modal = function (opts) {
    HB.closeModal();
    var wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.id = 'modal-root';
    wrap.innerHTML =
      '<div class="modal-card" style="' + (opts.width ? 'max-width:' + opts.width : '') + '">' +
        (opts.title ? '<div class="modal-head"><h3>' + HB.esc(opts.title) + '</h3>' +
          '<button class="icon-btn" data-close aria-label="Close">\u2715</button></div>' : '') +
        '<div class="modal-body">' + opts.body + '</div>' +
        (opts.footer ? '<div class="modal-foot">' + opts.footer + '</div>' : '') +
      '</div>';
    document.body.appendChild(wrap);
    HB._modalEl = wrap;   // track the live modal so closeModal never grabs a stale duplicate
    requestAnimationFrame(function () { wrap.classList.add('show'); });
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap || e.target.closest('[data-close]')) HB.closeModal();
    });
    document.addEventListener('keydown', function onKey(e) {
      if (e.key === 'Escape') { HB.closeModal(); document.removeEventListener('keydown', onKey); }
    });
    HB._modalOnClose = opts.onClose || null;
    if (opts.onOpen) opts.onOpen(wrap);
    return wrap;
  };

  HB.closeModal = function () {
    var m = HB._modalEl;
    if (m) {
      HB._modalEl = null;
      m.classList.remove('show');
      var f = HB._modalOnClose; HB._modalOnClose = null;
      if (f) { try { f(); } catch (e) {} }
      setTimeout(function () { m.remove(); }, 180);
    }
  };

  HB.ask = function (title, msg) {
    return new Promise(function (resolve) {
      var m = HB.modal({
        title: title,
        body: '<p class="muted">' + HB.esc(msg) + '</p>',
        footer: '<button class="btn ghost" data-no>Cancel</button>' +
                '<button class="btn danger" data-yes>Confirm</button>',
        onOpen: function (w) {
          w.querySelector('[data-yes]').onclick = function () { HB.closeModal(); resolve(true); };
          w.querySelector('[data-no]').onclick = function () { HB.closeModal(); resolve(false); };
        }
      });
    });
  };

  /* ---------------- router ---------------- */

  HB.route = function () {
    var h = location.hash || '#/';
    var m = h.match(/^#\/bore\/([^?]+)(?:\?(.*))?$/);
    try {
      if (m) {
        var bore = HB.store.getBore(m[1]);
        if (!bore) { location.hash = '#/'; return; }
        var params = {};
        (m[2] || '').split('&').forEach(function (kv) {
          var p = kv.split('='); if (p[0]) params[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
        });
        HB.renderBore(bore, params);
      } else {
        HB.renderDashboard();
      }
    } catch (e) {
      // never leave the view blank — show an error card with a way home
      var v = HB.$('#view');
      if (v) v.innerHTML = '<div class="empty"><div class="empty-ico">\u26A0</div><h2>Something went wrong</h2>' +
        '<p class="muted">' + HB.esc(e && e.message ? e.message : String(e)) + '</p>' +
        '<div class="empty-actions"><button class="btn primary" data-home>Go to dashboard</button></div></div>';
      var hb = HB.$('[data-home]'); if (hb) hb.onclick = function () { location.hash = '#/'; };
      if (window.console) console.error(e);
    }
  };

  HB.go = function (hash) { location.hash = hash; };
  HB.rerender = function () { HB.route(); };

  /* ---------------- dashboard ---------------- */

  HB.renderDashboard = function () {
    var view = HB.$('#view');
    var bores = HB.store.bores();
    var q = (HB._dashQuery || '').toLowerCase();
    var fs = HB._dashFilter || 'all';

    var filtered = bores.filter(function (b) {
      if (fs !== 'all' && b.status !== fs) return false;
      if (!q) return true;
      return (b.name + ' ' + b.site + ' ' + b.customer + ' ' + b.rig).toLowerCase().indexOf(q) >= 0;
    });

    var totM = 0, done = 0, drilling = 0;
    bores.forEach(function (b) {
      totM += G.alongHoleLength(b.plan);
      if (b.status === 'complete') done++;
      if (b.status === 'drilling') drilling++;
    });

    var cards = filtered.map(function (b) {
      var p = G.progress(b);
      var st = HB.STATUS[b.status] || HB.STATUS.planned;
      return '' +
        '<article class="bore-card" data-open="' + b.id + '" tabindex="0">' +
          '<div class="bc-top">' +
            '<span class="badge" style="--c:' + st.color + '">' + st.label + '</span>' +
            '<span class="bc-date">' + HB.fmt.date(b.date) + '</span>' +
          '</div>' +
          '<h3 class="bc-name">' + HB.esc(b.name) + '</h3>' +
          '<div class="bc-site">' + (b.site ? HB.esc(b.site) : '<span class="muted">No site</span>') + '</div>' +
          '<div class="bc-stats">' +
            '<div><b>' + HB.fmt.len(p.horizontal, b.units, 0) + '</b><span>run</span></div>' +
            '<div><b>' + HB.fmt.num(p.alongHole, 0) + '</b><span>' + HB.unitLabel(b.units) + ' hole</span></div>' +
            '<div><b>' + p.rodCount + '</b><span>rods</span></div>' +
          '</div>' +
          '<div class="progress"><div class="progress-bar" style="width:' + p.pct + '%"></div></div>' +
          '<div class="bc-foot"><span>' + HB.fmt.pct(p.pct) + ' complete</span>' +
            '<span class="bc-actions">' +
              '<button class="icon-btn" data-dup="' + b.id + '" title="Duplicate">\u2398</button>' +
              '<button class="icon-btn" data-del="' + b.id + '" title="Delete">\u2715</button>' +
            '</span>' +
          '</div>' +
        '</article>';
    }).join('');

    view.innerHTML = '' +
      '<section class="dash">' +
        '<div class="stats-strip">' +
          statCard(bores.length, 'Bores') +
          statCard(drilling, 'Drilling') +
          statCard(done, 'Complete') +
          statCard(HB.fmt.num(totM, 0) + ' ' + HB.unitLabel(HB.store.data.settings.units), 'Total hole') +
        '</div>' +
        '<div class="dash-tools">' +
          '<input id="dash-q" class="input" type="search" placeholder="Search bores, sites, rigs\u2026" value="' + HB.esc(HB._dashQuery || '') + '">' +
          '<div class="seg" id="dash-filter">' +
            ['all', 'drilling', 'complete', 'planned', 'aborted'].map(function (f) {
              return '<button data-f="' + f + '" class="' + (fs === f ? 'on' : '') + '">' + f + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +
        (filtered.length
          ? '<div class="bore-grid">' + cards + '</div>'
          : '<div class="empty">' +
              '<div class="empty-ico">\u26CF</div>' +
              '<h2>' + (bores.length ? 'No bores match' : 'No bores yet') + '</h2>' +
              '<p class="muted">' + (bores.length ? 'Try a different search or filter.' : 'Start your first HDD bore, or load some demo data to look around.') + '</p>' +
              (bores.length ? '' : '<div class="empty-actions">' +
                '<button class="btn primary" data-new>New bore</button>' +
                '<button class="btn ghost" data-demo>Load demo data</button></div>') +
            '</div>') +
      '</section>';

    // wire up
    HB.$('#dash-q').addEventListener('input', function (e) {
      HB._dashQuery = e.target.value;
      var pos = e.target.selectionStart;
      HB.renderDashboard();
      var nq = HB.$('#dash-q'); nq.focus(); nq.setSelectionRange(pos, pos);
    });
    // delegated listeners bind to #view, which persists across renders —
    // wire them ONCE or they accumulate (each extra copy re-fires the click)
    if (!view._hbWired) {
      view._hbWired = true;
      HB.on(view, 'click', '[data-f]', function (e, t) { HB._dashFilter = t.dataset.f; HB.renderDashboard(); });
      HB.on(view, 'click', '[data-open]', function (e, t) {
        if (e.target.closest('[data-dup],[data-del]')) return;
        HB.go('#/bore/' + t.dataset.open);
      });
      HB.on(view, 'keydown', '.bore-card', function (e, t) {
        if (e.key === 'Enter') HB.go('#/bore/' + t.dataset.open);
      });
      HB.on(view, 'click', '[data-dup]', function (e, t) {
        var src = HB.store.getBore(t.dataset.dup);
        var copy = HB.newBore(JSON.parse(JSON.stringify(src)));
        copy.id = HB.uid(); copy.name = src.name + ' (copy)';
        copy.rods = []; copy.mud = []; copy.created = Date.now(); copy.updated = Date.now();
        copy.status = 'planned';
        HB.store.addBore(copy); HB.toast('Duplicated'); HB.renderDashboard();
      });
      HB.on(view, 'click', '[data-del]', function (e, t) {
        var b = HB.store.getBore(t.dataset.del);
        HB.ask('Delete bore', 'Delete "' + b.name + '"? This cannot be undone.').then(function (yes) {
          if (yes) { HB.store.removeBore(b.id); HB.toast('Deleted'); HB.renderDashboard(); }
        });
      });
      HB.on(view, 'click', '[data-new]', function () { createBoreFlow(); });
      HB.on(view, 'click', '[data-demo]', function () { seedDemo(); });
    }

    document.title = 'HDD Bore — dashboard';
  };

  function statCard(value, label) {
    return '<div class="stat-card"><div class="stat-v">' + HB.esc(value) + '</div><div class="stat-l">' + label + '</div></div>';
  }

  function createBoreFlow() {
    var u = HB.store.data.settings.units;
    HB.modal({
      title: 'New bore',
      body: '' +
        '<label class="field"><span>Bore name *</span><input class="input" id="nb-name" placeholder="e.g. Creek crossing #1" value=""></label>' +
        '<label class="field"><span>Site / location</span><input class="input" id="nb-site" value="' + HB.esc(HB.store.data.settings.defaultSite) + '"></label>' +
        '<div class="grid2">' +
          '<label class="field"><span>Date</span><input class="input" id="nb-date" type="date" value="' + new Date().toISOString().slice(0, 10) + '"></label>' +
          '<label class="field"><span>Run length (' + HB.unitLabel(u) + ')</span><input class="input" id="nb-len" type="number" step="1" value="100"></label>' +
        '</div>' +
        '<div class="grid2">' +
          '<label class="field"><span>Entry pit depth (' + HB.unitLabel(u) + ')</span><input class="input" id="nb-ed" type="number" step="0.1" value="2"></label>' +
          '<label class="field"><span>Exit depth (' + HB.unitLabel(u) + ')</span><input class="input" id="nb-xd" type="number" step="0.1" value="6"></label>' +
        '</div>',
      footer: '<button class="btn ghost" data-close>Cancel</button><button class="btn primary" data-create>Create bore</button>',
      onOpen: function (w) {
        w.querySelector('#nb-name').focus();
        w.querySelector('[data-create]').onclick = function () {
          var name = w.querySelector('#nb-name').value.trim() || 'Untitled bore';
          var b = HB.newBore({
            name: name,
            site: w.querySelector('#nb-site').value.trim(),
            date: w.querySelector('#nb-date').value,
          });
          b.plan.horizontalLength = G.num(w.querySelector('#nb-len').value, 100);
          b.plan.entryDepth = G.num(w.querySelector('#nb-ed').value, 2);
          b.plan.exitDepth = G.num(w.querySelector('#nb-xd').value, 6);
          HB.store.addBore(b);
          HB.closeModal();
          HB.go('#/bore/' + b.id + '?tab=plan');
        };
      }
    });
  }
  HB.createBoreFlow = createBoreFlow;

  /* ---------------- settings ---------------- */

  HB.openSettings = function () {
    var s = HB.store.data.settings;
    HB.modal({
      title: 'Settings',
      body: '' +
        '<label class="field"><span>Units</span><select class="input" id="st-units">' +
          '<option value="ft"' + (s.units === 'ft' ? ' selected' : '') + '>Feet (ft)</option>' +
          '<option value="m"' + (s.units === 'm' ? ' selected' : '') + '>Metres (m)</option>' +
        '</select></label>' +
        '<label class="field"><span>Theme</span><select class="input" id="st-theme">' +
          '<option value="auto"' + (!s.theme || s.theme === 'auto' ? ' selected' : '') + '>Auto (match device)</option>' +
          '<option value="light"' + (s.theme === 'light' ? ' selected' : '') + '>Light</option>' +
          '<option value="dark"' + (s.theme === 'dark' ? ' selected' : '') + '>Dark</option>' +
        '</select></label>' +
        '<label class="field"><span>Angle readout</span><select class="input" id="st-angle">' +
          '<option value="pct"' + (s.anglePct !== false ? ' selected' : '') + '>Percent (priority)</option>' +
          '<option value="deg"' + (s.anglePct === false ? ' selected' : '') + '>Degrees</option>' +
        '</select></label>' +
        '<label class="field"><span>Default contractor / company</span><input class="input" id="st-co" value="' + HB.esc(s.contractor) + '"></label>' +
        '<label class="field"><span>Default site</span><input class="input" id="st-site" value="' + HB.esc(s.defaultSite) + '"></label>' +
        '<hr>' +
        '<p class="hint" style="margin:0 0 6px">Pre-filled on every new bore (rod length in the units above):</p>' +
        '<label class="field"><span>Default rod length</span><input class="input" id="st-rodlen" type="number" step="0.1" value="' + (s.defRodLength == null ? '' : s.defRodLength) + '" placeholder="e.g. 30"></label>' +
        '<label class="field"><span>Default max rod bend (%)</span><input class="input" id="st-bend" type="number" step="0.5" value="' + (s.defMaxRodBend == null ? '' : s.defMaxRodBend) + '" placeholder="0 = off"></label>' +
        '<label class="field"><span>Default product / pipe \u2300 (in)</span><input class="input" id="st-pipe" type="number" step="0.25" value="' + (s.defPipeDia == null ? '' : s.defPipeDia) + '" placeholder="e.g. 12"></label>' +
        '<hr>' +
        '<label class="field"><span>Default map imagery</span><select class="input" id="st-img">' +
          '<option value="satellite"' + (s.imagery === 'satellite' ? ' selected' : '') + '>Satellite (SkyView / Esri)</option>' +
          '<option value="topo"' + (s.imagery === 'topo' ? ' selected' : '') + '>Topographic</option>' +
          '<option value="street"' + (s.imagery === 'street' ? ' selected' : '') + '>Street</option>' +
        '</select></label>' +
        '<hr>' +
        '<div class="row-btns">' +
          '<button class="btn ghost" id="st-export">\u2B07 Export backup (JSON)</button>' +
          '<label class="btn ghost">\u2B06 Import backup<input type="file" id="st-import" accept="application/json" hidden></label>' +
          '<button class="btn ghost danger-text" id="st-wipe">Reset all data</button>' +
        '</div>' +
        '<div class="row-btns" style="margin-top:10px">' +
          '<button class="btn ghost" id="st-install">\u2B73 Install app</button>' +
          '<a class="btn ghost" href="hddbore-standalone.html" download>\u2B73 App file (1 HTML)</a>' +
        '</div>' +
        '<p class="hint" id="st-install-hint"' + (HB._installEvt ? ' hidden' : '') + '>Install from your browser: on iPhone/iPad tap <b>Share \u2192 Add to Home Screen</b>; on Android/desktop look for the install icon in the address bar or the browser menu.</p>' +
        '<p class="hint" id="st-diag" style="margin-top:8px;opacity:.75"></p>' +
        '<p class="hint" style="margin-top:6px">URL bar says <b>not secure</b>? ' +
          '<a href="trust.mobileconfig" target="_blank" rel="noopener">iPhone: install the CA profile</a> ' +
          '(then Settings \u2192 General \u2192 About \u2192 Certificate Trust Settings \u2192 on) \u00B7 ' +
          '<a href="ca.crt" target="_blank" rel="noopener">Android / desktop: ca.crt</a> ' +
          '(download fresh, install as a <b>CA certificate</b>, then force-stop the browser). ' +
          'In the phone\u2019s cert list the entry must be named <b>\u201CHDD Bore Local CA\u201D</b> \u2014 ' +
          'delete any older \u201CHDD Bore\u201D entry left from a previous download.</p>',
      footer: '<button class="btn primary" data-close>Done</button>',
      onOpen: function (w) {
        w.querySelector('#st-units').onchange = function (e) { s.units = e.target.value; s._unitsUntouched = false; HB.store.save(); };
        w.querySelector('#st-theme').onchange = function (e) {
          s.theme = e.target.value === 'auto' ? null : e.target.value;
          HB.store.save();
          HB.theme.apply();
        };
        w.querySelector('#st-co').onchange = function (e) { s.contractor = e.target.value; HB.store.save(); };
        w.querySelector('#st-angle').onchange = function (e) { s.anglePct = e.target.value === 'pct'; HB.store.save(); };
        w.querySelector('#st-site').onchange = function (e) { s.defaultSite = e.target.value; HB.store.save(); };
        w.querySelector('#st-rodlen').onchange = function (e) { s.defRodLength = e.target.value === '' ? null : parseFloat(e.target.value); HB.store.save(); };
        w.querySelector('#st-bend').onchange = function (e) { s.defMaxRodBend = e.target.value === '' ? null : parseFloat(e.target.value); HB.store.save(); };
        w.querySelector('#st-pipe').onchange = function (e) { s.defPipeDia = e.target.value === '' ? null : parseFloat(e.target.value); HB.store.save(); };
        w.querySelector('#st-img').onchange = function (e) { s.imagery = e.target.value; HB.store.save(); };
        w.querySelector('#st-export').onclick = exportJSON;
        w.querySelector('#st-import').onchange = importJSON;
        var inst = w.querySelector('#st-install');
        if (inst) inst.onclick = function () { HB.promptInstall(); };
        syncInstallBtn();
        // device-side install diagnostics — tells us why a browser won't offer install
        var diag = w.querySelector('#st-diag');
        function setDiag(swState) {
          if (!diag) return;
          diag.textContent = [
            'secure: ' + (window.isSecureContext ? 'yes' : 'NO'),
            'standalone: ' + (HB.installState() === 'installed' ? 'yes' : 'no'),
            'service worker: ' + swState,
            'install prompt: ' + (HB._installEvt ? 'fired' : 'not fired'),
            'build: ' + HB.version
          ].join('  \u00B7  ');
        }
        setDiag(navigator.serviceWorker ? '\u2026' : 'unsupported');
        if (window.fetch) {
          fetch('manifest.webmanifest').then(function (r) { return r.json(); }).then(function (m) {
            if (diag) diag.textContent += '  \u00B7  manifest icons: ' + (m.icons || []).length;
          }).catch(function () {});
        }
        if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
          navigator.serviceWorker.getRegistration().then(function (reg) {
            setDiag(reg && reg.active ? 'active' : (reg ? 'registered' : 'none'));
          }).catch(function () { setDiag('error'); });
        }
        w.querySelector('#st-wipe').onclick = function () {
          HB.ask('Reset everything', 'Delete all bores and settings?').then(function (y) {
            if (y) { HB.store.data = defaults(); HB.store.save(); HB.closeModal(); HB.rerender(); }
          });
        };
      }
    });
  };

  function exportJSON() {
    var blob = new Blob([JSON.stringify(HB.store.data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'hddbore-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
    HB.toast('Backup exported');
  }

  function importJSON(e) {
    var file = e.target.files[0];
    if (!file) return;
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var data = JSON.parse(rd.result);
        if (!data.bores) throw new Error('bad file');
        HB.store.data = data;
        HB.store.save();
        HB.closeModal();
        HB.toast('Imported ' + data.bores.length + ' bores');
        HB.rerender();
      } catch (err) { HB.toast('Could not read that file', 'warn'); }
    };
    rd.readAsText(file);
  }

  HB.exportJSON = exportJSON;

  /* ---------------- CSV export ---------------- */

  HB.exportCSV = function (bore) {
    var u = bore.units;
    var rows = [
      ['HDD Bore Log'],
      ['Bore', bore.name], ['Site', bore.site], ['Date', bore.date],
      ['Rig', bore.rig], ['Operator', bore.operator], ['Status', bore.status],
      ['Units', HB.unitLabel(u)],
      ['Rod length', G.num(bore.plan.rodLength, 0)],
      ['Run length (horiz.)', G.num(bore.plan.horizontalLength, 0)],
      ['Hole length', G.num(G.alongHoleLength(bore.plan), 2)],
      ['Entry pit depth', G.num(bore.plan.entryDepth, 0)],
      ['Exit depth', G.num(bore.plan.exitDepth, 0)],
      ['Pipe diameter (in)', G.num(bore.plan.pipeDiameter, 0)],
      ['Reamer diameter (in)', G.num(bore.plan.reamerDiameter, 0)],
      ['Max rod bend (%)', G.num(bore.plan.maxRodBend, 0)],
      []
    ];
    rows.push(['Rod', 'Station (' + HB.unitLabel(u) + ')', 'Planned depth', 'Logged depth',
      'Variance', 'Inclination (deg)', 'Bend %', 'Bore %', 'Depth %', 'Note', 'Time']);
    G.computeRods(bore).forEach(function (r) {
      if (!r.logged) return;
      rows.push([
        r.n, G.num(r.station, 1), G.num(r.planned, 2), G.num(r.depth, 2),
        r.variance == null ? '' : G.num(r.variance, 2),
        r.inclination == null ? '' : G.num(r.inclination, 1),
        r.bendPct == null ? '' : G.num(r.bendPct, 1),
        G.num(r.borePct, 1), G.num(r.depthPct, 1),
        (r.logged.note || ''), r.logged.ts ? new Date(r.logged.ts).toLocaleString() : ''
      ]);
    });
    if (bore.utilities.length) {
      rows.push([], ['Utilities']);
      rows.push(['Name', 'Type', 'Station', 'Utility depth', 'Crossing', 'Cover',
        'Bore depth', 'Required bore depth', 'Clearance', 'Status', 'Diameter (in)', 'GPS']);
      bore.utilities.forEach(function (ut) {
        var c = G.utilityCover(bore, ut);
        rows.push([ut.name, ut.type, G.num(ut.station, 1), G.num(ut.depth, 2),
          c.crossing, G.num(c.cover, 2), G.num(c.boreDepth, 2), G.num(c.requiredBoreDepth, 2),
          G.num(c.clearance, 2), c.status, G.num(ut.diameter, 0),
          ut.gps ? (ut.gps.lat.toFixed(5) + ', ' + ut.gps.lng.toFixed(5)) : '']);
      });
    }
    if (bore.reaming && bore.reaming.length) {
      var pipeD = G.num(bore.plan.pipeDiameter, 0);
      rows.push([], ['Reaming stages']);
      rows.push(['Stage', 'Reamer \u2300 (in)', 'Type', '\u00D7 pipe', 'Rod', 'Date', 'Note']);
      bore.reaming.slice().sort(function (a, z) { return a.diameter - z.diameter; }).forEach(function (s, i) {
        rows.push([i + 1, G.num(s.diameter, 2), s.type, pipeD > 0 ? G.num(s.diameter / pipeD, 2) : '', s.rod || '', s.date || '', s.note || '']);
      });
    }
    if (bore.mud && bore.mud.length) {
      rows.push([], ['Mud / fluid log']);
      rows.push(['Rod', 'Fluid', 'SG', 'Viscosity (s)', 'Volume (m3)', 'Additives', 'Note', 'Date']);
      bore.mud.slice().sort(function (a, z) { return (a.ts || 0) - (z.ts || 0); }).forEach(function (m) {
        rows.push([m.rod || '', m.fluid, m.sg || '', m.viscosity || '', m.volume || '', m.additives || '', m.note || '', m.ts ? new Date(m.ts).toLocaleDateString() : '']);
      });
    }
    var csv = rows.map(function (r) {
      return r.map(function (c) {
        c = String(c == null ? '' : c);
        return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      }).join(',');
    }).join('\n');
    var blob = new Blob([csv], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = bore.name.replace(/[^\w]+/g, '-').toLowerCase() + '-log.csv';
    a.click();
    URL.revokeObjectURL(a.href);
    HB.toast('CSV exported');
  };

  /* ---------------- demo seed ---------------- */

  var DEMO_ORIGIN = { lat: -33.9798, lng: 151.1745 };   // Sydney fallback anchor
  var DEMO_B1_EXIT = { lat: -33.9721, lng: 151.1852 };
  var DEMO_B2_ENTRY = { lat: -33.8836, lng: 151.1982 };
  var DEMO_B2_EXIT = { lat: -33.879, lng: 151.2065 };

  function seedDemo() {
    // Demo bores are modelled around a Sydney anchor. If the device gives a
    // quick GPS fix we translate both bores there so the demo sits where you
    // actually are; otherwise we fall back to the Sydney positions.
    var done = false;
    function place(origin) {
      if (done) return;
      done = true;
      var dLat = origin.lat - DEMO_ORIGIN.lat, dLng = origin.lng - DEMO_ORIGIN.lng;
      function pt(g) { return { lat: +(g.lat + dLat).toFixed(6), lng: +(g.lng + dLng).toFixed(6) }; }
      var anchored = origin !== DEMO_ORIGIN;

      var b1 = HB.newBore({
        _inchUt: true, _demo: true,
        name: 'Georges River crossing',
        site: 'Sans Souci Creek',
        customer: 'Sydney Water',
        date: new Date(Date.now() - 86400000 * 3).toISOString().slice(0, 10),
        rig: 'Vermeer 5520',
        operator: 'J. Nguyen',
        status: 'drilling',
        plan: {
          rodLength: 3, horizontalLength: 140, entryDepth: 0.8, exitDepth: 9,
          entryAngle: 8, exitAngle: -8, pipeDiameter: 12, reamerDiameter: 24, maxRodBend: 8,
          product: 'DN315 PE100',
          entryGPS: pt(DEMO_ORIGIN),
          exitGPS: pt(DEMO_B1_EXIT)
        },
        utilities: [
          { id: HB.uid(), name: '150 sewer main', type: 'sewer', station: 55, depth: 66, diameter: 6, crossing: 'under', cover: 1.2, note: 'Live' },
          { id: HB.uid(), name: 'DN90 gas', type: 'gas', station: 88, depth: 86, diameter: 3.5, crossing: 'under', cover: 1.0 },
          { id: HB.uid(), name: '11kV HA cable', type: 'power', station: 30, depth: 36, diameter: 4, crossing: 'under', cover: 1.5 }
        ],
        notes: 'Steer through limestone near rod 30. Mud losses after rod 25 — added Xanthum.'
      });
      // log a realistic partial drive
      [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 22, 26, 30].forEach(function (n, i) {
        var d = G.plannedDepthAtStation(b1.plan, n * 3) + (Math.sin(i) * 0.25);
        b1.rods.push({ n: n, depth: +d.toFixed(2), note: i === 4 ? 'Slight drift east' : '', ts: Date.now() - (30 - i) * 600000 });
      });
      b1.reaming = [
        { id: HB.uid(), diameter: 6, type: 'pilot', rod: 6, date: b1.date, note: 'Pilot hole \u2014 steer through limestone' },
        { id: HB.uid(), diameter: 12, type: 'preream', rod: 18, date: b1.date, note: 'First pre-ream' },
        { id: HB.uid(), diameter: 24, type: 'final', rod: null, date: '', note: 'Final ream \u2014 pending pull-back' }
      ];
      b1.mud = [
        { id: HB.uid(), rod: 5, fluid: 'bentonite', sg: 1.08, viscosity: 45, volume: 2, additives: '', note: 'Initial mud circulations', ts: Date.now() - 8 * 3600000 },
        { id: HB.uid(), rod: 18, fluid: 'mix', sg: 1.10, viscosity: 50, volume: 1.5, additives: 'xanthan', note: 'Thickened for hole stability', ts: Date.now() - 5 * 3600000 },
        { id: HB.uid(), rod: 25, fluid: 'polymer', sg: 1.09, viscosity: 55, volume: 3, additives: 'xanthan, caustic', note: 'Losses to formation \u2014 added xanthum', ts: Date.now() - 2 * 3600000 }
      ];
      b1.utilities.forEach(function (ut) { var ll = G.stationToLatLng(b1, ut.station); if (ll) ut.gps = { lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) }; });

      var b2 = HB.newBore({
        _inchUt: true, _demo: true,
        name: 'Princes Hwy casing',
        site: 'Ultimo',
        customer: 'Transport NSW',
        date: new Date(Date.now() - 86400000 * 12).toISOString().slice(0, 10),
        rig: 'Terratec 120x220',
        operator: 'M. Doyle',
        status: 'complete',
        plan: {
          rodLength: 3, horizontalLength: 95, entryDepth: 0.8, exitDepth: 7.5,
          entryAngle: 8, exitAngle: -8, pipeDiameter: 21, reamerDiameter: 30, maxRodBend: 9,
          product: 'DN525 steel casing',
          entryGPS: pt(DEMO_B2_ENTRY),
          exitGPS: pt(DEMO_B2_EXIT)
        },
        utilities: [
          { id: HB.uid(), name: 'Stormwater', type: 'storm', station: 40, depth: 48, diameter: 15, crossing: 'under', cover: 1.5 },
          { id: HB.uid(), name: 'Telstra duct', type: 'telecom', station: 62, depth: 72, diameter: 4.3, crossing: 'under', cover: 1.0 }
        ],
        notes: 'Cased the full highway. Reamed in 3 passes.'
      });
      for (var n = 1; n <= 32; n++) {
        b2.rods.push({ n: n, depth: +(G.plannedDepthAtStation(b2.plan, n * 3) + Math.cos(n) * 0.12).toFixed(2), ts: Date.now() - (32 - n) * 900000 });
      }
      b2.reaming = [
        { id: HB.uid(), diameter: 8, type: 'pilot', rod: 10, date: b2.date, note: '' },
        { id: HB.uid(), diameter: 16, type: 'preream', rod: 22, date: b2.date, note: '' },
        { id: HB.uid(), diameter: 30, type: 'final', rod: 32, date: b2.date, note: 'Final ream complete' }
      ];
      b2.mud = [
        { id: HB.uid(), rod: 8, fluid: 'bentonite', sg: 1.06, viscosity: 40, volume: 4, additives: '', note: '', ts: Date.now() - 20 * 3600000 },
        { id: HB.uid(), rod: 20, fluid: 'bentonite', sg: 1.08, viscosity: 45, volume: 5, additives: '', note: 'Good returns', ts: Date.now() - 12 * 3600000 },
        { id: HB.uid(), rod: 32, fluid: 'mix', sg: 1.10, viscosity: 50, volume: 4.5, additives: 'polymer', note: 'Pull-back lubricity', ts: Date.now() - 6 * 3600000 }
      ];
      b2.utilities.forEach(function (ut) { var ll = G.stationToLatLng(b2, ut.station); if (ll) ut.gps = { lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) }; });

      HB.store.addBore(b1);
      HB.store.addBore(b2);
      HB.toast(anchored ? 'Demo data loaded \u2014 placed near your location' : 'Demo data loaded');
      HB.rerender();
    }

    if (navigator.geolocation && navigator.geolocation.getCurrentPosition) {
      navigator.geolocation.getCurrentPosition(
        function (pos) { place({ lat: pos.coords.latitude, lng: pos.coords.longitude }); },
        function () { place(DEMO_ORIGIN); },
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 600000 }
      );
      setTimeout(function () { place(DEMO_ORIGIN); }, 4500);   // in case geolocation never calls back
    } else {
      place(DEMO_ORIGIN);
    }
  }
  HB.seedDemo = seedDemo;

  /* ---------------- theme (light / dark / auto) ---------------- */

  HB.theme = {
    // 'light' | 'dark' — falls back to the OS preference when settings.theme is null/'auto'
    resolved: function () {
      var t = (HB.store.data.settings || {}).theme;
      if (t === 'dark' || t === 'light') return t;
      var mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
      return (mq && mq.matches) ? 'dark' : 'light';
    },
    apply: function () {
      var t = HB.theme.resolved();
      document.documentElement.setAttribute('data-theme', t);
      var btn = HB.$('#btn-theme');
      if (btn) {
        btn.textContent = t === 'dark' ? '\u2600\uFE0E' : '\u263E';   // ☀ / ☾
        btn.title = t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
        btn.setAttribute('aria-label', btn.title);
      }
      var meta = HB.$('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', t === 'dark' ? '#0a1420' : '#0f2a43');
    },
    toggle: function () {
      var s = HB.store.data.settings;
      s.theme = HB.theme.resolved() === 'dark' ? 'light' : 'dark';
      HB.store.save();
      HB.theme.apply();
      HB.toast(HB.theme.resolved() === 'dark' ? 'Dark mode on' : 'Light mode on');
    }
  };

  /* ---------------- PWA install ---------------- */

  // Chrome/Edge/Android fire beforeinstallprompt once the app is installable;
  // iOS + Safari have no event — they use Share → Add to Home Screen instead.
  // Some Chromium builds stay quiet until engaged / a second visit, so the
  // Settings button works in three states: prompt → installed → help modal.
  HB._installEvt = null;

  HB.installState = function () {
    if (HB._installEvt) return 'prompt';
    var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      navigator.standalone === true;
    return standalone ? 'installed' : 'manual';
  };

  HB.showInstallHelp = function () {
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.maxTouchPoints > 1 && /macintosh/i.test(navigator.platform || ''));
    var steps;
    if (ios) {
      steps = '<b>Safari:</b> tap the <b>Share</b> button (square with an up arrow) → <b>Add to Home Screen</b> → <b>Add</b>.<br>' +
              '<b>Chrome:</b> tap the menu <b>\u22EE</b> → <b>Add to Home Screen</b>.<br>' +
              'Then launch <b>HDD Bore</b> from your home screen — standalone and offline.';
    } else {
      steps = '1. Open the browser menu (<b>\u22EE</b>) or look in the address bar.<br>' +
              '2. Choose <b>Install app</b> — or <b>Add to Home screen</b> if that\u2019s all you see.<br>' +
              '3. Confirm — HDD Bore gets its own window, icon and offline mode.';
    }
    HB.modal({
      title: 'Install HDD Bore',
      body: '<p class="rp-notes" style="margin-bottom:10px">' + steps + '</p>' +
        '<p class="hint">No install option showing? The browser may be holding an old copy of the app — the button below forces a refresh and re-checks installability.</p>',
      footer: '<button class="btn ghost" data-close>Close</button>' +
              '<button class="btn primary" id="inst-refresh">Refresh &amp; re-check</button>',
      onOpen: function (w) {
        w.querySelector('#inst-refresh').onclick = function () {
          HB.closeModal();
          HB.toast('Refreshing\u2026');
          var p = (navigator.serviceWorker && navigator.serviceWorker.getRegistration)
            ? navigator.serviceWorker.getRegistration() : Promise.resolve(null);
          p.then(function (reg) { return reg ? reg.update() : null; })
            .then(function () { setTimeout(function () { location.reload(); }, 350); });
        };
      }
    });
  };

  HB.promptInstall = function () {
    if (HB._installEvt) {
      var e = HB._installEvt;
      e.prompt();
      if (e.userChoice && e.userChoice.then) {
        e.userChoice.then(function () { HB._installEvt = null; syncInstallBtn(); });
      }
      return true;
    }
    if (HB.installState() === 'installed') {
      HB.toast('Already installed \u2014 open it from your home screen or app list');
      return true;
    }
    HB.showInstallHelp();
    return true;
  };

  function syncInstallBtn() {
    var b = HB.$('#st-install'), h = HB.$('#st-install-hint');
    if (b) b.hidden = false;                       // always available
    if (h) h.hidden = !!HB._installEvt;            // hint only while no native prompt
  }
  HB.syncInstallBtn = syncInstallBtn;

  /* ---------------- header wiring + init ---------------- */

  function init() {
    HB.store.load();

    HB.$('#btn-new').addEventListener('click', createBoreFlow);
    HB.$('#btn-assist').addEventListener('click', HB.assist);
    HB.$('#btn-settings').addEventListener('click', HB.openSettings);
    HB.$('#btn-theme').addEventListener('click', HB.theme.toggle);
    HB.theme.apply();
    // PWA install prompt (Chromium/Android); iOS shows Add-to-Home-Screen instead
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      HB._installEvt = e;
      syncInstallBtn();
    });
    window.addEventListener('appinstalled', function () {
      HB._installEvt = null;
      HB.toast('HDD Bore installed');
      syncInstallBtn();
    });
    // follow the OS when the user hasn't picked a theme explicitly
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      var onSysTheme = function () { if (!HB.store.data.settings.theme) HB.theme.apply(); };
      if (mq.addEventListener) mq.addEventListener('change', onSysTheme);
      else if (mq.addListener) mq.addListener(onSysTheme);
    }

    window.addEventListener('hashchange', HB.route);
    window.addEventListener('error', function (e) {
      HB.toast('Error: ' + (e.message || 'see console'), 'warn', 4000);
    });
    // offline-first reassurance: the shell + data live on-device; only live
    // map tiles / OCR need the network
    window.addEventListener('offline', function () {
      HB.toast('Offline \u2014 running from your cached copy', 'warn', 3500);
    });
    window.addEventListener('online', function () {
      HB.toast('Back online');
    });
    HB.route();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        // when a new worker takes over an existing one, reload once so the page
        // picks up fresh assets instead of cached ones
        reg.addEventListener('updatefound', function () {
          var nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', function () {
            if (nw.state === 'activated' && navigator.serviceWorker.controller) location.reload();
          });
        });
      }).catch(function () {});
      // nudge any existing registration to refresh (manifest/icon updates land
      // even when this page was opened before they shipped)
      navigator.serviceWorker.getRegistration().then(function (reg) {
        if (reg) reg.update();
      }).catch(function () {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})(window);