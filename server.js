/* Zero-dependency Node server: serves public/ and the optional /api routes. Used by Docker and `npm start`. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

// load .env if present (optional — the app starts fine without it)
try {
  fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]] && m[2] !== '') process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
} catch (_) { /* no .env, fine */ }

const { config, understand, tts, send } = require('./lib/handlers');
const PUBLIC = path.join(__dirname, 'public');
const PORT = parseInt(process.env.PORT || '3000', 10);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg' };
const ROUTES = { '/api/config': config, '/api/understand': understand, '/api/tts': tts, '/api/health': (q, r) => send(r, 200, { ok: true }) };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const route = ROUTES[url.pathname];
  if (route) {
    try { await route(req, res); } catch (e) { send(res, 500, { error: String(e.message || e) }); }
    return;
  }
  let file = path.normalize(path.join(PUBLIC, decodeURIComponent(url.pathname)));
  if (!file.startsWith(PUBLIC)) { res.statusCode = 403; return res.end('forbidden'); }
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) file = path.join(file, 'index.html');
    else if (err) file = path.join(PUBLIC, 'index.html'); // single-page app fallback
    fs.readFile(file, (e2, data) => {
      if (e2) { res.statusCode = 404; return res.end('not found'); }
      res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
      res.end(data);
    });
  });
}).listen(PORT, () => {
  console.log(`Chotu is running on http://localhost:${PORT}`);
  console.log(`  Gemini: ${process.env.GEMINI_API_KEY ? 'on' : 'key not set (offline parser)'}   ElevenLabs: ${process.env.ELEVENLABS_API_KEY ? 'on' : 'key not set (browser voice)'}`);
});
