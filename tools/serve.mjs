// Server local pentru testare: node tools/serve.mjs [port]
// /_test/* servește poze de test dintr-un folder separat (variabila HW_TEST_DIR), ca să nu ajungă în aplicație.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, dirname, normalize } from "node:path";
import { fileURLToPath } from "node:url";
const APP = join(dirname(fileURLToPath(import.meta.url)), "..", "app");
const TEST = process.env.HW_TEST_DIR;
const port = +process.env.PORT || +process.argv[2] || 8080;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp" };
createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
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
