# Testare: filmări reale din magazin

Teste făcute pe 14 decembrie 2026, pe 6 clipuri filmate cu iPhone la raft (4K, HEVC).
Clipurile **nu fac parte din proiect** și nu se publică: rămân local, pe calculator.

## Cum testăm

### 1. Teste rapide, fără cameră (oricând)

```
node tools/test-match.mjs
```

39 de verificări pe **texte citite real de OCR** din filmări, cu greșelile lor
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

## Limitări cunoscute

- **Cartonașele albastre văzute din față** (IMG_2693): numărul și seria sunt mici; trebuie să te
  apropii la ~20–30 cm de cartonaș. O trecere cu zoom pe centru n-a ajutat.
- **Coșuri și lăzi cu mașini amestecate** (IMG_2700): reflexii, unghiuri haotice, puține citiri.
- **Un cadru durează 1–5 s**, deci mișcă telefonul încet, câte ~1 s pe fiecare rând.
- Pe iPhone viteza n-a fost măsurată încă; testele de mai sus sunt pe calculator.
