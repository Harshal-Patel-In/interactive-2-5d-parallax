import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_SAVED_RUNS = 50;
let runSeq = 0;

function makeRunId() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  runSeq = (runSeq + 1) % 10000;
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}_${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}_${p(d.getUTCMilliseconds(), 3)}_${runSeq}`;
}

function isLocalHostHeader(hostHeader) {
  if (!hostHeader || typeof hostHeader !== 'string') return false;
  const h = hostHeader.trim().toLowerCase();
  const hostOnly = h.startsWith('[') ? h.slice(0, h.indexOf(']') + 1) : h.split(':')[0];
  return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(hostOnly);
}

function isLocalOrigin(originHeader) {
  if (!originHeader || typeof originHeader !== 'string') return true;
  try {
    const u = new URL(originHeader);
    return (u.protocol === 'http:' || u.protocol === 'https:') && ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(u.hostname);
  } catch {
    return false;
  }
}

function tokensMatch(supplied, expected) {
  if (typeof supplied !== 'string' || !supplied) return false;
  const a = Buffer.from(supplied, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function assertNoSymlinkPath(rootDir, relTarget) {
  const root = path.resolve(rootDir);
  const abs = path.resolve(root, relTarget);
  const rel = path.relative(root, abs);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error('Target escapes project root');
  }
  let cur = root;
  for (const part of rel.split(path.sep).filter(Boolean)) {
    cur = path.join(cur, part);
    if (fs.existsSync(cur) && fs.lstatSync(cur).isSymbolicLink()) {
      throw new Error('Refusing symlink path');
    }
  }
  return abs;
}

function validateDevRequest(req, res, ipcToken) {
  if (!isLocalHostHeader(req.headers.host)) {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'Forbidden Host' }));
    return false;
  }
  const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'Forbidden cross-site request' }));
    return false;
  }
  if (req.headers.origin && !isLocalOrigin(req.headers.origin)) {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'Forbidden Origin' }));
    return false;
  }
  const ct = String(req.headers['content-type'] || '').toLowerCase();
  if (!ct.startsWith('application/json')) {
    res.statusCode = 415;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'Unsupported Media Type' }));
    return false;
  }
  if (!tokensMatch(req.headers['x-parallax-token'], ipcToken)) {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'Invalid or missing CSRF/IPC token' }));
    return false;
  }
  return true;
}

function readJsonBody(req, res, onParsed) {
  const declaredLen = parseInt(req.headers['content-length'] || '', 10);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_BODY_BYTES) {
    res.statusCode = 413;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'Payload Too Large' }));
    req.destroy();
    return;
  }
  let body = '';
  let bytes = 0;
  let aborted = false;
  req.on('error', () => {
    aborted = true;
    if (!res.writableEnded) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: false, error: 'Request stream error' }));
    }
  });
  req.on('data', (chunk) => {
    if (aborted) return;
    bytes += Buffer.byteLength(chunk);
    if (bytes > MAX_BODY_BYTES) {
      aborted = true;
      res.statusCode = 413;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: false, error: 'Payload Too Large' }));
      req.destroy();
      return;
    }
    body += chunk;
  });
  req.on('end', () => {
    if (aborted) return;
    try {
      const parsed = JSON.parse(body);
      onParsed(parsed);
    } catch {
      if (!res.writableEnded) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: false, error: 'Invalid JSON payload' }));
      }
    }
  });
}

function pruneOldRuns(runsRoot) {
  try {
    const dirs = fs.readdirSync(runsRoot).sort();
    while (dirs.length > MAX_SAVED_RUNS) {
      const oldest = dirs.shift();
      const target = path.join(runsRoot, oldest);
      if (!fs.lstatSync(target).isSymbolicLink()) {
        fs.rmSync(target, { recursive: true, force: true });
      }
    }
  } catch {
    // ignore cleanup failure
  }
}

/**
 * Vite Dev Server Middleware Plugin for Interactive 2.5D Parallax Studio
 * Persists live HUD telemetry to .parallax/session.json, .parallax/notes.json,
 * and timestamped .parallax/runs/<id>/ snapshots, and writes Clean Export (src/ParallaxBackground.jsx).
 */
export function viteParallaxPlugin() {
  const ipcToken = crypto.randomBytes(24).toString('hex');

  return {
    name: 'vite-plugin-parallax-studio',
    transformIndexHtml(html) {
      const metaTag = `<meta name="parallax-ipc-token" content="${ipcToken}" />\n`;
      const idx = html.toLowerCase().lastIndexOf('</head>');
      if (idx >= 0) return `${html.slice(0, idx)}${metaTag}${html.slice(idx)}`;
      return `${metaTag}${html}`;
    },
    configureServer(server) {
      server.middlewares.use('/api/parallax/save-telemetry', (req, res, next) => {
        if (req.method !== 'POST') return next();
        if (!validateDevRequest(req, res, ipcToken)) return;
        readJsonBody(req, res, (payload) => {
          try {
            if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
              throw new Error('Telemetry payload must be a JSON object');
            }
            const root = process.cwd();
            const parallaxDir = assertNoSymlinkPath(root, '.parallax');
            const runId = makeRunId();
            const runsRoot = assertNoSymlinkPath(root, path.join('.parallax', 'runs'));
            const runDir = assertNoSymlinkPath(root, path.join('.parallax', 'runs', runId));
            fs.mkdirSync(runDir, { recursive: true });

            const jsonStr = JSON.stringify(payload, null, 2);
            fs.writeFileSync(assertNoSymlinkPath(root, path.join('.parallax', 'session.json')), jsonStr, 'utf8');
            fs.writeFileSync(assertNoSymlinkPath(root, path.join('.parallax', 'latest.json')), jsonStr, 'utf8');
            fs.writeFileSync(assertNoSymlinkPath(root, path.join('.parallax', 'runs', runId, 'session.json')), jsonStr, 'utf8');

            if (Array.isArray(payload.notes)) {
              fs.writeFileSync(assertNoSymlinkPath(root, path.join('.parallax', 'notes.json')), JSON.stringify(payload.notes.slice(0, 200), null, 2), 'utf8');
            }
            pruneOldRuns(runsRoot);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, runId }));
          } catch {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'Failed to save telemetry' }));
          }
        });
      });

      server.middlewares.use('/api/parallax/finalize', (req, res, next) => {
        if (req.method !== 'POST') return next();
        if (!validateDevRequest(req, res, ipcToken)) return;
        readJsonBody(req, res, (payload) => {
          try {
            const code = payload?.code;
            if (typeof code !== 'string' || !code.trim() || !code.includes('export default')) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: 'Invalid export code' }));
              return;
            }
            const root = process.cwd();
            const outPath = assertNoSymlinkPath(root, path.join('src', 'ParallaxBackground.jsx'));
            fs.mkdirSync(path.dirname(outPath), { recursive: true });
            fs.writeFileSync(outPath, code, 'utf8');
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, file: 'src/ParallaxBackground.jsx' }));
          } catch {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'Failed to finalize export' }));
          }
        });
      });
    },
  };
}
