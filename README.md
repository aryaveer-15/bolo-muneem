# बोलो मुनीम (Bolo Muneem)

A mobile-first, voice-first **udhaar (credit) ledger** web prototype built for Indian kirana shopkeepers. Simulates a familiar WhatsApp-style chat with Hindi (Devanagari) primary UI and small Roman transliteration beneath, large touch targets, and a read-only **Ledger (खाता)** tab for family members.

---

## Features

- **WhatsApp-Style Voice & Chat Flow**:
  - Large green mic button: tap to start, tap to stop, or auto-stops after 2 seconds of silence.
  - Web Audio RMS monitoring detects heavy background noise (`"शोर ज़्यादा है, फ़ोन पास लाएँ।"`).
  - Includes a **"Type instead / लिखकर भेजें"** bar so the demo works without a microphone.
  - Replies appear as text and are spoken aloud in Hindi (`hi-IN` SpeechSynthesis).
- **6 Supported Intents**:
  1. **Record entry**: `"Sharma ji ne dedh sau ka saaman liya, 50 diye."` -> asks confirmation before saving with a timestamp.
  2. **Ask balance**: `"Sharma ji ka kitna baaki hai?"` -> shown as **text only** with a **"सुनें / Sunein"** button (never auto-spoken, for counter privacy).
  3. **Overdue list**: `"Kaun kaun 30 din se zyada baaki hai?"` -> lists customers, balance, and days pending.
  4. **History**: `"Sharma ji ki pichhli 5 entries."` -> dates and amounts, newest first.
  5. **Payment received**: `"Sharma ji ne 300 wapas diye."` -> updates balance after confirmation.
  6. **Undo**: `"Galat tha, cancel karo"` (when nothing is pending) asks before removing the last saved entry; while an entry awaits confirmation, `"galat"`, `"cancel"`, `"nahi"`, or `"rehne do"` rejects the pending entry.
- **Indian Number Words & ASR Resilience**:
  - Normalizes `paune/pone/पौने/पोने`, `sawa/सवा`, `dedh/डेढ़`, `dhai/ढाई`, `saade/साढ़े`, Devanagari digits, English numbers (`fifty rupees`), and `do hazaar`.
  - Never splits time-like (`3:45`) or date-like (`12/05`) patterns into two numbers; if no amount can be parsed, asks `"Kitne rupaye? 275 ya 345?"` with quick buttons and an inline number pad.
- **Guardrails & Fuzzy Matching**:
  - Fuzzy customer matching (`>= 0.8` auto-match, close matches like `Sharma ji ya Verma ji?` ask with two buttons, and unrecognized names like `Mama ji` or `Gupta ji` prompt `"Naya naam: ... Jodein?"`).
  - Sanity checks before confirmation (`amount < 10`, `paid > goods`, or resulting negative balance) show `"Yeh sahi nahi lag raha, dobara batayein"` and open the number pad.
  - Amounts `>= 5000` require a second `"Pakka <amount>?"` confirmation.
  - Low confidence (`< 0.6`) or missing customer prompts `"Awaaz saaf nahi aayi, dobara bolein."` and opens a simple name picker + number pad after 2 consecutive failures.
  - Supports compound two-part requests and shows 3 clickable example chips for unrecognized input.
- **Read-Only Ledger (`खाता / Ledger`)**:
  - Seeded with 5 demo customers (`Sharma ji`, `Verma ji`, `Ramesh ji`, `Sunita Devi`, `Pandey ji`) and persisted in `localStorage`.

---

## Run Steps

### Local Development
```bash
npm install
npm run dev
```
Open the local URL printed by Vite (typically `http://localhost:5173`).

### Tests & Production Build
```bash
npm test
npm run build
```

### Docker (No `.env` file required)
```bash
docker compose up --build
```
Then open `http://localhost:3000`.

Optional LLM mode: copy `.env.example` to `.env` and set `VITE_GEMINI_API_KEY` if you want cloud Gemini JSON extraction; without a key, the built-in Hinglish/Devanagari NLU runs locally.

---

## Known Limits

- **Browser Speech Recognition (`hi-IN`)**: Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) is supported primarily in Chrome / Chromium / Android Edge over `localhost` or HTTPS. Desktop Safari/Firefox users can use the **"Type instead / लिखकर भेजें"** input box and example chips.
- **Hindi Speech Synthesis**: Voice quality depends on the Hindi (`hi-IN`) TTS voice installed on the device/OS.
- **Persistence**: Ledger data is stored locally in browser `localStorage` (no backend sync across devices).
- **Zero-Key Default NLU**: Without `VITE_GEMINI_API_KEY`, utterance parsing uses the local rule-based Hinglish/Devanagari NLU engine.
