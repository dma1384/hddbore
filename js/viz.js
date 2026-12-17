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

  // Catmull-Rom → cubic Bézier path through points: passes EXACTLY through
  // every point, tangents average the neighbours → one clean curve, no
  // straight-chord corners (used for the logged/actual path).
  function smoothD(pts) {
    var n = pts.length;
    if (n < 3) return 'M' + pts.map(function (p) { return p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' L');
    var d = 'M' + pts[0].x.toFixed(1) + ',' + pts[0].y.toFixed(1);
    for (var i = 0; i < n - 1; i++) {
      var p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || pts[i + 1];
      d += ' C' + (p1.x + (p2.x - p0.x) / 6).toFixed(1) + ',' + (p1.y + (p2.y - p0.y) / 6).toFixed(1) +
        ' ' + (p2.x - (p3.x - p1.x) / 6).toFixed(1) + ',' + (p2.y - (p3.y - p1.y) / 6).toFixed(1) +
        ' ' + p2.x.toFixed(1) + ',' + p2.y.toFixed(1);
    }
    return d;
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

    // RIG DATUM (round 10): station 0 = the rig at ground. The rig string is
    // the first rods (rod 1 ENDS one rod length from the rig), the bit sits
    // at station stringLen, and the axis reads along-hole distance from the
    // rig — "every 10 ft from the rig" matches the rod counter.
    var ea = G.effAngles(plan);
    var ra = ea.a0 * Math.PI / 180;
    var sl = G.stringLen(plan);
    var X = function (station) { return padL + (station / total) * plotW; };
    var Y = function (depth) { return padT + (depth / maxD) * plotH; };
    var invX = function (px) { return ((px - padL) / plotW) * total; };

    // ---- zoomable profile ----
    // view state persists on the host across re-renders (resize, rod highlight)
    var pv = (host._pv && isFinite(host._pv.s)) ? host._pv : { s: 1, fx: 0.5, fy: 0.5 };
    host._pv = pv;
    function clampView() {
      var hw = 0.5 / pv.s, hh = 0.5 / pv.s;      // half-view size as a fraction of W/H
      pv.fx = Math.min(1 - hw, Math.max(hw, pv.fx));
      pv.fy = Math.min(1 - hh, Math.max(hh, pv.fy));
    }
    clampView();
    function vb() {
      var w = W / pv.s, h = H / pv.s;
      return { x: pv.fx * W - w / 2, y: pv.fy * H - h / 2, w: w, h: h };
    }
    var v0 = vb();

    var svg = [];
    svg.push('<svg class="profile-svg" viewBox="' + v0.x.toFixed(1) + ' ' + v0.y.toFixed(1) + ' ' + v0.w.toFixed(1) + ' ' + v0.h.toFixed(1) + '" width="' + W + '" height="' + H + '" role="img">');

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
    // station gridlines + labels — station 0 = the RIG (point 0), labels read
    // along-hole distance from the rig; the bit sits at station stringLen
    var span = total;
    var sStep = niceStep(span, 6);
    for (var s = 0; s <= span + 0.0001; s += sStep) {
      var x = X(s);
      svg.push('<line x1="' + x + '" y1="' + padT + '" x2="' + x + '" y2="' + (padT + plotH) + '" class="grid"/>');
      svg.push('<text x="' + x + '" y="' + (padT + plotH + 16) + '" class="ax" text-anchor="middle">' + G.num(s, sStep < 1 ? 1 : 0) + '</text>');
    }

    // axes titles — depth label is rotated up the left margin so it can never
    // collide with the "ground surface" caption
    svg.push('<text class="axl" text-anchor="middle" transform="rotate(-90 13 ' + (padT + plotH / 2) + ')" x="13" y="' + (padT + plotH / 2) + '">depth ' + HB.unitLabel(u) + '</text>');
    svg.push('<text x="' + (padL + plotW) + '" y="' + (padT + plotH + 30) + '" class="axl" text-anchor="end">station from rig ' + HB.unitLabel(u) + ' \u2192</text>');
    svg.push('<text x="' + (padL + plotW) + '" y="' + (padT - 16) + '" class="ground-lbl" text-anchor="end">ground surface</text>');

    // Ground — with an entry pit the surface is OPEN from the rig lip to the
    // bit: the whole rig+string leg sits in that air space (one-assembly
    // rule), so the surface drops at the rig lip, runs the pit floor under
    // the string, and rises at the soil face where the bit enters
    // UNDISTURBED ground — undisturbed ground level on to the exit from there.
    var ed0 = G.num(plan.entryDepth, 0);
    if (ed0 > 0.001 && isFinite(sl) && sl > 0.01) {
      svg.push('<path class="ground" d="M' + padL + ',' + padT +
        ' L' + X(0).toFixed(1) + ',' + Y(ed0).toFixed(1) +
        ' L' + X(sl).toFixed(1) + ',' + Y(ed0).toFixed(1) +
        ' L' + X(sl).toFixed(1) + ',' + padT +
        ' L' + (padL + plotW) + ',' + padT + '"/>');
    } else {
      svg.push('<line x1="' + padL + '" y1="' + padT + '" x2="' + (padL + plotW) + '" y2="' + padT + '" class="ground"/>');
    }

    // ---- planned (design) curve — starts AT THE RIG (point 0) ----
    // One continuous path: straight along the rig string (rig → bit at the
    // pit floor — those are the first rods), then the design curve to the
    // exit. Prelim rings sit every rod length FROM THE RIG.
    var prof = G.plannedProfile(plan, 140);
    var plannedPts = [X(0).toFixed(1) + ',' + Y(0).toFixed(1)]
      .concat(prof.map(function (p) { return X(p.station).toFixed(1) + ',' + Y(p.depth).toFixed(1); }))
      .join(' ');
    svg.push('<polyline points="' + plannedPts + '" class="planned"/>');

    // ---- preliminary rod marks on the design curve ----
    // hollow rings at every planned rod's target depth — the same schedule as
    // the Plan tab, so the profile can be followed rod-by-rod in the field.
    var rlPre = G.rodLength(bore);
    var nPre = rlPre >= 0.01 ? Math.min(Math.ceil((total || 0) / rlPre), 400) : 0;
    if (nPre > 0 && opts.showPrelimRods !== false) {
      var lblEvery = Math.max(1, Math.ceil(nPre / Math.max(1, Math.floor(plotW / 46))));
      for (var pn = 1; pn <= nPre; pn++) {
        var pst = pn * rlPre;
        var pdep = G.plannedDepthAtStation(plan, pst);   // clamps to the exit for the final partial rod
        var ppx = X(pst).toFixed(1), ppy = Y(pdep).toFixed(1);
        svg.push('<circle cx="' + ppx + '" cy="' + ppy + '" r="2.7" class="rod-prelim" data-rod="' + pn + '">' +
          '<title>Rod ' + pn + ' (preliminary) \u00B7 station ' + HB.fmt.len(pst, u, 1) +
          ' \u00B7 target depth ' + HB.fmt.len(pdep, u, 2) + '</title></circle>');
        if (pn === 1 || pn % lblEvery === 0) {
          svg.push('<text x="' + ppx + '" y="' + (Y(pdep) - 6).toFixed(1) + '" class="prelim-lbl" text-anchor="middle">' + pn + '</text>');
        }
      }
    }

    // ---- crossing targets (creeks, rivers, buildings…) ----
    (plan.targets || []).forEach(function (tg) {
      var tf = G.num(tg.horiz, 0) / (G.num(plan.horizontalLength, 0) || 1);
      if (tf <= 0 || tf >= 1) return;
      var tst = tf * total;
      var txx = X(tst).toFixed(1), tyy = Y(G.num(tg.depth, 0)).toFixed(1);
      svg.push('<line x1="' + txx + '" y1="' + Y(0).toFixed(1) + '" x2="' + txx + '" y2="' + tyy + '" class="tg-line">' +
        '<title>' + HB.esc(tg.name || 'target') + ' \u00B7 ' +
        (tg.featDepth != null
          ? 'bed ' + HB.fmt.len(G.num(tg.featDepth, 0), u, 2) + ' + ' + HB.fmt.len(G.num(tg.below, 0), u, 2) + ' below \u2192 design \u2265 ' + HB.fmt.len(G.num(tg.depth, 0), u, 2)
          : 'required depth ' + HB.fmt.len(G.num(tg.depth, 0), u, 2)) + '</title></line>');
      svg.push('<rect x="' + (X(tst) - 4).toFixed(1) + '" y="' + (Y(G.num(tg.depth, 0)) - 4).toFixed(1) + '" width="8" height="8" class="tg-mark"/>');
      svg.push('<text x="' + (X(tst) + 7).toFixed(1) + '" y="' + (Y(G.num(tg.depth, 0)) - 7).toFixed(1) + '" class="mk-lbl">' + HB.esc(tg.name || 'target') + '</text>');
    });

    // ---- utilities ----
    if ((bore.utilities || []).length && (opts.showUtilities !== false)) {
      // Alert-radius "clearance windows" (BoreWise-style): a TRUE circle of
      // the utility's radius around its station+depth — the profile's unequal
      // x/y scales stretch it into the tall window ellipse. Fills in only
      // when the radius field is set (0 = off).
      var hasWin = false;
      bore.utilities.forEach(function (ut) {
        var rU = G.num(ut.radius, 0);
        if (rU <= 0) return;
        var wx = X(G.num(ut.station, 0));
        if (wx < padL - 2 || wx > padL + plotW + 2) return;
        var wy = Y(G.inchTo(bore.units || 'm', G.num(ut.depth, 0)));
        var wrx = Math.max(3, (rU / total) * plotW);
        var wry = Math.max(3, (rU / maxD) * plotH);
        var pr = G.utilityProximity(bore, ut);
        hasWin = true;
        svg.push('<ellipse cx="' + wx.toFixed(1) + '" cy="' + wy.toFixed(1) + '" rx="' + wrx.toFixed(1) + '" ry="' + wry.toFixed(1) + '" class="ut-window' + (pr && pr.hit ? ' hit' : '') + '">' +
          '<title>' + HB.esc(ut.name) + ' \u00B7 alert radius ' + HB.fmt.len(rU, u, 1) +
          (pr && isFinite(pr.dist) ? ' \u00B7 path passes ' + HB.fmt.len(pr.dist, u, 1) + ' away' + (pr.hit ? ' \u2014 INSIDE the radius' : '') : '') + '</title></ellipse>');
      });
      bore.utilities.forEach(function (ut) {
        var ty = HB.UTIL_TYPES[ut.type] || HB.UTIL_TYPES.other;
        var ux = X(G.num(ut.station, 0));
        var uy = Y(G.inchTo(bore.units || 'm', G.num(ut.depth, 0)));   // depth stored in inches
        if (ux < padL - 2 || ux > padL + plotW + 2) return;
        svg.push('<line x1="' + ux + '" y1="' + padT + '" x2="' + ux + '" y2="' + uy + '" class="ut-drop" stroke="' + ty.color + '"/>');
        svg.push('<circle cx="' + ux + '" cy="' + uy + '" r="5" fill="' + ty.color + '" stroke="#fff" stroke-width="1.5"/>');
        if (!opts.compact) {
          svg.push('<text x="' + ux + '" y="' + (uy - 9) + '" class="ut-lbl" text-anchor="middle" fill="' + ty.color + '">' + HB.esc(ut.name) + '</text>');
        }
      });
      if (hasWin && !opts.compact) {   // legend chip, top-left (caption keeps the top-right)
        svg.push('<ellipse cx="' + (padL + 7) + '" cy="' + (padT - 16) + '" rx="4.5" ry="7" class="ut-window"/>' +
          '<text x="' + (padL + 17) + '" y="' + (padT - 12.5) + '" class="axl">alert radius window</text>');
      }
    }

    // ---- actual path ----
    var act = G.actualProfile(bore);
    if (act.length > 1) {
      // Smooth path through the logged points (Catmull-Rom → cubic Bézier):
      // passes EXACTLY through every logged rod but drops the straight-chord
      // corners, so the logged line reads as a clean curve.
      var actPx = act.map(function (p) { return { x: X(p.station), y: Y(p.depth) }; });
      svg.push('<path class="actual" d="' + smoothD(actPx) + '"/>');
    }

    // rod markers
    (bore.rods || []).forEach(function (r) {
      var rx = X(r.n * G.rodLength(bore));
      var ry = Y(G.num(r.depth, 0));
      var sel = HB._selRod === r.n;
      if (sel) svg.push('<circle cx="' + rx + '" cy="' + ry + '" r="9" class="rod-halo"/>');
      svg.push('<circle cx="' + rx + '" cy="' + ry + '" r="' + (sel ? 5 : 3.6) + '" class="rod-dot" data-rod="' + r.n + '"><title>Rod ' + r.n + ' \u00B7 ' + HB.fmt.len(r.n * G.rodLength(bore), u, 1) + ' \u00B7 depth ' + HB.fmt.len(r.depth, u, 2) + '</title></circle>');
    });

    // entry pit (dug void) on the RIG side of the bit — the string swings
    // through open air and the bit breaks into UNDISTURBED ground at the pit's
    // far (right) wall, so the void is drawn from station (sl − pitW) to sl
    // and the entry marker sits at the pit's right edge. Rig at ground, stn 0.
    var ex = X(sl), ey = Y(0);        // bit sits at station stringLen
    var ed = G.num(plan.entryDepth, 0);
    // Entry pit void tint — the dug-out air space from the rig lip to the
    // bit (matches the ground path). Walls + floor belong to the ground
    // path, so this is a FILL-only polygon; it never closes the opening.
    if (ed > 0.001 && isFinite(sl) && sl > 0.01) {
      svg.push('<polygon class="pit" points="' + X(0).toFixed(1) + ',' + Y(0).toFixed(1) +
        ' ' + X(0).toFixed(1) + ',' + Y(ed).toFixed(1) + ' ' + X(sl).toFixed(1) + ',' + Y(ed).toFixed(1) +
        ' ' + X(sl).toFixed(1) + ',' + Y(0).toFixed(1) + '"/>');
      // Label under the pit floor, centred — the string cuts diagonally
      // through the void itself, and under the floor nothing else lives.
      svg.push('<text x="' + X(sl / 2).toFixed(1) + '" y="' + (Y(ed) + 13).toFixed(1) + '" class="mk-lbl" text-anchor="middle">entry pit</text>');
    }
    var xx = X(total), xy = Y(G.num(plan.exitDepth, 0));
    svg.push('<circle cx="' + ex + '" cy="' + Y(ed) + '" r="3.5" class="mk-entry"/>');
    // Rig + rod 1: one assembly at the entry angle. The design curve above
    // now STARTS at the rig, so the straight rig→bit leg is part of it — no
    // separate string line. The ONE angle rides the rod-1 label.
    var tanA = Math.sin(ra);   // depth gain per ALONG-HOLE unit at the entry angle
    var pxUH = X(1) - X(0);
    var pxUV = Y(1) - Y(0);
    var pivotX = X(0);
    // rig 0 sits ON the ground line: box bottom at depth 0, tick through it
    svg.push('<line x1="' + pivotX.toFixed(1) + '" y1="' + (Y(0) - 5).toFixed(1) + '" x2="' + pivotX.toFixed(1) + '" y2="' + (Y(0) + 5).toFixed(1) + '" class="grid"/>');
    svg.push('<rect x="' + (pivotX - 20) + '" y="' + (Y(0) - 10) + '" width="18" height="10" rx="2" class="rig-box"/>');
    svg.push('<text x="' + (pivotX - 20) + '" y="' + (Y(0) - 14) + '" class="mk-lbl">rig 0 @ ground</text>');
    var u1 = Math.min(G.rodLength(bore), (total || 0) * 0.25);
    var tx2 = ex + u1 * pxUH;
    var ty2 = Y(ed) + u1 * tanA * pxUV;
    svg.push('<line x1="' + ex.toFixed(1) + '" y1="' + Y(ed).toFixed(1) + '" x2="' + tx2.toFixed(1) + '" y2="' + ty2.toFixed(1) + '" class="rod1-tangent"/>');
    svg.push('<text x="' + (tx2 + 5).toFixed(1) + '" y="' + (ty2 + 3).toFixed(1) + '" class="mk-lbl">rod 1 @ ' + HB.fmt.angle(ea.a0) + '</text>');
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
      (opts.compact ? '' : '<span><i class="lg-ring"></i>prelim. rod</span>') +
      '<span><i class="lg-line actual-l"></i>drilled</span>' +
      (opts.compact ? '' : '<span><i class="lg-dot"></i>rod</span>') +
      '</div>';

    host.innerHTML = svg.join('') + legend + '<div class="p-readout"></div>' +
      (opts.compact ? '' : '<button class="p-reset" type="button" title="Reset zoom" aria-label="Reset zoom">\u21BA</button>');

    // ---- interaction ----
    var svgEl = host.querySelector('svg');
    var guide = host.querySelector('.p-guide');
    var readout = host.querySelector('.p-readout');
    var resetBtn = host.querySelector('.p-reset');
    var rl = G.rodLength(bore);

    function toVb(e) {
      var rect = svgEl.getBoundingClientRect();
      var v = vb();
      return {
        x: v.x + (e.clientX - rect.left) * (v.w / rect.width),
        y: v.y + (e.clientY - rect.top) * (v.h / rect.height),
        rect: rect
      };
    }

    function applyView() {
      var v = vb();
      svgEl.setAttribute('viewBox', v.x.toFixed(1) + ' ' + v.y.toFixed(1) + ' ' + v.w.toFixed(1) + ' ' + v.h.toFixed(1));
      if (resetBtn) resetBtn.classList.toggle('on', pv.s > 1.01);
    }
    // zoom keeping the svg point under (clientX, clientY) fixed
    function zoomAt(clientX, clientY, factor) {
      var rect = svgEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var v = vb();
      var sx = (clientX - rect.left) / rect.width;
      var sy = (clientY - rect.top) / rect.height;
      var px = v.x + sx * v.w, py = v.y + sy * v.h;
      var s2 = Math.min(10, Math.max(1, pv.s * factor));
      var w2 = W / s2, h2 = H / s2;
      pv.s = s2;
      pv.fx = (px - sx * w2 + w2 / 2) / W;
      pv.fy = (py - sy * h2 + h2 / 2) / H;
      clampView();
      applyView();
    }
    if (resetBtn) {
      resetBtn.onclick = function () {
        pv.s = 1; pv.fx = 0.5; pv.fy = 0.5;
        applyView();
      };
      applyView();   // set initial button state
    }

    svgEl.addEventListener('wheel', function (e) {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.18 : 1 / 1.18);
    }, { passive: false });
    svgEl.addEventListener('dblclick', function (e) { zoomAt(e.clientX, e.clientY, 1.6); });

    // pan (1 finger / mouse drag) + pinch zoom (2 fingers)
    var pMap = {};
    var pinchD0 = 0;
    var dragMoved = 0;
    svgEl.addEventListener('pointerdown', function (e) {
      pMap[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pMap);
      if (ids.length === 1) dragMoved = 0;
      if (ids.length === 2) {
        var a = pMap[ids[0]], b = pMap[ids[1]];
        pinchD0 = Math.hypot(a.x - b.x, a.y - b.y);
      }
      try { svgEl.setPointerCapture(e.pointerId); } catch (err) {}
    });
    svgEl.addEventListener('pointerup', function (e) { delete pMap[e.pointerId]; pinchD0 = 0; });
    svgEl.addEventListener('pointercancel', function (e) { delete pMap[e.pointerId]; pinchD0 = 0; });

    svgEl.addEventListener('pointermove', function (e) {
      var ids = Object.keys(pMap);
      var prev = pMap[e.pointerId];
      // pinch: zoom around the midpoint of the two fingers
      if (prev && ids.length === 2) {
        pMap[e.pointerId] = { x: e.clientX, y: e.clientY };
        var ks = Object.keys(pMap);
        var a = pMap[ks[0]], b = pMap[ks[1]];
        var d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchD0 > 0 && d > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinchD0);
        pinchD0 = d;
        dragMoved += 12;
        return;
      }
      // drag: pan the view
      if (prev && ids.length === 1 && (e.buttons || e.pointerType !== 'mouse')) {
        var dx = e.clientX - prev.x, dy = e.clientY - prev.y;
        pMap[e.pointerId] = { x: e.clientX, y: e.clientY };
        var rect0 = svgEl.getBoundingClientRect();
        var v0b = vb();
        pv.fx -= (dx * v0b.w / rect0.width) / W;
        pv.fy -= (dy * v0b.h / rect0.height) / H;
        clampView();
        applyView();
        dragMoved += Math.abs(dx) + Math.abs(dy);
        if (dragMoved > 6) { guide.style.display = 'none'; readout.textContent = ''; }
        return;
      }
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
      if (dragMoved > 8) { dragMoved = 0; return; }   // was a pan, not a tap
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

  // the map must follow the device too: on resize / rotation, resize the map
  // container and re-fit it to the bore so everything stays in view
  var mT;
  root.addEventListener('resize', function () {
    clearTimeout(mT);
    mT = setTimeout(function () {
      var host = HB.$('#map-host');
      if (!host || !host._map) return;
      try { host._map.invalidateSize(); } catch (e) {}
      if (host._overlays && host._overlays.length) HB.viz.mapFollow();
    }, 220);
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

  HB.viz.map = function (host, bore, forceStyleOrOpts) {
    if (!host) return;
    if (!root.L) { host.innerHTML = '<div class="map-msg">Map library not loaded (offline?).</div>'; return; }

    // backwards compatible: boolean = forceStyle, object = { forceStyle, quiet }
    var opts = (forceStyleOrOpts && typeof forceStyleOrOpts === 'object') ? forceStyleOrOpts : { forceStyle: !!forceStyleOrOpts };
    var quiet = !!opts.quiet;   // quiet = report/print mode: no locate button, no toolbar hints

    var style = HB.store.data.settings.imagery || 'satellite';
    var map = host._map;
    var base, labels;

    if (!map || opts.forceStyle) {
      if (map) { map.remove(); host._map = null; }
      map = L.map(host, { zoomControl: true, attributionControl: true, maxZoom: 22 });
      host._map = map;
      base = L.tileLayer(TILE[style].url, { maxZoom: 22, maxNativeZoom: 19, attribution: TILE[style].attr }).addTo(map);
      host._base = base;
      labels = L.tileLayer(LABELS_URL, { maxZoom: 22, maxNativeZoom: 19, attribution: '' }).addTo(map);
      host._labels = labels;
      var chk = HB.$('#map-labels');
      if (chk && !chk.checked) map.removeLayer(labels);
    } else {
      // swap base layer in place
      if (host._base) map.removeLayer(host._base);
      base = L.tileLayer(TILE[style].url, { maxZoom: 22, maxNativeZoom: 19, attribution: TILE[style].attr }).addTo(map);
      host._base = base;
      if (host._labels) base.bringToBack ? base.bringToBack() : 0;
    }

    // clear previous overlays
    (host._overlays || []).forEach(function (l) { map.removeLayer(l); });
    host._overlays = [];
    host._bore = bore;
    function add(l) { host._overlays.push(l); return l; }

    var e = bore.plan.entryGPS, x = bore.plan.exitGPS;
    var bounds = [];
    var edit = !!HB._mapEdit;   // drag entry/exit/utility points to move them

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

      // entry / exit markers (draggable in edit mode)
      var mkE = add(L.circleMarker([e.lat, e.lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#27ae60', fillOpacity: 1, draggable: edit }).addTo(map));
      mkE.bindTooltip('ENTRY', { direction: 'top' });
      if (edit) mkE.on('dragend', function (ev) {
        var ll = ev.target.getLatLng();
        bore.plan.entryGPS = { lat: ll.lat, lng: ll.lng };
        HB.remeasureUtils(bore);
        HB.store.updateBore(bore);
        HB.toast('Entry moved \u00B7 GPS + utility stations updated');
      });
      var mkX = add(L.circleMarker([x.lat, x.lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#eb5757', fillOpacity: 1, draggable: edit }).addTo(map));
      mkX.bindTooltip('EXIT \u00B7 cover ' + HB.fmt.len(bore.plan.exitDepth, bore.units, 2), { direction: 'top' });
      if (edit) mkX.on('dragend', function (ev) {
        var ll = ev.target.getLatLng();
        bore.plan.exitGPS = { lat: ll.lat, lng: ll.lng };
        HB.remeasureUtils(bore);
        HB.store.updateBore(bore);
        HB.toast('Exit moved \u00B7 utility stations updated');
      });

      // utilities — coloured by clearance status, tap for the detail popup
      (bore.utilities || []).forEach(function (ut) {
        var ll = ut.gps ? [ut.gps.lat, ut.gps.lng] : latLngOf(bore, G.num(ut.station, 0));
        if (!ll) return;
        var ty = HB.UTIL_TYPES[ut.type] || HB.UTIL_TYPES.other;
        var c = G.utilityCover(bore, ut);
        var col = { ok: '#27ae60', low: '#f2994a', clash: '#eb5757', 'wrong-way': '#9b51e0' }[c.status] || ty.color;
        var mk = add(L.circleMarker(ll, { radius: 7, color: '#fff', weight: 2, fillColor: col, fillOpacity: 1, draggable: edit }).addTo(map));
        if (edit) mk.on('dragend', function (ev) {
          var g = ev.target.getLatLng();
          ut.gps = { lat: g.lat, lng: g.lng };
          HB.remeasureUtils(bore);
          HB.store.updateBore(bore);
          HB.toast(ut.name + ' moved \u00B7 station re-measured');
        });
        mk.bindPopup('<b>' + ty.icon + ' ' + HB.esc(ut.name) + '</b><br>station ' + HB.fmt.len(ut.station, bore.units, 1) +
          '<br>depth ' + HB.fmt.dia(ut.depth) + ' · clearance ' + HB.fmt.len(c.clearance, bore.units, 2) +
          '<br><b>' + c.status.toUpperCase() + '</b>' + (ut.gps ? ' · \uD83D\uDCCD GPS located' : ''));
        mk.bindTooltip(ty.icon + ' ' + HB.esc(ut.name) + ' · ' + c.status, { direction: 'top' });
        bounds.push(ll);
      });
      } catch (err) {
        HB.toast('Map error: ' + (err.message || err), 'warn', 4500);
        if (window.console) console.error(err);
      }
    }

    // locate control
    if (!quiet && !host._locate) {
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
          }, function () {}, HB.geoOpts());
        });
        return div;
      };
      host._locate.addTo(map);
    }

    // centre
    var centre = (e && x) ? null : (e || x);
    if (bounds.length) {
      try { map.fitBounds(L.latLngBounds(bounds).pad(0.32), { maxZoom: fitZoom(bore) }); }
      catch (err) { map.setView(bounds[0], 15); }
    } else if (centre) {
      map.setView([centre.lat, centre.lng], 15);
    } else if (!map._initiated) {
      map.setView([-33.86, 151.2], 11); // fallback view until GPS is set
      map._initiated = true;
    }

    // tiles can render blank if the container was 0-size at init (e.g. right after a refresh)
    setTimeout(function () { try { map.invalidateSize(); } catch (e) {} }, 0);

    // hint when GPS missing
    if (quiet) return;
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

  // Fit zoom follows the bore length: a 30 ft bore is a few pixels wide at
  // shallow zoom. Esri tiles are native to z19; above that they upscale
  // (soft background, but the vector trace stays crisp and readable).
  function fitZoom(bore) {
    var p = (bore && bore.plan) || {};
    var h = G.num(p.horizontalLength, 0) || G.alongHoleLength(p) || 1;
    if (h < 15) return 20;
    if (h < 40) return 19;
    if (h < 120) return 18;
    return 17;
  }

  HB.viz.mapFollow = function () {
    var host = HB.$('#map-host');
    if (host && host._map && host._overlays && host._overlays.length) {
      var group = L.featureGroup(host._overlays);
      try { host._map.fitBounds(group.getBounds().pad(0.3), { maxZoom: host._bore ? fitZoom(host._bore) : 19 }); } catch (e) {}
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
      var wRef = null;
      p.then(function (w) { wRef = w; return w.recognize(dataURL); })
       .then(function (res) {
         var d = res.data || {};
         var r = parseLocator(d.text, d.confidence);
         if (r) { ocrBusy = false; resolve(r); return; }
         // the screen may be sideways in the shot (typical one-hand photo) —
         // retry rotated both ways before giving up
         rotURL(dataURL, 90).then(function (a) {
           if (!a) { ocrBusy = false; resolve(null); return; }
           return wRef.recognize(a).then(function (r2) {
             var d2 = r2.data || {};
             var rr = parseLocator(d2.text, d2.confidence);
             if (rr) { ocrBusy = false; resolve(rr); return; }
             return rotURL(dataURL, -90).then(function (b) {
               if (!b) { ocrBusy = false; resolve(null); return; }
               return wRef.recognize(b).then(function (r3) {
                 ocrBusy = false;
                 var d3 = r3.data || {};
                 resolve(parseLocator(d3.text, d3.confidence));
               });
             });
           });
         });
       })
       .catch(function () { ocrBusy = false; resolve(null); });
    });
  };

  // rotate a dataURL ±90° on a canvas (null when canvas is unavailable)
  function rotURL(src, deg) {
    return new Promise(function (res) {
      var img = new Image();
      img.onload = function () {
        try {
          var c = document.createElement('canvas');
          c.width = img.height; c.height = img.width;
          var ctx = c.getContext('2d');
          if (!ctx || !c.toDataURL) { res(null); return; }
          ctx.translate(c.width / 2, c.height / 2);
          ctx.rotate(deg * Math.PI / 180);
          ctx.drawImage(img, -img.width / 2, -img.height / 2);
          res(c.toDataURL('image/jpeg', 0.92));
        } catch (e) { res(null); }
      };
      img.onerror = function () { res(null); };
      img.src = src;
    });
  }

  // kept for compatibility — returns just the number list
  HB.viz.readDepth = function (dataURL) {
    return HB.viz.readLocator(dataURL).then(function (r) { return r ? r.nums : null; });
  };

  HB.viz._parseLocator = parseLocator;   // exposed for tests

  // STRICT locator parser. A photo only counts as a locator screen when it
  // carries a real signal: DEPTH/ANGLE/ROD-style labels, feet-and-inches
  // values (9' 9" — DCI Echo 505X style) or a % pitch. Without one of those
  // the result is null and NOTHING gets filled — random numbers from faces,
  // signs or gauge needles must never guess into the rod log. Temperature
  // (°F), clock and signal digits are stripped from the candidates.
  function parseLocator(text, conf) {
    text = text || '';
    if (conf != null && isFinite(conf) && conf < 30) return null;
    var low = text.toLowerCase();
    function grab(re) {
      var m = low.match(re);
      return m ? parseFloat(String(m[1]).replace(',', '.')) : null;
    }
    var depth = grab(/depth\s*[:=]?\s*([-+]?\d+(?:[.,]\d+)?)/);
    var angle = grab(/(?:angle|incl(?:ination)?|slope|grade|tilt|pitch)\s*[:=]?\s*([-+]?\d+(?:[.,]\d+)?)/);
    var rod = grab(/(?:rod\s*#?|station|dist(?:ance)?|length)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/);
    if (depth != null && (depth < 0 || depth > 999)) depth = null;
    if (angle != null && Math.abs(angle) > 90) angle = null;

    // feet-and-inches: 9' 9" (OCR spellings: 9'9", 9 ' 9 ", 9’ 9”)
    var FI = /(\d{1,3})\s*['\u2019`^o]\s*(\d{1,2})\s*["\u201D\u2033iIl|!?]?/g;
    var fi = [], m;
    while ((m = FI.exec(text))) {
      var ft = +m[1], inch = +m[2];
      if (inch < 12) fi.push(+(ft + inch / 12).toFixed(2));
    }
    // pitch as % grade: -2.6%
    var pm = low.match(/([-+]?\d{1,2}(?:[.,]\d+)?)\s*%/);
    var pct = pm ? parseFloat(pm[1].replace(',', '.')) : null;

    // Echo 505X columns read ground→down: target depth, distance, THEN the
    // sonde depth — the LAST feet/inches value is the one for the rod log
    if (depth == null && fi.length) depth = fi[fi.length - 1];
    if (angle == null && pct != null) angle = +(Math.atan(pct / 100) * 180 / Math.PI).toFixed(2);
    if (depth == null && angle == null && rod == null) return null;   // not a locator

    // chip candidates: feet/inches depths first, then plain decimals left
    // after stripping temperature / feet-inches / pitch from the text
    var clean = text
      .replace(/\d+\s*['\u00B0]\s*[FC]/gi, ' ')
      .replace(FI, ' ')
      .replace(/[-+]?\d+(?:[.,]\d+)?\s*%/g, ' ');
    var nums = [];
    fi.forEach(function (v) { if (nums.indexOf(v) < 0) nums.push(v); });
    var re2 = /[-+]?\d+(?:[.,]\d+)?/g;
    while ((m = re2.exec(clean))) {
      var v2 = parseFloat(m[0].replace(',', '.'));
      if (isFinite(v2) && v2 > 0 && v2 < 500 && nums.indexOf(v2) < 0) nums.push(v2);
    }
    if (depth != null && nums.indexOf(depth) < 0) nums.unshift(depth);
    if (angle != null && nums.indexOf(angle) < 0) nums.unshift(angle);
    return { depth: depth, angle: angle, rod: rod, pct: pct, text: text.trim(), nums: nums };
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