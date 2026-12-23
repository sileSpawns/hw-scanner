# Testare: filmări reale din magazin

Teste făcute pe 14 decembrie 2026, pe 6 clipuri filmate cu iPhone la raft (4K, HEVC).
Clipurile **nu fac parte din proiect** și nu se publică: rămân local, pe calculator.

## Cum testăm

### 1. Teste rapide, fără cameră (oricând)

```
node tools/test-match.mjs
```

47 de verificări pe **texte citite real de OCR** din filmări, cu greșelile lor
(„SALT STREAXER”, „PRIFT BOX”, „79 CHEVY CNEVETTE”...). Verifică și:
- alarmele false de evitat: „1970 Pontiac Firebird” obișnuit nu e anunțat ca STH-ul „'67 Pontiac Firebird 400”;
- alegerea anului după serie („10/10”) și după ecusonul de an („2026”);
- detecția anului lotului din numele văzute.

Rulează-l după orice schimbare în `app/match.js`.

### 2. Clip din magazin ca „cameră falsă” (test cap-coadă)

1. Convertește clipul iPhone (HEVC, pe care browserul de pe calculator nu-l poate reda) în H.264, la rezoluția camerei din aplicație:
   ```
   ffmpeg -i IMG_2691.MOV -vf "scale=1080:-2,fps=30" -an -c:v libx264 -crf 23 -pix_fmt yuv420p v2691.mp4
   ```
2. Pornește serverul local cu folderul de test și folderul de jurnale:
   ```
   HW_TEST_DIR=<folder cu clipuri> HW_OUT_DIR=<folder jurnale> node tools/serve.mjs 8082
   ```
3. Deschide `http://localhost:8082/?fakecam=/_test/v2691.mp4&rate=0.25`.
   Aplicația pornește cu o sesiune curată, folosește clipul în locul camerei (încetinit la 25%,
   cât ar dura o trecere calmă pe lângă raft) și, la final, salvează jurnalul în
   `HW_OUT_DIR/live_v2691.json`: fiecare mașină recunoscută, textul citit, momentul, anul lotului.
   Modul funcționează **doar pe localhost**.
4. **Recomandat: pas cu pas**, `?fakecam=/_test/v2691.mp4&step=0.5`. Clipul stă pe loc și avansează
   cu 0,5 s după fiecare cadru citit, deci rezultatul nu mai depinde de viteza calculatorului sau de
   panoul ascuns (în timp real, același clip a dat între 6 și 24 de cadre). `&passes=old` rulează
   ciclul de treceri OCR de dinainte, pentru comparații A/B.

Pe GitHub Pages modul de test e inactiv.

## Rezultate (versiunea curentă)

| Clip | Ce se vede | Cadre analizate | Mașini recunoscute | Lot |
|---|---|---|---|---|
| IMG_2691 | stand, filmat de jos: blistere cu numele pe margine | 43 | 13 corecte, 0 greșite | **2026** după 2,9 s |
| IMG_2690 | ladă + stand de jos, cartonașe și verticale | 67 | 11 corecte, 0 greșite | **2026** după 7,5 s |
| IMG_2697 | stand cu cârlige, de jos | 27 | 7 corecte, 0 greșite | **2026** după 2,8 s |
| IMG_2693 | cartonașe albastre văzute din față, pe cârlige | 17–21 | 0–1 (Kei Swap #80, după număr + serie) | nedetectat |
| IMG_2700 | coș rotund, mașini amestecate | 20–34 | 0–1 (1972 Datsun Sunny Coupe 2026 #211, Căutat) | nedetectat |
| IMG_2692 | podea (fără cartonașe) | – | – | – |
| IMG_2698 | Drift-Ender pe cârlig (dud), apoi stivă de blistere de jos | 16 | 5 corecte: **Drift-Ender încercuit verde, „SUPER TH · verifică”** la 4,6 s; Deora Too'nd, Super Twin Mill, El Segundo Rallye | nedetectat (prea puține nume) |

Niciun clip nu conține un TH sau STH. Clipurile 2690, 2691 și 2697 arată ca un **lot „dud”**.

### Rulare pas cu pas (0,5 s), după citirea numerelor albe, culoare și loturi (14.12.2026)

| Clip | Cadre | Mașini | Lot | Loturi (case) pe raft |
|---|---|---|---|---|
| IMG_2691 | 34 | 15 corecte; Hako Type D: culoarea alege 2026 (0,68) în loc de 2027 | **2026** la 3,5 s | ’26 C, D, F, J, K, M |
| IMG_2690 | 53 | 8 (ciclul vechi: 8); vezi limitări la „GRAND SPORT 3” | **2026** la 18,5 s | ’26 C, F, G, H, K, M |
| IMG_2697 | 21 | 6; „3/250” (de fapt 103/250) doar galben „?”, nenumărat | **2026** la 3,5 s | ’26 D, J, K, M |
| IMG_2698 | 21 | 6; **Drift-Ender: culoarea alege 2026 #13 (0,79)**, galben „? Posibil SUPER TH” | 2026 la 7,5 s (variabil) | ’26 D, F |

Rezultatele variază de la o rulare la alta (ce trecere OCR nimerește ce cadru, cât durează încărcarea pozelor).

## Ce am învățat

1. **Textul e aproape mereu înclinat** (5–35°), pentru că telefonul nu stă drept. Fără îndreptare,
   Tesseract citea nume în doar 4 din 17 cadre (IMG_2691). Cu îndreptare după unghiul dominant al
   liniilor (`app/vision.js`), le citește în 14 din 17.
2. **Numele de pe marginea de jos a blisterului** (albastru pe alb) e semnalul principal când filmezi
   de jos. Se citește bine; cartonașul albastru din față are numele mic sau acoperit.
3. **Canalul roșu + binarizarea Otsu** dau cele mai multe nume. Binarizarea Sauvola, bună pe poza
   RD-06, e mai slabă aici.
4. **Rotirea cu −90°** aduce nume pe care nicio altă trecere nu le prinde (cartonașe întoarse în ladă).
   Rotirea cu +90° n-a adus nimic în teste, așa că rulează rar.
5. **Viteză:** desenatul direct din `<video>` pe o pânză citită de procesor costa ~3,5 s pe cadru.
   Cu `createImageBitmap` costă ~0,15 s, iar OCR-ul ~1–2,5 s pe cadru. Cadrele cu multe detalii
   (cartonașe albastre din față, coșul) ajung la ~5 s.
6. **Anul lotului:** 2025 și 2026 au multe modele comune (aceeași mașină, altă culoare), deci un nume
   singur rar spune anul. Votul „în ce ani există fiecare nume” găsește 2026 după 3–5 nume.
7. **Cifrele se pierd des** („O PONTIAC FIREBIRD”, „CORVETTE GRAND SPORT” fără „'11”). Numele care
   diferă doar prin cifre sunt tratate ca ambigue, ca un STH cu nume asemănător să nu fie anunțat
   sigur. Asta e exact situația unui „dud” confundat cu un STH.
8. **Seria („10/10”) și ecusonul de an („2026”)** citite lângă nume aleg anul corect
   (Datsun Sunny Coupe: 2026 #211, nu 2027 #62).
9. **Aceeași mașină e citită des de două ori în cadru**, o dată întreg și o dată parțial
   („1970 PONTIAC FIREBIRD” + „PONTIAC FIREBIRD A”). A doua citire devenea fals STH-ul
   „'67 Pontiac Firebird 400” și număra un TH/STH găsit într-un lot de fapt „dud”. Acum, dacă un nume
   cu aceleași litere e deja recunoscut în cadru, citirea parțială e ignorată.
10. **Un număr „N/250” citit singur**, fără nume sau serie, e des greșit (ex. „Night Shifter #12”
   dintr-un cadru neclar, întors). E afișat doar dacă apare în cel puțin 2 cadre.

## Alerta pentru TH/STH posibil (regulă stabilită cu utilizatorul)

Orice mașină care **poate** fi TH sau STH apare direct pe ecranul camerei încercuită cu verde, cu
eticheta „SUPER TH” / „TREASURE HUNT” (cu „· verifică” când citirea e nesigură), plus beep și vibrație.
Fără anunț vocal: ecranul e semnalul principal (cerința utilizatorului). Asta include:
- numărul are o variantă STH (mașina poate fi cea obișnuită, adică un „dud”);
- numele există în mai mulți ani și doar unul are TH/STH. Exemplu: Drift-Ender e STH în 2026 (#13),
  dar obișnuit în 2027 (#7); eticheta arată varianta rară, cu „sau: Drift-Ender (2027)”.

Verificarea „e TH/STH sau dud” o face omul. Drift-Ender filmat în magazin (IMG_2698) a fost un dud: aplicația l-a citit după nume
(„DRIFT ENDER 3”) și l-a încercuit cu verde, cu „SUPER TH · verifică”. Textul citit e și în
`tools/test-match.mjs`. Numărul 13/250 din colț, vizibil clar în primele 2 secunde, nu a fost citit:
de îmbunătățit.

## Identificare din mai multe semnale (cerința utilizatorului, 14.12.2026)

O mașină e identificată din tot ce se vede: numele de sub mașină, numărul „N/250” din dreapta sus,
seria „N/5”, ecusonul de an și **culoarea mașinii** (de pe cartonaș și din blister). Ajunge un singur
semnal (de ex. doar numele), dar dacă el se potrivește cu mai multe variante, mașina rămâne
**galbenă, cu „?”**, până se adună destule date:
- **verde** = sigur de interes (STH/TH/căutat; la STH verifici tu dacă e dud);
- **roșu** = sigur fără valoare;
- **galben „?”** = citită, dar încă nu știm care variantă e (an, culoare). Dacă una din variante e TH/STH, apare eticheta mare galbenă „Posibil SUPER TH ?”.

**Numărul din dreapta sus e ALB pe albastru.** Tesseract nu-l găsea deloc (nici pe cadrul întreg, nici
pe decupaje, la nicio binarizare): e text deschis pe fond închis. Trecerea nouă inversează canalul
roșu (`mode: "inv"` în `app/vision.js`) și folosește binarizarea locală Sauvola (`tm 2`); pe IMG_2698 a
citit 13/250, 105/250, 84/250, iar pe IMG_2697 103/250 (vechea trecere citea „03/250”). O dată la 8 cadre
(mai des pierdea nume). Un număr citit o singură dată apare galben „?”, fără alertă și fără să intre în lot.

**Culoarea** (`colorSig` în `app/vision.js`): histogramă de nuanțe a zonei cartonașului (fără alb/gri și
fără albastrul cerului), comparată cu pozele variantelor din bază. Drift-Ender pe IMG_2698: 2026 = 0,60-0,79,
2025 = 0,06-0,16. Decide doar dacă diferența e clară (≥ 0,4 și cu 0,25 peste următoarea). Multe mașini
2027 nu au poză în bază: atunci culoarea pune varianta potrivită prima, dar mașina rămâne „?”.

**Loturi multiple pe raft** (`caseOf`/`shelfCases` în `app/match.js`): baza are litera lotului (case A, B,
C…) doar la TH/STH, iar numerele lor cresc cu litera (2026: A 9-13, B 29-43, C 58-63…). Fiecare mașină
identificată sigur își primește lotul după număr; raftul poate avea mai mulți ani și loturi, iar lista arată
TH/STH-urile tuturor („Raft: ’26 D,F · ’25 E”). Lotul e estimat („probabil”): reeditările în altă culoare
ale unor numere vechi apar în loturi mai noi.

Ce nu e încă folosit: **logo-ul seriei** ca imagine (doar numele seriei apare ca text vertical, rar citit
împreună cu „N/5”) și recunoașterea mașinii doar din formă, fără text.

## IMG_2749 (20.12.2026, 34 s, cutie cu mașini ținute în mână)

Pas cu pas (0,5 s): 69 cadre, lot 2026 la 11,5 s, loturi pe raft ’26 B,C,D. Recunoscute corect 7:
Pass'n Gasser (#102), Lotus Cortina (#67), McLaren W1 (#74), '64 Impala (#95), Quick Chat (#49),
La Liebre (#31), Toyota Prius Custom (#60).

Ratate, deși sunt în bază (2026): Rapid Pulse #83, Volvo 240 Drift Wagon #69, Corvette Grand Sport #97,
Lucid Air #59, Honda galbenă de pe fundul cutiei. Cauze văzute în cadre: cartonaș înclinat mult
(>30°) sau mișcat (neclar), mâna peste nume, nume foarte mic (mașini din fundul cutiei).

**Fals pozitiv important:** '64 Impala #95 e numărul unui STH din 2026, dar mașina filmată e cea
obișnuită (roți albe de plastic, fără flacăra aurie). Aplicația a pus-o la „TH/STH găsite” ca sigură.
Rezolvat (20.12.2026): un SUPER TH nu mai intră singur la „Găsite”; rămâne încercuit și apare cu „?” în banda
de jos, iar la „Găsite” îl treci tu („+ Am găsit-o”) după ce verifici flacăra aurie / roțile de cauciuc.

Încercat (20.12.2026, `&passes=tilt`): două treceri rotite ±25° în locul „gray 0” și „red +90” din ciclul de 8.
Rezultat pe IMG_2749 pas cu pas: **mai prost** (6 mașini în loc de 7; Quick Chat, citit de trecerea gray, s-a pierdut;
niciuna dintre mașinile oblice n-a fost recuperată). Ciclul rămâne cel actual. Cartonașele oblice par limitate
de claritate (mișcare) mai mult decât de unghi; următorul pas ar fi sărirea cadrelor neclare înainte de OCR.

## Înregistrările din magazin (material de antrenament)

Din 20.12.2026 aplicația înregistrează fiecare pornire a camerei (`app/rec.js`, MediaRecorder, ~4 Mbit/s,
≈ 30 MB pe minut). Se salvează în IndexedDB, pe telefon, și pleacă de acolo doar când utilizatorul apasă
„Trimite / salvează” (meniul de partajare: Drive, Fișiere). Fiecare înregistrare are două fișiere:
- `hw-sesiune-AAAA-LL-ZZ_HH-MM-SS.mp4` (pe iPhone H.264: merge direct ca „cameră falsă”, fără conversie);
- `….json`: camera folosită, anii activi, ciclul de treceri OCR, apoi pentru fiecare cadru citit
  `{t, ms, pass, dets, onScreen}` și pentru fiecare detecție `{t, y, n, name, how, text, sure, label, vis, alts}`
  (t = secunda din clip), plus rezumatul de la final (lot, loturi pe raft, TH/STH văzute).

Cum le folosim: clipul se rulează pas cu pas pe calculator (`?fakecam=…&step=0.5`) cu versiuni diferite
ale aplicației, iar jurnalul arată ce a văzut telefonul în magazin și **după câte secunde** (timpul real
pe cadru al telefonului, nu al calculatorului). Clipurile și jurnalele sunt doar material de test:
nu se urcă în depozit și nu se publică.

## Limitări cunoscute

- **Cartonașele albastre văzute din față** (IMG_2693): numărul și seria sunt mici; trebuie să te
  apropii la ~20–30 cm de cartonaș. O trecere cu zoom pe centru n-a ajutat.
- **Coșuri și lăzi cu mașini amestecate** (IMG_2700): reflexii, unghiuri haotice, puține citiri.
- **Un cadru durează 1–5 s**, deci mișcă telefonul încet, câte ~1 s pe fiecare rând.
- Pe iPhone viteza n-a fost măsurată încă; testele de mai sus sunt pe calculator.

## Viteză: 2 cititori OCR în paralel (20 dec 2026)

Pe raft scanarea părea lentă și prindea puține mașini deodată: un singur Tesseract citea un cadru la ~2 s,
iar o mașină dispărea de pe ecran după 4 s fără citire (fiecare cartonaș e prins doar de unele treceri).
Acum: 2 cititori (Web Workers) lucrează pe cadre diferite, pornite la ≥250 ms unul după altul; timpul cât rămâne
încercuită o mașină se adaptează ritmului real (stale 4×, ștearsă 8× intervalul dintre cadre, minim 1,5 s / 4 s).
Încercuirea e doar pe textul citit (nume / „N/250”), nu pe zona estimată a cartonașului.

| v2691, timp real, rate 0.25 | cadre | mașini |
|---|---|---|
| `&workers=1` (ca înainte) | 34 | 12 |
| `&workers=2` (implicit) | 55 (+62%) | 14 (+Punk Rod, PT Fast) |

Pas cu pas (`&step=0.5`) rămâne un cadru odată, deci comparațiile între versiuni sunt la fel ca înainte
(v2691: aceleași 12 mașini, lot 2026).

## Detectare mai rapidă: imagini OCR mai mici + zoom pe insignă și nume (23 dec 2026)

Din jurnale: aproape toate mașinile sunt recunoscute după **numele de jos** (sub blister), nu după „N/250”.
Ce încetinea: fiecare cadru era dat OCR-ului la 1600–2000 px (imaginea camerei era chiar mărită), ~2,7 s pe cadru pe calculator.

**Imagini mai mici.** Trecerile obișnuite merg la 1040/1300 px; rămân mari doar „inv” (cifrele albe „N/250”) și o trecere „gray”
(nume mici, raft văzut de jos). `&side=1.54` în URL = mărimile vechi (comparații).

| timp real, rate 0.25 | cadre înainte → acum | mașini sigure înainte → acum |
|---|---|---|
| v2691 (raft plin) | 54 → 84 | 16 → 16, apar mai repede (Punk Rod 1,4 → 0,9 s; Pontiac 4,5 → 3 s) |
| v2749 (cutie, mașini în mână) | 97 → 144 | 7 → 10 (+Lotus Cortina, Rapid Pulse, Quick Chat, Prius, Volvo 240 Drift Wagon; −McLaren W1) |
| v2698 (raft văzut de jos) | 28 → 37 | 6 → 8 (+El Segundo Rallye, Super Twin Mill) |

Încercat și respins: toate trecerile la 0,65 (v2698 pierdea Drift-Ender și Chop 'n Bloc) și la 0,5 (v2691 pierdea PT Fast și Eggshelleracer).

**Insigna seriei („2/5” + logo, marginea din dreapta) și numele seriei (vertical, „TEAM WHEELS”).** Aleg anul când același nume
există în mai mulți ani. Insigna stă la ~16h la dreapta și ~28h deasupra numelui (h = înălțimea numelui); fereastra în care
`match.js` caută seria lângă nume a fost lărgită în sus (40h) și tăiată în jos (5h, acolo e insigna cartonașului de dedesubt).
Pe v2698, Deora Too'nd e acum „2026 sigur” din primul cadru (înainte: întâi 2027 „?”). Drift-Ender e „1/5” și în 2026, și în 2027:
o deosebește doar numele seriei (Truckin' Along / Circuit Breakers), care e acum potrivit și el.

**Zoom țintit** (`zoomRead` în `app/app.js`, `&zoom=0` = fără): pentru un număr citit fără nume se decupează zona numelui; pentru un
nume cu an nesigur, colțul cu insigna (sau fâșia cu numele seriei, rotită). Decupajul e luat din cadrul COLOR original, mărit.
Pe clipurile de test s-a declanșat rar (cartonașul era des tăiat de marginea cadrului) și a citit corect de ex. „McLAREN Wi”.

**Fals pozitiv evitat:** pe v2749, „VOLVO” a fost citit „BOLIDE” => Bugatti Bolide. Un cuvânt scurt (< 8 litere) potrivit doar
într-o parte a unui nume e crezut acum abia când apare în 2 cadre (`short` în `analyze`).

## Ciclu de treceri adaptiv + toate cutiile de pe raft pe cameră (23 dec 2026, v16)

**Ce aduce fiecare trecere** (statistică pe cadru în modul de test: `passes` în jurnal, `node passes.mjs` din scratchpad):
pe v2691 + v2749 + v2698, trecerile rotite −90° n-au găsit nicio mașină în 57 de cadre, +90° o singură citire, deși ocupau
3 din 8 cadre. Acum au un singur loc în ciclu (pe rând −90°/+90°); dacă una găsește ceva, primesc încă 2 locuri timp de 10 s.
„inv” (cifrele albe N/250) e cea mai lentă (3-4 s), dar a găsit mașini pe care nicio altă trecere nu le-a găsit: rămâne.
Încercat și respins: `tessedit_do_invert = 0` în Tesseract (n-a fost mai rapid).

| timp real, rate 0.25 | mașini sigure înainte (v15) → acum |
|---|---|
| v2691 | 16 → 16 (aceleași, aceleași secunde) |
| v2749 | 9 → 10 (+Quick Chat, El Segundo Coupe, McLaren W1; Corvette Grand Sport apare cu „?”, prima dată) |
| v2698 | 6 → 8 (+Drift-Ender, Deora II) |

**Mai multe cutii (case) pe raft.** Fiecare mașină identificată votează cutia după număr; o singură mașină poate fi o reeditare,
așa că pe v2691 15 mașini dădeau 8 cutii. Acum (`shelfCasesSplit`) rămân cutiile cu ≥ 2 voturi (≥ 1,5 sub 8 mașini), maxim 4:
v2691 → ’26 D,K,J; v2749 → D,B,C; v2698 → F,J. Bara de sus a camerei arată, pentru fiecare cutie, toate STH/TH-urile posibile
cu număr, nume și preț eBay; TH-urile deja văzute sunt tăiate, STH-urile al căror număr a apărut au „văzut, verifică!”.
Cutiile cu un singur vot apar în fișa lotului, la „Mai puțin sigure”.

## Imaginea ajunge la OCR fără PNG + baza 2025-2027 reîmprospătată (23 dec 2026, v17)

**Viteză.** tesseract.js primea un `<canvas>`: îl coda în PNG pe firul principal (`toBlob`) și îl decoda din nou în worker.
Acum `prepCanvas` scrie, în aceeași buclă alb-negru, o imagine PGM (octeții gri, fără compresie), iar `ocr()` o trimite
direct și cere doar cuvintele/rândurile (fără hOCR/TSV). `&fast=0` în URL = drumul vechi.
Pe calculator, măsurat pe cadre din clipuri: codarea PNG 30-90 ms + decodarea în worker 40-130 ms => 70-220 ms mai puțin
pe cadru (~15-25%). (Cu panoul ascuns, `toBlob` e amânat ~1 s de browser, deci acolo diferența pare de 2-3 ori: nu e reală.)
Același rezultat, pas cu pas (`&step=0.5`): v2749 6 cartonașe / 7 nume / cutii B,C,D în ambele variante;
v2698 5 / 5 / J,A,D,F,H în ambele.
Încercat și respins: modelul „tessdata_fast” (30-40% mai rapid, dar pe v2698 n-a mai citit „HONDA CITY”).

**Baza.** `fetch-wiki.mjs 2023…2027` + `fetch-premium.mjs`: 2027 are 12 mașini mainline noi (ex. Drift-Ender, Ford GT40,
Porsche 908-3 a doua culoare), 4 poze noi la STH/TH 2026 și chase-ul Car Culture 2027 „1990 Honda NSX”.
Eticheta „Căutat” (modele cerute de colecționari, `data/watchlist.json`) apare în aplicație ca „Chase”.

## X-ul fișelor, Drive automat, dreptunghiuri care urmăresc camera (24 dec 2026, v18)

- **X / Înapoi:** pe iPhone, X-ul se derula odată cu lista (fișa mașinii, lista lotului) și nu mai putea fi apăsat. Acum se
  derulează doar conținutul (`#sheetContent`), X-ul stă fix sus; fișa e un pas în istoric, deci gestul/butonul Înapoi o închide.
  Verificat la 375×812: după 4144 px de derulare X-ul e tot la 107 px de sus și închide fișa.
- **Drive:** sesiunile se înregistrau pe telefon, dar se urcau doar cu Drive conectat (jetonul Google ține o oră). Acum, după
  prima conectare, legătura se reface singură la apăsarea pe Pornește (dacă sunt sesiuni neurcate) și pe Stop.
- **Mișcare:** `createMotion` (vision.js) estimează la ~20 cadre/s deplasarea imaginii (128 px, gri, potrivire grosier→fin,
  2-4 ms/cadru); stratul cu dreptunghiuri se mută cu ea, iar citirile OCR (care vin cu 0,5-1 s întârziere) sunt puse unde e
  cartonașul acum. Test pe imagini deplasate: (12,0)→(16,0), (-20,8)→(-23,8), (35,-15)→(39,-16), (60,30)→(63,31).
  `&motion=0` = fără. În modul pas cu pas e oprit: v2749 dă aceleași 7 cartonașe ca v17 în aceleași condiții.

## Interfață nouă, minimalistă (24 dec 2026, v19)

Fundal neutru, un singur accent (portocaliu), culori puternice doar pentru STH/TH/chase/nesigur; fontul sistemului (fără
Google Fonts: pornire mai rapidă, merge offline); bara de jos cu iconițe (Scanare / Caută / Găsite); butoane rotunde pe cameră
(poză, stop); fișa de jos cu mâner, X fix sus, Înapoi o închide; setările (ani) se închid la atingere în afară.
Pe ecranul de start bara lotului e scurtă, jos (lista TH/STH pe cutii apare cu camera pornită). Verificat la 375×812:
start, Caută, fișa mașinii, camera cu eticheta STH ('64 Impala ~$52) pe v2749.

## Baza mai mare, prețuri TH 2025 (24 dec 2026, v20)

- **Serii noi** (`tools/premium-lines.mjs`): Formula One Collection, Racing Culture (2027), 5-Packs (fiecare pachet desfăcut în
  cele 5 mașini, `set` = tema), Multi-Pack Exclusives, Color Shifters, RacerVerse. Liniile de masă (5-Packs, Multi-Pack,
  Color Shifters, RacerVerse) doar 2025-2027 (`from`), ca baza să rămână mică: 3211 mașini în alte serii (înainte 2650), 924 KB.
- **Prețuri:** TH 2025 (15 mașini, 3-8 $) din vânzările eBay recente; `tools/price-stats.mjs` calculează statisticile din
  fișierul brut (mediană, media între ½ și 2× mediana); refăcut pe sth-2027 dă exact fișierul existent. Car Culture 2027
  „1990 Honda NSX” chase: încă nicio vânzare (neapărut), fără preț.
- **Atenție la teste:** zona camerei cu 2 px mai mică (interfața v19, 875 în loc de 873 px) a dat pe v2749 5 cartonașe în loc
  de 7 (decupajul diferit schimbă OCR-ul). Cu înălțimea veche: aceleași 7, și cu baza nouă (`premium=0` dă același rezultat).
  Comparațiile pas cu pas sunt valabile doar la aceeași mărime a panoului.
