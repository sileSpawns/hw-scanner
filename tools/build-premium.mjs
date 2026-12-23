// Construiește baza seriilor din afara mainline-ului (premium, colecționari) din data/raw/premium/.
// Ieșire: data/hotwheels-premium.json, data/hotwheels-premium.csv, app/premium.json (varianta compactă)
//
// Utilizare:  node tools/fetch-premium.mjs && node tools/build-premium.mjs
import { readFile, writeFile, readdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { LINES, pageFile } from "./premium-lines.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RAW = join(ROOT, "data", "raw", "premium");
const images = JSON.parse(await readFile(join(RAW, "images.json"), "utf8"));
const have = new Set(await readdir(RAW));
const watchlist = JSON.parse(await readFile(join(ROOT, "data", "watchlist.json"), "utf8"));

// ---------- utilitare wikitext ----------
const stripAttrs = (cell) => {
  const m = cell.match(/^\s*(?:(?:bgcolor|style|align|rowspan|colspan|width|class)\s*=\s*"[^"]*"\s*)+\|(.*)$/s)
    || cell.match(/^\s*(?:bgcolor|style|align|rowspan|colspan|width)\s*=[^|[\]]*\|(.*)$/s);
  return m ? m[1] : cell;
};
export function clean(s = "") {
  return s
    .replace(/<ref[^>]*\/>|<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\[\[File:[^\]]*\]\]/gi, "")
    .replace(/\[\[[^|\]]*\|([^\]]*)\]\]/g, "$1")
    .replace(/\[\[([^\]]*)\]\]/g, "$1")
    .replace(/\[https?:\S+\s([^\]]*)\]/g, "$1")
    .replace(/<br\s*\/?>/gi, " / ")
    .replace(/<[^>]+>/g, "")
    .replace(/'''?|''/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .replace(/(\s*\/\s*){2,}/g, " / ")
    .replace(/^[\s/]+|[\s/]+$/g, "")
    .trim();
}
const normName = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toUpperCase()
  .replace(/[’‘`´]/g, "'").replace(/[^A-Z0-9']+/g, " ").trim();
function imageFor(cell = "") {
  for (const m of cell.matchAll(/\[\[File:([^|\]]+)/gi)) {
    const raw = m[1].trim();
    if (/Image Not Available|^INA\.jpg$/i.test(raw)) continue;
    const norm = raw.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
    const hit = images[raw] ?? images[norm];
    if (hit) return hit;
  }
  return null;
}

// Tabelele unei secțiuni: antetul (rândul cu „!”) dă numele coloanelor.
function tables(text) {
  const out = [];
  for (const t of text.split(/\n\{\|/).slice(1)) {
    const body = t.split(/\n\|\}/)[0];
    let head = [];
    const rows = [];
    let carry = []; // celule cu rowspan care continuă pe rândurile următoare: {val, left}
    for (const chunk of body.split(/\n\|-[^\n]*/)) {
      const raw = [];
      let isHead = false;
      for (const line of chunk.split("\n")) {
        if (line.startsWith("!")) {
          isHead = true;
          for (const c of line.slice(1).split(/!!/)) raw.push(clean(stripAttrs(c)).toLowerCase());
        } else if (line.startsWith("|") && !line.startsWith("|}") && !line.startsWith("|+")) {
          for (const c of line.slice(1).split(/\|\|/)) raw.push(c);
        } else if (raw.length && line.trim()) raw[raw.length - 1] += "\n" + line;
      }
      if (!raw.length) continue;
      if (isHead) { head = raw; carry = []; continue; }
      if (!head.length) continue;
      const cells = [];
      let k = 0;
      for (let col = 0; col < Math.max(head.length, raw.length); col++) {
        if (carry[col]?.left > 0) { cells.push(carry[col].val); carry[col].left--; continue; }
        if (k >= raw.length) break;
        const c = raw[k++];
        const span = +(c.match(/^\s*[^|[]*rowspan\s*=\s*"?(\d+)/)?.[1] || 1);
        const val = stripAttrs(c);
        if (span > 1) carry[col] = { val, left: span - 1 };
        cells.push(val);
      }
      rows.push(cells);
    }
    if (head.length) out.push({ head, rows });
  }
  return out;
}
function sections(text, fallback) {
  // „==Mix 1==” / „===Set===”: împărțim pe titluri și ținem minte ultimul titlu de nivel 2
  const out = [];
  let title = fallback;
  for (const part of ("\n" + text).split(/\n(?==+[^=\n]+=+\s*\n)/)) {
    const m = part.match(/^\n?(=+)\s*([^=\n]+?)\s*\1/);
    if (m) title = clean(m[2]);
    out.push({ title, text: part });
  }
  return out;
}

const col = (head, re) => head.findIndex((h) => re.test(h));
const CHASE = /\bchase\b(?!r)/i;

function parseLine(line, text, pageYear) {
  const cars = [];
  for (const sec of sections(text, line.name)) {
    if (/gallery|future|references/i.test(sec.title)) continue;
    const secYear = /^\d{4}$/.test(sec.title) ? +sec.title : null; // Elite 64: secțiuni pe ani
    const y = pageYear ?? secYear;
    if (!y) continue;
    for (const { head, rows } of tables(sec.text)) {
      const iToy = col(head, /^toy( #| number|#)?$/);
      let iName = col(head, /casting|^model name$/);
      // pachetele de 5: un rând = un pachet („Name” = tema, „Vehicles” = cele 5 mașini despărțite prin „/”)
      const iVeh = col(head, /^vehicles?$/), iPack = col(head, /^name$/);
      if (iName < 0 && iVeh >= 0) {
        const photosP = head.map((h, i) => (/photo/.test(h) ? i : -1)).filter((i) => i >= 0);
        for (const c of rows) {
          const pack = iPack >= 0 ? clean(c[iPack]) : line.name;
          const toy = clean(c[col(head, /package|toy/)] ?? "").split(/\s|\//)[0] || null;
          const img = photosP.map((i) => imageFor(c[i])).find(Boolean) ?? null;
          const names = clean(c[iVeh] ?? "").split(/\s+\/\s+/).map((x) => x.trim()).filter((x) => x.length > 1);
          names.forEach((name, k) => cars.push({
            id: `${line.id}-${y}-${toy || normName(pack).replace(/ /g, "")}-${cars.length}`,
            line: line.id, line_name: line.name, tier: line.tier, year: y,
            set: pack ? pack + " 5-Pack" : null, theme: null, series_num: k + 1, series_total: names.length,
            name, name_key: normName(name), body_color: null, wheels: null, notes: null, series_info: null, quantity: null, sale_date: null,
            toy_number: toy && /^[A-Z0-9]{4,6}$/.test(toy) ? toy : null, label: null,
            image: img?.thumb ?? null, image_full: img?.full ?? null,
          }));
        }
        continue;
      }
      if (iName < 0) continue;
      const iNum = col(head, /^(series|set|col) ?#|^series #$/);
      const iSeries = col(head, /^series$/);
      const iTheme = col(head, /^theme|^film/);
      const iColor = col(head, /colou?r/);
      const iWheel = col(head, /wheel/);
      const iNotes = col(head, /notes/);
      const iTampo = col(head, /tampo/);
      const iQty = col(head, /quantity/);
      const iDate = col(head, /sale date/);
      const photos = head.map((h, i) => (/photo|sticker/.test(h) ? i : -1)).filter((i) => i >= 0);
      for (const c of rows) {
        const rawName = c[iName] ?? "";
        const name = clean(rawName);
        if (!name || name.length < 2 || /^n\/?a$/i.test(name)) continue;
        const toy = iToy >= 0 ? clean(c[iToy]).split(/\s|\//)[0] : null;
        const num = iNum >= 0 ? clean(c[iNum]) : "";
        const series = iSeries >= 0 ? clean(c[iSeries]) : "";
        const notes = [iNotes, iTampo].filter((i) => i >= 0).map((i) => clean(c[i])).filter(Boolean).join(" · ");
        const textCells = c.filter((_, i) => !photos.includes(i)).join(" ");
        const [sn, st] = num.match(/^(\d+)\s*\/\s*(\d+)/)?.slice(1).map(Number) ?? [null, null];
        let label = null;
        if (CHASE.test(clean(textCells)) || (sn === 0 && st)) label = "CHASE";
        else if (/treasure hunt/i.test(series + " " + notes)) label = "TREASURE HUNT";
        const img = photos.map((i) => imageFor(c[i])).reverse().find(Boolean) ?? null; // cartonaș înaintea pozei fără cutie
        cars.push({
          id: `${line.id}-${y}-${toy || normName(name).replace(/ /g, "")}-${cars.length}`,
          line: line.id,
          line_name: line.name,
          tier: line.tier,
          year: y,
          set: sec.title === line.name || /^d{4}$/.test(sec.title) ? null : sec.title,
          theme: iTheme >= 0 ? clean(c[iTheme]) || null : null,
          series_num: sn, series_total: st,
          name, name_key: normName(name),
          body_color: iColor >= 0 ? clean(c[iColor]) || null : null,
          wheels: iWheel >= 0 ? clean(c[iWheel]) || null : null,
          notes: notes || null,
          series_info: series || null,
          quantity: iQty >= 0 ? clean(c[iQty]) || null : null,
          sale_date: iDate >= 0 ? clean(c[iDate]) || null : null,
          toy_number: toy && /^[A-Z0-9]{4,6}$/.test(toy) ? toy : null,
          label,
          image: img?.thumb ?? null,
          image_full: img?.full ?? null,
        });
      }
    }
  }
  return cars;
}

const all = [];
const stats = [];
for (const line of LINES) {
  const pages = line.page ? [[line.page, null]] : [2021, 2022, 2023, 2024, 2025, 2026, 2027].filter((y) => y >= (line.from || 0)).map((y) => [line.pageFor(y), y]);
  for (const [page, y] of pages) {
    const f = pageFile(page);
    if (!have.has(f)) continue;
    const cars = parseLine(line, await readFile(join(RAW, f), "utf8"), y);
    all.push(...cars);
    stats.push(`${page}: ${cars.length} (${cars.filter((c) => c.label).length} chase/TH)`);
  }
}
// RLC: tirajul numerotat; chase RLC rămâne CHASE, restul primesc eticheta liniei
for (const c of all) if (!c.label && c.tier === "collector") c.label = c.line === "rlc" ? "RLC" : "ELITE 64";
// modelele căutate (data/watchlist.json, aceleași reguli ca la mainline)
for (const c of all) {
  const r = watchlist.rules.find((r) => new RegExp(r.pattern, "i").test(c.name + (r.series ? " " + (c.set || "") : "")));
  c.wanted = r ? r.reason : null;
}

const json = { generated_at: new Date().toISOString(), source: "Hot Wheels Wiki (hotwheels.fandom.com), CC BY-SA",
  lines: LINES.map(({ id, name, tier, about }) => ({ id, name, tier, about })), cars: all };
await writeFile(join(ROOT, "data", "hotwheels-premium.json"), JSON.stringify(json, null, 1), "utf8");
const cols = ["id", "line_name", "year", "set", "theme", "series_num", "series_total", "name", "body_color", "wheels", "label", "toy_number", "quantity", "notes", "image"];
const esc = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
await writeFile(join(ROOT, "data", "hotwheels-premium.csv"), [cols.join(","), ...all.map((c) => cols.map((k) => esc(c[k])).join(","))].join("\n"), "utf8");

// varianta pentru aplicație
const app = {
  v: json.generated_at,
  lines: json.lines,
  cars: all.map((c) => ({
    id: c.id, li: c.line, y: c.year, set: c.set || c.theme || undefined, sn: c.series_num ?? undefined, st: c.series_total ?? undefined,
    name: c.name, k: c.name_key, col: c.body_color || undefined, wh: c.wheels || undefined, l: c.label || undefined,
    q: c.quantity || undefined, toy: c.toy_number || undefined, img: c.image || undefined, why: c.wanted || undefined,
  })),
};
await writeFile(join(ROOT, "app", "premium.json"), JSON.stringify(app), "utf8");
console.log(stats.join("\n"));
console.log(`\nTotal: ${all.length} | CHASE: ${all.filter((c) => c.label === "CHASE").length} | TH (Monster Trucks): ${all.filter((c) => c.label === "TREASURE HUNT").length} | cu poză: ${all.filter((c) => c.image).length} | app/premium.json ${(JSON.stringify(app).length / 1024).toFixed(0)} KB`);
