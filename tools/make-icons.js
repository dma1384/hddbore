/* ============================================================
   HDD Bore — zero-dependency PNG icon generator.
   Rasterises the brand mark (icon.svg) at the sizes each PWA
   platform needs:
     icons/icon-192.png            (any — Android/desktop install)
     icons/icon-512.png            (any — splash / install UI)
     icons/icon-maskable-512.png   (maskable — adaptive icons)
     icons/apple-touch-icon.png    (180 — iPhone/iPad home screen)
   Run: node tools/make-icons.js
   ============================================================ */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, '..', 'icons');
fs.mkdirSync(OUT, { recursive: true });

/* ---- brand geometry in a 64x64 design space (from icon.svg) ---- */
const BG = [15, 42, 67];        // #0f2a43
const ORANGE = [242, 163, 60];  // #f2a33c
const GREEN = [39, 174, 96];    // #27ae60
const BLUE = [47, 128, 237];    // #2f80ed
// path M6 42 Q22 16 32 30 T58 22 — T reflects the previous control point
const B1 = [[6, 42], [22, 16], [32, 30]];
const B2 = [[32, 30], [42, 44], [58, 22]];
const STROKE_W = 6;

function bezPoints(b, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([
      u * u * b[0][0] + 2 * u * t * b[1][0] + t * t * b[2][0],
      u * u * b[0][1] + 2 * u * t * b[1][1] + t * t * b[2][1]
    ]);
  }
  return pts;
}
const CURVE = bezPoints(B1, 48).concat(bezPoints(B2, 48).slice(1));

function dSeg(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  let t = L ? ((px - a[0]) * dx + (py - a[1]) * dy) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = a[0] + t * dx - px, cy = a[1] + t * dy - py;
  return Math.sqrt(cx * cx + cy * cy);
}
function dCurve(px, py) {
  let m = Infinity;
  for (let i = 1; i < CURVE.length; i++) {
    const d = dSeg(px, py, CURVE[i - 1], CURVE[i]);
    if (d < m) m = d;
  }
  return m;
}
function sdRoundRect(px, py, r) {
  const qx = Math.abs(px - 32) - (32 - r);
  const qy = Math.abs(py - 32) - (32 - r);
  const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
  return Math.min(Math.max(qx, qy), 0) + Math.sqrt(ax * ax + ay * ay) - r;
}
function dCircle(px, py, c, r) {
  const dx = px - c[0], dy = py - c[1];
  return Math.sqrt(dx * dx + dy * dy) - r;
}

/* opts: { fullBleed, contentScale } */
function colorAt(px, py, opts) {
  // background layer
  if (opts.fullBleed) {
    if (px < 0 || px > 64 || py < 0 || py > 64) return null;
  } else if (sdRoundRect(px, py, 14) > 0) {
    return null;
  }

  // content (curve + dots), scaled into the safe zone when requested
  const s = opts.contentScale;
  const cx = 32 + (px - 32) / s, cy = 32 + (py - 32) / s;
  const w = (STROKE_W / 2) * s;
  if (dCurve(cx, cy) <= w) return ORANGE;
  if (dCircle(cx, cy, [58, 22], 6 * s) <= 0) return GREEN;
  if (dCircle(cx, cy, [6, 42], 5 * s) <= 0) return BLUE;
  return BG;
}

function render(size, opts) {
  const ss = size >= 512 ? 2 : 3;              // supersample grid
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let R = 0, G = 0, B = 0, A = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const px = ((x + (sx + 0.5) / ss) * 64) / size;
          const py = ((y + (sy + 0.5) / ss) * 64) / size;
          const c = colorAt(px, py, opts);
          if (c) { R += c[0]; G += c[1]; B += c[2]; A++; }
        }
      }
      if (!A) continue;                        // fully transparent pixel
      const n = ss * ss;
      const i = (y * size + x) * 4;
      rgba[i] = Math.round(R / A);
      rgba[i + 1] = Math.round(G / A);
      rgba[i + 2] = Math.round(B / A);
      rgba[i + 3] = Math.round((255 * A) / n);
    }
  }
  return rgba;
}

/* ---- minimal PNG encoder (RGBA8, zlib) ---- */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // colour type RGBA
  // raw scanlines with filter byte 0
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const JOBS = [
  ['icon-192.png', 192, { fullBleed: false, contentScale: 1 }],
  ['icon-512.png', 512, { fullBleed: false, contentScale: 1 }],
  ['icon-maskable-512.png', 512, { fullBleed: true, contentScale: 0.75 }],
  ['apple-touch-icon.png', 180, { fullBleed: true, contentScale: 0.8 }]
];
JOBS.forEach(([file, size, opts]) => {
  const t0 = Date.now();
  const png = encodePNG(size, render(size, opts));
  fs.writeFileSync(path.join(OUT, file), png);
  console.log('wrote icons/' + file + ' (' + png.length + ' bytes, ' + (Date.now() - t0) + 'ms)');
});