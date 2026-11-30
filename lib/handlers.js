/*
 * API handlers shared by the Docker server (server.js) and Vercel functions (api/*.js).
 * Every key is optional: without keys the app runs fully in the browser
 * (Web Speech recognition + offline Hinglish parser + browser voice).
 */
'use strict';

const GEMINI_MODEL = () => process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const ELEVEN_MODEL = () => process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2';
const ELEVEN_VOICE = () => process.env.ELEVENLABS_VOICE_ID || 'EXAVITQu4vr4xnSDxMaL';

const hits = new Map(); // tiny per-IP rate limit so a public demo can't burn paid credits
function limited(req, max = 40) {
  const ip = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'x').toString().split(',')[0].trim();
  const now = Date.now();
  const rec = hits.get(ip) || { n: 0, t: now };
  if (now - rec.t > 60000) { rec.n = 0; rec.t = now; }
  rec.n++;
  hits.set(ip, rec);
  if (hits.size > 5000) hits.clear();
  return rec.n > max;
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

async function readJson(req, limit = 2_000_000) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

// GET /api/config -> which optional engines are switched on (never returns the keys)
async function config(req, res) {
  send(res, 200, {
    gemini: !!process.env.GEMINI_API_KEY,
    elevenlabs: !!process.env.ELEVENLABS_API_KEY,
    geminiModel: process.env.GEMINI_API_KEY ? GEMINI_MODEL() : null,
  });
}

const SYSTEM = `You are the ears of "Chotu", a voice assistant for an Indian kirana (grocery) shop.
The shop owner speaks Hinglish (Hindi + English mixed), sometimes in Devanagari, often in a noisy shop.
Convert ONE spoken command into JSON. Never invent data: if a name, number or item is unclear, set "unclear": true.
Intents:
- "udhaar": goods/money given on credit to a customer ("Ramesh ko 500 udhaar", "Priya ko 2 kilo cheeni likh do")
- "payment": customer paid back ("Sharma ji ne 200 de diye", "Imran se 500 mile", "jama kiye")
- "sale": cash sale, no credit ("2 kilo cheeni becha", "Ramesh ko nakad 100 ka tel")
- "stock_add": new stock arrived ("50 kilo aata aaya")
- "stock_query": asking what stock is left ("kitna stock bacha hai", "cheeni kitni bachi")
- "balance": asking one customer's balance ("Ramesh ka kitna udhaar hai")
- "summary": day summary ("aaj ka hisaab")
- "overdue": who owes / reminders ("kiska udhaar baaki hai")
Rules: amounts in rupees as numbers ("paanch sau" = 500, "dedh sau" = 150, "five hundred" = 500).
items[].key MUST be one of the given stock keys; qty in the item's unit (500 gram = 0.5 kilo).
customer: use the exact known customer name if it matches (fuzzy, accents, "ji"), else the new name in Title Case.
Return only JSON: {"heard": string (romanised Hinglish transcript), "intent": string|null, "customer": string|null,
"isNew": boolean, "amount": number|null, "items": [{"key": string, "qty": number}], "confidence": number 0..1, "unclear": boolean}`;

async function callGemini(parts) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL())}:generateContent`;
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json' },
    }),
  });
  if (!r.ok) throw new Error(`gemini ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const data = await r.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '{}';
  return JSON.parse(text.replace(/^```json|```$/g, '').trim());
}

// POST /api/understand {text?, audio?:{mime,data(base64)}, customers:[names], stock:[{key,name,unit}]}
async function understand(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  if (!process.env.GEMINI_API_KEY) return send(res, 503, { error: 'key not set', detail: 'GEMINI_API_KEY is not set; using offline parser.' });
  if (limited(req)) return send(res, 429, { error: 'slow down' });
  try {
    const body = await readJson(req, 3_000_000);
    const customers = (body.customers || []).slice(0, 200).map(String);
    const stock = (body.stock || []).slice(0, 100).map((s) => `${s.key} (${s.name}, per ${s.unit})`);
    const parts = [{ text: `Known customers: ${customers.join(', ') || 'none'}\nStock keys: ${stock.join('; ')}` }];
    if (body.audio && body.audio.data) {
      if (body.audio.data.length > 2_500_000) return send(res, 413, { error: 'audio too long' });
      parts.push({ text: 'The command is in this audio clip. Ignore background chatter, fans and traffic; only the main speaker matters.' });
      parts.push({ inline_data: { mime_type: String(body.audio.mime || 'audio/webm').split(';')[0], data: body.audio.data } });
      if (body.text) parts.push({ text: `Browser speech-to-text guessed: "${String(body.text).slice(0, 300)}" (may be wrong).` });
    } else if (body.text) {
      parts.push({ text: `Command: "${String(body.text).slice(0, 300)}"` });
    } else return send(res, 400, { error: 'text or audio required' });
    const out = await callGemini(parts);
    send(res, 200, { ok: true, engine: 'gemini', result: out });
  } catch (e) {
    send(res, 502, { error: 'gemini failed', detail: String(e.message || e).slice(0, 300) });
  }
}

const ttsCache = new Map();
// POST /api/tts {text} -> audio/mpeg (ElevenLabs). 503 "key not set" -> browser voice is used instead.
async function tts(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  if (!process.env.ELEVENLABS_API_KEY) return send(res, 503, { error: 'key not set', detail: 'ELEVENLABS_API_KEY is not set; using browser voice.' });
  if (limited(req, 60)) return send(res, 429, { error: 'slow down' });
  try {
    const { text } = await readJson(req, 10_000);
    const clean = String(text || '').slice(0, 400).trim();
    if (!clean) return send(res, 400, { error: 'text required' });
    let buf = ttsCache.get(clean);
    if (!buf) {
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${ELEVEN_VOICE()}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'xi-api-key': process.env.ELEVENLABS_API_KEY, Accept: 'audio/mpeg' },
        body: JSON.stringify({ text: clean, model_id: ELEVEN_MODEL(), voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.2, use_speaker_boost: true } }),
      });
      if (!r.ok) throw new Error(`elevenlabs ${r.status}: ${(await r.text()).slice(0, 300)}`);
      buf = Buffer.from(await r.arrayBuffer());
      ttsCache.set(clean, buf);
      if (ttsCache.size > 300) ttsCache.delete(ttsCache.keys().next().value);
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(buf);
  } catch (e) {
    send(res, 502, { error: 'tts failed', detail: String(e.message || e).slice(0, 300) });
  }
}

module.exports = { config, understand, tts, send };
