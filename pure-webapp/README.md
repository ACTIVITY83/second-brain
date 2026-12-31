# SECOND BRAIN v4 — Pure Web App (Supabase + Edge AI, Walang Google Apps Script!)

Ito na ang **100% Pure Web App** edition ng SECOND BRAIN mo — **tinanggal na ang Google Apps Script at Google Sheets**!

## ⚡ Bakit Sobrang Bilis Nito Kumpara sa Apps Script?
| Feature | Lumang Apps Script | **Pure Web App v4 (Supabase)** |
|---|---|---|
| **Database load (Today / Waiting)** | 3 – 5 segundo | **~0.2 segundo (Instant!)** |
| **Audio file na ipinapasa** | Malaking WAV (~1.5 MB / 30s) | **Compressed Opus/WebM (~100 KB — 15x mas maliit!)** |
| **Audio Save + AI Processing** | Sunod-sunod (Drive muna bago AI) | **Sabay (Parallel Storage + Gemini 2.5 Flash)** |
| **Optional Turbo Voice** | Wala | **Groq Whisper Large-v3 Turbo (< 1 segundo!)** |
| **PIN Code Login** | `1234` + 1-Tap Magic Link | **`1234` + 1-Tap Magic Link para sa asawa mo** |

---

## 🛠️ Setup sa Supabase (5 Minuto Lang, Libre, Browser Lang — Walang Terminal!)

### Step 1: Gumawa ng Libreng Supabase Project
1. Pumunta sa **https://supabase.com** → **Start your project** → Mag-sign in gamit ang **GitHub** (`ACTIVITY83`).
2. I-click ang **`New project`**:
   - **Name:** `second-brain`
   - **Database Password:** mag-isip ng password (o click *Generate a password*)
   - **Region:** **`Southeast Asia (Singapore)`** *(pinakamalapit at pinakamabilis sa Pilipinas!)*
3. I-click ang **`Create new project`** at hintaying matapos mag-setup (~1 minuto).

---

### Step 2: I-paste ang Database Tables (`setup.sql`)
1. Sa kaliwang menu ng Supabase dashboard mo, i-click ang **`SQL Editor`** → **`New query`**.
2. Buksan sa PC mo ang file na **`supabase\setup.sql`**, kopyahin lahat (`Ctrl + A`, `Ctrl + C`), at i-paste sa SQL Editor.
3. I-click ang **`Run`** (kanang ibaba). Lalabas ang *"Success. No rows returned"* — buo na ang `captures`, `tasks`, `people`, `voice-notes` storage, at default PIN na **`1234`**!

---

### Step 3: Ilagay ang `GEMINI_API_KEY` sa Secrets
1. Sa kaliwang menu ng Supabase, i-click ang **`Edge Functions`** → **`Secrets`** (o *Manage secrets*).
2. Magdagdag ng Secret:
   - **Name:** `GEMINI_API_KEY`
   - **Value:** *(iyong `AIzaSy...` Gemini API key mo mula sa Google AI Studio)*
3. *(Optional kung gusto mo ng wala pang 1 segundong voice detector)*: Kumuha ng libreng key sa **https://console.groq.com/keys** at idagdag din bilang **`GROQ_API_KEY`**.
4. I-click ang **`Save`**.

---

### Step 4: I-deploy ang AI Server (`edge-function.ts`) Direkta sa Browser
1. Sa kaliwang menu, pumunta sa **`Edge Functions`** → i-click ang **`Deploy a new function`** → **`Via Editor`**.
2. Sa **Function name**, ilagay nang eksakto: **`second-brain`**
3. Burahin ang sample code sa editor, tapos kopyahin at i-paste ang buong laman ng **`supabase\edge-function.ts`**.
4. I-click ang **`Deploy function`**.
5. **MAHALAGA:** Pagka-deploy, buksan ang **`second-brain`** function → pumunta sa **`Details` / `Settings`** nito → **I-OFF ang `"Enforce JWT Verification"`** → **Save**! *(Dahil sariling PIN lock natin ang nagbabantay sa loob).*
6. Kopyahin ang **Function URL** mo — ganito ang hitsura niya:
   `https://xxxxxxxxxxxxxxxxxxxx.supabase.co/functions/v1/second-brain`

---

### Step 5: Ilagay ang Function URL sa `app\config.js` at I-upload sa GitHub
1. Buksan ang **`app\config.js`** sa Notepad at i-paste ang Function URL mo (o i-paste mo lang dito sa chat ang Function URL mo at ako na ang maglalagay!):
   ```js
   window.SB_CONFIG = {
     API_URL: 'https://xxxxxxxxxxxxxxxxxxxx.supabase.co/functions/v1/second-brain'
   };
   ```
2. Buksan ang GitHub upload page mo: **`https://github.com/ACTIVITY83/second-brain/upload/main`**
3. I-drag and drop ang **`config.js`**, **`index.html`**, at **`sw.js`** mula sa `pure-webapp\app\` → **`Commit changes`**.

Tapos na! Buksan ang **`https://activity83.github.io/second-brain/`** → PIN **`1234`** → **kidlat na sa bilis!** ⚡🎙️
