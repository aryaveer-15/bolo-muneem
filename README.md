  # बोलो मुनीम (Bolo Muneem)

A mobile-first, voice-first **udhaar (credit) ledger** web prototype built for Indian kirana shopkeepers. Simulates a familiar WhatsApp-style chat with Hindi (Devanagari) primary UI and small Roman transliteration beneath, large touch targets, and a Ledger (खाता) tab to view each customer's history and fix or delete any entry.

## Live demo
https://bolo-muneem.vercel.app/ (open in Chrome and allow the microphone)

## Run with Docker
No `.env` file required.
```bash
docker compose up --build
```
Then open `http://localhost:3000`.

## Run without Docker (optional)
```bash
npm install
```

```bash
npm run dev
```

## Notes
- Voice input uses Chrome's built-in speech recognition (Hindi/Hinglish). Typing works in any browser.
- The app works fully without any API key. An optional Gemini key (`VITE_GEMINI_API_KEY`, see `.env.example`) only improves understanding of unusual sentences; without it, a local rule-based parser is used.
- All data is stored in the browser (`localStorage`). Use "Sample data" / "Clear data" in the Ledger tab to reset.
- Tests: `npm test`

---

## Features

- **WhatsApp-Style Voice & Chat Flow**:
  - Large green mic button: tap to start, tap to stop, or auto-stops after 2 seconds of silence.
  - Web Audio RMS monitoring detects heavy background noise (`"शोर ज़्यादा है, फ़ोन पास लाएँ।"`).
  - Includes a **"Type instead / लिखकर भेजें"** bar so the demo works without a microphone.
  - Replies appear as text and are spoken aloud in Hindi (`hi-IN` SpeechSynthesis) when voice reply (`आवाज़ ON/OFF`) is enabled.
- **Supported Commands**:
  1. **Record entry**: `"Sharma ji ne dedh sau ka saaman liya, 50 diye."` -> asks confirmation before saving with a timestamp.
  2. **Ask balance**: `"Sharma ji ka kitna baaki hai?"` -> replies in Devanagari + Roman, speaks it if speech synthesis is on, includes a **"सुनें / Sunein"** replay button, and reports unknown names without guessing.
  3. **Dues list**: `"kaun kaun ka baaki hai"` or `"sabka hisaab"` -> lists all customers with balance above 0, highest first, with a total at the end.
  4. **Overdue list**: `"Kaun kaun 30 din se zyada baaki hai?"` -> lists customers overdue beyond N days.
  5. **History**: `"Sharma ji ke pichhle 5 entries"` -> dates, type (`saaman` or `payment`), and amounts, newest first.
  6. **Payment received**: `"Sharma ji ne 300 wapas diye."` -> updates balance after confirmation.
  7. **Credit limit**: `"Sharma ji ki limit 1000 rakho"` -> saves a per-customer limit; new entries exceeding the limit warn in the confirmation (`"Limit 1000 hai, ye 1200 ho jayega"`) while still letting the shopkeeper confirm.
  8. **Undo**: `"Galat tha, cancel karo"` (when nothing is pending) asks before removing the last saved entry; while an entry awaits confirmation, `"galat"`, `"cancel"`, `"nahi"`, or `"rehne do"` rejects the pending entry.
- **Indian Number Words & ASR Resilience**:
  - Normalizes `paune/pone/पौने/पोने`, `sawa/सवा`, `dedh/डेढ़`, `dhai/ढाई`, `saade/साढ़े`, Devanagari digits, English numbers (`fifty rupees`), and `do hazaar`.
  - Never splits time-like (`3:45`) or date-like (`12/05`) patterns into two numbers; if no amount can be parsed, asks `"Kitne rupaye? 275 ya 375?"` with quick buttons and an inline number pad.
- **Guardrails & Fuzzy Matching**:
  - Fuzzy customer matching (`>= 0.8` auto-match, close matches like `Sharma ji ya Verma ji?` ask with two buttons, and unrecognized names like `Mama ji` or `Gupta ji` prompt `"Naya naam: ... Jodein?"`).
  - Sanity check: an amount under ₹10 is treated as a likely mistake and asks again with the number pad. Paying more than the goods value is allowed (it reduces older dues; any excess is shown as an advance).
  - Amounts `>= 5000` require a second `"Pakka <amount>?"` confirmation.
  - Low confidence (`< 0.6`) or missing customer prompts `"Awaaz saaf nahi aayi, dobara bolein."` and opens a simple name picker + number pad after 2 consecutive failures.
  - Supports compound two-part requests and shows 3 clickable example chips for unrecognized input.
- **Ledger (`खाता / Ledger`)**:
  - Seeded with 5 realistic demo customers (`Sharma ji`, `Verma ji`, `Ramesh ji`, `Sunita Devi`, `Pandey ji`) and persisted in `localStorage` (including per-customer credit limits).
  - **"याद दिलाएँ / Yaad dilayein • Remind"** button on each customer with a balance opens `https://wa.me/?text=...` with a polite Hindi reminder using `"Dukaan"` as the shop name placeholder.
  - **"सैंपल डेटा / Sample data"** button reloads the 5 demo customers and entries; **"डेटा साफ़ करें / Clear data"** clears all data after confirmation.
  - Tap any entry to edit or delete it (balance recalculates; edited entries are marked).
  - "हिसाब भेजें / Hisaab bhejein" opens WhatsApp with the customer's balance and last 5 entries. The shopkeeper picks the contact and presses send; nothing is sent automatically.
  - Overdue: a customer is overdue if any unpaid amount is older than 30 days. Payments clear the oldest dues first.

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

Optional LLM mode: copy `.env.example` to `.env` and set `VITE_GEMINI_API_KEY` if you want cloud Gemini JSON extraction; without a key, the built-in Hinglish/Devanagari NLU runs locally.

---

## Known Limits

- **Browser Speech Recognition (`hi-IN`)**: Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) is supported primarily in Chrome / Chromium / Android Edge over `localhost` or HTTPS. Desktop Safari/Firefox users can use the **"Type instead / लिखकर भेजें"** input box and example chips.
- **Hindi Speech Synthesis**: Voice quality depends on the Hindi (`hi-IN`) TTS voice installed on the device/OS.
- **Persistence**: Ledger data and credit limits are stored locally in browser `localStorage` (no backend sync across devices).
- **WhatsApp Reminder Shop Name**: Reminder messages use `"Dukaan"` as a fixed placeholder shop name.
- **Zero-Key Default NLU**: Without `VITE_GEMINI_API_KEY`, utterance parsing uses the local rule-based Hinglish/Devanagari NLU engine.
