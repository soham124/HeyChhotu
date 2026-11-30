/*
 * Records the demo video from the REAL app (http://localhost:3000) inside a 1080p motion stage.
 * 1) generates voice clips (edge-tts neural voices, or ElevenLabs if ELEVENLABS_API_KEY is set)
 * 2) drives the live app with Playwright while recording
 * 3) mixes the voice clips at their exact timestamps with ffmpeg
 * Usage: node video/record.js   (needs: server running on :3000, playwright-core, python edge-tts, ffmpeg)
 */
const { chromium } = require(process.env.PW || 'playwright-core');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'renders');
const CLIPS = path.join(OUT, 'clips');
fs.mkdirSync(CLIPS, { recursive: true });
const VOICES = { narr: 'en-IN-PrabhatNeural', owner: 'hi-IN-MadhurNeural', chotu: 'en-IN-NeerjaExpressiveNeural' };

const S = [
  ['scene', { full: true, phone: false, kick: 'Hackathon demo', title: 'Chotu *छोटू', sub: 'A voice-first manager for India’s kirana stores.' }],
  ['narr', 'Meet Chotu. A voice-first manager for India’s kirana stores.'],
  ['scene', { full: true, phone: false, kick: 'The problem', title: '12 million shops. One !paper !notebook.', sub: 'Forgotten udhaar. Surprise stock-outs. No idea of profit.' }],
  ['narr', 'Over twelve million kirana shops in India still run on paper notebooks and memory. Credit given to regular customers gets forgotten, stock runs out without warning, and at month’s end the owner has no idea if the shop made money.'],
  ['scene', { full: true, phone: false, kick: 'Why voice', title: 'Apps want typing. Owners *talk.', sub: 'Hands busy, eyes on customers, little English. Voice is the interface they already use.' }],
  ['narr', 'Existing apps are full of buttons, menus and English forms. But a shop owner already has the perfect interface: their voice.'],
  ['scene', { kick: 'Meet Chotu', title: 'One giant button. *Just speak.', sub: 'Hold the mic and talk in Hinglish, the way you talk to customers.' }],
  ['narr', 'Chotu has one giant button. Hold it, and speak in Hinglish, exactly the way you talk to customers.'],
  ['scene', { kick: 'Udhaar, by voice', title: 'Credit entry in *one sentence', sub: 'Name, amount and items, understood together.' }],
  ['owner', 'रमेश को पाँच सौ उधार, दो किलो चीनी', 'Ramesh ko 500 udhaar, 2 kilo cheeni'],
  ['chotu', 'Ramesh ko paanch sau rupaye udhaar, do kilo cheeni. Sahi hai?'],
  ['scene', { kick: 'Trust first', title: 'Repeats it back. *Then saves.', sub: 'A spoken confirmation before every entry. One tap: Haan, sahi hai.' }],
  ['narr', 'Before saving anything, Chotu repeats it back. One tap on Haan, and the khata and stock are both updated.'],
  ['click', '#yes'],
  ['chotu', 'Ho gaya. Ramesh ka udhaar ab pandrah sau rupaye hai.'],
  ['scene', { kick: 'Payments', title: 'Paisa aaya? *Bol do.', sub: 'Hindi or English numbers: “do sau”, “paanch sau”, “five hundred”.' }],
  ['owner', 'शर्मा जी ने दो सौ दे दिए', 'Sharma ji ne 200 de diye'],
  ['chotu', 'Sharma ji se do sau rupaye mile. Sahi hai?'],
  ['click', '#yes'],
  ['chotu', 'Ho gaya. Sharma ji ka udhaar ab saade paanch sau bacha hai.'],
  ['scene', { kick: 'Stock', title: 'Kitna bacha hai? *Chotu batayega.', sub: 'Spoken answers, low items flagged.' }],
  ['owner', 'कितना स्टॉक बचा है?', 'Kitna stock bacha hai?'],
  ['chotu', 'Kam stock: namak sirf teen kilo, sabun sirf chaar piece. Baaki sab theek hai.'],
  ['scene', { kick: 'Noisy shop', title: 'Not sure? It *never !guesses.', sub: 'Push-to-talk, noise suppression, and a confidence check. Unclear means ask again.' }],
  ['narr', 'Shops are noisy. If Chotu is not sure what it heard, it never guesses. It asks again, and shows what it heard.'],
  ['eval', "() => window.Chotu.handle('Ramesh ko paanch', 0.3, null)"],
  ['chotu', 'Phir se boliye, awaaz saaf nahi aayi.'],
  ['scene', { kick: 'End of day', title: '*Din ka hisaab in one tap', sub: 'Sales, credit given, payments received, and who is overdue.' }],
  ['click', '#hisaabBtn'],
  ['narr', 'At closing time, one button speaks the whole day: total sales, credit given, payments received, and who is overdue.'],
  ['scene', { kick: 'Khata', title: 'Every balance in *giant numbers', sub: 'Overdue customers flagged. Reminder spoken or sent on WhatsApp in one tap.' }],
  ['eval', "() => window.Chotu.go('khata')"],
  ['narr', 'The khata shows every customer in giant numbers, flags who is overdue, and sends a polite reminder in one tap.'],
  ['eval', "() => window.Chotu.go('stock')"],
  ['scene', { kick: 'Stock screen', title: 'Low stock glows *red', sub: 'Nothing smaller than 20 pixels. No menus, no login, no typing.' }],
  ['narr', 'Stock is just as clear. Nothing on screen is small, and there is nothing to type, anywhere.'],
  ['eval', "() => window.Chotu.go('bolo')"],
  ['scene', { kick: 'Under the hood', title: 'Works offline. *No keys needed.', sub: 'Browser speech + our Hinglish parser by default. Gemini and ElevenLabs make it sharper when available, and it falls back if they stop.' }],
  ['narr', 'Chotu runs right in the phone browser with no keys and no server. Gemini and ElevenLabs make it sharper and more natural when available, and if they ever stop, Chotu keeps working.'],
  ['scene', { full: true, phone: false, kick: 'github.com/soham124/HeyChhotu', title: 'Boliye. *Chotu sun raha hai.', sub: 'For 12 million kirana owners who would rather talk than type.' }],
  ['narr', 'Chotu. Boliye, Chotu sun raha hai.'],
  ['wait', 2500],
];

const NARR_TEMPO = 1.1;
const sh = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
const dur = (f) => parseFloat(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]));

async function tts(kind, text, file) {
  if (fs.existsSync(file)) return;
  if (process.env.ELEVENLABS_API_KEY && process.env.ELEVEN_VOICE_NARR) {
    const voice = kind === 'narr' ? process.env.ELEVEN_VOICE_NARR : kind === 'owner' ? process.env.ELEVEN_VOICE_OWNER : process.env.ELEVEN_VOICE_CHOTU;
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
      method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' }),
    });
    if (r.ok) { fs.writeFileSync(file, Buffer.from(await r.arrayBuffer())); return; }
    console.warn('elevenlabs failed', r.status, '-> edge-tts');
  }
  sh('python', ['-m', 'edge_tts', '--voice', VOICES[kind], '--rate', kind === 'narr' ? '+4%' : '+0%', '--text', text, '--write-media', file]);
}

(async () => {
  // 1) voice clips
  for (const [i, s] of S.entries()) {
    if (!['narr', 'owner', 'chotu'].includes(s[0])) continue;
    s.file = path.join(CLIPS, `${String(i).padStart(2, '0')}-${s[0]}.mp3`);
    if (fs.existsSync(s.file) && fs.statSync(s.file).size < 2000) fs.unlinkSync(s.file); // empty clip from a failed call
    for (let attempt = 0; attempt < 4 && !fs.existsSync(s.file); attempt++) {
      try { await tts(s[0], s[1], s.file); } catch (e) { console.warn('tts retry', i, attempt); }
      if (fs.existsSync(s.file) && fs.statSync(s.file).size < 2000) fs.unlinkSync(s.file);
      if (!fs.existsSync(s.file)) await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
    if (!fs.existsSync(s.file)) throw new Error('could not synthesise clip ' + i);
  }
  S.forEach((s) => { if (s.file) s.dur = dur(s.file) * 1000 / (s[0] === 'narr' ? NARR_TEMPO : 1); });
  console.log('voice total (s):', (S.reduce((a, s) => a + (s.dur || 0), 0) / 1000).toFixed(1));

  // 2) record
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: OUT, size: { width: 1920, height: 1080 } } });
  const page = await ctx.newPage();
  if (process.env.OFFLINE) await ctx.route(/fonts.(googleapis|gstatic).com/, (r) => r.abort());
  const t0 = Date.now();
  const html = fs.readFileSync(path.join(__dirname, 'stage.html'), 'utf8').replace('APP_URL', process.env.APP_URL || 'http://localhost:3000/');
  await page.setContent(html, { waitUntil: 'load', timeout: 60000 }); await page.waitForTimeout(1500);
  const app = page.frames().find((f) => f.url().startsWith('http'));
  await app.waitForFunction(() => window.Chotu);
  await app.evaluate(() => { window.speechSynthesis && (window.speechSynthesis.speak = () => {}); window.Chotu.reset(); });
  await app.evaluate(() => location.reload());
  await page.waitForTimeout(1200);
  const app2 = page.frames().find((f) => f.url().startsWith('http'));
  await app2.waitForFunction(() => window.Chotu);
  await app2.evaluate(() => { window.speechSynthesis && (window.speechSynthesis.speak = () => {}); });
  const lead = Date.now() - t0; // trimmed later
  const events = [];
  const wait = (ms) => page.waitForTimeout(ms);
  const play = (s) => events.push({ file: s.file, t: Date.now() - t0, tempo: s[0] === 'narr' ? NARR_TEMPO : 1 });
  for (const s of S) {
    const [op, a, b] = s;
    if (op === 'scene') { await page.evaluate((o) => window.scene(o), a); await wait(500); }
    else if (op === 'narr') { play(s); await wait(s.dur + 300); }
    else if (op === 'owner') {
      await page.evaluate((q) => window.quote(q), b);
      play(s);
      const sim = b.split(' ').length * 230 + 600;
      await app2.evaluate((t) => window.Chotu.simulate(t), b);
      await wait(Math.max(s.dur, sim) + 500);
      await page.evaluate(() => window.quote(''));
    } else if (op === 'chotu') { play(s); await wait(s.dur + 350); }
    else if (op === 'click') { await app2.evaluate((sel) => document.querySelector(sel).click(), a); await page.evaluate(() => { document.querySelectorAll('*').forEach((e) => { e.scrollLeft = 0; e.scrollTop = 0; }); window.scrollTo(0, 0); }); await wait(500); }
    else if (op === 'eval') { await app2.evaluate(a); await page.evaluate(() => { document.querySelectorAll('*').forEach((e) => { e.scrollLeft = 0; e.scrollTop = 0; }); }); await wait(600); }
    else if (op === 'wait') await wait(a);
  }
  const total = Date.now() - t0;
  const vid = await page.video().path();
  await ctx.close(); await browser.close();
  console.log('recorded', vid, 'ms', total, 'lead', lead);

  // 3) mix voice at timestamps, trim the loading lead-in
  const trim = Math.max(0, lead - 300) / 1000;
  const args = ['-y', '-i', vid];
  events.forEach((e) => args.push('-i', e.file));
  const parts = events.map((e, i) => `[${i + 1}:a]${e.tempo !== 1 ? `atempo=${e.tempo},` : ''}adelay=${Math.round(e.t)}|${Math.round(e.t)},volume=1.0[a${i}]`);
  const filter = parts.join(';') + ';' + events.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${events.length}:normalize=0,atrim=start=${trim},asetpts=PTS-STARTPTS[aout];[0:v]trim=start=${trim},setpts=PTS-STARTPTS,crop=1749:984:85:0,scale=1920:1080:flags=lanczos,fps=30[vout]`;
  const out = path.join(OUT, 'Chotu-Demo.mp4');
  args.push('-filter_complex', filter, '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', out);
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
  console.log('DONE', out, 'duration', dur(out).toFixed(1), 's');
})();
