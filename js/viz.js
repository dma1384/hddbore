/* ============================================================
   HDD Bore — visuals: SVG profile, Leaflet map, camera + OCR
   ============================================================ */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};
  var G = HB.geom;
  HB.viz = HB.viz || {};

  /* ================= SVG DEPTH PROFILE ================= */

  function niceStep(range, target) {
    var raw = range / Math.max(target, 1);
    var mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    var norm = raw / mag;
    var step = norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10;
    return step * mag;
  }

  function depthColor(d, maxD, minD) {
    var t = maxD === minD ? 0 : (d - minD) / (maxD - minD);
    t = Math.max(0, Math.min(1, t));
    // blue (shallow) -> red (deep)
    var hue = 210 - t * 210;
    return 'hsl(' + hue.toFixed(0) + ',78%,46%)';
  }

  function drawProfile(host, bore, opts) {
    opts = opts || {};
    host._pa = [bore, opts];
    var u = bore.units;
    var W = Math.max(host.clientWidth || 760, 320);
    var H = opts.compact ? 230 : 340;
    var padL = 46, padR = 18, padT = 30, padB = 34;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;

    var plan = bore.plan;
    var total = G.alongHoleLength(plan) || G.num(plan.horizontalLength, 1) || 1;

    // depth range
    var loggedDepths = (bore.rods || []).map(function (r) { return G.num(r.depth, 0); });
    var maxD = Math.max(
      G.maxDepth(plan),
      G.num(plan.entryDepth, 0),
      G.num(plan.exitDepth, 0),
      loggedDepths.length ? Math.max.apply(null, loggedDepths) : 0,
      1
    );
    maxD *= 1.18;
    if (maxD <= 0) maxD = 1;

    var X = function (station) { return padL + (station / total) * plotW; };
    var Y = function (depth) { return padT + (depth / maxD) * plotH; };
    var invX = function (px) { return ((px - padL) / plotW) * total; };

    var svg = [];
    svg.push('<svg class="profile-svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img">');

    // defs: ground hatch
    svg.push('<defs><pattern id="hatch' + bore.id + '" width="7" height="7" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">' +
      '<line x1="0" y1="0" x2="0" y2="7" stroke="#c8b49a" stroke-width="1.4"/></pattern></defs>');

    // soil band above ground line
    svg.push('<rect x="' + padL + '" y="' + (padT - 12) + '" width="' + plotW + '" height="12" fill="url(#hatch' + bore.id + ')" opacity="0.7"/>');

    // depth gridlines + labels
    var dStep = niceStep(maxD, 5);
    for (var d = 0; d <= maxD + 0.0001; d += dStep) {
      var y = Y(d);
      if (y > padT + plotH + 1) break;
      svg.push('<line x1="' + padL + '" y1="' + y + '" x2="' + (padL + plotW) + '" y2="' + y + '" class="grid"/>');
      svg.push('<text x="' + (padL - 7) + '" y="' + (y + 3.5) + '" class="ax" text-anchor="end">' + G.num(d, dStep < 1 ? 1 : 0) + '</text>');
    }
    // station gridlines + labels
    var sStep = niceStep(total, 6);
    for (var s = 0; s <= total + 0.0001; s += sStep) {
      var x = X(s);
      svg.push('<line x1="' + x + '" y1="' + padT + '" x2="' + x + '" y2="' + (padT + plotH) + '" class="grid"/>');
      svg.push('<text x="' + x + '" y="' + (padT + plotH + 16) + '" class="ax" text-anchor="middle">' + G.num(s, sStep < 1 ? 1 : 0) + '</text>');
    }

    // axes titles
    svg.push('<text x="' + (padL - 34) + '" y="' + (padT - 16) + '" class="axl">depth ' + HB.unitLabel(u) + '</text>');
    svg.push('<text x="' + (padL + plotW) + '" y="' + (padT + plotH + 30) + '" class="axl" text-anchor="end">station ' + HB.unitLabel(u) + ' \u2192</text>');
    svg.push('<text x="' + (padL + 4) + '" y="' + (padT - 16) + '" class="ground-lbl">ground surface</text>');

    // ground line
    svg.push('<line x1="' + padL + '" y1="' + padT + '" x2="' + (padL + plotW) + '" y2="' + padT + '" class="ground"/>');

    // ---- planned (design) curve ----
    var prof = G.plannedProfile(plan, 140);
    var plannedPts = prof.map(function (p) { return X(p.station).toFixed(1) + ',' + Y(p.depth).toFixed(1); }).join(' ');
    svg.push('<polyline points="' + plannedPts + '" class="planned"/>');

    // ---- utilities ----
    if ((bore.utilities || []).length && (opts.showUtilities !== false)) {
      bore.utilities.forEach(function (ut) {
        var ty = HB.UTIL_TYPES[ut.type] || HB.UTIL_TYPES.other;
        var ux = X(G.num(ut.station, 0));
        var uy = Y(G.num(ut.depth, 0));
        if (ux < padL - 2 || ux > padL + plotW + 2) return;
        svg.push('<line x1="' + ux + '" y1="' + padT + '" x2="' + ux + '" y2="' + uy + '" class="ut-drop" stroke="' + ty.color + '"/>');
        svg.push('<circle cx="' + ux + '" cy="' + uy + '" r="5" fill="' + ty.color + '" stroke="#fff" stroke-width="1.5"/>');
        if (!opts.compact) {
          svg.push('<text x="' + ux + '" y="' + (uy - 9) + '" class="ut-lbl" text-anchor="middle" fill="' + ty.color + '">' + HB.esc(ut.name) + '</text>');
        }
      });
    }

    // ---- actual path ----
    var act = G.actualProfile(bore);
    if (act.length > 1) {
      var actPts = act.map(function (p) { return X(p.station).toFixed(1) + ',' + Y(p.depth).toFixed(1); }).join(' ');
      svg.push('<polyline points="' + actPts + '" class="actual"/>');
    }

    // rod markers
    (bore.rods || []).forEach(function (r) {
      var rx = X(r.n * G.rodLength(bore));
      var ry = Y(G.num(r.depth, 0));
      var sel = HB._selRod === r.n;
      if (sel) svg.push('<circle cx="' + rx + '" cy="' + ry + '" r="9" class="rod-halo"/>');
      svg.push('<circle cx="' + rx + '" cy="' + ry + '" r="' + (sel ? 5 : 3.6) + '" class="rod-dot" data-rod="' + r.n + '"><title>Rod ' + r.n + ' \u00B7 ' + HB.fmt.len(r.n * G.rodLength(bore), u, 1) + ' \u00B7 depth ' + HB.fmt.len(r.depth, u, 2) + '</title></circle>');
    });

    // entry / exit markers
    var ex = X(0), ey = Y(G.num(plan.entryDepth, 0));
    var xx = X(total), xy = Y(G.num(plan.exitDepth, 0));
    svg.push('<path d="M' + (ex - 6) + ',' + (ey - 9) + ' L' + (ex + 6) + ',' + (ey - 9) + ' L' + ex + ',' + (ey - 1) + ' Z" class="mk-entry"/>');
    svg.push('<text x="' + (ex + 2) + '" y="' + (ey - 13) + '" class="mk-lbl">entry</text>');
    svg.push('<path d="M' + (xx - 6) + ',' + (xy + 9) + ' L' + (xx + 6) + ',' + (xy + 9) + ' L' + xx + ',' + (xy + 1) + ' Z" class="mk-exit"/>');
    svg.push('<text x="' + (xx - 2) + '" y="' + (xy + 22) + '" class="mk-lbl" text-anchor="end">exit</text>');

    // hover guide
    svg.push('<line class="p-guide" x1="0" y1="' + padT + '" x2="0" y2="' + (padT + plotH) + '" style="display:none"/>');

    svg.push('</svg>');

    // legend
    var legend = '<div class="p-legend">' +
      '<span><i class="lg-line planned-l"></i>design</span>' +
      '<span><i class="lg-line actual-l"></i>drilled</span>' +
      (opts.compact ? '' : '<span><i class="lg-dot"></i>rod</span>') +
      '</div>';

    host.innerHTML = svg.join('') + legend + '<div class="p-readout"></div>';

    // ---- interaction ----
    var svgEl = host.querySelector('svg');
    var guide = host.querySelector('.p-guide');
    var readout = host.querySelector('.p-readout');
    var rl = G.rodLength(bore);

    function toVb(e) {
      var rect = svgEl.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) * (W / rect.width),
        y: (e.clientY - rect.top) * (H / rect.height),
        rect: rect
      };
    }

    svgEl.addEventListener('pointermove', function (e) {
      var p = toVb(e);
      if (p.x < padL || p.x > padL + plotW) { guide.style.display = 'none'; readout.textContent = ''; return; }
      guide.style.display = '';
      guide.setAttribute('x1', p.x); guide.setAttribute('x2', p.x);
      var station = invX(p.x);
      var depth = ((p.y - padT) / plotH) * maxD;
      var nearRod = null, bestD = 1e9;
      (bore.rods || []).forEach(function (r) {
        var dd = Math.abs(r.n * rl - station);
        if (dd < bestD) { bestD = dd; nearRod = r; }
      });
      var msg = HB.fmt.len(station, u, 1) + ' \u00B7 ' + HB.fmt.len(Math.max(depth, 0), u, 2) + ' deep';
      if (nearRod && bestD < rl * 0.6) {
        var pr = G.plannedDepthAtStation(plan, nearRod.n * rl);
        msg = 'Rod ' + nearRod.n + ' \u00B7 ' + HB.fmt.len(nearRod.depth, u, 2) +
          ' (design ' + HB.fmt.len(pr, u, 2) + ', ' + (nearRod.depth - pr >= 0 ? '+' : '') + HB.fmt.num(nearRod.depth - pr, 2) + ')';
      }
      readout.textContent = msg;
    });
    svgEl.addEventListener('pointerleave', function () {
      guide.style.display = 'none'; readout.textContent = '';
    });
    svgEl.addEventListener('click', function (e) {
      var c = e.target.closest('[data-rod]');
      if (c) {
        var n = parseInt(c.dataset.rod, 10);
        HB.viz.highlightRod(n);
        if (opts.onRod) opts.onRod(n);
      }
    });
  }

  HB.viz.profile = function (host, bore, opts) {
    if (!host) return;
    host.style.position = 'relative';
    drawProfile(host, bore, opts);
  };

  HB.viz.highlightRod = function (n) {
    HB._selRod = (HB._selRod === n) ? null : n;
    HB.$$('.profile-host').forEach(function (h) { if (h._pa) drawProfile(h, h._pa[0], h._pa[1]); });
  };

  // keep profiles crisp on resize
  var rT;
  root.addEventListener('resize', function () {
    clearTimeout(rT);
    rT = setTimeout(function () {
      HB.$$('.profile-host').forEach(function (h) { if (h._pa && document.body.contains(h)) drawProfile(h, h._pa[0], h._pa[1]); });
    }, 160);
  });

  /* ================= LEAFLET MAP ================= */

  var TILE = {
    satellite: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attr: 'Esri, Maxar, Earthstar Geographics &mdash; SkyView imagery'
    },
    topo: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      attr: 'Esri, USGS, National Geographic'
    },
    street: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      attr: 'Esri, HERE, Garmin'
    }
  };
  var LABELS_URL = 'https://server.arcgisonline.com/arcgis/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';

  HB.viz.map = function (host, bore, forceStyle) {
    if (!host) return;
    if (!root.L) { host.innerHTML = '<div class="map-msg">Map library not loaded (offline?).</div>'; return; }

    var style = HB.store.data.settings.imagery || 'satellite';
    var map = host._map;
    var base, labels;

    if (!map || forceStyle) {
      if (map) { map.remove(); host._map = null; }
      map = L.map(host, { zoomControl: true, attributionControl: true });
      host._map = map;
      base = L.tileLayer(TILE[style].url, { maxZoom: 19, attribution: TILE[style].attr }).addTo(map);
      host._base = base;
      labels = L.tileLayer(LABELS_URL, { maxZoom: 19, attribution: '' }).addTo(map);
      host._labels = labels;
      var chk = HB.$('#map-labels');
      if (chk && !chk.checked) map.removeLayer(labels);
    } else {
      // swap base layer in place
      if (host._base) map.removeLayer(host._base);
      base = L.tileLayer(TILE[style].url, { maxZoom: 19, attribution: TILE[style].attr }).addTo(map);
      host._base = base;
      if (host._labels) base.bringToBack ? base.bringToBack() : 0;
    }

    // clear previous overlays
    (host._overlays || []).forEach(function (l) { map.removeLayer(l); });
    host._overlays = [];
    function add(l) { host._overlays.push(l); return l; }

    var e = bore.plan.entryGPS, x = bore.plan.exitGPS;
    var bounds = [];

    var msgEl = HB.$('#map-msg');

    if (e && x) {
      try {
      // bore path: use per-rod GPS where available, else the straight run
      var pathPts = [];
      var rodsWithGps = (bore.rods || []).filter(function (r) { return r.gps; });
      if (rodsWithGps.length >= 2) {
        pathPts = rodsWithGps.map(function (r) { return [r.gps.lat, r.gps.lng]; });
      } else {
        pathPts = [[e.lat, e.lng], [x.lat, x.lng]];
      }
      // halo first (drawn behind), then the coloured line on top — no bringToBack needed
      add(L.polyline(pathPts, { color: '#ffffff', weight: 9, opacity: 0.35 }).addTo(map));
      add(L.polyline(pathPts, { color: '#2f80ed', weight: 5, opacity: 0.9 }).addTo(map));

      bounds.push([e.lat, e.lng], [x.lat, x.lng]);

      // station ticks coloured by depth
      var maxD = Math.max(G.maxDepth(bore.plan), 1);
      (bore.rods || []).forEach(function (r) {
        var ll = r.gps ? [r.gps.lat, r.gps.lng] : latLngOf(bore, r.n * G.rodLength(bore));
        if (!ll) return;
        var col = depthColor(G.num(r.depth, 0), maxD, 0);
        var m = add(L.circleMarker(ll, {
          radius: 5, color: '#fff', weight: 1.5, fillColor: col, fillOpacity: 1
        }).addTo(map));
        var borePct = (r.n * G.rodLength(bore) / (G.alongHoleLength(bore.plan) || 1)) * 100;
        m.bindTooltip('Rod ' + r.n + ' \u00B7 ' + HB.fmt.len(r.n * G.rodLength(bore), bore.units, 1) +
          '<br>depth ' + HB.fmt.len(r.depth, bore.units, 2) +
          '<br>' + HB.fmt.pct(borePct, 0) + ' of bore',
          { direction: 'top' });
        bounds.push(ll);
      });

      // entry / exit markers
      add(L.circleMarker([e.lat, e.lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#27ae60', fillOpacity: 1 })
        .addTo(map).bindTooltip('ENTRY \u00B7 cover ' + HB.fmt.len(bore.plan.entryDepth, bore.units, 2), { direction: 'top' }));
      add(L.circleMarker([x.lat, x.lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#eb5757', fillOpacity: 1 })
        .addTo(map).bindTooltip('EXIT \u00B7 cover ' + HB.fmt.len(bore.plan.exitDepth, bore.units, 2), { direction: 'top' }));

      // utilities
      (bore.utilities || []).forEach(function (ut) {
        var ll = ut.gps ? [ut.gps.lat, ut.gps.lng] : latLngOf(bore, G.num(ut.station, 0));
        if (!ll) return;
        var ty = HB.UTIL_TYPES[ut.type] || HB.UTIL_TYPES.other;
        var mk = add(L.circleMarker(ll, { radius: 7, color: '#fff', weight: 2, fillColor: ty.color, fillOpacity: 1 }).addTo(map));
        mk.bindTooltip(ty.icon + ' ' + HB.esc(ut.name) + '<br>station ' + HB.fmt.len(ut.station, bore.units, 1) +
          '<br>depth ' + HB.fmt.len(ut.depth, bore.units, 2) +
          (ut.gps ? '<br>\uD83D\uDCCD GPS located' : ''), { direction: 'top' });
        bounds.push(ll);
      });
      } catch (err) {
        HB.toast('Map error: ' + (err.message || err), 'warn', 4500);
        if (window.console) console.error(err);
      }
    }

    // locate control
    if (!host._locate) {
      host._locate = L.control({ position: 'bottomright' });
      host._locate.onAdd = function () {
        var div = L.DomUtil.create('div', 'locate-btn');
        div.innerHTML = '\u2316';
        div.title = 'Show my location';
        L.DomEvent.on(div, 'click', function () {
          navigator.geolocation.getCurrentPosition(function (pos) {
            var ll = [pos.coords.latitude, pos.coords.longitude];
            if (host._me) map.removeLayer(host._me);
            host._me = L.circleMarker(ll, { radius: 7, color: '#fff', weight: 2, fillColor: '#4285f4', fillOpacity: 1 }).addTo(map)
              .bindTooltip('You (\u00B1' + Math.round(pos.coords.accuracy) + ' m)').openTooltip();
            map.panTo(ll);
          });
        });
        return div;
      };
      host._locate.addTo(map);
    }

    // centre
    var centre = (e && x) ? null : (e || x);
    if (bounds.length) {
      try { map.fitBounds(L.latLngBounds(bounds).pad(0.25), { maxZoom: 18 }); }
      catch (err) { map.setView(bounds[0], 16); }
    } else if (centre) {
      map.setView([centre.lat, centre.lng], 16);
    } else if (!map._initiated) {
      map.setView([-33.86, 151.2], 11); // fallback view until GPS is set
      map._initiated = true;
    }

    // tiles can render blank if the container was 0-size at init (e.g. right after a refresh)
    setTimeout(function () { try { map.invalidateSize(); } catch (e) {} }, 0);

    // hint when GPS missing
    var tb = HB.$('.map-toolbar');
    if (tb) {
      var hint = HB.$('#map-hint');
      if (!hint) { hint = document.createElement('span'); hint.id = 'map-hint'; hint.className = 'map-hint'; tb.appendChild(hint); }
      hint.textContent = (e && x) ? '' : 'Set entry & exit GPS on the Plan tab to draw the bore path.';
    }
  };

  function latLngOf(bore, station) {
    var ll = G.stationToLatLng(bore, station);
    return ll ? [ll.lat, ll.lng] : null;
  }

  HB.viz.mapFollow = function () {
    var host = HB.$('#map-host');
    if (host && host._map && host._overlays && host._overlays.length) {
      var group = L.featureGroup(host._overlays);
      try { host._map.fitBounds(group.getBounds().pad(0.25), { maxZoom: 18 }); } catch (e) {}
    }
  };

  HB.viz.mapLabels = function (on) {
    var host = HB.$('#map-host');
    if (host && host._map && host._labels) {
      if (on) host._map.addLayer(host._labels);
      else host._map.removeLayer(host._labels);
    }
  };

  /* ================= CAMERA + OCR ================= */

  HB.viz.cameraModal = function (cb) {
    var body = '' +
      '<div class="cam-wrap">' +
        '<video id="cam-video" playsinline autoplay muted></video>' +
        '<div id="cam-fallback" class="cam-fallback" style="display:none">' +
          '<p class="muted">Camera unavailable — allow camera access, or choose a photo instead.</p>' +
          '<div class="row-btns" style="justify-content:center"><button class="btn ghost" id="cam-retry">\uD83D\uDFB5 Try camera again</button></div>' +
          '<input type="file" id="cam-file" accept="image/*" class="input" style="margin-top:10px">' +
        '</div>' +
        '<div class="cam-controls">' +
          '<button class="btn ghost" id="cam-switch">\uD83D\uDD04 Flip</button>' +
          '<button class="btn primary" id="cam-shoot">\u25CF Capture</button>' +
          '<label class="btn ghost">Upload<input type="file" id="cam-upload" accept="image/*" hidden></label>' +
        '</div>' +
      '</div>';

    var stream = null;
    var facing = 'environment';
    function stopStream() { if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; } }

    HB.modal({
      title: 'Photo of locator display',
      body: body,
      width: '560px',
      footer: '<button class="btn ghost" data-close>Cancel</button>',
      onClose: stopStream,
      onOpen: function (w) {
        var video = w.querySelector('#cam-video');
        function stop() { stopStream(); }

        function start() {
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { fallback(); return; }
          navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1600 } }, audio: false })
            .then(function (s) {
              stream = s;
              video.srcObject = s;
              w.querySelector('#cam-fallback').style.display = 'none';
              video.style.display = '';
            })
            .catch(fallback);
        }
        function fallback() {
          video.style.display = 'none';
          w.querySelector('#cam-fallback').style.display = '';
        }
        w.querySelector('#cam-retry').onclick = function () { start(); };
        start();

        function finish(dataURL) {
          stop();
          HB.closeModal();
          if (dataURL) cb(dataURL);
        }

        w.querySelector('#cam-shoot').onclick = function () {
          if (!stream) { w.querySelector('#cam-upload').click(); return; }
          var v = video;
          var cw = v.videoWidth || 1280, ch = v.videoHeight || 720;
          var canvas = document.createElement('canvas');
          // resize to max 1100px on the long edge
          var scale = Math.min(1, 1100 / Math.max(cw, ch));
          canvas.width = Math.round(cw * scale);
          canvas.height = Math.round(ch * scale);
          canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
          finish(canvas.toDataURL('image/jpeg', 0.74));
        };
        w.querySelector('#cam-switch').onclick = function () {
          facing = facing === 'environment' ? 'user' : 'environment';
          stop(); start();
        };
        w.querySelector('#cam-upload').onchange = function (e) {
          var f = e.target.files[0];
          if (!f) return;
          shrinkFile(f, function (url) { finish(url); });
        };
        w.querySelector('#cam-file').onchange = function (e) {
          var f = e.target.files[0];
          if (!f) return;
          shrinkFile(f, function (url) { finish(url); });
        };
      }
    });
  };

  function shrinkFile(file, cb) {
    var rd = new FileReader();
    rd.onload = function () {
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 1100 / Math.max(img.width, img.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        cb(canvas.toDataURL('image/jpeg', 0.74));
      };
      img.src = rd.result;
    };
    rd.readAsDataURL(file);
  }

  // ---- OCR: read the locator display and fill the fields ----
  var ocrWorker = null, ocrBusy = false;

  // Returns { depth, angle, rod, text, nums } parsed from the photo.
  HB.viz.readLocator = function (dataURL, onProgress) {
    return new Promise(function (resolve) {
      if (typeof Tesseract === 'undefined') { resolve(null); return; }
      if (ocrBusy) { resolve(null); return; }
      ocrBusy = true;
      function makeWorker() {
        try {
          return Tesseract.createWorker('eng', 1, {
            logger: function (m) { if (onProgress && m && m.status != null) onProgress(m.status, m.progress); }
          });
        } catch (e) { return Tesseract.createWorker('eng'); }
      }
      var p = ocrWorker ? Promise.resolve(ocrWorker)
                        : makeWorker().then(function (w) { ocrWorker = w; return w; });
      p.then(function (w) { return w.recognize(dataURL); })
       .then(function (res) { ocrBusy = false; resolve(parseLocator(res.data.text)); })
       .catch(function () { ocrBusy = false; resolve(null); });
    });
  };

  // kept for compatibility — returns just the number list
  HB.viz.readDepth = function (dataURL) {
    return HB.viz.readLocator(dataURL).then(function (r) { return r ? r.nums : null; });
  };

  function parseLocator(text) {
    text = text || '';
    var low = text.toLowerCase();
    var nums = parseNums(text);
    function grab(re) {
      var m = low.match(re);
      return m ? parseFloat(String(m[1]).replace(',', '.')) : null;
    }
    // labelled values are the reliable path (most locators print DEPTH / ANGLE)
    var depth = grab(/depth\s*[:=]?\s*([-+]?\d+(?:[.,]\d+)?)/);
    var angle = grab(/(?:angle|incl(?:ination)?|slope|grade|tilt)\s*[:=]?\s*([-+]?\d+(?:[.,]\d+)?)/);
    var rod = grab(/(?:rod\s*#?|station|dist(?:ance)?|length)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/);
    // heuristic fallbacks when labels can't be read
    if (depth == null) {
      var pl = nums.filter(function (n) { return n > 0 && n < 200; });
      depth = pl.length ? Math.max.apply(null, pl) : null;
    }
    if (angle == null) {
      var rest = nums.filter(function (n) { return n !== depth && Math.abs(n) <= 45; });
      var frac = rest.filter(function (n) { return n % 1 !== 0; });
      angle = frac.length ? frac[0] : (rest.length ? rest[0] : null);
    }
    if (rod == null) {
      var ri = nums.filter(function (n) { return n % 1 === 0 && n > 0 && n < 500 && n !== depth; });
      rod = ri.length ? ri[0] : null;
    }
    return { depth: depth, angle: angle, rod: rod, text: text.trim(), nums: nums };
  }

  function parseNums(text) {
    if (!text) return [];
    var out = [];
    var re = /[-+]?\d+(?:[.,]\d+)?/g, m;
    while ((m = re.exec(text))) {
      var v = parseFloat(m[0].replace(',', '.'));
      if (isFinite(v)) out.push(v);
    }
    return out;
  }

  /* ================= LIGHTBOX ================= */

  HB.viz.lightbox = function (url, label) {
    HB.modal({
      title: label || 'Photo',
      body: '<img class="lightbox-img" src="' + url + '" alt="">',
      width: '820px',
      footer: '<button class="btn ghost" data-close>Close</button>'
    });
  };

})(window);