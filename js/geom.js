/* ============================================================
   HDD Bore — geometry / calculation core (pure, no DOM)
   ============================================================
   Conventions
   - depth  : metres (or ft) BELOW GROUND SURFACE, positive down
   - angle  : degrees, positive = drilling DOWNWARD
              (entry angle +, exit angle - for a typical S-curve)
   - station: distance ALONG the hole from THE RIG (round 10: rod counting
              starts at the rig — the rig string is rods 1..k, the bit sits
              at station stringLen, and rod n ENDS at station n * rodLength)
   - horiz  : horizontal distance from the soil ENTRY (bit plan position) —
              what you measure on the surface for GPS, targets and map lines
   - Rod "%"     = bore completion at that rod  (station / along-hole length)
   - Depth "%"   = how far down the bore is vs the target exit depth
   ============================================================ */
(function (root) {
  'use strict';

  var DEG = Math.PI / 180;

  /* ---------- hermite S-curve depth profile ---------- */

  /* ---------- entry angles + the pit-string minimum (no kink) ---------- */

  // A rig with an entry pit cannot enter the ground flat: the rig, the string
  // and rod 1 are ONE straight line leaving the rig at the entry angle, so a
  // flat aim would put the rig infinitely far back. Like BoreWise, a pit
  // enforces a MINIMUM entry angle (8°): the typed/blank aim is lifted to it,
  // the rig setback (pit ÷ tan) stays finite, and rig → bit (pit floor) →
  // rod 1 is always ONE collinear leg — the old "kink at the bit" is gone.
  var PIT_MIN_DEG = 8;

  // Effective entry/exit angles: typed values win; a blank angle means
  // "follow the recommendation" — the average grade to the exit, floored at
  // the pit minimum, mirrored at the exit. `lifted` = a typed flat aim was
  // raised by the pit minimum; `recLift` = the recommendation carries it.
  function effAngles(plan) {
    var d0 = num(plan.entryDepth, 0), d1 = num(plan.exitDepth, 0);
    var L = num(plan.horizontalLength, 0);
    var avg = L > 0 ? ((d1 - d0) / L) * 100 : 0;
    var typed = (plan.entryAngle == null || plan.entryAngle === '') ? null : num(plan.entryAngle, 0);
    var recRaw = Math.atan(avg / 100) / DEG;
    var recA = (d0 > 0.001 && recRaw < PIT_MIN_DEG) ? PIT_MIN_DEG : recRaw;
    var recWhy = 'flat';
    // smart recommendation over the whole bore (skipped mid-search — recEntry)
    if (!inRec) { var sr = recEntry(plan); recA = sr.angle; recWhy = sr.why; }
    var a0 = typed == null ? recA : typed;
    if (d0 > 0.001 && a0 < PIT_MIN_DEG) a0 = PIT_MIN_DEG;
    return {
      a0: a0,
      a1: (plan.exitAngle == null || plan.exitAngle === '') ? -recA : num(plan.exitAngle, 0),
      recAngle: recA,
      recGrade: Math.tan(recA * DEG) * 100,
      recWhy: recWhy,
      lifted: typed != null && a0 > typed + 1e-9,
      recLift: d0 > 0.001 && recA > recRaw + 1e-9
    };
  }

  /* ---------- smart entry recommendation ---------- */

  // The average grade alone would "default" every pit bore to the 8° floor
  // (14.1%) even when crossing targets, the bend budget or a deep exit need
  // a steeper launch. The recommendation therefore takes the WHOLE bore into
  // account:
  //   1) the chord: rig → exit pit (floored at the pit minimum),
  //   2) the binding secant: the steepest pit-floor → crossing-target line —
  //      the crossing the bore must cut straight through,
  //   3) a feasibility search: from those, walk candidate angles upward,
  //      building the REAL TAT design for each, and take the shallowest one
  //      where NO rod changes grade by more than maxRodBend (over-compressed
  //      transitions are the only way the design can bust the bend budget;
  //      the exit is landed exactly by construction).
  // If nothing is clean, the least-violating candidate comes back flagged.
  // Cached per plan signature — effAngles calls this on every blank-angle
  // build, and every design the search itself builds (inRec keeps that
  // recursion from exploding).
  var inRec = false;
  var recCache = { sig: '', val: null };
  function recFlat(plan) {
    var d0 = num(plan.entryDepth, 0), d1 = num(plan.exitDepth, 0);
    var L = num(plan.horizontalLength, 0);
    var avg = L > 0 ? ((d1 - d0) / L) * 100 : 0;
    var raw = Math.atan(avg / 100) / DEG;
    return (d0 > 0.001 && raw < PIT_MIN_DEG) ? PIT_MIN_DEG : raw;
  }
  function recSecants(plan) {
    var d0 = num(plan.entryDepth, 0), L = num(plan.horizontalLength, 0);
    var best = -Infinity, name = '';
    (plan.targets || []).forEach(function (t) {
      var h = num(t.horiz, 0);
      if (h <= 0 || h >= L) return;
      var a = Math.atan((num(t.depth, 0) - d0) / h) / DEG;
      if (a > best) { best = a; name = t.name || 'target'; }
    });
    return best > -Infinity ? { deg: best, name: name } : null;
  }
  function rodsOverCap(plan, a, cap, rl) {
    var t = {};
    for (var key in plan) if (Object.prototype.hasOwnProperty.call(plan, key)) t[key] = plan[key];
    t.entryAngle = a;
    if (t.exitAngle == null || t.exitAngle === '') t.exitAngle = -a;
    var f = makeDepthFn(t);
    var cum = arcTable(t);
    var sl = stringLen(t);
    var L = num(t.horizontalLength, 0) || 1;
    var end = sl + cum[SAMPLES];
    var cosA = Math.cos(a * DEG), sinA = Math.sin(a * DEG);
    var setback = sl * cosA;                            // horizontal the string consumes
    var hs = function (s) { return s <= sl ? s * cosA : setback + stationToT(t, cum, s - sl) * L; };
    var ds = function (s) { return s <= sl ? s * sinA : f(stationToT(t, cum, s - sl)); };
    var nRods = Math.ceil(end / rl - 1e-9);
    // Point-grade at a station (rod-END slope, not the rod-average): the arcs
    // change grade LINEARLY with distance, so end-point grades differ by
    // exactly rate x rod length at full bend — averaging a rod that only
    // PARTLY overlaps a transition inflates the change artificially.
    function ptGrade(s) {
      var e = rl * 0.004 + 1e-7;
      var s0 = Math.max(0, s - e), s1 = Math.min(end, s + e);
      var dh = hs(s1) - hs(s0);
      return dh > 1e-9 ? (ds(s1) - ds(s0)) / dh * 100 : null;
    }
    var prev = ptGrade(Math.min(rl, end));              // rod 1 end rides the rig aim (exempt)
    var over = 0;
    for (var k = 2; k <= nRods; k++) {
      var g = ptGrade(Math.min(k * rl, end));
      if (g == null) continue;                          // still inside the string
      // tolerance: rods sitting EXACTLY on the change rate are not violations
      if (prev != null && Math.abs(g - prev) > cap * 1.03 + 0.05) over++;
      prev = g;
    }
    return over;
  }
  function recEntry(plan) {
    var sig = [num(plan.rodLength, 0), num(plan.horizontalLength, 0), num(plan.entryDepth, 0),
      num(plan.exitDepth, 0), num(plan.maxRodBend, 0),
      (plan.exitAngle == null || plan.exitAngle === '') ? '' : num(plan.exitAngle, 0),
      (plan.targets || []).map(function (t) { return num(t.horiz, 0) + ':' + num(t.depth, 0); }).join(',')
    ].join('|');
    if (recCache.sig === sig && recCache.val) return recCache.val;
    var flat = recFlat(plan);
    var sec = recSecants(plan);
    var cap = num(plan.maxRodBend, 0);
    var rl = Math.max(num(plan.rodLength, 0), 0.01);
    var start = Math.max(flat, sec ? sec.deg : -Infinity);
    if (!isFinite(start)) start = flat;
    var res = { angle: start, grade: Math.tan(start * DEG) * 100, feasible: true, over: 0,
      why: (sec && sec.deg > flat + 0.01) ? 'target' : 'flat', name: sec ? sec.name : '' };
    if (cap > 0 && num(plan.horizontalLength, 0) > 0) {
      inRec = true;
      try {
        var cands = [];
        for (var a = flat; a <= 40.01; a += 0.5) cands.push(a);
        if (sec && sec.deg > flat + 0.01 && sec.deg < 40) cands.push(sec.deg);
        var results = cands.map(function (ca) { return { a: ca, over: rodsOverCap(plan, ca, cap, rl) }; });
        var secR = sec ? results.filter(function (r) { return r.a > flat + 0.01 && Math.abs(r.a - sec.deg) < 1e-9; })[0] : null;
        var cleans = results.filter(function (r) { return r.over === 0; }).sort(function (p, q) { return p.a - q.a; });
        var chosen;
        if (secR) chosen = secR;                                     // cut straight through the binding crossing
        else if (cleans.length) {
          chosen = cleans.filter(function (r) { return r.a >= start - 1e-9; })[0] || cleans[0];
        } else {
          chosen = results.reduce(function (m, r) { return r.over < m.over ? r : m; });
        }
        res.angle = chosen.a;
        res.feasible = chosen.over === 0;
        res.over = chosen.over;
        res.why = chosen.over > 0 ? 'tight' : (secR ? 'target'
          : chosen.a > start + 0.01 ? 'bend' : 'flat');
        res.grade = Math.tan(res.angle * DEG) * 100;
      } finally { inRec = false; }
    }
    recCache = { sig: sig, val: res };
    return res;
  }

  /* ---------- design profile: tangent + bend-rate arcs + tangent ---------- */

  // The design is built the way a steerable hole is actually drilled
  // (BoreWise / classic DWP style), not as one smooth spline:
  //   grade TRANSITIONS that change the grade at no more than maxRodBend %
  //   per rod, straight CRUISE between them. NO straight ramps at the
  //   section ends: the rig string fixes the entry line to the bit, so the
  //   bend starts the moment the bit leaves the pit wall and runs until the
  //   exit (round 11 field rule — smoothest curvature the cap allows).
  // Crossing targets are knots the profile is laid THROUGH; the knot grade is
  // the average of the neighbouring secants, so the line stays C1-continuous.
  // (Replaces the old cubic Hermite, whose 3×|d1−d0| tangent clamp flattened
  // symmetric bores: a 4-in/4-out ±10° bore drew nearly level.)
  function makeDepthFn(plan) {
    var L = num(plan.horizontalLength, 0) || 1;
    var d0 = num(plan.entryDepth, 0);
    var d1 = num(plan.exitDepth, 0);
    var ea = effAngles(plan);
    var g0 = Math.tan(ea.a0 * DEG) * 100, g1 = Math.tan(ea.a1 * DEG) * 100;   // % grades
    var rl = Math.max(num(plan.rodLength, 0), 0.0001);
    var cap = num(plan.maxRodBend, 0);                 // % grade CHANGE per rod
    var rate = (cap > 0 ? cap : 10) / rl;              // grade % per unit length
    var i;

    // knots: bit (pit floor), crossing targets, exit
    var ts = [0], ds = [d0];
    var tg = (plan.targets || []).slice().sort(function (x, y) { return num(x.horiz, 0) - num(y.horiz, 0); });
    for (i = 0; i < tg.length; i++) {
      var tf = num(tg[i].horiz, 0) / L;
      if (tf <= 0 || tf >= 1) continue;                 // the ends own entry/exit
      if (tf - ts[ts.length - 1] < 0.01) continue;      // too close to previous
      ts.push(tf); ds.push(num(tg[i].depth, 0));
    }
    ts.push(1); ds.push(d1);
    var n = ts.length;
    var gs = [g0];
    for (i = 1; i < n - 1; i++) {
      var s1 = (ds[i] - ds[i - 1]) / ((ts[i] - ts[i - 1]) * L) * 100;
      var s2 = (ds[i + 1] - ds[i]) / ((ts[i + 1] - ts[i]) * L) * 100;
      gs.push(Math.max(-150, Math.min(150, (s1 + s2) / 2)));
    }
    gs.push(g1);

    // Solve each knot pair as ramp → transition → hold → transition → ramp.
    // The hold grade gc is bisected so the section lands EXACTLY on the next
    // knot depth; transitions compress together when the section is too
    // short for the full bend rate (the banner warns — the shape still fits).
    // NO straight ramps at the ends: the rig string already fixes the entry
    // line to the bit and the exit is landed exactly, so STEERING BEGINS THE
    // MOMENT THE BIT LEAVES THE PIT WALL (user field rule) and runs until the
    // exit — the most curvature-smooth profile the bend cap allows.
    var segs = [];
    for (var k = 0; k < n - 1; k++) {
      var segLen = Math.max((ts[k + 1] - ts[k]) * L, 1e-9);
      var gA = gs[k], gB = gs[k + 1];
      var rA = 0;                                                // no straight leg after the bit
      var rB = 0;                                                // no straight leg before the exit
      var shape = function (gc) {
        var t1 = Math.abs(gc - gA) / rate, t2 = Math.abs(gB - gc) / rate;
        var avail = Math.max(segLen - rA - rB, 1e-9);
        if (t1 + t2 > avail) { var a = avail / (t1 + t2); t1 *= a; t2 *= a; }
        var H = Math.max(segLen - rA - rB - t1 - t2, 0);
        return { t1: t1, t2: t2, H: H,
          got: (rA * gA + t1 * (gA + gc) / 2 + H * gc + t2 * (gc + gB) / 2 + rB * gB) / 100 };
      };
      var want = ds[k + 1] - ds[k];
      var lo = -400, hi = 400;
      for (var it = 0; it < 60; it++) {
        var mid = (lo + hi) / 2;
        if (shape(mid).got < want) lo = mid; else hi = mid;
      }
      var gc = (lo + hi) / 2, sh = shape(gc);
      // piecewise grade schedule (linear through transitions); depth = integral
      var raw = [
        { len: rA, ga: gA, gb: gA },
        { len: sh.t1, ga: gA, gb: gc },
        { len: sh.H, ga: gc, gb: gc },
        { len: sh.t2, ga: gc, gb: gB },
        { len: rB, ga: gB, gb: gB }
      ];
      var pcs = [], acc = 0, dep = ds[k];
      for (i = 0; i < raw.length; i++) {
        if (raw[i].len <= 1e-12) continue;
        pcs.push({ x: acc, d: dep, p: raw[i] });
        dep += (raw[i].ga + raw[i].gb) * raw[i].len / 200;
        acc += raw[i].len;
      }
      segs.push({ x: ts[k] * L, len: segLen, d: ds[k], pcs: pcs });
    }

    return function (t) {
      if (t <= 0) return d0;
      if (t >= 1) return d1;
      var x = t * L, si = segs.length - 1;
      for (var j = 0; j < segs.length - 1; j++) if (x < segs[j].x + segs[j].len) { si = j; break; }
      var seg = segs[si], xi = Math.max(0, Math.min(x - seg.x, seg.len));
      for (var m = 0; m < seg.pcs.length; m++) {
        var pc = seg.pcs[m], p = pc.p;
        if (xi <= pc.x + p.len || m === seg.pcs.length - 1) {
          var e = Math.max(0, Math.min(xi - pc.x, p.len));
          var dg = p.gb - p.ga;
          return pc.d + (p.ga * e + (p.len > 0 ? dg * e * e / (2 * p.len) : 0)) / 100;
        }
      }
      var lp = seg.pcs[seg.pcs.length - 1];
      return lp.d + (lp.p.ga + lp.p.gb) * lp.p.len / 200;
    };
  }

  // Deepest point of the design profile (useful sanity check).
  function maxDepth(plan) {
    var f = makeDepthFn(plan);
    var m = -Infinity;
    for (var i = 0; i <= 200; i++) m = Math.max(m, f(i / 200));
    return m;
  }

  var SAMPLES = 480;

  // Cumulative arc-length table for a bore plan.
  function arcTable(plan) {
    var f = makeDepthFn(plan);
    var L = num(plan.horizontalLength, 0);
    var cum = new Float64Array(SAMPLES + 1);
    var prevX = 0, prevD = f(0);
    for (var i = 1; i <= SAMPLES; i++) {
      var t = i / SAMPLES;
      var x = t * L;
      var d = f(t);
      cum[i] = cum[i - 1] + Math.hypot(x - prevX, d - prevD);
      prevX = x; prevD = d;
    }
    return cum;
  }

  // Along-hole length of the RIG STRING: rig pivot (ground) → bit (pit floor)
  // at the effective entry angle. The 8° pit minimum keeps it finite.
  // 0 when there is no pit (rig sits on the bit, station 0 = bit as before).
  function stringLen(plan) {
    var d0 = num(plan.entryDepth, 0);
    if (d0 <= 0.001) return 0;
    var a = Math.max(effAngles(plan).a0 * DEG, 0.01);
    return d0 / Math.sin(a);
  }

  // Total length measured ALONG the hole, rig datum (string + curved hole).
  function alongHoleLength(plan) {
    var c = arcTable(plan);
    return stringLen(plan) + c[SAMPLES];
  }

  // Map an along-hole station back to the curve parameter t.
  function stationToT(plan, cum, station) {
    if (cum[SAMPLES] <= 0) return 0;
    var s = Math.max(0, Math.min(station, cum[SAMPLES]));
    // binary search
    var lo = 0, hi = SAMPLES;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (cum[mid] < s) lo = mid + 1; else hi = mid;
    }
    var i = Math.max(1, lo);
    var c0 = cum[i - 1], c1 = cum[i];
    var frac = c1 === c0 ? 0 : (s - c0) / (c1 - c0);
    return (i - 1 + frac) / SAMPLES;
  }

  // Planned (design) depth at an along-hole station (rig datum). Stations up
  // to the end of the rig string sit on the straight string line (depth =
  // fraction × pit depth); beyond it, follow the design curve.
  function plannedDepthAtStation(plan, station) {
    var sl = stringLen(plan);
    var s = num(station, 0);
    if (s <= sl) return sl > 0 ? (s / sl) * num(plan.entryDepth, 0) : 0;
    var cum = arcTable(plan);
    var t = stationToT(plan, cum, s - sl);
    return makeDepthFn(plan)(t);
  }

  // Horizontal distance FROM THE ENTRY (not along-hole) for a station — used
  // to place rod / utility markers on the plan-view map and in the schedule's
  // "from entry" column. Rods still inside the trough read 0.
  function stationToHorizontal(plan, station) {
    var sl = stringLen(plan);
    var s = num(station, 0);
    if (s <= sl) return 0;
    var cum = arcTable(plan);
    var t = stationToT(plan, cum, s - sl);
    return t * num(plan.horizontalLength, 0);
  }

  // Sampled planned profile for drawing. Stations are rig-datum: the string
  // leg (rig → bit) then the design curve, matching the drawn axis.
  function plannedProfile(plan, samples) {
    samples = samples || 160;
    var f = makeDepthFn(plan);
    var sl = stringLen(plan);
    var cum = arcTable(plan);
    var total = cum[SAMPLES];
    var out = [];
    for (var i = 0; i <= samples; i++) {
      // Sample uniformly in STATION and map each station back to a curve
      // fraction through the SAME arc table plannedDepthAtStation uses, so
      // the drawn curve and the prelim rings agree exactly. (Pairing
      // arc-length stations with horizontal-fraction depths slid the line
      // off its own rings where grades are steep.)
      var station = sl + (i / samples) * total;
      out.push({ station: station, depth: f(stationToT(plan, cum, station - sl)) });
    }
    return out;
  }

  /* ---------- actual (logged) path ---------- */

  // Rig datum origin (bit at the pit floor, station = string length) + every
  // logged rod (station = n × rodLength from the RIG), as {station, depth, rod}.
  function actualProfile(bore) {
    var pts = [{ station: stringLen(bore.plan), depth: num(bore.plan.entryDepth, 0), rod: 0 }];   // bit at the pit floor
    var rl = rodLength(bore);
    (bore.rods || []).forEach(function (r) {
      pts.push({ station: r.n * rl, depth: num(r.depth, 0), rod: r.n });
    });
    pts.sort(function (a, b) { return a.station - b.station; });
    return pts;
  }

  // Depth of the bore at any station: follows logged rods where available,
  // falls back to the design curve elsewhere.
  function boreDepthAtStation(bore, station) {
    var pts = actualProfile(bore);
    if (pts.length < 2) return plannedDepthAtStation(bore.plan, station);
    // before the bit (in the trough) the string line owns the depth
    if (station <= pts[0].station) return plannedDepthAtStation(bore.plan, station);
    // beyond the drill head the un-drilled ground follows the design curve
    if (station >= pts[pts.length - 1].station) {
      var last = pts[pts.length - 1];
      if (last.rod === 0) return last.depth;   // nothing logged yet
      // smooth the hand-off from the last measured reading into the design
      var planned = plannedDepthAtStation(bore.plan, station);
      var blendLen = Math.max(rodLength(bore), 0.0001) * 2;
      var w = Math.min((station - last.station) / blendLen, 1);
      return last.depth + (planned - last.depth) * w;
    }
    for (var i = 1; i < pts.length; i++) {
      if (station <= pts[i].station) {
        var a = pts[i - 1], b = pts[i];
        var span = b.station - a.station || 1;
        var f = (station - a.station) / span;
        return a.depth + (b.depth - a.depth) * f;
      }
    }
    return pts[pts.length - 1].depth;
  }

  function hasActuals(bore) { return (bore.rods || []).length > 0; }

  /* ---------- rod calculations ---------- */

  function rodLength(bore) { return Math.max(num(bore.plan && bore.plan.rodLength, 0), 0.0001); }

  // Full per-rod table used by the Rod Log view.
  function computeRods(bore) {
    var rl = rodLength(bore);
    var total = alongHoleLength(bore.plan);
    var logged = {};
    (bore.rods || []).forEach(function (r) { logged[r.n] = r; });
    var maxN = Math.max(
      Math.ceil((total || 0) / rl),
      (bore.rods || []).reduce(function (m, r) { return Math.max(m, r.n); }, 0)
    );
    var rows = [];
    var prevDepth = 0;                  // RIG DATUM: rod 1 starts at the rig, ground level
    var prevPlanned = 0;
    var target = Math.abs(num(bore.plan.exitDepth, 0)) || 1;
    var maxBend = num(bore.plan.maxRodBend, 0);
    // The rig, the string and rod 1 are ONE rigid assembly at the entry angle:
    // rod 1 follows the rig and is exempt from the bend limit. From rod 2 on
    // the bend actuator steers — each rod may CHANGE grade by no more than the
    // cap from the previous one (a change rate, not an absolute angle limit).
    var rigG = Math.tan(effAngles(bore.plan).a0 * DEG) * 100;
    var prevGrade = null;
    for (var n = 1; n <= maxN; n++) {
      var station = n * rl;
      var rec = logged[n] || null;
      var planned = plannedDepthAtStation(bore.plan, station);
      var grade = rec ? ((num(rec.depth, 0) - prevDepth) / rl) * 100 : null;
      // bend = angle change vs the previous rod (rod 1 vs the rig's aim)
      var bend = grade == null ? null : Math.abs(grade - (prevGrade == null ? rigG : prevGrade));
      var row = {
        n: n,
        station: station,
        planned: planned,
        logged: rec,
        depth: rec ? num(rec.depth, 0) : null,
        variance: rec ? num(rec.depth, 0) - planned : null,
        // inclination of THIS rod vs the previous rod / entry
        inclination: rec ? Math.atan2(num(rec.depth, 0) - prevDepth, rl) / DEG : null,
        grade: grade,
        planGrade: (planned - prevPlanned) / rl * 100,
        bendPct: bend,
        bendOk: (maxBend > 0 && n > 1 && bend != null) ? (bend <= maxBend + 1e-9) : true,
        borePct: total > 0 ? Math.min((station / total) * 100, 999) : 0,
        depthPct: (Math.abs(num(rec ? rec.depth : 0, 0)) / target) * 100,
        done: !!rec
      };
      rows.push(row);
      prevPlanned = planned;
      if (rec) { prevDepth = num(rec.depth, 0); prevGrade = grade; }
    }
    return rows;
  }

  // Progress summary for the whole bore.
  function progress(bore) {
    var total = alongHoleLength(bore.plan);
    var rods = bore.rods || [];
    var lastStation = rods.length ? Math.max.apply(null, rods.map(function (r) { return r.n; })) * rodLength(bore) : 0;
    var pct = total > 0 ? Math.min((lastStation / total) * 100, 100) : 0;
    return {
      alongHole: total,
      horizontal: num(bore.plan.horizontalLength, 0),
      rodCount: rods.length,
      plannedRods: Math.ceil((total || 0) / rodLength(bore)),
      lastStation: lastStation,
      remaining: Math.max(total - lastStation, 0),
      pct: pct
    };
  }

  /* ---------- start-grade feasibility (preliminary schedule) ---------- */

  // The rig, the string and rod 1 are ONE rigid assembly: the operator aims
  // the rig and rod 1 continues at the same angle (the entry angle) — rod 1
  // is exempt from the bend limit because it IS the rig's angle. From rod 2
  // on the bend actuator steers: each rod's grade must stay within
  // maxRodBend AND change by no more than maxRodBend from the previous rod
  // (0 = off). Returns the recommended aim angle plus whether the user's own
  // aim can still land the hole in the exit pit under those limits.
  function startPlan(bore) {
    var plan = bore.plan || {};
    var rl = rodLength(bore);
    var L = num(plan.horizontalLength, 0);
    // Rig datum: the rig string occupies the first kFull rod slots (the bit
    // sits at stringLen along the hole); the bend band runs over the
    // STEERABLE slots — the rods after the string.
    var sl = stringLen(plan);
    var kFull = Math.floor(sl / rl + 1e-9);
    var n = Math.max(1, Math.ceil(alongHoleLength(plan) / rl) - kFull);
    var d0 = num(plan.entryDepth, 0);
    var d1 = num(plan.exitDepth, 0);
    var cap = num(plan.maxRodBend, 0);                 // 0 = off
    var delta = d1 - d0;                               // depth still to gain/lose
    var avgG = L > 0 ? (delta / L) * 100 : 0;          // grade needed on average
    // Recommendation = average grade, floored at the 8° pit-string minimum
    // when a pit exists (a flatter line can't reach the pit floor).
    var ea = effAngles(plan);
    var recG = ea.recGrade;
    var res = {
      rods: n, avgGrade: avgG, recGrade: recG,
      recAngle: ea.recAngle, recWhy: ea.recWhy,
      feasible: true,
      recLift: ea.recLift, userLift: false,
      stringRods: kFull, totalRods: kFull + n,
      userSet: false, userAngle: null, userOk: null, userReason: '',
      projected: d1, reason: ''
    };
    // Reachable depth band at the last rod, given rod 1's grade g0 (the rig's
    // aim). Greedy extremes: at every rod take the steepest / shallowest grade
    // still allowed by BOTH limits. null = the next rod cannot be placed at
    // all (the aim is so far off that steering back violates the bend limit).
    function band(g0) {
      if (cap <= 0) return { min: -Infinity, max: Infinity, end1: d0 + (rl / 100) * g0 };  // no bend limit
      // CHANGE-RATE model: rod 1 = the rig's aim (g0, free — 25/35/45% grades
      // allowed); every later rod may change grade by at most cap from the
      // previous one, so a steeper entry simply takes more rods to straighten.
      // NO absolute grade cap — max rod bend is a change rate, not a hole-angle
      // limit.
      var lo = g0, hi = g0, sumLo = 0, sumHi = 0, k;
      for (k = 2; k <= n; k++) {
        hi += cap;
        lo -= cap;
        sumLo += lo; sumHi += hi;
      }
      return {
        min: d0 + (rl / 100) * (g0 + sumLo),
        max: d0 + (rl / 100) * (g0 + sumHi),
        end1: d0 + (rl / 100) * g0                     // depth at the end of rod 1
      };
    }
    function verdict(g0) {
      var bd = band(g0);
      if (d1 > bd.max + 1e-9) return { ok: false, reason: 'shallow', projected: bd.max };
      if (d1 < bd.min - 1e-9) return { ok: false, reason: 'steep', projected: bd.min };
      return { ok: true, reason: '', projected: d1 };
    }
    var v0 = verdict(Math.tan(recFlat(plan) * DEG) * 100);
    // (the band judges the geometric chord aim; a 'tight' smart rec adds its
    // own flag via recWhy — it must not poison this verdict)
    res.feasible = v0.ok; res.reason = v0.reason; res.projected = v0.projected;
    var ua = plan.entryAngle;
    if (ua != null && ua !== '' && isFinite(parseFloat(ua))) {
      res.userSet = true; res.userAngle = parseFloat(ua); res.userLift = ea.lifted;
      // judge the aim that will ACTUALLY drill — the pit minimum lifts a flat entry
      var v1 = verdict(Math.tan(ea.a0 * DEG) * 100);
      res.userOk = v1.ok;
      res.userReason = v1.ok ? '' : v1.reason;
      // when the rec lands but the user's aim doesn't, report where THEIR aim ends up
      if (!v1.ok && res.feasible) res.projected = v1.projected;
    }
    return res;
  }

  /* ---------- utilities ---------- */

  // pipe / reamer / utility diameters are stored in INCHES.
  // convert an inch value into the bore's length unit (m or ft).
  function inchTo(units, inches) { return inches * (units === 'ft' ? 0.0833333 : 0.0254); }

  function utilityCover(bore, u) {
    var units = bore.units || 'm';
    var U = inchTo(units, num(u.depth, 0));              // utility depth is stored in INCHES
    var D = boreDepthAtStation(bore, num(u.station, 0));  // actual bore depth here
    // clearance is measured against the FINISHED (reamed) envelope, not the
    // pilot centreline — the reamed hole is what passes the utility.
    var envDia = num(bore.plan.reamerDiameter, 0) > 0 ? num(bore.plan.reamerDiameter, 0) : 1.5 * num(bore.plan.pipeDiameter, 0);
    var pipeR = inchTo(units, envDia) / 2;
    var crossing = u.crossing === 'over' ? 'over' : 'under';
    var cover = num(u.cover, 0);                          // soil gap between bore & utility
    // the bore depth this crossing decision requires
    var requiredBoreDepth = crossing === 'over' ? U - cover : U + cover;
    // actual vertical gap on the chosen side (positive = bore is on the correct side)
    var gap = crossing === 'over' ? U - D : D - U;
    var clearance = gap - pipeR;
    var status = 'ok';
    if (clearance < 0) status = 'clash';
    else if ((crossing === 'under' && D < U) || (crossing === 'over' && D > U)) status = 'wrong-way';
    else if (clearance < 0.3) status = 'low';
    return {
      boreDepth: D, utilityDepth: U, requiredBoreDepth: requiredBoreDepth,
      cover: cover, gap: gap, clearance: clearance, crossing: crossing, status: status
    };
  }

  /* ---------- map helpers ---------- */

  function haversine(a, b) {
    if (!a || !b) return null;
    var R = 6371000;
    var la1 = a.lat * DEG, la2 = b.lat * DEG;
    var dLa = (b.lat - a.lat) * DEG;
    var dLo = (b.lng - a.lng) * DEG;
    var h = Math.sin(dLa / 2) * Math.sin(dLa / 2) +
            Math.cos(la1) * Math.cos(la2) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function midpoint(a, b) {
    if (!a || !b) return null;
    return { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
  }

  // Plan-view (lat/lng) position of a station along the entry→exit line.
  function stationToLatLng(bore, station) {
    var e = bore.plan.entryGPS, x = bore.plan.exitGPS;
    if (!e || !x) return null;
    var L = num(bore.plan.horizontalLength, 0) || 1;
    var f = Math.max(0, Math.min(stationToHorizontal(bore.plan, station) / L, 1));
    return { lat: e.lat + (x.lat - e.lat) * f, lng: e.lng + (x.lng - e.lng) * f };
  }

  // Horizontal distance from the ENTRY to a plan-view point, in the bore's
  // length units. With an exit GPS the point is projected onto the entry→exit
  // line; without one, the great-circle distance from the entry is used.
  function horizontalOfLatLng(bore, ll) {
    var e = bore.plan.entryGPS;
    if (!e || !ll) return null;
    var x = bore.plan.exitGPS;
    if (!x) {
      var d = haversine(e, ll);                       // metres
      return d * (bore.units === 'ft' ? 3.28084 : 1); // → bore units
    }
    // equirectangular projection onto the entry→exit line (fine at bore scale)
    var k = Math.cos(e.lat * DEG);
    var ex = (x.lat - e.lat), ey = (x.lng - e.lng) * k;
    var px = (ll.lat - e.lat), py = (ll.lng - e.lng) * k;
    var len2 = ex * ex + ey * ey;
    if (len2 <= 0) return 0;
    var f = Math.max(0, Math.min(1, (px * ex + py * ey) / len2));
    return f * num(bore.plan.horizontalLength, 0);
  }

  // Inverse of stationToHorizontal: along-hole station (RIG datum — includes
  // the rig string) for a horizontal distance measured from the soil entry.
  // Uses the cumulative arc table at the same curve fraction so the
  // horizontal↔along-hole round trip is exact (targets land on their rod).
  function stationFromHorizontal(plan, horiz) {
    var L = num(plan.horizontalLength, 0);
    if (L <= 0) return 0;
    var t = Math.max(0, Math.min(num(horiz, 0) / L, 1));
    return stringLen(plan) + arcTable(plan)[Math.round(t * SAMPLES)];
  }

  // Along-hole station of a GPS point (auto-measured distance from entry).
  function stationFromLatLng(bore, ll) {
    var h = horizontalOfLatLng(bore, ll);
    return h == null ? null : stationFromHorizontal(bore.plan, h);
  }

  // Plan-view + depth proximity of the projected bore path to a GPS-pinned
  // utility. lateral = perpendicular offset from the entry→exit line, vert =
  // depth gap at the crossing station; dist is the true 3D separation. A
  // utility's `radius` (0 = off) turns this into an alert zone.
  function utilityProximity(bore, u) {
    var e = bore.plan.entryGPS, x = bore.plan.exitGPS;
    if (!e || !x || !u || !u.gps) return null;
    var M_PER_DEG = 111320;                      // equirectangular, bore scale
    var k = Math.cos(e.lat * DEG);
    var ex = (x.lat - e.lat) * M_PER_DEG, ey = (x.lng - e.lng) * k * M_PER_DEG;
    var px = (u.gps.lat - e.lat) * M_PER_DEG, py = (u.gps.lng - e.lng) * k * M_PER_DEG;
    var len2 = ex * ex + ey * ey;
    if (len2 <= 0) return null;
    var dot = px * ex + py * ey;
    var f = Math.max(0, Math.min(1, dot / len2));
    var lateralM = Math.sqrt(Math.max(0, px * px + py * py - (dot * dot) / len2));
    var lateral = lateralM * (bore.units === 'ft' ? 3.28084 : 1);
    var station = stationFromHorizontal(bore.plan, f * num(bore.plan.horizontalLength, 0));
    var D = boreDepthAtStation(bore, station);
    var vert = Math.abs(D - inchTo(bore.units || 'm', num(u.depth, 0)));
    var dist = Math.sqrt(lateral * lateral + vert * vert);
    var radius = num(u.radius, 0);
    return {
      lateral: lateral, station: station, boreDepth: D, vert: vert,
      dist: dist, radius: radius, hit: radius > 0 && dist < radius
    };
  }

  // Guide-style control points for the rod-by-rod plan: rods that cross a
  // utility and the rod that reaches the deepest point of the design curve.
  function controlPoints(bore) {
    var rl = rodLength(bore);
    var prof = plannedProfile(bore.plan, 120);
    var maxDepthRod = 1, best = -Infinity;
    for (var i = 0; i < prof.length; i++) {
      var n = Math.max(1, Math.ceil(prof[i].station / rl));
      if (prof[i].depth > best) { best = prof[i].depth; maxDepthRod = n; }
    }
    var seen = {};
    (bore.utilities || []).forEach(function (u) {
      seen[Math.max(1, Math.ceil(num(u.station, 0) / rl))] = 1;
    });
    return {
      crossRods: Object.keys(seen).map(Number).sort(function (a, z) { return a - z; }),
      maxDepthRod: maxDepthRod
    };
  }

  // Horizontal position of a utility (GPS-projected, else from its station).
  function utilHoriz(bore, u) {
    if (u.gps && bore.plan.entryGPS) {
      var h = horizontalOfLatLng(bore, u.gps);
      if (h != null) return h;
    }
    return stationToHorizontal(bore.plan, num(u.station, 0));
  }

  // Auto-avoid: when the DESIGN path clashes with a utility (envelope hits it,
  // or wrong side), lay the curve through a via-point holding the cover gap
  // (floored at the reamed envelope radius + 0.5 so the clash really clears).
  // Proximity-only utilities are never rerouted — the app just alerts.
  // Auto targets carry `auto: <utilityId>` so the UI can tag them and a
  // deleted one stays deleted until the utility changes.
  function syncAutoTargets(bore) {
    var changed = [];
    var list = bore.plan.targets || (bore.plan.targets = []);
    (bore.utilities || []).forEach(function (u) {
      var probe = {
        plan: Object.assign({}, bore.plan, { targets: (bore.plan.targets || []).filter(function (t) { return !t.auto; }) }),
        rods: [], units: bore.units
      };
      var c = utilityCover(probe, u);
      var bad = c.status === 'clash' || c.status === 'wrong-way';
      var existing = null;
      for (var i = 0; i < list.length; i++) if (list[i].auto === u.id) existing = list[i];
      if (!bad) return;
      var R = inchTo(bore.units || 'm', (num(bore.plan.reamerDiameter, 0) > 0 ? num(bore.plan.reamerDiameter, 0) : 1.5 * num(bore.plan.pipeDiameter, 0))) / 2;
      var gapWant = Math.max(num(u.cover, 0), R + 0.5);
      var U = inchTo(bore.units || 'm', num(u.depth, 0));   // utility depth is inches
      var depth = u.crossing === 'over' ? U - gapWant : U + gapWant;
      var horiz = utilHoriz(bore, u);
      if (existing) {
        if (Math.abs(existing.depth - depth) > 1e-9 || Math.abs(existing.horiz - horiz) > 1e-9) {
          existing.depth = depth; existing.horiz = horiz; changed.push(u.name);
        }
      } else {
        list.push({ id: 'auto-' + u.id, name: 'avoid: ' + u.name, type: 'other', depth: depth, horiz: horiz, gps: null, note: '', auto: u.id });
        changed.push(u.name);
      }
    });
    list.sort(function (x, y) { return num(x.horiz, 0) - num(y.horiz, 0); });
    return changed;
  }

  // POINT 0 = THE RIG. The rig, string and rod 1 are ONE rigid assembly: a
  // single straight line at the entry angle that STARTS at the rig pivot on
  // the surface (point 0, depth 0), runs through the bit (pit floor) and on
  // to the end of rod 1. The bit is derived — it sits where that line meets
  // the pit floor, so the horizontal setback (rig → bit) = pit depth ÷
  // tan(entry angle) and the string length along the line = setback ÷ cos.
  // There is no separate "string angle".
  function entryPitch(plan) {
    var a = effAngles(plan).a0 * DEG;
    var setback = a > 0.001 ? num(plan.entryDepth, 0) / Math.tan(a) : Infinity;
    return {
      deg: a / DEG,
      pct: Math.tan(a) * 100,
      setback: setback,                                        // horizontal rig(0) → bit
      stringLen: isFinite(setback) ? setback / Math.cos(a) : Infinity,  // along the string
      stringDeg: a / DEG           // same line — kept for labels/callers
    };
  }

  /* ---------- misc ---------- */

  function num(v, d) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) ? n : d;
  }

  var G = {
    makeDepthFn: makeDepthFn,
    effAngles: effAngles,
    recEntry: recEntry,
    entryPitch: entryPitch,
    stringLen: stringLen,
    alongHoleLength: alongHoleLength,
    plannedDepthAtStation: plannedDepthAtStation,
    plannedProfile: plannedProfile,
    maxDepth: maxDepth,
    actualProfile: actualProfile,
    boreDepthAtStation: boreDepthAtStation,
    hasActuals: hasActuals,
    computeRods: computeRods,
    progress: progress,
    startPlan: startPlan,
    utilityCover: utilityCover,
    utilityProximity: utilityProximity,
    syncAutoTargets: syncAutoTargets,
    utilHoriz: utilHoriz,
    controlPoints: controlPoints,
    inchTo: inchTo,
    rodLength: rodLength,
    stationToHorizontal: stationToHorizontal,
    stationToLatLng: stationToLatLng,
    horizontalOfLatLng: horizontalOfLatLng,
    stationFromHorizontal: stationFromHorizontal,
    stationFromLatLng: stationFromLatLng,
    haversine: haversine,
    midpoint: midpoint,
    num: num,
    DEG: DEG
  };

  root.HB = root.HB || {};
  root.HB.geom = G;
  if (typeof module !== 'undefined' && module.exports) module.exports = G;
})(typeof window !== 'undefined' ? window : globalThis);