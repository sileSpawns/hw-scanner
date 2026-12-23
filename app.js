import { createMatcher, analyze, castingOf, normName, similarity, lotYear, readCollectionNumber, readSeriesNumber, shelfCases, shelfCasesSplit } from "./match.js";
import { estimateSkew, prepCanvas, colorSig, sigSimilarity, createMotion } from "./vision.js";
import { SessionRecorder, listRecs, getRec, deleteRec, storageInfo, recName, markUploaded } from "./rec.js";
import { loadPremium, renderSeries, searchPremium, premiumRows, premiumSheetHtml, analyzePremium, setChase } from "./premium.js";
import * as PREM from "./premium.js";
import { driveConfigured, driveConnected, driveWanted, connectDrive, disconnectDrive, prepareDrive, uploadRecording } from "./drive.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

const LABEL_CLASS = { "SUPER TREASURE HUNT": "sth", "TREASURE HUNT": "th", "Căutat": "want", CHASE: "chase", RLC: "rlc", "ELITE 64": "rlc" };
const LABEL_SHORT = { "SUPER TREASURE HUNT": "SUPER TH", "TREASURE HUNT": "TREASURE HUNT", "Căutat": "Chase", CHASE: "CHASE", RLC: "RLC", "ELITE 64": "ELITE 64" };
const LABEL_RANK = { "SUPER TREASURE HUNT": 3, "TREASURE HUNT": 2, "Căutat": 1 };

let DB, M;
let years = new Set(store.get("hw.years", [2026, 2027]));
let recOn = store.get("hw.rec", true); // fiecare sesiune de cameră e înregistrată (rămâne pe telefon)
let found = store.get("hw.found", []);

const state = { pass: 0, mode: "idle", workerReady: null, stream: null, tracks: new Map(), ptracks: new Map(), alerted: new Map(), mo: { x: 0, y: 0 }, moR: { x: 0, y: 0 } };

// ---------------- baza de date ----------------
async function loadDB() {
  setStatus("Încarc baza de date…");
  const res = await fetch("db.json");
  DB = await res.json();
  M = createMatcher(DB.cars);
  renderYears();
  renderHunt();
  renderFound();
  setStatus(`Gata · ${DB.cars.length.toLocaleString("ro-RO")} mașini în bază`);
  loadPrices();
  loadPremium().then((pj) => { setStatus(`Gata · ${(DB.cars.length + pj.cars.length).toLocaleString("ro-RO")} mașini în bază`); renderHunt(); }).catch(() => {});
}

// ---------------- OCR ----------------
// Mai mulți cititori OCR în paralel (fiecare e un Web Worker separat, pe alt nucleu al telefonului):
// cât timp unul citește un cadru, următorul cadru e deja în lucru la altul => de ~2× mai multe cadre pe secundă.
// &workers=1 în URL: un singur cititor, ca înainte (pentru comparații).
const POOL_N = Math.max(1, Math.min(3, +new URLSearchParams(location.search).get("workers") || 2));
const pool = []; // { w, tm, busy }
async function makeWorker(first) {
  const w = await Tesseract.createWorker("eng", 1, first ? {
    logger: (m) => {
      if (m.status && m.progress != null && m.status !== "recognizing text") setStatus(`Pregătesc OCR: ${Math.round(m.progress * 100)}%`);
    },
  } : {});
  await w.setParameters({
    tessedit_pageseg_mode: "11", // text răzleț: potrivit pentru cartonașe
    // fără whitelist de caractere: în teste a stricat citirea lui „6/250” și a numelui
  });
  return { w, tm: null, busy: false };
}
function ensureWorker() {
  if (state.workerReady) return state.workerReady;
  setStatus("Încarc cititorul de text (prima dată ~10 MB)…");
  state.workerReady = makeWorker(true).then((e) => { pool.push(e); return e; });
  // ceilalți pornesc după primul (fișierele OCR sunt deja în cache), ca să nu încetinească prima pornire
  state.workerReady.then(async () => {
    for (let i = 1; i < POOL_N; i++) { try { pool.push(await makeWorker(false)); } catch (e) { console.warn("cititor OCR suplimentar indisponibil", e); break; } }
  });
  return state.workerReady;
}

// Treceri OCR (în modul live câte una pe cadru, pe rând). Din filmările de la raft:
// - imaginea se îndreaptă mereu după unghiul liniilor (estimateSkew): fără asta textul înclinat nu se citește deloc;
// - binarizarea standard (Otsu) a citit cel mai bine numele albastre pe alb;
// - canalul roșu dă cel mai mult contrast pentru albastru pe alb (cele mai multe nume citite în teste);
// - din când în când încercăm și textul vertical (cartonașe întoarse cu 90°; în teste -90° a adus nume noi);
// - numărul „N/250” e ALB pe albastru: îl citește doar trecerea inversată („inv”) cu binarizare locală (Sauvola, tm 2);
//   pe IMG_2698 a citit 13/250, 105/250, 84/250, unde celelalte treceri nu citeau nimic.
// - viteză (23.12.2026): cele mai multe treceri primesc imagini la 0,65 din mărimea de înainte (1040/1300 în loc de
//   1600/2000), deci un cadru durează ~35% mai puțin; numele (~28 px înălțime) se citesc la fel. Două treceri rămân mari:
//   „inv” (cifrele albe „N/250”, cel mai mic text) și o trecere „gray” (nume mici, raft văzut de departe/de jos).
//   Timp real, rate 0.25, înainte → acum: v2691 54 → 84 cadre, aceleași 16 mașini, mai repede (Punk Rod 1,4 → 0,9 s);
//   v2749 97 → 144 cadre, 7 → 10 mașini sigure; v2698 28 → 37 cadre, 6 → 8 mașini. Totul la 0,65 pierdea nume pe v2698.
// - treceri rotite (23.12.2026): pe 3 clipuri, -90° n-a găsit nicio mașină în 57 de cadre, +90° una (o citire), deși luau
//   3 din 8 cadre. Acum au un singur loc în ciclu (ROT_SLOT, pe rând -90° / +90°); dacă una găsește ceva (telefon sau
//   cartonașe culcate), primesc mai multe locuri timp de ROT_BOOST_MS.
const OCR_PASSES = [
  { side: 1040, mode: "red", tm: "0", turn: 0 },
  { side: 2000, mode: "inv", tm: "2", turn: 0 },
  { side: 1300, mode: "gray", tm: "0", turn: 0 },
  { side: 1040, mode: "red", tm: "0", turn: 0 }, // în ROT_BOOST_MS: trecere rotită
  { side: 2000, mode: "gray", tm: "0", turn: 0 },
  { side: 1040, mode: "red", tm: "0", turn: 0 },
  { side: 1300, mode: "gray", tm: "0", turn: 0 }, // în ROT_BOOST_MS: trecere rotită
  null, // ROT_SLOT
];
const ROT_PASSES = [{ side: 1300, mode: "red", tm: "0", turn: -90 }, { side: 1300, mode: "red", tm: "0", turn: 90 }];
const ROT_SLOT = 7, ROT_BOOST_SLOTS = [3, 6], ROT_BOOST_MS = 10000;
function nextPass() {
  state.pass = (state.pass + 1) % OCR_PASSES.length;
  const boost = performance.now() < (state.rotBoost || 0);
  if (state.pass === ROT_SLOT || (boost && ROT_BOOST_SLOTS.includes(state.pass))) {
    state.rotI = ((state.rotI ?? -1) + 1) % ROT_PASSES.length;
    return { ...ROT_PASSES[state.rotI], id: "r" + ROT_PASSES[state.rotI].turn };
  }
  return { ...OCR_PASSES[state.pass], id: state.pass };
}

// Imaginea ajunge la cititor ca PGM (octeții gri, fără compresie) în loc de PNG: tesseract.js codează altfel
// fiecare cadru în PNG pe firul principal și îl decodează în worker. Cerem doar cuvintele/rândurile (fără hOCR/TSV,
// pe care nu le folosim). &fast=0 în URL: drumul vechi (pentru comparații).
const FAST_IO = new URLSearchParams(location.search).get("fast") !== "0";
const OCR_OUT = { text: false, blocks: true, hocr: false, tsv: false };
function toPGM(canvas) {
  if (canvas.pgm) return canvas.pgm; // făcut deja de prepCanvas, în bucla alb-negru
  const { width: w, height: h } = canvas;
  const px = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`);
  const out = new Uint8Array(head.length + w * h);
  out.set(head);
  for (let i = 0, j = head.length, n = w * h * 4; i < n; i += 4, j++) out[j] = px[i]; // imaginile OCR sunt deja gri: canalul R ajunge
  return out;
}
async function ocr(canvas, tm = "0", ent = null) {
  ent ||= await ensureWorker();
  ent.busy = true;
  let data;
  try {
    if (ent.tm !== tm) { await ent.w.setParameters({ thresholding_method: tm }); ent.tm = tm; }
    ({ data } = FAST_IO ? await ent.w.recognize(toPGM(canvas), {}, OCR_OUT) : await ent.w.recognize(canvas));
  } finally { ent.busy = false; }
  // numerele „N/250” și „N/5” au des încredere mică, dar forma lor e strictă: le păstrăm (un număr singur e crezut abia din al doilea cadru)
  const pick = (a) => (a || []).filter((x) => x.confidence > 25 || readCollectionNumber(x.text) || readSeriesNumber(x.text)).map((x) => ({ text: x.text, bbox: x.bbox }));
  return { words: pick(data.words), lines: pick(data.lines) };
}

// ---------------- cameră ----------------
// Pe iPhone, „camera din spate” implicită e una virtuală (dublă/triplă) care trece singură pe
// ultra-wide/macro când te apropii de raft. Alegem lentila principală (1x) și o ținem fixă.
// Etichetele sunt în limba telefonului („Back Camera”, „Back Ultra Wide Camera”, „Back Triple Camera”…).
const CAM_SPECIAL = /dual|triple|dubl|tripl|ultra|tele|wide|unghi|macro|depth|adâncime|tof|infra/i;
const CAM_FRONT = /front|față|fata|selfie|facetime|user/i;
const camSize = { width: { ideal: 1920 }, height: { ideal: 1080 } };
async function backCameras() {
  try {
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput" && d.label && !CAM_FRONT.test(d.label));
  } catch { return []; }
}
function camName(d) {
  return !d ? "Cam" : CAM_SPECIAL.test(d.label) ? (/ultra|unghi/i.test(d.label) ? "0.5x" : /tele/i.test(d.label) ? "Tele" : /dual|dubl|tripl|triple/i.test(d.label) ? "Auto" : "Cam") : "1x";
}
async function openStream(deviceId) {
  return navigator.mediaDevices.getUserMedia({
    video: deviceId ? { deviceId: { exact: deviceId }, ...camSize } : { facingMode: { ideal: "environment" }, ...camSize },
    audio: false,
  });
}
async function startCamera() {
  try {
    const saved = TEST_VIDEO ? null : store.get("hw.cam", null);
    state.stream = await openStream(saved).catch(() => openStream(null));
    if (!TEST_VIDEO) {
      // etichetele camerelor apar abia după ce avem permisiunea, deci alegem după prima pornire
      state.cams = await backCameras();
      const cur = state.stream.getVideoTracks()[0]?.getSettings().deviceId;
      const want = state.cams.find((d) => d.deviceId === saved) || state.cams.find((d) => !CAM_SPECIAL.test(d.label));
      if (want && want.deviceId !== cur) {
        state.stream.getTracks().forEach((t) => t.stop());
        state.stream = await openStream(want.deviceId).catch(() => openStream(null));
      }
      state.camId = state.stream.getVideoTracks()[0]?.getSettings().deviceId || want?.deviceId;
      $("#camBtn").hidden = state.cams.length < 2;
      $("#camBtn").textContent = camName(state.cams.find((d) => d.deviceId === state.camId));
    }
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
  state.ptracks.clear();
  state.frameIv = state.lastDone = 0;
  state.mo = { x: 0, y: 0 }; state.moR = { x: 0, y: 0 }; MOTION.reset();
  ensureWorker();
  loop();
  motionLoop();
  startRecording();
}

// ---------------- urmărirea mișcării între citiri ----------------
// OCR-ul dă poziții noi doar de câteva ori pe secundă și cu întârziere; între timp estimăm, la fiecare cadru video
// (~20/s), cât s-a mișcat imaginea și mutăm tot stratul cu dreptunghiuri/etichete cu atât (transform, fără redesenare).
// &motion=0 în URL: fără (comparații). În modul de test pas cu pas nu are sens (clipul sare 0,5 s): oprit.
const MOTION = createMotion();
const MOTION_ON = new URLSearchParams(location.search).get("motion") !== "0";
function motionTick() {
  const v = $("#video"), st = $("#stage");
  const vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || v.readyState < 2) return;
  const sw = st.clientWidth, sh = st.clientHeight;
  const scale = Math.max(sw / vw, sh / vh), cw = sw / scale, ch = sh / scale;
  const t0 = performance.now();
  const d = MOTION.step(v, (vw - cw) / 2, (vh - ch) / 2, cw, ch);
  if (window.__testLog) (window.__motionMs ||= []).push(+(performance.now() - t0).toFixed(1));
  if (!d) return;
  state.mo.x += d.dx * scale; state.mo.y += d.dy * scale;
  $("#overlay").style.transform = `translate3d(${(state.mo.x - state.moR.x).toFixed(1)}px,${(state.mo.y - state.moR.y).toFixed(1)}px,0)`;
}
function motionLoop() {
  if (!MOTION_ON || TEST_STEP) return;
  let last = 0;
  const v = $("#video");
  const tick = () => {
    if (state.mode !== "live") return;
    const now = performance.now();
    if (now - last >= 45 && !document.hidden) { last = now; try { motionTick(); } catch (e) { console.warn(e); } }
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(tick); else requestAnimationFrame(tick);
  };
  tick();
}

// ---------------- înregistrarea sesiunii ----------------
function startRecording() {
  if (!recOn || state.rec || !state.stream) return;
  if (TEST_VIDEO && new URLSearchParams(location.search).get("rec") !== "1") return; // în teste doar la cerere
  try {
    const cam = (state.cams || []).find((d) => d.deviceId === state.camId);
    state.rec = new SessionRecorder(state.stream, { cam: cam ? cam.label : null, years: [...years], screen: [innerWidth, innerHeight], passes: [...OCR_PASSES.filter(Boolean), ...ROT_PASSES] });
    $("#recDot").hidden = false;
  } catch (e) { console.warn("înregistrare indisponibilă", e); state.rec = null; }
}
function stopRecording() {
  const r = state.rec;
  state.rec = null;
  $("#recDot").hidden = true;
  if (!r) return;
  r.log.end = { lot: session.year, names: session.names.length, rare: session.rare || [], cases: shelfCases(session.cards || [], M).map((g) => g.y + g.cs) };
  r.stop().then((rec) => {
    if (rec) setStatus(`Sesiune înregistrată: ${Math.round(rec.dur)} s, ${(rec.size / 1048576).toFixed(0)} MB${driveConfigured() ? "" : " (Ani › Înregistrări)"}`);
    if (rec) uploadPending();
  }).catch((e) => setStatus("Nu am putut salva înregistrarea: " + e.message));
}
// aplicația ascunsă (iPhone oprește camera): salvăm ce s-a înregistrat; la revenire pornim o înregistrare nouă
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopRecording();
  else if (state.mode === "live") startRecording();
});

// „Cam”: trece la următoarea cameră din spate și o ține minte (implicit: lentila principală, 1x)
async function switchCamera() {
  const cams = state.cams || [];
  if (cams.length < 2 || state.mode !== "live") return;
  const i = cams.findIndex((d) => d.deviceId === state.camId);
  const next = cams[(i + 1) % cams.length];
  try {
    const s = await openStream(next.deviceId);
    stopRecording();
    state.stream?.getTracks().forEach((t) => t.stop());
    state.stream = s;
    state.camId = next.deviceId;
    store.set("hw.cam", next.deviceId);
    const v = $("#video");
    v.srcObject = s;
    await v.play().catch(() => {});
    state.tracks.clear();
    $("#camBtn").textContent = camName(next);
    setStatus(`Cameră: ${next.label}`);
    startRecording();
  } catch { setStatus("Nu pot porni camera aceea"); }
}
function stopCamera() {
  stopRecording();
  state.mode = "idle";
  state.stream?.getTracks().forEach((t) => t.stop());
  state.stream = null;
  $("#stopBtn").hidden = true;
  $("#camBtn").hidden = true;
  $("#intro").hidden = false;
  $("#overlay").innerHTML = "";
  setStatus("Oprit");
}

// Decupează exact ce vede utilizatorul (video e „cover”) și îl micșorează pentru OCR.
// Întâi „înghețăm” cadrul (createImageBitmap): desenatul direct din <video> pe o pânză citită de procesor
// a durat ~3,5 s pe cadru în teste, din bitmap ~0,15 s. Și unghiul, și OCR-ul folosesc astfel același cadru.
// &side=1.54 în URL: mărimile de dinainte de 23.12.2026 (comparații de viteză); trecerea „inv” rămâne la fel
const SIDE_K = +new URLSearchParams(location.search).get("side") || 1;
async function grabFrame() {
  const v = TEST_STEP ? TEST_VIDEO : $("#video"), st = $("#stage");
  const vw = v.videoWidth, vh = v.videoHeight;
  if (!vw) return null;
  const sw = st.clientWidth, sh = st.clientHeight;
  const scale = Math.max(sw / vw, sh / vh);
  const cw = sw / scale, ch = sh / scale;
  const cx = (vw - cw) / 2, cy = (vh - ch) / 2;
  const pass = nextPass();
  const mo0 = { ...state.mo }; // cât se mișcase imaginea până la acest cadru (vezi motionTick)
  let src = v;
  try { src = await createImageBitmap(v); } catch {}
  const skew = estimateSkew(src, cx, cy, cw, ch);
  // opțional: o trecere cu „zoom” citește doar centrul mărit (încercat pe IMG_2693, n-a adus citiri noi; nefolosit)
  const z = pass.zoom || 1, zx = cw * (1 - z) / 2, zy = ch * (1 - z) / 2;
  const { canvas, backBox, paint } = prepCanvas(src, cx + zx, cy + zy, cw * z, ch * z, pass.mode === "inv" ? pass.side : Math.round(pass.side * SIDE_K), -skew + pass.turn, pass.mode);
  const thumb = makeThumb(src, cx, cy, cw, ch, sw, sh);
  // imaginea color rămâne deschisă până la zoom-ul țintit (frameJob o închide)
  const toScreen = (b) => { const q = backBox(b); return { x0: (q.x0 + zx) * scale, x1: (q.x1 + zx) * scale, y0: (q.y0 + zy) * scale, y1: (q.y1 + zy) * scale }; };
  // coordonate „lume”: poziția pe ecran din momentul cadrului, fără mișcarea camerei de până atunci; la desenare se adaugă
  // mișcarea de acum, deci o citire care vine cu 0,5-1 s întârziere apare unde e cartonașul ACUM, nu unde era
  const toWorld = (b) => { const q = toScreen(b); return { x0: q.x0 - mo0.x, x1: q.x1 - mo0.x, y0: q.y0 - mo0.y, y1: q.y1 - mo0.y }; };
  return { canvas, toScreen, toWorld, tm: pass.tm, thumb, pass: pass.id, rot: !!pass.turn, paint, close: () => src.close?.() };
}

// Copie mică, color, a ce e pe ecran (coordonate ecran × k), pentru compararea culorilor cu pozele din bază.
function makeThumb(src, sx, sy, sWidth, sHeight, screenW, screenH, dx = 0, dy = 0, dw = screenW, dh = screenH) {
  try {
    const k = 320 / Math.max(screenW, screenH);
    const c = document.createElement("canvas");
    c.width = Math.round(screenW * k); c.height = Math.round(screenH * k);
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(src, sx, sy, sWidth, sHeight, dx * k, dy * k, dw * k, dh * k);
    return { px: x.getImageData(0, 0, c.width, c.height).data, w: c.width, k };
  } catch { return null; }
}

// ---------------- culoare: alege între variante după poza din bază ----------------
// Pentru o citire nesigură (același nume în mai mulți ani, sau un număr fără nume) comparăm culorile mașinii
// de pe ecran cu pozele variantelor. Pe IMG_2698 (Drift-Ender): 2026 = 0,60-0,70, 2025 = 0,06-0,16.
// Mașinile fără poză în bază (multe din 2027) nu pot fi comparate: atunci rămâne „?”.
const sigCache = new Map(); // url -> semnătură | null (eșuat) ; lipsă = se încarcă
function imageSig(url) {
  if (sigCache.has(url)) return sigCache.get(url);
  sigCache.set(url, undefined);
  const im = new Image();
  im.crossOrigin = "anonymous";
  im.onload = () => {
    try {
      const k = Math.min(1, 160 / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(im, 0, 0, c.width, c.height);
      sigCache.set(url, colorSig(x.getImageData(0, 0, c.width, c.height).data, c.width, 0, 0, c.width, c.height));
    } catch { sigCache.set(url, null); }
    refineTracks(); // o poză nouă: reîncercăm mașinile nesigure de pe ecran
  };
  im.onerror = () => { sigCache.set(url, null); refineTracks(); };
  im.src = url;
  return undefined;
}
// semnăturile pozelor unei variante (obișnuită + STH etc.); null = nicio poză; undefined = încă se încarcă
function castingSigs(c) {
  const urls = [...new Set(c.cars.map((x) => x.img).filter(Boolean))];
  if (!urls.length) return null;
  const sigs = urls.map(imageSig);
  if (sigs.some((s) => s === undefined)) return undefined;
  const ok = sigs.filter(Boolean);
  return ok.length ? ok : null;
}
// Reordonează variantele unei citiri nesigure după culoare. screenBox = textul citit, pe ecran.
// Întoarce true dacă a schimbat ceva.
function visualPick(d, screenBox, thumb) {
  if (!thumb || d.sure || d.visualDone || !d.alternatives.length) return false;
  const ov = $("#overlay"), W = ov.clientWidth, H = ov.clientHeight;
  const cands = [d.casting, ...d.alternatives];
  const sigs = cands.map(castingSigs);
  if (sigs.some((s) => s === undefined)) return false; // pozele se încarcă; data viitoare
  const reg = cardRegion({ box: screenBox, det: d }, W, H);
  const live = colorSig(thumb.px, thumb.w, reg.x0 * thumb.k, reg.y0 * thumb.k, reg.x1 * thumb.k, reg.y1 * thumb.k, true);
  const sc = sigs.map((s) => (s ? Math.max(...s.map((x) => sigSimilarity(live, x))) : null));
  const known = sc.map((v, i) => i).filter((i) => sc[i] !== null).sort((i, j) => sc[j] - sc[i]);
  if (!known.length) return false;
  const unknown = sc.map((v, i) => i).filter((i) => sc[i] === null);
  const b = known[0], b2 = known[1];
  const clear = sc[b] >= 0.4 && (b2 === undefined || sc[b] - sc[b2] >= 0.25);
  let order;
  if (clear) order = [b, ...unknown, ...known.slice(1)];
  else if (unknown.length && sc[b] < 0.2) order = [...unknown, ...known]; // nicio poză nu seamănă: probabil varianta fără poză
  else return false;
  d.casting = cands[order[0]];
  d.alternatives = order.slice(1).map((i) => cands[i]);
  d.visual = +(sc[order[0]] ?? 0).toFixed(2);
  d.visualDone = true;
  if (clear && !unknown.length) { d.sure = true; d.alternatives = []; } // culoarea a decis între toate variantele
  return true;
}
function applyVisual(dets, toScreen, thumb) {
  for (const d of dets) visualPick(d, toScreen(d.box), thumb);
}
// mașinile deja pe ecran, încă nesigure: reîncercăm culoarea pe cadrul în care au fost văzute
// (pozele din bază se încarcă abia după prima citire, uneori după ce mașina a ieșit din cadru)
function refineTracks() {
  let changed = false;
  for (const [key, t] of [...state.tracks]) {
    if (!visualPick(t.det, t.gbox || t.box, t.thumb)) continue; // culoarea: pe cadrul (și poziția) în care a fost văzută
    changed = true;
    const nk = t.det.casting.key;
    if (nk !== key) { state.tracks.delete(key); if (!state.tracks.has(nk)) state.tracks.set(nk, t); }
    if (!weakRead(t)) { addToSession(t.det); maybeAlert(t.det); logDet(t.det); }
  }
  if (changed) renderTags();
}

// Planificatorul: dă un cadru nou fiecărui cititor OCR liber, la cel puțin GAP ms după cadrul precedent
// (cadre puțin diferite => fiecare cititor vede altceva). În modul de test pas cu pas: un cadru odată (rezultate reproductibile).
const GAP = 250;
async function loop() {
  if (state.mode !== "live") return;
  if (document.hidden && !TEST_STEP) { setTimeout(loop, 400); return; }
  await ensureWorker();
  const free = pool.find((p) => !p.busy);
  const inflight = pool.some((p) => p.busy);
  if (!free || (TEST_STEP && inflight) || performance.now() - (state.lastGrab || 0) < GAP) { setTimeout(loop, 40); return; }
  if (TEST_STEP && !(await testStep())) return;
  free.busy = true; // rezervat până termină cadrul
  state.lastGrab = performance.now();
  frameJob(free);
  setTimeout(loop, 40);
}
// Zoom țintit, pe cele două lucruri care deosebesc o mașină pe cartonaș (vezi poza „PUNK ROD”, 2/5 TEAM WHEELS):
// - NUMELE de jos, sub blister: când e citit doar numărul „N/250” (colțul dreapta-sus), decupăm zona numelui
//   (~5w la stânga, ~9w mai jos, w = lățimea numărului) și o citim mărită => numărul e confirmat din primul cadru;
// - INSIGNA SERIEI („2/5” lângă logo, pe marginea din dreapta): când numele e citit, dar există în mai mulți ani
//   (Drift-Ender, Hako Type D…), decupăm colțul cu insigna (~16h la dreapta, ~28h mai sus, h = înălțimea numelui)
//   => seria aleasă alege anul din primul cadru, fără să aștepte anul lotului.
// Decupajele sunt mici, deci citirea lor durează puțin față de cadrul întreg. &zoom=0 în URL: fără zoom (comparații).
const ZOOM = new URLSearchParams(location.search).get("zoom") !== "0";
function zoomJobs(dets, C) {
  const jobs = [];
  const clip = (r) => ({ x0: Math.max(0, r.x0), x1: Math.min(C.width, r.x1), y0: Math.max(0, r.y0), y1: Math.min(C.height, r.y1) });
  for (const d of dets) {
    const b = d.box;
    if (d.how === "număr") {
      const w = Math.max(b.x1 - b.x0, 10);
      // textul numelui ≈ cât înălțimea numărului (~w/4): îl aducem la ~36 px; albastru pe alb => canalul roșu
      jobs.push({ kind: "nume", n: d.casting.n, r: clip({ x0: b.x1 - 11 * w, x1: b.x1 + 0.5 * w, y0: b.y0 + 5 * w, y1: b.y0 + 13 * w }), min: [4 * w, 3 * w], k: 144 / w, mode: "red" });
    } else if (d.how === "nume" && !d.sure) {
      const h = Math.max(b.y1 - b.y0, 6), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      // insigna: cifre albe pe fond închis => gri inversat
      if (d.alternatives.some((a) => a.sn !== d.casting.sn || a.st !== d.casting.st))
        jobs.push({ kind: "serie", n: d.casting.n, r: clip({ x0: cx + 6 * h, x1: cx + 26 * h, y0: cy - 38 * h, y1: cy - 16 * h }), min: [6 * h, 6 * h], k: 36 / h, mode: "inv" });
      // numele seriei, vertical sub insignă, citit de jos în sus („TEAM WHEELS”): îl rotim orizontal
      else if (d.alternatives.some((a) => a.s !== d.casting.s))
        jobs.push({ kind: "nume serie", n: d.casting.n, r: clip({ x0: cx + 10 * h, x1: cx + 26 * h, y0: cy - 28 * h, y1: cy - 3 * h }), min: [6 * h, 10 * h], k: 30 / h, mode: "gray", turn: true });
    }
  }
  return jobs.slice(0, 2);
}
async function zoomRead(f, res, dets, ent) {
  const C = f.canvas, log = [];
  for (const j of zoomJobs(dets, C)) {
    const { r } = j, rw = r.x1 - r.x0, rh = r.y1 - r.y0;
    if (rw < j.min[0] || rh < j.min[1]) { log.push({ kind: j.kind, n: j.n, skip: [Math.round(rw), Math.round(rh), C.width, C.height], read: [] }); continue; } // zona e în afara cadrului
    const k = Math.max(1, Math.min(4, j.k, 1400 / Math.max(rw, rh)));
    const W = Math.round(rw * k), H = Math.round(rh * k);
    const c = document.createElement("canvas");
    if (j.turn) { c.width = H; c.height = W; } else { c.width = W; c.height = H; }
    const x = c.getContext("2d", { willReadFrequently: true });
    x.imageSmoothingQuality = "high";
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
    // textul de jos în sus devine de la stânga la dreapta: rotire cu +90°
    if (j.turn) { x.translate(H, 0); x.rotate(Math.PI / 2); }
    x.scale(k, k); x.translate(-r.x0, -r.y0);
    f.paint(x); // din cadrul color original, cu aceeași îndreptare ca trecerea OCR
    x.setTransform(1, 0, 0, 1, 0, 0);
    const im = x.getImageData(0, 0, c.width, c.height), p = im.data;
    for (let i = 0; i < p.length; i += 4) {
      const g = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
      p[i] = p[i + 1] = p[i + 2] = j.mode === "red" ? p[i] : j.mode === "inv" ? 255 - g : g;
    }
    x.putImageData(im, 0, 0);
    const z = await ocr(c, "0", ent);
    // la decupajul rotit pozițiile nu mai contează: tot textul primește zona decupajului
    const map = (q) => ({ text: q.text, bbox: j.turn ? { ...r } : { x0: r.x0 + q.bbox.x0 / k, x1: r.x0 + q.bbox.x1 / k, y0: r.y0 + q.bbox.y0 / k, y1: r.y0 + q.bbox.y1 / k } });
    res.words.push(...z.words.map(map)); res.lines.push(...z.lines.map(map));
    log.push({ kind: j.kind, n: j.n, read: z.lines.map((q) => q.text.trim()) });
    if (window.__zoomShots) window.__zoomShots.push({ kind: j.kind, n: j.n, url: c.toDataURL("image/jpeg", 0.7) });
  }
  if (window.__testLog && log.length) (window.__zoomLog ||= []).push({ t: +(TEST_VIDEO?.currentTime ?? 0).toFixed(1), log });
  return log.some((l) => l.read.length);
}
async function frameJob(ent) {
  const t0 = performance.now();
  let f = null;
  try {
    f = await grabFrame();
    if (!f) return;
    const res = await ocr(f.canvas, f.tm, ent);
    if (state.mode !== "live") return;
    let dets = analyze(res, M, years, yearBonus);
    if (ZOOM && (await zoomRead(f, res, dets, ent))) dets = analyze(res, M, years, yearBonus);
    if (f.rot && dets.length) state.rotBoost = performance.now() + ROT_BOOST_MS; // text culcat în cadru: mai multe treceri rotite
    applyVisual(dets, f.toScreen, f.thumb);
    if (window.__testLog) { window.__testFrames = (window.__testFrames || 0) + 1; (window.__testMs ||= []).push(Math.round(performance.now() - t0)); (window.__testPass ||= []).push({ t: +(TEST_VIDEO?.currentTime ?? 0).toFixed(1), p: f.pass, ms: Math.round(performance.now() - t0), d: dets.map((d) => d.casting.y + "#" + d.casting.n + (d.sure ? "" : "?")) }); }
    dets = updatePremium(res, dets, f.toWorld, true);
    updateTracks(dets, f.toWorld, true, f.thumb, f.toScreen);
    refineTracks();
    const n = [...state.tracks.values()].filter((t) => !t.stale).length;
    const now = performance.now();
    // ritmul real de cadre citite (toți cititorii la un loc): după el se calculează cât rămâne încercuită o mașină
    if (state.lastDone) state.frameIv = state.frameIv ? state.frameIv * 0.8 + (now - state.lastDone) * 0.2 : now - state.lastDone;
    state.lastDone = now;
    state.rec?.frame({ ms: Math.round(now - t0), pass: f.pass, dets: dets.length, onScreen: n, workers: pool.length });
    const fps = state.frameIv ? (1000 / state.frameIv).toFixed(1) : "–";
    setStatus(`${fps} cadre/s · ${n ? n + " recunoscute" : "caut numele sau „N/250”…"}`);
  } catch (e) {
    console.error(e);
    setStatus("Eroare OCR: " + e.message);
  } finally {
    f?.close();
    ent.busy = false;
  }
}
// Cât timp rămâne o mașină pe ecran după ultima citire: cel puțin 1,5 s / 4 s, dar mai mult dacă telefonul
// citește rar (fiecare cartonaș e prins doar de unele treceri, deci poate lipsi câteva cadre la rând).
const keepMs = () => { const iv = state.frameIv || 1000; return { stale: Math.max(1500, iv * 4), drop: Math.max(4000, iv * 8) }; };

// ---------------- poză ----------------
async function scanPhoto(fileOrUrl) {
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
  state.mo = { x: 0, y: 0 }; state.moR = { x: 0, y: 0 }; // poza nu se mișcă
  setStatus("Citesc poza…");

  const iw = img.naturalWidth, ih = img.naturalHeight;
  const st = $("#stage");
  const sw = st.clientWidth, sh = st.clientHeight;
  const s = Math.min(sw / iw, sh / ih); // imaginea e „contain”
  const ox = (sw - iw * s) / 2, oy = (sh - ih * s) / 2;

  const t0 = performance.now();
  window.__lastOCR = [];
  state.tracks.clear();
  state.ptracks.clear();
  let total = 0;
  const skew = estimateSkew(img, 0, 0, iw, ih);
  const thumb = makeThumb(img, 0, 0, iw, ih, sw, sh, ox, oy, iw * s, ih * s);
  const all = [...OCR_PASSES.filter(Boolean), ...ROT_PASSES];
  const passes = all.filter((p, i) => all.findIndex((q) => q.side === p.side && q.mode === p.mode && q.turn === p.turn) === i);
  for (const [i, pass] of passes.entries()) {
    setStatus(`Citesc poza… ${i + 1}/${passes.length}`);
    // poza e citită o singură dată: o citim la mărimea mare (viteza contează mai puțin decât la cameră)
    const { canvas: c, backBox } = prepCanvas(img, 0, 0, iw, ih, pass.mode === "inv" ? pass.side : Math.round(pass.side * 1.54), -skew + pass.turn, pass.mode);
    const toScreen = (b) => { const q = backBox(b); return { x0: ox + q.x0 * s, x1: ox + q.x1 * s, y0: oy + q.y0 * s, y1: oy + q.y1 * s }; };
    const res = await ocr(c, pass.tm);
    window.__lastOCR.push(res); // pentru depanare
    const pdets = analyze(res, M, years, yearBonus);
    applyVisual(pdets, toScreen, thumb);
    const mdets = updatePremium(res, pdets, toScreen, false);
    updateTracks(mdets, toScreen, false, thumb);
  }
  const dets = [...state.tracks.values(), ...state.ptracks.values()];
  setStatus(`${((performance.now() - t0) / 1000).toFixed(1)} s · ${dets.length ? dets.length + " mașini recunoscute" : "nimic recunoscut: apropie-te ca numărul „N/250” să fie clar"}`);
}

// ---------------- etichete pe ecran ----------------
function displayLabel(det) {
  if (det.casting.label) return { label: det.casting.label, maybe: !det.sure };
  const alt = det.alternatives.filter((a) => a.label).sort((a, b) => LABEL_RANK[b.label] - LABEL_RANK[a.label])[0];
  return alt ? { label: alt.label, maybe: true, alt } : { label: null };
}

const weakRead = (t) => ((t.det.how === "număr" && !t.det.evidence) || t.det.short) && t.hits < 2;
function logDet(d, weak = false) {
  state.rec?.det({ y: d.casting.y, n: d.casting.n, name: d.casting.name, how: d.how + (weak ? " (o citire)" : ""), text: d.text, sure: d.sure, label: displayLabel(d).label, vis: d.visual, alts: d.alternatives.map((a) => a.y + "#" + a.n), lot: session.year });
  if (window.__testLog) window.__testLog.push({ t: +(TEST_VIDEO?.currentTime ?? 0).toFixed(1), y: d.casting.y, n: d.casting.n, name: d.casting.name, how: d.how + (weak ? " (o citire)" : ""), text: d.text, sure: d.sure, label: displayLabel(d).label, maybe: displayLabel(d).maybe, vis: d.visual, alts: d.alternatives.map((a) => a.y + "#" + a.n), lot: session.year });
}
function updateTracks(dets, toScreen, live, thumb = null, grabScreen = toScreen) {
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
    Object.assign(t, { det: d, box, gbox: grabScreen(d.box), seen: now, hits: t.hits + 1, stale: false, thumb });
    state.tracks.set(key, t);
    // un număr citit singur (fără nume sau serie) e des o citire greșită: îl credem abia din al doilea cadru
    if (weakRead(t)) { logDet(d, true); continue; }
    addToSession(d);
    maybeAlert(d);
    logDet(d);
  }
  if (live) {
    for (const [k, t] of state.tracks) {
      if (now - t.seen > keepMs().drop) state.tracks.delete(k);
      else if (now - t.seen > keepMs().stale) t.stale = true;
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

// Încercuim doar textul citit (numele de jos sau numărul din colț), cu o margine mică:
// o zonă estimată pentru tot cartonașul acoperea vecinii când erau multe mașini pe ecran.
function textRegion(b, W, H) {
  const p = Math.max(6, (b.y1 - b.y0) * 0.35);
  return { x0: Math.max(0, b.x0 - p), y0: Math.max(0, b.y0 - p), x1: Math.min(W, b.x1 + p), y1: Math.min(H, b.y1 + p) };
}
// cipurile mici stau deasupra textului încercuit; dacă se suprapun cu altele, le urcăm
function chipPos(reg, top, chips) {
  const x = Math.max(4, reg.x0);
  let y = Math.max(top, reg.y0 - 24);
  for (const p of chips) if (Math.abs(p.x - x) < 160 && Math.abs(p.y - y) < 22) y = Math.max(top, p.y - 24);
  chips.push({ x, y });
  return `left:${x}px;top:${y}px`;
}

function renderTags() {
  const ov = $("#overlay");
  // cutiile sunt ținute în coordonate „lume”; pe ecran = lume + mișcarea imaginii de acum
  const M0 = { ...state.mo };
  state.moR = M0;
  const sb = (b) => ({ x0: b.x0 + M0.x, x1: b.x1 + M0.x, y0: b.y0 + M0.y, y1: b.y1 + M0.y });
  const W = ov.clientWidth, H = ov.clientHeight;
  const top = $("#lotBar").hidden ? 70 : 124;
  const placed = [], chips = [];
  const html = [];
  const list = [...state.tracks.entries()].sort((a, b) => a[1].box.y0 - b[1].box.y0);
  for (const [key, t] of list) {
    const d = t.det, c = d.casting;
    const dl = displayLabel(d);
    // verde = sigur de interes (STH, TH, căutat); roșu = sigur fără valoare;
    // galben „?” = citită, dar încă nu știm sigur care variantă e (deci nici dacă e valoroasă)
    const unsure = !d.sure || weakRead(t); // un număr citit o singură dată, fără nume: „?” până se confirmă
    const hot = !!dl.label;
    const rareMaybe = unsure && (dl.label === "SUPER TREASURE HUNT" || dl.label === "TREASURE HUNT");
    const reg = textRegion(sb(t.box), W, H);
    // preț doar pentru mașinile valoroase (STH/TH, sigure sau posibile); pentru varianta rară dintr-un alt an, prețul ei
    const priceCar = dl.alt && dl.label !== "Căutat" ? dl.alt : c;
    const hp = hot && (!unsure || rareMaybe) ? hlPrice(mainPriceOf(priceCar, dl.label), unsure || dl.maybe) : "";
    html.push(`<div class="hl ${unsure ? "hl-maybe" + (rareMaybe ? " rare" : "") : hot ? "hl-ok" : "hl-no"} ${t.stale ? "stale" : ""}" style="left:${reg.x0}px;top:${reg.y0}px;width:${reg.x1 - reg.x0}px;height:${reg.y1 - reg.y0}px">${hp}</div>`);

    if (unsure && !rareMaybe) {
      const opts = [c, ...d.alternatives].slice(0, 3).map((a) => "’" + String(a.y).slice(2)).join("/");
      html.push(`<div class="chip-maybe ${t.stale ? "stale" : ""}" data-key="${esc(key)}" style="${chipPos(reg, top, chips)}">? ${esc(c.name)} · ${opts}${hot ? " · posibil " + esc(LABEL_SHORT[dl.label]) : ""}</div>`);
      continue;
    }
    if (!hot) {
      // mașină fără interes: doar un cip mic în colțul zonei roșii
      html.push(`<div class="chip-no ${t.stale ? "stale" : ""}" data-key="${esc(key)}" style="${chipPos(reg, top, chips)}">#${c.n} ${esc(c.name)}${d.sure ? "" : "?"}</div>`);
      continue;
    }
    const cls = rareMaybe ? "l-maybe" : "l-" + LABEL_CLASS[dl.label];
    // TH/STH posibil doar într-un alt an al aceluiași nume (ex. Drift-Ender 2027 obișnuit / 2026 STH):
    // arătăm direct varianta rară, cu „sau” mașina obișnuită
    const rareAlt = dl.alt && dl.label !== "Căutat";
    const shown = rareAlt ? dl.alt : c;
    const others = rareAlt ? [c, ...d.alternatives.filter((a) => a !== dl.alt)] : d.alternatives;
    // eticheta mare, ancorată cu marginea dreaptă la marginea dreaptă a numărului, ca să nu iasă din ecran
    // număr citit: eticheta sub numărul din colț; nume citit: eticheta deasupra numelui (peste mașină)
    const byName = d.how.startsWith("nume");
    const x = byName ? Math.max(8, W - Math.min(W, (sb(t.box).x0 + sb(t.box).x1) / 2 + 140)) : Math.max(8, W - sb(t.box).x1);
    let y = Math.min(Math.max(top, byName ? sb(t.box).y0 - 78 : sb(t.box).y1 + 8), H - 70);
    for (const p of placed) if (Math.abs(p.x - x) < 200 && Math.abs(p.y - y) < 70) y = p.y + 72;
    placed.push({ x, y });
    const alts = others.length ? `<div class="t2 maybe">sau: ${esc(others.slice(0, 2).map((a) => a.name + " (" + a.y + ")").join(", "))}</div>` : "";
    html.push(`<div class="tag ${cls} ${t.stale ? "stale" : ""}" data-key="${esc(key)}" style="right:${x}px;top:${y}px">
      ${shown.img ? `<img src="${esc(shown.img)}" alt="" loading="lazy">` : `<div class="noimg"></div>`}
      <div>
        <div class="t1">${d.sure ? "" : "? "}${esc(shown.name)}</div>
        <div class="t2">${shown.y} · #${shown.n}/250 · ${esc(shown.s)} ${shown.sn ? shown.sn + "/" + shown.st : ""}</div>
        ${alts}
        ${(() => { const rare = dl.label !== "Căutat"; const m = dl.maybe || !d.sure; return `<span class="b ${m ? "b-maybe" : "b-" + LABEL_CLASS[dl.label]}">${m ? "Posibil " : ""}${esc(LABEL_SHORT[dl.label])}${m ? " ?" : rare ? " · verifică" : ""}${mainPrice(shown, dl.label)}</span>`; })()}
      </div></div>`);
  }
  // seriile premium (Car Culture, Boulevard…): mov pentru CHASE / chase posibil în set, albastru-gri pentru restul
  for (const [key, t] of state.ptracks) {
    const c = t.car, rare = c.l === "CHASE" || c.l === "TREASURE HUNT" || !!t.chaseAlt;
    const chaseInSet = !rare && setChase(c).length;
    const x = Math.max(8, W - Math.min(W, (sb(t.box).x0 + sb(t.box).x1) / 2 + 140));
    let y = Math.min(Math.max(top, sb(t.box).y0 - 78), H - 70);
    for (const p of placed) if (Math.abs(p.x - x) < 200 && Math.abs(p.y - y) < 70) y = p.y + 72;
    placed.push({ x, y });
    const lineName = PREM.P.byLine.get(c.li).name;
    const preg = textRegion(sb(t.box), W, H);
    html.push(`<div class="hl ${rare ? "hl-chase" : "hl-prem"} ${t.stale ? "stale" : ""}" style="left:${preg.x0}px;top:${preg.y0}px;width:${preg.x1 - preg.x0}px;height:${preg.y1 - preg.y0}px">${t.chaseAlt ? hlPrice(PRICE_DATA?.p[t.chaseAlt.id], true) : rare ? hlPrice(PRICE_DATA?.p[c.id], !t.sure) : ""}</div>`);
    html.push(`<div class="tag ${rare ? "l-chase" : "l-prem"} ${t.sure ? "" : "maybe"} ${t.stale ? "stale" : ""}" data-p="${c.i}" style="right:${x}px;top:${y}px">
      ${c.img ? `<img src="${esc(c.img)}" alt="" loading="lazy">` : `<div class="noimg"></div>`}
      <div>
        <div class="t1">${t.sure ? "" : "? "}${esc(c.name)}</div>
        <div class="t2">${esc(lineName)} ${c.y}${c.set ? " · " + esc(c.set) : ""}${c.sn != null && c.st ? " · " + c.sn + "/" + c.st : ""}</div>
        ${t.alts.length ? `<div class="t2 maybe">sau: ${esc(t.alts.slice(0, 2).map((a) => (a.set || PREM.P.byLine.get(a.li).name) + " " + a.y).join(", "))}</div>` : ""}
        ${t.chaseAlt ? `<span class="b b-chase">Posibil CHASE ?${premPrice(t.chaseAlt)}</span><div class="t2 maybe">chase: ${esc(t.chaseAlt.col || "decor diferit")}</div>`
          : rare ? `<span class="b b-chase">${esc(c.l === "CHASE" ? "CHASE" : "TREASURE HUNT")}${t.sure ? " · verifică" : " ?"}${premPrice(c)}</span>`
          : chaseInSet ? `<span class="b b-prem">Setul are CHASE: ${esc(setChase(c)[0].name)}${premPrice(setChase(c)[0])}</span>` : `<span class="b b-prem">${esc(lineName)}</span>`}
      </div></div>`);
  }
  ov.innerHTML = html.join("");
  ov.style.transform = "";
}

// ---------------- serii premium pe cameră ----------------
const NO_PREMIUM = new URLSearchParams(location.search).get("premium") === "0"; // pentru comparații A/B în teste
const sqk = (s) => s.replace(/[\s']/g, "");
const mainHasCache = new Map();
function mainHas(k) {
  if (!mainHasCache.has(k)) mainHasCache.set(k, M.byKey.has(k) || [...M.byKey.keys()].some((mk) => similarity(sqk(mk), sqk(k)) >= 0.84));
  return mainHasCache.get(k);
}
const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
// Întoarce detecțiile mainline rămase: un nume citit doar ca nume (fără „N/250”) pe un cartonaș cu semne
// de premium (set, „Car Culture”, „Metal/Metal”, „Real Riders”) e mașina premium, nu cea mainline cu același nume.
function updatePremium(res, dets, toScreen, live) {
  if (!PREM.P || NO_PREMIUM) return dets;
  const now = Date.now();
  const pd = analyzePremium(res, pYears(), mainHas);
  const strong = pd.filter((p) => p.how !== "nume");
  dets = dets.filter((d) => /număr/.test(d.how) || !strong.some((p) => overlaps(d.box, p.box)));
  // și etichetele mainline puse deja din cadre/treceri anterioare pe același cartonaș
  const strongScreen = strong.map((p) => toScreen(p.box));
  for (const [k, t] of state.tracks) if (!/număr/.test(t.det.how) && strongScreen.some((b) => overlaps(t.box, b))) state.tracks.delete(k);
  const mainBoxes = dets.map((d) => d.box);
  for (const p of pd) {
    if (mainBoxes.some((b) => overlaps(b, p.box))) continue; // același text a fost deja recunoscut ca mainline
    const key = p.car.id, prev = state.ptracks.get(key);
    const hits = (prev?.hits || 0) + 1;
    state.ptracks.set(key, { ...p, box: toScreen(p.box), seen: now, hits, stale: false, sure: p.sure || hits >= 2 });
    if (!prev) {
      state.rec?.det({ premium: true, line: p.car.li, y: p.car.y, set: p.car.set, name: p.car.name, label: p.car.l || null, how: p.how, text: p.text, sure: p.sure, alts: p.alts.map((a) => a.li + " " + a.y + " " + (a.set || "")) });
      window.__testLog?.push({ t: +(TEST_VIDEO?.currentTime ?? 0).toFixed(1), premium: p.car.li, y: p.car.y, set: p.car.set, name: p.car.name, label: p.car.l || null, how: p.how, text: p.text, sure: p.sure });
      if (p.car.l === "CHASE" || p.car.l === "TREASURE HUNT" || p.chaseAlt) {
        const fl = $("#flash");
        fl.style.borderColor = "#a45cff"; fl.classList.add("go");
        setTimeout(() => fl.classList.remove("go"), 700);
        navigator.vibrate?.([120, 60, 120]);
      }
    }
  }
  if (live) for (const [k, t] of state.ptracks) {
    if (now - t.seen > keepMs().drop * 1.5) state.ptracks.delete(k);
    else if (now - t.seen > keepMs().stale * 1.6) t.stale = true;
  }
  return dets;
}

$("#overlay").addEventListener("click", (e) => {
  const tag = e.target.closest(".tag, .chip-no, .chip-maybe");
  if (!tag) return;
  if (tag.dataset.p) { openPremium(+tag.dataset.p); return; }
  const t = state.tracks.get(tag.dataset.key);
  if (t) openSheet(t.det.casting, t.det.alternatives);
});

// ---------------- alerte ----------------
// fără sunete: semnalul e vizual (încercuire pe ecran, flash pe margine) și vibrația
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
  navigator.vibrate?.(kind === "want" ? 80 : [120, 60, 120]);
  // SUPER TH: același număr și nume ca varianta obișnuită, deci citirea nu dovedește că e STH-ul
  // (IMG_2749: '64 Impala obișnuit ajungea la „Găsite” ca STH). Îl treci tu, cu „+ Am găsit-o”, după ce verifici.
  if (!dl.maybe && dl.label !== "SUPER TREASURE HUNT") addFound(d.casting, dl.label);
  else pushRecent(dl.alt || d.casting, { ...dl, maybe: true }); // la citire nesigură arătăm varianta rară posibilă
}

function pushRecent(c, dl) {
  const r = $("#recent");
  const el = document.createElement("span");
  el.className = "b " + (dl.maybe && dl.label === "Căutat" ? "b-maybe" : "b-" + LABEL_CLASS[dl.label]);
  el.textContent = `${dl.maybe && dl.label !== "Căutat" ? "? " : ""}#${c.n} ${c.name}`;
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
    <div class="num">${c.n != null ? "#" + c.n : ""}<small>${c.y}</small></div>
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

let huntMode = store.get("hw.huntMode", "main"); // „main” = mainline TH/STH, „series” = alte serii (premium, chase)
// anii pentru seriile premium: separați de „Ani” (mainline), fiindcă premium-urile stau ani de zile pe raft.
// Gol = toți anii.
let pYearSel = new Set(store.get("hw.pyears", []));
const pYears = () => (pYearSel.size ? pYearSel : new Set(PREM.P ? PREM.P.cars.map((c) => c.y) : []));
function togglePYear(y) {
  if (y === "all") pYearSel.clear();
  else if (pYearSel.has(y)) pYearSel.delete(y); else pYearSel.add(y);
  store.set("hw.pyears", [...pYearSel]);
  renderHunt();
}
function renderHunt() {
  const q = $("#q").value.trim();
  const el = $("#huntList");
  document.querySelectorAll("#huntSeg button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === huntMode));
  const pool = M.cars.filter((c) => years.has(c.y));
  if (!q && huntMode === "series") { renderSeries(el, pYears(), togglePYear); return; }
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
  const ph = /^\d{1,3}$/.test(q) ? [] : searchPremium(q, pYears());
  const main = hits.map((c) => row({ ...c, key: `${c.y}-${c.n}-${c.k}` }, c.l)).join("");
  const prem = ph.length ? `<h3>Alte serii (${ph.length})</h3>${premiumRows(ph)}` : "";
  const mainFirst = huntMode !== "series";
  el.innerHTML = hits.length || ph.length
    ? (mainFirst ? (hits.length ? `<h3>Mainline (${hits.length})</h3>` + main : "") + prem : prem + (hits.length ? `<h3>Mainline (${hits.length})</h3>` + main : ""))
    : `<p class="empty">Nimic pentru „${esc(q)}” în anii aleși.</p>`;
}
document.querySelectorAll("#huntSeg button").forEach((b) => b.onclick = () => { huntMode = b.dataset.mode; store.set("hw.huntMode", huntMode); renderHunt(); });

function openPremium(i) {
  const c = PREM.P?.cars[i];
  if (!c) return;
  $("#sheetContent").innerHTML = premiumSheetHtml(i);
  $("#addFoundBtn").onclick = () => {
    addFound({ key: "p:" + c.id, y: c.y, n: null, name: c.name, s: PREM.P.byLine.get(c.li).name + (c.set ? " · " + c.set : ""), sn: c.sn, st: c.st, img: c.img }, c.l || null);
    closeSheet();
  };
  $("#sheetContent").querySelectorAll(".row[data-p]").forEach((r) => { r.onclick = () => openPremium(+r.dataset.p); });
  showSheet();
  fillPrices((P) => [[c.l === "CHASE" ? "Chase" : "Mașina", P.p[c.id]]]);
}

for (const id of ["#huntList", "#foundList"]) {
  $(id).addEventListener("click", (e) => {
    const r = e.target.closest(".row");
    if (!r) return;
    if (r.dataset.p) { openPremium(+r.dataset.p); return; }
    if (r.dataset.key?.startsWith("p:")) {
      const id = r.dataset.key.slice(2);
      loadPremium().then((pj) => { const c = pj.cars.find((x) => x.id === id); if (c) openPremium(c.i); });
      return;
    }
    const c = castingByKey(r.dataset.key);
    if (c) openSheet(c, []);
  });
}
$("#q").addEventListener("input", renderHunt);

// ---------------- prețuri eBay (vândute) ----------------
// prices.json e făcut de tools/build-prices.mjs din data/prices: m["an-număr"] = { sth, th }, p[id premium] = {...}
let PRICES = null, PRICE_DATA = null; // PRICE_DATA: aceleași date, gata încărcate (pentru etichetele de pe cameră)
const loadPrices = () => (PRICES ??= fetch("prices.json").then((r) => r.json()).then((j) => (PRICE_DATA = j)).catch(() => { PRICES = null; return null; }));
// „~$21” pentru eticheta de pe cameră, sau "" dacă nu avem preț
const tagPrice = (x) => (x && x.r != null ? ` · ~$${x.r}` : "");
const mainPriceOf = (car, label) => {
  const e = car && PRICE_DATA?.m[`${car.y}-${car.n}`];
  return label === "SUPER TREASURE HUNT" ? e?.sth : label === "TREASURE HUNT" ? e?.th : null;
};
const mainPrice = (car, label) => tagPrice(mainPriceOf(car, label));
const premPrice = (car) => tagPrice(car && PRICE_DATA?.p[car.id]);
// prețul scris mare în dreptunghiul de pe cameră (în mijlocul zonei citite)
const hlPrice = (x, unsure) => (x && x.r != null ? `<span class="hl-price">~$${x.r}${unsure ? "?" : ""}</span>` : "");
function priceLine(label, x) {
  if (!x) return "";
  if (x.r == null) return `<div class="pr"><span>${esc(label)}</span><b>–</b></div>${x.w ? `<p class="pr-w">${esc(x.w)}</p>` : ""}`;
  const few = x.k < 6 ? ` · <i>doar ${x.k} vânzări</i>` : ` · ${x.k} vânzări`;
  return `<div class="pr"><span>${esc(label)}</span><b>~$${x.r}</b></div>
    <p class="pr-d">între $${x.mn} și $${x.mx}${few}</p>${x.w ? `<p class="pr-w">${esc(x.w)}</p>` : ""}`;
}
// Pune caseta de preț în fișa deschisă (înaintea butoanelor), dacă avem preț pentru ea.
const fmtDay = (d) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d || ""); return m ? `${+m[3]} ${["ian","feb","mar","apr","mai","iun","iul","aug","sep","oct","nov","dec"][m[2] - 1]} ${m[1]}` : (d || ""); };
let priceSeq = 0;
async function fillPrices(get) {
  const sheet = $("#sheetContent");
  const my = ++priceSeq;
  const P = await loadPrices();
  if (!P || my !== priceSeq) return; // între timp s-a deschis altă fișă
  const rows = get(P).filter(([, x]) => x).map(([l, x]) => priceLine(l, x)).join("");
  if (!rows) return;
  sheet.querySelector(".price-box")?.remove();
  const box = document.createElement("div");
  box.className = "price-box";
  box.innerHTML = `<h3>Preț eBay (vândute, în blister)</h3>${rows}
    <p class="pr-d">Media ultimelor vânzări noi din SUA, fără transport și fără extreme. Verificat: ${esc(fmtDay(P.checked))}.</p>`;
  sheet.querySelector(".acts")?.before(box);
}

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
  showSheet();
  fillPrices((P) => { const e = P.m[`${c.y}-${c.n}`] || {}; return [["Super Treasure Hunt", sth && e.sth], ["Treasure Hunt", th && e.th]]; });
}
// Fișa se deschide ca un „pas” în istoric: butonul Înapoi al telefonului (sau gestul) o închide în loc să iasă din aplicație.
function showSheet() {
  $("#sheetContent").scrollTop = 0;
  if ($("#sheet").hidden && history.state?.sheet !== 1) history.pushState({ sheet: 1 }, "");
  $("#sheet").hidden = false;
}
function closeSheet() {
  if ($("#sheet").hidden) return;
  $("#sheet").hidden = true;
  if (history.state?.sheet === 1) history.back();
}
addEventListener("popstate", () => { $("#sheet").hidden = true; });
addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });

// ---------------- sesiunea de hunt (lotul) ----------------
// Fiecare nume citit sigur votează pentru toți anii în care există mașina cu acel nume
// (citit împreună cu numărul „N/250”: doar pentru anul acela). Pe un stand, mașinile sunt
// aproape toate din același an, deci anul comun iese repede în față, chiar dacă fiecare nume
// luat separat ar putea fi din 2-3 ani. Ne uităm doar la ultimele LOT_WINDOW nume, ca la
// trecerea la alt stand (alt an) lotul să se schimbe singur.
const LOT_WINDOW = 15;
let session = store.get("hw.session", null);
if (!session || !session.names || Date.now() - session.t > 12 * 3600 * 1000) session = newSession();
function newSession() { return { t: Date.now(), names: [], seen: [], rare: [], year: null, cards: [] }; }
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
  // mașini identificate sigur (an + număr): din ele aflăm loturile (case) de pe raft
  if (d.sure && !(session.cards ||= []).some((x) => x.y === c.y && x.n === c.n)) session.cards.push({ y: c.y, n: c.n });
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
  state.rec?.det({ lotAnnounced: y });
  window.__testLog?.push({ t: +(TEST_VIDEO?.currentTime ?? 0).toFixed(1), lotAnnounced: y, names: session.names.length });
  if (!years.has(y)) { years.add(y); store.set("hw.years", [...years]); renderYears(); renderHunt(); } // recunoaștem și mașinile anului lotului
  const { sth, th } = lotLists(y);
  openLotSheet(y, true);
}

function renderLotBar() {
  const bar = $("#lotBar");
  const { ranked, total } = lotState();
  const cases = shelfCasesSplit(session.cards || [], M).main;
  if (!total && !cases.length) { bar.hidden = true; return; }
  bar.hidden = false;
  const dist = `${total} nume · ` + ranked.slice(0, 3).map((r) => `${r.y}: ${r.n}`).join(" · ");
  if (session.year) {
    const { sth, th } = lotLists(session.year);
    const found = (session.rare || []).length;
    const tail = found ? `<b>${found} TH/STH găsite</b> · ` : isDud() ? `<b>posibil DUD</b> (0 TH/STH în ${session.names.length} mașini) · ` : "";
    const count = cases.length ? casesCount(cases) + " pe raft" : `${sth.length} STH · ${th.length} TH`;
    bar.innerHTML = `<span class="ly">Lot ${session.year}${cases.length ? " · " + esc(casesShort(cases)) : ""}</span><span class="ld">${tail}${count} de căutat · vezi lista ›</span>`;
  } else if (cases.length) {
    bar.innerHTML = `<span class="ly">Raft: ${esc(casesShort(cases))}</span><span class="ld">${casesCount(cases)} posibile pe raft · vezi lista ›</span>`;
  } else bar.innerHTML = `<span class="ly">Lot: aflu anul… (${total}/3)</span><span class="ld">${esc(dist)}</span>`;
  if (cases.length) bar.insertAdjacentHTML("beforeend", shelfWatch(cases));
}

// Pe raft pot fi 2-3 cutii (case) diferite, chiar din ani diferiți: lista TUTUROR TH/STH-urilor posibile din ele,
// direct pe ecranul camerei (cutia cea mai văzută prima). TH tăiat = deja văzut; STH „văzut” = numărul a apărut, verifică mașina.
function shelfWatch(cases) {
  const seen = new Set(session.seen);
  const item = (c, sth) => {
    const ok = seen.has(carKey(c));
    const p = mainPriceOf(c, c.l);
    // un TH văzut e chiar TH-ul (număr propriu); la STH s-a văzut doar numărul: trebuie verificată mașina
    return `<span class="sw-i ${sth ? "sw-sth" : "sw-th"}${ok && !sth ? " sw-ok" : ""}">${sth ? "STH" : "TH"} #${c.n} ${esc(c.name)}${p && p.r != null ? " ~$" + p.r : ""}${ok ? (sth ? " · văzut, verifică!" : " ✓") : ""}</span>`;
  };
  return `<span class="sw">${cases.map((g) => `<span class="sw-g"><b>’${String(g.y).slice(2)} ${esc(g.cs)}</b>${g.sth.map((c) => item(c, true)).join("")}${g.th.map((c) => item(c, false)).join("")}${g.sth.length + g.th.length ? "" : '<span class="sw-i">fără TH/STH</span>'}</span>`).join("")}</span>`;
}

// „’26 A,C · ’25 E”
function casesShort(cases) {
  const by = new Map();
  for (const g of cases) { if (!by.has(g.y)) by.set(g.y, []); by.get(g.y).push(g.cs); }
  return [...by].sort((a, b) => b[0] - a[0]).map(([y, cs]) => "’" + String(y).slice(2) + " " + cs.sort().join(",")).join(" · ");
}
function casesCount(cases) {
  const th = cases.reduce((s, g) => s + g.th.length, 0), sth = cases.reduce((s, g) => s + g.sth.length, 0);
  return `${sth} STH · ${th} TH`;
}
const carKey = (c) => `${c.y}-${c.n}-${c.k}`;

function openLotSheet(y, fresh = false) {
  const { main: cases, other } = shelfCasesSplit(session.cards || [], M);
  y = y || lotState().ranked[0]?.y || cases[0]?.y || Math.max(...years);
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
    ${cases.length ? `<div class="list lot">
      <h3>Cutii pe acest raft: ${esc(casesShort(cases))}</h3>
      <p class="sub">Loturile (case) estimate din numerele mașinilor recunoscute sigur. Pe un raft pot fi 2-3 cutii, chiar din ani diferiți: aici sunt TH/STH-urile tuturor. Cutia e estimată după numere (cel puțin 2 mașini văzute), deci e „probabil”.</p>
      ${cases.map((g) => `<h3>${g.y} · lot ${esc(g.cs)}</h3>
        <p class="sub">probabil; mașini văzute: #${[...g.nums].sort((a, b) => a - b).join(", #")}</p>
        ${g.sth.map((c) => row({ ...c, key: carKey(c) }, c.l, (c.col ? " · " + esc(c.col) : "") + mark(c))).join("")}
        ${g.th.map((c) => row({ ...c, key: carKey(c) }, c.l, mark(c))).join("")}`).join("")}
      ${other.length ? `<h3>Mai puțin sigure: ${esc(casesShort(other))}</h3>
      <p class="sub">Câte o singură mașină le susține (poate fi o reeditare). TH/STH-urile lor:</p>
      ${other.map((g) => [...g.sth, ...g.th].map((c) => row({ ...c, key: carKey(c) }, c.l, " · lot " + esc(g.cs) + mark(c))).join("")).join("")}` : ""}
    </div>` : ""}
    <div class="list lot">
      ${cases.length ? `<h3>Tot anul ${y}</h3>` : ""}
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
  showSheet();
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
// atingere în afara ferestrei de setări: o închide
document.addEventListener("pointerdown", (e) => { if (!$("#yearsPop").hidden && !e.target.closest("#yearsPop, #yearsBtn")) $("#yearsPop").hidden = true; });
$("#recOn").checked = recOn;
$("#recOn").onchange = (e) => {
  recOn = e.target.checked; store.set("hw.rec", recOn);
  if (!recOn) stopRecording(); else if (state.mode === "live") startRecording();
};
$("#recsBtn").onclick = () => { $("#yearsPop").hidden = true; openRecs(); };

// ---------------- urcarea în Google Drive ----------------
// După fiecare sesiune, înregistrările se urcă singure în Drive (folderul „HW Scanner – sesiuni”), dacă
// Drive e conectat. Fără semnal sau cu logarea expirată (iPhone: după o oră) rămân în coadă pe telefon.
async function uploadPending({ interactive = false } = {}) {
  if (!driveConfigured() || state.uploading) return;
  let pending = [];
  try { pending = (await listRecs()).filter((r) => !r.drive && r.blob).sort((a, b) => a.id - b.id); } catch { return; }
  state.pendingRecs = pending.length;
  if (!pending.length) return;
  if (!driveConnected()) {
    if (!interactive) { setStatus(`${pending.length} sesiuni de urcat în Drive: Ani › Înregistrări › Conectează Drive`); return; }
    try { await connectDrive(); } catch (e) { setStatus("Drive: " + e.message); return; }
  }
  if (!navigator.onLine) { setStatus("Fără internet: sesiunile se urcă în Drive când revine semnalul"); return; }
  state.uploading = true;
  let done = 0;
  try {
    for (const [i, r] of pending.entries()) {
      const ids = await uploadRecording(r, recName(r), (p) => {
        if (state.mode !== "live") setStatus(`Urc în Drive ${i + 1}/${pending.length}: ${Math.round(p * 100)}%`);
      });
      await markUploaded(r.id, ids);
      done++;
      state.pendingRecs = pending.length - done;
    }
    setStatus(`${done} sesiuni urcate în Drive`);
  } catch (e) {
    setStatus(e.auth ? "Conectează din nou Drive ca să urc sesiunile (Ani › Înregistrări)" : `Urcarea în Drive s-a oprit (${e.message}); reîncerc mai târziu`);
  } finally {
    state.uploading = false;
    if (!$("#sheet").hidden && $("#sheetContent .recs")) openRecs();
  }
}
window.addEventListener("online", () => uploadPending());
prepareDrive();
setTimeout(() => uploadPending(), 5000); // ce a rămas de data trecută

// ---------------- lista înregistrărilor ----------------
const mb = (b) => (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + " MB";
const fmtDur = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
async function openRecs() {
  let recs = [];
  try { recs = await listRecs(); } catch (e) { setStatus("Nu pot citi înregistrările: " + e.message); }
  const st = await storageInfo();
  const total = recs.reduce((s, r) => s + (r.blob ? r.size : 0), 0);
  $("#sheetContent").innerHTML = `
    <h2>Înregistrări (${recs.length})</h2>
    <p class="hint">Fiecare pornire a camerei e înregistrată, cu jurnalul a ce a recunoscut aplicația și după cât timp. Se adună ca material pentru îmbunătățirea scanerului (baza de mașini și detectarea).</p>
    ${driveConfigured() ? `<div class="note drive">${driveConnected()
      ? `<b>Google Drive conectat.</b> Sesiunile se urcă singure în folderul „HW Scanner – sesiuni”, apoi video-ul se șterge de pe telefon.`
      : `<b>Google Drive neconectat.</b> Conectează-l ca sesiunile să se urce singure în folderul „HW Scanner – sesiuni” (logarea ține o oră; după aceea aplicația îți cere să reconectezi).`}
      <div class="acts">${driveConnected() ? `<button class="btn ghost" id="driveOff">Deconectează</button>` : `<button class="btn primary" id="driveOn">Conectează Drive</button>`}
      ${recs.some((r) => !r.drive && r.blob) ? `<button class="btn ghost" id="driveNow">Urcă acum (${recs.filter((r) => !r.drive && r.blob).length})</button>` : ""}</div></div>`
      : `<div class="note">Urcarea automată în Google Drive nu e configurată încă: până atunci, trimite-le cu „Trimite / salvează”.</div>`}
    <p class="sub">Ocupat: ${mb(total)}${st && st.quota ? ` · spațiu disponibil pentru aplicație ≈ ${mb(st.quota)}` : ""}. iPhone poate șterge singur datele site-urilor nefolosite mult timp: trimite-le din când în când.</p>
    <div class="list recs">${recs.length ? recs.map((r) => {
      const d = new Date(r.date);
      const found = [...new Set((r.log?.dets || []).filter((x) => x.sure && x.name).map((x) => x.name))];
      return `<div class="rec-row" data-id="${r.id}">
        <div class="t1">${d.toLocaleDateString("ro-RO")} ${d.toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit" })} · ${fmtDur(r.dur)} · ${mb(r.size)} · ${r.drive ? "✓ în Drive" : "pe telefon"}</div>
        <div class="t2">${(r.log?.frames || []).length} cadre citite · ${found.length} mașini sigure${r.log?.end?.lot ? " · lot " + r.log.end.lot : ""}${found.length ? ": " + esc(found.slice(0, 4).join(", ")) + (found.length > 4 ? "…" : "") : ""}</div>
        <div class="acts">${r.blob ? `<button class="btn ${driveConfigured() ? "ghost" : "primary"}" data-act="share">Trimite / salvează</button>` : ""}<button class="btn ghost" data-act="del">${r.drive ? "Scoate din listă" : "Șterge"}</button></div>
      </div>`;
    }).join("") : `<p class="empty">Nicio înregistrare încă. Pornește camera: sesiunea se înregistrează singură (vezi „● REC” jos).</p>`}</div>
    ${recs.length > 1 ? `<div class="acts"><button class="btn ghost" id="recsDelAll">Șterge toate</button></div>` : ""}`;
  $("#sheetContent").querySelectorAll(".rec-row button").forEach((b) => {
    b.onclick = async () => {
      const id = +b.closest(".rec-row").dataset.id;
      if (b.dataset.act === "share") shareRec(id);
      else if (confirm(b.textContent === "Scoate din listă" ? "Scoți sesiunea din listă? Fișierele din Drive rămân." : "Ștergi înregistrarea? Nu e în Drive și nu poate fi recuperată.")) { await deleteRec(id); openRecs(); }
    };
  });
  const on = $("#driveOn"), off = $("#driveOff"), now = $("#driveNow");
  if (on) on.onclick = async () => {
    try { await connectDrive(); setStatus("Google Drive conectat"); } catch (e) { setStatus("Drive: " + e.message); }
    openRecs(); uploadPending();
  };
  if (off) off.onclick = () => { disconnectDrive(); openRecs(); };
  if (now) now.onclick = () => uploadPending({ interactive: true });
  const all = $("#recsDelAll");
  if (all) all.onclick = async () => {
    const local = recs.filter((r) => !r.drive).length;
    if (!confirm(local ? `Ștergi toate cele ${recs.length} înregistrări? ${local} nu sunt în Drive și nu pot fi recuperate.` : `Scoți toate cele ${recs.length} sesiuni din listă? Fișierele din Drive rămân.`)) return;
    for (const r of recs) await deleteRec(r.id);
    openRecs();
  };
  showSheet();
}
async function shareRec(id) {
  const r = await getRec(id);
  if (!r) return;
  const base = recName(r);
  const ext = r.mime.includes("mp4") ? "mp4" : "webm";
  const video = new File([r.blob], `${base}.${ext}`, { type: r.mime });
  const log = new File([JSON.stringify({ ...r.log, dur: r.dur, mime: r.mime }, null, 1)], `${base}.json`, { type: "application/json" });
  const files = [video, log];
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, title: base }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  // fără meniu de partajare: descărcăm cele două fișiere
  for (const f of files) {
    const u = URL.createObjectURL(f);
    const l = document.createElement("a");
    l.href = u; l.download = f.name; document.body.append(l); l.click(); l.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  }
}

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
// Fiecare sesiune de cameră e înregistrată pe telefon și urcată în Drive. Jetonul Google ține o oră, iar fereastra
// Google se poate deschide doar dintr-o apăsare: la Pornește/Stop refacem legătura (dacă Drive a fost conectat o dată),
// ca sesiunea să ajungă în Drive fără să intri în Ani › Înregistrări.
// Prima dată (Drive neconectat niciodată) întrebăm o singură dată, la Stop, după ce sesiunea s-a terminat.
function reconnectDrive(onlyIfPending) {
  if (!driveConfigured() || driveConnected()) return;
  if (!driveWanted()) {
    if (onlyIfPending || store.get("hw.driveAsked", false) || !state.rec) return;
    store.set("hw.driveAsked", true);
  }
  if (onlyIfPending && !state.pendingRecs) return;
  connectDrive().then(() => uploadPending()).catch((e) => setStatus("Drive: " + e.message));
}
$("#startBtn").onclick = () => { reconnectDrive(true); startCamera(); };
$("#stopBtn").onclick = () => { reconnectDrive(false); stopCamera(); };
$("#camBtn").onclick = switchCamera;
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
var TEST_VIDEO = null, TEST_STEP = 0;
// mod pas cu pas: următorul cadru al clipului; la final declanșează „ended”
async function testStep() {
  const v = TEST_VIDEO;
  if (state.stepped) {
    const t = v.currentTime + TEST_STEP;
    if (t >= v.duration) { v.onended?.(); return false; }
    await new Promise((r) => { v.addEventListener("seeked", r, { once: true }); v.currentTime = t; });
  }
  state.stepped = true;
  return true;
}
const fake = params.get("fakecam");
if (fake && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  session = newSession(); saveSession(); renderLotBar();
  found = []; store.set("hw.found", found); renderFound();
  window.__testLog = [];
  TEST_VIDEO = document.createElement("video");
  Object.assign(TEST_VIDEO, { src: fake, muted: true, playsInline: true, preload: "auto" });
  TEST_VIDEO.load();
  // &step=0.5: clipul stă pe loc și avansează cu 0,5 s după fiecare cadru citit. Rezultatul nu mai depinde
  // de viteza calculatorului sau de panoul ascuns (testele în timp real dădeau 6-24 de cadre pe același clip).
  TEST_STEP = +(params.get("step") || 0);
  navigator.mediaDevices.getUserMedia = async () => {
    await ensureWorker(); // clipul pornește abia când OCR-ul e gata, ca primele secunde să nu se piardă
    if (TEST_STEP) {
      TEST_VIDEO.preload = "auto";
      await new Promise((r) => (TEST_VIDEO.readyState >= 2 ? r() : TEST_VIDEO.addEventListener("loadeddata", r, { once: true })));
    } else {
      await TEST_VIDEO.play();
      TEST_VIDEO.playbackRate = +(params.get("rate") || 0.25);
    }
    TEST_VIDEO.onended = () => {
      window.__testDone = true; stopCamera();
      // serverul local (tools/serve.mjs, HW_OUT_DIR) salvează jurnalul pentru comparații între versiuni
      const name = (params.get("save") || fake.split("/").pop().replace(/\.\w+$/, "")) + ".json";
      fetch("/_save/live_" + name, { method: "POST", body: JSON.stringify({ clip: fake, frames: window.__testFrames, lot: session.year, names: session.names, rare: session.rare, cards: session.cards, cases: shelfCases(session.cards || [], M).map((g) => g.y + g.cs), log: window.__testLog, zoom: window.__zoomLog, ms: window.__testMs, passes: window.__testPass }, null, 1) }).catch(() => {});
    };
    return TEST_VIDEO.captureStream();
  };
  startCamera();
}
