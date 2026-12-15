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
  '.woff2': 'font/woff2',
  '.crt': 'application/x-x509-ca-cert'
};

function handle(req, res) {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';

  // one-tap iOS CA profile (a bare .crt tap doesn't always raise the
  // "Profile Downloaded" sheet on iPhone — a .mobileconfig always does)
  if (urlPath === '/trust.mobileconfig') {
    const body = trustProfile();
    if (body) {
      res.writeHead(200, { 'Content-Type': 'application/x-mobileconfig; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(body);
    }
  }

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

// Cached .mobileconfig that installs the local CA on iOS in one tap.
let _trustProfile = null;
function trustProfile() {
  if (_trustProfile !== null) return _trustProfile;
  try {
    const crypto = require('crypto');
    const der = new crypto.X509Certificate(fs.readFileSync(path.join(ROOT, 'ca.crt'), 'utf8')).raw.toString('base64');
    const uuid = () => crypto.randomUUID().toUpperCase();
    _trustProfile =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
      '<plist version="1.0">\n<dict>\n' +
        '<key>PayloadContent</key>\n<array>\n<dict>\n' +
          '<key>PayloadType</key><string>com.apple.security.root</string>\n' +
          '<key>PayloadVersion</key><integer>1</integer>\n' +
          '<key>PayloadIdentifier</key><string>dev.hddbore.ca</string>\n' +
          '<key>PayloadUUID</key><string>' + uuid() + '</string>\n' +
          '<key>PayloadDisplayName</key><string>HDD Bore Local CA</string>\n' +
          '<key>PayloadContent</key>\n<data>' + der + '</data>\n' +
        '</dict>\n</array>\n' +
        '<key>PayloadType</key><string>Configuration</string>\n' +
        '<key>PayloadVersion</key><integer>1</integer>\n' +
        '<key>PayloadIdentifier</key><string>dev.hddbore.ca.profile</string>\n' +
        '<key>PayloadUUID</key><string>' + uuid() + '</string>\n' +
        '<key>PayloadDisplayName</key><string>HDD Bore — trust local CA</string>\n' +
        '<key>PayloadRemovalDisallowed</key><false/>\n' +
      '</dict>\n</plist>\n';
  } catch (e) { _trustProfile = false; }
  return _trustProfile || null;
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
  const forge = require('node-forge');
  const certDir = path.join(ROOT, '.cert');
  const caFile = path.join(certDir, 'ca.pem');
  const caKeyFile = path.join(certDir, 'ca.key');
  const certFile = path.join(certDir, 'cert.pem');
  const keyFile = path.join(certDir, 'key.pem');
  const ipsFile = path.join(certDir, 'ips.json');

  // A small local CA, generated once and kept. The device trusts the CA a
  // single time; server certs (regenerated when the LAN changes) are LEAF
  // certs signed by it, so re-trusting is never needed again — and Android/
  // iOS get a real chain instead of a leaf acting as its own anchor.
  let caPem, caKeyPem, caCert;
  if (fs.existsSync(caFile) && fs.existsSync(caKeyFile)) {
    caPem = fs.readFileSync(caFile, 'utf8');
    caKeyPem = fs.readFileSync(caKeyFile, 'utf8');
    caCert = forge.pki.certificateFromPem(caPem);
  } else {
    const keys = forge.pki.rsa.generateKeyPair(2048);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = 'CA' + Date.now().toString(16);
    cert.validity.notBefore = new Date(Date.now() - 86400000);
    cert.validity.notAfter = new Date(Date.now() + 3650 * 86400000);
    const subject = [{ name: 'commonName', value: 'HDD Bore Local CA' }];
    cert.setSubject(subject);
    cert.setIssuer(subject);
    cert.setExtensions([
      { name: 'basicConstraints', cA: true },
      { name: 'keyUsage', keyCertSign: true, cRLSign: true },
      { name: 'subjectKeyIdentifier' }
    ]);
    cert.sign(keys.privateKey, forge.md.sha256.create());
    caCert = cert;
    caPem = forge.pki.certificateToPem(cert);
    caKeyPem = forge.pki.privateKeyToPem(keys.privateKey);
    fs.mkdirSync(certDir, { recursive: true });
    fs.writeFileSync(caFile, caPem);
    fs.writeFileSync(caKeyFile, caKeyPem);
    console.log('  generated local CA (.cert/ca.pem)');
  }

  // leaf server cert — regenerated whenever the LAN addresses change
  const ips = lanAddresses();
  const want = JSON.stringify({
    ips: ips.slice().sort(),
    caFp: require('crypto').createHash('sha256').update(caPem).digest('hex').slice(0, 16)
  });
  let have = null;
  try { have = fs.readFileSync(ipsFile, 'utf8'); } catch (e) { /* first run */ }
  if (fs.existsSync(certFile) && fs.existsSync(keyFile) && have === want) {
    console.log('  cert matches current LAN addresses — reusing .cert/');
  } else {
    const keys = forge.pki.rsa.generateKeyPair(2048);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = 'LV' + Date.now().toString(16);
    cert.validity.notBefore = new Date(Date.now() - 86400000);
    cert.validity.notAfter = new Date(Date.now() + 3650 * 86400000);
    cert.setSubject([{ name: 'commonName', value: 'HDD Bore' }]);
    cert.setIssuer(caCert.subject.attributes);
    const altNames = [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }];
    ips.forEach((ip) => altNames.push({ type: 7, ip: ip }));
    cert.setExtensions([
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames },
      { name: 'subjectKeyIdentifier' },
      { name: 'authorityKeyIdentifier' }
    ]);
    cert.sign(forge.pki.privateKeyFromPem(caKeyPem), forge.md.sha256.create());
    fs.mkdirSync(certDir, { recursive: true });
    fs.writeFileSync(certFile, forge.pki.certificateToPem(cert));
    fs.writeFileSync(keyFile, forge.pki.privateKeyToPem(keys.privateKey));
    fs.writeFileSync(ipsFile, want);
    fs.copyFileSync(caFile, path.join(ROOT, 'ca.crt'));   // downloadable trust copy = the CA
    console.log('  signed leaf cert for: ' + ['localhost'].concat(ips).join(', '));
  }

  const opts = {
    // leaf + CA concatenated in ONE cert string: node keys off the first PEM
    // and sends both, so clients receive the full chain. (An array works too
    // but node pairs the key with its LAST entry — confusing.)
    cert: fs.readFileSync(certFile, 'utf8') + caPem,
    key: fs.readFileSync(keyFile, 'utf8')
  };
  https.createServer(opts, handle).listen(PORT, () => banner('https'));
}

MODE === 'http' ? startHttp() : startHttps();