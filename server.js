/* Static server for local development.
   Serves over HTTPS by default so the CAMERA and GPS work on phones —
   both need a "secure context" (https or localhost). Over plain http on a
   LAN IP, Chrome blocks them silently.

   Usage:  node server.js [port] [http|https]
           node server.js            → https on 8443  (camera + GPS work)
           node server.js 8080 http  → http  on 8080  (no camera/GPS)        */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');

let selfsigned = null;
try { selfsigned = require('selfsigned'); } catch (e) { /* falls back to http */ }

const ROOT = __dirname;
const MODE = (process.argv[3] === 'http') ? 'http' : 'https';
const PORT = Number(process.argv[2]) || (MODE === 'http' ? 8080 : 8443);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function handle(req, res) {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  const file = path.join(ROOT, urlPath);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('Forbidden'); }

  fs.readFile(file, (err, data) => {
    if (err) {
      fs.readFile(path.join(ROOT, 'index.html'), (e2, d2) => {
        if (e2) { res.writeHead(404); return res.end('Not found'); }
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        res.end(d2);
      });
      return;
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  Object.keys(ifaces).forEach((k) => (ifaces[k] || []).forEach((i) => {
    if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  }));
  return out;
}

function banner(scheme) {
  console.log(`\n  HDD Bore  (${scheme})`);
  console.log(`  local   →  ${scheme}://localhost:${PORT}`);
  lanAddresses().forEach((ip) => {
    console.log(`  phone   →  ${scheme}://${ip}:${PORT}` + (scheme === 'https' ? '   \u2190 open this on your device' : ''));
  });
  if (scheme === 'https') {
    console.log('\n  Accept the certificate warning once (Advanced \u2192 Continue),');
    console.log('  then camera + GPS permissions will be offered.\n');
  } else {
    console.log('\n  (http has no camera/GPS on phones — use https for those)\n');
  }
}

function startHttp() {
  http.createServer(handle).listen(PORT, () => banner('http'));
}

function startHttps() {
  if (!selfsigned) {
    console.log('  "selfsigned" not installed — running http instead. (npm install)');
    return startHttp();
  }
  const certDir = path.join(ROOT, '.cert');
  const certFile = path.join(certDir, 'cert.pem');
  const keyFile = path.join(certDir, 'key.pem');
  let opts;
  if (fs.existsSync(certFile) && fs.existsSync(keyFile)) {
    opts = { cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) };
  } else {
    const altNames = [{ type: 2, value: 'localhost' }, { type: 7, value: '127.0.0.1' }];
    lanAddresses().forEach((ip) => altNames.push({ type: 7, value: ip }));
    const p = selfsigned.generate([{ name: 'commonName', value: 'HDD Bore' }], {
      days: 3650, keySize: 2048, altNames
    });
    fs.mkdirSync(certDir, { recursive: true });
    fs.writeFileSync(certFile, p.cert);
    fs.writeFileSync(keyFile, p.private);
    console.log('  generated self-signed certificate (.cert/)');
    opts = { cert: p.cert, key: p.private };
  }
  https.createServer(opts, handle).listen(PORT, () => banner('https'));
}

MODE === 'http' ? startHttp() : startHttps();