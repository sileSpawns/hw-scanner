# Hot Wheels Scanner

Scanner pentru mașinuțe Hot Wheels **mainline, cartonaș scurt (Europa)**: pui camera pe raft și aplicația îți arată direct pe ecran ce mașini sunt acolo și te anunță când găsește una rară (Super Treasure Hunt, Treasure Hunt, modele căutate).

## Baza de date (`data/`)

| Fișier | Ce conține |
|---|---|
| `hotwheels-mainline.json` | Toate mașinile mainline 2023–2027 (1909 intrări, din care 1734 pe cartonaș scurt EU): baza folosită de aplicație |
| `hotwheels-mainline.csv` | Același conținut, se deschide în Excel |
| `rare.csv` | Doar Treasure Hunt + Super Treasure Hunt (99 de mașini) |
| `watchlist.json` | Reguli **editabile** pentru modele căutate (JDM, Porsche, VW…) |
| `raw/` | Datele brute descărcate de pe wiki |

Acoperire:

| An | Intrări | Numere 1–250 | TH | STH | Exclusiv SUA |
|---|---|---|---|---|---|
| 2024 | 441 | 250 | 15 | 15 | 41 |
| 2025 | 440 | 250 | 15 | 15 | 37 |
| 2026 | 440 | 250 | 15 | 15 | 39 |
| 2027 | 133 | 104 (în curs) | 4 | 5 | 17 |

Câmpuri principale pentru fiecare mașină: `year`, `col` (numărul din colț, ex. 6 din „6/250”), `name` (textul de sub mașină, ex. „RD-06”), `variant` („2nd Color”…), `series` + `series_num/series_total` (ex. X-Raycers 1/5), `toy_number` (codul de pe spate, ex. JJH84), `label` (textul afișat pe ecran: „SUPER TREASURE HUNT” (și pentru varianta clasică a unui STH) / „TREASURE HUNT” / „Căutat”), `rarity` (`STH` / `TH` / `WANTED` / null), `has_sth_variant`, `exclusive` + `eu_short_card`, `th_details` (culoare, roți, cutia A–Q), `image` (poza pentru afișarea pe ecran).

### Actualizare

Wiki-ul se completează pe măsură ce apar valurile noi (2027 e la jumătate). Ca să reîmprospătezi:

```powershell
node tools/fetch-wiki.mjs 2024 2025 2026 2027
```
```powershell
node tools/build-db.mjs
```

Sursa: [Hot Wheels Wiki](https://hotwheels.fandom.com) (licență CC BY-SA: păstrează atribuirea dacă publici datele).

## Ce am învățat din date (important pentru scanner)

1. **Treasure Hunt-urile au număr propriu.** Niciun TH nu împarte numărul „x/250” cu altă mașină de pe cartonașul EU. Deci un TH se recunoaște sigur doar din număr + nume.
2. **Super Treasure Hunt-urile au ACELAȘI număr ca versiunea normală.** Toate cele 50 de STH împart numărul cu mașina obișnuită. Textul nu ajunge: aplicația trebuie să se uite și la grafică (flacără **aurie** în cerc pe carton, în spatele mașinii; roți de cauciuc; vopsea Spectraflame). De aceea aplicația anunță direct **SUPER TH** pe orice mașină cu unul dintre cele 15 numere pe an care au variantă STH, chiar dacă poate fi varianta clasică: verificarea finală o faci tu.
3. **Numele + numărul identifică aproape mereu anul.** Doar 4 combinații se repetă între ani; acolo departajează seria (ex. „X-Raycers 1/5”).
4. **Culorile a doua/a treia** au același număr și nume: le deosebim după grafică (comparăm cu poza din bază).

## Aplicația web (`app/`)

Aplicație web pentru iPhone/Android: deschizi linkul în Safari, apoi „Partajare › Adaugă pe ecranul principal”.

- **Scanare**: cameră live sau „Poză”. Citește numărul „N/250”, seria „n/m” și numele, apoi lipește pe fiecare cartonaș o etichetă: SUPER TH (auriu; apare și pe varianta clasică a unui STH, verifici tu), TREASURE HUNT (verde), Căutat (albastru). La mașinile rare încercuiește cartonașul, face marginea ecranului să clipească și vibrează (fără sunete).
- Când a citit doar numărul și acesta corespunde mai multor mașini, arată „Posibil …” și te lasă să alegi mașina corectă.
- **Strat AR**: fiecare cartonaș citit se colorează pe ecran: **roșu** = nu e de interes, **verde** (pulsează) = STH / TH / căutat sau posibil rar.
- **Sesiunea de hunt (lotul)**: fiecare nume citit sigur votează pentru **toți anii în care există** mașina cu acel nume (citit împreună cu „N/250”: doar anul acela). Pe un stand mașinile sunt aproape toate din același an, deci anul comun iese în față după ~5 nume, chiar dacă fiecare nume luat separat apare în 2-3 ani. Când un an acoperă ≥75% din ultimele 15 nume și are avans de 2, aplicația arată „Lot din 2026” și lista cu TH și STH din colecția acelui an, cu cele deja văzute bifate. Anul lotului ajută apoi la alegerea anului pentru fiecare nume. „Începe un lot nou” resetează; la trecerea la un stand din alt an, lotul se schimbă singur.
- **Citirea textului (din filmări reale la raft)**: numele e albastru pe alb și aproape mereu înclinat (5-30°). Înainte de OCR imaginea se îndreaptă după unghiul dominant al liniilor (`app/vision.js`), altfel Tesseract nu citește nimic. Din când în când se încearcă și rotirea cu ±90° pentru cartonașe întoarse.
- **Verde / roșu / galben „?”**: mașina e identificată din nume, numărul din dreapta sus (alb pe albastru, citit cu o trecere OCR inversată), serie, ecusonul de an și culoarea mașinii comparată cu poza din bază. Cât timp nu e sigur care variantă e, cartonașul e galben cu „?”.
- **Camera rămâne pe lentila principală (1x)**: pe iPhone camera implicită sare singură pe ultra-wide/macro când te apropii; aplicația alege lentila principală și o ține fixă. Butonul „Cam” de jos trece prin camerele din spate (alegerea e ținută minte).
- **Alte serii, nu doar mainline**: Car Culture, Team Transport, 2-Packs, Boulevard, Pop Culture, Fast & Furious Premium, Monster Trucks, Mystery Models, RLC, Elite 64 (2.646 de mașini, 2021–2027), cu **chase-urile** fiecărui set (Car Culture „0/5”, F&F Spectraflame, RLC cromat, TH la Monster Trucks). În „Vânătoare › Alte serii”, în căutare și pe cameră (după nume + numele setului / „Car Culture” / „Metal/Metal”). Detalii: [docs/SERII.md](docs/SERII.md).
- **Fiecare sesiune de cameră e înregistrată** (video + jurnal: ce s-a recunoscut, la ce secundă, cât a durat fiecare cadru). Rămâne doar pe telefon; din „Ani › Înregistrări” o trimiți (de ex. în Google Drive) sau o ștergi. Se poate opri din aceeași fereastră. „● REC” jos arată că înregistrează.
- **Toate loturile de pe raft**: din mașinile recunoscute sigur se estimează lotul (an + case A, B, C…) fiecăreia; dacă pe raft sunt mai mulți ani și loturi, lista arată TH/STH-urile tuturor.
- **Orice TH/STH posibil e semnalat complet** (încercuire, vibrație, „· verifică” dacă citirea e nesigură); tu verifici dacă e cel rar sau un dud.
- **Posibil DUD**: când lotul e cunoscut și s-au citit cel puțin 10 mașini fără niciun TH/STH, bara de lot arată „posibil DUD”.
- **Teste**: `node tools/test-match.mjs` (citiri reale din filmări, fără cameră) și modul „cameră falsă” pe localhost. Rezultatele și ce am învățat din filmări: [docs/TESTING.md](docs/TESTING.md).
- **Vânătoare**: lista TH/STH pentru anii aleși + căutare după număr sau nume.
- **Găsite**: istoricul mașinilor rare găsite (salvat pe telefon).
- Butonul „Ani” de sus: alegi ce ani sunt pe raft (implicit 2026 și 2027).

Citirea textului (OCR) se face pe telefon cu Tesseract.js, deci baza și pozele nu pleacă nicăieri. La prima pornire se descarcă ~10 MB, apoi aplicația merge și offline.

Publicare (GitHub Pages, branch-ul `gh-pages` = conținutul folderului app/), după ce faci commit:

```powershell
git subtree push --prefix app origin gh-pages
```

Rulare locală pe PC:

```powershell
node tools/serve.mjs 8080
```

După ce actualizezi baza (`fetch-wiki` + `build-db`), regenerează și varianta pentru aplicație:

```powershell
node tools/build-app-db.mjs
```
