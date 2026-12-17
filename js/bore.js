/* ============================================================
   HDD Bore — bore detail: header, tabs, plan, rod log, utilities
   ============================================================ */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};
  var G = HB.geom;

  /* ---------------- bore shell + tabs ---------------- */

  HB.renderBore = function (bore, params) {
    params = params || {};
    var tab = params.tab || 'plan';
    HB._boreId = bore.id;
    var u = bore.units;

    var view = HB.$('#view');
    view.innerHTML = '' +
      '<section class="bore-view" data-id="' + bore.id + '">' +
        boreHeader(bore) +
        tabBar(bore, tab) +
        '<div id="tab-body"></div>' +
      '</section>';

    wireHeader(bore);
    renderTab(bore, tab);
    document.title = bore.name + ' — HDD Bore';
  };

  function boreHeader(b) {
    var st = HB.STATUS[b.status] || HB.STATUS.planned;
    var p = G.progress(b);
    return '' +
      '<header class="bore-head">' +
        '<div class="bh-row1">' +
          '<button class="icon-btn" data-back title="Back">\u2190</button>' +
          '<input class="bh-name" data-bname value="' + HB.esc(b.name) + '" aria-label="Bore name">' +
          '<span class="badge" style="--c:' + st.color + '">' + st.label + '</span>' +
          '<span class="bh-spacer"></span>' +
          '<button class="icon-btn" data-pdf title="Export PDF">\uD83D\uDDA8</button>' +
          '<button class="icon-btn" data-csv title="Export CSV">\u2B07</button>' +
          '<button class="icon-btn" data-bsettings title="Bore options">\u2699</button>' +
        '</div>' +
        '<div class="bh-row2">' +
          '<span class="bh-meta">\uD83D\uDCCD ' + (b.site ? HB.esc(b.site) : '<i>no site</i>') + '</span>' +
          '<span class="bh-meta">\uD83D\uDCC5 ' + HB.fmt.date(b.date) + '</span>' +
          (b.rig ? '<span class="bh-meta">\uD83D\uDE9C ' + HB.esc(b.rig) + '</span>' : '') +
          (b.operator ? '<span class="bh-meta">\uD83D\uDC64 ' + HB.esc(b.operator) + '</span>' : '') +
          (b.ticket ? '<span class="bh-meta">\uD83C\uDFAB ' + HB.esc(b.ticket) + '</span>' : '') +
        '</div>' +
        '<div class="bh-progress">' +
          '<div class="progress big"><div class="progress-bar" style="width:' + p.pct + '%"></div></div>' +
          '<div class="bh-progress-txt">' +
            '<b>' + HB.fmt.pct(p.pct) + '</b> &middot; ' + p.rodCount + '/' + p.plannedRods + ' rods &middot; ' +
            HB.fmt.len(p.lastStation, b.units, 0) + ' of ' + HB.fmt.len(p.alongHole, b.units, 0) + ' hole' +
            (p.remaining > 0.01 ? ' &middot; <span class="muted">' + HB.fmt.len(p.remaining, b.units, 0) + ' to go</span>' : '') +
          '</div>' +
        '</div>' +
      '</header>';
  }

  function tabBar(b, active) {
    var tabs = [
      ['plan', 'Plan', '\uD83D\uDCD0'],
      ['log', 'Rod Log', '\uD83D\uDCDD'],
      ['reaming', 'Reaming', '\uD83D\uDD04'],
      ['mud', 'Mud', '\uD83D\uDCA7'],
      ['utilities', 'Crossings', '\uD83D\uDD30'],
      ['map', 'Map', '\uD83D\uDDFA\uFE0F'],
      ['photos', 'Photos', '\uD83D\uDCF8']
    ];
    return '<nav class="tabbar">' + tabs.map(function (t) {
      return '<button class="tab' + (active === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '">' +
        '<span class="tab-ico">' + t[2] + '</span>' + t[1] + '</button>';
    }).join('') + '</nav>';
  }

  function wireHeader(b) {
    var sec = HB.$('.bore-view');
    HB.on(sec, 'click', '[data-back]', function () { history.back(); });
    HB.on(sec, 'click', '[data-tab]', function (e, t) {
      HB.go('#/bore/' + b.id + '?tab=' + t.dataset.tab);
    });
    HB.on(sec, 'click', '[data-pdf]', function () { HB.printBore(b); });
    HB.on(sec, 'click', '[data-csv]', function () { HB.exportCSV(b); });
    HB.on(sec, 'click', '[data-bsettings]', function () { boreOptions(b); });
    var nameInput = sec.querySelector('[data-bname]');
    nameInput.addEventListener('change', function () {
      b.name = nameInput.value.trim() || 'Untitled bore';
      HB.store.updateBore(b);
      HB.toast('Renamed');
    });
    nameInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') nameInput.blur(); });
  }

  function boreOptions(b) {
    HB.modal({
      title: 'Bore options',
      body: '' +
        '<label class="field"><span>Status</span><select class="input" id="bo-status">' +
          Object.keys(HB.STATUS).map(function (k) {
            return '<option value="' + k + '"' + (b.status === k ? ' selected' : '') + '>' + HB.STATUS[k].label + '</option>';
          }).join('') +
        '</select></label>' +
        '<div class="grid2">' +
          '<label class="field"><span>Customer</span><input class="input" id="bo-cust" value="' + HB.esc(b.customer) + '"></label>' +
          '<label class="field"><span>Site</span><input class="input" id="bo-site" value="' + HB.esc(b.site) + '"></label>' +
        '</div>' +
        '<label class="field"><span>811 / One Call ticket #</span><input class="input" id="bo-ticket" value="' + HB.esc(b.ticket || '') + '" placeholder="before-you-dig ticket reference"></label>' +
        '<div class="grid2">' +
          '<label class="field"><span>Rig</span><input class="input" id="bo-rig" value="' + HB.esc(b.rig) + '"></label>' +
          '<label class="field"><span>Operator</span><input class="input" id="bo-op" value="' + HB.esc(b.operator) + '"></label>' +
        '</div>' +
        '<label class="field"><span>Date</span><input class="input" id="bo-date" type="date" value="' + HB.esc(b.date) + '"></label>' +
        '<label class="field"><span>Units</span><select class="input" id="bo-units">' +
          '<option value="m"' + (b.units === 'm' ? ' selected' : '') + '>Metres</option>' +
          '<option value="ft"' + (b.units === 'ft' ? ' selected' : '') + '>Feet</option>' +
        '</select></label>' +
        '<label class="field"><span>Notes</span><textarea class="input" id="bo-notes" rows="4">' + HB.esc(b.notes) + '</textarea></label>' +
        '<hr><div class="row-btns"><button class="btn ghost danger-text" id="bo-del">Delete this bore</button></div>',
      footer: '<button class="btn primary" data-close>Done</button>',
      onOpen: function (w) {
        function save() {
          b.status = w.querySelector('#bo-status').value;
          b.customer = w.querySelector('#bo-cust').value.trim();
          b.ticket = w.querySelector('#bo-ticket').value.trim();
          b.site = w.querySelector('#bo-site').value.trim();
          b.rig = w.querySelector('#bo-rig').value.trim();
          b.operator = w.querySelector('#bo-op').value.trim();
          b.date = w.querySelector('#bo-date').value;
          b.units = w.querySelector('#bo-units').value;
          b.notes = w.querySelector('#bo-notes').value;
          HB.store.updateBore(b);
        }
        w.querySelectorAll('input,select,textarea').forEach(function (el) {
          el.addEventListener('change', function () { save(); });
        });
        w.querySelector('#bo-del').onclick = function () {
          HB.ask('Delete bore', 'Delete "' + b.name + '"?').then(function (y) {
            if (y) { HB.closeModal(); HB.store.removeBore(b.id); HB.go('#/'); }
          });
        };
      }
    });
  }

  function renderTab(b, tab) {
    // fresh #tab-body each time so delegated listeners never accumulate
    var old = HB.$('#tab-body');
    var body = document.createElement('div');
    body.id = 'tab-body';
    if (old && old.parentNode) old.parentNode.replaceChild(body, old);
    else (HB.$('.bore-view') || document.body).appendChild(body);
    if (tab === 'plan') renderPlan(b, body);
    else if (tab === 'log') renderLog(b, body);
    else if (tab === 'reaming') renderReaming(b, body);
    else if (tab === 'mud') renderMud(b, body);
    else if (tab === 'utilities') renderUtilities(b, body);
    else if (tab === 'map') renderMapTab(b, body);
    else if (tab === 'photos') renderPhotos(b, body);
  }
  HB.renderTab = renderTab;

  /* ---------------- PLAN tab ---------------- */

  function renderPlan(b, body) {
    var u = b.units;
    body.innerHTML = '' +
      '<div class="tab-grid">' +
        '<div class="panel">' +
          '<details class="add-drop"' + (!b.plan._runManual && !b.plan.entryGPS && !b.plan.exitGPS ? ' open' : '') + '><summary>Bore plan</summary><div class="add-body">' +
          '<div class="grid2">' +
            planNum('Rod length', 'rodLength', b, 0.01) +
            planNum('Run length (horizontal)', 'horizontalLength', b, 1) +
          '</div>' +
          '<div class="grid2">' +
            planNum('Entry pit depth (dig)', 'entryDepth', b, 0.1) +
            planNum('Exit depth (cover)', 'exitDepth', b, 0.1) +
          '</div>' +
          '<div class="grid2">' +
            angleNum('Entry angle (down +)', 'entryAngle', b) +
            angleNum('Exit angle (down +)', 'exitAngle', b) +
          '</div>' +
          '<div id="rig-lever"></div>' +
          '<div class="grid2">' +
            planNum('Product / pipe \u2300', 'pipeDiameter', b, 0.25, 'in') +
            '<label class="field"><span>Reamer \u2300 (in)</span><input class="input" type="number" step="0.25" data-plan="reamerDiameter" value="' + (b.plan.reamerDiameter == null ? '' : G.num(b.plan.reamerDiameter, 0)) + '" placeholder="' + HB.recReamer(b.plan) + ' rec"></label>' +
          '</div>' +
          '<div class="grid2">' +
            planNum('Max rod bend', 'maxRodBend', b, 0.5, '%') +
            planText('Product / pipe spec', 'product', b) +
          '</div>' +
          '<p class="hint">Diameters are in <b>inches</b>. <b>The rig is point 0</b>: rig, string and rod 1 are one assembly at the entry angle — the design profile starts at the rig and runs straight to the pit floor (that leg is the string + rod 1), then curves to the exit. Max rod bend is a change rate: each rod after rod 1 may change angle by up to it from the previous rod (as % of rod length) — a steeper entry just takes more rods to straighten; rods over it get flagged in the Rod Log (0 = off). Angles optional; blank = follow the recommendation.</p>' +
          '</div></details>' +
        '</div>' +

        '<div class="panel">' +
          '<details class="add-drop"' + (b.plan.entryGPS && b.plan.exitGPS ? '' : ' open') + '><summary>GPS positions \u2014 entry & exit</summary><div class="add-body">' +
          '<div class="gps-row">' +
            '<div class="gps-cell"><b>Entry</b>' +
              '<div class="grid2" style="margin:4px 0">' +
                '<input class="input" type="number" step="0.000001" id="gps-entry-lat" placeholder="lat" value="' + (b.plan.entryGPS ? b.plan.entryGPS.lat : '') + '">' +
                '<input class="input" type="number" step="0.000001" id="gps-entry-lng" placeholder="lng" value="' + (b.plan.entryGPS ? b.plan.entryGPS.lng : '') + '">' +
              '</div>' +
              '<div id="gps-entry" class="gps-val small">' + gpsText(b.plan.entryGPS) + '</div>' +
            '</div>' +
            '<button class="btn small" data-gps="entry">Use my location</button>' +
          '</div>' +
          '<div class="gps-row">' +
            '<div class="gps-cell"><b>Exit</b>' +
              '<div class="grid2" style="margin:4px 0">' +
                '<input class="input" type="number" step="0.000001" id="gps-exit-lat" placeholder="lat" value="' + (b.plan.exitGPS ? b.plan.exitGPS.lat : '') + '">' +
                '<input class="input" type="number" step="0.000001" id="gps-exit-lng" placeholder="lng" value="' + (b.plan.exitGPS ? b.plan.exitGPS.lng : '') + '">' +
              '</div>' +
              '<div id="gps-exit" class="gps-val small">' + gpsText(b.plan.exitGPS) + '</div>' +
            '</div>' +
            '<button class="btn small" data-gps="exit">Use my location</button>' +
          '</div>' +
          '<div class="row-btns">' +
            '<button class="btn ghost small" data-measure>\uD83D\uDCD0 Measure run from GPS</button>' +
            '<button class="btn ghost small" data-cleargps>Clear GPS</button>' +
            '<button class="btn ghost small" data-dir>\uD83E\uDDED Directions</button>' +
            '<button class="btn ghost small" data-sat>\uD83D\uDEF0 Satellite</button>' +
          '</div>' +
          '<p class="hint">Stand at the entry (or exit) point and tap &ldquo;Use my location&rdquo;. Then &ldquo;Measure run&rdquo; fills the run length from the two GPS points.</p>' +
          '</div></details>' +
        '</div>' +

        '<div class="panel">' +
          '<details class="add-drop"' + ((b.plan.targets || []).length ? '' : ' open') + '>' +
          '<summary>Crossing targets \u2014 creeks, rivers, buildings\u2026 <span class="pill" id="tg-pill">' + (b.plan.targets || []).length + '</span></summary>' +
          '<div class="add-body">' +
          '<div id="tg-list"></div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Name</span><input class="input" id="tg-name" placeholder="e.g. Smiths Creek"></label>' +
            '<label class="field"><span>Type</span><select class="input" id="tg-type">' +
              '<option value="creek">Creek</option><option value="river">River</option>' +
              '<option value="building">Building</option><option value="road">Road / rail</option>' +
              '<option value="other">Other</option>' +
            '</select></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Actual depth at location (' + HB.unitLabel(b.units) + ') \u2014 creek bed, road base\u2026</span><input class="input" id="tg-feat" type="number" step="0.1" placeholder="feature / bed depth"></label>' +
            '<label class="field"><span>Min depth BELOW it (' + HB.unitLabel(b.units) + ')</span><input class="input" id="tg-below" type="number" step="0.1" placeholder="required offset under"></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Design depth here (' + HB.unitLabel(b.units) + ') \u2014 auto from the two above</span><input class="input" id="tg-depth" type="number" step="0.1" placeholder="actual + below"></label>' +
            '<label class="field"><span>Distance from entry (' + HB.unitLabel(b.units) + ')</span><input class="input" id="tg-horiz" type="number" step="0.5"></label>' +
          '</div>' +
          '<div class="gps-row">' +
            '<div class="gps-cell"><b>Position</b><div class="gps-val small" id="tg-gpsval">not set \u2014 enter distance</div></div>' +
            '<button class="btn small" id="tg-gps">Use my location</button>' +
          '</div>' +
          '<button class="btn primary" id="tg-add">+ Add target</button>' +
          '<p class="hint">Give the <b>actual depth</b> of the creek/road/feature and the <b>minimum depth required below it</b> \u2014 the design depth is the sum (leave the feature blank and type the required depth directly). The design curve is laid <b>through</b> every target: the bore passes exactly the design depth at that distance, and rods whose pitch exceeds max rod bend because of it get flagged in the schedule.</p>' +
          '</div></details>' +
        '</div>' +

        '<div class="panel">' +
          '<details class="add-drop"' + ((b.utilities || []).length ? '' : ' open') + '>' +
          '<summary>Utilities \u2014 pipes, cables, crossings <span class="pill" id="ut-pill">' + (b.utilities || []).length + '</span></summary>' +
          '<div class="add-body">' +
          '<div id="ut-list"></div>' +
          '<label class="field"><span>Name / description</span><input class="input" id="ut-name" placeholder="e.g. 150 sewer main"></label>' +
          '<label class="field"><span>Type</span><select class="input" id="ut-type">' +
            Object.keys(HB.UTIL_TYPES).map(function (k) {
              return '<option value="' + k + '">' + HB.UTIL_TYPES[k].icon + ' ' + HB.UTIL_TYPES[k].label + '</option>';
            }).join('') +
          '</select></label>' +
          '<div class="grid2">' +
            '<label class="field"><span>Station (' + HB.unitLabel(b.units) + ', from rig)</span><input class="input" id="ut-station" type="number" step="1" placeholder="along the bore, from the rig"></label>' +
            '<label class="field"><span>Utility depth (in)</span><input class="input" id="ut-depth" type="number" step="0.1" placeholder="cover to utility"></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Cross the utility</span><select class="input" id="ut-crossing">' +
              '<option value="under">Bore goes UNDER (below) it</option>' +
              '<option value="over">Bore goes OVER (above) it</option>' +
            '</select></label>' +
            '<label class="field"><span>Cover between (' + HB.unitLabel(b.units) + ')</span><input class="input" id="ut-cover" type="number" step="0.1" value="1" placeholder="soil gap"></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Diameter (in)</span><input class="input" id="ut-dia" type="number" step="0.25" placeholder="e.g. 6"></label>' +
            '<label class="field"><span>Alert radius (' + HB.unitLabel(b.units) + ', 0 = off)</span><input class="input" id="ut-radius" type="number" step="0.5" value="0"></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Note</span><input class="input" id="ut-note"></label>' +
          '</div>' +
          '<div class="gps-row">' +
            '<div class="gps-cell"><b>GPS position</b><div id="ut-gps-val" class="gps-val small">not set \u2014 uses station on the map</div></div>' +
            '<button class="btn small" id="ut-gps">\uD83D\uDCCD Use my location</button>' +
          '</div>' +
          '<button class="btn primary" id="ut-add" style="width:100%">+ Add utility</button>' +
          '<p class="hint">Choose whether the bore passes <b>under</b> or <b>over</b> the utility and set the cover between them \u2014 the app works out the bore depth needed, the clearance and flags any clash. An <b>alert radius</b> draws a clearance window around the crossing on the profile and sounds the proximity alarm.</p>' +
          '</div></details>' +
        '</div>' +

        '<div class="panel span2">' +
          '<h3 class="panel-title">Design profile <span class="pill" id="plan-badge"></span></h3>' +
          '<div id="plan-summary" class="summary-strip"></div>' +
          '<div id="plan-profile" class="profile-host"></div>' +
        '</div>' +

        '<div class="panel span2">' +
          '<h3 class="panel-title">Preliminary rod schedule <span class="pill" id="sched-badge"></span>' +
          '<button class="btn ghost small" id="plan-apply-ang" style="margin-left:auto">Apply recommended angles</button></h3>' +
          '<div id="rod-schedule"></div>' +
        '</div>' +
      '</div>';

    // wire plan fields — save in place, refresh summary + profile only
    HB.$$('#tab-body [data-plan]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var f = inp.dataset.plan;
        b.plan[f] = inp.value === '' ? (f === 'product' ? '' : null)
          : (f === 'product' ? inp.value : G.num(inp.value, b.plan[f] || 0));
        if ((f === 'entryAngle' || f === 'exitAngle') && inp.value !== '' && HB.anglePct()) b.plan[f] = +HB.pctToDeg(G.num(inp.value, 0)).toFixed(2);
        if (f === 'horizontalLength') b.plan._runManual = true;
        if (f === 'entryAngle' || f === 'exitAngle') b.plan._anglesTouched = true;
        HB.store.updateBore(b);
        refreshPlanDerived(b);
      });
    });

    // rig-lever chips: steeper entry angle (or back to the recommendation)
    HB.on(body, 'click', '[data-lever]', function (e, t) {
      if (t.dataset.lever === 'ang') {
        b.plan.entryAngle = +t.dataset.val;
        b.plan._anglesTouched = true;
      } else {
        b.plan.entryAngle = null;
      }
      HB.store.updateBore(b);
      var inp = HB.$('#tab-body [data-plan="entryAngle"]');
      if (inp) inp.value = (b.plan.entryAngle == null) ? ''
        : (HB.anglePct() ? +HB.degToPct(b.plan.entryAngle).toFixed(2) : b.plan.entryAngle);
      refreshPlanDerived(b);
      var pit = G.num(b.plan.entryDepth, 0);
      if (pit > 0.001) {
        HB.toast('Rig now \u2248 ' + HB.fmt.len(pit / Math.tan(Math.max(G.effAngles(b.plan).a0, 1) * Math.PI / 180), b.units, 1) + ' from the pit');
      }
    });

    HB.on(body, 'click', '[data-gps]', function (e, t) { grabGPS(b, t.dataset.gps); });
    ['entry', 'exit'].forEach(function (p) {
      ['lat', 'lng'].forEach(function (c) {
        var el = HB.$('#gps-' + p + '-' + c);
        if (el) el.addEventListener('change', function () {
          var la = parseFloat(HB.$('#gps-' + p + '-lat').value);
          var ln = parseFloat(HB.$('#gps-' + p + '-lng').value);
          b.plan[p === 'entry' ? 'entryGPS' : 'exitGPS'] = (isFinite(la) && isFinite(ln)) ? { lat: la, lng: ln } : null;
          HB.store.updateBore(b);
          remeasureUtilityStations(b);
          G.syncAutoTargets(b);
          refreshPlanDerived(b);
        });
      });
    });
    HB.on(body, 'click', '[data-dir]', function () {
      var e = b.plan.entryGPS, x = b.plan.exitGPS;
      var url = (e && x)
        ? 'https://www.google.com/maps/dir/?api=1&origin=' + e.lat + ',' + e.lng + '&destination=' + x.lat + ',' + x.lng + '&travelmode=driving'
        : 'https://www.google.com/maps';
      window.open(url, '_blank', 'noopener');
    });
    HB.on(body, 'click', '[data-sat]', function () {
      var e = b.plan.entryGPS, x = b.plan.exitGPS;
      var url = 'https://www.google.com/maps';
      if (e && x) url = 'https://www.google.com/maps/@' + ((e.lat + x.lat) / 2) + ',' + ((e.lng + x.lng) / 2) + ',17z';
      else if (e) url = 'https://www.google.com/maps/@' + e.lat + ',' + e.lng + ',17z';
      window.open(url, '_blank', 'noopener');
    });
    HB.on(body, 'click', '[data-measure]', function () {
      if (b.plan.entryGPS && b.plan.exitGPS) {
        var m = G.haversine(b.plan.entryGPS, b.plan.exitGPS);
        b.plan.horizontalLength = +HB.dist(m, b.units).toFixed(1);
        HB.store.updateBore(b);
        var n = remeasureUtilityStations(b);
        G.syncAutoTargets(b);
        HB.renderTab(b, 'plan');
        HB.toast('Run length set from GPS' + (n ? ' \u00B7 ' + n + ' utilit' + (n === 1 ? 'y re-measured' : 'ies re-measured') : ''));
      } else HB.toast('Set both entry and exit GPS first', 'warn');
    });
    HB.on(body, 'click', '[data-cleargps]', function () {
      b.plan.entryGPS = null; b.plan.exitGPS = null;
      HB.store.updateBore(b); HB.renderTab(b, 'plan');
    });

    // crossing targets
    var tgGps = null;
    HB.$('#tg-gps').onclick = function () {
      if (!navigator.geolocation) { HB.toast('Geolocation not supported', 'warn'); return; }
      HB.geoBest(function (pos) {
      if (!pos) { HB.toast('No GPS fix', 'warn'); return; }
        tgGps = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy) };
        var h = G.horizontalOfLatLng(b, tgGps);
        HB.$('#tg-gpsval').textContent = tgGps.lat.toFixed(6) + ', ' + tgGps.lng.toFixed(6) + ' \u00B1' + tgGps.acc + ' m' +
          (h != null ? '  \u00B7  ' + HB.fmt.len(h, b.units, 1) + ' from entry' : '');
        if (h != null) HB.$('#tg-horiz').value = h.toFixed(1);
        HB.toast(h != null ? 'Target position set \u2014 distance from entry filled' : 'Position set \u2014 entry GPS missing, enter distance manually', h != null ? 'ok' : 'warn');
      });
    };
    // feature depth + depth-below live-compose the design depth
    function tgCalc() {
      var fv = parseFloat(HB.$('#tg-feat').value);
      if (!isFinite(fv)) return;
      var bv = parseFloat(HB.$('#tg-below').value);
      HB.$('#tg-depth').value = +(fv + (isFinite(bv) ? bv : 0)).toFixed(2);
    }
    HB.$('#tg-feat').addEventListener('input', tgCalc);
    HB.$('#tg-below').addEventListener('input', tgCalc);
    HB.$('#tg-add').onclick = function () {
      var name = HB.$('#tg-name').value.trim();
      var feat = parseFloat(HB.$('#tg-feat').value);
      var below = parseFloat(HB.$('#tg-below').value);
      var depth = parseFloat(HB.$('#tg-depth').value);
      var horiz = parseFloat(HB.$('#tg-horiz').value);
      if (!name) { HB.toast('Name the target first', 'warn'); return; }
      // feature depth given → the design depth is ALWAYS actual + below
      if (isFinite(feat)) depth = feat + (isFinite(below) ? below : 0);
      if (!isFinite(depth) || !isFinite(horiz)) { HB.toast('Feature depth (or required depth) and distance required (or pin a GPS)', 'warn'); return; }
      if (!b.plan.targets) b.plan.targets = [];
      b.plan.targets.push({ id: HB.uid(), name: name, type: HB.$('#tg-type').value, depth: depth,
        featDepth: isFinite(feat) ? feat : null, below: isFinite(feat) ? (isFinite(below) ? below : 0) : null,
        horiz: horiz, gps: tgGps, note: '' });
      b.plan.targets.sort(function (x, y) { return x.horiz - y.horiz; });
      HB.store.updateBore(b);
      HB.$('#tg-name').value = ''; HB.$('#tg-depth').value = ''; HB.$('#tg-horiz').value = '';
      HB.$('#tg-feat').value = ''; HB.$('#tg-below').value = '';
      tgGps = null; HB.$('#tg-gpsval').textContent = 'not set \u2014 enter distance';
      HB.toast('Target added \u2014 design curve re-laid through it');
      refreshPlanDerived(b);
    };
    HB.on(body, 'click', '[data-tg-del]', function (e, t) {
      b.plan.targets = (b.plan.targets || []).filter(function (x) { return x.id !== t.dataset.tgDel; });
      HB.store.updateBore(b);
      refreshPlanDerived(b);
    });

    // utilities (section moved here from the Utilities tab — same fields, and
    // adds refresh in place so the dropdown stays open for quick multi-adds)
    var utGps = null;
    HB.$('#ut-gps').onclick = function () {
      if (!navigator.geolocation) { HB.toast('Geolocation not supported', 'warn'); return; }
      HB.geoBest(function (pos) {
      if (!pos) { HB.toast('No GPS fix', 'warn'); return; }
        utGps = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy) };
        var m = G.stationFromLatLng(b, utGps);
        HB.$('#ut-gps-val').textContent = utGps.lat.toFixed(6) + ', ' + utGps.lng.toFixed(6) + ' \u00B1' + utGps.acc + ' m' +
          (m != null ? '  \u00B7  station \u2248 ' + HB.fmt.len(m, b.units, 1) + ' from entry' : '');
        if (m != null) HB.$('#ut-station').value = m.toFixed(1);
        if (utGps.acc > 10) HB.toast('GPS \u00B1' + utGps.acc + ' m \u2014 weak fix; hold still, re-pin, or type surveyed coords', 'warn', 4000);
        HB.toast(m != null ? 'Utility GPS set \u2014 station auto-measured' : 'Utility GPS set \u2014 but entry GPS is missing, station can\u2019t be measured yet', m != null ? 'ok' : 'warn');
      });
    };
    HB.$('#ut-add').onclick = function () {
      var name = HB.$('#ut-name').value.trim();
      var station = parseFloat(HB.$('#ut-station').value);
      var depth = parseFloat(HB.$('#ut-depth').value);
      if (!name) { HB.toast('Give the utility a name', 'warn'); return; }
      // GPS wins: auto-measure the station from the entry point
      if (utGps && b.plan.entryGPS) {
        var m = G.stationFromLatLng(b, utGps);
        if (m != null) station = +m.toFixed(1);
      }
      if (!isFinite(station) || !isFinite(depth)) { HB.toast('Enter station and depth (or pin a GPS)', 'warn'); return; }
      b.utilities.push({
        id: HB.uid(), name: name, type: HB.$('#ut-type').value,
        station: station, depth: depth,
        crossing: HB.$('#ut-crossing').value,
        cover: G.num(HB.$('#ut-cover').value, 1),
        diameter: G.num(HB.$('#ut-dia').value, 0),
        radius: G.num(HB.$('#ut-radius').value, 0),
        note: HB.$('#ut-note').value.trim(),
        gps: utGps
      });
      b.utilities.sort(function (x, y) { return x.station - y.station; });
      var chAdd = G.syncAutoTargets(b);
      HB.store.updateBore(b);
      ['ut-name', 'ut-station', 'ut-depth', 'ut-dia', 'ut-note'].forEach(function (id) { HB.$('#' + id).value = ''; });
      HB.$('#ut-cover').value = '1'; HB.$('#ut-radius').value = '0'; HB.$('#ut-crossing').value = 'under';
      utGps = null; HB.$('#ut-gps-val').textContent = 'not set \u2014 uses station on the map';
      HB.toast('Utility added' + (chAdd.length ? ' \u00B7 path rerouted to hold cover at ' + chAdd.join(', ') : ''));
      refreshPlanDerived(b);
    };
    HB.$('#plan-apply-ang').onclick = function () {
      var sp = G.startPlan(b);
      b.plan.entryAngle = +sp.recAngle.toFixed(2);
      b.plan.exitAngle = +(-sp.recAngle).toFixed(2);
      b.plan._anglesTouched = true;
      HB.store.updateBore(b);
      refreshPlanDerived(b);
      HB.toast('Applied recommended angles: ' + HB.fmt.num(sp.recAngle, 1) + '\u00B0 (' + HB.fmt.pct(sp.recGrade, 1) + ')');
    };

    refreshPlanDerived(b);
  }

  function renderTargetList(b, host) {
    if (!host) return;
    var tg = b.plan.targets || [];
    if (!tg.length) { host.innerHTML = '<p class="muted small">No crossing targets yet.</p>'; return; }
    host.innerHTML = '<div class="ut-list" style="margin-top:8px">' + tg.map(function (x) {
      var st = G.stationFromHorizontal(b.plan, x.horiz);
      var planned = G.plannedDepthAtStation(b.plan, st);
      var maxB = G.num(b.plan.maxRodBend, 0);
      var rod = Math.max(1, Math.ceil(st / G.rodLength(b)));
      var row = G.computeRods(b)[rod - 1];
      var over = maxB > 0 && row && row.planGrade != null && Math.abs(row.planGrade) > maxB;
      return '<div class="ut-item"><div class="ut-main">' +
        '<div class="ut-name">' + HB.esc(x.name) + ' <span class="ut-type">' + HB.esc(x.type) + '</span>' +
        (x.auto ? ' <span class="ut-type" title="Auto-reroute holding the cover gap — delete to override">auto-avoid</span>' : '') + '</div>' +
        '<div class="ut-sub">' + HB.fmt.len(x.horiz, b.units, 1) + ' from entry \u00B7 ' +
        (x.featDepth != null
          ? 'bed ' + HB.fmt.len(x.featDepth, b.units, 2) + ' + ' + HB.fmt.len(G.num(x.below, 0), b.units, 2) + ' below \u2192 design \u2265 ' + HB.fmt.len(x.depth, b.units, 2)
          : 'required ' + HB.fmt.len(x.depth, b.units, 2)) +
        ' \u00B7 design ' + HB.fmt.len(planned, b.units, 2) + ' at rod ' + rod +
        (over ? ' \u00B7 <b style="color:#eb5757">\u26A0 pitch over max bend</b>' : '') +
        (x.gps ? ' \u00B7 \uD83D\uDCCD' : '') + '</div></div>' +
        '<div class="ut-act"><button class="icon-btn danger-text" data-tg-del="' + x.id + '" title="Delete">\u2715</button></div></div>';
    }).join('') + '</div>';
  }

  function planNum(label, field, b, step, unitLabel) {
    var ul = unitLabel || HB.unitLabel(b.units);
    return '<label class="field"><span>' + label + ' (' + ul + ')</span>' +
      '<input class="input" type="number" step="' + step + '" data-plan="' + field + '" value="' + G.num(b.plan[field], 0) + '"></label>';
  }
  // angle fields follow the settings readout: percent-first by default.
  // Blank = follow the recommendation (shown as placeholder).
  function angleNum(label, field, b) {
    var v = b.plan[field];
    var ea = G.effAngles(b.plan);
    var recDeg = field === 'entryAngle' ? ea.a0 : -ea.a1;
    if (HB.anglePct()) {
      var pct = (v == null || v === '') ? null : HB.degToPct(G.num(v, 0));
      return '<label class="field"><span>' + label + ' (% grade)</span>' +
        '<input class="input" type="number" step="0.1" data-plan="' + field + '" value="' + (pct == null ? '' : +pct.toFixed(2)) + '" placeholder="' + +HB.degToPct(recDeg).toFixed(2) + ' rec"></label>';
    }
    var deg = (v == null || v === '') ? '' : G.num(v, 0);
    return '<label class="field"><span>' + label + ' (\u00B0)</span>' +
      '<input class="input" type="number" step="0.5" data-plan="' + field + '" value="' + deg + '" placeholder="' + recDeg.toFixed(1) + ' rec"></label>';
  }
  function planText(label, field, b) {
    return '<label class="field"><span>' + label + '</span>' +
      '<input class="input" data-plan="' + field + '" value="' + HB.esc(b.plan[field] || '') + '"></label>';
  }
  function gpsText(g) {
    return g ? (g.lat.toFixed(6) + ', ' + g.lng.toFixed(6) + (g.acc ? ' \u00B1' + g.acc + ' m' : '')) : '<i>not set</i>';
  }

  // Rig setback LEVERS (Plan tab): how far back the rig sits is pure trig —
  // setback = pit ÷ tan(entry angle), so the 8° pit minimum costs ~7.1 ×
  // pit depth of room. The levers that bring the rig closer are a steeper
  // entry angle (chips set it in place — the ANGLE stays the input; there is
  // deliberately no setback input, see HANDOFF retractions) or a shallower
  // pit (edit the pit field). Hidden when there is no pit (rig = bit).
  function renderRigLever(b) {
    var host = HB.$('#rig-lever');
    if (!host) return;
    var pit = G.num(b.plan.entryDepth, 0);
    if (pit <= 0.001) { host.innerHTML = ''; return; }
    var DEG = Math.PI / 180;
    var ea = G.effAngles(b.plan);
    var sb = pit / Math.tan(Math.max(ea.a0, 1) * DEG);
    var u = b.units;
    var chips = [10, 12, 15, 20, 25, 30, 35, 40].filter(function (c) {
      return c > ea.a0 + 0.001 && pit / Math.tan(c * DEG) < sb * 0.85;
    }).slice(0, 4).map(function (c) {
      var lbl = HB.anglePct() ? (+HB.degToPct(c).toFixed(1)) + '%' : c + '\u00B0';
      return '<button class="btn ghost small" data-lever="ang" data-val="' + c + '">' +
        lbl + ' \u2192 ' + HB.fmt.len(pit / Math.tan(c * DEG), u, 1) + '</button>';
    });
    if (b.plan.entryAngle != null && b.plan.entryAngle !== '') {
      chips.push('<button class="btn ghost small" data-lever="rec">\u21A9 recommendation \u00B7 ' +
        HB.fmt.len(pit / Math.tan(Math.max(ea.recAngle, 1) * DEG), u, 1) + '</button>');
    }
    host.innerHTML = '<div class="rig-lever"><b>\uD83C\uDFD7 Rig sits \u2248 ' + HB.fmt.len(sb, u, 1) +
      ' from the pit</b>' +
      (ea.lifted ? ' <span class="muted small">(aim lifted to the 8\u00B0 pit minimum)</span>' : '') +
      ' \u00B7 setback = pit \u00F7 tan(angle) \u2014 a ' + HB.fmt.len(pit, u, 1) +
      ' pit at ' + HB.fmt.angle(ea.a0) + ' needs this much room. Bring the rig closer with a steeper entry:' +
      (chips.length ? '<span class="lever-chips">' + chips.join('') + '</span>'
                    : '<span class="muted small"> Already at the steepest practical angle.</span>') +
      '</div>';
  }

  function refreshPlanDerived(b) {
    var badge = HB.$('#plan-badge');
    var sum = HB.$('#plan-summary');
    var prof = HB.$('#plan-profile');
    if (!sum) return;
    var p = G.progress(b);
    var md = G.maxDepth(b.plan);
    badge.textContent = p.plannedRods + ' rods planned';
    sum.innerHTML = '' +
      sumItem('Hole length', HB.fmt.len(p.alongHole, b.units, 1)) +
      sumItem('Run (horizontal)', HB.fmt.len(p.horizontal, b.units, 1)) +
      sumItem('Max depth', HB.fmt.len(md, b.units, 2)) +
      sumItem('Entry pit', HB.fmt.len(b.plan.entryDepth, b.units, 2)) +
      sumItem('Exit cover', HB.fmt.len(b.plan.exitDepth, b.units, 2)) +
      sumItem('Rod length', HB.fmt.len(b.plan.rodLength, b.units, 2));
    HB.viz.profile(prof, b, { interactive: true });
    renderTargetList(b, HB.$('#tg-list'));
    var tp = HB.$('#tg-pill'); if (tp) tp.textContent = (b.plan.targets || []).length;
    if (HB.$('#ut-list')) renderUtilityList(b, 'plan');
    var up = HB.$('#ut-pill'); if (up) up.textContent = (b.utilities || []).length;
    renderRodSchedule(b, HB.$('#rod-schedule'));
    renderRigLever(b);
  }

  // Field-aid table: for every planned rod, the target depth straight off the
  // design curve — plus horizontal distance from the entry and % of bore.
  // Logged rods show their actual depth so it doubles as a drill-ahead check.
  function renderRodSchedule(b, host) {
    if (!host) return;
    var badge = HB.$('#sched-badge');
    var rowsAll = G.computeRods(b);
    if (badge) badge.textContent = rowsAll.length + ' rods';
    if (!rowsAll.length) {
      host.innerHTML = '<div class="empty small"><p class="muted">Set a rod length and run length above to build the schedule.</p></div>';
      return;
    }
    var nextSeen = false;
    var cp = G.controlPoints(b);
    var rows = rowsAll.map(function (r) {
      var horiz = G.stationToHorizontal(b.plan, r.station);
      var cls = '';
      if (r.done) cls += 'row-done';
      else if (!nextSeen) { cls += 'row-next'; nextSeen = true; }
      if (cp.crossRods.indexOf(r.n) >= 0) cls += ' row-cross';
      return '<tr' + (cls ? ' class="' + cls + '"' : '') + '>' +
        '<td><b>' + r.n + '</b></td>' +
        '<td>' + HB.fmt.len(r.station, b.units, 1) + '</td>' +
        '<td>' + HB.fmt.len(horiz, b.units, 1) + '</td>' +
        '<td>' + (r.planGrade == null ? '\u2014' : HB.fmt.pct(r.planGrade, 1)) + '</td>' +
        '<td><b>' + HB.fmt.len(r.planned, b.units, 2) + '</b></td>' +
        '<td>' + HB.fmt.pct(r.borePct, 0) + '</td>' +
        '<td>' + (r.done ? '\u2713 ' + HB.fmt.len(r.depth, b.units, 2) : '\u2014') + '</td></tr>';
    });
    var rigRow = '<tr class="row-rig"><td>rig</td><td>0.0</td><td>0.0</td><td>\u2014</td>' +
      '<td>bit @ ' + HB.fmt.len(G.num(b.plan.entryDepth, 0), b.units, 2) + ' \u00B7 sta ' + HB.fmt.len(G.stringLen(b.plan), b.units, 1) + '</td><td>\u2014</td>' +
      '<td>station 0 = rig \u2014 the rig string counts as the first rods</td></tr>';
    var sp = G.startPlan(b);
    // 'tight' = the recommendation itself found no aim keeping every rod
    // within the bend cap — that must show as a warning, not a green OK.
    var ok = sp.feasible && sp.userOk !== false && sp.recWhy !== 'tight';
    var check = '<div class="' + (ok ? 'bend-ok' : 'bend-warn') + '">' +
      (sp.feasible
        ? (HB.anglePct()
            ? 'Aim the rig at <b>' + HB.fmt.pct(sp.recGrade, 1) + '</b> (' + HB.fmt.num(sp.recAngle, 1) + '\u00B0)'
            : 'Aim the rig at <b>' + HB.fmt.num(sp.recAngle, 1) + '\u00B0</b> (grade ' + HB.fmt.pct(sp.recGrade, 1) + ')') +
          ' \u2014 ' + (sp.stringRods > 0
            ? (sp.stringRods === 1 ? 'the rig string holds that angle through rod 1' : 'the rig string holds that angle through rods 1\u2013' + sp.stringRods) + ' (bit at station ' + HB.fmt.len(G.stringLen(b.plan), b.units, 1) + '); rods ' + (sp.stringRods + 1) + '\u2013' + sp.totalRods + ' steer within max rod bend'
            : 'rig, string and rod 1 are one assembly at that angle; rods 2\u2013' + sp.totalRods + ' steer within max rod bend') + '. Projected depth at the exit pit <b>' + HB.fmt.len(sp.projected, b.units, 2) + '</b> vs target ' + HB.fmt.len(G.num(b.plan.exitDepth, 0), b.units, 2) + '.' +
          (sp.userSet
            ? (sp.userOk
              ? ' Your ' + HB.fmt.num(sp.userAngle, 1) + '\u00B0 aim \u2014 rod 1 follows it \u2014 lands in the exit pit.'
              : ' Your ' + HB.fmt.num(sp.userAngle, 1) + '\u00B0 aim \u2014 ' + startFailText(sp, b))
            : '') +
          (sp.userLift
            ? ' <b>With a pit the string runs at least 8\u00B0</b> \u2014 your flatter aim is lifted; the drawing places the rig back at the 8\u00B0 setback so rig, string and rod 1 stay one straight line.'
            : (sp.recWhy === 'target'
              ? ' <b>The recommended aim cuts straight through your deepest crossing requirement</b> \u2014 computed from the run, pit, depths, targets and bend cap.'
              : sp.recWhy === 'bend'
                ? ' <b>The aim was raised until every rod\u2019s angle change fits the bend cap</b> \u2014 a flatter start could not make the exit cleanly at this bend rate.'
                : sp.recWhy === 'tight'
                  ? ' <b>No start angle keeps every rod within the bend cap</b> \u2014 this is the cleanest one; ease the required depths, add rod length or raise max rod bend.'
                  : (sp.recLift
                    ? ' <b>8\u00B0 pit-string minimum</b> included in the aim \u2014 a flatter line can\u2019t reach the pit floor; the bore profile otherwise runs flat.'
                    : ' The aim rides the straight line from the rig to your exit pit.')))
        : '<b>IMPOSSIBLE at max rod bend ' + HB.fmt.pct(G.num(b.plan.maxRodBend, 0), 1) + ':</b> rod-by-rod the hole projects to only ' + HB.fmt.len(sp.projected, b.units, 2) + ', but the exit pit needs ' + HB.fmt.len(G.num(b.plan.exitDepth, 0), b.units, 2) + '.' +
          (sp.userSet ? ' Your ' + HB.fmt.num(sp.userAngle, 1) + '\u00B0 aim fails too.' : '')) +
      '</div>';
    var cpBits = [];
    if (cp.crossRods.length) cpBits.push('utility crossings at rod' + (cp.crossRods.length === 1 ? '' : 's') + ' ' + cp.crossRods.join(', '));
    if (cp.maxDepthRod) cpBits.push('deepest at rod ' + cp.maxDepthRod);
    if (cpBits.length) check += '<div class="hint" style="margin:6px 0 0">Control points: ' + cpBits.join(' \u00B7 ') + '.</div>';
    var maxBend2 = G.num(b.plan.maxRodBend, 0);
    // Rod 1 follows the rig (exempt); from rod 2 on the design must stay
    // within the grade cap AND change by no more than the cap per rod.
    var rigG2 = Math.tan(G.effAngles(b.plan).a0 * G.DEG) * 100;
    var prevPG = rigG2;
    var overRods = [];
    rowsAll.forEach(function (r) {
      if (maxBend2 > 0 && r.n > 1 && r.planGrade != null && Math.abs(r.planGrade - prevPG) > maxBend2 + 1e-9) overRods.push(r);
      if (r.planGrade != null) prevPG = r.planGrade;
    });
    if (overRods.length) {
      check += '<div class="bend-warn">\u26A0 Rod' + (overRods.length === 1 ? '' : 's') + ' ' +
        overRods.map(function (r) { return r.n; }).join(', ') + ' change angle by more than the max rod bend (' + HB.fmt.pct(maxBend2, 1) +
        ' per rod) on the design through your crossing targets \u2014 ease the required depths, move the target, or accept the flag in the Rod Log.</div>';
    }
    var proxHits = (b.utilities || []).map(function (ut) { return { ut: ut, pr: G.utilityProximity(b, ut) }; })
      .filter(function (x) { return x.pr && x.pr.hit; });
    if (proxHits.length) {
      check += '<div class="bend-warn">\u26A0 Inside alert radius (no reroute): ' +
        proxHits.map(function (x) { return HB.esc(x.ut.name); }).join(', ') +
        ' \u2014 verify locate and depth before drilling.</div>';
    }
    var autos = (b.plan.targets || []).filter(function (t) { return t.auto; });
    if (autos.length) {
      check += '<div class="hint" style="margin:6px 0 0">Auto-avoid reroutes holding cover: ' +
        autos.map(function (t) { return HB.esc(t.name); }).join(', ') +
        ' \u2014 edit the utility (cover/depth/side) or delete the auto target to change them.</div>';
    }
    var ep = G.entryPitch(b.plan);
    var kStr = sp.stringRods;
    check += '<div class="hint" style="margin:6px 0 0">' +
      (kStr > 0
        ? 'Rig + string are <b>one piece of equipment</b> \u2014 ' + (kStr === 1 ? 'rod 1 sits in the trough' : 'rods 1\u2013' + kStr + ' sit in the trough') + ' at <b>'
        : 'Rig, string and rod 1 are <b>one piece of equipment</b> \u2014 all three sit at <b>') +
      HB.fmt.num(ep.deg, 1) + '\u00B0 (' + HB.fmt.pct(ep.pct, 1) + ' grade)</b>' +
      (maxBend2 > 0 ? '; from rod ' + (kStr + 1) + ' on, each rod may change angle by up to max rod bend (' + HB.fmt.pct(maxBend2, 1) + ')' : '') +
      '.</div>';
    host.innerHTML = check + '' +
      '<p class="hint">Stations count from the RIG (point 0): rod 1 ends one rod length from the rig \u2014 the rig string counts. Target depth at the end of every rod, straight off the design profile. Follow it while drilling; the highlighted row is your next rod. \u201CFrom entry\u201D is the horizontal distance to look for on the surface.</p>' +
      '<div class="table-wrap"><table class="rod-table"><thead><tr>' +
        '<th>Rod</th><th>Station (from rig)</th><th>From entry (horiz.)</th><th>Pitch %</th><th>Target depth</th><th>% of bore</th><th>Logged</th>' +
      '</tr></thead><tbody>' + rigRow + rows.join('') + '</tbody></table></div>';
  }

  // Why a user-chosen rig aim cannot land the exit pit (bend-limited steering).
  function startFailText(sp, b) {
    var tgt = HB.fmt.len(G.num(b.plan.exitDepth, 0), b.units, 1);
    var capTxt = HB.fmt.pct(G.num(b.plan.maxRodBend, 0), 1);
    var reason = sp.userReason || sp.reason;
    if (reason === 'shallow') return 'is too shallow \u2014 steering within the max rod bend of ' + capTxt + ' only reaches ' + HB.fmt.len(sp.projected, b.units, 1) + ' of the ' + tgt + ' exit pit.';
    return 'is too steep \u2014 the hole cannot straighten back to the ' + tgt + ' exit pit within the max rod bend of ' + capTxt + ' per rod (projects to ' + HB.fmt.len(sp.projected, b.units, 1) + ').';
  }

  // Auto-measure every GPS-pinned utility's station from the entry point.
  HB.remeasureUtils = function (b) { var n = remeasureUtilityStations(b); G.syncAutoTargets(b); return n; };
  function remeasureUtilityStations(b) {
    var n = 0;
    (b.utilities || []).forEach(function (ut) {
      if (!ut.gps || !b.plan.entryGPS) return;
      var s = G.stationFromLatLng(b, ut.gps);
      if (s != null) { ut.station = +s.toFixed(1); n++; }
    });
    if (n) b.utilities.sort(function (x, y) { return x.station - y.station; });
    return n;
  }

  function sumItem(label, value) {
    return '<div class="sum-item"><span>' + label + '</span><b>' + value + '</b></div>';
  }

  function grabGPS(b, which) {
    if (!navigator.geolocation) { HB.toast('Geolocation not supported', 'warn'); return; }
    HB.toast('Getting GPS\u2026', 'info', 1500);
    HB.geoBest(function (pos) {
      if (!pos) { HB.toast('No GPS fix', 'warn'); return; }
      b.plan[which === 'entry' ? 'entryGPS' : 'exitGPS'] = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy) };
      // auto-plan: with both survey points the run length is a measurement —
      // derive it (unless hand-set) and set angles while they're untouched
      var bits = [];
      if (b.plan.entryGPS && b.plan.exitGPS) {
        var hm = G.haversine(b.plan.entryGPS, b.plan.exitGPS);
        if (hm > 0 && !b.plan._runManual) {
          b.plan.horizontalLength = +HB.dist(hm, b.units).toFixed(1);
          bits.push('run ' + HB.fmt.len(b.plan.horizontalLength, b.units, 0));
          if (!b.plan._anglesTouched) {
            var sp0 = G.startPlan(b);
            if (b.plan.entryAngle != null) b.plan.entryAngle = +sp0.recAngle.toFixed(1);
            if (b.plan.exitAngle != null) b.plan.exitAngle = +(-sp0.recAngle).toFixed(1);
            bits.push(HB.anglePct() ? 'pitch ' + HB.degToPct(sp0.recAngle).toFixed(1) + '%' : 'angles ' + sp0.recAngle.toFixed(1) + '\u00B0');
          }
        }
      }
      var n = remeasureUtilityStations(b);
      G.syncAutoTargets(b);
      HB.store.updateBore(b);
      HB.toast((which === 'entry' ? 'Entry' : 'Exit') + ' GPS set (\u00B1' + Math.round(pos.coords.accuracy) + ' m)' +
        (bits.length ? ' \u00B7 auto-plan: ' + bits.join(', ') : '') +
        (n ? ' \u00B7 ' + n + ' utilit' + (n === 1 ? 'y re-measured' : 'ies re-measured') : ''));
      HB.renderTab(b, 'plan');
    });
  }

  /* ---------------- ROD LOG tab ---------------- */

  function renderLog(b, body) {
    var u = b.units;
    var p = G.progress(b);
    var nextN = (b.rods.reduce(function (m, r) { return Math.max(m, r.n); }, 0)) + 1;

    body.innerHTML = '' +
      '<div class="log-layout">' +
        '<div class="panel log-panel">' +
          '<h3 class="panel-title">Log a rod <span class="pill" id="log-mode">from locator</span></h3>' +
          '<div id="log-form"></div>' +
        '</div>' +
        '<div class="log-side">' +
          '<div class="summary-strip">' +
            sumItem('Complete', HB.fmt.pct(p.pct)) +
            sumItem('Rods logged', p.rodCount + ' / ' + p.plannedRods) +
            sumItem('Hole drilled', HB.fmt.len(p.lastStation, b.units, 1)) +
            sumItem('Remaining', HB.fmt.len(p.remaining, b.units, 1)) +
          '</div>' +
          '<div id="log-profile" class="profile-host"></div>' +
        '</div>' +
      '</div>' +
      '<div class="panel rod-table-panel">' +
        '<div class="panel-title-row"><h3 class="panel-title">Rod log</h3>' +
        '<button class="btn small ghost" data-addrod-at-plan>\u26A1 +1 rod at planned depth</button></div>' +
        '<div id="rod-table" class="table-wrap"></div>' +
      '</div>';

    buildLogForm(b, nextN);
    renderRodTable(b);
    HB.viz.profile(HB.$('#log-profile'), b, { interactive: true, compact: true });

    HB.on(body, 'click', '[data-addrod-at-plan]', function () {
      var n = nextRod(b);
      var d = G.plannedDepthAtStation(b.plan, n * G.rodLength(b));
      addRod(b, { n: n, depth: +d.toFixed(2) });
    });
  }

  function nextRod(b) {
    return (b.rods.reduce(function (m, r) { return Math.max(m, r.n); }, 0)) + 1;
  }

  function buildLogForm(b, editN) {
    var host = HB.$('#log-form');
    var editing = editN != null && b.rods.some(function (r) { return r.n === editN; });
    var rec = editing ? b.rods.find(function (r) { return r.n === editN; }) : null;
    var n = editing ? editN : nextRod(b);
    var rl = G.rodLength(b);
    var planned = G.plannedDepthAtStation(b.plan, n * rl);
    var prevDepth = editing
      ? (n === 1 ? 0 : (b.rods.find(function (r) { return r.n === n - 1; }) || {}).depth || 0)
      : (b.rods.length ? (b.rods.slice().sort(function (x, y) { return y.n - x.n; })[0]).depth : 0);
    var estAngle = Math.atan2((rec ? rec.depth : planned) - prevDepth, rl) / G.DEG;

    var totalNav = nextRod(b);
    host.innerHTML = '' +
      '<div class="rod-nav">' +
        '<button class="btn small ghost" data-rod-prev' + (n <= 1 ? ' disabled' : '') + '>\u25C0 Prev</button>' +
        '<div class="rod-nav-pos">Rod <b>' + n + '</b> / ' + totalNav + '</div>' +
        '<button class="btn small ghost" data-rod-next' + (n >= totalNav ? ' disabled' : '') + '>Next \u25B6</button>' +
      '</div>' +
      '<div class="log-hero">' +
        '<div class="log-rodnum">Rod <b id="lf-n">' + n + '</b></div>' +
        '<div class="log-meta">Station ' + HB.fmt.len(n * rl, b.units, 1) + ' &middot; planned depth <b>' + HB.fmt.len(planned, b.units, 2) + '</b></div>' +
      '</div>' +
      '<div class="grid2">' +
        '<label class="field"><span>Depth from locator (' + HB.unitLabel(b.units) + ') *</span>' +
          '<input class="input big-input" id="lf-depth" type="number" step="0.01" inputmode="decimal" value="' + (rec ? G.num(rec.depth, 0) : '') + '" placeholder="e.g. ' + planned.toFixed(2) + '"></label>' +
        '<label class="field"><span>Inclination (' + (HB.anglePct() ? '% grade' : '\u00B0') + ', optional)</span>' +
          '<input class="input big-input" id="lf-angle" type="number" step="0.1" value="' + (rec && rec.angle != null ? (HB.anglePct() ? +HB.degToPct(G.num(rec.angle, 0)).toFixed(2) : G.num(rec.angle, 0)) : (HB.anglePct() ? +HB.degToPct(estAngle).toFixed(2) : estAngle.toFixed(1))) + '"></label>' +
      '</div>' +
      '<label class="field"><span>Note</span><input class="input" id="lf-note" value="' + HB.esc(rec ? (rec.note || '') : '') + '" placeholder="e.g. hard ground, steer left\u2026"></label>' +
      '<div class="photo-row">' +
        '<button class="btn primary" id="lf-photo">\uD83D\uDCF8 ' + (rec && rec.photo ? 'Replace photo' : 'Photo of locator') + '</button>' +
        '<button class="btn ghost" id="lf-gps">\uD83D\uDCCD Pin GPS at rod</button>' +
        '<span id="lf-gps-val" class="gps-val small">' + (rec && rec.gps ? rec.gps.lat.toFixed(5) + ', ' + rec.gps.lng.toFixed(5) : '') + '</span>' +
      '</div>' +
      '<div id="lf-photo-thumb" class="lf-thumb"></div>' +
      '<div id="lf-ocr" class="lf-ocr"></div>' +
      '<div class="log-actions">' +
        (editing ? '<button class="btn ghost" id="lf-cancel">Cancel</button>' : '') +
        '<button class="btn primary huge" id="lf-save">' + (editing ? 'Update rod' : '\u2713 Log rod ' + n) + '</button>' +
      '</div>';

    var photoData = rec && rec.photo ? rec.photo : null;
    var gpsData = rec && rec.gps ? rec.gps : null;
    renderThumb(photoData);

    function renderThumb(d) {
      var t = HB.$('#lf-photo-thumb');
      t.innerHTML = d ? '<img src="' + d + '" alt="locator photo">' : '';
    }

    HB.$('#lf-photo').onclick = function () {
      HB.viz.cameraModal(function (dataURL) {
        photoData = dataURL;
        renderThumb(dataURL);
        HB.$('#lf-photo').innerHTML = '\uD83D\uDCF8 Replace photo';
        runOcrFill(b, dataURL);
      });
    };
    HB.$('#lf-gps').onclick = function () {
      if (!navigator.geolocation) return HB.toast('Geolocation not supported', 'warn');
      HB.geoBest(function (pos) {
      if (!pos) { HB.toast('No GPS fix', 'warn'); return; }
        gpsData = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy) };
        HB.$('#lf-gps-val').textContent = gpsData.lat.toFixed(6) + ', ' + gpsData.lng.toFixed(6) + ' \u00B1' + gpsData.acc + ' m';
        if (gpsData.acc > 10) HB.toast('GPS \u00B1' + gpsData.acc + ' m \u2014 weak fix; hold still, re-pin, or type surveyed coords', 'warn', 4000);
        HB.toast('GPS pinned');
      });
    };
    var cancel = HB.$('#lf-cancel');
    if (cancel) cancel.onclick = function () { renderTab(b, 'log'); };

    // rod navigation — step between rods without leaving the panel
    var prevB = HB.$('[data-rod-prev]'), nextB = HB.$('[data-rod-next]');
    if (prevB) prevB.onclick = function () { if (n > 1) buildLogForm(b, n - 1); };
    if (nextB) nextB.onclick = function () { if (n < totalNav) buildLogForm(b, n + 1); };
    host.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowLeft' && n > 1) buildLogForm(b, n - 1);
      else if (e.key === 'ArrowRight' && n < totalNav) buildLogForm(b, n + 1);
    });

    HB.$('#lf-depth').focus();
    HB.$('#lf-save').onclick = function () {
      var depth = parseFloat(HB.$('#lf-depth').value);
      if (!isFinite(depth)) { HB.toast('Enter the depth from the locator', 'warn'); HB.$('#lf-depth').focus(); return; }
      var angle = parseFloat(HB.$('#lf-angle').value);
      if (isFinite(angle) && HB.anglePct()) angle = HB.pctToDeg(angle);
      var note = HB.$('#lf-note').value.trim();
      var data = { n: n, depth: depth, angle: isFinite(angle) ? angle : null, note: note, photo: photoData, gps: gpsData, ts: Date.now() };
      if (editing) {
        Object.assign(rec, data);
        HB.store.updateBore(b);
        HB.toast('Rod ' + n + ' updated');
      } else {
        addRod(b, data);
      }
    };
    HB.$('#lf-depth').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') HB.$('#lf-save').click();
    });
  }

  // read the locator photo and fill the form fields automatically
  function runOcrFill(b, dataURL) {
    var host = HB.$('#lf-ocr');
    if (host) host.innerHTML = '<span class="muted">Reading locator\u2026</span>';
    HB.viz.readLocator(dataURL, function (status, progress) {
      if (host && progress != null) {
        host.innerHTML = '<span class="muted">Reading locator\u2026 ' + Math.round(progress * 100) + '%</span>';
      }
    }).then(function (r) {
      if (!host) return;
      if (!r) {
        if (host) host.innerHTML = '<span class="muted">No locator readings found on that photo</span>';
        HB.toast('No locator readings on that photo \u2014 nothing was filled. Retake it straight-on and steady, screen filling the frame.', 'warn', 4600);
        return;
      }
      if (r.depth != null) HB.$('#lf-depth').value = r.depth;
      if (r.angle != null) HB.$('#lf-angle').value = HB.anglePct() ? +HB.degToPct(r.angle).toFixed(2) : r.angle;
      var bits = [];
      if (r.depth != null) bits.push('depth ' + HB.fmt.len(r.depth, b.units, 2));
      if (r.angle != null) bits.push('angle ' + HB.fmt.angle(r.angle));
      if (r.rod != null) bits.push('rod #' + r.rod);
      host.innerHTML =
        '<div class="ocr-read">\uD83D\uDCDD Filled from photo: ' + (bits.join(' \u00B7 ') || 'nothing recognised \u2014 tap a number below') + '</div>' +
        (r.nums && r.nums.length
          ? '<div class="ocr-chips">' + r.nums.slice(0, 10).map(function (n) {
              return '<button class="chip" data-ocr-num="' + n + '">' + n + '</button>';
            }).join('') + '</div>'
          : '');
      HB.$$('#lf-ocr [data-ocr-num]').forEach(function (c) {
        c.onclick = function () { HB.$('#lf-depth').value = c.dataset.ocrNum; };
      });
      HB.toast(bits.length ? 'Filled from photo \u2014 check it' : 'Photo read \u2014 tap a number to fill depth', 'info', 3200);
    });
  }

  function addRod(b, data) {
    var existing = b.rods.find(function (r) { return r.n === data.n; });
    if (existing) Object.assign(existing, data);
    else b.rods.push(data);
    b.rods.sort(function (x, y) { return x.n - y.n; });
    if (b.status === 'planned') b.status = 'drilling';
    HB.store.updateBore(b);
    var p = G.progress(b);
    HB.toast('Rod ' + data.n + ' logged — ' + HB.fmt.pct(p.pct) + ' complete');
    renderTab(b, 'log');
  }
  HB.addRod = addRod;

  function renderRodTable(b) {
    var host = HB.$('#rod-table');
    var rows = G.computeRods(b);
    var logged = rows.filter(function (r) { return r.logged; });

    if (!logged.length) {
      host.innerHTML = '<div class="empty small"><p class="muted">No rods logged yet. Use the panel on the left — snap a photo of the locator and it will read the depth for you.</p></div>';
      return;
    }

    var maxBend = G.num(b.plan.maxRodBend, 0);
    var over = logged.filter(function (r) { return r.bendOk === false; });
    var bannerHtml = (maxBend > 0 && over.length)
      ? '<div class="bend-warn">\u26A0 ' + over.length + ' rod' + (over.length > 1 ? 's' : '') +
        ' over the max rod bend (' + HB.fmt.pct(maxBend, 1) + ' change per rod): rod ' + over.map(function (r) { return r.n; }).join(', ') + '</div>'
      : (maxBend > 0 ? '<div class="bend-ok">Max rod bend ' + HB.fmt.pct(maxBend, 1) + ' — all rods within limit (rod 1 follows the rig)</div>' : '');

    var html = bannerHtml + '<table class="rod-table"><thead><tr>' +
      '<th>Rod</th><th>Station (rig)</th><th>Planned</th><th>Depth</th><th>Var</th>' +
      '<th>Incl.</th><th class="hl">Bore %</th><th class="hl">Depth %</th><th></th><th></th>' +
      '</tr></thead><tbody>';

    logged.forEach(function (r) {
      var rec = r.logged;
      var varClass = r.variance == null ? '' : (Math.abs(r.variance) < 0.15 ? 'ok' : (Math.abs(r.variance) < 0.5 ? 'warn' : 'bad'));
      html += '<tr data-rod="' + r.n + '" class="' + (r.done ? '' : 'pending') + '">' +
        '<td><b>' + r.n + '</b></td>' +
        '<td>' + HB.fmt.len(r.station, b.units, 1) + '</td>' +
        '<td class="muted">' + HB.fmt.len(r.planned, b.units, 2) + '</td>' +
        '<td><b>' + HB.fmt.len(r.depth, b.units, 2) + '</b>' + (rec.photo ? ' \uD83D\uDCF8' : '') + '</td>' +
        '<td class="' + varClass + '">' + (r.variance == null ? '—' : (r.variance >= 0 ? '+' : '') + HB.fmt.num(r.variance, 2)) + '</td>' +
        '<td class="' + (r.bendOk === false ? 'bad' : '') + '">' + (r.inclination == null ? '—' : HB.fmt.angle(r.inclination)) + (r.bendOk === false ? ' \u26A0' : '') + '</td>' +
        '<td class="hl"><div class="miniprog"><div style="width:' + Math.min(r.borePct, 100) + '%"></div></div><span>' + HB.fmt.pct(r.borePct, 1) + '</span></td>' +
        '<td class="hl"><span class="dpct">' + HB.fmt.pct(Math.min(r.depthPct, 999), 0) + '</span></td>' +
        '<td class="row-act">' +
          (rec.photo ? '<button class="icon-btn" data-view-photo="' + r.n + '" title="View photo">\uD83D\uDD0D</button>' : '') +
          '<button class="icon-btn" data-edit-rod="' + r.n + '" title="Edit">\u270E</button>' +
        '</td>' +
        '<td class="row-act"><button class="icon-btn danger-text" data-del-rod="' + r.n + '" title="Delete">\u2715</button></td>' +
        '</tr>';
    });
    html += '</tbody></table>';
    host.innerHTML = html;

    HB.on(host, 'click', '[data-edit-rod]', function (e, t) {
      e.stopPropagation();
      buildLogForm(b, parseInt(t.dataset.editRod, 10));
      HB.$('.log-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    HB.on(host, 'click', '[data-del-rod]', function (e, t) {
      e.stopPropagation();
      var n = parseInt(t.dataset.delRod, 10);
      HB.ask('Delete rod', 'Delete rod ' + n + '?').then(function (y) {
        if (!y) return;
        b.rods = b.rods.filter(function (r) { return r.n !== n; });
        HB.store.updateBore(b);
        renderTab(b, 'log');
      });
    });
    HB.on(host, 'click', '[data-view-photo]', function (e, t) {
      e.stopPropagation();
      var n = parseInt(t.dataset.viewPhoto, 10);
      var rec = b.rods.find(function (r) { return r.n === n; });
      if (rec && rec.photo) HB.viz.lightbox(rec.photo, 'Rod ' + n + ' locator');
    });
    HB.on(host, 'click', 'tr[data-rod]', function (e, t) {
      if (e.target.closest('button')) return;
      var n = parseInt(t.dataset.rod, 10);
      buildLogForm(b, n);
      HB.viz.highlightRod(n);
      HB.$('.log-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  /* ---------------- UTILITIES tab ---------------- */

  function renderUtilities(b, body) {
    var hits = (b.utilities || []).map(function (ut) { return { ut: ut, pr: G.utilityProximity(b, ut) }; })
      .filter(function (x) { return x.pr && x.pr.hit; });
    body.innerHTML = (hits.length ? '<div class="bend-warn">' + hits.map(function (x) {
      return '\u26A0 <b>' + HB.esc(x.ut.name) + '</b>: bore path within ' + HB.fmt.len(x.pr.radius, b.units, 0) +
        ' of it at station ' + HB.fmt.len(x.pr.station, b.units, 1) + ' (bore ' + HB.fmt.len(x.pr.boreDepth, b.units, 2) +
        ' vs utility ' + HB.fmt.dia(x.ut.depth) + ', separation ' + HB.fmt.len(x.pr.dist, b.units, 1) +
        '). Verify the locate and slow down.';
    }).join('<br>') + '</div>' : '') + '<div class="tab-grid">' +
        '<div class="panel span2">' +
          '<h3 class="panel-title">Crossings <span class="pill" id="ut-count"></span>' +
          '<button class="btn ghost small" id="ut-goto-plan" style="margin-left:auto">\u2795 Add / edit on the Plan tab</button></h3>' +
          '<div id="ut-list"></div>' +
        '</div>' +
        '<div class="panel span2">' +
          '<h3 class="panel-title">Creek / feature crossings <span class="pill" id="tg-count">' + (b.plan.targets || []).length + '</span>' +
          '<button class="btn ghost small" id="tg-goto-plan" style="margin-left:auto">\u2795 Add / edit on the Plan tab</button></h3>' +
          '<div id="tg-list2"></div>' +
        '</div>' +
        '<div class="panel span2">' +
          '<h3 class="panel-title">Profile with utilities</h3>' +
          '<div id="ut-profile" class="profile-host"></div>' +
        '</div>' +
      '</div>';

    HB.$('#ut-goto-plan').onclick = function () { HB.go('#/bore/' + b.id + '?tab=plan'); };
    HB.$('#tg-goto-plan').onclick = function () { HB.go('#/bore/' + b.id + '?tab=plan'); };
    // creek/feature crossings are shown here too — deleting stays live on this tab
    HB.on(body, 'click', '[data-tg-del]', function (e, t) {
      b.plan.targets = (b.plan.targets || []).filter(function (x) { return x.id !== t.dataset.tgDel; });
      HB.store.updateBore(b);
      renderTab(b, 'utilities');
    });

    renderUtilityList(b, 'utilities');
    renderTargetList(b, HB.$('#tg-list2'));
    HB.viz.profile(HB.$('#ut-profile'), b, { interactive: true, showUtilities: true });
  }

  function renderUtilityList(b, tab) {
    tab = tab || 'utilities';
    // the crossings list lives on the Utilities tab AND inside the plan-tab
    // dropdown — refresh in the tab the action came from (plan partial so the
    // dropdown keeps its open state)
    function after() { if (tab === 'plan') refreshPlanDerived(b); else renderTab(b, 'utilities'); }
    var host = HB.$('#ut-list');
    var cc = HB.$('#ut-count');
    if (cc) cc.textContent = b.utilities.length + (b.utilities.length === 1 ? ' crossing' : ' crossings');
    if (!b.utilities.length) {
      host.innerHTML = '<div class="empty small"><p class="muted">No utilities logged. Add the pipes and cables the bore crosses.</p></div>';
      return;
    }
    host.innerHTML = '<div class="ut-list">' + b.utilities.map(function (ut) {
      var c = G.utilityCover(b, ut);
      var pr = G.utilityProximity(b, ut);
      var ty = HB.UTIL_TYPES[ut.type] || HB.UTIL_TYPES.other;
      var statusLabel = { ok: 'OK', low: 'Low cover', clash: 'Clash', 'wrong-way': 'Wrong side' }[c.status] || c.status;
      var statusColor = { ok: '#27ae60', low: '#f2994a', clash: '#eb5757', 'wrong-way': '#9b51e0' }[c.status] || '#828282';
      var crossLabel = c.crossing === 'over' ? 'bore OVER' : 'bore UNDER';
      return '<div class="ut-item" data-ut="' + ut.id + '">' +
        '<span class="ut-ico" style="background:' + ty.color + '22;color:' + ty.color + '">' + ty.icon + '</span>' +
        '<div class="ut-main">' +
          '<div class="ut-name">' + HB.esc(ut.name) + ' <span class="ut-type">' + ty.label + '</span></div>' +
          '<div class="ut-sub">Station ' + HB.fmt.len(ut.station, b.units, 1) + ' &middot; depth ' + HB.fmt.dia(ut.depth) +
            ' &middot; <b>' + crossLabel + '</b>' +
            (ut.diameter ? ' &middot; \u2300' + HB.fmt.dia(ut.diameter) : '') +
            (ut.gps ? ' &middot; <span title="GPS located">\uD83D\uDCCD located</span>' : '') +
            (pr && pr.hit ? ' &middot; <span class="ut-hit" title="Bore path inside alert radius">\u26A0 within ' + HB.fmt.len(pr.radius, b.units, 0) + '</span>' : '') + '</div>' +
        '</div>' +
        '<div class="ut-calc">' +
          '<div><span>need bore @</span><b>' + HB.fmt.len(c.requiredBoreDepth, b.units, 2) + '</b></div>' +
          '<div><span>bore is @</span><b>' + HB.fmt.len(c.boreDepth, b.units, 2) + '</b></div>' +
          '<div><span>clearance</span><b>' + HB.fmt.len(c.clearance, b.units, 2) + '</b></div>' +
        '</div>' +
        '<span class="ut-status" style="--c:' + statusColor + '">' + statusLabel + '</span>' +
        '<div class="ut-act">' +
          (ut.gps ? '<button class="icon-btn" data-ut-rem="' + ut.id + '" title="Re-measure station from pinned GPS">\u21BB</button>' : '') +
          '<button class="icon-btn" data-ut-edit="' + ut.id + '" title="Edit">\u270E</button>' +
          '<button class="icon-btn danger-text" data-ut-del="' + ut.id + '" title="Delete">\u2715</button>' +
        '</div>' +
      '</div>';
    }).join('') + '</div>';

    if (!host._hbWired) {   // plan-tab refreshes reuse this host — wire once (bug-#4 pattern)
    host._hbWired = true;
    HB.on(host, 'click', '[data-ut-rem]', function (e, t) {
      var ut = b.utilities.find(function (x) { return x.id === t.dataset.utRem; });
      if (!ut || !ut.gps) return;
      if (!b.plan.entryGPS) { HB.toast('Set entry GPS (or type coords) first', 'warn'); return; }
      var m = G.stationFromLatLng(b, ut.gps);
      if (m == null) { HB.toast('Could not measure a station from that GPS', 'warn'); return; }
      ut.station = +m.toFixed(1);
      b.utilities.sort(function (x, z) { return x.station - z.station; });
      HB.store.updateBore(b);
      HB.toast('Station re-measured: ' + HB.fmt.len(ut.station, b.units, 1) + ' from entry');
      after();
    });

    HB.on(host, 'click', '[data-ut-del]', function (e, t) {
      var delId = t.dataset.utDel;
      b.utilities = b.utilities.filter(function (x) { return x.id !== delId; });
      b.plan.targets = (b.plan.targets || []).filter(function (x) { return x.auto !== delId; });
      e.stopPropagation();
      var id = t.dataset.utDel;
      b.utilities = b.utilities.filter(function (u) { return u.id !== id; });
      HB.store.updateBore(b);
      after();
    });
    HB.on(host, 'click', '[data-ut-edit]', function (e, t) {
      e.stopPropagation();
      var ut = b.utilities.find(function (x) { return x.id === t.dataset.utEdit; });
      if (!ut) return;
      HB.modal({
        title: 'Edit utility',
        body: '' +
          '<label class="field"><span>Name</span><input class="input" id="eu-name" value="' + HB.esc(ut.name) + '"></label>' +
          '<div class="grid2">' +
            '<label class="field"><span>Station (from rig)</span><input class="input" id="eu-st" type="number" step="1" value="' + G.num(ut.station, 0) + '"></label>' +
            '<label class="field"><span>Depth (in)</span><input class="input" id="eu-d" type="number" step="0.1" value="' + G.num(ut.depth, 0) + '"></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Cross the utility</span><select class="input" id="eu-crossing">' +
              '<option value="under"' + ((ut.crossing || 'under') === 'under' ? ' selected' : '') + '>Bore goes UNDER (below) it</option>' +
              '<option value="over"' + (ut.crossing === 'over' ? ' selected' : '') + '>Bore goes OVER (above) it</option>' +
            '</select></label>' +
            '<label class="field"><span>Cover between (' + HB.unitLabel(b.units) + ')</span><input class="input" id="eu-cover" type="number" step="0.1" value="' + G.num(ut.cover, 1) + '"></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Diameter (in)</span><input class="input" id="eu-dia" type="number" step="0.25" value="' + G.num(ut.diameter, 0) + '"></label>' +
            '<label class="field"><span>Alert radius (' + HB.unitLabel(b.units) + ', 0 = off)</span><input class="input" id="eu-radius" type="number" step="0.5" value="' + G.num(ut.radius, 0) + '"></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Note</span><input class="input" id="eu-note" value="' + HB.esc(ut.note || '') + '"></label>' +
          '</div>' +
          '<div class="gps-row">' +
            '<div class="gps-cell"><b>GPS position</b><div id="eu-gps-val" class="gps-val small">' + (ut.gps ? ut.gps.lat.toFixed(5) + ', ' + ut.gps.lng.toFixed(5) : 'not set \u2014 uses station') + '</div></div>' +
            '<button class="btn small" id="eu-gps">\uD83D\uDCCD Use my location</button>' +
            (ut.gps ? '<button class="btn ghost small" id="eu-gps-clear">Clear</button>' : '') +
          '</div>',
        footer: '<button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="eu-save">Save</button>',
        onOpen: function (w) {
          var euGps = ut.gps ? { lat: ut.gps.lat, lng: ut.gps.lng } : null;
          var gpsBtn = w.querySelector('#eu-gps');
          if (gpsBtn) gpsBtn.onclick = function () {
            if (!navigator.geolocation) { HB.toast('Geolocation not supported', 'warn'); return; }
            HB.geoBest(function (pos) {
      if (!pos) { HB.toast('No GPS fix', 'warn'); return; }
              euGps = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy) };
              var m = G.stationFromLatLng(b, euGps);
              w.querySelector('#eu-gps-val').textContent = euGps.lat.toFixed(6) + ', ' + euGps.lng.toFixed(6) + ' \u00B1' + euGps.acc + ' m' +
                (m != null ? '  \u00B7  station \u2248 ' + HB.fmt.len(m, b.units, 1) + ' from entry' : '');
              if (m != null) w.querySelector('#eu-st').value = m.toFixed(1);
              if (euGps.acc > 10) HB.toast('GPS \u00B1' + euGps.acc + ' m \u2014 weak fix; hold still, re-pin, or type surveyed coords', 'warn', 4000);
              HB.toast(m != null ? 'GPS set \u2014 station auto-measured' : 'GPS set \u2014 but entry GPS is missing, station can\u2019t be measured yet', m != null ? 'ok' : 'warn');
            });
          };
          var clr = w.querySelector('#eu-gps-clear');
          if (clr) clr.onclick = function () { euGps = null; w.querySelector('#eu-gps-val').textContent = 'not set \u2014 uses station'; };
          w.querySelector('#eu-save').onclick = function () {
            ut.name = w.querySelector('#eu-name').value.trim() || ut.name;
            ut.station = G.num(w.querySelector('#eu-st').value, ut.station);
            ut.depth = G.num(w.querySelector('#eu-d').value, ut.depth);
            ut.crossing = w.querySelector('#eu-crossing').value;
            ut.cover = G.num(w.querySelector('#eu-cover').value, 1);
            ut.diameter = G.num(w.querySelector('#eu-dia').value, 0);
            ut.radius = G.num(w.querySelector('#eu-radius').value, 0);
            ut.note = w.querySelector('#eu-note').value.trim();
            ut.gps = euGps;
            // GPS wins: re-measure the station from the entry point
            if (ut.gps && b.plan.entryGPS) {
              var m = G.stationFromLatLng(b, ut.gps);
              if (m != null) ut.station = +m.toFixed(1);
            }
            b.utilities.sort(function (x, y) { return x.station - y.station; });
            var chEdit = G.syncAutoTargets(b);
            HB.store.updateBore(b);
            HB.closeModal();
            after();
            if (chEdit.length) HB.toast('Path rerouted to hold cover at ' + chEdit.join(', '));
          };
        }
      });
    });
    }   // end one-time wiring
  }

  /* ---------------- REAMING tab ---------------- */

  var REAM_TYPES = {
    pilot:   { label: 'Pilot' },
    preream: { label: 'Pre-ream' },
    final:   { label: 'Final' }
  };

  // build a sensible pilot -> pre-reams -> final sequence from the plan diameters
  function suggestReaming(plan) {
    var pipe = G.num(plan.pipeDiameter, 0) || 8;       // inches
    var final = G.num(plan.reamerDiameter, 0) || pipe * 1.4;
    var pilot = Math.min(6, pipe * 0.4) || 4;          // ~4-6" pilot
    var steps = 3;
    var ratio = Math.pow(final / pilot, 1 / (steps + 1));
    var rnd = function (v) { return Math.round(v * 4) / 4; };  // nearest 0.25"
    var out = [{ diameter: rnd(pilot), type: 'pilot' }];
    var d = pilot;
    for (var i = 0; i < steps; i++) {
      d *= ratio;
      if (d < final * 0.98) out.push({ diameter: rnd(d), type: 'preream' });
    }
    out.push({ diameter: rnd(final), type: 'final' });
    return out;
  }

  function renderReaming(b, body) {
    body.innerHTML = '' +
      '<div class="tab-grid">' +
        '<div class="panel">' +
          '<h3 class="panel-title">Add reaming stage</h3>' +
          '<div class="grid2">' +
            '<label class="field"><span>Reamer \u2300 (in)</span><input class="input" id="rs-dia" type="number" step="0.25" placeholder="e.g. 12"></label>' +
            '<label class="field"><span>Type</span><select class="input" id="rs-type">' +
              '<option value="pilot">Pilot hole</option>' +
              '<option value="preream">Pre-ream</option>' +
              '<option value="final">Final ream</option>' +
            '</select></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Completed at rod</span><input class="input" id="rs-rod" type="number" step="1" placeholder="optional"></label>' +
            '<label class="field"><span>Date</span><input class="input" id="rs-date" type="date" value="' + new Date().toISOString().slice(0, 10) + '"></label>' +
          '</div>' +
          '<label class="field"><span>Note</span><input class="input" id="rs-note"></label>' +
          '<div class="row-btns">' +
            '<button class="btn primary" id="rs-add" style="flex:1">+ Add stage</button>' +
            '<button class="btn ghost" id="rs-auto">\u26A1 Auto-plan</button>' +
          '</div>' +
          '<p class="hint">Ream the hole up in stages before pulling back the pipe. <b>Auto-plan</b> builds a pilot \u2192 pre-reams \u2192 final sequence from the pipe &amp; reamer diameters on the Plan tab.</p>' +
        '</div>' +
        '<div class="panel">' +
          '<h3 class="panel-title">Reaming sequence <span class="pill" id="rs-count"></span></h3>' +
          '<div id="rs-summary" class="summary-strip"></div>' +
          '<div id="rs-list" class="table-wrap"></div>' +
        '</div>' +
      '</div>';

    HB.$('#rs-add').onclick = function () {
      var dia = parseFloat(HB.$('#rs-dia').value);
      if (!isFinite(dia) || dia <= 0) { HB.toast('Enter the reamer diameter', 'warn'); return; }
      (b.reaming = b.reaming || []).push({
        id: HB.uid(), diameter: dia, type: HB.$('#rs-type').value,
        rod: parseInt(HB.$('#rs-rod').value, 10) || null,
        date: HB.$('#rs-date').value || '', note: HB.$('#rs-note').value.trim()
      });
      HB.store.updateBore(b);
      HB.toast('Stage added');
      renderTab(b, 'reaming');
    };
    HB.$('#rs-auto').onclick = function () {
      var stages = suggestReaming(b.plan);
      b.reaming = stages.map(function (s) {
        return { id: HB.uid(), diameter: s.diameter, type: s.type, rod: null, date: '', note: '' };
      });
      HB.store.updateBore(b);
      HB.toast('Suggested ' + stages.length + ' stages \u2014 mark rods as you go');
      renderTab(b, 'reaming');
    };

    renderReamList(b);
  }

  function renderReamList(b) {
    var host = HB.$('#rs-list');
    var sum = HB.$('#rs-summary');
    var stages = (b.reaming || []).slice().sort(function (a, z) { return a.diameter - z.diameter; });
    var pipe = G.num(b.plan.pipeDiameter, 0);
    HB.$('#rs-count').textContent = stages.length + (stages.length === 1 ? ' stage' : ' stages');

    var finalStage = stages.filter(function (s) { return s.type === 'final'; }).pop() || stages[stages.length - 1];
    sum.innerHTML =
      sumItem('Stages', stages.length) +
      sumItem('Pilot \u2300', stages.length ? HB.fmt.dia(stages[0].diameter) : '\u2014') +
      sumItem('Final \u2300', finalStage ? HB.fmt.dia(finalStage.diameter) : '\u2014') +
      sumItem('\u00D7 pipe', (finalStage && pipe > 0) ? HB.fmt.num(finalStage.diameter / pipe, 2) + '\u00D7' : '\u2014');

    if (!stages.length) {
      host.innerHTML = '<div class="empty small"><p class="muted">No reaming stages yet. Add one manually or hit <b>Auto-plan</b> to generate a sequence.</p></div>';
      return;
    }

    var html = '<table class="rod-table"><thead><tr>' +
      '<th>#</th><th>Reamer \u2300</th><th>Type</th><th>\u00D7 pipe</th><th>Rod</th><th>Date</th><th>Note</th><th></th>' +
      '</tr></thead><tbody>';
    stages.forEach(function (s, i) {
      var ratio = pipe > 0 ? (s.diameter / pipe) : null;
      var tl = (REAM_TYPES[s.type] || {}).label || s.type;
      html += '<tr data-ream="' + s.id + '">' +
        '<td><b>' + (i + 1) + '</b></td>' +
        '<td><b>' + HB.fmt.dia(s.diameter) + '</b></td>' +
        '<td><span class="tag ' + s.type + '">' + tl + '</span></td>' +
        '<td>' + (ratio ? HB.fmt.num(ratio, 2) + '\u00D7' : '\u2014') + '</td>' +
        '<td>' + (s.rod ? '#' + s.rod : '\u2014') + '</td>' +
        '<td class="muted">' + HB.fmt.date(s.date) + '</td>' +
        '<td class="muted">' + HB.esc(s.note || '') + '</td>' +
        '<td class="row-act">' +
          '<button class="icon-btn" data-ream-edit="' + s.id + '" title="Edit">\u270E</button>' +
          '<button class="icon-btn danger-text" data-ream-del="' + s.id + '" title="Delete">\u2715</button>' +
        '</td></tr>';
    });
    html += '</tbody></table>';
    host.innerHTML = html;

    HB.on(host, 'click', '[data-ream-del]', function (e, t) {
      e.stopPropagation();
      var id = t.dataset.reamDel;
      b.reaming = b.reaming.filter(function (s) { return s.id !== id; });
      HB.store.updateBore(b);
      renderTab(b, 'reaming');
    });
    HB.on(host, 'click', '[data-ream-edit]', function (e, t) {
      e.stopPropagation();
      var s = b.reaming.find(function (x) { return x.id === t.dataset.reamEdit; });
      if (!s) return;
      HB.modal({
        title: 'Edit reaming stage',
        body: '' +
          '<div class="grid2">' +
            '<label class="field"><span>Reamer \u2300 (in)</span><input class="input" id="er-dia" type="number" step="0.25" value="' + G.num(s.diameter, 0) + '"></label>' +
            '<label class="field"><span>Type</span><select class="input" id="er-type">' +
              ['pilot', 'preream', 'final'].map(function (k) {
                return '<option value="' + k + '"' + (s.type === k ? ' selected' : '') + '>' + REAM_TYPES[k].label + '</option>';
              }).join('') +
            '</select></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Completed at rod</span><input class="input" id="er-rod" type="number" step="1" value="' + (s.rod || '') + '"></label>' +
            '<label class="field"><span>Date</span><input class="input" id="er-date" type="date" value="' + HB.esc(s.date || '') + '"></label>' +
          '</div>' +
          '<label class="field"><span>Note</span><input class="input" id="er-note" value="' + HB.esc(s.note || '') + '"></label>',
        footer: '<button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="er-save">Save</button>',
        onOpen: function (w) {
          w.querySelector('#er-save').onclick = function () {
            s.diameter = G.num(w.querySelector('#er-dia').value, s.diameter);
            s.type = w.querySelector('#er-type').value;
            s.rod = parseInt(w.querySelector('#er-rod').value, 10) || null;
            s.date = w.querySelector('#er-date').value || '';
            s.note = w.querySelector('#er-note').value.trim();
            HB.store.updateBore(b);
            HB.closeModal();
            renderTab(b, 'reaming');
          };
        }
      });
    });
  }

  /* ---------------- MUD / FLUID tab ---------------- */

  function renderMud(b, body) {
    body.innerHTML = '' +
      '<div class="tab-grid">' +
        '<div class="panel">' +
          '<h3 class="panel-title">Log mud / drilling fluid</h3>' +
          '<div class="grid2">' +
            '<label class="field"><span>At rod (optional)</span><input class="input" id="md-rod" type="number" step="1" placeholder="link to a rod"></label>' +
            '<label class="field"><span>Fluid type</span><select class="input" id="md-fluid">' +
              Object.keys(HB.FLUIDS).map(function (k) {
                return '<option value="' + k + '">' + HB.FLUIDS[k].label + '</option>';
              }).join('') +
            '</select></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Mud weight (sg)</span><input class="input" id="md-sg" type="number" step="0.01" placeholder="e.g. 1.08"></label>' +
            '<label class="field"><span>Viscosity (s)</span><input class="input" id="md-visc" type="number" step="1" placeholder="e.g. 45"></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Volume (m\u00B3)</span><input class="input" id="md-vol" type="number" step="0.1" placeholder="pumped / made up"></label>' +
            '<label class="field"><span>Additives</span><input class="input" id="md-add" placeholder="e.g. xanthan, caustic"></label>' +
          '</div>' +
          '<label class="field"><span>Note</span><input class="input" id="md-note" placeholder="e.g. losses, frac-out, good returns\u2026"></label>' +
          '<button class="btn primary" id="md-add" style="width:100%">+ Add mud entry</button>' +
          '<p class="hint">Track what you pump down the hole \u2014 type, weight, volume and additives \u2014 so you can spot losses and plan make-ups.</p>' +
        '</div>' +
        '<div class="panel">' +
          '<h3 class="panel-title">Mud log <span class="pill" id="md-count"></span></h3>' +
          '<div id="md-summary" class="summary-strip"></div>' +
          '<div id="md-list" class="table-wrap"></div>' +
        '</div>' +
      '</div>';

    HB.$('#md-add').onclick = function () {
      var vol = parseFloat(HB.$('#md-vol').value);
      (b.mud = b.mud || []).push({
        id: HB.uid(),
        rod: parseInt(HB.$('#md-rod').value, 10) || null,
        fluid: HB.$('#md-fluid').value,
        sg: G.num(HB.$('#md-sg').value, 0) || null,
        viscosity: G.num(HB.$('#md-visc').value, 0) || null,
        volume: isFinite(vol) ? vol : null,
        additives: HB.$('#md-add').value.trim(),
        note: HB.$('#md-note').value.trim(),
        ts: Date.now()
      });
      HB.store.updateBore(b);
      HB.toast('Mud entry added');
      renderTab(b, 'mud');
    };

    renderMudList(b);
  }

  function renderMudList(b) {
    var host = HB.$('#md-list');
    var sum = HB.$('#md-summary');
    var entries = (b.mud || []).slice().sort(function (a, z) { return (a.ts || 0) - (z.ts || 0); });
    HB.$('#md-count').textContent = entries.length + (entries.length === 1 ? ' entry' : ' entries');

    var totalVol = entries.reduce(function (s, m) { return s + (G.num(m.volume, 0) || 0); }, 0);
    var lastFluid = entries.length ? (HB.FLUIDS[entries[entries.length - 1].fluid] || {}).label : '\u2014';
    sum.innerHTML =
      sumItem('Entries', entries.length) +
      sumItem('Total volume', totalVol ? HB.fmt.num(totalVol, 1) + ' m\u00B3' : '\u2014') +
      sumItem('Latest fluid', lastFluid);

    if (!entries.length) {
      host.innerHTML = '<div class="empty small"><p class="muted">No mud logged yet. Record the fluid you pump and any losses or additives.</p></div>';
      return;
    }

    var html = '<table class="rod-table"><thead><tr>' +
      '<th>Rod</th><th>Fluid</th><th>SG</th><th>Visc</th><th>Vol m\u00B3</th><th>Additives</th><th>Note</th><th></th>' +
      '</tr></thead><tbody>';
    entries.forEach(function (m) {
      var fl = HB.FLUIDS[m.fluid] || HB.FLUIDS.other;
      html += '<tr data-mud="' + m.id + '">' +
        '<td>' + (m.rod ? '#' + m.rod : '\u2014') + '</td>' +
        '<td><span class="tag ' + m.fluid + '">' + fl.label + '</span></td>' +
        '<td>' + (m.sg ? HB.fmt.num(m.sg, 2) : '\u2014') + '</td>' +
        '<td>' + (m.viscosity ? HB.fmt.num(m.viscosity, 0) + 's' : '\u2014') + '</td>' +
        '<td>' + (m.volume ? HB.fmt.num(m.volume, 1) : '\u2014') + '</td>' +
        '<td class="muted">' + HB.esc(m.additives || '') + '</td>' +
        '<td class="muted">' + HB.esc(m.note || '') + '</td>' +
        '<td class="row-act">' +
          '<button class="icon-btn" data-mud-edit="' + m.id + '" title="Edit">\u270E</button>' +
          '<button class="icon-btn danger-text" data-mud-del="' + m.id + '" title="Delete">\u2715</button>' +
        '</td></tr>';
    });
    html += '</tbody></table>';
    host.innerHTML = html;

    HB.on(host, 'click', '[data-mud-del]', function (e, t) {
      e.stopPropagation();
      var id = t.dataset.mudDel;
      b.mud = b.mud.filter(function (m) { return m.id !== id; });
      HB.store.updateBore(b);
      renderTab(b, 'mud');
    });
    HB.on(host, 'click', '[data-mud-edit]', function (e, t) {
      e.stopPropagation();
      var m = b.mud.find(function (x) { return x.id === t.dataset.mudEdit; });
      if (!m) return;
      HB.modal({
        title: 'Edit mud entry',
        body: '' +
          '<div class="grid2">' +
            '<label class="field"><span>At rod</span><input class="input" id="em-rod" type="number" step="1" value="' + (m.rod || '') + '"></label>' +
            '<label class="field"><span>Fluid</span><select class="input" id="em-fluid">' +
              Object.keys(HB.FLUIDS).map(function (k) {
                return '<option value="' + k + '"' + (m.fluid === k ? ' selected' : '') + '>' + HB.FLUIDS[k].label + '</option>';
              }).join('') +
            '</select></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Mud weight (sg)</span><input class="input" id="em-sg" type="number" step="0.01" value="' + (m.sg || '') + '"></label>' +
            '<label class="field"><span>Viscosity (s)</span><input class="input" id="em-visc" type="number" step="1" value="' + (m.viscosity || '') + '"></label>' +
          '</div>' +
          '<div class="grid2">' +
            '<label class="field"><span>Volume (m\u00B3)</span><input class="input" id="em-vol" type="number" step="0.1" value="' + (m.volume || '') + '"></label>' +
            '<label class="field"><span>Additives</span><input class="input" id="em-add" value="' + HB.esc(m.additives || '') + '"></label>' +
          '</div>' +
          '<label class="field"><span>Note</span><input class="input" id="em-note" value="' + HB.esc(m.note || '') + '"></label>',
        footer: '<button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="em-save">Save</button>',
        onOpen: function (w) {
          w.querySelector('#em-save').onclick = function () {
            m.rod = parseInt(w.querySelector('#em-rod').value, 10) || null;
            m.fluid = w.querySelector('#em-fluid').value;
            m.sg = G.num(w.querySelector('#em-sg').value, 0) || null;
            m.viscosity = G.num(w.querySelector('#em-visc').value, 0) || null;
            var v = parseFloat(w.querySelector('#em-vol').value);
            m.volume = isFinite(v) ? v : null;
            m.additives = w.querySelector('#em-add').value.trim();
            m.note = w.querySelector('#em-note').value.trim();
            HB.store.updateBore(b);
            HB.closeModal();
            renderTab(b, 'mud');
          };
        }
      });
    });
  }

  /* ---------------- MAP tab ---------------- */

  function renderMapTab(b, body) {
    body.innerHTML = '' +
      '<div class="map-toolbar">' +
        '<div class="seg" id="map-style">' +
          '<button data-ms="satellite" class="' + (HB.store.data.settings.imagery === 'satellite' ? 'on' : '') + '">Satellite</button>' +
          '<button data-ms="topo" class="' + (HB.store.data.settings.imagery === 'topo' ? 'on' : '') + '">Topo</button>' +
          '<button data-ms="street" class="' + (HB.store.data.settings.imagery === 'street' ? 'on' : '') + '">Street</button>' +
        '</div>' +
        '<button class="btn small ghost" id="map-follow">\u2316 Recentre on bore</button>' +
        '<button class="btn small ghost' + (HB._mapEdit ? ' on' : '') + '" id="map-edit">\u270F Move points</button>' +
        '<label class="chk"><input type="checkbox" id="map-labels" checked> Labels</label>' +
      '</div>' +
      '<div id="map-host" class="map-host"></div>' +
      '<div class="map-legend" id="map-legend"></div>';

    HB.viz.map(HB.$('#map-host'), b);
    HB.on(body, 'click', '[data-ms]', function (e, t) {
      HB.store.data.settings.imagery = t.dataset.ms;
      HB.store.save();
      HB.$$('#map-style button').forEach(function (x) { x.classList.toggle('on', x === t); });
      HB.viz.map(HB.$('#map-host'), b, true);
    });
    HB.$('#map-follow').onclick = function () { HB.viz.mapFollow(); };
    HB.$('#map-edit').onclick = function () {
      HB._mapEdit = !HB._mapEdit;
      renderTab(b, 'map');
      HB.toast(HB._mapEdit ? 'Edit mode: drag entry / exit / utility points to move them' : 'Edit mode off', 'info', 2500);
    };
    HB.$('#map-labels').onchange = function (e) { HB.viz.mapLabels(e.target.checked); };

    // legend
    var leg = HB.$('#map-legend');
    leg.innerHTML =
      '<span class="lg"><i style="background:#27ae60"></i>Entry</span>' +
      '<span class="lg"><i style="background:#eb5757"></i>Exit</span>' +
      '<span class="lg"><i style="background:#2f80ed"></i>Bore path</span>' +
      Object.keys(HB.UTIL_TYPES).map(function (k) {
        return '<span class="lg"><i style="background:' + HB.UTIL_TYPES[k].color + '"></i>' + HB.UTIL_TYPES[k].label + '</span>';
      }).join('');
  }

  /* ---------------- PHOTOS tab ---------------- */

  function renderPhotos(b, body) {
    var shots = [];
    b.rods.forEach(function (r) { if (r.photo) shots.push({ url: r.photo, label: 'Rod ' + r.n, ts: r.ts }); });
    (b.photos || []).forEach(function (p, i) { shots.push({ url: p.url, label: p.label || ('Photo ' + (i + 1)), ts: p.ts }); });

    body.innerHTML = '' +
      '<div class="panel">' +
        '<div class="panel-title-row"><h3 class="panel-title">Locator photos <span class="pill">' + shots.length + '</span></h3>' +
        '<button class="btn small primary" id="ph-add">\uD83D\uDCF8 Add photo</button></div>' +
        (shots.length
          ? '<div class="gallery">' + shots.map(function (s, i) {
              return '<figure class="gal-item" data-gal="' + i + '"><img src="' + s.url + '" alt="" loading="lazy"><figcaption>' + HB.esc(s.label) + '</figcaption></figure>';
            }).join('') + '</div>'
          : '<div class="empty small"><p class="muted">No photos yet. Snap the locator display while drilling and they will be saved here.</p></div>') +
      '</div>';

    HB.$('#ph-add').onclick = function () {
      HB.viz.cameraModal(function (dataURL) {
        (b.photos = b.photos || []).push({ url: dataURL, label: 'Site photo', ts: Date.now() });
        HB.store.updateBore(b);
        renderTab(b, 'photos');
      });
    };
    HB.on(body, 'click', '[data-gal]', function (e, t) {
      var s = shots[parseInt(t.dataset.gal, 10)];
      if (s) HB.viz.lightbox(s.url, s.label);
    });
  }

  /* ---------------- PDF / print report ---------------- */

  function collectShots(b) {
    var shots = [];
    (b.rods || []).forEach(function (r) { if (r.photo) shots.push({ url: r.photo, label: 'Rod ' + r.n }); });
    (b.photos || []).forEach(function (p, i) { shots.push({ url: p.url, label: p.label || ('Photo ' + (i + 1)) }); });
    return shots;
  }

  function renderReport(b) {
    var u = b.units;
    var p = G.progress(b);
    var st = HB.STATUS[b.status] || HB.STATUS.planned;
    var rows = G.computeRods(b).filter(function (r) { return r.logged; });
    var md = G.maxDepth(b.plan);
    var pipe = G.num(b.plan.pipeDiameter, 0);
    function kv(label, val) { return '<div class="rp-kv"><span>' + label + '</span><b>' + val + '</b></div>'; }

    var html = '' +
      '<div class="rp-title">' +
        '<div><h1>' + HB.esc(b.name) + '</h1>' +
          '<div class="rp-sub">' + [b.site, b.customer, b.rig, b.operator].filter(Boolean).map(HB.esc).join(' &middot; ') + '</div></div>' +
        '<div class="rp-stamp"><span class="badge" style="--c:' + st.color + '">' + st.label + '</span>' +
          '<div class="rp-date">' + HB.fmt.date(b.date) + '</div></div>' +
      '</div>' +

      '<h2 class="rp-h">Bore plan</h2>' +
      '<div class="rp-grid">' +
        kv('Rod length', HB.fmt.len(b.plan.rodLength, u, 2)) +
        kv('Run length (horiz.)', HB.fmt.len(p.horizontal, u, 1)) +
        kv('Hole length (along)', HB.fmt.len(p.alongHole, u, 1)) +
        kv('Max depth', HB.fmt.len(md, u, 2)) +
        kv('Entry pit depth', HB.fmt.len(b.plan.entryDepth, u, 2)) +
        kv('Exit cover', HB.fmt.len(b.plan.exitDepth, u, 2)) +
        kv('Pipe \u2300', HB.fmt.dia(b.plan.pipeDiameter)) +
        kv('Reamer \u2300', HB.fmt.dia(b.plan.reamerDiameter)) +
        kv('Max rod bend', b.plan.maxRodBend ? HB.fmt.pct(b.plan.maxRodBend, 1) : '\u2014') +
        kv('Product', HB.esc(b.plan.product || '\u2014')) +
        kv('811 / One Call ticket', HB.esc(b.ticket || '\u2014')) +
        kv('Rig + rod 1 (one assembly)', HB.fmt.pct(G.entryPitch(b.plan).pct, 1) + ' (' + HB.fmt.num(G.entryPitch(b.plan).deg, 1) + '\u00B0)') +
        (b.plan.targets || []).map(function (tg) {
          var st = G.stationFromHorizontal(b.plan, tg.horiz);
          return kv('Target: ' + HB.esc(tg.name), HB.fmt.len(tg.horiz, u, 1) + ' \u00B7 ' +
            (tg.featDepth != null
              ? 'bed ' + HB.fmt.len(tg.featDepth, u, 2) + ' + ' + HB.fmt.len(G.num(tg.below, 0), u, 2) + ' below \u2192 design \u2265 ' + HB.fmt.len(tg.depth, u, 2)
              : 'req ' + HB.fmt.len(tg.depth, u, 2)) +
            ' \u00B7 design ' + HB.fmt.len(G.plannedDepthAtStation(b.plan, st), u, 2));
        }).join('') +
      '</div>' +
      ((b.plan.entryGPS || b.plan.exitGPS)
        ? '<div class="rp-gps">GPS &mdash; entry: ' +
          (b.plan.entryGPS ? b.plan.entryGPS.lat.toFixed(5) + ', ' + b.plan.entryGPS.lng.toFixed(5) : '\u2014') +
          ' &middot; exit: ' +
          (b.plan.exitGPS ? b.plan.exitGPS.lat.toFixed(5) + ', ' + b.plan.exitGPS.lng.toFixed(5) : '\u2014') + '</div>'
        : '') +

      '<h2 class="rp-h">Profile</h2>' +
      '<div id="report-profile" class="profile-host"></div>' +

      '<h2 class="rp-h">Site map</h2>' +
      '<div id="report-map" class="rp-map"></div>' +

      '<h2 class="rp-h">Rod log <span class="rp-count">' + p.rodCount + ' rods &middot; ' + HB.fmt.pct(p.pct) + ' complete</span></h2>' +
      (rows.length
        ? '<table class="rod-table rp-table"><thead><tr><th>Rod</th><th>Station (rig)</th><th>Planned</th><th>Depth</th><th>Var</th><th>Incl.</th><th>Bore&nbsp;%</th><th>Depth&nbsp;%</th><th>Note</th></tr></thead><tbody>' +
          rows.map(function (r) {
            var vc = Math.abs(r.variance) < 0.15 ? 'ok' : (Math.abs(r.variance) < 0.5 ? 'warn' : 'bad');
            return '<tr><td><b>' + r.n + '</b></td><td>' + HB.fmt.len(r.station, u, 1) + '</td><td>' + HB.fmt.len(r.planned, u, 2) +
              '</td><td><b>' + HB.fmt.len(r.depth, u, 2) + '</b></td><td class="' + vc + '">' + (r.variance >= 0 ? '+' : '') + HB.fmt.num(r.variance, 2) +
              '</td><td>' + HB.fmt.angle(r.inclination) + (r.bendOk === false ? ' \u26A0' : '') +
              '</td><td>' + HB.fmt.pct(r.borePct, 1) + '</td><td>' + HB.fmt.pct(Math.min(r.depthPct, 999), 0) +
              '</td><td class="muted">' + HB.esc(r.logged.note || '') + '</td></tr>';
          }).join('') + '</tbody></table>'
        : '<p class="muted">No rods logged.</p>') +

      (b.utilities.length
        ? '<h2 class="rp-h">Utilities</h2><table class="rod-table rp-table"><thead><tr><th>Name</th><th>Type</th><th>Station (rig)</th><th>Depth</th><th>Crossing</th><th>Cover</th><th>Bore @</th><th>Clearance</th><th>Status</th></tr></thead><tbody>' +
          b.utilities.map(function (ut) {
            var c = G.utilityCover(b, ut);
            var ty = HB.UTIL_TYPES[ut.type] || HB.UTIL_TYPES.other;
            return '<tr><td>' + HB.esc(ut.name) + '</td><td>' + ty.label + '</td><td>' + HB.fmt.len(ut.station, u, 1) +
              '</td><td>' + HB.fmt.dia(ut.depth) + '</td><td>' + (c.crossing === 'over' ? 'bore over' : 'bore under') +
              '</td><td>' + HB.fmt.len(c.cover, u, 2) + '</td><td>' + HB.fmt.len(c.boreDepth, u, 2) +
              '</td><td>' + HB.fmt.len(c.clearance, u, 2) + '</td><td>' + c.status + '</td></tr>';
          }).join('') + '</tbody></table>'
        : '') +

      (b.reaming && b.reaming.length
        ? '<h2 class="rp-h">Reaming</h2><table class="rod-table rp-table"><thead><tr><th>#</th><th>Reamer \u2300</th><th>Type</th><th>\u00D7 pipe</th><th>Rod</th><th>Date</th><th>Note</th></tr></thead><tbody>' +
          b.reaming.slice().sort(function (a, z) { return a.diameter - z.diameter; }).map(function (s, i) {
            return '<tr><td>' + (i + 1) + '</td><td><b>' + HB.fmt.dia(s.diameter) + '</b></td><td>' + ((REAM_TYPES[s.type] || {}).label || s.type) +
              '</td><td>' + (pipe > 0 ? HB.fmt.num(s.diameter / pipe, 2) + '\u00D7' : '\u2014') + '</td><td>' + (s.rod ? '#' + s.rod : '\u2014') +
              '</td><td>' + HB.fmt.date(s.date) + '</td><td class="muted">' + HB.esc(s.note || '') + '</td></tr>';
          }).join('') + '</tbody></table>'
        : '') +

      (b.mud && b.mud.length
        ? '<h2 class="rp-h">Mud / fluid</h2><table class="rod-table rp-table"><thead><tr><th>Rod</th><th>Fluid</th><th>SG</th><th>Visc</th><th>Vol m\u00B3</th><th>Additives</th><th>Note</th></tr></thead><tbody>' +
          b.mud.slice().sort(function (a, z) { return (a.ts || 0) - (z.ts || 0); }).map(function (m) {
            var fl = HB.FLUIDS[m.fluid] || HB.FLUIDS.other;
            return '<tr><td>' + (m.rod ? '#' + m.rod : '\u2014') + '</td><td>' + fl.label + '</td><td>' + (m.sg || '\u2014') +
              '</td><td>' + (m.viscosity ? m.viscosity + 's' : '\u2014') + '</td><td>' + (m.volume || '\u2014') +
              '</td><td>' + HB.esc(m.additives || '') + '</td><td class="muted">' + HB.esc(m.note || '') + '</td></tr>';
          }).join('') + '</tbody></table>'
        : '') +

      (function () {
        var shots = collectShots(b);
        if (!shots.length) return '';
        return '<h2 class="rp-h">Locator photos</h2><div class="rp-photos">' +
          shots.map(function (s) { return '<figure><img src="' + s.url + '" alt=""><figcaption>' + HB.esc(s.label) + '</figcaption></figure>'; }).join('') + '</div>';
      })() +

      (b.notes ? '<h2 class="rp-h">Notes</h2><p class="rp-notes">' + HB.esc(b.notes) + '</p>' : '') +

      '<div class="rp-foot">HDD Bore &middot; ' + new Date().toLocaleString() + ' &middot; units: ' + HB.unitLabel(u) + ' (diameters in inches)</div>';

    return html;
  }

  HB.printBore = function (b) {
    var root = HB.$('#report-root');
    if (!root) { root = document.createElement('div'); root.id = 'report-root'; document.body.appendChild(root); }
    root.innerHTML = renderReport(b);
    // NOTE: no theme swap here — the dark palette is scoped to @media screen,
    // so the printed report is always light without touching the app's theme.
    // render off-screen at a fixed width so the profile SVG comes out crisp
    root.style.cssText = 'display:block;position:absolute;left:-10000px;top:0;width:720px;';
    var ph = root.querySelector('#report-profile');
    if (ph) HB.viz.profile(ph, b, { interactive: false, showUtilities: true });
    var rm = root.querySelector('#report-map');
    if (rm) { try { HB.viz.map(rm, b, { quiet: true }); } catch (e) { rm.innerHTML = '<div class="map-msg">Map unavailable.</div>'; } }
    // extra wait when a map is present so Leaflet tiles have a chance to render before print
    setTimeout(function () {
      root.style.cssText = '';
      document.body.classList.add('printing');
      window.print();
      var done = function () {
        document.body.classList.remove('printing');
        window.removeEventListener('afterprint', done);
      };
      window.addEventListener('afterprint', done);
    }, rm ? 500 : 90);
  };

})(window);