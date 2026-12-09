// Descarcă listele mainline + Treasure Hunt de pe Hot Wheels Wiki (Fandom, MediaWiki API)
// și rezolvă URL-urile pozelor. Rezultatul ajunge în data/raw/.
//
// Utilizare:  node tools/fetch-wiki.mjs 2024 2025 2026 2027
import { mkdir, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const API = "https://hotwheels.fandom.com/api.php";
const UA = "hw-scanner-db/0.1 (personal collector tool)";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RAW = join(ROOT, "data", "raw");

const years = process.argv.slice(2).map(Number).filter(Boolean);
if (!years.length) years.push(2024, 2025, 2026, 2027);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(params) {
  const url = API + "?" + new URLSearchParams({ format: "json", formatversion: "2", ...params });
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (res.ok) return res.json();
    await sleep(1000 * attempt);
  }
  throw new Error("API failed: " + url);
}

async function wikitext(page) {
  const j = await api({ action: "parse", page, prop: "wikitext" });
  if (!j.parse) throw new Error(`Pagina "${page}" nu a putut fi citită: ${JSON.stringify(j.error)}`);
  return j.parse.wikitext;
}

await mkdir(RAW, { recursive: true });
const files = new Set();

for (const y of years) {
  for (const page of [`List of ${y} Hot Wheels`, `${y} Treasure Hunts Series`]) {
    try {
      const text = await wikitext(page);
      const out = join(RAW, page.replaceAll(" ", "_") + ".wikitext");
      await writeFile(out, text, "utf8");
      console.log(`✓ ${page} (${text.length} caractere)`);
      for (const m of text.matchAll(/\[\[File:([^|\]]+)/gi)) files.add(m[1].trim());
    } catch (e) {
      console.warn(`! ${page}: ${e.message}`);
    }
    await sleep(300);
  }
}

// Rezolvă URL-urile pozelor (thumbnail 300px), câte 50 pe cerere.
const images = {};
const list = [...files].filter((f) => !/Image Not Available/i.test(f));
for (let i = 0; i < list.length; i += 50) {
  const batch = list.slice(i, i + 50);
  const j = await api({
    action: "query",
    titles: batch.map((f) => "File:" + f).join("|"),
    prop: "imageinfo",
    iiprop: "url",
    iiurlwidth: "300",
  });
  const norm = Object.fromEntries((j.query?.normalized ?? []).map((n) => [n.to, n.from]));
  for (const p of j.query?.pages ?? []) {
    const ii = p.imageinfo?.[0];
    if (!ii) continue;
    const original = (norm[p.title] ?? p.title).replace(/^File:/, "");
    const info = { thumb: ii.thumburl ?? ii.url, full: ii.url };
    images[original] = info;
    images[p.title.replace(/^File:/, "")] = info; // cheie normalizată (spații, majusculă)
  }
  process.stdout.write(`\rpoze rezolvate: ${Object.keys(images).length}/${list.length}`);
  await sleep(300);
}
await writeFile(join(RAW, "images.json"), JSON.stringify(images, null, 1), "utf8");
console.log(`\n✓ images.json`);
