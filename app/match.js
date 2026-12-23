// Recunoaștere: din cuvintele citite de OCR (text + poziție) găsește mașinile din baza de date.
// Modul folosit și în browser, și în testele din Node.

export function normName(s) {
  return String(s)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[^A-Z0-9']+/g, " ")
    .trim();
}

// Comparație fără spații și apostroafe: OCR-ul le pierde des.
const squash = (s) => s.replace(/[\s']/g, "");
const letterCore = (k) => squash(k).replace(/[0-9]/g, "");

export function similarity(a, b) {
  a = squash(a); b = squash(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

// Litere confundate des de OCR în cifre.
function digitize(s) {
  return s.toUpperCase().replace(/[OQD]/g, "0").replace(/[IL|!\]\[]/g, "1").replace(/S/g, "5").replace(/B/g, "8").replace(/Z/g, "2");
}

// „6/250” (sau „6/25O”, „6 / 250”...) -> 6
export function readCollectionNumber(text) {
  const t = digitize(text.replace(/\s+/g, ""));
  // bara „/” e citită uneori ca 1 sau 7 („91250” = 9/250)
  // numitorul e citit uneori „260”, „259”, „750” (trecerea inversată pe cifre albe, IMG_2698)
  const m = t.match(/(?:^|[^0-9])(\d{1,3})[/\\](?:25\d|260|750)(?![0-9])/) || t.match(/^(\d{1,3})[17]250$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return n >= 1 && n <= 250 ? n : null;
}

// „1/5”, „8/10” -> {num, total}
export function readSeriesNumber(text) {
  const t = digitize(text.replace(/\s+/g, ""));
  // „1/10” e citit des ca „110”
  const m = t.match(/^(\d{1,2})[/\\](\d{1,2})$/) || t.match(/^([1-9])(10)$/);
  if (!m) return null;
  const num = +m[1], total = +m[2];
  return total >= 2 && total <= 20 && num >= 1 && num <= total ? { num, total } : null;
}

export function createMatcher(cars) {
  const byNum = new Map();
  const byKey = new Map();
  for (const c of cars) {
    if (!byNum.has(c.n)) byNum.set(c.n, []);
    byNum.get(c.n).push(c);
    if (!byKey.has(c.k)) byKey.set(c.k, []);
    byKey.get(c.k).push(c);
  }
  const keys = [...byKey.keys()];
  // index de 4-grame pe numele „strivite”, pentru potrivirea pe bucăți de nume
  const grams = new Map();
  for (const k of keys) {
    const q = squash(k);
    for (let i = 0; i + 4 <= q.length; i++) {
      const g = q.slice(i, i + 4);
      if (!grams.has(g)) grams.set(g, new Set());
      grams.get(g).add(k);
    }
  }
  // nume care diferă doar prin cifre („1970 PONTIAC FIREBIRD” / „'67 PONTIAC FIREBIRD 400”): OCR-ul citește prost cifrele
  const byCore = new Map();
  for (const k of keys) {
    const c = letterCore(k);
    if (!byCore.has(c)) byCore.set(c, []);
    byCore.get(c).push(k);
  }
  return { cars, byNum, byKey, keys, grams, byCore };
}

// Cât de bine se potrivește o bucată de nume citită (ex. „GAS MON”, „WISSAN SKYLINE”) cu un nume complet.
// Numele de pe cartonaș e des acoperit parțial (degete, etichete de preț, ambalajul din față).
function partialScore(tq, kq) {
  if (kq.includes(tq)) return 1;
  if (tq.length < 8) return 0;
  let best = 0;
  for (let i = 0; i + tq.length - 1 <= kq.length; i++) {
    const s = similarity(tq, kq.slice(i, i + tq.length));
    if (s > best) best = s;
  }
  return best;
}

function nameCandidates(t, matcher, inYearKeys) {
  const tq = squash(t.k);
  const out = new Map();
  // a) numele întreg
  for (const k of matcher.keys) {
    if (!inYearKeys.has(k) || Math.abs(squash(k).length - tq.length) > 3) continue;
    const sc = similarity(t.k, k);
    if (sc >= 0.84) out.set(k, sc);
  }
  // b) bucată de nume (minim 6 litere): doar printre numele care au un 4-gram comun
  if (tq.length >= 6) {
    const pool = new Set();
    for (let i = 0; i + 4 <= tq.length; i++) for (const k of matcher.grams.get(tq.slice(i, i + 4)) || []) pool.add(k);
    for (const k of pool) {
      if (!inYearKeys.has(k)) continue;
      const kq = squash(k);
      if (tq.length >= kq.length - 3) continue; // deja tratat la (a)
      const sc = partialScore(tq, kq);
      if (sc >= (tq.length < 8 ? 1 : 0.85)) out.set(k, Math.max(out.get(k) || 0, sc * 0.95));
    }
  }
  return [...out.entries()].sort((a, b) => b[1] - a[1]);
}

// O „turnare” = același an + număr + nume (toate culorile împreună, fără STH-ul ascuns).
export function castingOf(cars) {
  const regular = cars.filter((c) => !c.sth);
  const base = regular.length ? regular : cars;
  const first = base[0];
  const hasTH = base.some((c) => c.l === "TREASURE HUNT");
  const hasSTH = cars.some((c) => c.l === "SUPER TREASURE HUNT");
  const wanted = base.find((c) => c.l === "Căutat");
  // Un număr cu variantă STH e anunțat direct ca SUPER TH; verificarea (STH sau clasică) o face omul.
  const label = hasTH ? "TREASURE HUNT" : hasSTH ? "SUPER TREASURE HUNT" : wanted ? "Căutat" : null;
  return {
    key: `${first.y}-${first.n}-${first.k}`,
    y: first.y, n: first.n, name: first.name, k: first.k,
    s: first.s, sn: first.sn, st: first.st,
    img: (base.find((c) => c.img) || first).img,
    label,
    why: wanted ? wanted.why : null,
    cars,
  };
}

const center = (b) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });

/**
 * words: [{text, bbox:{x0,y0,x1,y1}}], lines: same shape (rânduri întregi).
 * years: Set de ani activi.
 * yearBonus(y): preferință pentru un an (ex. anul lotului din sesiunea curentă); implicit ușor spre anii noi.
 * Întoarce detecții: [{casting, alternatives, box, how, score, sure, confirmed}]
 *   sure      = alegerea e clară (poate și datorită preferinței de an)
 *   confirmed = clară doar pe baza textului citit (nume/serie), fără preferința de an
 */
export function analyze({ words = [], lines = [] }, matcher, years, yearBonus = (y) => (y - 2024) * 0.01) {
  const inYears = (c) => years.has(c.y);
  const texts = [];
  const pushText = (text, bbox) => {
    const k = normName(text);
    if (squash(k).length >= 3 && /[A-Z]/.test(k)) texts.push({ k, bbox });
  };
  for (const l of lines) pushText(l.text, l.bbox);
  // cuvinte single + grupuri de 2-3 cuvinte vecine pe același rând (numele lungi ies rupte)
  const sameRow = (a, b) => Math.abs(center(a.bbox).y - center(b.bbox).y) < (a.bbox.y1 - a.bbox.y0) && b.bbox.x0 > a.bbox.x0;
  for (let i = 0; i < words.length; i++) {
    pushText(words[i].text, words[i].bbox);
    let text = words[i].text, box = { ...words[i].bbox };
    for (let j = i + 1; j <= i + 2 && j < words.length && sameRow(words[j - 1], words[j]); j++) {
      text += " " + words[j].text;
      box = { x0: Math.min(box.x0, words[j].bbox.x0), y0: Math.min(box.y0, words[j].bbox.y0), x1: Math.max(box.x1, words[j].bbox.x1), y1: Math.max(box.y1, words[j].bbox.y1) };
      pushText(text, box);
    }
  }

  // Ecusonul cu anul de pe cartonaș (steluța galbenă „2026”): indiciu pentru anul mașinilor din cadru.
  // Folosit doar când în cadru apare un singur an.
  const yearHints = new Set();
  for (const w of words) {
    const m = digitize(w.text.replace(/\s+/g, "")).match(/^(202[4-9])$/);
    if (m) yearHints.add(+m[1]);
  }
  const yb = (y) => yearBonus(y) + (yearHints.size === 1 && yearHints.has(y) ? 0.25 : 0);

  // 1) numerele de colecție „N/250” = colțul dreapta-sus al fiecărui cartonaș
  const nums = [];
  const series = [];
  for (const w of words) {
    const n = readCollectionNumber(w.text);
    if (n) nums.push({ n, bbox: w.bbox });
    const s = readSeriesNumber(w.text);
    if (s) series.push({ ...s, bbox: w.bbox });
  }

  const detections = [];
  const usedTexts = new Set();

  for (const num of nums) {
    const cands = (matcher.byNum.get(num.n) || []).filter(inYears);
    if (!cands.length) continue;
    const w = Math.max(num.bbox.x1 - num.bbox.x0, 8);
    // Zona cartonașului, estimată din poziția și mărimea numărului.
    const region = { x0: num.bbox.x1 - 18 * w, x1: num.bbox.x1 + 2 * w, y0: num.bbox.y0 - 3 * w, y1: num.bbox.y0 + 22 * w };
    const inside = (b) => { const c = center(b); return c.x >= region.x0 && c.x <= region.x1 && c.y >= region.y0 && c.y <= region.y1; };

    const groups = new Map();
    for (const c of cands) {
      const g = `${c.y}|${c.k}`;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(c);
    }
    const scored = [...groups.values()].map((cars) => {
      const k = cars[0].k;
      let nameScore = 0, nameText = null;
      for (const t of texts) {
        if (!inside(t.bbox)) continue;
        const s = similarity(t.k, k);
        if (s > nameScore) { nameScore = s; nameText = t; }
      }
      const ser = series.some((s) => inside(s.bbox) && s.num === cars[0].sn && s.total === cars[0].st) ? 0.35 : 0;
      const evidence = (nameScore >= 0.5 ? nameScore : 0) + ser;
      return { cars, nameScore, nameText, evidence, score: evidence + yb(cars[0].y) };
    }).sort((a, b) => b.score - a.score);

    const best = scored[0];
    const second = scored[1];
    const sure = !second || best.score - second.score >= 0.2;
    const byEvidence = [...scored].sort((a, b) => b.evidence - a.evidence);
    const confirmed = byEvidence[0] === best && (!second || (best.evidence >= 0.35 && best.evidence - byEvidence[1].evidence >= 0.2));
    if (best.nameText) usedTexts.add(best.nameText);
    detections.push({
      casting: castingOf(best.cars),
      alternatives: sure ? [] : scored.slice(1, 4).map((s) => castingOf(s.cars)),
      box: num.bbox,
      text: (best.nameText ? best.nameText.k + " + " : "") + num.n + "/250",
      how: best.nameScore >= 0.6 ? "număr + nume" : "număr",
      score: best.score,
      evidence: best.evidence, // 0 = doar numărul, fără nume sau serie care să-l confirme
      sure,
      confirmed,
    });
  }

  // 2) nume citit fără număr (ex. numărul e acoperit de etichetă de preț sau de degete)
  const taken = new Set(detections.map((d) => d.casting.k));
  const inYearKeys = new Set(matcher.cars.filter(inYears).map((c) => c.k));
  // textele mai lungi întâi: „CUSTOM VANSTER” are prioritate față de „VANSTER” din același loc
  const byLen = [...texts].sort((a, b) => squash(b.k).length - squash(a.k).length);
  const nameBoxes = [];
  const covered = (b) => nameBoxes.some((o) => {
    const ix = Math.min(b.x1, o.x1) - Math.max(b.x0, o.x0), iy = Math.min(b.y1, o.y1) - Math.max(b.y0, o.y0);
    return ix > 0 && iy > 0 && ix * iy >= 0.5 * (b.x1 - b.x0) * (b.y1 - b.y0);
  });
  for (const t of byLen) {
    if (usedTexts.has(t) || squash(t.k).length < 5 || covered(t.bbox)) continue;
    const cands = nameCandidates(t, matcher, inYearKeys).filter(([k]) => !taken.has(k));
    if (!cands.length) continue;
    const [bestK, bestS] = cands[0];
    // toate castingurile posibile: ale numelui cel mai bun (pe ani) + alte nume aproape la fel de bune
    const closeKeys = cands.filter(([, sc]) => bestS - sc < 0.05).map(([k]) => k);
    const digits = (x) => x.replace(/[^0-9]/g, "");
    // cifrele nu sunt citite exact: poate fi oricare din numele cu aceleași litere ale căror cifre se potrivesc
    // cu ce s-a citit („70 PONTIAC FIREBIRD” → „1970 …”, nu „'67 … 400”; „PONTIAC FIREBIRD” → oricare)
    // (cifre citite și identice cu ale numelui = sigur; fără cifre citite = poate s-a pierdut un „'11” din față)
    if (!(digits(t.k) && digits(t.k) === digits(bestK))) {
      const sameCore = (matcher.byCore.get(letterCore(bestK)) || []).filter((k) => k !== bestK && inYearKeys.has(k) && digits(k).includes(digits(t.k)));
      // unul din ele e deja recunoscut în cadru: e aproape sigur aceeași mașină citită a doua oară
      // (în teste: „PONTIAC FIREBIRD A” lângă „1970 PONTIAC FIREBIRD” devenea fals STH-ul „'67 … 400”)
      if (sameCore.some((k) => taken.has(k))) continue;
      for (const k of sameCore) if (!closeKeys.includes(k)) closeKeys.push(k);
    }
    // o bucată de nume („PONTIAC”, „VANSTER”) care se potrivește în mai multe nume nu spune nimic sigur
    const partial = squash(t.k).length < squash(bestK).length - 3;
    if (partial && closeKeys.length > 1) continue;
    nameBoxes.push(t.bbox);
    const castings = [];
    for (const k of closeKeys) {
      const byYear = new Map();
      for (const c of matcher.byKey.get(k).filter(inYears)) {
        const g = `${c.y}|${c.n}`;
        if (!byYear.has(g)) byYear.set(g, []);
        byYear.get(g).push(c);
      }
      castings.push(...[...byYear.values()].map(castingOf));
    }
    castings.sort((a, b) => (b.k === bestK) - (a.k === bestK) || yb(b.y) - yb(a.y));
    // seria („10/10”) citită lângă nume alege între anii aceluiași nume (ex. Datsun Sunny 2026 10/10 vs 2027 3/10)
    let bySeries = false;
    if (castings.length > 1) {
      const h = Math.max(t.bbox.y1 - t.bbox.y0, 6), c0 = center(t.bbox);
      // insigna seriei e pe marginea din dreapta, sus: ~16h la dreapta și ~28h deasupra numelui (h = înălțimea numelui);
      // dedesubt (+5h) nu căutăm, acolo e insigna cartonașului de sub el
      const near = series.filter((sr) => { const c = center(sr.bbox); return Math.abs(c.x - c0.x) < 28 * h && c.y - c0.y < 5 * h && c0.y - c.y < 40 * h; });
      // numele seriei („TEAM WHEELS”, vertical sub insignă) citit în aceeași zonă
      const nearT = texts.filter((x) => x !== t && squash(x.k).length >= 5 && (() => { const c = center(x.bbox); return Math.abs(c.x - c0.x) < 28 * h && c.y - c0.y < 5 * h && c0.y - c.y < 40 * h; })());
      const serName = (c) => { const s = normName(c.s || ""); return [s, s.replace(/^HW /, "")].filter((q) => squash(q).length >= 5); };
      const nameHit = (c) => nearT.some((x) => serName(c).some((q) => similarity(x.k, q) >= 0.82 || (squash(x.k).length >= 8 && partialScore(squash(x.k), squash(q)) >= 0.9)));
      const hit = castings.filter((c) => near.some((sr) => sr.num === c.sn && sr.total === c.st) || nameHit(c));
      if (hit.length === 1) { castings.splice(castings.indexOf(hit[0]), 1); castings.unshift(hit[0]); bySeries = true; }
    }
    const sureByYear = castings.length > 1 && closeKeys.length === 1 && yb(castings[0].y) - yb(castings[1].y) >= 0.2;
    const single = castings.length === 1 || (bySeries && closeKeys.length === 1);
    for (const k of closeKeys) taken.add(k);
    detections.push({
      casting: castings[0],
      alternatives: single || sureByYear ? [] : castings.slice(1, 4),
      box: t.bbox,
      text: t.k,
      how: bySeries ? "nume + serie" : "nume",
      score: bestS,
      sure: single || sureByYear,
      confirmed: single && bestS >= 0.9,
      nameClear: closeKeys.length === 1 && bestS >= 0.88, // numele e sigur, chiar dacă anul nu e
      // o bucată scurtă de nume (un singur cuvânt, ex. „BOLIDE”): OCR-ul o poate „găsi” într-un alt cuvânt
      // (v2749: „VOLVO” citit „BOLIDE” => Bugatti Bolide fals); e crezută abia când apare în 2 cadre
      short: partial && squash(t.k).length < 8,
    });
  }
  return detections;
}

// Anul lotului. Fiecare nume citit sigur „acoperă” anii în care există în colecție
// (un nume poate exista în 2-3 ani; dacă l-am citit cu numărul, doar anul acela).
// Anul care acoperă aproape toate numele, cu avans clar față de următorul, e anul lotului.
// entries: [{k, y?}]
export function lotYear(entries, matcher, { min = 3, share = 0.75, lead = 2 } = {}) {
  const cov = {};
  for (const e of entries) {
    const ys = e.y ? [e.y] : [...new Set((matcher.byKey.get(e.k) || []).map((c) => c.y))];
    for (const y of ys) cov[y] = (cov[y] || 0) + 1;
  }
  const ranked = Object.entries(cov).map(([y, n]) => ({ y: +y, n })).sort((a, b) => b.n - a.n || b.y - a.y);
  const top = ranked[0], second = ranked[1] || { n: 0 };
  // 2025 și 2026 au multe modele comune (aceeași mașină, altă culoare), deci avansul crește încet;
  // dacă un an acoperă TOATE numele citite (minim 5), ajunge și un avans de 1
  const all = !!top && entries.length >= 5 && top.n === entries.length;
  const ok = !!top && entries.length >= min && top.n >= share * entries.length && top.n - second.n >= (all ? 1 : lead);
  return { year: ok ? top.y : null, ranked, total: entries.length };
}

// ---------------- loturi (case A, B, C…) ----------------
// Baza are litera lotului doar la TH/STH. Numerele lor cresc cu litera (2026: A 9-13, B 29-43, C 58-63…),
// deci intervalul de numere al fiecărui lot se poate estima, iar o mașină văzută pe raft își primește
// lotul după număr. Un raft poate avea mai multe loturi și mai mulți ani amestecați: le întoarcem pe toate.
const caseTables = new WeakMap();
export function caseTable(matcher) {
  if (caseTables.has(matcher)) return caseTables.get(matcher);
  const t = new Map(); // an -> [{cs, lo, hi, th, sth}]
  for (const c of matcher.cars) {
    if (!c.cs) continue;
    if (!t.has(c.y)) t.set(c.y, new Map());
    const m = t.get(c.y);
    if (!m.has(c.cs)) m.set(c.cs, { y: c.y, cs: c.cs, lo: c.n, hi: c.n, th: [], sth: [] });
    const g = m.get(c.cs);
    g.lo = Math.min(g.lo, c.n); g.hi = Math.max(g.hi, c.n);
    if (c.sth) g.sth.push(c); else if (c.l === "TREASURE HUNT") g.th.push(c);
  }
  const out = new Map([...t].map(([y, m]) => [y, [...m.values()].sort((a, b) => a.lo - b.lo)]));
  caseTables.set(matcher, out);
  return out;
}

// loturile posibile pentru numărul n din anul y: cele al căror interval îl conține, altfel cel mai apropiat
export function caseOf(matcher, y, n) {
  const list = caseTable(matcher).get(y) || [];
  if (!list.length) return [];
  const inside = list.filter((g) => n >= g.lo && n <= g.hi);
  if (inside.length) return inside;
  const dist = (g) => (n < g.lo ? g.lo - n : n - g.hi);
  const best = Math.min(...list.map(dist));
  return list.filter((g) => dist(g) === best);
}

// cards: [{y, n}] mașinile identificate sigur pe raft. Întoarce loturile prezente, cele mai văzute întâi.
export function shelfCases(cards, matcher) {
  const acc = new Map();
  for (const { y, n } of cards) {
    const gs = caseOf(matcher, y, n);
    for (const g of gs) {
      const k = y + g.cs;
      if (!acc.has(k)) acc.set(k, { ...g, count: 0, nums: [] });
      const a = acc.get(k);
      a.count += 1 / gs.length;
      if (!a.nums.includes(n)) a.nums.push(n);
    }
  }
  return [...acc.values()].sort((a, b) => b.count - a.count || b.y - a.y || a.lo - b.lo);
}

// Cutiile de pe raft care chiar par să fie acolo. Fiecare mașină văzută „votează” cutia după număr, iar o singură mașină
// poate fi o reeditare sau o estimare greșită: pe v2691, 15 mașini dădeau 8 cutii (D 5 voturi, K 3, J 2, restul câte 1).
// Rămân cutiile cu cel puțin 2 voturi (1,5 când s-au citit sub 8 mașini), maxim 4; restul sunt „mai puțin sigure”.
// Dacă nicio cutie nu trece pragul, rămâne cea mai votată.
export function shelfCasesSplit(cards, matcher, { max = 4 } = {}) {
  const all = shelfCases(cards, matcher);
  const min = cards.length >= 8 ? 2 : 1.5;
  let main = all.filter((g) => g.count >= min).slice(0, max);
  if (!main.length) main = all.slice(0, 1);
  return { main, other: all.filter((g) => !main.includes(g)) };
}
