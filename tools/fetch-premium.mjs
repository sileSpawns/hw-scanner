// Descarcă listele seriilor Hot Wheels în afara mainline-ului (premium, colecționari, chase-uri)
// de pe Hot Wheels Wiki (Fandom, MediaWiki API) și rezolvă pozele. Rezultatul ajunge în data/raw/premium/.
//
// Utilizare:  node tools/fetch-premium.mjs   (implicit 2021–2027)
import { mkdir, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { LINES, pageFile } from "./premium-lines.mjs";

const API = "https://hotwheels.fandom.com/api.php";
const UA = "hw-scanner-db/0.1 (personal collector tool)";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RAW = join(ROOT, "data", "raw", "premium");

const years = process.argv.slice(2).map(Number).filter(Boolean);
if (!years.length) years.push(2021, 2022, 2023, 2024, 2025, 2026, 2027);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(params) {
  // POST: listele de poze cu nume lungi (chinezești) depășesc lungimea maximă a unei adrese
  const body = new URLSearchParams({ format: "json", formatversion: "2", ...params });
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(API, { method: "POST", body, headers: { "User-Agent": UA } }).catch(() => null);
    if (res?.ok) return res.json();
    await sleep(1000 * attempt);
  }
  throw new Error("API failed: " + (params.page || params.action));
}

await mkdir(RAW, { recursive: true });
const pages = [];
for (const line of LINES) {
  if (line.page) pages.push(line.page);
  else for (const y of years) pages.push(line.pageFor(y));
}

const files = new Set();
for (const page of pages) {
  const j = await api({ action: "parse", page, prop: "wikitext" });
  const text = j.parse?.wikitext;
  if (!text) { console.warn(`! ${page}: lipsește`); continue; }
  await writeFile(join(RAW, pageFile(page)), text, "utf8");
  for (const m of text.matchAll(/\[\[File:([^|\]]+)/gi)) files.add(m[1].trim());
  console.log(`✓ ${page} (${text.length})`);
  await sleep(250);
}

const images = {};
const list = [...files].filter((f) => !/Image Not Available|^INA\.jpg$/i.test(f));
for (let i = 0; i < list.length; i += 50) {
  const batch = list.slice(i, i + 50);
  const j = await api({ action: "query", titles: batch.map((f) => "File:" + f).join("|"), prop: "imageinfo", iiprop: "url", iiurlwidth: "300" }).catch((e) => { console.warn("! poze " + i + ": " + e.message); return {}; });
  const norm = Object.fromEntries((j.query?.normalized ?? []).map((n) => [n.to, n.from]));
  for (const p of j.query?.pages ?? []) {
    const ii = p.imageinfo?.[0];
    if (!ii) continue;
    const info = { thumb: ii.thumburl ?? ii.url, full: ii.url };
    images[(norm[p.title] ?? p.title).replace(/^File:/, "")] = info;
    images[p.title.replace(/^File:/, "")] = info;
  }
  process.stdout.write(`\rpoze rezolvate: ${Object.keys(images).length}/${list.length}`);
  await sleep(250);
}
await writeFile(join(RAW, "images.json"), JSON.stringify(images), "utf8");
console.log("\n✓ images.json");
