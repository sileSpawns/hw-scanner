// Înregistrarea sesiunilor de cameră: video + jurnalul a ce s-a detectat și când.
// Rămân doar pe telefon (IndexedDB), până le trimiți tu (Partajează → Drive / Fișiere) sau le ștergi.
// Folosite pentru a măsura și îmbunătăți viteza de detectare: clipul se rulează apoi cadru cu cadru
// (tools/serve.mjs + ?fakecam=…&step=0.5), iar jurnalul arată ce a văzut aplicația în magazin și după cât timp.

const DB_NAME = "hw-rec", STORE = "recs";

function idb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function run(mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(req?.result); };
    t.onerror = () => { db.close(); reject(t.error); };
    t.onabort = () => { db.close(); reject(t.error); };
  });
}
export const listRecs = async () => ((await run("readonly", (s) => s.getAll())) || []).sort((a, b) => b.id - a.id);
export const getRec = (id) => run("readonly", (s) => s.get(id));
export const deleteRec = (id) => run("readwrite", (s) => s.delete(id));
const putRec = (rec) => run("readwrite", (s) => s.put(rec));

// iPhone (Safari) înregistrează doar mp4; Chrome pe Android/calculator, de obicei webm
export function pickMime() {
  if (!window.MediaRecorder) return null;
  for (const m of ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch {}
  }
  return "";
}

export class SessionRecorder {
  constructor(stream, meta = {}) {
    const mime = pickMime();
    if (mime === null) throw new Error("MediaRecorder lipsește");
    this.t0 = performance.now();
    this.chunks = [];
    this.log = { start: new Date().toISOString(), ...meta, frames: [], dets: [] };
    // ~4 Mbit/s: un minut ≈ 30 MB, destul de clar pentru numele și numerele de pe cartonașe
    this.mr = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 4_000_000 });
    this.mime = this.mr.mimeType || mime || "video/mp4";
    this.mr.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.mr.start(1000);
    navigator.storage?.persist?.().catch(() => {}); // cere browserului să nu le șteargă singur
  }
  get t() { return +((performance.now() - this.t0) / 1000).toFixed(2); } // secunda din clip
  frame(info) { this.log.frames.push({ t: this.t, ...info }); }
  det(info) { this.log.dets.push({ t: this.t, ...info }); }
  async stop() {
    if (this.done) return null;
    this.done = true;
    const dur = this.t;
    await new Promise((r) => {
      this.mr.onstop = r;
      try { if (this.mr.state !== "inactive") this.mr.stop(); else r(); } catch { r(); }
      setTimeout(r, 3000);
    });
    const blob = new Blob(this.chunks, { type: this.mime.split(";")[0] });
    this.chunks = [];
    if (!blob.size || dur < 2) return null; // porniri scurte, din greșeală: nu le păstrăm
    const rec = { id: Date.now(), date: this.log.start, dur, mime: blob.type, size: blob.size, blob, log: this.log };
    await putRec(rec);
    return rec;
  }
}

export async function storageInfo() {
  try {
    const e = await navigator.storage.estimate();
    return { used: e.usage || 0, quota: e.quota || 0 };
  } catch { return null; }
}

// nume de fișier: hw-sesiune-2026-12-20_14-03-22
export function recName(rec) {
  const d = new Date(rec.date), p = (x) => String(x).padStart(2, "0");
  return `hw-sesiune-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

// după urcarea în Drive: păstrăm doar jurnalul și id-urile din Drive; video-ul se șterge de pe telefon
export async function markUploaded(id, drive) {
  const rec = await getRec(id);
  if (!rec) return;
  rec.drive = { ...drive, at: new Date().toISOString() };
  delete rec.blob;
  await putRec(rec);
}
