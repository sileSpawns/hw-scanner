import { createMatcher, analyze, castingOf, normName, similarity, lotYear } from "./match.js";
import { estimateSkew, prepCanvas } from "./vision.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

const LABEL_CLASS = { "SUPER TREASURE HUNT": "sth", "TREASURE HUNT": "th", "Căutat": "want" };
const LABEL_SHORT = { "SUPER TREASURE HUNT": "SUPER TH", "TREASURE HUNT": "TREASURE HUNT", "Căutat": "Căutat" };
const LABEL_RANK = { "SUPER TREASURE HUNT": 3, "TREASURE HUNT": 2, "Căutat": 1 };

let DB, M;
let years = new Set(store.get("hw.years", [2026, 2027]));
let soundOn = store.get("hw.sound", true);
let found = store.get("hw.found", []);

const state = { pass: 0, mode: "idle", worker: null, workerReady: null, stream: null, tracks: new Map(), alerted: new Map(), busy: false };

// ---------------- baza de date ----------------
async function loadDB() {
  setStatus("Încarc baza de date…");
  const res = await fetch("db.json");
  DB = await res.json();
  M = createMatcher(DB.cars);
  renderYears();
  renderHunt();
  renderFound();
  setStatus(`Bază: ${DB.cars.length} mașini · pregătit`);
}

// ---------------- OCR ----------------
function ensureWorker() {
  if (state.workerReady) return state.workerReady;
  state.workerReady = (async () => {
    setStatus("Încarc cititorul de text (prima dată ~10 MB)…");
    const w = await Tesseract.createWorker("eng", 1, {
      logger: (m) => {
        if (m.status && m.progress != null && m.status !== "recognizing text") setStatus(`Pregătesc OCR: ${Math.round(m.progress * 100)}%`);
      },
    });
    await w.setParameters({
      tessedit_pageseg_mode: "11", // text răzleț: potrivit pentru cartonașe
      // fără whitelist de caractere: în teste a stricat citirea lui „6/250” și a numelui
    });
    state.worker = w;
    return w;
  })();
  return state.workerReady;
}

// Treceri OCR (în modul live câte una pe cadru, pe rând). Din filmările de la raft:
// - imaginea se îndreaptă mereu după unghiul liniilor (estimateSkew): fără asta textul înclinat nu se citește deloc;
// - binarizarea standard (Otsu) a citit cel mai bine numele albastre pe alb;
// - canalul roșu dă cel mai mult contrast pentru albastru pe alb (cele mai multe nume citite în teste);
// - din când în când încercăm și textul vertical (cartonașe întoarse cu 90°; în teste -90° a adus nume noi).
const OCR_PASSES = [
  { side: 1600, mode: "red", tm: "0", turn: 0 },
  { side: 2000, mode: "gray", tm: "0", turn: 0 },
  { side: 2000, mode: "red", tm: "0", turn: -90 },
  { side: 1600, mode: "red", tm: "0", turn: 0 },
  { side: 2000, mode: "gray", tm: "0", turn: 0 },
  { side: 2000, mode: "red", tm: "0", turn: -90 },
  { side: 1600, mode: "red", tm: "0", turn: 0 },
  { side: 2000, mode: "red", tm: "0", turn: 90 },
];

async function ocr(canvas, tm = "0") {
  const w = await ensureWorker();
  if (state.tm !== tm) { await w.setParameters({ thresholding_method: tm }); state.tm = tm; }
  const { data } = await w.recognize(canvas);
  const pick = (a) => (a || []).filter((x) => x.confidence > 25).map((x) => ({ text: x.text, bbox: x.bbox }));
  return { words: pick(data.words), lines: pick(data.lines) };
}

// ---------------- cameră ----------------
async function startCamera() {
  unlockAudio();
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
  } catch (e) {
    setStatus("Nu am acces la cameră. Folosește „Fă o poză”, sau permite camera din Setări › Safari.");
    return;
  }
  const v = $("#video");
  v.srcObject = state.stream;
  await v.play().catch(() => {});
  $("#photo").hidden = true;
  v.hidden = false;
  $("#intro").hidden = true;
  $("#stopBtn").hidden = false;
  state.mode = "live";
  state.tracks.clear();
  ensureWorker();
  loop();
}

function stopCamera() {
  state.mode = "idle";
  state.stream?.getTracks().forEach((t) => t.stop());
  state.stream = null;
  $("#stopBtn").hidden = true;
  $("#intro").hidden = false;
  $("#overlay").innerHTML = "";
  setStatus("Oprit");
}

// Decupează exact ce vede utilizatorul (video e „cover”) și îl micșorează pentru OCR.
// Întâi „înghețăm” cadrul (createImageBitmap): desenatul direct din <video> pe o pânză citită de procesor
// a durat ~3,5 s pe cadru în teste, din bitmap ~0,15 s. Și unghiul, și OCR-ul folosesc astfel același cadru.
async function grabFrame() {
  const v = $("#video"), st = $("#stage");
  const vw = v.videoWidth, vh = v.videoHeight;
  if (!vw) return null;
  const sw = st.clientWidth, sh = st.clientHeight;
  const scale = Math.max(sw / vw, sh / vh);
  const cw = sw / scale, ch = sh / scale;
  const cx = (vw - cw) / 2, cy = (vh - ch) / 2;
  state.pass = (state.pass + 1) % OCR_PASSES.length;
  const pass = OCR_PASSES[state.pass];
  let src = v;
  try { src = await createImageBitmap(v); } catch {}
  const skew = estimateSkew(src, cx, cy, cw, ch);
  // opțional: o trecere cu „zoom” citește doar centrul mărit (încercat pe IMG_2693, n-a adus citiri noi; nefolosit)
  const z = pass.zoom || 1, zx = cw * (1 - z) / 2, zy = ch * (1 - z) / 2;
  const { canvas, backBox } = prepCanvas(src, cx + zx, cy + zy, cw * z, ch * z, pass.side, -skew + pass.turn, pass.mode);
  src.close?.();
  const toScreen = (b) => { const q = backBox(b); return { x0: (q.x0 + zx) * scale, x1: (q.x1 + zx) * scale, y0: (q.y0 + zy) * scale, y1: (q.y1 + zy) * scale }; };
  return { canvas, toScreen, tm: pass.tm };
}

async function loop() {
  if (state.mode !== "live") return;
  if (document.hidden || state.busy) { setTimeout(loop, 400); return; }
  const f = await grabFrame();
  if (!f) { setTimeout(loop, 200); return; }
  state.busy = true;
  const t0 = performance.now();
  try {
    const res = await ocr(f.canvas, f.tm);
    if (state.mode !== "live") return;
    const dets = analyze(res, M, years, yearBonus);
    if (window.__testLog) window.__testFrames = (window.__testFrames || 0) + 1;
    updateTracks(dets, f.toScreen, true);
    const n = [...state.tracks.values()].filter((t) => !t.stale).length;
    setStatus(`${((performance.now() - t0) / 1000).toFixed(1)} s/cadru · ${n ? n + " recunoscute" : "caut numărul „N/250”…"}`);
  } catch (e) {
    console.error(e);
    setStatus("Eroare OCR: " + e.message);
  } finally {
    state.busy = false;
    setTimeout(loop, 0); // nu requestAnimationFrame: acela se oprește când pagina nu e în față
  }
}

// ---------------- poză ----------------
async function scanPhoto(fileOrUrl) {
  unlockAudio();
  if (state.mode === "live") stopCamera();
  state.mode = "photo";
  const img = $("#photo");
  const url = typeof fileOrUrl === "string" ? fileOrUrl : URL.createObjectURL(fileOrUrl);
  img.src = url;
  await img.decode();
  img.hidden = false;
  $("#video").hidden = true;
  $("#intro").hidden = true;
  $("#overlay").innerHTML = "";
  state.tracks.clear();
  setStatus("Citesc poza…");

  const iw = img.naturalWidth, ih = img.naturalHeight;
  const st = $("#stage");
  const sw = st.clientWidth, sh = st.clientHeight;
  const s = Math.min(sw / iw, sh / ih); // imaginea e „contain”
  const ox = (sw - iw * s) / 2, oy = (sh - ih * s) / 2;

  const t0 = performance.now();
  window.__lastOCR = [];
  state.tracks.clear();
  let total = 0;
  const skew = estimateSkew(img, 0, 0, iw, ih);
  const passes = OCR_PASSES.filter((p, i) => OCR_PASSES.findIndex((q) => q.side === p.side && q.mode === p.mode && q.turn === p.turn) === i);
  for (const [i, pass] of passes.entries()) {
    setStatus(`Citesc poza… ${i + 1}/${passes.length}`);
    const { canvas: c, backBox } = prepCanvas(img, 0, 0, iw, ih, pass.side, -skew + pass.turn, pass.mode);
    const toScreen = (b) => { const q = backBox(b); return { x0: ox + q.x0 * s, x1: ox + q.x1 * s, y0: oy + q.y0 * s, y1: oy + q.y1 * s }; };
    const res = await ocr(c, pass.tm);
    window.__lastOCR.push(res); // pentru depanare
    updateTracks(analyze(res, M, years, yearBonus), toScreen, false);
  }
  const dets = [...state.tracks.values()];
  setStatus(`${((performance.now() - t0) / 1000).toFixed(1)} s · ${dets.length ? dets.length + " mașini recunoscute" : "nimic recunoscut: apropie-te ca numărul „N/250” să fie clar"}`);
}

// ---------------- etichete pe ecran ----------------
function displayLabel(det) {
  if (det.casting.label) return { label: det.casting.label, maybe: !det.sure };
  const alt = det.alternatives.filter((a) => a.label).sort((a, b) => LABEL_RANK[b.label] - LABEL_RANK[a.label])[0];
  return alt ? { label: alt.label, maybe: true, alt } : { label: null };
}

const weakRead = (t) => t.det.how === "număr" && !t.det.evidence && t.hits < 2;
function updateTracks(dets, toScreen, live) {
  const now = Date.now();
  const better = (a, b) => (a.sure !== b.sure ? a.sure : a.score >= b.score);
  const near = (a, b) => Math.hypot((a.x0 + a.x1 - b.x0 - b.x1) / 2, (a.y0 + a.y1 - b.y0 - b.y1) / 2) < 40;
  for (const d of dets) {
    const key = d.casting.key;
    const box = toScreen(d.box);
    // Același cartonaș citit diferit în alt cadru: păstrăm citirea mai sigură.
    let skip = false;
    for (const [k, o] of state.tracks) {
      // același cartonaș (aproape pe ecran) sau același nume citit în alt an: păstrăm citirea mai sigură
      if (k === key || (!near(o.box, box) && o.det.casting.k !== d.casting.k)) continue;
      if (better(d, o.det)) state.tracks.delete(k);
      else skip = true;
    }
    if (skip) continue;
    const t = state.tracks.get(key) || { first: now, hits: 0 };
    Object.assign(t, { det: d, box, seen: now, hits: t.hits + 1, stale: false });
    state.tracks.set(key, t);
    // un număr citit singur (fără nume sau serie) e des o citire greșită: îl credem abia din al doilea cadru
    if (weakRead(t)) continue;
    addToSession(d);
    maybeAlert(d);
    if (window.__testLog) window.__testLog.push({ t: +(TEST_VIDEO?.currentTime ?? 0).toFixed(1), y: d.casting.y, n: d.casting.n, name: d.casting.name, how: d.how, text: d.text, sure: d.sure, label: displayLabel(d).label, maybe: displayLabel(d).maybe, lot: session.year });
  }
  if (live) {
    for (const [k, t] of state.tracks) {
      if (now - t.seen > 4000) state.tracks.delete(k);
      else if (now - t.seen > 1500) t.stale = true;
    }
  }
  renderTags();
}

// Zona cartonașului pe ecran, estimată din poziția textului citit (ca un strat AR).
// Din poza reală RD-06: numărul „N/250” are ~1/18 din lățimea cartonașului și stă în colțul dreapta-sus.
function cardRegion(t, W, H) {
  const b = t.box;
  let r;
  if (t.det.how.startsWith("nume")) {
    // din poze reale: cartonașul are ~30-45 înălțimi de literă în lățime; numele poate fi citit doar parțial,
    // deci ne luăm după înălțimea textului, nu după lățimea lui
    const w = b.x1 - b.x0, h = b.y1 - b.y0, cx = (b.x0 + b.x1) / 2;
    const cw = Math.max(w * 1.4, h * 30);
    r = { x0: cx - cw / 2, x1: cx + cw / 2, y0: b.y1 - cw * 0.75, y1: b.y1 + h * 0.8 }; // doar mașina + numele: pe stand partea de sus e acoperită de cartonașul din față
  } else {
    const w = b.x1 - b.x0;
    r = { x0: b.x1 - 17.7 * w, x1: b.x1 + 0.4 * w, y0: b.y0 - 3.5 * w, y1: b.y0 + 14.8 * w };
  }
  return { x0: Math.max(0, r.x0), y0: Math.max(0, r.y0), x1: Math.min(W, r.x1), y1: Math.min(H, r.y1) };
}

function renderTags() {
  const ov = $("#overlay");
  const W = ov.clientWidth, H = ov.clientHeight;
  const top = $("#lotBar").hidden ? 70 : 124;
  const placed = [];
  const html = [];
  const list = [...state.tracks.entries()].sort((a, b) => a[1].box.y0 - b[1].box.y0);
  for (const [key, t] of list) {
    if (weakRead(t)) continue;
    const d = t.det, c = d.casting;
    const dl = displayLabel(d);
    const hot = !!dl.label; // verde = de interes (STH, TH, căutat, sau posibil rar); roșu = nu
    const reg = cardRegion(t, W, H);
    html.push(`<div class="hl ${hot ? "hl-ok" : "hl-no"} ${t.stale ? "stale" : ""}" style="left:${reg.x0}px;top:${reg.y0}px;width:${reg.x1 - reg.x0}px;height:${reg.y1 - reg.y0}px"></div>`);

    if (!hot) {
      // mașină fără interes: doar un cip mic în colțul zonei roșii
      html.push(`<div class="chip-no ${t.stale ? "stale" : ""}" data-key="${esc(key)}" style="left:${Math.max(4, reg.x0 + 6)}px;top:${Math.max(top, reg.y0 + 6)}px">#${c.n} ${esc(c.name)}${d.sure ? "" : "?"}</div>`);
      continue;
    }
    const cls = "l-" + LABEL_CLASS[dl.label];
    // TH/STH posibil doar într-un alt an al aceluiași nume (ex. Drift-Ender 2027 obișnuit / 2026 STH):
    // arătăm direct varianta rară, cu „sau” mașina obișnuită
    const rareAlt = dl.alt && dl.label !== "Căutat";
    const shown = rareAlt ? dl.alt : c;
    const others = rareAlt ? [c, ...d.alternatives.filter((a) => a !== dl.alt)] : d.alternatives;
    // eticheta mare, ancorată cu marginea dreaptă la marginea dreaptă a numărului, ca să nu iasă din ecran
    // număr citit: eticheta sub numărul din colț; nume citit: eticheta deasupra numelui (peste mașină)
    const byName = d.how.startsWith("nume");
    const x = byName ? Math.max(8, W - Math.min(W, (t.box.x0 + t.box.x1) / 2 + 140)) : Math.max(8, W - t.box.x1);
    let y = Math.min(Math.max(top, byName ? t.box.y0 - 78 : t.box.y1 + 8), H - 70);
    for (const p of placed) if (Math.abs(p.x - x) < 200 && Math.abs(p.y - y) < 70) y = p.y + 72;
    placed.push({ x, y });
    const alts = others.length ? `<div class="t2 maybe">sau: ${esc(others.slice(0, 2).map((a) => a.name + " (" + a.y + ")").join(", "))}</div>` : "";
    html.push(`<div class="tag ${cls} ${t.stale ? "stale" : ""}" data-key="${esc(key)}" style="right:${x}px;top:${y}px">
      ${shown.img ? `<img src="${esc(shown.img)}" alt="" loading="lazy">` : `<div class="noimg"></div>`}
      <div>
        <div class="t1">${esc(shown.name)}${d.sure ? "" : "?"}</div>
        <div class="t2">${shown.y} · #${shown.n}/250 · ${esc(shown.s)} ${shown.sn ? shown.sn + "/" + shown.st : ""}</div>
        ${alts}
        ${(() => { const rare = dl.label !== "Căutat"; const m = dl.maybe && !rare; return `<span class="b ${m ? "b-maybe" : "b-" + LABEL_CLASS[dl.label]}">${m ? "Posibil " : ""}${esc(LABEL_SHORT[dl.label])}${dl.maybe && rare ? " · verifică" : ""}</span>`; })()}
      </div></div>`);
  }
  ov.innerHTML = html.join("");
}

$("#overlay").addEventListener("click", (e) => {
  const tag = e.target.closest(".tag, .chip-no");
  if (!tag) return;
  const t = state.tracks.get(tag.dataset.key);
  if (t) openSheet(t.det.casting, t.det.alternatives);
});

// ---------------- alerte ----------------
let audio;
function unlockAudio() {
  try { if (!state.speechReady && window.speechSynthesis) { speechSynthesis.speak(new SpeechSynthesisUtterance("")); state.speechReady = true; } } catch {}
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch {}
}
function beep(freqs, dur = 0.12) {
  if (!soundOn || !audio) return;
  let t = audio.currentTime;
  for (const f of freqs) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = "square"; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur + 0.02);
    t += dur + 0.04;
  }
}
function say(text) {
  if (!soundOn || !window.speechSynthesis) return;
  try { const u = new SpeechSynthesisUtterance(text); u.lang = "ro-RO"; speechSynthesis.speak(u); } catch {}
}
function maybeAlert(d) {
  const dl = displayLabel(d);
  if (!dl.label) return;
  const key = d.casting.key;
  if (Date.now() - (state.alerted.get(key) || 0) < 90000) return;
  state.alerted.set(key, Date.now());
  const kind = LABEL_CLASS[dl.label];
  const color = getComputedStyle(document.documentElement).getPropertyValue("--" + kind);
  const fl = $("#flash");
  fl.style.borderColor = color; fl.classList.add("go");
  setTimeout(() => fl.classList.remove("go"), 700);
  const tones = { sth: [880, 1175, 1568, 2093], th: [784, 1047, 1319], want: [700] }[kind];
  // TH/STH: alertă completă de fiecare dată, și când citirea e nesigură sau poate fi mașina obișnuită
  // (verificarea „dud sau nu” o face omul). Doar „Căutat” nesigur primește alertă scurtă.
  const rare = kind === "sth" || kind === "th";
  beep(dl.maybe && !rare ? tones.slice(0, 2) : tones);
  navigator.vibrate?.(kind === "want" ? 80 : [120, 60, 120]);
  if (rare) say(`${kind === "sth" ? "Super Treasure Hunt" : "Treasure Hunt"}: ${(dl.alt || d.casting).name}. Verifică!`);
  if (!dl.maybe) addFound(d.casting, dl.label);
  else pushRecent(dl.alt || d.casting, dl); // la citire nesigură arătăm varianta rară posibilă
}

function pushRecent(c, dl) {
  const r = $("#recent");
  const el = document.createElement("span");
  el.className = "b " + (dl.maybe && dl.label === "Căutat" ? "b-maybe" : "b-" + LABEL_CLASS[dl.label]);
  el.textContent = `#${c.n} ${c.name}`;
  r.prepend(el);
  while (r.children.length > 8) r.lastChild.remove();
}

// ---------------- găsite ----------------
function addFound(c, label) {
  pushRecent(c, { label });
  found = found.filter((f) => !(f.key === c.key && Date.now() - f.t < 3600000));
  found.unshift({ key: c.key, y: c.y, n: c.n, name: c.name, s: c.s, sn: c.sn, st: c.st, img: c.img, label, t: Date.now() });
  found = found.slice(0, 300);
  store.set("hw.found", found);
  renderFound();
}

function row(c, label, extra = "") {
  return `<button class="row" data-key="${esc(c.key || c.id)}">
    <div class="num">#${c.n}<small>${c.y}</small></div>
    ${c.img ? `<img src="${esc(c.img)}" alt="" loading="lazy">` : `<div class="noimg"></div>`}
    <div><div class="nm">${esc(c.name)}${c.v ? ` <span class="meta">(${esc(c.v)})</span>` : ""}</div>
    <div class="meta">${esc(c.s)} ${c.sn ? c.sn + "/" + c.st : ""}${extra}</div>
    ${label ? `<span class="b b-${LABEL_CLASS[label]}">${esc(LABEL_SHORT[label])}</span>` : ""}</div></button>`;
}

function renderFound() {
  $("#foundCount").textContent = found.length || "";
  const el = $("#foundList");
  if (!found.length) { el.innerHTML = `<p class="empty">Aici apar automat mașinile rare găsite la scanare.</p>`; return; }
  el.innerHTML = found.map((f) => row(f, f.label, ` · ${new Date(f.t).toLocaleString("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`)).join("");
}

// ---------------- vânătoare / căutare ----------------
function castingByKey(key) {
  const [y, n] = key.split("-").map(Number);
  const k = key.split("-").slice(2).join("-");
  const cars = M.cars.filter((c) => c.y === y && c.n === n && c.k === k);
  return cars.length ? castingOf(cars) : null;
}

function renderHunt() {
  const q = $("#q").value.trim();
  const el = $("#huntList");
  const pool = M.cars.filter((c) => years.has(c.y));
  if (!q) {
    const yrs = [...years].sort((a, b) => b - a);
    el.innerHTML = yrs.map((y) => {
      const sth = pool.filter((c) => c.y === y && c.sth).sort((a, b) => a.n - b.n);
      const th = pool.filter((c) => c.y === y && c.l === "TREASURE HUNT").sort((a, b) => a.n - b.n);
      return `<h3>${y}: Super Treasure Hunt (${sth.length})</h3>
        <p class="sub">Au același număr ca mașina obișnuită: la aceste numere caută flacăra aurie și roțile de cauciuc.</p>
        ${sth.map((c) => row({ ...c, key: `${c.y}-${c.n}-${c.k}` }, c.l, c.col ? ` · ${esc(c.col)}` : "")).join("")}
        <h3>${y}: Treasure Hunt (${th.length})</h3>
        <p class="sub">Număr propriu: dacă vezi numărul pe cartonaș, e TH.</p>
        ${th.map((c) => row({ ...c, key: `${c.y}-${c.n}-${c.k}` }, c.l)).join("")}`;
    }).join("") || `<p class="empty">Alege cel puțin un an (butonul „Ani” sus).</p>`;
    return;
  }
  let hits;
  if (/^\d{1,3}$/.test(q)) hits = pool.filter((c) => c.n === +q);
  else {
    const nq = normName(q);
    hits = pool.map((c) => ({ c, s: c.k.includes(nq) ? 1 : similarity(nq, c.k) })).filter((x) => x.s >= 0.7).sort((a, b) => b.s - a.s).map((x) => x.c);
  }
  hits = hits.slice(0, 60).sort((a, b) => b.y - a.y || a.n - b.n);
  el.innerHTML = hits.length ? hits.map((c) => row({ ...c, key: `${c.y}-${c.n}-${c.k}` }, c.l)).join("") : `<p class="empty">Nimic pentru „${esc(q)}” în anii aleși.</p>`;
}

for (const id of ["#huntList", "#foundList"]) {
  $(id).addEventListener("click", (e) => {
    const r = e.target.closest(".row");
    if (!r) return;
    const c = castingByKey(r.dataset.key);
    if (c) openSheet(c, []);
  });
}
$("#q").addEventListener("input", renderHunt);

// ---------------- fișa mașinii ----------------
function openSheet(c, alternatives) {
  const sth = c.cars.find((x) => x.sth);
  const th = c.cars.find((x) => x.l === "TREASURE HUNT");
  const variants = c.cars.filter((x) => !x.sth);
  const notes = [];
  if (th) notes.push(`<div class="note th"><b>Treasure Hunt.</b> Pe carton, în spatele mașinii, e flacăra în cerc (argintie). ${th.col ? "Culoare: " + esc(th.col) + "." : ""}</div>`);
  if (sth) notes.push(`<div class="note"><b>SUPER TH: verifică!</b> Numărul ${c.n}/250 din ${c.y} are și variantă Super Treasure Hunt. Verifică: flacără <b>aurie</b> în cerc pe carton, roți de cauciuc (Real Riders), vopsea Spectraflame, logo „TH” pe mașină.
    ${sth.col ? `<br>STH: ${esc(sth.col)}${sth.wh ? ", roți " + esc(sth.wh) : ""}.` : ""}</div>`);
  if (c.why) notes.push(`<div class="note" style="border-color:var(--want);background:#43a8ff1f">${esc(c.why)}</div>`);
  const fig = (x, cap) => `<figure>${x.img ? `<img src="${esc(x.img)}" alt="" loading="lazy">` : ""}<figcaption>${esc(cap)}</figcaption></figure>`;
  $("#sheetContent").innerHTML = `
    ${alternatives.length ? `<p class="hint">Am citit doar numărul, nu și numele. Nu e asta? Atinge mașina corectă:</p>
      <div class="list alts">${alternatives.map((a) => row(a, a.label)).join("")}</div>` : ""}
    ${c.label ? `<span class="b b-${LABEL_CLASS[c.label]}">${esc(LABEL_SHORT[c.label])}</span>` : ""}
    <h2>${esc(c.name)}</h2>
    ${c.img ? `<img class="big" src="${esc(c.img)}" alt="">` : ""}
    <dl class="facts">
      <dt>An</dt><dd>${c.y}</dd>
      <dt>Număr</dt><dd>${c.n}/250</dd>
      <dt>Serie</dt><dd>${esc(c.s)} ${c.sn ? c.sn + "/" + c.st : ""}</dd>
      <dt>Cod</dt><dd>${esc(variants.map((v) => v.toy).filter(Boolean).join(", ") || "–")}</dd>
    </dl>
    ${notes.join("")}
    ${variants.length + (sth ? 1 : 0) > 1 ? `<div class="variants">${variants.map((v) => fig(v, v.v || "Culoarea 1")).join("")}${sth ? fig(sth, "Super Treasure Hunt") : ""}</div>` : ""}
    <div class="acts">
      <button class="btn primary" id="addFoundBtn">+ Am găsit-o</button>
      <a class="btn ghost" href="https://hotwheels.fandom.com/wiki/Special:Search?query=${encodeURIComponent(c.name)}" target="_blank" rel="noopener">Pe wiki</a>
    </div>`;
  $("#addFoundBtn").onclick = () => { addFound(c, c.label); closeSheet(); };
  $("#sheetContent").querySelectorAll(".alts .row").forEach((r) => {
    r.onclick = () => { const a = alternatives.find((x) => x.key === r.dataset.key); if (a) openSheet(a, [c, ...alternatives.filter((x) => x !== a)]); };
  });
  $("#sheet").hidden = false;
}
function closeSheet() { $("#sheet").hidden = true; }

// ---------------- sesiunea de hunt (lotul) ----------------
// Fiecare nume citit sigur votează pentru toți anii în care există mașina cu acel nume
// (citit împreună cu numărul „N/250”: doar pentru anul acela). Pe un stand, mașinile sunt
// aproape toate din același an, deci anul comun iese repede în față, chiar dacă fiecare nume
// luat separat ar putea fi din 2-3 ani. Ne uităm doar la ultimele LOT_WINDOW nume, ca la
// trecerea la alt stand (alt an) lotul să se schimbe singur.
const LOT_WINDOW = 15;
let session = store.get("hw.session", null);
if (!session || !session.names || Date.now() - session.t > 12 * 3600 * 1000) session = newSession();
function newSession() { return { t: Date.now(), names: [], seen: [], rare: [], year: null }; }
// „Dud” = lot fără niciun TH/STH. Dacă am citit destule mașini și niciuna nu e TH/STH, îl semnalăm.
const DUD_MIN = 10;
function isDud() { return !!session.year && session.names.length >= DUD_MIN && !(session.rare || []).length; }
function saveSession() { session.t = Date.now(); store.set("hw.session", session); }
function lotState() { return lotYear(session.names.slice(-LOT_WINDOW), M); }

function yearBonus(y) {
  const recency = (y - 2024) * 0.01;
  if (session.year) return recency + (y === session.year ? 0.4 : 0);
  const { ranked, total } = lotState();
  const r = ranked.find((x) => x.y === y);
  return total ? recency + 0.3 * (r ? r.n : 0) / total : recency;
}

function addToSession(d) {
  const c = d.casting;
  let entry = null;
  if (!d.how.startsWith("nume") && d.confirmed) entry = { k: c.k, y: c.y };
  else if (d.how === "nume + serie" && d.nameClear) entry = { k: c.k, y: c.y }; // seria fixează anul
  else if (d.how === "nume" && d.nameClear) entry = { k: c.k };
  if (!entry) return;
  if (session.names.some((e) => e.k === entry.k)) {
    // același nume citit iar: dacă acum avem și anul exact, îl actualizăm
    if (entry.y) session.names.find((e) => e.k === entry.k).y = entry.y;
  } else session.names.push(entry);
  if (!session.seen.includes(c.key) && (entry.y || d.sure)) session.seen.push(c.key);
  const lbl = displayLabel(d).label;
  if ((lbl === "TREASURE HUNT" || lbl === "SUPER TREASURE HUNT") && !(session.rare ||= []).includes(c.key)) session.rare.push(c.key);
  const wasDud = isDud();
  const st = lotState();
  if (st.year && st.year !== session.year) {
    session.year = st.year;
    saveSession();
    announceLot(session.year);
  } else saveSession();
  if (!wasDud && isDud()) {
    beep([392, 330], 0.15);
    setStatus(`Posibil DUD: niciun TH/STH printre ${session.names.length} mașini citite`);
  }
  renderLotBar();
}

function lotLists(y) {
  const sth = M.cars.filter((c) => c.y === y && c.sth).sort((a, b) => a.n - b.n);
  const th = M.cars.filter((c) => c.y === y && c.l === "TREASURE HUNT").sort((a, b) => a.n - b.n);
  return { sth, th };
}

function announceLot(y) {
  window.__testLog?.push({ t: +(TEST_VIDEO?.currentTime ?? 0).toFixed(1), lotAnnounced: y, names: session.names.length });
  if (!years.has(y)) { years.add(y); store.set("hw.years", [...years]); renderYears(); renderHunt(); } // recunoaștem și mașinile anului lotului
  const { sth, th } = lotLists(y);
  beep([523, 659, 784, 1047], 0.1);
  if (soundOn && window.speechSynthesis) {
    try {
      const u = new SpeechSynthesisUtterance(`Lot din ${y}. Caută ${th.length} Treasure Hunt și ${sth.length} Super Treasure Hunt.`);
      u.lang = "ro-RO";
      speechSynthesis.speak(u);
    } catch {}
  }
  openLotSheet(y, true);
}

function renderLotBar() {
  const bar = $("#lotBar");
  const { ranked, total } = lotState();
  if (!total) { bar.hidden = true; return; }
  bar.hidden = false;
  const dist = `${total} nume · ` + ranked.slice(0, 3).map((r) => `${r.y}: ${r.n}`).join(" · ");
  if (session.year) {
    const { sth, th } = lotLists(session.year);
    const found = (session.rare || []).length;
    const tail = found ? `<b>${found} TH/STH găsite</b> · ` : isDud() ? `<b>posibil DUD</b> (0 TH/STH în ${session.names.length} mașini) · ` : "";
    bar.innerHTML = `<span class="ly">Lot ${session.year}</span><span class="ld">${tail}${sth.length} STH · ${th.length} TH de căutat · vezi lista ›</span>`;
  } else bar.innerHTML = `<span class="ly">Lot: aflu anul… (${total}/3)</span><span class="ld">${esc(dist)}</span>`;
}

function openLotSheet(y, fresh = false) {
  y = y || lotState().ranked[0]?.y || Math.max(...years);
  const { sth, th } = lotLists(y);
  const seen = new Set(session.seen);
  const mark = (c) => (seen.has(`${c.y}-${c.n}-${c.k}`) ? " · ✓ văzut în lot" : "");
  const st = lotState();
  const dist = st.total ? `${st.total} nume citite; se potrivesc cu ` + st.ranked.slice(0, 3).map((r) => `${r.y}: ${r.n}`).join(", ") : "";
  $("#sheetContent").innerHTML = `
    <h2>${fresh ? "Lotul e din " + y + "!" : "Lot din " + y}</h2>
    <p class="hint">${dist ? "Recunoscute până acum: " + esc(dist) + "." : "Încă nu am recunoscut nicio mașină."} Uită-te după numerele de mai jos.</p>
    ${isDud() ? `<div class="note"><b>Posibil DUD.</b> Am citit ${session.names.length} mașini din lot și niciuna nu e TH sau STH. Lotul poate fi fără mașini rare (sau au fost deja luate).</div>` : ""}
    <div class="acts"><button class="btn ghost" id="lotReset">Începe un lot nou</button></div>
    <div class="list lot">
      <h3>Super Treasure Hunt ${y} (${sth.length})</h3>
      <p class="sub">Același număr ca mașina obișnuită: verifică flacăra aurie, roțile de cauciuc, vopseaua Spectraflame.</p>
      ${sth.map((c) => row({ ...c, key: `${c.y}-${c.n}-${c.k}` }, c.l, (c.col ? " · " + esc(c.col) : "") + mark(c))).join("")}
      <h3>Treasure Hunt ${y} (${th.length})</h3>
      <p class="sub">Număr propriu: dacă vezi numărul pe raft, e TH.</p>
      ${th.map((c) => row({ ...c, key: `${c.y}-${c.n}-${c.k}` }, c.l, mark(c))).join("")}
    </div>`;
  $("#lotReset").onclick = () => { session = newSession(); saveSession(); renderLotBar(); closeSheet(); setStatus("Lot nou pornit"); };
  $("#sheetContent").querySelectorAll(".lot .row").forEach((r) => {
    r.onclick = () => { const c = castingByKey(r.dataset.key); if (c) openSheet(c, []); };
  });
  $("#sheet").hidden = false;
}
$("#lotBar").onclick = () => openLotSheet(session.year);
$("#sheetClose").onclick = closeSheet;
$("#sheet").addEventListener("click", (e) => { if (e.target.id === "sheet") closeSheet(); });

// ---------------- setări ani / sunet ----------------
function renderYears() {
  const all = DB.years;
  $("#yearsList").innerHTML = all.map((y) => `<button data-y="${y}" class="${years.has(y) ? "on" : ""}">${y}</button>`).join("");
  const ys = [...years].sort();
  $("#yearsBtn").textContent = "Ani: " + (ys.length ? ys.map((y) => "’" + String(y).slice(2)).join(" ") : "niciunul");
}
$("#yearsList").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-y]");
  if (!b) return;
  const y = +b.dataset.y;
  years.has(y) ? years.delete(y) : years.add(y);
  store.set("hw.years", [...years]);
  renderYears(); renderHunt();
});
$("#yearsBtn").onclick = () => { $("#yearsPop").hidden = !$("#yearsPop").hidden; };
$("#yearsClose").onclick = () => { $("#yearsPop").hidden = true; };
$("#soundOn").checked = soundOn;
$("#soundOn").onchange = (e) => { soundOn = e.target.checked; store.set("hw.sound", soundOn); unlockAudio(); };

$("#clearFound").onclick = (e) => {
  if (e.target.dataset.confirm) { found = []; store.set("hw.found", found); renderFound(); e.target.textContent = "Șterge lista"; delete e.target.dataset.confirm; return; }
  e.target.dataset.confirm = "1"; e.target.textContent = "Sigur? Apasă iar";
  setTimeout(() => { e.target.textContent = "Șterge lista"; delete e.target.dataset.confirm; }, 3000);
};

// ---------------- taburi ----------------
document.querySelectorAll(".tabs button").forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + b.dataset.tab));
    if (b.dataset.tab !== "scan" && state.mode === "live") stopCamera();
  };
});

// ---------------- pornire ----------------
function setStatus(s) { $("#status").textContent = s; }
$("#startBtn").onclick = startCamera;
$("#stopBtn").onclick = stopCamera;
for (const id of ["#photoInput", "#photoInput2"]) {
  $(id).addEventListener("change", (e) => { const f = e.target.files[0]; if (f) scanPhoto(f); e.target.value = ""; });
}

if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});

await loadDB();
renderLotBar();
const params = new URLSearchParams(location.search);
const test = params.get("test");
if (test) scanPhoto(test);

// Mod de test (doar local): ?fakecam=/_test/clip.mp4&rate=0.25 folosește un clip filmat în magazin
// în locul camerei, pornind de la o sesiune curată, și ține jurnalul în window.__testLog.
var TEST_VIDEO = null;
const fake = params.get("fakecam");
if (fake && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  session = newSession(); saveSession(); renderLotBar();
  found = []; store.set("hw.found", found); renderFound();
  window.__testLog = [];
  TEST_VIDEO = document.createElement("video");
  Object.assign(TEST_VIDEO, { src: fake, muted: true, playsInline: true });
  navigator.mediaDevices.getUserMedia = async () => {
    await TEST_VIDEO.play();
    TEST_VIDEO.playbackRate = +(params.get("rate") || 0.25);
    TEST_VIDEO.onended = () => {
      window.__testDone = true; stopCamera();
      // serverul local (tools/serve.mjs, HW_OUT_DIR) salvează jurnalul pentru comparații între versiuni
      const name = (params.get("save") || fake.split("/").pop().replace(/\.\w+$/, "")) + ".json";
      fetch("/_save/live_" + name, { method: "POST", body: JSON.stringify({ clip: fake, frames: window.__testFrames, lot: session.year, names: session.names, rare: session.rare, log: window.__testLog }, null, 1) }).catch(() => {});
    };
    return TEST_VIDEO.captureStream();
  };
  startCamera();
}
