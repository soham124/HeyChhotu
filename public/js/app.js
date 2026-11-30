/* Chotu app: voice in -> understand -> confirm -> save -> speak back. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const { parse } = window.ChotuParser;
  const { seed, DAY } = window.ChotuSeed;
  const STORE = 'chotu.v1';
  const OVERDUE_DAYS = 15;
  const LOW_CONF = 0.45;
  const fmt = (n) => Math.round(n).toLocaleString('en-IN');
  const rs = (n) => `₹${fmt(n)}`;
  const qtyFmt = (q) => (Math.round(q * 100) / 100).toString();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------------- state ----------------
  let state;
  try { state = JSON.parse(localStorage.getItem(STORE)); } catch (_) { state = null; }
  if (!state || !state.customers || !state.stock) state = seed();
  const E = window.ChotuEngines;
  let syncTimer = null;
  function setSync(text, cls) { const s = $('sync'); s.hidden = !E.has('supabase'); s.className = 'engine ' + (cls || ''); $('syncText').textContent = text; }
  function cloudPush() {
    if (!E.has('supabase')) return;
    clearTimeout(syncTimer);
    setSync('Sync…');
    syncTimer = setTimeout(() => {
      state.savedAt = Date.now();
      E.cloudSave(state).then(() => setSync('Cloud mein saved', 'on')).catch(() => setSync('Cloud offline', 'err'));
    }, 800);
  }
  const save = () => { state.savedAt = Date.now(); try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (_) {} if (typeof updateSums === 'function') updateSums(); if ($('view-cust').classList.contains('active')) renderCust(); cloudPush(); };
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (_) {}
  let ctxEntry = null; // {customer, type:'diya'|'mila'} when speaking from a customer's ledger page
  let curCust = null;

  let cfg = { gemini: false, elevenlabs: false };
  let pending = null;   // action waiting for "Haan"
  let undoSnap = null;  // state before last saved action
  let undoTimer = null;

  const item = (k) => state.stock.find((s) => s.key === k);
  const cust = (name) => state.customers.find((c) => c.name.toLowerCase() === String(name || '').toLowerCase());
  const daysLate = (c) => (c.balance > 0 && c.since ? Math.floor((Date.now() - c.since) / DAY) : 0);
  const unitWord = (it, q) => (it.unit === 'piece' ? (q === 1 ? 'piece' : 'piece') : it.unit);
  const itemsText = (items) => items.map((x) => { const it = item(x.key); return `${qtyFmt(x.qty)} ${unitWord(it, x.qty)} ${it.name.toLowerCase()}`; }).join(', ');
  const itemsValue = (items) => items.reduce((s, x) => s + (item(x.key)?.price || 0) * x.qty, 0);

  // ---------------- voice out ----------------
  let audio = null;
  let voice = null;
  function pickVoice() {
    const vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
    voice = vs.find((v) => v.lang === 'en-IN') || vs.find((v) => v.lang === 'hi-IN') || vs.find((v) => /India/i.test(v.name)) || null;
  }
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }

  function stopSpeaking() {
    if (audio) { audio.pause(); audio = null; }
    if (window.speechSynthesis) speechSynthesis.cancel();
  }
  function browserSpeak(text) {
    if (!window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text.replace(/₹/g, ''));
    if (voice) u.voice = voice;
    u.lang = voice ? voice.lang : 'hi-IN';
    u.rate = 0.95;
    speechSynthesis.speak(u);
  }
  async function speak(text) {
    stopSpeaking();
    const spoken = text.replace(/₹\s?([\d,]+)/g, '$1 rupaye');
    if (E.has('eleven')) {
      try { audio = new Audio(await E.tts(spoken)); await audio.play(); return; } catch (_) { /* fall through */ }
    }
    if (cfg.elevenlabs) {
      try {
        const r = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: spoken }) });
        if (!r.ok) throw new Error(r.status);
        const url = URL.createObjectURL(await r.blob());
        audio = new Audio(url);
        await audio.play();
        return;
      } catch (_) { /* fall back to browser voice */ }
    }
    browserSpeak(spoken);
  }

  // ---------------- UI helpers ----------------
  function say(text, kind, extraHtml) {
    const box = $('reply');
    box.className = 'reply' + (kind ? ' ' + kind : '');
    void box.offsetWidth; box.classList.add('flash');
    $('replyText').textContent = text;
    $('replyExtra').innerHTML = extraHtml || '';
    speak(text);
  }
  function show(id, on) { $(id).hidden = !on; }
  const TITLES = { bolo: 'Awaaz wali khata book', khata: 'Grahak khata', stock: 'Stock register', settings: 'Settings · API keys', cust: 'Grahak ka khata' };
  function go(view) {
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === view || (view === 'cust' && t.dataset.view === 'khata')));
    $('viewTitle').textContent = TITLES[view] || '';
    $('backBtn').hidden = !(view === 'cust' || view === 'settings');
    $('backBtn').dataset.to = view === 'cust' ? 'khata' : 'bolo';
    if (view === 'khata') renderKhata();
    if (view === 'stock') renderStock();
    if (view === 'cust') renderCust();
    if (view === 'settings') renderSettings();
    if (view !== 'cust') ctxEntry = null;
    window.scrollTo({ top: 0 });
  }

  function updateSums() {
    const t = todayEntries();
    const sum = (type) => t.filter((e) => e.type === type).reduce((s, e) => s + e.amount, 0);
    $('sumLena').textContent = rs(state.customers.reduce((s, c) => s + Math.max(0, c.balance), 0));
    $('sumMila').textContent = rs(sum('payment'));
    $('sumBikri').textContent = rs(sum('sale') + sum('udhaar'));
  }

  const ago = (ts) => { const d = Math.floor((Date.now() - ts) / DAY); return d <= 0 ? 'aaj' : d === 1 ? 'kal' : `${d} din pehle`; };
  function renderKhata(flashName) {
    const list = [...state.customers].sort((a, b) => daysLate(b) - daysLate(a) || b.balance - a.balance);
    $('khataList').innerHTML = list.map((c) => {
      const late = daysLate(c);
      const last = [...state.ledger].reverse().find((e) => e.customer === c.name);
      const sub = late >= OVERDUE_DAYS ? `${late} din se baaki` : last ? `Pichhli entry: ${ago(last.ts)}` : 'Koi entry nahi';
      return `<button class="row ${flashName === c.name ? 'flash' : ''}" data-name="${esc(c.name)}">
        <span class="avatar">${esc(c.name[0])}</span>
        <span><span class="row-name">${esc(c.name)}</span><br><span class="row-sub ${late >= OVERDUE_DAYS ? 'late' : ''}">${sub}</span></span>
        <span class="row-amt"><b class="${c.balance <= 0 ? 'zero' : ''}">${c.balance <= 0 ? 'Saaf' : rs(c.balance)}</b><span>${c.balance > 0 ? 'lena hai' : c.balance < 0 ? 'advance' : ''}</span></span>
      </button>`;
    }).join('');
  }

  function renderCust() {
    const c = cust(curCust); if (!c) return go('khata');
    const late = daysLate(c);
    $('custAvatar').textContent = c.name[0];
    $('custName').textContent = c.name;
    $('custSub').textContent = c.balance > 0 ? (late ? `Lena hai · ${late} din se` : 'Lena hai') : 'Hisaab saaf';
    $('custBal').textContent = c.balance > 0 ? rs(c.balance) : c.balance < 0 ? `${rs(-c.balance)} advance` : '₹0';
    $('custBal').classList.toggle('zero', c.balance <= 0);
    const rows = state.ledger.filter((e) => e.customer === c.name && (e.type === 'udhaar' || e.type === 'payment' || e.type === 'sale')).slice().reverse();
    $('custEntries').innerHTML = rows.length ? rows.map((e) => {
      const what = e.items && e.items.length ? itemsText(e.items) : (e.type === 'payment' ? 'Paise mile' : e.type === 'sale' ? 'Nakad' : 'Udhaar');
      const when = new Date(e.ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
      return `<div class="entry"><span><span class="entry-what">${esc(what)}</span><br><span class="entry-when">${when}</span></span>
        <span class="red">${e.type === 'udhaar' ? rs(e.amount) : ''}</span><span class="green">${e.type === 'payment' ? rs(e.amount) : ''}</span></div>`;
    }).join('') : `<div class="entry empty">Abhi koi entry nahi. Neeche “Diya” ya “Mila” dabaa ke boliye.</div>`;
  }

  function renderStock(flashKey) {
    const low = state.stock.filter((s) => s.qty <= s.low);
    $('lowCount').textContent = low.length ? `${low.length} cheezein kam hain` : 'Sab theek hai';
    $('stockList').innerHTML = state.stock.map((s) => `
      <button class="item ${s.qty <= s.low ? 'low' : ''} ${flashKey === s.key ? 'flash' : ''}" data-key="${s.key}">
        <span class="item-name">${esc(s.name)}</span>
        <span class="item-qty">${qtyFmt(s.qty)}</span>
        <span class="item-unit">${s.unit}</span>
        ${s.qty <= s.low ? '<span class="low-chip">Kam hai!</span>' : ''}
      </button>`).join('');
  }

  // ---------------- answers (read-only intents) ----------------
  function todayEntries() {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    return state.ledger.filter((e) => e.ts >= d.getTime());
  }
  function overdueList() {
    return state.customers.filter((c) => daysLate(c) >= OVERDUE_DAYS).sort((a, b) => daysLate(b) - daysLate(a));
  }
  function summary() {
    const t = todayEntries();
    const sum = (type) => t.filter((e) => e.type === type).reduce((s, e) => s + e.amount, 0);
    const cash = sum('sale'), credit = sum('udhaar'), paid = sum('payment');
    const od = overdueList();
    const low = state.stock.filter((s) => s.qty <= s.low);
    let text = `Aaj ka hisaab. Kul bikri ${rs(cash + credit)}, jismein nakad ${rs(cash)}. Udhaar diya ${rs(credit)}. Paise mile ${rs(paid)}.`;
    text += od.length ? ` Overdue: ${od.map((c) => `${c.name} ${rs(c.balance)}`).join(', ')}.` : ' Koi overdue nahi.';
    if (low.length) text += ` Stock kam: ${low.map((s) => s.name).join(', ')}.`;
    const tiles = `<div class="tiles">
      <div class="tile s"><b>${rs(cash + credit)}</b><span>Kul bikri</span></div>
      <div class="tile r"><b>${rs(credit)}</b><span>Udhaar diya</span></div>
      <div class="tile g"><b>${rs(paid)}</b><span>Paise mile</span></div>
      <div class="tile"><b>${rs(cash)}</b><span>Nakad</span></div>
      ${od.length ? `<div class="tile wide r"><b>${od.map((c) => `${esc(c.name)} ${rs(c.balance)}`).join(' · ')}</b><span>Overdue (${OVERDUE_DAYS}+ din)</span></div>` : ''}
    </div>`;
    say(text, null, tiles);
  }
  function stockAnswer(a) {
    if (a.items && a.items.length) {
      const parts = a.items.map((x) => { const it = item(x.key); return `${it.name} ${qtyFmt(it.qty)} ${it.unit} bacha hai${it.qty <= it.low ? ', kam hai, mangwa lijiye' : ''}`; });
      say(parts.join('. ') + '.', a.items.some((x) => item(x.key).qty <= item(x.key).low) ? 'warn' : null);
      renderStock(a.items[0].key);
      return;
    }
    const low = state.stock.filter((s) => s.qty <= s.low);
    const text = low.length
      ? `Kam stock: ${low.map((s) => `${s.name} sirf ${qtyFmt(s.qty)} ${s.unit}`).join(', ')}. Baaki sab theek hai.`
      : 'Sab stock theek hai. Kuch kam nahi hai.';
    say(text, low.length ? 'warn' : 'ok');
  }
  function balanceAnswer(a) {
    const c = cust(a.customer);
    if (!c) return say(`${a.customer} ka koi khata nahi hai.`, 'warn');
    if (c.balance <= 0) return say(`${c.name} ka hisaab saaf hai. Koi udhaar nahi.`, 'ok');
    const d = daysLate(c);
    say(`${c.name} ka udhaar ${rs(c.balance)} hai${d ? `, ${d} din se` : ''}.`, d >= OVERDUE_DAYS ? 'warn' : null);
  }
  function overdueAnswer() {
    const od = overdueList();
    if (!od.length) return say('Koi overdue nahi. Sab ne time pe diya hai!', 'ok');
    say(`${od.length} log overdue hain. ` + od.map((c) => `${c.name} ${rs(c.balance)}, ${daysLate(c)} din se`).join('. ') + '.', 'warn');
  }
  function reminderText(c) {
    return `${c.name}, namaste. Aapka ${rs(c.balance)} udhaar ${daysLate(c)} din se baaki hai. Kripya jaldi chuka dijiye. Dhanyavaad.`;
  }

  // ---------------- confirm + apply (write intents) ----------------
  function describe(a) {
    const items = a.items || [];
    const amt = a.amount != null ? a.amount : Math.round(itemsValue(items));
    const it = items.length ? itemsText(items) : '';
    switch (a.intent) {
      case 'udhaar': return `${a.isNew ? `Naya grahak ${a.customer}. ` : ''}${a.customer} ko ${rs(amt)} udhaar${it ? `, ${it}` : ''}. Sahi hai?`;
      case 'payment': return `${a.customer} se ${rs(a.amount)} mile. Sahi hai?`;
      case 'sale': return `${it ? `${it} becha, ` : ''}${rs(amt)} nakad bikri${a.customer ? `, ${a.customer}` : ''}. Sahi hai?`;
      case 'stock_add': return `Stock mein jodna hai: ${it}. Sahi hai?`;
      default: return '';
    }
  }

  function askConfirm(a, heard) {
    pending = a;
    const text = describe(a);
    $('confirmHeard').textContent = heard ? `Maine suna: “${heard}”` : '';
    $('confirmText').innerHTML = esc(text).replace(/(₹[\d,]+)/g, '<em>$1</em>');
    $('confirmChips').innerHTML = (a.items || []).map((x) => `<span class="chip">${qtyFmt(x.qty)} ${item(x.key).unit} ${esc(item(x.key).name)}</span>`).join('');
    const short = (a.intent === 'udhaar' || a.intent === 'sale') ? (a.items || []).filter((x) => item(x.key).qty < x.qty) : [];
    $('confirmWarn').textContent = short.length ? `Dhyaan dein: stock mein sirf ${short.map((x) => `${qtyFmt(item(x.key).qty)} ${item(x.key).unit} ${item(x.key).name.toLowerCase()}`).join(', ')} hai.` : '';
    show('confirm', true);
    speak(text + (short.length ? ' ' + $('confirmWarn').textContent : ''));
  }

  function apply(a) {
    undoSnap = JSON.stringify(state);
    const items = a.items || [];
    const amt = a.amount != null ? a.amount : Math.round(itemsValue(items));
    const lowAfter = [];
    if (a.intent === 'udhaar' || a.intent === 'sale') {
      items.forEach((x) => { const it = item(x.key); it.qty = Math.max(0, Math.round((it.qty - x.qty) * 100) / 100); if (it.qty <= it.low) lowAfter.push(it); });
    }
    let c = a.customer ? cust(a.customer) : null;
    if (!c && a.customer && (a.intent === 'udhaar' || a.intent === 'payment')) {
      c = { name: a.customer, balance: 0, since: null, phone: '' };
      state.customers.push(c);
    }
    let msg = 'Ho gaya.';
    if (a.intent === 'udhaar') {
      if (c.balance <= 0 || !c.since) c.since = Date.now();
      c.balance += amt;
      msg = `Ho gaya. ${c.name} ka udhaar ab ${rs(c.balance)} hai.`;
    } else if (a.intent === 'payment') {
      c.balance -= a.amount;
      if (c.balance <= 0) { c.since = null; msg = `Ho gaya. ${c.name} ka hisaab saaf!${c.balance < 0 ? ` ${rs(-c.balance)} advance hai.` : ''}`; }
      else { c.since = Date.now(); msg = `Ho gaya. ${c.name} ka udhaar ab ${rs(c.balance)} bacha hai.`; }
    } else if (a.intent === 'sale') {
      msg = `Ho gaya. ${rs(amt)} ki bikri likh li.`;
    } else if (a.intent === 'stock_add') {
      items.forEach((x) => { const it = item(x.key); it.qty = Math.round((it.qty + x.qty) * 100) / 100; });
      msg = `Ho gaya. ${items.map((x) => `${item(x.key).name} ab ${qtyFmt(item(x.key).qty)} ${item(x.key).unit}`).join(', ')}.`;
    }
    if (lowAfter.length) msg += ` Dhyaan dein, ${lowAfter.map((s) => `${s.name} sirf ${qtyFmt(s.qty)} ${s.unit}`).join(', ')} bacha hai.`;
    state.ledger.push({ id: state.nextId++, ts: Date.now(), type: a.intent, customer: c ? c.name : null, amount: a.intent === 'stock_add' ? 0 : amt, items });
    save();
    say(msg, 'ok');
    showUndo();
  }

  function showUndo() {
    show('undo', true);
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => show('undo', false), 20000);
  }

  // ---------------- understanding ----------------
  function validate(r) {
    // sanity-check an AI result against our real data
    if (!r || r.unclear || !r.intent) return null;
    const ok = ['udhaar', 'payment', 'sale', 'stock_add', 'stock_query', 'balance', 'summary', 'overdue'];
    if (!ok.includes(r.intent)) return null;
    const items = (r.items || []).filter((x) => item(x.key) && x.qty > 0).map((x) => ({ key: x.key, qty: Number(x.qty) }));
    const known = r.customer ? cust(r.customer) : null;
    const a = { intent: r.intent, customer: known ? known.name : (r.customer || null), isNew: !!r.customer && !known, amount: r.amount != null ? Number(r.amount) : null, items, confidence: r.confidence ?? 0.8 };
    if ((a.intent === 'udhaar' || a.intent === 'payment' || a.intent === 'balance') && !a.customer) return null;
    if ((a.intent === 'udhaar' || a.intent === 'sale') && a.amount == null && !items.length) return null;
    if (a.intent === 'payment' && !a.amount) return null;
    if (a.intent === 'stock_add' && !items.length) return null;
    return a;
  }

  async function askGemini(text, audioClip) {
    const body = {
      text,
      customers: state.customers.map((c) => c.name),
      stock: state.stock.map((s) => ({ key: s.key, name: s.name, unit: s.unit })),
    };
    if (E.has('gemini')) return E.understand(text, audioClip && audioClip.data ? audioClip : null, { customers: body.customers, stock: body.stock });
    if (audioClip) body.audio = { mime: audioClip.mime, data: audioClip.data };
    const r = await fetch('/api/understand', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error('gemini ' + r.status);
    const j = await r.json();
    return j.result;
  }

  function sayAgain(heard) {
    say('Phir se boliye, awaaz saaf nahi aayi.', 'warn', heard ? `<p class="heard">Maine suna: “${esc(heard)}”</p>` : '');
  }

  async function handle(heard, conf, audioClip) {
    heard = (heard || '').trim();
    $('heard').textContent = heard ? `“${heard}”` : '';
    if (!heard && !audioClip) return sayAgain('');
    // spoken from a customer's ledger page: "500" or "2 kilo cheeni" belongs to that customer
    if (ctxEntry && heard) {
      const p0 = parse(heard, state);
      if (!p0 || !p0.customer || p0.isNew) heard = ctxEntry.type === 'mila' ? `${ctxEntry.customer} ne ${heard} diye` : `${ctxEntry.customer} ko ${heard} udhaar`;
    }
    let a = heard ? parse(heard, state) : null;
    const lowConf = conf > 0 && conf < LOW_CONF;
    const needAI = !a || a.confidence < 0.75 || lowConf || !heard;
    if (needAI && (cfg.gemini || E.has('gemini'))) {
      show('think', true);
      try {
        const r = await askGemini(heard, audioClip);
        const v = validate(r);
        if (r && r.heard) { heard = r.heard; $('heard').textContent = `“${heard}”`; }
        a = v;
      } catch (_) { if (lowConf) a = null; }
      show('think', false);
    } else if (lowConf) {
      a = null; // never guess when the recogniser itself isn't sure
    }
    if (!a) return sayAgain(heard);
    switch (a.intent) {
      case 'summary': return summary();
      case 'stock_query': return stockAnswer(a);
      case 'balance': return balanceAnswer(a);
      case 'overdue': return overdueAnswer();
      default: return askConfirm(a, heard);
    }
  }

  // ---------------- voice in (push-to-talk) ----------------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, listening = false, finalText = '', interimText = '', bestConf = 0, mode = 'hold', pressAt = 0, silenceTimer = null;
  let stream = null, meterRaf = 0, recorder = null, chunks = [], recDone = null;

  async function openMic() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: true, echoCancellation: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) { stream = null; return false; }
    try { // live level meter drives the rings
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const an = ctx.createAnalyser(); an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const rings = document.querySelectorAll('.mic-wrap.big .ring');
      const tick = () => {
        an.getByteTimeDomainData(buf);
        let peak = 0; for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i] - 128));
        const lvl = Math.min(1, peak / 60);
        rings[0].style.transform = `scale(${1 + lvl * 0.35})`; rings[0].style.opacity = 0.25 + lvl * 0.6;
        rings[1].style.transform = `scale(${1 + lvl * 0.7})`; rings[1].style.opacity = 0.1 + lvl * 0.4;
        meterRaf = requestAnimationFrame(tick);
      };
      tick();
      stream._ctx = ctx;
    } catch (_) {}
    if ((cfg.gemini || E.has('gemini') || E.has('eleven')) && window.MediaRecorder) { // keep the clean audio for Scribe / Gemini
      try {
        chunks = [];
        recorder = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '' });
        recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        recDone = new Promise((res) => { recorder.onstop = res; });
        recorder.start();
      } catch (_) { recorder = null; }
    }
    return true;
  }
  function closeMic() {
    cancelAnimationFrame(meterRaf);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    if (stream) { stream.getTracks().forEach((t) => t.stop()); try { stream._ctx.close(); } catch (_) {} stream = null; }
  }
  async function clip() {
    if (!recorder) return null;
    await recDone; const type = recorder.mimeType || 'audio/webm'; recorder = null;
    const blob = new Blob(chunks, { type });
    if (blob.size < 2000) return null;
    const b64 = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
    return { mime: type, data: b64, blob };
  }

  function renderLive() {
    $('live').innerHTML = esc(finalText) + (interimText ? ` <span class="interim">${esc(interimText)}</span>` : '');
  }

  async function startListening(m) {
    if (listening) return;
    stopSpeaking();
    if (!SR && !cfg.gemini && !E.has('gemini') && !E.has('eleven')) {
      return say('Is browser mein awaaz pehchaan nahi hoti. Chrome mein kholiye, ya neeche wala button dabaiye.', 'warn');
    }
    listening = true; mode = m || 'hold'; $('listenTitle').textContent = 'Boliye, sun raha hoon…';
    finalText = ''; interimText = ''; bestConf = 0; renderLive();
    $('listenHint').textContent = mode === 'hold' ? 'Chhodiye jab bol chuke' : 'Bol ke ruk jaiye';
    show('listen', true);
    const micOk = await openMic();
    if (!micOk && !SR) { listening = false; show('listen', false); return say('Mic ki permission dijiye, tabhi sun paunga.', 'warn'); }
    if (!listening) { closeMic(); return; } // released before mic was ready
    if (SR) {
      rec = new SR();
      rec.lang = 'hi-IN';
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        interimText = '';
        let fin = '';
        for (let i = 0; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) { fin += r[0].transcript + ' '; if (r[0].confidence) bestConf = Math.max(bestConf, r[0].confidence); }
          else interimText += r[0].transcript;
        }
        finalText = fin.trim();
        renderLive();
        if (mode === 'tap') { clearTimeout(silenceTimer); silenceTimer = setTimeout(stopListening, 1600); }
      };
      rec.onerror = (e) => { if (e.error === 'not-allowed') { stopListening(); say('Mic ki permission dijiye, tabhi sun paunga.', 'warn'); } };
      rec.onend = () => { if (listening) stopListening(); };
      try { rec.start(); } catch (_) {}
    } else if (mode === 'tap') {
      silenceTimer = setTimeout(stopListening, 5000);
    }
  }

  async function stopListening() {
    if (!listening) return;
    listening = false;
    clearTimeout(silenceTimer);
    if (rec) { try { rec.stop(); } catch (_) {} }
    await new Promise((r) => setTimeout(r, 350)); // let the last final result land
    if (rec) { rec.onend = null; rec.onresult = null; rec = null; }
    closeMic();
    let text = (finalText + ' ' + interimText).trim();
    let conf = finalText ? bestConf : (interimText ? 0.4 : 0);
    const audioClip = await clip();
    show('listen', false);
    if (audioClip && E.has('eleven')) { // ElevenLabs Scribe: the main ears when a key is set
      $('thinkText').textContent = 'Sun raha hoon…'; show('think', true);
      try { const s = await E.transcribe(audioClip.blob); if (s.text) { text = s.text; conf = s.confidence; } } catch (_) { /* keep browser text */ }
      show('think', false); $('thinkText').textContent = 'Samajh raha hoon…';
    }
    handle(text, conf, audioClip);
  }

  // hold = push-to-talk; quick tap = listen until a pause
  function bindMic(btn) {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.classList.add('down');
      if (listening) { if (mode === 'tap') stopListening(); return; }
      pressAt = Date.now();
      startListening('hold');
    });
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  bindMic($('mic'));
  // release anywhere (the listening overlay covers the button): long hold -> stop, quick tap -> keep listening till a pause
  const release = () => {
    $('mic').classList.remove('down');
    if (!listening || mode !== 'hold') return;
    if (Date.now() - pressAt < 400) { mode = 'tap'; $('listenHint').textContent = 'Bol ke ruk jaiye'; if (!SR) silenceTimer = setTimeout(stopListening, 5000); return; }
    stopListening();
  };
  document.addEventListener('pointerup', release);
  document.addEventListener('pointercancel', release);
  $('micBig').addEventListener('click', () => { if (listening && mode === 'tap') stopListening(); });

  // "type-free" demo: tapping a sample plays it as if spoken (for browsers without speech recognition)
  const TRIES = ['Ramesh ko 500 udhaar, 2 kilo cheeni', 'Sharma ji ne 200 de diye', 'Kitna stock bacha hai?', 'Kiska udhaar baaki hai?'];
  $('tries').innerHTML = TRIES.map((t) => `<button class="try" data-t="${esc(t)}"><svg><use href="#i-speak"/></svg>“${esc(t)}”</button>`).join('');
  $('tries').addEventListener('click', (e) => {
    const b = e.target.closest('.try'); if (!b) return;
    simulate(b.dataset.t);
  });
  function simulate(t) {
    stopSpeaking();
    show('listen', true); $('listenHint').textContent = '';
    const words = t.split(' '); let i = 0; finalText = ''; interimText = '';
    const step = () => {
      finalText = words.slice(0, ++i).join(' '); renderLive();
      if (i < words.length) setTimeout(step, 230); else setTimeout(() => { show('listen', false); handle(t, 0.92, null); }, 600);
    };
    step();
  }

  // ---------------- buttons ----------------
  $('yes').addEventListener('click', () => { const a = pending; pending = null; show('confirm', false); if (a) apply(a); });
  $('no').addEventListener('click', () => { pending = null; show('confirm', false); stopSpeaking(); say('Theek hai, phir se boliye.', null); setTimeout(() => startListening('tap'), 1400); });
  $('hisaabBtn').addEventListener('click', summary);
  $('undo').addEventListener('click', () => {
    if (!undoSnap) return;
    state = JSON.parse(undoSnap); undoSnap = null; save(); show('undo', false);
    say('Pichhli entry hata di.', null);
  });
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => go(t.dataset.view)));
  $('khataList').addEventListener('click', (e) => {
    const row = e.target.closest('.row'); if (!row) return;
    curCust = row.dataset.name; go('cust');
    const c = cust(curCust);
    speak(c.balance > 0 ? `${c.name} ka udhaar ${rs(c.balance)} hai.` : `${c.name} ka hisaab saaf hai.`);
  });
  $('custRemind').addEventListener('click', () => { const c = cust(curCust); if (c && c.balance > 0) speak(reminderText(c)); });
  $('custWa').addEventListener('click', () => { const c = cust(curCust); if (c) window.open(`https://wa.me/${c.phone || ''}?text=${encodeURIComponent(reminderText(c))}`, '_blank'); });
  const ledgerVoice = (type) => {
    ctxEntry = { customer: curCust, type };
    speak(type === 'diya' ? `${curCust} ko kya diya? Boliye.` : `${curCust} se kitne mile? Boliye.`);
    setTimeout(() => { startListening('tap'); $('listenTitle').textContent = type === 'diya' ? `${curCust} ko kya diya?` : `${curCust} se kitne mile?`; }, 900);
  };
  $('gaveBtn').addEventListener('click', () => ledgerVoice('diya'));
  $('gotBtn').addEventListener('click', () => ledgerVoice('mila'));
  $('backBtn').addEventListener('click', () => go($('backBtn').dataset.to || 'bolo'));
  $('gearBtn').addEventListener('click', () => go('settings'));

  // ---------------- settings: bring your own keys ----------------
  function renderSettings() {
    const k = E.keys;
    $('kGemini').value = k.gemini || ''; $('kEleven').value = k.eleven || '';
    $('kSbUrl').value = k.sbUrl || ''; $('kSbKey').value = k.sbKey || ''; $('kShop').value = k.shop || '';
    const st = (id, text, cls) => { $(id).textContent = text; $(id).className = 'set-status ' + (cls || ''); };
    st('sGemini', k.gemini ? `Model: ${k.geminiModel || 'auto'}` : (cfg.gemini ? 'Server key chal rahi hai' : 'Key nahi hai, offline parser chal raha hai'), k.gemini ? 'ok' : '');
    st('sEleven', k.eleven ? `Sunna: ${k.elevenStt || 'scribe'} · Bolna: ${k.elevenTts || 'auto'} · Awaaz: ${k.elevenVoiceName || 'auto'}` : 'Key nahi hai, browser ki awaaz chal rahi hai', k.eleven ? 'ok' : '');
    st('sSupabase', E.has('supabase') ? `Dukaan code: ${E.shopId()}` : 'Sirf is phone mein saved (localStorage)', E.has('supabase') ? 'ok' : '');
  }
  $('saveKeys').addEventListener('click', async () => {
    const prevShop = E.keys.shop;
    E.set({ gemini: $('kGemini').value.trim(), eleven: $('kEleven').value.trim(), sbUrl: $('kSbUrl').value.trim(), sbKey: $('kSbKey').value.trim(), shop: $('kShop').value.trim() });
    const st = (id, text, cls) => { $(id).textContent = text; $(id).className = 'set-status ' + cls; };
    const jobs = [];
    if (E.has('gemini')) { st('sGemini', 'Test ho raha hai…', ''); jobs.push(E.pickGemini().then((m) => st('sGemini', `Chal raha hai · model ${m}`, 'ok')).catch((e) => st('sGemini', e.message, 'err'))); }
    if (E.has('eleven')) { st('sEleven', 'Test ho raha hai…', ''); jobs.push(E.pickEleven().then((m) => st('sEleven', `Chal raha hai · sunna ${m.stt} · bolna ${m.tts} · awaaz ${m.voice}`, 'ok')).catch((e) => st('sEleven', e.message, 'err'))); }
    if (E.has('supabase')) {
      st('sSupabase', 'Cloud se jod raha hoon…', '');
      jobs.push(E.cloudLoad().then((data) => {
        if (data && data.customers && (E.keys.shop !== prevShop || (data.savedAt || 0) > (state.savedAt || 0))) { state = data; try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (_) {} updateSums(); st('sSupabase', `Cloud se khata aa gaya · code ${E.shopId()}`, 'ok'); }
        else { return E.cloudSave(state).then(() => st('sSupabase', `Cloud mein saved · code ${E.shopId()}`, 'ok')); }
      }).catch((e) => st('sSupabase', `${e.message}. schema.sql chalaya?`, 'err')));
    }
    await Promise.all(jobs);
    $('kShop').value = E.keys.shop || '';
    setSync('Cloud', E.has('supabase') ? 'on' : '');
    refreshEngineChip();
    speak('Settings save ho gayi.');
  });
  $('clearKeys').addEventListener('click', () => { E.set({ gemini: '', eleven: '', sbUrl: '', sbKey: '', geminiModel: '', elevenTts: '', elevenVoice: '', elevenVoiceName: '', elevenStt: '' }); renderSettings(); refreshEngineChip(); setSync('', ''); });
  function refreshEngineChip() {
    const e = $('engine');
    const on = [E.has('eleven') || cfg.elevenlabs ? 'ElevenLabs' : null, E.has('gemini') || cfg.gemini ? 'Gemini' : null].filter(Boolean);
    e.textContent = on.length ? `AI: ${on.join(' + ')}` : 'Offline mode';
    e.classList.toggle('on', on.length > 0);
  }
  $('stockList').addEventListener('click', (e) => {
    const b = e.target.closest('.item'); if (!b) return;
    const it = item(b.dataset.key); speak(`${it.name} ${qtyFmt(it.qty)} ${it.unit} bacha hai.`);
  });
  $('reset').addEventListener('click', () => { state = seed(); save(); renderStock(); say('Demo data wapas aa gaya.', 'ok'); go('bolo'); });

  // ---------------- boot ----------------
  fetch('/api/config').then((r) => (r.ok ? r.json() : {})).then((c) => {
    cfg = Object.assign(cfg, c || {});
    refreshEngineChip();
  }).catch(() => {});
  refreshEngineChip();
  if (!SR) $('micHint').textContent = 'Chrome mein boliye, ya neeche dabaiye';
  renderKhata(); renderStock(); updateSums();
  if (E.has('supabase')) {
    setSync('Cloud…');
    E.cloudLoad().then((data) => {
      if (data && data.customers && (data.savedAt || 0) > (state.savedAt || 0)) { state = data; try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (_) {} renderKhata(); renderStock(); updateSums(); }
      setSync('Cloud mein saved', 'on');
    }).catch(() => setSync('Cloud offline', 'err'));
  }

  // debug/demo hook (used by the video recorder and tests)
  window.Chotu = { handle, simulate, go, get state() { return state; }, reset() { state = seed(); save(); renderKhata(); renderStock(); } };
})();
