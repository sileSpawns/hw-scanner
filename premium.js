// Seriile din afara mainline-ului: Car Culture, Team Transport, Boulevard, Pop Culture, Fast & Furious Premium,
// Monster Trucks, Mystery Models, RLC, Elite 64… (app/premium.json, construit de tools/build-premium.mjs).
import { normName, similarity } from "./match.js";

export let P = null;
let loading = null;
export function loadPremium() {
  loading ||= fetch("premium.json").then((r) => r.json()).then(setPremium);
  return loading;
}
export function setPremium(j) { // și pentru teste (node), fără fetch
  j.byLine = new Map(j.lines.map((l) => [l.id, l]));
  j.cars.forEach((c, i) => { c.i = i; });
  P = j;
  return j;
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const P_LABEL = { CHASE: "CHASE", "TREASURE HUNT": "TH", RLC: "RLC", "ELITE 64": "ELITE 64" };
const P_CLASS = { CHASE: "chase", "TREASURE HUNT": "th", RLC: "rlc", "ELITE 64": "rlc" };

const SHORT = { cc: "CC", tt: "TT", c2: "CC2", bv: "BLVD", pc: "POP", ff: "F&F", mm: "MM", mt: "MT", rlc: "RLC", e64: "E64", ce: "CE", f1: "F1", rc: "RC", p5: "5P", mp: "MP", cs: "CS", rv: "RV" };
function pRow(c) {
  const line = P.byLine.get(c.li);
  const num = c.sn != null && c.st ? ` ${c.sn}/${c.st}` : "";
  return `<button class="row" data-p="${c.i}">
    <div class="num">${SHORT[c.li] || ""}<small>${c.y}</small></div>
    ${c.img ? `<img src="${esc(c.img)}" alt="" loading="lazy">` : `<div class="noimg"></div>`}
    <div><div class="nm">${esc(c.name)}</div>
    <div class="meta">${esc(line.name)}${c.set ? " · " + esc(c.set) : ""}${num}${c.col ? " · " + esc(c.col) : ""}${c.q && /\d/.test(c.q) ? " · " + esc(c.q) + " buc." : ""}</div>
    ${c.l ? `<span class="b b-${P_CLASS[c.l]}">${esc(P_LABEL[c.l])}</span>` : ""}</div></button>`;
}

// lista „Alte serii”: pentru fiecare linie, întâi chase-urile, apoi seturile (pliate)
export function renderSeries(el, years, onYear) {
  if (!P) { el.innerHTML = `<p class="empty">Încarc seriile…</p>`; loadPremium().then(() => renderSeries(el, new Set(), onYear)); return; }
  const allYears = [...new Set(P.cars.map((c) => c.y))].sort((a, b) => b - a);
  const all = !years.size || years.size === allYears.length;
  if (!years.size) years = new Set(allYears);
  const yrs = [...years].sort((a, b) => b - a);
  const inYears = (c) => years.has(c.y);
  const out = [`<div class="ychips" role="group" aria-label="Anii seriilor">
      <button data-y="all" aria-pressed="${all}">Toți anii</button>
      ${allYears.map((y) => `<button data-y="${y}" aria-pressed="${!all && years.has(y)}">${y}</button>`).join("")}
    </div>
    <p class="sub">Linii premium și de colecție. <b>CHASE</b> = varianta rară a unui set (Car Culture „0/5”, F&F Spectraflame, RLC cromat), <b>TH</b> = Treasure Hunt la Monster Trucks.</p>`];
  for (const line of P.lines) {
    const cars = P.cars.filter((c) => c.li === line.id && inYears(c));
    if (!cars.length) continue;
    const rare = cars.filter((c) => c.l === "CHASE" || c.l === "TREASURE HUNT").sort((a, b) => b.y - a.y);
    const sets = new Map();
    for (const c of cars) {
      const k = `${c.y} · ${c.set || line.name}`;
      if (!sets.has(k)) sets.set(k, []);
      sets.get(k).push(c);
    }
    out.push(`<h3>${esc(line.name)} <span class="cnt">${cars.length}${rare.length ? ` · ${rare.length} chase/TH` : ""}</span></h3>
      <p class="sub">${esc(line.about)}</p>
      ${rare.map(pRow).join("")}
      ${[...sets].sort((a, b) => b[0].localeCompare(a[0])).map(([k, cs]) => `<details class="pset"><summary>${esc(k)} <span class="cnt">${cs.length}</span>${cs.some((c) => c.l === "CHASE" || c.l === "TREASURE HUNT") ? ` <span class="b b-chase">CHASE</span>` : ""}</summary>${cs.sort((a, b) => (a.sn ?? 99) - (b.sn ?? 99)).map(pRow).join("")}</details>`).join("")}`);
  }
  el.innerHTML = out.length > 1 ? out.join("") : out[0] + `<p class="empty">Nimic în anii aleși (${yrs.join(", ")}).</p>`;
  el.querySelectorAll(".ychips button").forEach((b) => { b.onclick = (e) => { e.stopPropagation(); onYear?.(b.dataset.y === "all" ? "all" : +b.dataset.y); }; });
}

export function searchPremium(q, years) {
  if (!P) return [];
  const nq = normName(q);
  if (nq.length < 3) return [];
  return P.cars.filter((c) => years.has(c.y))
    .map((c) => ({ c, s: c.k.includes(nq) || normName(c.set || "").includes(nq) ? 1 : similarity(nq, c.k) }))
    .filter((x) => x.s >= 0.72).sort((a, b) => b.s - a.s || b.c.y - a.c.y).slice(0, 40).map((x) => x.c);
}
export const premiumRows = (cars) => cars.map(pRow).join("");

export function premiumSheetHtml(i) {
  const c = P.cars[i];
  const line = P.byLine.get(c.li);
  const same = P.cars.filter((x) => x.li === c.li && x.y === c.y && (x.set || "") === (c.set || "") && x !== c);
  const notes = [];
  if (c.l === "CHASE") notes.push(`<div class="note chase"><b>CHASE.</b> Varianta rară a setului, în cantitate foarte mică. ${c.li === "cc" ? "La Car Culture are numărul „0/5” pe cartonaș în loc de 1/5…5/5." : ""}${c.col ? " Culoare: " + esc(c.col) + "." : ""}</div>`);
  if (c.l === "TREASURE HUNT") notes.push(`<div class="note th"><b>Treasure Hunt (Monster Trucks).</b> Una pe mix; se recunoaște după logo-ul TH și decorul diferit.</div>`);
  if (c.l === "RLC") notes.push(`<div class="note">Exclusivitate Red Line Club: vândută doar online, nu apare în magazine.${c.q ? " Tiraj: " + esc(c.q) + "." : ""}</div>`);
  if (c.why) notes.push(`<div class="note" style="border-color:var(--want);background:#43a8ff1f">${esc(c.why)}</div>`);
  const sameChase = same.filter((x) => x.l === "CHASE");
  if (!c.l && sameChase.length) notes.push(`<div class="note chase">Setul acesta are chase: <b>${sameChase.map((x) => esc(x.name)).join(", ")}</b>. Caută-l lângă!</div>`);
  return `
    ${c.l ? `<span class="b b-${P_CLASS[c.l]}">${esc(P_LABEL[c.l])}</span>` : ""}
    <h2>${esc(c.name)}</h2>
    ${c.img ? `<img class="big" src="${esc(c.img)}" alt="">` : ""}
    <dl class="facts">
      <dt>Linie</dt><dd>${esc(line.name)}</dd>
      <dt>An</dt><dd>${c.y}</dd>
      ${c.set ? `<dt>Set</dt><dd>${esc(c.set)}${c.sn != null && c.st ? ` · ${c.sn}/${c.st}` : ""}</dd>` : ""}
      ${c.col ? `<dt>Culoare</dt><dd>${esc(c.col)}</dd>` : ""}
      ${c.wh ? `<dt>Roți</dt><dd>${esc(c.wh)}</dd>` : ""}
      ${c.q ? `<dt>Tiraj</dt><dd>${esc(c.q)}</dd>` : ""}
      <dt>Cod</dt><dd>${esc(c.toy || "–")}</dd>
    </dl>
    ${notes.join("")}
    <p class="sub">${esc(line.about)}</p>
    ${same.length ? `<h3>Restul setului</h3><div class="list">${same.map(pRow).join("")}</div>` : ""}
    <div class="acts">
      <button class="btn primary" id="addFoundBtn">+ Am găsit-o</button>
      <a class="btn ghost" href="https://hotwheels.fandom.com/wiki/Special:Search?query=${encodeURIComponent(c.name)}" target="_blank" rel="noopener">Pe wiki</a>
    </div>`;
}

// ---------------- recunoaștere pe cameră ----------------
// Cartonașele premium nu au „N/250”. Le recunoaștem după nume, plus numele setului (tipărit pe cartonaș,
// ex. „MOUNTAIN DRIFTERS”) sau cuvinte ale liniei („CAR CULTURE”, „BOULEVARD”…). Un nume care există și în
// mainline e acceptat ca premium doar cu unul dintre aceste semne, ca să nu încurcăm cartonașele scurte.
const LINE_WORDS = [
  [/CAR ?CULTURE/, ["cc", "c2"]], [/TEAM ?TRANSPORT/, ["tt"]], [/BOULEVARD/, ["bv"]], [/POP ?CULTURE/, ["pc"]],
  [/FAST ?(AND|&)? ?FURIOUS|FURIOUS/, ["ff"]], [/MONSTER ?TRUCKS?/, ["mt"]], [/MYSTERY/, ["mm"]], [/ELITE ?64/, ["e64"]],
  [/\bCULTURE\b/, ["cc", "c2", "pc"]],
  // „METAL/METAL” și „Real Riders” sunt tipărite pe cartonașele premium (OCR-ul le rupe: „[Rez] Riders”)
  [/PREMIUM|REAL ?RIDERS|\bRIDERS\b|METAL ?METAL/, ["cc", "c2", "tt", "bv", "pc", "ff"]],
];
let setKeys = null;
const sq = (s) => s.replace(/[\s']/g, "");
export function analyzePremium({ words = [], lines = [] }, years, mainHas) {
  if (!P) return [];
  setKeys ||= [...new Set(P.cars.filter((c) => c.set && !/^(MIX|SERIES|VEHICLES)\b/i.test(c.set)).map((c) => normName(c.set)))].filter((k) => sq(k).length >= 6);
  const texts = [];
  for (const l of lines) texts.push({ k: normName(l.text), bbox: l.bbox });
  for (let i = 0; i < words.length; i++) {
    let text = words[i].text, box = { ...words[i].bbox };
    texts.push({ k: normName(text), bbox: box });
    for (let j = i + 1; j <= i + 3 && j < words.length; j++) {
      const a = words[j - 1].bbox, b = words[j].bbox;
      if (Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2) > a.y1 - a.y0 || b.x0 < a.x0) break;
      text += " " + words[j].text;
      box = { x0: Math.min(box.x0, b.x0), y0: Math.min(box.y0, b.y0), x1: Math.max(box.x1, b.x1), y1: Math.max(box.y1, b.y1) };
      texts.push({ k: normName(text), bbox: { ...box } });
    }
  }
  const all = texts.map((t) => t.k).join(" | ");
  const lineHint = new Set(LINE_WORDS.filter(([re]) => re.test(all)).flatMap(([, ids]) => ids));
  const setsSeen = new Set(setKeys.filter((k) => texts.some((t) => similarity(sq(t.k), sq(k)) >= 0.85)));
  const pool = P.cars.filter((c) => years.has(c.y));
  const best = new Map(); // car name key -> cea mai bună citire
  for (const t of texts) {
    const tk = sq(t.k);
    if (tk.replace(/[0-9]/g, "").length < 5) continue;
    for (const c of pool) {
      const ck = sq(c.k);
      if (Math.abs(ck.length - tk.length) > Math.max(3, ck.length * 0.3)) continue;
      const s = similarity(tk, ck);
      if (s < 0.84) continue;
      const prev = best.get(c.k);
      if (!prev || s > prev.s) best.set(c.k, { s, bbox: t.bbox, text: t.k });
    }
  }
  const out = [];
  for (const [k, hit] of best) {
    let cands = pool.filter((c) => c.k === k);
    const bySet = cands.filter((c) => c.set && setsSeen.has(normName(c.set)));
    const byLine = cands.filter((c) => lineHint.has(c.li));
    if (bySet.length) cands = bySet; else if (byLine.length) cands = byLine;
    else if (mainHas(k)) continue; // nume și din mainline, fără niciun semn de premium: îl lasă mainline-ului
    // același nume ca varianta normală și ca CHASE: numărul din serie („0/5” = chase la Car Culture) decide;
    // fără el (sau când chase-ul are același număr, ca la F&F) rămâne „posibil CHASE ?”, verifici tu
    let chaseMaybe = false;
    const chase = cands.filter((c) => c.l === "CHASE"), normal = cands.filter((c) => c.l !== "CHASE");
    if (chase.length && normal.length) {
      const sn = seriesNear(words, hit.bbox);
      if (sn != null && chase.some((c) => c.sn === sn) && !normal.some((c) => c.sn === sn)) cands = [...chase, ...normal];
      else if (sn != null && normal.some((c) => c.sn === sn) && !chase.some((c) => c.sn === sn)) cands = [...normal, ...chase].filter((c) => c.l !== "CHASE");
      else { cands = [...normal, ...chase]; chaseMaybe = true; }
    }
    cands = [...cands].sort((a, b) => b.y - a.y);
    if (chaseMaybe) cands.sort((a, b) => (a.l === "CHASE") - (b.l === "CHASE"));
    const groups = new Set(cands.map((c) => `${c.li}|${c.y}|${c.set || ""}`));
    out.push({ car: cands[0], alts: cands.slice(1, 4).filter((c) => !chaseMaybe || c.l !== "CHASE"), chaseAlt: chaseMaybe ? chase[0] : null,
      box: hit.bbox, text: hit.text, score: hit.s,
      sure: groups.size === 1 && hit.s >= 0.88, how: bySet.length ? "nume + set" : byLine.length ? "nume + linie" : "nume" });
  }
  // o singură mașină pe aceeași bucată de text (ex. „1995 MITSUBISHI ECLIPSE” vs „'95 Mitsubishi Eclipse”): cea mai apropiată
  const ov = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const kept = [];
  for (const p of out.sort((a, b) => b.score - a.score || (b.how !== "nume") - (a.how !== "nume"))) if (!kept.some((k) => ov(k.box, p.box))) kept.push(p);
  return kept;
}
// setul văzut are chase? (îl arătăm ca „caută și chase-ul”)
export const setChase = (car) => P.cars.filter((x) => x.li === car.li && x.y === car.y && x.set && x.set === car.set && x.l === "CHASE" && x !== car);
// numărul din serie („0/5”, „3/5”) citit lângă nume (pe cartonașele premium e în colțul de sus)
function seriesNear(words, box) {
  const h = Math.max(box.y1 - box.y0, 6);
  let best = null, bestD = Infinity;
  for (const w of words) {
    const m = w.text.replace(/\s+/g, "").replace(/[Oo]/g, "0").match(/^([0-9])[/|lI1]?([0-9])$|^([0-9])\/([0-9]{1,2})$/);
    if (!m) continue;
    const n = +(m[1] ?? m[3]), t = +(m[2] ?? m[4]);
    if (t < 2 || t > 12 || n > t) continue;
    const dx = (w.bbox.x0 + w.bbox.x1) / 2 - (box.x0 + box.x1) / 2, dy = (w.bbox.y0 + w.bbox.y1) / 2 - (box.y0 + box.y1) / 2;
    const d = Math.hypot(dx, dy);
    if (d < 40 * h && d < bestD) { best = n; bestD = d; }
  }
  return best;
}
