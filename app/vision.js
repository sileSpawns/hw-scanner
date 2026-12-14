// Pregătirea imaginii pentru OCR: decupare, rotire (îndreptarea textului), mărire, alb-negru.
// Din filmările reale de la raft: numele e scris cu albastru pe alb, des înclinat cu 5-20°
// (telefonul nu stă drept) și uneori complet vertical (telefon întors). Tesseract citește
// aproape doar text orizontal, așa că îndreptăm imaginea înainte de OCR.

// Unghiul dominant al liniilor din imagine (marginile cartonașelor, rândurile de text), în grade,
// în intervalul [-45, 45). Dacă rotim imaginea cu -unghi, liniile devin orizontale/verticale.
export function estimateSkew(src, sx, sy, sw, sh) {
  const S = 360;
  const k = S / Math.max(sw, sh);
  const w = Math.max(8, Math.round(sw * k)), h = Math.max(8, Math.round(sh * k));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  const p = x.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < p.length; i += 4, j++) g[j] = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
  // histogramă a orientării gradientului (modulo 90°), ponderată cu tăria muchiei
  const BINS = 90, hist = new Float32Array(BINS);
  for (let yy = 1; yy < h - 1; yy++) {
    for (let xx = 1; xx < w - 1; xx++) {
      const i = yy * w + xx;
      const gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1];
      const gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1];
      const m = gx * gx + gy * gy;
      if (m < 4000) continue;
      let a = Math.atan2(gy, gx) * 180 / Math.PI; // direcția normalei
      a = ((a % 90) + 90) % 90; // 0..90
      hist[Math.floor(a) % BINS] += Math.sqrt(m);
    }
  }
  // netezim și luăm vârful
  let best = 0, bi = 0;
  for (let b = 0; b < BINS; b++) {
    let s = 0;
    for (let d = -2; d <= 2; d++) s += hist[(b + d + BINS) % BINS] * (3 - Math.abs(d));
    if (s > best) { best = s; bi = b; }
  }
  let ang = bi + 0.5;
  if (ang >= 45) ang -= 90;
  return ang; // normala liniilor e la „ang” față de axe => liniile sunt înclinate cu „ang”
}

// Decupează (sx,sy,sw,sh) din src, rotește cu „rot” grade, aduce latura lungă la „side” (max x3),
// și face alb-negru. Canalul roșu dă cel mai mult contrast pentru textul albastru pe alb.
// Întoarce canvasul și funcția care duce un punct din canvas înapoi în coordonatele decupajului.
export function prepCanvas(src, sx, sy, sw, sh, side, rot = 0, mode = "red") {
  const k = Math.min(3, side / Math.max(sw, sh));
  const w = Math.round(sw * k), h = Math.round(sh * k);
  const r = rot * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r);
  const cw = Math.round(w * Math.abs(cs) + h * Math.abs(sn)), ch = Math.round(w * Math.abs(sn) + h * Math.abs(cs));
  const c = document.createElement("canvas");
  c.width = cw; c.height = ch;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.fillStyle = "#fff"; x.fillRect(0, 0, cw, ch);
  x.imageSmoothingQuality = "high";
  x.translate(cw / 2, ch / 2); x.rotate(r);
  x.drawImage(src, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
  x.setTransform(1, 0, 0, 1, 0, 0);
  const d = x.getImageData(0, 0, cw, ch), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const v = mode === "red" ? p[i] : 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    p[i] = p[i + 1] = p[i + 2] = v;
  }
  x.putImageData(d, 0, 0);
  // punct din canvas -> punct în decupaj (coordonate sursă relative la sx,sy)
  const back = (px, py) => {
    const dx = px - cw / 2, dy = py - ch / 2;
    const ux = dx * cs + dy * sn, uy = -dx * sn + dy * cs; // rotire inversă
    return { x: (ux + w / 2) / k, y: (uy + h / 2) / k };
  };
  // cutie din canvas -> cutie (aliniată la axe) în decupaj
  const backBox = (b) => {
    const pts = [back(b.x0, b.y0), back(b.x1, b.y0), back(b.x0, b.y1), back(b.x1, b.y1)];
    return { x0: Math.min(...pts.map((q) => q.x)), x1: Math.max(...pts.map((q) => q.x)), y0: Math.min(...pts.map((q) => q.y)), y1: Math.max(...pts.map((q) => q.y)) };
  };
  return { canvas: c, backBox };
}
