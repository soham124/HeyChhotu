/*
 * Bring-your-own-key engines, called straight from the browser (keys never leave the device except to the provider):
 *  - ElevenLabs: Scribe speech-to-text (input) + multilingual TTS (output)
 *  - Gemini: understands the Hinglish command and returns structured JSON
 *  - Supabase: cloud copy of the khata (RPC functions in supabase/schema.sql)
 * Best models are picked automatically from the account's own model list.
 */
(function () {
  'use strict';
  const STORE = 'chotu.keys';
  let k = {};
  try { k = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (_) { k = {}; }
  const persist = () => { try { localStorage.setItem(STORE, JSON.stringify(k)); } catch (_) {} };

  const has = (what) => ({ gemini: !!k.gemini, eleven: !!k.eleven, supabase: !!(k.sbUrl && k.sbKey) })[what];

  // ---------- Gemini ----------
  const GBASE = 'https://generativelanguage.googleapis.com/v1beta';
  async function pickGemini() {
    const r = await fetch(`${GBASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': k.gemini } });
    if (!r.ok) throw new Error(`Gemini key rejected (${r.status})`);
    const { models = [] } = await r.json();
    const ok = models.filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => m.name.replace('models/', ''))
      .filter((n) => /^gemini-\d/.test(n) && /flash/.test(n) && !/(lite|image|tts|live|audio|thinking|exp|embedding|8b)/.test(n));
    const score = (n) => {
      const v = parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]);
      return v * 10 - (/preview/.test(n) ? 1 : 0) - (/\d{3,}$/.test(n) ? 0.5 : 0);
    };
    ok.sort((a, b) => score(b) - score(a));
    k.geminiModel = ok[0] || 'gemini-2.5-flash';
    persist();
    return k.geminiModel;
  }

  const SYSTEM = `You are the ears of "Chotu", a voice assistant for an Indian kirana (grocery) shop.
The owner speaks Hinglish (Hindi + English mixed), maybe in Devanagari, often in a noisy shop.
Convert ONE spoken command into JSON. Never invent data: if a name, number or item is unclear, set "unclear": true.
Intents: "udhaar" (credit given: "Ramesh ko 500 udhaar"), "payment" (customer paid: "Sharma ji ne 200 de diye", "Imran se 500 mile"),
"sale" (cash sale: "2 kilo cheeni becha"), "stock_add" ("50 kilo aata aaya"), "stock_query" ("kitna stock bacha hai"),
"balance" ("Ramesh ka kitna udhaar hai"), "summary" ("aaj ka hisaab"), "overdue" ("kiska udhaar baaki hai").
Amounts are rupees as numbers ("paanch sau"=500, "dedh sau"=150, "five hundred"=500). items[].key MUST be one of the given stock keys;
qty in the item's unit (500 gram = 0.5 kilo). customer: the exact known name if it matches (fuzzy, accents, "ji"), else the new name in Title Case.
Return only JSON: {"heard": string (romanised Hinglish), "intent": string|null, "customer": string|null, "isNew": boolean,
"amount": number|null, "items": [{"key": string, "qty": number}], "confidence": number, "unclear": boolean}`;

  async function understand(text, audio, ctx) {
    if (!k.geminiModel) await pickGemini();
    const parts = [{ text: `Known customers: ${ctx.customers.join(', ')}\nStock keys: ${ctx.stock.map((s) => `${s.key} (${s.name}, per ${s.unit})`).join('; ')}` }];
    if (audio) {
      parts.push({ text: 'The command is in this audio clip. Ignore background chatter, fans and traffic.' });
      parts.push({ inline_data: { mime_type: audio.mime.split(';')[0], data: audio.data } });
    }
    if (text) parts.push({ text: `Speech-to-text heard: "${text.slice(0, 300)}"${audio ? ' (may be wrong)' : ''}` });
    const r = await fetch(`${GBASE}/models/${k.geminiModel}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': k.gemini },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: 'user', parts }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }),
    });
    if (!r.ok) throw new Error('gemini ' + r.status);
    const d = await r.json();
    const out = d?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '{}';
    return JSON.parse(out.replace(/^```json|```$/g, '').trim());
  }

  // ---------- ElevenLabs ----------
  const XBASE = 'https://api.elevenlabs.io';
  async function pickEleven() {
    const h = { 'xi-api-key': k.eleven };
    const mr = await fetch(`${XBASE}/v1/models`, { headers: h });
    if (!mr.ok) throw new Error(`ElevenLabs key rejected (${mr.status})`);
    const models = (await mr.json()).map((m) => m.model_id);
    // best Hindi/Hinglish quality first, then fast fallbacks
    k.elevenTts = ['eleven_multilingual_v2', 'eleven_v3', 'eleven_flash_v2_5', 'eleven_turbo_v2_5'].find((m) => models.includes(m)) || 'eleven_multilingual_v2';
    try {
      const vr = await fetch(`${XBASE}/v1/voices`, { headers: h });
      const voices = vr.ok ? (await vr.json()).voices || [] : [];
      const indian = (v) => /india|hindi/i.test(JSON.stringify(v.labels || {}) + ' ' + (v.name || '') + ' ' + JSON.stringify(v.verified_languages || []));
      const v = voices.find(indian) || voices.find((x) => x.category === 'premade' && /female/i.test(JSON.stringify(x.labels || {}))) || voices[0];
      if (v) { k.elevenVoice = v.voice_id; k.elevenVoiceName = v.name; }
    } catch (_) {}
    if (!k.elevenVoice) { k.elevenVoice = 'EXAVITQu4vr4xnSDxMaL'; k.elevenVoiceName = 'Sarah'; }
    k.elevenStt = k.elevenStt || 'scribe_v2';
    persist();
    return { tts: k.elevenTts, voice: k.elevenVoiceName, stt: k.elevenStt };
  }

  async function transcribe(blob) {
    if (!k.elevenTts) await pickEleven();
    const tryModel = async (model) => {
      const fd = new FormData();
      fd.append('file', blob, 'command.webm');
      fd.append('model_id', model);
      fd.append('tag_audio_events', 'false');
      const r = await fetch(`${XBASE}/v1/speech-to-text`, { method: 'POST', headers: { 'xi-api-key': k.eleven }, body: fd });
      return r;
    };
    let r = await tryModel(k.elevenStt);
    if (!r.ok && r.status >= 400 && r.status < 500 && k.elevenStt !== 'scribe_v1') { k.elevenStt = 'scribe_v1'; persist(); r = await tryModel('scribe_v1'); }
    if (!r.ok) throw new Error('scribe ' + r.status);
    const j = await r.json();
    return { text: (j.text || '').trim(), confidence: j.language_probability ?? 0.9 };
  }

  const ttsCache = new Map();
  async function tts(text) {
    if (!k.elevenTts) await pickEleven();
    if (ttsCache.has(text)) return ttsCache.get(text);
    const r = await fetch(`${XBASE}/v1/text-to-speech/${k.elevenVoice}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': k.eleven, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: k.elevenTts, voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.2, use_speaker_boost: true } }),
    });
    if (!r.ok) throw new Error('tts ' + r.status);
    const url = URL.createObjectURL(await r.blob());
    ttsCache.set(text, url);
    return url;
  }

  // ---------- Supabase ----------
  function sbHeaders() {
    const h = { apikey: k.sbKey, 'Content-Type': 'application/json' };
    if (/^eyJ/.test(k.sbKey)) h.Authorization = `Bearer ${k.sbKey}`;
    return h;
  }
  const sbUrl = () => k.sbUrl.replace(/\/+$/, '');
  function shopId() {
    if (!k.shop) { k.shop = (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16))); persist(); }
    return k.shop;
  }
  async function cloudLoad() {
    const r = await fetch(`${sbUrl()}/rest/v1/rpc/chotu_get`, { method: 'POST', headers: sbHeaders(), body: JSON.stringify({ shop: shopId() }) });
    if (!r.ok) throw new Error('supabase ' + r.status + ' ' + (await r.text()).slice(0, 120));
    return r.json(); // data jsonb or null
  }
  async function cloudSave(data) {
    const r = await fetch(`${sbUrl()}/rest/v1/rpc/chotu_put`, { method: 'POST', headers: sbHeaders(), body: JSON.stringify({ shop: shopId(), payload: data }) });
    if (!r.ok) throw new Error('supabase ' + r.status);
    return true;
  }

  window.ChotuEngines = {
    has, get keys() { return { ...k }; },
    set(patch) { Object.assign(k, patch); Object.keys(k).forEach((x) => { if (k[x] === '') delete k[x]; }); persist(); },
    pickGemini, pickEleven, understand, transcribe, tts, cloudLoad, cloudSave, shopId,
  };
})();
