// Generează app/db.json: varianta compactă a bazei, doar cartonașe EU, pentru aplicația web.
// Utilizare:  node tools/build-app-db.mjs   (după build-db.mjs)
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const db = JSON.parse(await readFile(join(ROOT, "data", "hotwheels-mainline.json"), "utf8"));

const cars = db.cars
  .filter((c) => c.eu_short_card)
  .map((c) => ({
    id: c.id,
    y: c.year,
    n: c.col,
    name: c.name,
    k: c.name_key,
    v: c.variant,
    s: c.series,
    sn: c.series_num,
    st: c.series_total,
    l: c.label,                       // SUPER TREASURE HUNT (și pentru varianta clasică a unui STH) / TREASURE HUNT / Căutat / null
    why: c.rarity === "WANTED" ? c.rarity_reason : null,
    toy: c.toy_number,
    img: c.image,
    col: c.th_details ? c.th_details.body_color : null,
    wh: c.th_details ? c.th_details.wheels : null,
    cs: c.th_details ? c.th_details.case : null,
    nm: c.new_model || undefined,
    sth: c.super_treasure_hunt || undefined, // STH-ul propriu-zis (nu varianta clasică)
  }));

await mkdir(join(ROOT, "app"), { recursive: true });
const out = { v: db.generated_at, years: db.years, cars };
await writeFile(join(ROOT, "app", "db.json"), JSON.stringify(out), "utf8");
console.log(`app/db.json: ${cars.length} mașini, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`);
