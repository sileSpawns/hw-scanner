# Urcarea automată a sesiunilor în Google Drive

Fiecare pornire a camerei e înregistrată (video + jurnal). Cu Google Drive conectat, după fiecare
sesiune fișierele se urcă singure în folderul **„HW Scanner – sesiuni”** din Drive-ul tău, apoi
video-ul se șterge de pe telefon. Fără semnal sau cu logarea expirată, rămân în coadă pe telefon.

Aplicația cere doar dreptul `drive.file`: vede și scrie **numai fișierele create de ea**, nu restul Drive-ului.

## 1. Client ID (o singură dată, ~10 minute, gratuit)

1. Deschide <https://console.cloud.google.com/> cu contul Google în care vrei sesiunile.
2. Sus, **Select a project → New project**, nume `HW Scanner` → **Create**.
3. **APIs & Services → Library**, caută **Google Drive API** → **Enable**.
4. **APIs & Services → OAuth consent screen** (sau „Google Auth Platform → Branding”):
   - User type **External**, nume aplicație `HW Scanner`, emailul tău la contact → salvează;
   - la **Audience / Test users** adaugă adresa ta de Gmail (aplicația rămâne „în testare”, doar pentru tine).
5. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**, nume `HW Scanner web`;
   - **Authorized JavaScript origins**: `https://silespawns.github.io` și `http://localhost:8082` (pentru teste);
   - **Create** → copiază **Client ID** (arată ca `123456-abc….apps.googleusercontent.com`).
     Nu e nevoie de „Client secret”.
6. Trimite Client ID-ul (nu e secret; e public în orice aplicație web). Se pune în `app/drive.js`
   (`GOOGLE_CLIENT_ID`) și se publică.

## 2. Pe telefon

Ani › Înregistrări › **Conectează Drive** → alegi contul → permiți accesul. Logarea ține o oră; după aceea,
la următoarea sesiune, aplicația spune câte sesiuni așteaptă și reconectezi din același loc.

## 3. Pe calculator (ca sesiunile să ajungă la analiză)

Instalează **Google Drive for desktop** (<https://www.google.com/drive/download/>), loghează-te cu același cont.
Folderul apare pe disc (de ex. `G:\My Drive\HW Scanner – sesiuni`) și se sincronizează singur.
De acolo clipurile se rulează pas cu pas prin aplicație (vezi `docs/TESTING.md`).
