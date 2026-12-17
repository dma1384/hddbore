# HDD Bore — Handoff

> Read this first in a new session. It's everything needed to pick the project up cold.

**HDD Bore** is a field-ready, offline-first web app for logging & planning
**horizontal directional drilling (HDD)** bores. You snap a photo of the drilling
locator's display, it OCR-reads the depth/angle and fills the form, calculates
per-rod percentages, tracks utility crossings / reaming / mud, draws the bore on a
satellite map + depth profile, and exports a CSV or a full PDF report. Everything
lives in `localStorage`. Installable PWA **and** a shareable single-file build.
Vanilla JS, no build step, no framework.

---

## Where we left off (read this before anything else)

**State:** committed at `1eba875` (working tree clean, **66/66** smoke checks
green). Build stamp **2026.12.16.23**, service worker **v24**, standalone
rebuilt (462 KB).
The user is doing **real-world field testing** between sessions; their feedback
drags into the ideas list below. The round-by-round session log below records
every change; the open queue is right under it.

**✅ RIG-DATUM STATIONS (round 10 — the user's field rule).** "Starting from
the rig the rods are every 10 ft — the 1st rod starts 10 after the rig":
**station 0 = the rig**, the rig string IS the first rods (rod 1 ENDS at
1 × rodLength along the hole; rods 1..kFull sit in the trough; the bit sits at
station `G.stringLen = pit ÷ sin(entry angle)`). This also closes the parked
station-datum question — rod AND utility log stations are rig-datum now.
Plumbing: `stringLen` exported from geom; `alongHoleLength` = string + curve
(progress/plannedRods follow); `plannedDepthAtStation` is linear on the string
leg (depth = s ÷ stringLen × pit) then follows the curve; `stationToHorizontal`
STAYS from-the-entry-stake (GPS/targets/map/surface lookups) and reads 0 for
trough rods; `stationFromHorizontal/GPS` add the string; `startPlan` gained
`stringRods`/`totalRods` (its bend band now runs over the STEERABLE slots =
totalRods − stringRods). Banner/hint/schedule headers say "from rig"; the rig
row shows the bit station; the profile axis is true along-hole from the rig
and prelim ring 1 sits one rod length from the rig. Demo logged rods/
depths follow the new datum automatically.

**✅ THE KINK IS FIXED + THE CURVE REBUILT (round 9 — "try the 1st one").**
The user approved **option 1**: the entry curve is ALWAYS collinear. Two
changes landed together:
1. **8° pit-string minimum (BoreWise-style).** Whenever an entry pit exists,
   `G.effAngles` lifts any flatter aim (typed OR blank-recommended) to 8°.
   A 0° aim physically cannot reach a pit floor from the surface, so a flat
   entry with a pit now becomes one straight 8° line from the rig
   (setback = pit ÷ tan 8° — finite, e.g. 4 ft pit → rig 28.5 ft back).
   `startPlan` reports `recLift`/`userLift` and the prelim banner explains the
   lift. No pit → a level aim is still legal (setback 0, rig = bit).
2. **Design curve rebuilt as tangent–arc–tangent (TAT)** — see
   "Current design-curve model" below. The old Hermite's `3×|d1−d0|` tangent
   clamp FLATTENED symmetric bores (a 4-in/4-out ±10° bore drew ~0.25 ft deep
   instead of ~7.7 ft) — found and fixed this round; the kink screenshot was
   the visible symptom, this was the deeper maths bug.
Also fixed: "rig 0 @ ground" no longer collides with the "ground surface"
caption (caption moved to the plot's top-right corner).

**Open queue (agreed with the user, in build order):**
1. Ground profile builder & survey points (terrain along the alignment).
2. Backream / fluid estimator on top of the existing mud log.
3. Share codes (encode a bore to a short hand-over string).
4. Dead-bore / casing-bore plan types.
5. Copilot (AI assistant) — needs an online LLM; decide key-based vs skip to
   keep the app offline-pure.

(Context: the user supplied BoreWise credentials and asked for its feature set;
their Setup Assist equivalent is now the **Assisted plan** wizard in this app.)

**Open questions parked with the user (answers change maths, not just UI):**
- ~~Station datum~~ — ANSWERED round 10: everything counts from the RIG
  (station 0 = rig; the rig string is rods 1..kFull; bit at station
  stringLen). "From entry" horizontal columns/GPS maths stay entry-datum
  surface distances on purpose.
- ~~Round-9 field check~~ — ANSWERED round 11: user saw the new shapes and said
  **"so this is better"** — the bulged flat-bore profiles are approved.
- Round-11 ask: *why is the rig ~22 ft from the pit?* — answered: it's the
  setback the entry angle forces (rig→bit horizontal = pit ÷ tan(angle) ≈ 7.1 ×
  pit depth at the 8° minimum; 22 ft ⇒ ~3.1 ft pit). Steeper entry angle or
  shallower pit = rig closer. If they ever want the rig visually closer, the
  lever is the angle, not the drawing.
- **Round-11e (asked, unanswered):** now that steering runs wall-to-exit, do
  they want the LAST rod to roll dead straight into the exit pit (some crews
  want a straight breakout for pullback)? Current model bends continuously to
  the exit (`rB = 0`); restoring an exit-side-only ramp is one line in
  `makeDepthFn` if they ask.
- **Round-13 field-check (asked, unanswered):** OCR on a REAL Echo 505X photo
  must pick `9' 9"` (sonde depth = LAST ft-in column) — not `29' 1"` (distance)
  or `9' 0"` (target). If it prefers the wrong column in real use, the pick
  rule in `parseLocator` flips in one line. (The face-photo false-fill is
  fixed and smoke-guarded; Tesseract itself only runs on-device.)
- **Round-11d (asked, unanswered):** when the recommendation rides a crossing
  secant (e.g. 10.4°), should the blank exit angle keep mirroring it (−10.4°)
  or get its own chord-based value? Current: mirrors (effAngles default).

**Current design-curve model (round 9 — don't re-litigate without the user):**
`G.makeDepthFn` builds the profile the way a steerable hole is drilled
(BoreWise / classic-DWP style), NOT a single spline:
- Per section (entry → crossing targets → exit, targets are knots laid
  THROUGH at their horiz/depth): **straight ramp at the section start grade →
  grade TRANSITION changing grade at ≤ maxRodBend % per rod (cap 0 → 10 %/rod
  default) → straight CRUISE hold → transition to the next knot grade**.
  NO straight ramps at section ends (round 11e): transitions start exactly
  at the bit — the rig string already IS the straight entry leg — and run
  until the exit ("bend can start as soon as the rod exits the entry pit").
  The hold grade is bisected so each section lands EXACTLY on the
  next knot depth; transitions compress together when a section is too short
  for the full rate (banner warns; shape still fits).
- ~~Rod 1 = a straight ramp of exactly `min(rodLength, 15% of the section)`
  horizontal (deep bores: a full rod). Knot grades are the secant average of
  neighbouring sections (clamped ±150 %) → C1-continuous.
- **The design now honours maxRodBend BY CONSTRUCTION** — per-rod grade change
  never exceeds the cap (smoke-enforced). The bend cap is a change RATE
  (round-8 model kept): rod 1 exempt, no absolute grade cap.
- Entry/exit endpoints exact; `plannedProfile/plannedDepthAtStation/arcTable`
  API unchanged (all consumers untouched).
- **Gotcha that bit this round:** interior knot secants must divide by
  `Δt × L`, not `Δt` — a fraction/length mixup produced 1500 % grades and a
  wild curve that still hit its knots (which is why knot-only smoke checks
  passed). Depth-vs-distance probes must happen BETWEEN knots.

**Current entry-geometry model (round 8 + round 9 — don't re-litigate without
the user):**
- **Rig + string + rod 1 = ONE rigid assembly at ONE angle** (the entry angle),
  drawn as ONE collinear leg from the rig — no kink, ever.
- **Entry angle = a free input** (blank = recommendation = average grade to
  the exit), **floored at 8° whenever a pit exists** (round-9 pit-string
  minimum; typed flatter is lifted, banner says so). The bend cap does NOT
  limit the entry.
- `G.startPlan` = reachable depth **band** under the change-rate extremes
  (greedy hi/lo grade sequences over rods 2..n); verdict reasons `shallow`/
  `steep` only, plus `userReason`/`userAngle`/`userOk`/`projected` +
  `recLift`/`userLift` for the banner text; `computeRods.bendPct` = angle
  change vs the previous rod; the prelim design check flags per-rod angle
  changes > cap.
- **Profile**: datum = rig = point 0; station axis "from rig"; the design
  polyline is drawn **starting at the rig** — straight leg at the entry angle
  down to the pit floor (= string + rod 1), then the TAT profile to the exit;
  rig box label `rig 0 @ ground` (top-LEFT), "ground surface" caption top-RIGHT
  (round-9 collision fix); the ONE angle rides the rod-1 label; margin =
  derived setback (pit ÷ tan angle) — always finite when a pit exists.
- **Retried and RETRACTED — do NOT re-add unprompted:** (a) rig location as an
  input (setback field + derived-angle readout) — "i dont need rig set
  location"; (b) MAX RIG SHIFT = 2 rods (min entry angle, `rigshift` verdict,
  "park it ~Y back") — "remove all the rig setback options and bring back the
  entry angle option". Demo bores keep the rig-shift-era tweaks (pit 0.8, b2
  angle 8°) — harmless. (The round-9 8° minimum is NOT (b): it's a
  pit-reachability floor, user-approved as option 1.)

**Field-test round 1 changes (this session):** standalone `file://` can't do
camera/GPS (not a secure context) — user tests over the LAN https server instead
(`npm start`, QR codes for the connection URLs live in the repo root as
`qr-*.png`; regenerate with the `qrcode` npm pkg, installed `--no-save`).
**Entry model (v3, settled with the user in round 2):** the rig sits at GROUND
level and angles into the entry pit; the **bit enters the ground at the pit
floor**, so the design curve starts at `entryDepth` and the profile draws the
pit as a dashed void (`.pit` class) with the rig marker at ground and a bit
dot at the floor. `G.startPlan(bore)` (geom.js) computes the **recommended
entry angle** (deg; = average grade to the exit clamped to max rod bend) plus
the **projected depth at the exit pit**; the prelim banner (`.bend-ok` /
`.bend-warn`) flags IMPOSSIBLE when the bend cap can't reach, and checks the
user's own entry angle (rod-1 grade = tan°×100) the same way. Map fit zoom
follows bore length (`fitZoom`: <15→z20, <40→z19, <120→z18, else z17; manual
zoom to z22, tiles upscale past native z19). Utility stations re-measure
whenever entry/exit GPS is pinned (`grabGPS`), and the utility form fills the
station input the moment a GPS is taken. Settings: units default **ft** (one-time
migration via `_unitsUntouched`), plus per-bore defaults (`defRodLength`,
`defMaxRodBend`, `defPipeDia`) pre-filled by `newBore`. Demo bend caps raised
(5→8, 4→9). Smoke-test note: `store.bores()` sorts by `created` desc and both
demo bores can share a millisecond — tests must not assume which is `[0]`.

**Field-test round 3:** (a) **auto-plan** — pinning entry+exit GPS now derives
the run length from haversine (unless the run was hand-set, `plan._runManual`)
and sets entry/exit angles from `startPlan` while they're untouched
(`plan._anglesTouched`); (b) **utility alert radius** — per-utility `radius`
(0 = off) + `G.utilityProximity` (3D separation of the projected path from the
utility: lateral offset from the entry→exit line + depth gap; equirectangular
projection MUST be in metres, degrees-as-metres was a bug); red banner + row
badge when the path enters the radius; (c) **control points** in the prelim
(rod crossings of utilities get `.row-cross`, deepest rod named) per the
Wolf Machinery planning guide's rod-by-rod format; (d) utility **clearance is
measured against the reamed (finished-hole) envelope**, not the pilot
centreline; (e) bug: the utility **edit** modal pinned GPS but never live-
filled its station input (save did) — now fills like the add form, and pinning
without entry GPS warns instead of silently doing nothing.

**Field-test round 4:** prelim/profile now honour the shore-approach geometry
(the user's reference photo: rig at ground, string angling into the pit, bit
at the pit floor). `TANGENT_SCALE` in `makeDepthFn` went 0.5 → **1** so rod 1
penetrates a straight `tan(entryAngle) × rodLength` from the pit floor instead
of ~half (this was the “prelim not taking the first rod at entry depth into
account” complaint). Prelim table gained a **Pitch %** column (`planGrade` per
rod in `computeRods`) and a **rig reference row** (`.row-rig`: drill at ground,
bit @ pit depth); the profile draws a **rig box + string line** at ground level
(`.rig-box`/`.rig-string`). Smoke guards rod-1 penetration ≥ 0.7 × straight.

**Field-test rounds 5–6 (BoreWise parity pass):** **Assisted plan wizard**
(`HB.assist` in app.js + dashboard button): 6-step interview (entry → exit →
shot → sizes → utilities → review) that derives run/rods/recommended angle/
projected exit depth and creates a fully filled bore. Gotchas baked into
smoke: its create() MUST go through `HB.newBore` (a bare object had no id, so
the created bore wouldn't open), the step inputs are carried in a `saved`
closure map (steps re-render), and `coords()` guards steps not yet rendered.
**Utility depths are now INCHES** everywhere (add/edit forms, wizard, list,
proximity banner, PDF) with a one-time `_inchUt` migration (bore units ×12 or
×39.37; demo seeds carry the flag so they never re-convert). **Wizard utility
GPS fills the station live.** Map fit zoom follows bore length (`fitZoom`:
<15→z20, <40→z19, <120→z18, else z17; manual zoom to z22, tiles upscale past
native z19).

**Field-test round 7 (post-resume): BoreWise planner parity + starting-geometry
iterations.** Map parity: manual surveyed coords (plan GPS panel lat/lng inputs),
utility markers status-coloured with tap popups, Directions/Satellite deep links,
map **edit mode** (✏ Move points — drag entry/exit/utility, stations re-measure
on drop). **811/One Call ticket** field (header + PDF). **Angle readout toggle**
(settings, percent-first default): every angle input/readout converts via
`HB.degToPct`/`HB.pctToDeg`; storage stays degrees. **GPS accuracy**: all pins
use `HB.geoBest()` (round 13: watchPosition sampling + best-fix averaging,
built on `HB.geoOpts()` highAccuracy/maximumAge 0); accuracy captured (`acc`) and
shown ±X m; weak-fix (>10 m) warning; 6-dp coords; ⟳ re-measure action on pinned
utilities. **Crossing targets** (creek/river/building): `plan.targets` via-points
laid THROUGH by a multi-control Hermite `makeDepthFn` (entry/exit angles at the
ends, interior tangents = secant average, clamped); drawn on the profile
(`.tg-line`/`.tg-mark`), listed planned-vs-required, printed in PDF. **Auto-
avoid**: `G.syncAutoTargets` adds/updates an auto via-point (flagged
`auto: <utId>`) holding `max(cover, reamerR+0.5)` gap when the DESIGN path
clashes (clash/wrong-way); proximity-only utilities never reroute (alert banner
only); synced on utility add/edit/delete, GPS changes, measure-run, wizard
create and load. **Utility depths are inches** everywhere, one-time `_inchUt`
migration. **Starting geometry (user-driven iterations):** rig = horizontal 0 on
the profile (`plan.rigSetback`, default 1; X/invX carry the margin), rig box
sits ON the ground line ("rig 0 @ ground · string S°"), string pivot→bit at true
atan(pit/setback), rod 1 continues collinear underground (`rod1-tangent` +
`rod 1 @` label). **Entry pitch incl. rig string**: `G.entryPitch` = rig(0,0)→
rod-1-end composite (string segment vs underground rod split) in prelim banner +
PDF. **Build stamp** `HB.version` shown in Settings diagnostics — the one-glance
answer to "nothing changed" (stale client); bump it every release.

**Field-test round 8 (entry-geometry settle-out):** rig + string + rod 1
confirmed as ONE rigid assembly at one angle; the entry angle became a free
input; max rod bend redefined as a per-rod change RATE (steep entries
steerable — just more rods to straighten); the profile datum moved to the rig
(point 0) with the design curve drawn STARTING at the rig; two experiments
were built then retracted on user instruction (rig-location input; 2-rod max
rig shift) — see "Current entry-geometry model" under Where we left off for
the settled state and what NOT to re-add. Banner/PDF wording: "Aim the rig at
…", "rig + string + rod 1 = one assembly". Build stamp 2026.12.15.12, SW v13,
standalone rebuilt.

**Field-test round 9 (curve accuracy / BoreWise parity pass — this session):**
user asked to "make the curve more accurate and match BoreWise" and picked
option 1 for the entry kink (see the top block). Landed: 8° pit-string minimum
+ collinear rig leg; **TAT design curve** (see "Current design-curve model");
`startPlan` rec carries the pit minimum (`recGrade`/`recAngle` now floored,
`recLift`/`userLift` flags) and judges the user's aim AFTER the lift; prelim
banner gained the pit-minimum sentence; profile margin is the true setback with
no schematic fallback (8° keeps it finite — the old fallback was the kink);
"ground surface" caption moved top-right. Two regressions were caught by
probing the maths, NOT by the old guards (lesson: check depths BETWEEN knots,
not just at them): the `3|Δ|` tangent clamp flattening symmetric bores, and a
secant units mixup (Δt vs Δt·L) in the new knot grades. Smoke updated: rec-
minimum expectation, rod-1 penetration now `rodLength × sin(effAngle)` at
×0.95 (along-hole truth), + guards "TAT design curve" and "entry pit enforces
the 8° collinear string". Build stamp 2026.12.15.13, SW v14, standalone 433 KB.

**Agreed pending work (their "#1 and #2"):**
1. **#1 Standalone sharing** — `hddbore-standalone.html` already builds and boots
   (tested). Remaining: real-world hand-out + any polish they ask for (e.g. a
   share/QR affordance). Rebuild anytime: `npm run build:single`.
2. **#2 GitHub Pages — repo PUSHED 2026-12-16:** remote `origin` =
   `git@github.com:dma1384/hddbore.git` (SSH deploy key `~/.ssh/hddbore_github`,
   registered on the account; branch `main`; history is the post-`.cert`-scrub
   chain). Remaining: GitHub → Settings → Pages → Deploy from a branch →
   `main` / (root) (user's 2 clicks), then the app lives at
   **`https://dma1384.github.io/hddbore/`**.
   Routine from now on: work as usual, then `git push` at close-out (or ask
   the assistant to push).
   No `gh` CLI in this workspace — the Pages toggle and repo settings are manual clicks.

**Session history (what changed lately, newest first):** round-13
**field-feedback five** (user's phone round):
(a) **Utilities tab renamed CROSSINGS** (route key `utilities` unchanged) and
now ALSO lists the creek/feature crossing targets (`#tg-list2`,
`renderTargetList` reused, live ✕ delete wired on that tab) + jump-to-plan
buttons on both panels.
(b) **Bore plan + GPS positions are dropdown sections on the plan tab** (same
`details.add-drop` pattern) — the plan tab is now FOUR stacked dropdowns (Bore
plan / GPS positions / crossing targets / utilities). Bore plan starts open
only on an untouched bore (no manual run + no GPS), GPS open while either
survey point is missing, the other two open only when their list is empty.
**SUPERSEDED same round (user rule): ALL dropdowns always start CLOSED —
no auto-open even on empty data; keep it that way.**
(c) **GPS accuracy: `HB.geoBest(cb)`** (app.js) — every pin button (plan
entry/exit, utilities add+edit, targets, wizard ×3, grabGPS) now samples
`watchPosition` for up to 4.5 s, keeps fixes near the best accuracy seen and
AVERAGES them (kills single-fix jitter), early-exits on a ≤4 m fix, and falls
back to one `getCurrentPosition` if watch is unavailable (jsdom stub has no
watch → sync fallback keeps tests instant). Callback receives a geolocation-
shaped `{coords:{latitude,longitude,accuracy}}` or null (guard toasts "No GPS
fix"). Map locate-dot stays single-shot.
(d) **OCR rebuilt strict** (the face-photo complaint — depth/angle got filled
from a face): `parseLocator(text, conf)` only accepts a REAL locator signal —
DEPTH/ANGLE/ROD labels, feet-and-inches values, or a % pitch — otherwise it
returns `null` and `runOcrFill` shows "No locator readings on that photo"
instead of guessing. Modelled on the user's **DCI Echo 505X** field photo
(`20261207_172507.jpg`): columns are ft-in `9' 0" / 29' 1" / 9' 9"` read
ground→down (target, distance, **sonde depth = LAST ft-in value**) + pitch as
`-2.6%` (% grade → degrees via atan); `°F` temperature, clock and signal
digits are stripped from chip candidates. Gotchas: the feet-mark char class
must NOT include `.` (ate "2.6%" as 2'6"); confidence <30 rejects; a ±90°
canvas **rotation retry** handles sideways one-hand shots (`rotURL`, null in
jsdom → skipped). Parser exposed as `HB.viz._parseLocator` for tests.
(e) Crossings-tab delete + 4-dropdown guards + Echo-OCR guard (positive,
rejection, confidence) smoke-enforced. Build stamp 2026.12.16.22, SW v23,
standalone 462 KB. Smoke 64→66.
round-12
**field-feedback triple** (user-reported, all three smoke-guarded):
(a) **assisted-plan run length now reaches the bore plan** — wizard `runLen()`
read the LIVE `#as-run` input only, but steps re-render, so by Create-time the
input was gone and the bore silently got GPS-distance-or-0; it now reads the
`saved` capture first (same pattern as `numv`), and a hand-typed run sets
`plan._runManual` so plan-tab GPS auto-plan won't clobber it.
(b) **utility alert-radius clearance windows on the profile** (BoreWise
"Utility Clearance Window" parity — user screenshot): any utility with
`radius > 0` draws a red-rimmed `ellipse.ut-window` centred on its
station+depth — a TRUE circle of the radius in ground units, so the profile's
unequal x/y scales stretch it into the tall window ellipse; fill deepens
(+`.hit`) when `utilityProximity` says the path is inside, tooltip shows the
separation, and a legend chip sits top-left (non-compact only). Radius 0 =
nothing drawn.
(c) **crossing-target and utility add-forms are dropdowns** — both long
always-open forms now live in `<details class="add-drop">` accordions
(collapsible summary + chevron, padded `.add-body`); they start COLLAPSED when
items exist and open when the list is empty; the target list moved ABOVE its
form, the target how-to hint stays visible outside the fold. All field ids
unchanged so existing wiring/tests are untouched.
Also: demo seeds carry `_demo:true` and the geo-anchor smoke check is scoped to
demo bores (a GPS-less wizard bore used to trip it); modal-fade wait added to
the new wizard test (two `#modal-root`s = stale-body assertions — same
250 ms gotcha as the delete test). Build stamp 2026.12.16.20, SW v21,
standalone 455 KB. Smoke 61→64.
round-11e
**steering starts at the pit wall** (field rule: "rod bend can start as soon
as the rod exits the entry pit — bend was starting ~2 rods late"): the TAT
model's end ramps are GONE — `rA` (a full straight rod after the bit — the
pre-rig-datum relic that double-counted the string's straight leg) and `rB`
(straight before the exit) are now 0; grade transitions begin exactly at the
bit and run to the exit, the smoothest curvature the cap allows. The rig
string leg (rig→bit) is unchanged and stays exactly on the entry line.
Side effects (accepted): a symmetric ±10° bore bulges shallower (7.7 → 5.9 ft
— immediate decay from entry grade instead of a straight run first), rods
start steering at the first station past the wall. Also fixed a REAL bug the
change exposed in `rodsOverCap` (recEntry's checker): its horizontal mapper
forgot the string's setback at the bit (discontinuity → bit-straddling rods
skipped, false over-counts), and it compared ROD-AVERAGE grades (inflates
when a transition starts mid-rod) — it now probes POINT grades at rod ends,
where a full-bend arc changes exactly `rate × rodLength`. TAT smoke guard
rewritten: string-rod on-entry-line + curve below straight-extension at
bit+6 (regression guard for the re-late ramp).
round-11d
**smart entry recommendation + target depth pair** (user: rec "should not
default to 14.1% — take ALL the bore info and give an angle that makes it to
the exit"; and targets need feature-depth + required-below options):
`G.recEntry(plan)` (geom.js) = chord rig→exit (floored at the pit minimum) →
BINDING SECANT (steepest pit-floor→target line, `why:'target'`) → feasibility
SEARCH over candidate angles (each candidate builds the REAL TAT design via
`rodsOverCap` — per-rod grade changes vs maxRodBend with 3% tolerance — and the
shallowest clean one wins; secant preferred when clean; nothing clean →
least-violating, `why:'tight'` + banner goes amber). `effAngles` uses it when
not mid-search (`inRec` recursion guard + single-slot cache keyed by a plan
signature), so BLANK entry angle, placeholders, Apply-angles, GPS auto-plan,
the wizard and the prelim banner ALL follow the smart rec (`recAngle/recWhy`).
startPlan's band verdict judges the flat chord (geometric feasibility) — a
tight rec must not poison it. Banner gained why-specific sentences.
**Crossing targets** now take Actual depth at location (`featDepth`) + Min
depth BELOW it (`below`) → design `depth` = sum, auto-filled live in the form
(`#tg-feat/#tg-below → #tg-depth`) and enforced on save when feat is given;
list/profile-tooltip/PDF show `bed X + Y below → design ≥ Z`; targets without
featDepth keep legacy single-`depth` behaviour (auto-avoid targets unaffected).
Smoke +2 (61).
round-11c
**profile-truth pass** (field feedback: "pit still drawing incorrectly / curve
not smooth"): (a) the ENTRY PIT IS NOW CUT OUT OF THE GROUND LINE — with a pit
the surface is drawn as a `path.ground` open excavation from the rig lip down,
along the pit floor under the string, up the soil face at the bit (undisturbed
ground resumes to the exit; the old full-width ground line used to LID the
void; `.pit` is now a fill-only tint polygon, no stroke, no cosmetic `pitW`);
no-pit bores keep the plain `line.ground`. (b) **plannedProfile sampling bug
fixed** — it paired arc-length stations with horizontal-fraction depths
(`f(i/N)`), so the drawn design line slid off its own prelim rings wherever
grades were steep (~2.7 px on a ±25° bore; visible as "curve not clean");
sampling is now station-uniform through `stationToT`, EXACTLY matching
`plannedDepthAtStation` — rings sit on the curve by construction (guard
"drawn design curve passes exactly through its prelim rings", negative-control
verified). (c) **actual/logged path smoothed** — straight rod-to-rod chords
replaced by a Catmull-Rom→Bézier `smoothD` path (`viz.js` local helper) that
passes exactly through every logged rod. Smoke 57→59.
round-11b
**rig-setback lever** (Plan tab, `#rig-lever` under the angle fields —
user asked for "the levers option"): readout "Rig sits ≈ X from the pit ·
setback = pit ÷ tan(angle)" (+ lift note when the 8° minimum applies) and
tappable steeper-angle chips 10–40° each showing the resulting setback, plus
"↩ recommendation" to clear a typed angle. Chips set `plan.entryAngle`
(+_anglesTouched) in place and live-sync the angle input — NO setback input
(that field was retracted round 8; the ANGLE stays the user's lever). Hidden
when pit = 0. Renders via `refreshPlanDerived` so GPS/measure/target updates
keep it in sync; smoke guard "rig-setback lever…" (count 56→57).
round-11 field-feedback
fix (entry-pit void moved to the RIG side of the bit — the drawn entry was at
the pit's LEFT edge but the bit breaks into undisturbed ground at the pit's FAR
(right) wall, so void now spans station sl−pitW → sl, width clamped by sl, label
moved inside the void's left edge; `viz.js` render only, maths untouched);
round-10 rig-datum
stations (rod 1 ends 1 rod from the rig; rig string = rods 1..k; bit station
= stringLen); round-9 curve rebuild (TAT profile + 8° pit-string minimum +
collinear rig leg — kink fixed, label collision fixed); round-8 entry-geometry
settle-out (one-assembly model; bend cap = per-rod change rate; profile datum
= rig; curve drawn from the rig; rig-location input + 2-rod rig-shift rule
built then retracted); profile framing + entry-rhythm fixes; standalone single-file
build + builder gotcha; SW self-heal + offline floor page + online/offline
toasts; CA→leaf cert chain that follows the LAN + `/trust.mobileconfig`;
3-state install button + settings diagnostics; dark/light/auto theme; profile
zoom + reset; prelim rod schedule + profile rings; utility GPS auto-station;
map-in-PDF; delete-modal + layout-overflow bug fixes; PWA PNG icons.

---

## Run & test

```bash
npm start            # HTTPS on :8443  → camera + GPS work (default; use this)
npm run start:http   # HTTP  on :8080  → no camera/GPS on phones
npm test             # jsdom smoke test (66 checks, runs REAL Leaflet)
npm run build        # tools/make-icons.js + tools/make-single.js
npm run build:single # just the single-file build → hddbore-standalone.html
```

- Open the URL the server prints. On a phone use the **`https://<lan-ip>:8443`**
  line and accept the self-signed-cert warning once (cert is cached in `.cert/`).
- **The cert follows the LAN** as a proper **CA → leaf chain** (`server.js` via
  node-forge): a local CA (`.cert/ca.pem`, generated once) signs leaf server
  certs that regenerate whenever the addresses change (`.cert/ips.json` tracks
  `{ips, caFp}`) — so **devices trust the CA once** and IP changes never need
  re-trusting. `ca.crt` (= the CA) is served at `/ca.crt`; Settings links it.
  iPhone path = **`/trust.mobileconfig`** (cached plist embedding the CA DER —
  a bare `.crt` tap doesn't always raise iOS's "Profile Downloaded" sheet);
  Android = Settings → Security → install as **CA certificate**, then
  **force-stop Chrome** (trust store is read at process start). Settings also
  shows a **diagnostics line** (`#st-diag`): secure · standalone ·
  service-worker state · whether `beforeinstallprompt` fired · manifest icon
  count — read it first when a device "won't install".
  **Gotchas, verified empirically:** (1) `selfsigned` only honours SANs via
  `extensions: [{name:'subjectAltName', altNames:[…]}]` with `ip:` keys — a
  top-level `opts.altNames` silently yields a bogus example.org SAN;
  (2) node's TLS `cert:` array pairs the private key with the **last** entry —
  the working form is one concatenated PEM (`cert: leafPem + caPem`), which also
  ships the full chain. Check any cert with
  `new crypto.X509Certificate(fs.readFileSync('ca.crt')).subjectAltName`.
- Camera + GPS need a **secure context** (https or localhost) — that's why the
  default server is HTTPS. Over plain `http` on a LAN IP Chrome silently blocks them.
- Empty dashboard → **Load demo data** seeds two realistic bores — **geo-anchored**:
  if the device gives a GPS fix within ~4s the demo bores are translated to sit
  near you (else they fall back to their Sydney positions). Map fit is capped at
  zoom 16 with generous padding so views don't come out over-zoomed.

## Distribution — three tiers

1. **LAN dev** — `npm start` + `https://<lan-ip>:8443`. Camera/GPS/install all
   work; great for development and same-Wi-Fi phones.
2. **Standalone single file** — `npm run build:single` → **`hddbore-standalone.html`**
   (~371 KB): every CSS/JS/icon inlined, manifest as a data-URI. Email it,
   AirDrop it, USB it, double-tap it — **no server, no network** (OCR's Tesseract
   CDN is the only optional fetch; `readLocator` degrades to `null` without it).
   Settings has an **"App file (1 HTML)"** download link. Built by
   `tools/make-single.js` — **gotcha:** its `String.replace` calls must use
   *function* replacements, because the inlined code contains `$`/`$$` (e.g.
   `HB.$$`) which string replacements eat. Smoke-tested by booting the built
   file in jsdom ("standalone single-file build boots").
3. **Public URL** — see "Where we left off" #2 (GitHub Pages / Netlify drop).

- `node server.js [port] [http|https]` — zero-dependency static server.

---

## File map

```
index.html            app shell (loads vendor/leaflet, tesseract CDN, js/*)
styles.css            all styling (incl. print/PDF report + dark theme)
manifest.webmanifest  PWA manifest (id, standalone, PNG any/maskable icons)
sw.js                 service worker (v24) — network-first + tile cache-first,
                      self-healing precache on activate, offline floor page,
                      auto-reload on update
icon.svg              app icon (vector source of truth)
icons/                generated PNGs: icon-192, icon-512, icon-maskable-512,
                      apple-touch-icon (180) — regenerate: node tools/make-icons.js
tools/make-icons.js   zero-dep PNG rasteriser for the icons (zlib only)
tools/make-single.js  zero-dep single-file builder → hddbore-standalone.html
hddbore-standalone.html  built artifact (regenerate; don't hand-edit)
ca.crt                copy of the local CA cert (download/trust; served at /ca.crt)
.cert/                ca.pem+ca.key (CA), cert.pem+key.pem (leaf), ips.json ({ips,caFp})
server.js             dev server (HTTPS default; CA→leaf cert; /trust.mobileconfig)
vendor/leaflet.js     Leaflet 1.9.4 (vendored so the app works offline + tests use it)
vendor/leaflet.css
js/geom.js            PURE calculation core (no DOM) — the "brain". Unit-testable.
js/app.js             store, router, dashboard, settings, theme, install, import/
                      export, demo seed, CSV
js/bore.js            bore header + tabs: plan, rod log, crossings (utilities +
                      feature targets), reaming, mud, map, photos + PDF report
js/viz.js             SVG profile (zoomable), Leaflet map, camera + OCR, lightbox
test/smoke.js         jsdom smoke test — boots the real app AND the standalone build
```

Load order matters (all `defer`): `vendor/leaflet` → `geom` → `app` → `bore` → `viz`.
`app.js` exposes the `HB` namespace; `bore.js`/`viz.js` hang render/draw fns off `HB`.

---

## Data model  (localStorage key `hddbore.v1`)

```js
store.data = {
  version: 1,
  settings: { units:'m'|'ft', contractor, defaultSite, imagery:'satellite'|'topo'|'street',
              theme:null|'light'|'dark' },   // null = follow OS (prefers-color-scheme)
  bores: [ bore ]
}

bore = {
  id, name, site, customer, date, rig, operator,
  status: 'planned'|'drilling'|'complete'|'aborted',
  units: 'm'|'ft',                       // per-bore length unit
  plan: {
    rodLength, horizontalLength,          // in bore units
    entryDepth, exitDepth,                // entry = PIT depth — the bit enters
                                          //   the ground here (curve d0 =
                                          //   entryDepth); exit = depth at the
                                          //   exit pit. Bore units
    entryAngle, exitAngle,                // degrees, + = drilling DOWN
                                          //   (entry = free input; blank =
                                          //    recommendation; the bend cap
                                          //    does NOT limit it)
    pipeDiameter, reamerDiameter,         // INCHES  (always)
    maxRodBend,                           // % — 0 = off
    product,                              // free text
    entryGPS:{lat,lng}|null, exitGPS:{lat,lng}|null
  },
  rods:      [ { n, depth, angle, note, photo(dataURL), gps:{lat,lng}|null, ts } ],
  utilities: [ { id, name, type,   // station = along-hole FROM THE RIG
                 station, depth,
                 crossing:'under'|'over', cover,   // cover = soil gap bore↔utility
                 diameter /*in*/, note, gps:{lat,lng}|null } ],
  reaming:   [ { id, diameter /*in*/, type:'pilot'|'preream'|'final', rod, date, note } ],
  mud:       [ { id, rod, fluid, sg, viscosity, volume, additives, note, ts } ],
  notes, photos:[ {url,label,ts} ],
  _inchDia: true,                         // migration flag (see below)
  created, updated
}
```

**Migration:** `migrate()` in `app.js` runs once on load. Bore-level `_inchDia`
flag; per-value rule `v>0 && v<3 → ×39.37` converts legacy metre diameters to
inches (pipe/reamer/reaming/utility). New bores get `_inchDia:true` so they're skipped.

---

## Conventions & key decisions

- **Depth** = below ground, positive down. **Station** = distance *along the
  hole from the RIG* (rig datum, round 10): rod *n* ends at `n × rodLength`,
  the rig string is rods 1..kFull, the bit sits at `G.stringLen = pit ÷
  sin(entry angle)` (0 with no pit). *Horizontal* distances (GPS projections,
  targets, "from entry" columns, map) are measured from the soil ENTRY. **Angle** = degrees, **+ = down**
  (so an exit angle is usually negative — the bore angles back up to daylight).
- **Units:** lengths are m **or** ft (global default + per-bore override).
  **Diameters are ALWAYS inches** (pipe, reamer, reaming stages, utility ⌀).
  `HB.fmt.dia(v)` → `12"`. `G.inchTo(units, inches)` converts for clearance maths.
- **Design profile** = a **tangent–arc–tangent (TAT) profile** (`G.makeDepthFn`,
  round 9): straight ramps + grade transitions limited to `maxRodBend` % per
  rod + straight cruise, laid through crossing-target knots (see
  "Current design-curve model" under Where we left off). Endpoints are exact
  and the design obeys the bend cap by construction. `G.alongHoleLength`
  integrates the true curved length (longer than the horizontal run);
  `G.maxDepth` gives the deepest point.
- **Entry geometry** = see "Current entry-geometry model" under Where we left
  off: rig + string + rod 1 one assembly at one angle, drawn collinear;
  entry angle a free input (blank = recommendation) floored at 8° when a pit
  exists; profile datum = the rig (point 0), curve drawn starting at the rig.
- **Per-rod percentages** (`G.computeRods`): `borePct` = station ÷ along-hole length
  (completion); `depthPct` = depth ÷ target exit depth; plus variance, inclination,
  grade, and `bendPct`/`bendOk` — `bendPct` = the rod's angle **change** vs the
  previous rod (rod 1 vs the rig aim); flagged ⚠ if that change exceeds
  `plan.maxRodBend` (change-rate only — there is NO absolute grade cap).
  **Rod 1 is exempt** (it follows the rig — one assembly).
- **Utility crossing** (`G.utilityCover`): user picks **under/over** + a **cover**
  (soil gap). App auto-calcs `requiredBoreDepth` (= depth ± cover by crossing),
  the actual `boreDepth` at that station, `clearance` (= gap − pipe radius), and a
  status `ok / low / clash / wrong-way`.
- **PDF** = print-to-PDF. `HB.printBore(b)` builds `renderReport(b)` into
  `#report-root`, renders the profile off-screen at 720px **plus a quiet Leaflet
  site map** (`HB.viz.map(host, b, { quiet: true })` — no locate button/hints),
  adds `body.printing`, calls `window.print()` (500ms delay when a map is present
  so tiles render). Print CSS hides the app + shows the report. (No jsPDF —
  keeps it dependency-free and gives a real multi-page PDF with everything.)
- **OCR** = Tesseract.js (CDN, cached by SW). `HB.viz.readLocator(dataURL)`
  returns `{depth, angle, rod, pct, text, nums}` — STRICT parse (round 13):
  labels, Echo-505X ft-in values or a % pitch are required, else `null` →
  nothing is filled and a warn toast explains. Tries the image, then ±90°
  rotations. `runOcrFill` in `bore.js` fills the fields + shows tappable
  number chips to correct.
- **Preliminary rod schedule** (Plan tab) = per-rod field aid from the design curve:
  station, horizontal distance from entry, **target depth**, % of bore, logged ✓.
  Next rod highlighted; live-refreshes with plan edits (`renderRodSchedule`).
  The same targets are **drawn on every depth profile** (`viz.js drawProfile`):
  hollow `rod-prelim` rings at each planned rod's design-curve depth, clickable
  (same `data-rod` → highlight as logged rods), with rod-number labels auto-spaced
  (`lblEvery` ≈ every 46px of plot). Final partial rod included (depth clamps to
  the exit) — ring count always equals `G.progress(bore).plannedRods`. Opt out
  with `opts.showPrelimRods: false`.
- **Utility GPS → station** = `G.horizontalOfLatLng` projects a GPS point onto the
  entry→exit line (great-circle fallback w/o exit GPS); `G.stationFromLatLng` maps
  it to an along-hole station. Auto-applied on utility add, edit-save, and the
  Plan tab's "Measure run from GPS" (re-measures all GPS-pinned utilities).
- **Map** = Leaflet on **Esri World Imagery** (that *is* the SkyView/Maxar satellite
  layer — SkyView has no separate public tile endpoint). Switchable Topo/Street +
  labels overlay. Rod markers colour-coded by depth; per-rod GPS → tracked path.
  Map fit = `fitBounds(pad .32, maxZoom 16)` — deliberate: short bores used to
  zoom to 17–18 and look "very zoomed in". Re-fits on window resize/rotation.
- **Profile zoom** = wheel / pinch (1–10×), drag or 1-finger pan, double-click
  zoom, ↺ reset button (`.p-reset`, hidden in print + compact). View state lives
  on `host._pv` ({s, fx, fy}) so it survives re-renders; implemented as a
  `viewBox` swap in `drawProfile` — `toVb()` maps pointer coords through the
  current viewBox; clicks after a >8px drag are suppressed so pans don't trigger
  rod highlights.
- **Service worker (v6)** = **network-first** for app shell/libs + **cache-first**
  for map tiles. `updatefound → reload once`. **Self-heal:** `activate` refills
  the precache in *every* context (an installed app has its own cache partition —
  this is what makes offline launches work after one online visit). Navigation
  misses fall back to cached `index.html`, then to a friendly "needs one online
  visit" page. App toasts on `online`/`offline` events. Bump `CACHE` on changes.
- **PWA install** = manifest has `id` + standalone + PNG 192/512 (any) + 512
  maskable + SVG any (Chromium install banner via `beforeinstallprompt`);
  iPhone/iPad use the PNG `apple-touch-icon` (180, full-bleed — iOS ignores SVG
  icons) + `apple-mobile-web-app-capable` meta (Share → Add to Home Screen);
  macOS Safari docks via the manifest. Chromium can stay quiet about
  `beforeinstallprompt` until engaged / a second visit, so the **Settings install
  button is 3-state** (`HB.installState`): `prompt` → native `prompt()`;
  `installed` (display-mode standalone) → toast; `manual` → help modal with
  per-platform steps + **Refresh & re-check** (forces `reg.update()` + reload).
  Init also nudges `getRegistration().update()` on every load. Icons come from
  `tools/make-icons.js` (zero-dep rasteriser — edit the brand geometry there and
  re-run, don't hand-edit PNGs).
- **Theme** = light / dark / auto. `HB.theme` in `app.js`: `resolved()` honours
  `settings.theme` (null = OS `prefers-color-scheme`), `apply()` sets
  `data-theme` on `<html>` + updates the header toggle icon + `theme-color` meta.
  Header ☾/☀ button toggles; Settings has an Auto/Light/Dark select. All colours
  are CSS vars under `:root` / `[data-theme="dark"]` (plus a `--field` var for
  inputs/buttons — don't hardcode `#fff` in components). **The whole dark block
  is wrapped in `@media screen`** so print/PDF is always light without any JS
  theme swap (printBore used to flip + restore the attribute; that stranded the
  app in day mode whenever `afterprint` didn't fire).
- **Grid/flex children** that can contain a wide table need `min-width: 0`
  (grid items default to content min-width and stretch the page otherwise).

---

## Bugs already fixed (don't re-introduce)

1. **"Blank on refresh"** — was the SW serving stale assets + Leaflet rendering into
   a 0-size container. Fixed by: SW cache version bumps + **network-first**, a
   **route try/catch** (error card instead of blank), and **`map.invalidateSize()`**
   after the map builds.
2. **Map tab error** — `.bringToBack()` on the bore-path halo polyline threw in
   Leaflet (`_bringToBack` → `parentNode` of undefined). Fixed by drawing the halo
   **first** (naturally behind) and dropping `bringToBack`; the whole overlay build
   is now wrapped in a try/catch that toasts instead of blanking.
3. **Listener accumulation** — `renderTab` recreates `#tab-body` every time so
   delegated `HB.on` listeners never pile up. Re-render a tab via `renderTab(b,tab)`,
   not by calling the render fn directly with the old `#tab-body`.
4. **Dashboard listener accumulation + stuck delete modal** — `renderDashboard`
   re-binds `HB.on(view, ...)` every render but `#view` persists, so clicks fired
   N times (N = render count) → N stacked `HB.ask` modals, and `closeModal`
   (`HB.$('#modal-root')`) closed the *oldest* one, leaving the visible modal
   stuck until ✕. Fixed with a one-time `view._hbWired` guard + `HB._modalEl`
   tracking the live modal. Watch for the same pattern on any element that
   outlives a render.
5. **Page stretched wider than the device ("had to zoom out to fit")** — grid
   items default to `min-width: auto` (= content min-width), so the wide
   `.rod-table` (min-width 640px) inside a `.tab-grid`/`.log-layout` panel
   stretched the whole page past the phone width. Fixed with
   `.tab-grid > *, .log-layout > * { min-width: 0 }` + fluid schedule table.
6. **Single-file build silently corrupting code** — `String.replace(regexp, str)`
   interprets `$&`, `$'`, `` $` ``, `$$` in the replacement; app.js's `HB.$$`
   became `HB.$` (second definition overwrote the first) and the built file
   half-booted. Fixed: all replacements in `tools/make-single.js` use
   *function* replacements. The smoke test now boots the built file, so a
   regression can't hide again.
7. **Installed app dead offline** — an installed PWA has its own cache partition;
   the old SW tolerated precache failures, so an offline-first launch could find
   an empty cache. Fixed by the v6 self-heal (activate refills) + offline floor
   page. Remember: offline = SW cache; a fresh device needs ONE online visit.
8. **Cert name-mismatch / not-secure saga** — three stacked causes: stale SANs
   (selfsigned `altNames` placement), a cert whose IP list went stale when the
   LAN changed (now auto-regenerates via `.cert/ips.json`), and a leaf acting as
   its own anchor (now a real CA→leaf chain). See "Run & test" gotchas.
9. **Design curve flattened symmetric bores (round 9)** — the old Hermite's
   `3×|d1−d0|` tangent clamp collapsed to ~nothing when entry and exit depths
   were equal, so a ±10° flat-in/flat-out bore drew nearly level (4.25 ft max
   instead of ~7.7 ft). Fixed by the TAT rebuild. **Lesson: probe the curve
   between knots, not just at entry/exit/knots** — the pre-existing knot-based
   guards all passed while the curve was wrong.
10. **Knot-secant units (round 9)** — dividing Δdepth by the horizontal
   FRACTION (Δt) instead of Δt×L made interior knot grades ~100× too steep;
   the curve still passed exactly through its knots, so only a between-knots
   depth probe caught it.
11. **Entry-pit drawn wrong (round 11, twice)** — first the void was drawn
    FORWARD of the bit (entry marker at the pit's left edge), then the fix
    still kept a full-width ground line LIDDING the excavation. Truth: rig +
    string sit in air over the excavation, so with a pit the surface is one
    `path.ground` cut — rig lip → floor → soil face at the bit → level ground;
    `.pit` is a fill-only tint (no stroke, no cosmetic width). Don't re-add a
    lid line or a stroked pit box.
12. **Station/arc sampling mixup (round 11c)** — `plannedProfile` drew depth
    `f(t)` at along-hole station `sl+t·total`, pairing arc stations with
    horizontal fractions; the curve drifted off the prelim rings (and looked
    "not clean") exactly where grades steepen. Stations must map through
    `stationToT` like `plannedDepthAtStation` does — smoke-enforced.

---

## Testing

`test/smoke.js` (66 checks) boots the real app in **jsdom** with **real Leaflet**
(vendored) — it forces `L.Browser.svg = true` because jsdom lacks SVG/Canvas, so
the vector renderer actually runs and map errors surface. Tesseract + geolocation
+ canvas are stubbed (note: the geolocation stub must provide `coords.longitude`,
not `lng`; jsdom has **no `fetch`** — app code guards `window.fetch`). It seeds
demo data, renders **every tab**, asserts the maths (per-rod %, utility crossing,
rod bend, rod navigation, PDF report + site map, rod schedule + prelim rings,
utility GPS auto-station, delete-bore modal, OCR, CSV, inches), checks the PWA
manifest/icons, and **boots `hddbore-standalone.html` in a second JSDOM**
(`runScripts:'dangerously'`). A VirtualConsole filters jsdom's "Not implemented:
navigation / window.print" warnings (harmless). **Run `npm test` after any
change** — it's the safety net.

> jsdom gotcha: the deferred `init()`→`route()` fires on `DOMContentLoaded` *after*
> synchronous script eval, so in ad-hoc node scripts `setTimeout(...,60)` before
> driving the app (the committed test already handles this via its async runner).
> Modal tests: `closeModal` removes the node after a 180ms fade — wait ~250ms
> before counting `#modal-root`.

---

## Tooling gotchas (for the assistant)

- The `edit` tool **intermittently fails on large multi-edit payloads** — keep
  edits to 1–2 per call or fire single-edit calls in parallel. Single edits are
  reliable.
- `/tmp/...` paths differ between the bash shell and node on Windows — write
  temp files inside the project dir if node needs to read them.
- Windows git-bash: `taskkill //PID <n> //F` (double slashes). The dev server
  survives turns only if launched detached (`nohup … &`); after editing
  `server.js`/`sw.js`, kill the old listener on :8443 and relaunch.
- `make-single.js` replacements must be functions (`$` patterns) — see bug #6.
- Cert inspection one-liner:
  `node -e "console.log(new (require('crypto').X509Certificate)(require('fs').readFileSync('ca.crt','utf8')).subjectAltName)"`.

---

## Ideas / next steps (not started)

- **#1 / #2 from "Where we left off"** — standalone hand-out polish + GitHub Pages.
- Triage real-world field-test feedback. **First locator photos received**
  (DCI Echo 505X — parser modelled on them round 13); next: more real shots
  to fine-tune rod-log OCR, and GPS accuracy on site vs `geoBest` sampling.
- PDF: company/logo header + signature line.
- Reaming stages tied to specific rods ("rod 18 = where pre-ream 2 finished").
- Mud entries surfaced on the profile/map, or a per-rod "losses" flag inline.
- Snap a utility's GPS to the nearest rod station (round the measured station).
- Multi-bore dashboard analytics (totals by site/customer), or shareable read-only link.
- PWA screenshots for the richer Android/desktop install UI (optional).

---

## Backup

- **⚠️ 2026-12-16 history rewrite:** `.cert/` (LOCAL CA PRIVATE KEY — was
  tracked since early commits) was scrubbed from ALL history with
  `git filter-branch` before any remote push; branch renamed `master` →
  `main`; `.cert/` is now gitignored (files stay on disk — the dev server
  works unchanged). OLD COMMIT HASHES BELOW ARE DEAD — the same commits now
  carry new hashes (`git log` is the truth). Full pre-rewrite history is
  archived at `backups/hddbore-history-full.bundle` (restore: `git clone`
  from the bundle).
- **Git remote (GitHub)** — see "Agreed pending work #2": repo `main` pushed
  over an SSH deploy key (`~/.ssh/hddbore_github`, config entry written);
  Pages = Settings → Pages → Deploy from branch → `main` / root.
- **Git repo** in this folder — history: `cb7d2cd` (initial app) → `9b93965`
  (PDF map, schedule, theme, PWA/install/cert, standalone build) → `7f323ea`
  (round-7 close-out) → `24a005a` (round-8 entry-geometry model) → `2ab13ce`
  (round-9 curve rebuild: TAT + 8° pit minimum) → `03f2969` (round-10 rig-datum
  stations) → `607e6fe` (round-11 pit side + setback lever) → `b77783f`
  (round-11c pit cut-out + arc sampling + smooth actual path) → `fd21d1b`
  (round-11d smart entry rec + target depth pair) → `1d1973c` (round-11e
  steering at the pit wall; HANDOFF close-outs on top) → `b304dea` (round-12
  wizard run fix + clearance windows + dropdown add-forms) → `2d86da7` (round-13 Crossings tab + dropdown-ised plan/GPS panels + geoBest GPS +
  strict Echo-style OCR) → `1eba875` (all dropdowns closed by default —
  standing user rule, no auto-open even on empty data).
- **Portable snapshot:** `backups/hddbore-<date>.tar.gz` (everything except
  `node_modules`, `.git` and `.cert` — the cert dir holds the local CA key).
  Restore with `tar xzf backups/hddbore-<date>.tar.gz`. Latest:
  `hddbore-2026-12-16.tar.gz`.
- `node_modules` is dev-only (jsdom, selfsigned, node-forge) — recreate with `npm install`.

---

## Standing instructions from the user (every session)

1. **Read this HANDOFF first** if it isn't already loaded.
2. **Load/serve the app**: check `:8443` is listening (`netstat -ano | grep :8443
   | grep LISTEN`); if not, relaunch detached (`nohup npm start > server.log 2>&1 &`)
   and give the user the printed URL(s).
3. **Update this HANDOFF every time** before finishing: state/build-stamp/SW
   version, what changed, decisions + retracted experiments, smoke count.
4. **Push to git automatically** — `git push origin main` after every
   working commit and always as the LAST step of close-out (remote:
   `git@github.com:dma1384/hddbore.git`, SSH key already installed on this
   machine — never ask the user to push manually).