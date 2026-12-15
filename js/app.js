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
      settings: { units: 'm', contractor: '', defaultSite: '', imagery: 'satellite' },
      bores: []
    };
  }

  // one-time migration: convert metre-based diameters to inches, backfill new fields
  function migrate(data) {
    var changed = false;
    (data.bores || []).forEach(function (b) {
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

  HB.store = {
    data: null,
    load: function () {
      try {
        var raw = localStorage.getItem(KEY);
        this.data = raw ? JSON.parse(raw) : defaults();
      } catch (e) { this.data = defaults(); }
      if (!this.data || !this.data.bores) this.data = defaults();
      if (!this.data.settings) this.data.settings = defaults().settings;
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
      status: 'planned',
      units: s.units,
      plan: {
        rodLength: 3,
        horizontalLength: 100,
        entryDepth: 2,
        exitDepth: 6,
        entryAngle: 0,
        exitAngle: 0,
        pipeDiameter: 9,        // inches
        reamerDiameter: 18,     // inches
        maxRodBend: 0,          // % — 0 = off
        product: '',
        entryGPS: null,
        exitGPS: null
      },
      rods: [],
      utilities: [],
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
    var m = HB.$('#modal-root');
    if (m) {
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
          '<label class="field"><span>Entry depth (' + HB.unitLabel(u) + ')</span><input class="input" id="nb-ed" type="number" step="0.1" value="2"></label>' +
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
          '<option value="m"' + (s.units === 'm' ? ' selected' : '') + '>Metres (m)</option>' +
          '<option value="ft"' + (s.units === 'ft' ? ' selected' : '') + '>Feet (ft)</option>' +
        '</select></label>' +
        '<label class="field"><span>Default contractor / company</span><input class="input" id="st-co" value="' + HB.esc(s.contractor) + '"></label>' +
        '<label class="field"><span>Default site</span><input class="input" id="st-site" value="' + HB.esc(s.defaultSite) + '"></label>' +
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
        '</div>',
      footer: '<button class="btn primary" data-close>Done</button>',
      onOpen: function (w) {
        w.querySelector('#st-units').onchange = function (e) { s.units = e.target.value; HB.store.save(); };
        w.querySelector('#st-co').onchange = function (e) { s.contractor = e.target.value; HB.store.save(); };
        w.querySelector('#st-site').onchange = function (e) { s.defaultSite = e.target.value; HB.store.save(); };
        w.querySelector('#st-img').onchange = function (e) { s.imagery = e.target.value; HB.store.save(); };
        w.querySelector('#st-export').onclick = exportJSON;
        w.querySelector('#st-import').onchange = importJSON;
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
      ['Entry depth', G.num(bore.plan.entryDepth, 0)],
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

  function seedDemo() {
    var b1 = HB.newBore({
      name: 'Georges River crossing',
      site: 'Sans Souci Creek',
      customer: 'Sydney Water',
      date: new Date(Date.now() - 86400000 * 3).toISOString().slice(0, 10),
      rig: 'Vermeer 5520',
      operator: 'J. Nguyen',
      status: 'drilling',
      plan: {
        rodLength: 3, horizontalLength: 140, entryDepth: 2.5, exitDepth: 9,
        entryAngle: 8, exitAngle: -8, pipeDiameter: 12, reamerDiameter: 24, maxRodBend: 5,
        product: 'DN315 PE100',
        entryGPS: { lat: -33.9798, lng: 151.1745 },
        exitGPS: { lat: -33.9721, lng: 151.1852 }
      },
      utilities: [
        { id: HB.uid(), name: '150 sewer main', type: 'sewer', station: 55, depth: 5.5, diameter: 6, crossing: 'under', cover: 1.2, note: 'Live' },
        { id: HB.uid(), name: 'DN90 gas', type: 'gas', station: 88, depth: 7.2, diameter: 3.5, crossing: 'under', cover: 1.0 },
        { id: HB.uid(), name: '11kV HA cable', type: 'power', station: 30, depth: 3.0, diameter: 4, crossing: 'under', cover: 1.5 }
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
      name: 'Princes Hwy casing',
      site: 'Ultimo',
      customer: 'Transport NSW',
      date: new Date(Date.now() - 86400000 * 12).toISOString().slice(0, 10),
      rig: 'Terratec 120x220',
      operator: 'M. Doyle',
      status: 'complete',
      plan: {
        rodLength: 3, horizontalLength: 95, entryDepth: 3, exitDepth: 7.5,
        entryAngle: 5, exitAngle: -5, pipeDiameter: 21, reamerDiameter: 30, maxRodBend: 4,
        product: 'DN525 steel casing',
        entryGPS: { lat: -33.8836, lng: 151.1982 },
        exitGPS: { lat: -33.879, lng: 151.2065 }
      },
      utilities: [
        { id: HB.uid(), name: 'Stormwater', type: 'storm', station: 40, depth: 4.0, diameter: 15, crossing: 'under', cover: 1.5 },
        { id: HB.uid(), name: 'Telstra duct', type: 'telecom', station: 62, depth: 6.0, diameter: 4.3, crossing: 'under', cover: 1.0 }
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
    HB.toast('Demo data loaded');
    HB.rerender();
  }
  HB.seedDemo = seedDemo;

  /* ---------------- header wiring + init ---------------- */

  function init() {
    HB.store.load();

    HB.$('#btn-new').addEventListener('click', createBoreFlow);
    HB.$('#btn-settings').addEventListener('click', HB.openSettings);

    window.addEventListener('hashchange', HB.route);
    window.addEventListener('error', function (e) {
      HB.toast('Error: ' + (e.message || 'see console'), 'warn', 4000);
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
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})(window);