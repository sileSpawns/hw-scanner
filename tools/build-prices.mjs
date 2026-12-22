// Builds app/prices.json from data/prices/ebay-sold-*.json (the files with computed stats).
// Mainline: key "year-number" → { sth?, th? }. Premium: key = id from app/premium.json.
// Run: node tools/build-prices.mjs
import fs from "node:fs";

const dir = "data/prices";
const read = (f) => JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8"));
const slim = (c) => c.p?.length
  ? { r: Math.round(c.clean), mn: Math.round(c.min), mx: Math.round(c.max), k: c.p.length, ...(c.note ? { w: c.note } : {}) }
  : { r: null, k: 0, ...(c.note ? { w: c.note } : {}) };

const out = { checked: null, cur: "USD", m: {}, p: {} };

for (const f of fs.readdirSync(dir)) {
  const m = f.match(/^ebay-sold-(sth|th)-(\d{4})\.json$/);
  if (!m) continue;
  const [, kind, y] = m;
  const j = read(f);
  out.checked ??= j.checked;
  for (const c of j.cars) (out.m[`${y}-${c.n}`] ??= {})[kind] = slim(c);
}

// Chase-uri premium: potrivire după linie + an + nume (scorul = cuvinte comune).
const prem = JSON.parse(fs.readFileSync("app/premium.json", "utf8")).cars;
const words = (s) => s.toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w.length > 1);
const chase = read("ebay-sold-chase.json");
const missed = [];
for (const c of chase.cars) {
  const cands = prem.filter((x) => x.li === c.li && x.y === c.y && x.l === "CHASE");
  const want = words(c.name);
  let best = null, bs = 0;
  for (const x of cands) {
    const have = new Set(words(x.name));
    const s = want.filter((w) => have.has(w)).length / Math.max(have.size, 1);
    if (s > bs) { bs = s; best = x; }
  }
  if (!best || bs < 0.5) { missed.push(`${c.li} ${c.y} ${c.name}`); continue; }
  out.p[best.id] = slim(c);
}

fs.writeFileSync("app/prices.json", JSON.stringify(out));
console.log(`mainline: ${Object.keys(out.m).length} · premium: ${Object.keys(out.p).length}${missed.length ? " · nepotrivite: " + missed.join("; ") : ""}`);
