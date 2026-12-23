// Teste de regresie pentru recunoaștere (fără cameră, fără OCR): node tools/test-match.mjs
// Textele de mai jos sunt citiri REALE ale OCR-ului din filmările de la raft (decembrie 2026),
// cu greșelile lor tipice (litere lipsă, „3+” lipit de nume, cifre pierdute).
import { readFileSync } from "node:fs";
import { createMatcher, analyze, lotYear, readCollectionNumber, readSeriesNumber, caseOf, shelfCases, shelfCasesSplit } from "../app/match.js";

const db = JSON.parse(readFileSync(new URL("../app/db.json", import.meta.url), "utf8"));
const M = createMatcher(db.cars);
const Y = new Set([2026, 2027]);
const box = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
const line = (text) => ({ words: [], lines: [{ text, bbox: box(0, 400, 300, 420) }] });
const lot26 = (y) => (y - 2024) * 0.01 + (y === 2026 ? 0.4 : 0); // lot 2026 deja detectat

let fail = 0, n = 0;
function check(name, ok, info = "") {
  n++;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${info ? "  (" + info + ")" : ""}`);
}
const first = (r) => r[0] && `${r[0].casting.y}#${r[0].casting.n} ${r[0].casting.name}`;

// 1) nume citite din filmări -> mașina corectă (cu lotul 2026 cunoscut)
const names = [
  ["SALT STREAXER", 226, "Salt Streaker"], ["NAULERBACK", 33, "Haulerback"], ["TWN TAGS", 166, "Twin Tags"],
  ["CHOP 'NBLOC", 182, "Chop 'n Bloc"], ["MORGAN SUPE 3", 138, "Morgan Super 3"], ["ORGAN SUPER 3", 138, "Morgan Super 3"],
  ["CRUISE EB RUISER", 87, "Cruise Bruiser"], ["79 CHEVY CNEVETTE", 76, "'76 Chevy Chevette"], ["DRIFT ROX", 65, "Drift Box"],
  ["PRIFT BOX", 65, "Drift Box"], ["HAKO TYPED", 78, "Hako Type D"], ["VAIRSTRIRE", 155, "Vairstrike"], ["GONE TAD", 165, "Gone Mad"],
  ["70 BUICK 6SX", 183, "'70 Buick GSX"], ["1979 PONTIAC FIREDIND", 201, "1970 Pontiac Firebird"], ["BUICK RI VIERA", 228, "'66 Buick Riviera"],
  ["POLESTOR", 84, "Polestar"], ["MAILED IT", 168, "Mailed It!"], ["CUSTOM VANSTER", 248, "Custom Vanster"], ["RAPID PULSE 5", 83, "Rapid Pulse"],
];
for (const [txt, num, nm] of names) {
  const r = analyze(line(txt), M, Y, lot26);
  check(`„${txt}” -> #${num} ${nm}`, r[0] && r[0].casting.n === num && r[0].casting.y === 2026, first(r) || "nimic");
}

// 2) alarme false de evitat: mașina obișnuită 1970 Pontiac Firebird nu e STH-ul '67 Pontiac Firebird 400
for (const txt of ["1970 PONTIAC FIREBIRD", "70 PONTIAC FIREBIRD"]) {
  const r = analyze(line(txt), M, Y, lot26);
  check(`„${txt}” nu e anunțat sigur ca STH`, r[0] && r[0].casting.n === 201 && !r[0].alternatives.some((a) => a.n === 249), first(r));
}
{
  const r = analyze(line("PONTIAC FIREBIRD"), M, Y, lot26);
  check("„PONTIAC FIREBIRD” (fără cifre) e ignorat: poate fi oricare din cele două", r.length === 0, first(r) || "nimic");
}
{
  const r = analyze(line("CORVETTE GRAND SPORT"), M, Y, lot26);
  check("„CORVETTE GRAND SPORT” are alternativa „'11 Corvette Grand Sport”", r[0] && r[0].alternatives.some((a) => a.n === 189), first(r));
}
// aceeași mașină citită de două ori în cadru: a doua citire, parțială, nu devine STH-ul cu nume asemănător
{
  const r = analyze({ words: [], lines: [{ text: "1970 PONTIAC FIREBIRD", bbox: box(0, 400, 300, 420) }, { text: "PONTIAC FIREBIRD A", bbox: box(0, 600, 300, 620) }] }, M, Y, lot26);
  check("„PONTIAC FIREBIRD A” lângă „1970 PONTIAC FIREBIRD” nu e STH", !r.some((d) => d.casting.n === 249), r.map((d) => d.casting.n).join(","));
}
{
  const r = analyze(line("PONTIAC FIREBIRD A"), M, Y, lot26);
  check("„PONTIAC FIREBIRD A” singur nu e anunțat sigur ca STH", !r.some((d) => d.casting.n === 249 && d.sure), first(r) || "nimic");
}
// fragment care se potrivește în mai multe nume din anii activi: nu dă nimic
{
  const r = analyze(line("PONTIAC"), M, Y, lot26);
  check("fragmentul „PONTIAC” e ignorat", r.length === 0, first(r) || "nimic");
}
// fragment unic în anii activi (2026-2027 au doar „Custom Vanster”): e recunoscut
{
  const r = analyze(line("VANSTER"), M, Y, lot26);
  check("fragmentul „VANSTER” -> Custom Vanster", r[0]?.casting.n === 248, first(r) || "nimic");
}

// 3) seria și ecusonul de an aleg anul (1972 Datsun Sunny Coupe: 2026 #211 10/10, 2027 #62 3/10)
const datsun = [{ text: "1972", bbox: box(300, 400, 340, 420) }, { text: "DATSUN", bbox: box(345, 400, 420, 420) },
  { text: "SUNNY", bbox: box(425, 400, 480, 420) }, { text: "COUPE", bbox: box(485, 400, 540, 420) }];
{
  const r = analyze({ words: [{ text: "10/10", bbox: box(500, 100, 540, 120) }, ...datsun], lines: [] }, M, Y);
  check("Datsun + seria 10/10 -> 2026 #211", r[0]?.casting.n === 211 && r[0].sure, first(r));
}
// insigna seriei din colț (cum e „2/5” la Punk Rod): ~16h la dreapta și ~28h deasupra numelui (h = 12)
{
  const hako = { text: "HAKO TYPE D", bbox: box(150, 400, 260, 412) };
  const r = analyze({ words: [{ text: "1/10", bbox: box(390, 64, 410, 76) }], lines: [hako] }, M, Y);
  check("Hako Type D + insigna 1/10 sus-dreapta -> 2026 #78", r[0]?.casting.n === 78 && r[0].sure, first(r));
  const r2 = analyze({ words: [{ text: "3/5", bbox: box(390, 64, 410, 76) }], lines: [hako] }, M, Y);
  check("Hako Type D + insigna 3/5 -> 2027 #98", r2[0]?.casting.n === 98 && r2[0].sure, first(r2));
  // insigna cartonașului de DEDESUBT (sub nume) nu alege anul
  const r3 = analyze({ words: [{ text: "3/5", bbox: box(390, 520, 410, 532) }], lines: [hako] }, M, Y);
  check("insigna de sub nume (alt cartonaș) e ignorată", r3[0] && !r3[0].sure, first(r3));
}
// numele seriei, vertical sub insignă (Drift-Ender e 1/5 în ambii ani: doar seria îi deosebește)
{
  const de = { text: "DRIFT-ENDER", bbox: box(150, 400, 260, 412) };
  const r = analyze({ words: [], lines: [de, { text: "CIRCUIT BREAKERS", bbox: box(330, 160, 430, 380) }] }, M, Y);
  check("Drift-Ender + seria „CIRCUIT BREAKERS” -> 2027 #7", r[0]?.casting.n === 7 && r[0].casting.y === 2027 && r[0].sure, first(r));
  const r2 = analyze({ words: [], lines: [de, { text: "TRUCKIN ALONG", bbox: box(330, 160, 430, 380) }] }, M, Y);
  check("Drift-Ender + seria „TRUCKIN ALONG” -> 2026 #13", r2[0]?.casting.n === 13 && r2[0].casting.y === 2026 && r2[0].sure, first(r2));
}
{
  const r = analyze({ words: [{ text: "2026", bbox: box(500, 50, 540, 70) }, ...datsun], lines: [] }, M, Y);
  check("Datsun + ecusonul „2026” -> 2026 #211", r[0]?.casting.n === 211, first(r));
}

// Drift-Ender: 2026 #13 are variantă STH (filmat de utilizator, a fost „dud”). Trebuie anunțat mereu ca posibil STH.
{
  const r = analyze(line("DRIFT-ENDER"), M, Y, lot26);
  check("Drift-Ender cu lot 2026 -> SUPER TREASURE HUNT", r[0]?.casting.n === 13 && r[0].casting.label === "SUPER TREASURE HUNT", first(r));
  const r2 = analyze(line("DRIFT ENDER"), M, Y);
  const rare = r2[0] && (r2[0].casting.label === "SUPER TREASURE HUNT" || r2[0].alternatives.some((a) => a.label === "SUPER TREASURE HUNT"));
  check("Drift-Ender fără lot: varianta STH 2026 e printre opțiuni", rare, first(r2));
  const r4 = analyze(line("DRIFT ENDER 3"), M, Y);
  const rare4 = r4[0] && (r4[0].casting.label === "SUPER TREASURE HUNT" || r4[0].alternatives.some((a) => a.label === "SUPER TREASURE HUNT"));
  check("citire reală IMG_2698 'DRIFT ENDER 3' -> posibil STH", rare4, first(r4));
  const r3 = analyze({ words: [{ text: "13/250", bbox: box(500, 0, 560, 20) }], lines: [] }, M, Y, lot26);
  check("numărul 13/250 (lot 2026) -> Drift-Ender STH", r3[0]?.casting.label === "SUPER TREASURE HUNT", first(r3));
}

// 4) numere și serii
check("„91250” = 9/250", readCollectionNumber("91250") === 9);
check("„80/250” = 80", readCollectionNumber("80/250") === 80);
check("„110” = seria 1/10", readSeriesNumber("110")?.total === 10);

// 5) anul lotului din numele văzute (ordinea reală din IMG_2691)
const seq = ["HAKO TYPE D", "PUNK ROD", "1970 PONTIAC FIREBIRD", "MORGAN SUPER 3", "CUSTOM VANSTER", "MAD DRIP", "RAPID PULSE"];
let at = null;
for (let i = 1; i <= seq.length && !at; i++) if (lotYear(seq.slice(0, i).map((k) => ({ k })), M).year === 2026) at = i;
check("lotul 2026 e găsit după cel mult 5 nume", at && at <= 5, `după ${at}`);
check("2 nume nu ajung pentru lot", lotYear(seq.slice(0, 2).map((k) => ({ k })), M).year === null);
check("un nume citit cu număr fixează anul", lotYear([{ k: "KEI SWAP", y: 2026 }, { k: "TIME SHIFTER", y: 2026 }, { k: "CLICK SHIFT", y: 2026 }], M).year === 2026);

// 6) numere citite de trecerea inversată (cifre albe pe albastru, IMG_2698)
check("„13/260” = 13", readCollectionNumber("13/260") === 13);
check("„84/750” = 84", readCollectionNumber("84/750") === 84);
check("„185/259” = 185", readCollectionNumber("185/259") === 185);
check("„1/2500” nu e număr de colecție", readCollectionNumber("1/2500") === null);

// 7) loturile (case) de pe raft: Drift-Ender 2026 #13 e în lotul A (TH #9 Buick Regal GNX, STH #13 Drift-Ender)
{
  const a = caseOf(M, 2026, 13);
  check("2026 #13 -> lotul A", a.length === 1 && a[0].cs === "A", a.map((g) => g.cs).join(","));
  const sc = shelfCases([{ y: 2026, n: 13 }, { y: 2026, n: 9 }, { y: 2025, n: 114 }], M);
  check("raft cu 2 ani -> 2 loturi, cel mai văzut primul", sc.length === 2 && sc[0].y === 2026 && sc[0].cs === "A" && sc[1].y === 2025, sc.map((g) => g.y + g.cs).join(","));
  check("lotul A 2026 are TH #9 și STH #13", sc[0].th.some((c) => c.n === 9) && sc[0].sth.some((c) => c.n === 13));
}

// 8) serii premium (app/premium.json): citiri OCR reale de pe pozele cartonașelor de pe wiki
{
  const { setPremium, analyzePremium } = await import("../app/premium.js");
  setPremium(JSON.parse(readFileSync(new URL("../app/premium.json", import.meta.url), "utf8")));
  const mainHas = (k) => M.byKey.has(k);
  const Y5 = new Set([2023, 2024, 2025, 2026, 2027]);
  const w = (text, x0, y0) => ({ text, bbox: box(x0, y0, x0 + text.length * 12, y0 + 20) });
  // Car Culture 2026 Thrill Climbers: „CULTURE” + „METAL [METAL] Real Riders” pe cartonaș
  const cc = analyzePremium({ words: [w("CULTURE", 100, 40)], lines: [{ text: "SUBARU IMPREZA WRX", bbox: box(100, 600, 400, 620) }, { text: "METAL [METAL] [Rez] Riders)", bbox: box(100, 640, 400, 660) }] }, Y5, mainHas);
  check("premium: Subaru Impreza WRX pe cartonaș Car Culture -> CC 2026 Thrill Climbers", cc[0]?.car.li === "cc" && cc[0]?.car.set === "Thrill Climbers", cc.map((p) => p.car.li + " " + p.car.y + " " + p.car.set).join("; "));
  // același nume fără niciun semn de premium: rămâne mainline-ului
  const none = analyzePremium({ words: [], lines: [{ text: "SUBARU IMPREZA WRX", bbox: box(100, 600, 400, 620) }] }, Y5, mainHas);
  check("premium: nume din mainline fără semne de premium -> nimic", none.length === 0, none.map((p) => p.car.li).join(","));
  // F&F 2026: mașina 1/5 a fiecărui mix e chase-ul (Spectraflame), fără variantă normală -> CHASE
  const ff = analyzePremium({ words: [w("FURIOUS", 100, 40)], lines: [{ text: "1995 MITSUBISHI ECLIPSE", bbox: box(100, 600, 400, 620) }, { text: "METAL [METAL", bbox: box(100, 640, 300, 660) }] }, Y5, mainHas);
  check("premium: F&F 2026 Eclipse -> CHASE", ff[0]?.car.li === "ff" && ff[0].car.l === "CHASE", ff.map((p) => p.car.li + " " + p.car.l).join("; "));
  // Car Culture: același nume ca normal și ca chase, fără „0/5” citit -> varianta normală + „posibil CHASE”
  const sky = analyzePremium({ words: [], lines: [{ text: "LB-KAIDO WORKS NISSAN R32 SKYLINE GT-R", bbox: box(100, 600, 500, 620) }, { text: "MOUNTAIN DRIFTERS", bbox: box(100, 40, 350, 60) }] }, Y5, mainHas);
  check("premium: CC nume normal+chase fără număr -> „posibil CHASE”", sky[0] && sky[0].car.l !== "CHASE" && sky[0].chaseAlt?.l === "CHASE", sky.map((p) => p.car.set + " " + p.car.sn + " " + p.car.l + " alt=" + p.chaseAlt?.l).join("; "));
  const sky3 = analyzePremium({ words: [w("3/5", 380, 60)], lines: [{ text: "LB-KAIDO WORKS NISSAN R32 SKYLINE GT-R", bbox: box(100, 600, 500, 620) }, { text: "MOUNTAIN DRIFTERS", bbox: box(100, 40, 350, 60) }] }, Y5, mainHas);
  check("premium: același nume cu „3/5” citit -> normală, fără chase", sky3[0]?.car.sn === 3 && !sky3[0].chaseAlt, sky3.map((p) => p.car.sn + " " + p.car.l).join("; "));
  // Car Culture: „0/5” lângă nume = chase sigur
  const z = analyzePremium({ words: [w("0/5", 380, 60)], lines: [{ text: "DATSUN 510 WAGON", bbox: box(100, 600, 400, 620) }, { text: "JAPAN HISTORICS 5", bbox: box(100, 40, 350, 60) }] }, Y5, mainHas);
  check("premium: Datsun 510 Wagon + „0/5” + set -> CHASE", z[0]?.car.l === "CHASE" && !z[0].chaseAlt, z.map((p) => p.car.set + " " + p.car.sn + " " + p.car.l).join("; "));
}

// cutiile de pe raft: doar cele susținute de mai multe mașini (v2691: 15 mașini, 8 cutii estimate, 3 reale)
{
  const cards = [200, 228, 78, 201, 65, 138, 197, 248, 87, 168, 187, 76, 182, 83, 85].map((n) => ({ y: 2026, n }));
  const { main, other } = shelfCasesSplit(cards, M);
  check("raft v2691 -> cutiile ’26 D,K,J", main.map((g) => g.cs).join(",") === "D,K,J" && other.length === 5, main.map((g) => g.cs + g.count).join(" "));
  const mixed = shelfCasesSplit([{ y: 2026, n: 87 }, { y: 2026, n: 83 }, { y: 2025, n: 114 }, { y: 2025, n: 118 }], M);
  check("raft cu 2 ani -> câte o cutie din fiecare an", new Set(mixed.main.map((g) => g.y)).size === 2, mixed.main.map((g) => g.y + g.cs + " " + g.count).join(" "));
}

console.log(`\n${n - fail}/${n} teste trecute`);
process.exit(fail ? 1 : 0);
