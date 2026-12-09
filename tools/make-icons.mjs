// Generează icon-180.png și icon-512.png (fără dependențe): pătrat albastru, inel alb, flacără portocalie.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const APP = join(dirname(fileURLToPath(import.meta.url)), "..", "app");

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x / size, y / size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
function pixel(u, v) {
  const dx = u - 0.5, dy = v - 0.5, d = Math.hypot(dx, dy);
  let col = mix([29, 111, 224], [13, 63, 153], v); // fond albastru
  if (Math.abs(d - 0.33) < 0.025) col = [255, 255, 255]; // inel
  // flacără: lacrimă cu vârful în sus
  const fy = (v - 0.36) / 0.36, fx = (u - 0.5) / 0.2;
  if (fy >= 0 && fy <= 1 && Math.abs(fx) <= Math.sin(Math.PI * Math.min(1, fy * 0.9 + 0.1)) * (0.5 + fy * 0.5)) {
    col = mix([255, 210, 63], [255, 106, 0], Math.min(1, Math.hypot(fx * 0.8, 1 - fy) * 0.9));
  }
  return col;
}
for (const s of [180, 512]) writeFileSync(join(APP, `icon-${s}.png`), png(s, pixel));
console.log("ok");
