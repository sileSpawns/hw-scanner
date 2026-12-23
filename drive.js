// Urcarea sesiunilor înregistrate în Google Drive-ul utilizatorului (folderul „HW Scanner – sesiuni”).
// Logarea e a utilizatorului (Google Identity Services, în fereastra Google); aplicația primește doar un
// jeton de o oră, cu dreptul „drive.file”: vede și scrie DOAR fișierele create de ea, nimic altceva din Drive.
// Client ID-ul OAuth nu e secret (e public în orice aplicație web); îl creează proprietarul în Google Cloud.

export const GOOGLE_CLIENT_ID = "464402901776-tsan5kvq9mr33g2hkte51f64uml62a8j.apps.googleusercontent.com";
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const FOLDER_NAME = "HW Scanner – sesiuni";
const CHUNK = 8 * 1024 * 1024; // urcare în bucăți de 8 MB: o întrerupere nu o ia de la zero

let token = null, tokenExp = 0, tokenClient = null, gisReady = null;

export const driveConfigured = () => !!GOOGLE_CLIENT_ID;
export const driveConnected = () => !!token && Date.now() < tokenExp - 60000;
// utilizatorul a conectat Drive cel puțin o dată: legătura (care ține doar o oră) se reface singură la următoarea apăsare
export const driveWanted = () => localStorage.getItem("hw.driveWanted") === "1";

function loadGIS() {
  if (gisReady) return gisReady;
  gisReady = new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { gisReady = null; reject(new Error("Nu pot încărca logarea Google (fără internet?)")); };
    document.head.append(s);
  });
  return gisReady;
}
// preîncărcăm scriptul, ca apăsarea pe „Conectează” să deschidă fereastra imediat (iPhone blochează ferestrele deschise târziu)
export function prepareDrive() { if (driveConfigured()) loadGIS().catch(() => {}); }

// Trebuie apelată direct dintr-o apăsare de buton.
export function connectDrive({ silent = false } = {}) {
  return new Promise((resolve, reject) => {
    if (!driveConfigured()) return reject(new Error("Google Drive nu e configurat încă (lipsește Client ID)"));
    if (!window.google?.accounts?.oauth2) { loadGIS().catch(() => {}); return reject(new Error("Logarea Google încă se încarcă; mai apasă o dată")); }
    tokenClient ||= google.accounts.oauth2.initTokenClient({ client_id: GOOGLE_CLIENT_ID, scope: SCOPE, callback: () => {} });
    tokenClient.callback = (r) => {
      if (r.error) return reject(new Error(r.error_description || r.error));
      token = r.access_token;
      localStorage.setItem("hw.driveWanted", "1");
      tokenExp = Date.now() + (+r.expires_in || 3600) * 1000;
      resolve();
    };
    tokenClient.error_callback = (e) => reject(new Error(e?.message || e?.type || "Logare anulată"));
    tokenClient.requestAccessToken({ prompt: silent ? "" : "" });
  });
}
export function disconnectDrive() {
  if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token, () => {});
  token = null; tokenExp = 0;
  localStorage.removeItem("hw.driveFolder");
  localStorage.removeItem("hw.driveWanted");
}

async function api(url, opts = {}) {
  if (!driveConnected()) throw Object.assign(new Error("Drive deconectat"), { auth: true });
  const r = await fetch(url, { ...opts, headers: { Authorization: "Bearer " + token, ...(opts.headers || {}) } });
  if (r.status === 401) { token = null; throw Object.assign(new Error("Logarea Google a expirat"), { auth: true }); }
  return r;
}

async function folderId() {
  const cached = localStorage.getItem("hw.driveFolder");
  if (cached) {
    const r = await api(`https://www.googleapis.com/drive/v3/files/${cached}?fields=id,trashed`);
    if (r.ok && !(await r.json()).trashed) return cached;
  }
  const q = encodeURIComponent(`name = '${FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  const found = await (await api(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`)).json();
  let id = found.files?.[0]?.id;
  if (!id) {
    const r = await api("https://www.googleapis.com/drive/v3/files?fields=id", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
    });
    if (!r.ok) throw new Error("Nu pot crea folderul în Drive: " + r.status);
    id = (await r.json()).id;
  }
  localStorage.setItem("hw.driveFolder", id);
  return id;
}

// urcare „resumable”: întâi cerem o adresă de urcare, apoi trimitem fișierul în bucăți
async function uploadFile(blob, name, mime, parent, onProgress) {
  const start = await api("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mime, "X-Upload-Content-Length": String(blob.size) },
    body: JSON.stringify({ name, parents: [parent], mimeType: mime }),
  });
  if (!start.ok) throw new Error("Drive a refuzat urcarea: " + start.status);
  const loc = start.headers.get("Location");
  if (!loc) throw new Error("Drive nu a dat adresa de urcare");
  let off = 0;
  while (off < blob.size) {
    const end = Math.min(off + CHUNK, blob.size);
    const r = await api(loc, { method: "PUT", headers: { "Content-Range": `bytes ${off}-${end - 1}/${blob.size}` }, body: blob.slice(off, end) });
    if (r.status === 308) {
      const range = r.headers.get("Range"); // „bytes=0-8388607”: cât a primit serverul
      off = range ? +range.split("-")[1] + 1 : end;
    } else if (r.ok) {
      onProgress?.(1);
      return (await r.json()).id;
    } else throw new Error("Urcarea s-a oprit: " + r.status);
    onProgress?.(off / blob.size);
  }
  // fișier gol sau terminat exact la ultima bucată fără răspuns final
  throw new Error("Urcare neterminată");
}

// urcă o înregistrare (video + jurnal); întoarce id-urile din Drive
export async function uploadRecording(rec, baseName, onProgress) {
  const parent = await folderId();
  const ext = rec.mime.includes("mp4") ? "mp4" : "webm";
  const logBlob = new Blob([JSON.stringify({ ...rec.log, dur: rec.dur, mime: rec.mime }, null, 1)], { type: "application/json" });
  const logId = await uploadFile(logBlob, `${baseName}.json`, "application/json", parent);
  const videoId = await uploadFile(rec.blob, `${baseName}.${ext}`, rec.mime, parent, onProgress);
  return { videoId, logId };
}
