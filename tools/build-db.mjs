// Construiește baza de date a mașinilor mainline din fișierele descărcate de fetch-wiki.mjs.
// Ieșire: data/hotwheels-mainline.json, data/hotwheels-mainline.csv, data/rare.csv
//
// Utilizare:  node tools/build-db.mjs
import { readFile, writeFile, readdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const RAW = join(DATA, "raw");

const images = JSON.parse(await readFile(join(RAW, "images.json"), "utf8"));
const watchlist = JSON.parse(await readFile(join(DATA, "watchlist.json"), "utf8"));

// Exclusivități de magazin din SUA: nu apar pe cartonașele scurte din Europa.
const EXCLUSIVES = {
  TG: "Target (Red Edition)",
  WM: "Walmart",
  KR: "Kroger",
  DG: "Dollar General",
  DT: "Dollar Tree/Family Dollar",
  WG: "Walgreens",
};

// ---------- utilitare wikitext ----------
function stripCellAttrs(cell) {
  // `bgcolor="#123" |conținut` -> `conținut` (dar nu atinge `[[A|B]]`)
  const m = cell.match(/^\s*(?:bgcolor|style|align|rowspan|colspan|width)\s*=[^|[\]]*\|(.*)$/s);
  return m ? m[1] : cell;
}

function clean(s) {
  return s
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\[\[File:[^\]]*\]\]/gi, "")
    .replace(/\[\[[^|\]]*\|([^\]]*)\]\]/g, "$1")
    .replace(/\[\[([^\]]*)\]\]/g, "$1")
    .replace(/<br\s*\/?>/gi, " / ")
    .replace(/<[^>]+>/g, "")
    .replace(/'''?|''/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .replace(/(\s*\/\s*){2,}/g, " / ")
    .replace(/^[\s/]+|[\s/]+$/g, "")
    .trim();
}

function firstLinkTarget(s) {
  const m = s.match(/\[\[([^|\]]+)/);
  return m ? m[1].trim() : null;
}

// Împarte un tabel wiki în rânduri de celule.
function parseTables(text) {
  const rows = [];
  for (const table of text.split(/\n\{\|/).slice(1)) {
    const body = table.split(/\n\|\}/)[0];
    for (const chunk of body.split(/\n\|-[^\n]*/).slice(1)) {
      const cells = [];
      for (const line of chunk.split("\n")) {
        if (line.startsWith("!")) { cells.length = 0; break; } // rând de antet
        if (line.startsWith("|") && !line.startsWith("|}")) {
          for (const c of line.slice(1).split(/\|\|/)) cells.push(stripCellAttrs(c));
        } else if (cells.length && line.trim()) {
          cells[cells.length - 1] += "\n" + line; // continuare de celulă
        }
      }
      if (cells.length) rows.push(cells);
    }
  }
  return rows;
}

function imageFor(cell) {
  const m = cell.match(/\[\[File:([^|\]]+)/i);
  if (!m) return null;
  const raw = m[1].trim();
  if (/Image Not Available/i.test(raw)) return null;
  const norm = raw.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  return images[raw] ?? images[norm] ?? null;
}

export function normName(s) {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[^A-Z0-9']+/g, " ")
    .trim();
}

// ---------- Treasure Hunt / Super Treasure Hunt ----------
async function parseTH(year) {
  let text;
  try { text = await readFile(join(RAW, `${year}_Treasure_Hunts_Series.wikitext`), "utf8"); }
  catch { return new Map(); }
  const out = new Map();
  const sections = ("\n" + text).split(/\n==\s*/);
  for (const sec of sections) {
    const isSuper = /^\s*(?:\d{4} )?Super Treasure Hunts\s*==/i.test(sec);
    const isRegular = /^\s*(?:\d{4} )?Treasure Hunts\s*==/i.test(sec);
    if (!isSuper && !isRegular) continue;
    for (const c of parseTables(sec)) {
      if (c.length < 12 || !/^[A-Z]{3}\d{2}$/.test(c[0].trim())) continue;
      out.set(c[0].trim(), {
        type: isSuper ? "STH" : "TH",
        body_color: clean(c[4]),
        tampo: clean(c[5]),
        base: clean(c[6]),
        window: clean(c[7]),
        interior: clean(c[8]),
        wheels: clean(c[9]),
        country: clean(c[10]),
        case: clean(c[12] ?? ""),
      });
    }
  }
  return out;
}

// ---------- lista mainline ----------
async function parseYear(year) {
  const text = await readFile(join(RAW, `List_of_${year}_Hot_Wheels.wikitext`), "utf8");
  const th = await parseTH(year);
  const cars = [];
  const anomalies = [];
  for (const c of parseTables(text)) {
    if (c.length < 6) { anomalies.push(c.join(" | ").slice(0, 120)); continue; }
    const [toyCell, colCell, nameCell, seriesCell, seriesNumCell, photoCell] = c;
    const toy = clean(toyCell);
    const col = parseInt(clean(colCell), 10);
    if ((toy && !/^[A-Z]{3}\d{2}$/.test(toy)) || !col) { anomalies.push(c.join(" | ").slice(0, 120)); continue; }

    const variantMatch = clean(nameCell).match(/\(([^)]*(?:Color|Zamac)[^)]*)\)\s*$/i);
    const name = clean(nameCell).replace(/\s*\([^)]*(?:Color|Zamac)[^)]*\)\s*$/i, "").trim();
    const seriesName = clean(seriesCell.split(/<br/i)[0]);
    const seriesExtra = seriesCell;
    const [sNum, sTot] = clean(seriesNumCell).split("/").map((n) => parseInt(n, 10));

    const tags = [...seriesExtra.matchAll(/\{\{(\w+)/g)].map((m) => m[1].replace(/white|black$/i, ""));
    const exclusiveCode = tags.find((t) => EXCLUSIVES[t]);
    let exclusive = exclusiveCode ? EXCLUSIVES[exclusiveCode] : null;
    const exText = clean(seriesExtra).match(/(Walmart|Target|Kroger|Dollar General|Dollar Tree|Walgreens)[^/]*Exclusive/i);
    if (!exclusive && exText) exclusive = exText[0];
    if (!exclusive && variantMatch && /Zamac/i.test(variantMatch[1])) exclusive = "Walmart (Zamac)";

    const thInfo = toy ? th.get(toy) : undefined;
    const isSTH = thInfo?.type === "STH" || tags.includes("STH") || /Super Treasure Hunt/i.test(seriesExtra);
    const isTH = !isSTH && (thInfo?.type === "TH" || tags.includes("TH") || /Treasure Hunt/i.test(seriesExtra));
    const img = imageFor(photoCell);
    const castingPage = firstLinkTarget(nameCell);

    cars.push({
      id: `${year}-${String(col).padStart(3, "0")}-${toy || "v" + (cars.length + 1)}`,
      year,
      toy_number: toy || null,
      col,
      col_total: 250,
      name,
      name_key: normName(name),
      variant: variantMatch ? variantMatch[1].trim() : null,
      series: seriesName,
      series_num: sNum || null,
      series_total: sTot || null,
      new_model: tags.includes("NM") || /New for \d{4}/i.test(seriesExtra),
      new_in_mainline: tags.includes("NIM") || /New in Mainline/i.test(seriesExtra),
      treasure_hunt: isTH,
      super_treasure_hunt: isSTH,
      exclusive,
      eu_short_card: !exclusive,
      th_details: thInfo ?? null,
      image: img?.thumb ?? null,
      image_full: img?.full ?? null,
      wiki: castingPage ? "https://hotwheels.fandom.com/wiki/" + encodeURIComponent(castingPage.replaceAll(" ", "_")) : null,
    });
  }
  return { cars, anomalies, thCount: th.size };
}

// ---------- rarități ----------
function applyRarity(cars) {
  const sthCols = new Set(cars.filter((c) => c.super_treasure_hunt).map((c) => `${c.year}-${c.col}`));
  const rules = watchlist.rules.map((r) => ({ ...r, re: new RegExp(r.pattern, "i") }));
  for (const c of cars) {
    c.has_sth_variant = !c.super_treasure_hunt && sthCols.has(`${c.year}-${c.col}`);
    const hit = rules.find((r) => r.re.test(c.name) || (r.series && r.re.test(c.series)));
    if (c.super_treasure_hunt) {
      c.rarity = "STH";
      c.rarity_reason = "Super Treasure Hunt: vopsea Spectraflame, roți Real Riders (cauciuc), logo TH pe mașină, flacără AURIE în cerc pe carton.";
    } else if (c.treasure_hunt) {
      c.rarity = "TH";
      c.rarity_reason = "Treasure Hunt: ~1 la o cutie de 72; flacără în cerc (argintie) pe carton, în spatele mașinii.";
    } else if (hit) {
      c.rarity = "WANTED";
      c.rarity_reason = hit.reason;
    } else {
      c.rarity = null;
      c.rarity_reason = null;
    }
    c.scan_hint = c.has_sth_variant
      ? "Acest număr are și variantă STH. Verifică: flacără aurie în cerc pe carton, roți de cauciuc, vopsea Spectraflame."
      : null;
    // Eticheta afișată pe ecran, în ordinea priorității.
    c.label = c.super_treasure_hunt ? "SUPER TREASURE HUNT"
      : c.treasure_hunt ? "TREASURE HUNT"
      : c.has_sth_variant ? "SUPER TREASURE HUNT" // anunțat ca STH; utilizatorul verifică dacă e STH sau varianta clasică
      : c.rarity === "WANTED" ? "Căutat"
      : null;
  }
}

// ---------- CSV ----------
function toCSV(rows) {
  const cols = ["year", "col", "name", "variant", "series", "series_num", "series_total", "toy_number",
    "label", "rarity", "has_sth_variant", "new_model", "exclusive", "eu_short_card", "body_color", "case", "image", "wiki"];
  const esc = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\n;]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const lines = [cols.join(",")];
  for (const r of rows) {
    const flat = { ...r, body_color: r.th_details?.body_color, case: r.th_details?.case };
    lines.push(cols.map((k) => esc(flat[k])).join(","));
  }
  return "﻿" + lines.join("\n"); // BOM ca Excel să afișeze corect diacriticele
}

// ---------- main ----------
const years = (await readdir(RAW))
  .map((f) => f.match(/^List_of_(\d{4})_Hot_Wheels\.wikitext$/)?.[1])
  .filter(Boolean).map(Number).sort();

const all = [];
const report = [];
for (const y of years) {
  const { cars, anomalies, thCount } = await parseYear(y);
  all.push(...cars);
  const cols = new Set(cars.map((c) => c.col));
  report.push({
    year: y,
    rows: cars.length,
    distinct_numbers: cols.size,
    TH: cars.filter((c) => c.treasure_hunt).length,
    STH: cars.filter((c) => c.super_treasure_hunt).length,
    th_page_rows: thCount,
    us_exclusive: cars.filter((c) => c.exclusive).length,
    with_image: cars.filter((c) => c.image).length,
    skipped_rows: anomalies.length,
  });
  if (anomalies.length) console.warn(`${y}: rânduri ignorate:\n  ` + anomalies.slice(0, 5).join("\n  "));
}
applyRarity(all);

// coliziuni nume+număr între ani (importante pentru recunoaștere)
const keyYears = new Map();
for (const c of all) {
  const k = `${c.name_key}#${c.col}`;
  keyYears.set(k, new Set([...(keyYears.get(k) ?? []), c.year]));
}
const ambiguous = [...keyYears].filter(([, s]) => s.size > 1).map(([k]) => k);

const db = {
  generated_at: new Date().toISOString(),
  source: "Hot Wheels Wiki (hotwheels.fandom.com), CC BY-SA",
  scope: "Mainline 1-250, cartonaș scurt EU; exclusivitățile SUA sunt marcate cu eu_short_card=false",
  years,
  count: all.length,
  cars: all,
};
await writeFile(join(DATA, "hotwheels-mainline.json"), JSON.stringify(db, null, 1), "utf8");
await writeFile(join(DATA, "hotwheels-mainline.csv"), toCSV(all), "utf8");
const rare = all.filter((c) => c.rarity === "STH" || c.rarity === "TH")
  .sort((a, b) => b.year - a.year || (a.rarity === "STH" ? -1 : 1) - (b.rarity === "STH" ? -1 : 1) || a.col - b.col);
await writeFile(join(DATA, "rare.csv"), toCSV(rare), "utf8");

console.table(report);
console.log(`Total: ${all.length} intrări | STH: ${all.filter((c) => c.rarity === "STH").length} | TH: ${all.filter((c) => c.rarity === "TH").length} | WANTED: ${all.filter((c) => c.rarity === "WANTED").length}`);
console.log(`Nume+număr identice în ani diferiți: ${ambiguous.length}`, ambiguous.slice(0, 10));
