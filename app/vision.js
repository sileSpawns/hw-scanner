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
  // în aceeași buclă scriem și imaginea PGM (gri, 1 octet/pixel) pe care o primește direct cititorul OCR (app.js)
  const head = new TextEncoder().encode(`P5\n${cw} ${ch}\n255\n`);
  const pgm = new Uint8Array(head.length + cw * ch);
  pgm.set(head);
  for (let i = 0, j = head.length; i < p.length; i += 4, j++) {
    // red: nume albastre pe alb; inv: numere albe pe albastru (N/250), inversate ca să fie text închis pe fond deschis
    const v = mode === "red" ? p[i] : mode === "inv" ? 255 - p[i] : Math.round(0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]);
    p[i] = p[i + 1] = p[i + 2] = pgm[j] = v;
  }
  x.putImageData(d, 0, 0);
  c.pgm = pgm;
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
  // desenează imaginea COLOR, cu aceeași rotire și scară ca acest canvas (pentru decupajele mărite din app.js)
  const paint = (ctx) => { ctx.translate(cw / 2, ch / 2); ctx.rotate(r); ctx.drawImage(src, sx, sy, sw, sh, -w / 2, -h / 2, w, h); };
  return { canvas: c, backBox, paint };
}

// Semnătura de culoare a unei zone: histogramă de nuanțe (12 × 30°) ponderată cu saturația, plus „negru”.
// Albul și griul deschis sunt ignorate (fundalul pozelor din bază, blisterul), la fel albastrul deschis
// al cerului de pe cartonaș (skipSky). Folosită doar ca să aleagă între variante (ani/culori) ale aceluiași nume.
export function colorSig(px, w, x0, y0, x1, y1, skipSky = false) {
  const h = new Float32Array(13);
  let tot = 0;
  x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0));
  x1 = Math.min(w, Math.round(x1)); y1 = Math.min(px.length / 4 / w, Math.round(y1));
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const i = (y * w + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx < 56) { h[12] += 0.6; tot += 0.6; continue; } // negru / foarte închis
      const s = (mx - mn) / mx;
      if (s < 0.25) continue; // alb, gri
      const d = mx - mn;
      let hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      hue = (hue * 60 + 360) % 360;
      if (skipSky && hue >= 190 && hue <= 225 && mx > 150) continue; // cerul de pe cartonaș
      h[Math.floor(hue / 30) % 12] += s;
      tot += s;
    }
  }
  if (tot) for (let k = 0; k < 13; k++) h[k] /= tot;
  return h;
}
export const sigSimilarity = (a, b) => { let s = 0; for (let k = 0; k < 13; k++) s += Math.min(a[k], b[k]); return s; };

// Mișcarea imaginii între două cadre video (cât s-a deplasat conținutul, în pixeli ai decupajului), ca dreptunghiurile
// de pe ecran să urmeze cartonașele ÎNTRE citirile OCR (care vin doar de câteva ori pe secundă). Imagine mică, gri,
// potrivire prin suma diferențelor absolute: întâi grosier (64 px lățime, ±8 px), apoi fin (128 px, ±2 px).
// Întoarce null când imaginea n-are destule detalii sau potrivirea e nesigură (atunci dreptunghiurile stau pe loc).
export function createMotion() {
  const W = 128;
  let prev = null, prevS = null, h = 0, c = null, x = null;
  const half = (g, w, hh) => {
    const w2 = w >> 1, h2 = hh >> 1, o = new Uint8Array(w2 * h2);
    for (let y = 0; y < h2; y++) for (let xx = 0; xx < w2; xx++) {
      const i = (y * 2) * w + xx * 2;
      o[y * w2 + xx] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1]) >> 2;
    }
    return o;
  };
  // cea mai bună deplasare (dx,dy) în [cx-R, cx+R] × [cy-R, cy+R] pentru care cur(x) ≈ old(x - d)
  const search = (cur, old, w, hh, R, cx, cy, step) => {
    const m = R + Math.max(Math.abs(cx), Math.abs(cy)) + 1;
    let best = Infinity, second = Infinity, bx = 0, by = 0, n = 0;
    for (let dy = cy - R; dy <= cy + R; dy++) for (let dx = cx - R; dx <= cx + R; dx++) {
      let s = 0; n = 0;
      for (let y = m; y < hh - m; y += step) {
        const r = y * w, ro = (y - dy) * w - dx;
        for (let xx = m; xx < w - m; xx += step) { s += Math.abs(cur[r + xx] - old[ro + xx]); n++; }
      }
      if (s < best) { second = best; best = s; bx = dx; by = dy; } else if (s < second) second = s;
    }
    return { dx: bx, dy: by, sad: best / Math.max(1, n), second: second / Math.max(1, n) };
  };
  return {
    reset() { prev = null; },
    // src: video; (sx,sy,sw,sh): zona vizibilă pe ecran. Întoarce {dx,dy} în pixeli ai sursei.
    step(src, sx, sy, sw, sh) {
      const nh = Math.max(16, Math.round(W * sh / sw)) & ~1;
      if (!c || h !== nh) { c = document.createElement("canvas"); c.width = W; c.height = h = nh; x = c.getContext("2d", { willReadFrequently: true }); prev = null; }
      x.drawImage(src, sx, sy, sw, sh, 0, 0, W, h);
      const p = x.getImageData(0, 0, W, h).data, g = new Uint8Array(W * h);
      let mean = 0;
      for (let i = 0, j = 0; j < g.length; i += 4, j++) { g[j] = (p[i] + 2 * p[i + 1] + p[i + 2]) >> 2; mean += g[j]; }
      mean /= g.length;
      let vari = 0; for (let j = 0; j < g.length; j += 7) vari += (g[j] - mean) ** 2;
      vari /= g.length / 7;
      const gS = half(g, W, h);
      const old = prev, oldS = prevS;
      prev = g; prevS = gS;
      if (!old || vari < 60) return null; // imagine uniformă (perete, mână peste cameră): nu ghicim
      const a = search(gS, oldS, W >> 1, h >> 1, 8, 0, 0, 1);
      const b = search(g, old, W, h, 2, a.dx * 2, a.dy * 2, 2);
      // vârf clar: cea mai bună potrivire trebuie să fie vizibil mai bună decât a doua (altfel e o textură repetată / neclară)
      if (b.sad > 28) return null; // cadre prea diferite (mișcare prea mare, neclaritate): nu ghicim
      const k = sw / W;
      return { dx: b.dx * k, dy: b.dy * k };
    },
  };
}
