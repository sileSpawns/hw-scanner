// Calculează statisticile de preț dintr-un fișier brut data/prices/*.raw.json (vânzări eBay culese de mână):
// mediana, apoi media prețurilor între ½ și 2× mediana („clean”, prețul afișat), min, max.
// Utilizare:  node tools/price-stats.mjs data/prices/ebay-sold-th-2025.raw.json   (scrie ebay-sold-th-2025.json)
import fs from "node:fs";
const src = process.argv[2];
const raw = JSON.parse(fs.readFileSync(src, "utf8"));
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const cars = raw.cars.map((c) => {
  if (!c.p?.length) return { ...c };
  const md = median(c.p), keep = c.p.filter((x) => x >= md / 2 && x <= md * 2);
  return { ...c, median: md, clean: +(keep.reduce((s, x) => s + x, 0) / keep.length).toFixed(2), min: Math.min(...c.p), max: Math.max(...c.p) };
});
const out = src.replace(/\.raw\.json$/, ".json");
fs.writeFileSync(out, JSON.stringify({ checked: raw.checked, currency: raw.currency, cars }, null, 1));
console.log(`${out}: ${cars.length} mașini`);
