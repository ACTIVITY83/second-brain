// =====================================================================
// SECOND BRAIN v4 (Pure Web App) — Supabase Edge Function: `second-brain`
// I-deploy sa Supabase Dashboard -> Edge Functions -> Deploy a new function
// Function name: second-brain
// Turn OFF "Enforce JWT Verification" sa function settings (tayo ang nagche-check ng PIN!)
// Secret required sa Edge Functions -> Secrets: GEMINI_API_KEY
// (Optional ultra-fast voice secret): GROQ_API_KEY
// =====================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const AREAS = [
  'My Messiah School', 'Facilities and Construction', 'CPAPS', 'Business and Finances',
  'Personal and Family', 'Health and Fitness', 'Ideas and Future Projects', 'Inbox'
];

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

function manilaNow() {
  const d = new Date();
  const ymd = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  const time = d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Manila', hour12: false });
  const label = d.toLocaleDateString('en-GB', {
    timeZone: 'Asia/Manila', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
  }).replace(',', ' ·');
  const longDay = d.toLocaleDateString('en-US', { timeZone: 'Asia/Manila', weekday: 'long' }) + ', ' + ymd;
  return { iso: d.toISOString(), display: `${ymd}T${time}`, ymd, label, longDay };
}

function fmtManila(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  const ymd = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  const t = d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Manila', hour12: false });
  return `${ymd}T${t}`;
}

function addDays(ymd: string, n: number): string {
  const d = new Date(ymd + 'T12:00:00+08:00');
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
}

function newId(p: string) {
  return p + '-' + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
}

function cleanDate(s: unknown): string {
  const v = String(s || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
}

function statusFor(kind: string) {
  return kind === 'delegated' ? 'waiting' : kind === 'task' ? 'open' : kind;
}

function similar(a: string, b: string): number {
  const tok = (s: string) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(w => w.length > 2);
  const A = tok(a), B = tok(b);
  if (!A.length || !B.length) return 0;
  return A.filter(w => B.includes(w)).length / Math.max(A.length, B.length);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function mapTask(r: any) {
  return {
    id: r.id, captureId: r.capture_id, kind: r.kind, title: r.title,
    owner: r.owner || '', dueDate: r.due_date || '', priority: r.priority || '',
    area: r.area || 'Inbox', status: r.status, verify: r.verify || 'no',
    verified: r.verified || '', createdAt: fmtManila(r.created_at),
    doneAt: fmtManila(r.done_at), flags: r.flags || '', by: r.by_user || ''
  };
}

function mapCapture(r: any) {
  return {
    id: r.id, createdAt: fmtManila(r.created_at), source: r.source || 'text',
    original: r.original || '', summary: r.summary || '', aiJson: r.ai_json || {},
    status: r.status || 'pending', fileUrl: r.file_url || '', by: r.by_user || ''
  };
}

/* ================================ AUTH ================================ */

async function checkPin(key: string) {
  const pin = String(key || '').trim();
  const { data } = await db.from('sb_settings').select('value').eq('key', 'app_pin').maybeSingle();
  const expected = String(data?.value || Deno.env.get('APP_PIN') || '1234').trim();
  if (!pin || pin !== expected) {
    await new Promise(r => setTimeout(r, 600));
    const err: any = new Error('Mali ang PIN code. Subukan ulit.');
    err.code = 'AUTH';
    throw err;
  }
}

/* ================================ AI ================================ */

function rulesPrompt(refDay: string, source: string) {
  return `You are the capture processor of SECOND BRAIN, the personal assistant of a school administrator in Cavite, Philippines.
Input may be English, Filipino or Taglish. Source: ${source}. Reference date for relative words: ${refDay} (Asia/Manila).
Extract every separate item.
RULES:
- kind: "delegated" = someone other than the user is assigned/responsible; "task" = the user must do it;
  "idea" = idea, plan, someday thought (NEVER make an idea a task unless it clearly says it is a task);
  "note" = information worth remembering, not an action.
- title: short action phrase in the input's language, without the person's name or the date.
- owner: person's name exactly as said/written, only for "delegated". Otherwise "".
- dueDate: YYYY-MM-DD only if a date or day is clearly stated. Resolve relative words (Friday, bukas, sa Lunes,
  next week Monday, end of month) from the reference date; a weekday name means the nearest upcoming one. If none, "". Never guess.
- priority: "high" only for urgency words (urgent, ASAP, agad, kailangan na, importante); "low" if stated; otherwise "normal".
- area: pick from the allowed list; use "Inbox" if unclear. Facilities/repairs/construction -> "Facilities and Construction".
- flags: short warning about anything unclear (e.g. "No due date", "Unclear who 'siya' is"); "" if clear.
- NEVER invent names, dates or details that are not in the input.
- summary: one short sentence in the input's language.`;
}

function itemSchema(withTranscript: boolean) {
  const S = 'STRING';
  const props: any = {
    summary: { type: S },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          kind: { type: S, enum: ['task', 'delegated', 'idea', 'note'] },
          title: { type: S }, owner: { type: S }, dueDate: { type: S },
          priority: { type: S, enum: ['high', 'normal', 'low'] },
          area: { type: S, enum: AREAS }, flags: { type: S }
        },
        required: ['kind', 'title', 'owner', 'dueDate', 'priority', 'area', 'flags']
      }
    }
  };
  const req = ['summary', 'items'];
  if (withTranscript) {
    props.transcript = { type: S };
    req.unshift('transcript');
  }
  return { type: 'OBJECT', properties: props, required: req };
}

async function callGemini(parts: any[], schema?: any) {
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) throw new Error('Walang GEMINI_API_KEY. Idagdag ito sa Supabase -> Edge Functions -> Secrets.');
  const model = Deno.env.get('GEMINI_MODEL') || 'gemini-2.5-flash';
  const body: any = {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.1 }
  };
  if (schema) {
    body.generationConfig.responseMimeType = 'application/json';
    body.generationConfig.responseSchema = schema;
  }
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`AI error ${res.status}: ${text.slice(0, 260)}`);
  const data = JSON.parse(text);
  const c = data.candidates?.[0];
  const out = (c?.content?.parts || []).map((p: any) => p.text || '').join('').trim();
  if (!out) throw new Error('Walang sagot ang AI.');
  return schema ? JSON.parse(out) : out;
}

/** Optional ultra-fast Groq Whisper transcription (< 0.8s) if GROQ_API_KEY is added */
async function tryGroqWhisper(bytes: Uint8Array, mime: string): Promise<string | null> {
  const groqKey = Deno.env.get('GROQ_API_KEY');
  if (!groqKey) return null;
  try {
    const ext = mime.includes('mp4') || mime.includes('m4a') ? 'm4a' : mime.includes('wav') ? 'wav' : mime.includes('ogg') ? 'ogg' : 'webm';
    const fd = new FormData();
    fd.append('file', new Blob([bytes], { type: mime }), `audio.${ext}`);
    fd.append('model', 'whisper-large-v3-turbo');
    fd.append('temperature', '0');
    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${groqKey}` },
      body: fd
    });
    if (!res.ok) return null;
    const j = await res.json();
    return String(j.text || '').trim() || null;
  } catch {
    return null;
  }
}

function tidy(out: any) {
  out.items = (out.items || []).map((it: any) => ({
    ...it,
    dueDate: cleanDate(it.dueDate),
    owner: it.kind === 'delegated' ? String(it.owner || '').trim() : '',
    priority: it.priority === 'normal' ? '' : (it.priority || '')
  }));
  return out;
}

async function buildCard(id: string, original: string, ai: any, meta: { source: string; fileUrl?: string }) {
  const { data: openRows } = await db.from('tasks').select('title, owner, created_at').in('status', ['open', 'waiting']);
  const open = openRows || [];
  const items = (ai.items || []).map((it: any) => {
    const dup = open.find((x: any) => similar(x.title, it.title) >= 0.6);
    return {
      ...it,
      duplicate: dup ? `${dup.title}${dup.owner ? ' – ' + dup.owner : ''} (saved ${fmtManila(dup.created_at).slice(0, 10)})` : '',
      include: true
    };
  });
  return {
    captureId: id, original, summary: ai.summary || '', items, areas: AREAS,
    source: meta.source, fileUrl: meta.fileUrl || '', error: ai.error || ''
  };
}

/* ================================ CALENDAR (.ics parser) ================================ */

function unescapeIcs(s: string) {
  return String(s || '').replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\').trim();
}

function parseIcsDate(raw: string): { date: string; time: string; allDay: boolean } {
  const val = String(raw || '').trim();
  // YYYYMMDD
  if (/^\d{8}$/.test(val)) {
    return { date: `${val.slice(0, 4)}-${val.slice(4, 6)}-${val.slice(6, 8)}`, time: '', allDay: true };
  }
  // YYYYMMDDTHHMMSSZ or local
  const m = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (m) {
    if (m[7] === 'Z') {
      const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
      const ymd = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
      const hm = d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false });
      return { date: ymd, time: hm, allDay: false };
    }
    return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}`, allDay: false };
  }
  return { date: '', time: '', allDay: true };
}

function parseIcsEvents(icsText: string) {
  const unfolded = String(icsText || '').replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
  const blocks = unfolded.split('BEGIN:VEVENT').slice(1);
  const minDate = addDays(manilaNow().ymd, -45);
  const maxDate = addDays(manilaNow().ymd, 180);
  const events: any[] = [];
  for (const b of blocks) {
    const endIdx = b.indexOf('END:VEVENT');
    const body = endIdx >= 0 ? b.slice(0, endIdx) : b;
    let summary = '', dtStart = '', dtEnd = '', location = '', status = '';
    for (const line of body.split('\n')) {
      const colon = line.indexOf(':');
      if (colon < 0) continue;
      const key = line.slice(0, colon).split(';')[0].toUpperCase();
      const val = line.slice(colon + 1);
      if (key === 'SUMMARY') summary = unescapeIcs(val);
      else if (key === 'DTSTART') dtStart = val;
      else if (key === 'DTEND') dtEnd = val;
      else if (key === 'LOCATION') location = unescapeIcs(val);
      else if (key === 'STATUS') status = val.trim().toUpperCase();
    }
    if (status === 'CANCELLED') continue;
    const st = parseIcsDate(dtStart);
    if (!st.date || st.date < minDate || st.date > maxDate) continue;
    const en = parseIcsDate(dtEnd);
    events.push({
      title: summary || '(Walang pamagat)',
      date: st.date,
      time: st.time,
      endTime: en.time && en.date === st.date ? en.time : '',
      allDay: st.allDay,
      location
    });
  }
  events.sort((a, b) => (a.date + (a.time || '00:00')).localeCompare(b.date + (b.time || '00:00')));
  return events.slice(0, 400);
}

async function readCalConfig(): Promise<{ activeUrl: string; list: { label: string; url: string }[] }> {
  const { data } = await db.from('sb_settings').select('value').eq('key', 'calendar_config').maybeSingle();
  if (data?.value) {
    try { return JSON.parse(data.value); } catch {}
  }
  return { activeUrl: '', list: [] };
}

/* ================================ ACTIONS ================================ */

const ACTIONS: Record<string, (args: any[], user: string) => Promise<any>> = {
  async hello(_args, user) {
    return { user, areas: AREAS };
  },

  async changePin([newPin]) {
    const p = String(newPin || '').trim();
    if (p.length < 4 || p.length > 20) throw new Error('Ang PIN ay dapat 4 hanggang 20 characters.');
    await db.from('sb_settings').upsert({ key: 'app_pin', value: p });
    return { ok: true };
  },

  async saveCalendar([rawUrl, rawLabel, removeUrl]) {
    const cfg = await readCalConfig();
    if (removeUrl) {
      cfg.list = (cfg.list || []).filter(x => x.url !== removeUrl);
      if (cfg.activeUrl === removeUrl) cfg.activeUrl = cfg.list[0]?.url || '';
    } else {
      const url = String(rawUrl || '').trim();
      cfg.activeUrl = url;
      if (url) {
        const label = String(rawLabel || '').trim() || ('Calendar ' + ((cfg.list?.length || 0) + 1));
        const idx = (cfg.list || []).findIndex(x => x.url === url);
        if (idx >= 0) { if (rawLabel) cfg.list[idx].label = label; }
        else cfg.list = [{ label, url }, ...(cfg.list || [])].slice(0, 10);
      }
    }
    await db.from('sb_settings').upsert({ key: 'calendar_config', value: JSON.stringify(cfg) });
    return cfg;
  },

  async getCalendar([overrideUrl]) {
    const cfg = await readCalConfig();
    const url = String(overrideUrl || cfg.activeUrl || '').trim();
    let events: any[] = [], isIcs = false, icsError = '';
    if (url && (/\.ics(\?|$)/i.test(url) || /\/ical\//i.test(url))) {
      isIcs = true;
      try {
        const res = await fetch(url, { headers: { 'User-Agent': 'SecondBrain/4.1' } });
        if (!res.ok) throw new Error('HTTP ' + res.status + ' — siguraduhing Secret iCal address o Public iCal ang URL.');
        const txt = await res.text();
        if (!txt.includes('BEGIN:VCALENDAR')) throw new Error('Hindi valid na .ics calendar feed ang URL.');
        events = parseIcsEvents(txt);
      } catch (e: any) {
        icsError = e.message || String(e);
      }
    }
    return { ...cfg, activeUrl: url, isIcs, events, icsError };
  },

  async getDashboard() {
    const now = manilaNow();
    const t = now.ymd;
    const in7 = addDays(t, 7);
    const [{ data: tRows }, { data: cRows }, { data: pRows }] = await Promise.all([
      db.from('tasks').select('*').in('status', ['open', 'waiting']),
      db.from('captures').select('id, created_at, source, summary, original, status, by_user').eq('status', 'pending').order('created_at', { ascending: false }),
      db.from('people').select('name, email')
    ]);
    const tasks = (tRows || []).map(mapTask);
    const byDue = (a: any, b: any) => (a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : 1;
    const open = tasks.filter(x => x.kind === 'task' && x.status === 'open');
    const waiting = tasks.filter(x => x.kind === 'delegated' && x.status === 'waiting').sort(byDue);
    return {
      today: t, areas: AREAS, todayLabel: now.label,
      people: pRows || [],
      pending: (cRows || []).map(c => ({
        id: c.id, createdAt: fmtManila(c.created_at), source: c.source,
        summary: c.summary, original: String(c.original || '').slice(0, 160), by: c.by_user || ''
      })),
      needsVerify: waiting.filter(x => x.dueDate && x.dueDate <= t),
      overdue: open.filter(x => x.dueDate && x.dueDate < t).sort(byDue),
      dueToday: open.filter(x => x.dueDate === t),
      upcoming: open.filter(x => x.dueDate > t && x.dueDate <= in7).sort(byDue),
      noDate: open.filter(x => !x.dueDate),
      waiting
    };
  },

  async getLibrary() {
    const [{ data: tRows }, { data: cRows }] = await Promise.all([
      db.from('tasks').select('*').order('created_at', { ascending: false }).limit(500),
      db.from('captures').select('id, created_at, source, summary, original, status, file_url, by_user')
        .neq('status', 'discarded').order('created_at', { ascending: false }).limit(300)
    ]);
    return {
      tasks: (tRows || []).map(mapTask),
      captures: (cRows || []).map(mapCapture),
      areas: AREAS
    };
  },

  async processCapture([rawText], user) {
    const text = String(rawText || '').trim().slice(0, 20000);
    if (!text) throw new Error('Walang laman ang note.');
    const id = newId('C'), now = manilaNow();
    // Run DB insert and AI extraction IN PARALLEL for instant response!
    const insertP = db.from('captures').insert({
      id, source: 'text', original: text, status: 'pending', by_user: user
    });
    let ai: any;
    try {
      ai = tidy(await callGemini([{ text: rulesPrompt(now.longDay, 'typed note') + `\n\nINPUT:\n"""${text}"""` }], itemSchema(false)));
    } catch (e: any) {
      ai = { summary: '', items: [], error: e.message };
    }
    await insertP;
    await db.from('captures').update({ summary: ai.summary || '', ai_json: ai }).eq('id', id);
    return buildCard(id, text, ai, { source: 'text' });
  },

  async processAudio([b64, rawMime, seconds], user) {
    if (!b64) throw new Error('Walang audio na natanggap.');
    const cleanMime = String(rawMime || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const bytes = b64ToBytes(b64);
    const id = newId('C'), now = manilaNow();
    const ext = cleanMime.includes('mp4') || cleanMime.includes('m4a') ? 'm4a' : cleanMime.includes('wav') ? 'wav' : cleanMime.includes('ogg') ? 'ogg' : 'webm';
    const path = `${now.ymd}/${id}.${ext}`;

    // Upload audio to Supabase Storage AND run AI transcription IN PARALLEL!
    const uploadP = (async () => {
      const { error } = await db.storage.from('voice-notes').upload(path, bytes, { contentType: cleanMime, upsert: true });
      if (error) return '';
      return db.storage.from('voice-notes').getPublicUrl(path).data.publicUrl || '';
    })();

    const aiP = (async () => {
      try {
        // If GROQ_API_KEY is set, Whisper transcribes in ~0.5s, then Gemini extracts text in ~1s!
        const fastTxt = await tryGroqWhisper(bytes, cleanMime);
        if (fastTxt) {
          const ex = tidy(await callGemini([{ text: rulesPrompt(now.longDay, 'voice recording') + `\n\nINPUT:\n"""${fastTxt}"""` }], itemSchema(false)));
          return { ...ex, transcript: fastTxt };
        }
        // Otherwise Gemini natively transcribes + extracts compressed audio in one single shot (~2-3s)!
        return tidy(await callGemini([
          { inlineData: { mimeType: cleanMime, data: b64 } },
          { text: rulesPrompt(now.longDay, 'voice recording') +
            '\n\nThe input is the AUDIO above. First write "transcript": a faithful transcript in the language actually spoken ' +
            '(do NOT translate; keep Taglish as spoken; drop fillers like "ah", "uhm"). Then extract the items from that transcript.' }
        ], itemSchema(true)));
      } catch (e: any) {
        return { transcript: '', summary: '', items: [], error: e.message };
      }
    })();

    const [fileUrl, ai] = await Promise.all([uploadP, aiP]);
    const transcript = String(ai.transcript || '').trim();
    const displayOrig = transcript || `(voice ${seconds || '?'}s — hindi na-transcribe)`;

    await db.from('captures').insert({
      id, source: 'voice', original: displayOrig, summary: ai.summary || '',
      ai_json: ai, status: 'pending', file_url: fileUrl, by_user: user
    });

    return buildCard(id, transcript || '(Hindi na-transcribe ang audio — naka-save pa rin ang recording)', ai, { source: 'voice', fileUrl });
  },

  async getCapture([id]) {
    const { data: c } = await db.from('captures').select('*').eq('id', id).maybeSingle();
    if (!c) throw new Error('Hindi makita ang capture.');
    return buildCard(c.id, c.original, c.ai_json || { summary: c.summary, items: [] }, { source: c.source, fileUrl: c.file_url });
  },

  async retryCapture([id]) {
    const { data: c } = await db.from('captures').select('*').eq('id', id).maybeSingle();
    if (!c) throw new Error('Hindi makita ang capture.');
    const now = manilaNow();
    let ai: any, newOrig = c.original;
    if (c.source === 'voice' && c.file_url) {
      const r = await fetch(c.file_url);
      const buf = new Uint8Array(await r.arrayBuffer());
      const mime = (r.headers.get('content-type') || 'audio/webm').split(';')[0];
      let bin = '';
      for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
      const b64 = btoa(bin);
      try {
        ai = tidy(await callGemini([
          { inlineData: { mimeType: mime, data: b64 } },
          { text: rulesPrompt(now.longDay, 'voice recording') + '\n\nTranscribe into "transcript" and extract items.' }
        ], itemSchema(true)));
        if (ai.transcript) newOrig = String(ai.transcript).trim();
      } catch (e: any) {
        ai = { summary: '', items: [], error: e.message };
      }
    } else {
      try {
        ai = tidy(await callGemini([{ text: rulesPrompt(now.longDay, 'typed note') + `\n\nINPUT:\n"""${c.original}"""` }], itemSchema(false)));
      } catch (e: any) {
        ai = { summary: '', items: [], error: e.message };
      }
    }
    await db.from('captures').update({ original: newOrig, summary: ai.summary || '', ai_json: ai }).eq('id', id);
    return buildCard(id, newOrig, ai, { source: c.source, fileUrl: c.file_url });
  },

  async confirmCapture([captureId, items], user) {
    const rows: any[] = [];
    const owners = new Set<string>();
    for (const it of (items || [])) {
      if (it.include === false || !String(it.title || '').trim()) continue;
      const kind = ['task', 'delegated', 'idea', 'note'].includes(it.kind) ? it.kind : 'note';
      const owner = kind === 'delegated' ? String(it.owner || '').trim() : '';
      if (owner) owners.add(owner);
      rows.push({
        id: newId('T'), capture_id: captureId, kind, title: String(it.title).trim(),
        owner, due_date: cleanDate(it.dueDate),
        priority: it.priority === 'normal' ? '' : (it.priority || ''),
        area: AREAS.includes(it.area) ? it.area : (kind === 'idea' ? 'Ideas and Future Projects' : 'Inbox'),
        status: statusFor(kind), verify: kind === 'delegated' ? 'yes' : 'no',
        verified: '', flags: it.flags || '', by_user: user
      });
    }
    if (rows.length) await db.from('tasks').insert(rows);
    for (const name of owners) {
      await db.from('people').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true });
    }
    await db.from('captures').update({ status: 'confirmed' }).eq('id', captureId);
    return { saved: rows.length };
  },

  async discardCapture([captureId]) {
    await db.from('captures').update({ status: 'discarded' }).eq('id', captureId);
    return true;
  },

  async updateTask([id, patch]) {
    const row: any = {};
    if ('title' in patch) row.title = patch.title;
    if ('owner' in patch) row.owner = patch.owner;
    if ('dueDate' in patch) row.due_date = cleanDate(patch.dueDate);
    if ('priority' in patch) row.priority = patch.priority;
    if ('area' in patch) row.area = patch.area;
    if ('verified' in patch) row.verified = patch.verified;
    if ('kind' in patch) {
      row.kind = patch.kind;
      if (!patch.status) row.status = statusFor(patch.kind);
      row.verify = patch.kind === 'delegated' ? 'yes' : 'no';
    }
    if ('status' in patch) {
      row.status = patch.status;
      row.done_at = patch.status === 'done' ? new Date().toISOString() : null;
    }
    await db.from('tasks').update(row).eq('id', id);
    return true;
  },

  async deleteTask([id]) {
    await db.from('tasks').delete().eq('id', id);
    return true;
  },

  async setPersonEmail([name, email]) {
    const n = String(name || '').trim(), e = String(email || '').trim();
    if (!n) throw new Error('Walang pangalan.');
    if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('Mali ang format ng email.');
    await db.from('people').upsert({ name: n, email: e }, { onConflict: 'name' });
    return true;
  },

  async draftFollowUp([taskId]) {
    const { data: t } = await db.from('tasks').select('*').eq('id', taskId).maybeSingle();
    if (!t) throw new Error('Hindi makita ang task.');
    const { data: p } = await db.from('people').select('email').ilike('name', t.owner || '').maybeSingle();
    const to = p?.email || '';
    const now = manilaNow();
    const out = await callGemini([{
      text: `Write a short, polite, professional follow-up message from a school administrator in the Philippines
to ${t.owner || 'a staff member'} about this delegated task: "${t.title}"${t.due_date ? ' (due ' + t.due_date + ')' : ''}.
Today is ${now.longDay}. Use friendly Filipino-English (Taglish) workplace tone. Max 70 words.
Ask for a status update. No placeholders. No signature name.`
    }], { type: 'OBJECT', properties: { subject: { type: 'STRING' }, body: { type: 'STRING' } }, required: ['subject', 'body'] });
    const mailto = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(out.subject)}&body=${encodeURIComponent(out.body)}`;
    return { to, subject: out.subject, body: out.body, url: mailto };
  },

  async ask([rawQ]) {
    const question = String(rawQ || '').trim();
    if (!question) throw new Error('Walang tanong.');
    const now = manilaNow();
    const [{ data: tRows }, { data: cRows }] = await Promise.all([
      db.from('tasks').select('*').order('created_at', { ascending: false }).limit(400),
      db.from('captures').select('*').neq('status', 'discarded').order('created_at', { ascending: false }).limit(300)
    ]);
    const tasks = (tRows || []).map(mapTask);
    const caps = (cRows || []).map(mapCapture);
    const lines = tasks.map(x =>
      `[${x.id}] TASK kind=${x.kind} status=${x.status} title="${x.title}" owner=${x.owner || '-'} ` +
      `due=${x.dueDate || '-'} area=${x.area} verified=${x.verified || 'no'} created=${x.createdAt.slice(0, 10)} fromNote=${x.captureId}`
    );
    caps.forEach(c => lines.push(
      `[${c.id}] NOTE source=${c.source} created=${c.createdAt.slice(0, 10)} text="${c.original.replace(/\s+/g, ' ').slice(0, 700)}"`
    ));

    const answer = await callGemini([{
      text: `You are the "Ask" assistant of SECOND BRAIN, the personal memory app of a school administrator in Cavite, Philippines.
Today is ${now.longDay} (Asia/Manila).
RULES:
- Answer ONLY from the RECORDS below. Never use outside knowledge, never invent.
- After every fact, cite the record ID in square brackets, e.g. [T-1a2b3c4d] or [C-9f8e7d6c].
- If the records do not contain the answer, say: "Wala akong record niyan."
- Reply in the same language the user used (English, Filipino or Taglish). Be short; use bullet points for lists.

RECORDS:
${lines.join('\n') || '(no records yet)'}

QUESTION: ${question}`
    }]);

    const ids = Array.from(new Set(String(answer).match(/[TC]-[a-f0-9]{8}/g) || []));
    const tMap: any = {}, cMap: any = {};
    tasks.forEach(x => tMap[x.id] = x);
    caps.forEach(c => cMap[c.id] = c);
    const sources = ids.map(id => tMap[id]
      ? { id, type: 'task', text: tMap[id].title + (tMap[id].owner ? ' — ' + tMap[id].owner : '') + (tMap[id].dueDate ? ' (due ' + tMap[id].dueDate + ')' : '') }
      : cMap[id] ? { id, type: 'note', source: cMap[id].source, text: cMap[id].original.slice(0, 200), date: cMap[id].createdAt.slice(0, 10) } : null
    ).filter(Boolean);
    return { answer, sources };
  },

  async askAudio([b64, rawMime]) {
    const cleanMime = String(rawMime || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const bytes = b64ToBytes(b64);
    let q = await tryGroqWhisper(bytes, cleanMime);
    if (!q) {
      q = String(await callGemini([
        { inlineData: { mimeType: cleanMime, data: b64 } },
        { text: 'Transcribe this voice question verbatim in the language spoken (English, Filipino or Taglish). Do not translate. Output only the transcript text.' }
      ])).trim();
    }
    const r = await ACTIONS.ask([q], 'Me');
    return { ...r, question: q };
  }
};

/* ================================ HTTP SERVER ================================ */

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const body = await req.json();
    await checkPin(body.key);
    const user = String(body.user || 'Me').trim().slice(0, 30) || 'Me';
    const fn = ACTIONS[body.fn];
    if (!fn) throw new Error('Unknown action: ' + body.fn);
    const data = await fn(Array.isArray(body.args) ? body.args : [], user);
    return new Response(JSON.stringify({ ok: true, data }), {
      headers: { ...CORS, 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({
      ok: false, error: String(err?.message || err), code: err?.code || ''
    }), { headers: { ...CORS, 'Content-Type': 'application/json' } });
  }
});
