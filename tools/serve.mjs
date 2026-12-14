// Server local pentru testare: node tools/serve.mjs [port]
// /_test/* servește poze de test dintr-un folder separat (variabila HW_TEST_DIR), ca să nu ajungă în aplicație.
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { join, extname, dirname, normalize } from "node:path";
import { fileURLToPath } from "node:url";
const APP = join(dirname(fileURLToPath(import.meta.url)), "..", "app");
const TEST = process.env.HW_TEST_DIR;
const VID = process.env.HW_VID_DIR; // /_vid/* : videoclipuri de test, cu suport Range
const OUT = process.env.HW_OUT_DIR; // POST /_save/<nume> : salvează cadre extrase (doar pentru testare locală)
const port = +process.env.PORT || +process.argv[2] || 8080;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".mov": "video/quicktime", ".mp4": "video/mp4" };
createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (req.method === "POST" && p.startsWith("/_save/") && OUT) {
    const name = p.slice(7).replace(/[^\w.-]/g, "_"); const chunks = [];
    for await (const c of req) chunks.push(c);
    await mkdir(OUT, { recursive: true }); await writeFile(join(OUT, name), Buffer.concat(chunks));
    res.writeHead(200).end("ok"); return;
  }
  const vidRoot = p.startsWith("/_vid/") ? VID : p.startsWith("/_test/") && /\.(mp4|mov)$/i.test(p) ? TEST : null;
  if (vidRoot) {
    const file = normalize(join(vidRoot, p.slice(p.indexOf("/", 1))));
    if (!file.startsWith(normalize(vidRoot))) { res.writeHead(403).end(); return; }
    try {
      const size = (await stat(file)).size; const type = TYPES[extname(file).toLowerCase()] || "application/octet-stream";
      const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
      if (m) {
        const a = m[1] ? +m[1] : size - +m[2], b = m[1] && m[2] ? +m[2] : size - 1;
        res.writeHead(206, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Range": `bytes ${a}-${b}/${size}`, "Content-Length": b - a + 1 });
        createReadStream(file, { start: a, end: b }).pipe(res);
      } else { res.writeHead(200, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": size }); createReadStream(file).pipe(res); }
    } catch { res.writeHead(404).end("not found"); }
    return;
  }
  let root = APP;
  if (p.startsWith("/_test/") && TEST) { root = TEST; p = p.slice(6); }
  if (p.endsWith("/")) p += "index.html";
  const file = normalize(join(root, p));
  if (!file.startsWith(normalize(root))) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" }).end(body);
  } catch { res.writeHead(404).end("not found"); }
}).listen(port, () => console.log(`HW Scanner: http://localhost:${port}`));
