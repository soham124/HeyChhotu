# Chotu (छोटू): voice-first manager for kirana stores

> "Ramesh ko 500 udhaar, 2 kilo cheeni" → khata updated, stock deducted, spoken back in Hinglish.

India has more than 12 million kirana stores, and most of them still run on paper notebooks and memory. Credit given on trust (udhaar) gets forgotten, stock runs out with no warning, and nobody knows the day's profit. **Chotu** lets the owner run the shop by talking: no typing, no forms, no small text.

## Run it (one command)

```bash
docker compose up --build
```

Open **http://localhost:3000**. No keys or `.env` are needed. The app starts and works fully offline in the browser.

**Live demo:** https://heychhotu.vercel.app (use Chrome on Android or desktop for voice; the sample buttons work in any browser)

Without Docker: `npm start` (Node 18+, zero dependencies).

## What it does

| You say (Hinglish / Hindi) | Chotu does |
|---|---|
| "Ramesh ko 500 udhaar, 2 kilo cheeni" | Confirms aloud, then adds ₹500 to Ramesh's khata and deducts 2 kg sugar |
| "Sharma ji ne 200 de diye" / "Imran se paanch sau mile" | Records a payment and reduces the balance |
| "Dedh kilo daal becha" | Cash sale: prices from the stock list, deducts stock |
| "50 kilo aata aaya" | Adds stock |
| "Kitna stock bacha hai?" / "Cheeni kitni bachi?" | Speaks what is low or how much is left |
| "Ramesh ka kitna udhaar hai?" | Speaks the balance and how many days it has been pending |
| "Kiska udhaar baaki hai?" | Lists overdue customers (15+ days) |
| **Din ka hisaab** button / "aaj ka hisaab" | Speaks the day summary: sales, credit given, payments received, overdue, low stock |

- **Push-to-talk:** hold the giant mic button and speak, release when done. A quick tap listens until you pause.
- **Confirmation before every save:** "Ramesh ko ₹500 udhaar, 2 kilo cheeni. Sahi hai?" with giant **Haan, sahi hai** / **Galat hai, dobara bolo** buttons. **Wapas lo** undoes the last entry.
- **Never guesses:** low recogniser confidence or an unclear command gets "Phir se boliye, awaaz saaf nahi aayi", and the screen shows what was heard.
- **Hinglish all the way:** understands Latin Hinglish *and* Devanagari transcripts, and Hindi/English numbers ("paanch sau", "dedh sau", "do hazaar", "five hundred"). It fuzzy-matches names and items (chini/cheeni/sugar/शक्कर).
- **Khata book:** ruled ledger pages, a red "lena hai" / green "mila" summary, a customer list with overdue flags, and a page per customer with Diya (gave) / Mila (got) entries. Big **Diya ₹** and **Mila ₹** buttons let you just say "500" or "2 kilo cheeni" for that customer. **Yaad dilao** speaks a reminder; WhatsApp shares it.
- **Stock screen:** giant quantities, with low stock flagged in red.
- Text is 20px or larger everywhere. No menus, no settings, no login. All data stays in the browser (`localStorage`).

## How it works

```
 hold mic ─► Web Speech API (hi-IN)  ──► offline Hinglish parser ──► confirm (voice + screen) ──► localStorage
              + noise-suppressed mic        │ low confidence / unclear
              (level meter, audio clip)     ▼
                                     Gemini (optional): re-listens to the clean audio clip, returns JSON
 replies ◄── ElevenLabs multilingual TTS (optional) ◄── or browser speechSynthesis (en-IN / hi-IN)
```

| Layer | Default (no key) | Upgrade (key set) |
|---|---|---|
| Speech-to-text | Browser Web Speech API, `hi-IN` | Gemini listens to the noise-suppressed audio clip when the browser result is unsure |
| Understanding | `public/js/parser.js`: rule-based Hinglish parser with Devanagari transliteration, number words and fuzzy matching | Gemini structured JSON output, checked against real customers and stock before use |
| Voice reply | Browser `speechSynthesis` | ElevenLabs `eleven_multilingual_v2` |
| Storage | `localStorage` | none (no server database) |

If a paid service gets expensive or goes down, Chotu drops back to the offline path automatically and keeps working.

## Bring your own keys (in the app)

Tap the **gear** icon (top right) → Settings:

| Service | What Chotu uses it for | Model choice |
|---|---|---|
| **ElevenLabs** | **Input:** Scribe speech-to-text on the noise-suppressed mic clip. **Output:** every spoken reply | Picked automatically from your account: Scribe v2 (falls back to v1); `eleven_multilingual_v2` (falls back to v3 / flash); an Indian or Hindi voice if your library has one |
| **Gemini** | Turns the transcript (plus audio) into a structured khata entry, and is checked against your real customers and stock | Newest stable **Flash** model your key can access, read from the models API |
| **Supabase** | Cloud copy of the khata. The same *dukaan code* on another phone restores it | Run [`supabase/schema.sql`](supabase/schema.sql) once in the SQL editor. The table is locked by RLS and reachable only through two RPC functions keyed by the secret shop UUID |

Keys are stored only in that phone's browser and go straight to Google, ElevenLabs and Supabase. They are never sent to our server.

## Optional server keys

Copy `.env.example` to `.env` (or export the variables) and restart:

```
GEMINI_API_KEY=...          # smarter, noise-robust understanding
ELEVENLABS_API_KEY=...      # natural Hinglish voice
ELEVENLABS_VOICE_ID=...     # optional voice choice
```

Without them, `/api/understand` and `/api/tts` return `503 {"error":"key not set"}` and the app uses the offline path.

## Project layout

```
public/            the app (vanilla HTML/CSS/JS, no build step)
  js/parser.js     Hinglish command parser (browser + Node)
  js/app.js        voice loop, confirm/apply, screens
  js/seed.js       demo data: 5 customers, 10 stock items
lib/handlers.js    optional Gemini + ElevenLabs endpoints (shared)
api/*.js           Vercel serverless wrappers
server.js          zero-dependency Node server (Docker / npm start)
test/              parser tests: npm test
```

## Tests

```bash
npm test   # 19 Hinglish + Devanagari command cases
```

Built for the hackathon by Soham Ambore, Sumit Akhuli and Mohammed Masihuddin.
