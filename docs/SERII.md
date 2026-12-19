# Seriile Hot Wheels din afara mainline-ului (premium, colecționari, chase)

Baza de date are acum, pe lângă mainline-ul cu cartonaș scurt (`app/db.json`, 1.734 de mașini 2023–2027; 2023 adăugat pe 20.12.2026 pentru stocul vechi),
**2.646 de mașini din 11 alte linii, 2021–2027** (`app/premium.json`, ~770 KB; 2021–2022 adăugate pentru premium-urile care stau mult pe raft). Sursa e
[Hot Wheels Wiki](https://hotwheels.fandom.com) (CC BY-SA), aceeași ca la mainline.

Refacere (de exemplu când apar seturile noi pe wiki):

```
node tools/fetch-premium.mjs        # implicit 2021–2027
node tools/build-premium.mjs
```

Ieșire: `data/hotwheels-premium.json` și `.csv` (toate câmpurile, pentru analiză) și `app/premium.json` (compact, pentru aplicație).
Liniile, paginile wiki și descrierile sunt în `tools/premium-lines.mjs`; o linie nouă se adaugă acolo.

## Ce e în bază

| Linie | Ani | Mașini | Chase / TH | Cu poză |
|---|---|---|---|---|
| Car Culture | 2021–2027 | 282 | 40 CHASE | 263 |
| Team Transport | 2021–2027 | 189 | – | 175 |
| Car Culture 2-Pack | 2021–2027 | 146 | – | 134 |
| Boulevard | 2021–2027 | 160 | – | 155 |
| Pop Culture | 2021–2027 | 166 | – | 156 |
| Fast & Furious Premium | 2021–2027 | 135 | 4 CHASE | 134 |
| Mystery Models | 2021–2027 | 186 | – | 183 |
| Monster Trucks | 2021–2027 | 1151 | 24 TREASURE HUNT | 612 |
| Red Line Club (RLC) | 2021–2026 | 156 | 5 CHASE | 154 |
| Elite 64 | 2023–2026 | 35 | – | 35 |
| Collector Edition | 2021–2027 | 40 | – | 34 |

Anul 2027 e încă parțial pe wiki (seturile apar pe măsură ce sunt anunțate) și multe mașini 2027 nu au încă poză.

## Ce e rar în fiecare linie (din datele wiki)

- **Car Culture**: seturi tematice de 5 (chase-urile „0/5” sunt marcate pe wiki din 2022) (Japan Historics, Modern Classics, Race Day…). Fiecare set are o
  mașină **CHASE numerotată „0/5”** pe cartonaș, în loc de 1/5…5/5. Culoarea chase-urilor s-a schimbat de la an la an:
  negru (2023–2025, cu excepții: „Roxy” Porsche 911 GT3 R roz în 2024), **auriu în 2026**, **negru mat în 2027**.
  Toate Car Culture au caroserie și șasiu din metal și roți de cauciuc (Real Riders), în afară de Speed Machines.
- **Fast & Furious Premium**: în 2026, mașina 1/5 a fiecărui mix e chase-ul, în vopsea **Spectraflame**
  (Mitsubishi Eclipse verde, Mazda RX-7 roșu, Dodge Charger negru, Toyota Supra portocaliu). În 2023–2025
  wiki-ul nu marchează niciun chase.
- **Red Line Club**: exclusivități vândute doar online (Mattel Creations), cu tiraj trecut pe wiki (5.000–30.000
  sau „Unnumbered”). În 2026 au și **chase cromat („Polished chrome”) în 5.000 de bucăți**: Porsche 911 Turbo 3.3 Targa,
  1948 Chevrolet Fleetline, '21 Ford Bronco, Datsun 240Z. Nu apar în magazine.
- **Monster Trucks**: câte un **TREASURE HUNT** pe mix (4 pe an).
- **Boulevard, Pop Culture, Team Transport, 2-Pack, Mystery Models**: wiki-ul nu marchează chase-uri pentru
  2023–2027. Boulevard e exclusivitate Walmart în SUA; Mystery Models sunt în pungă sigilată, iar din 2026 sunt
  mai ales reeditări din mainline.
- **Elite 64**: scară reală 1:64, detalii multe, vândute doar online.

Modelele din `data/watchlist.json` (JDM, Porsche, VW…) sunt marcate „căutat” și aici (343 de mașini).

## În aplicație

- **Vânătoare › Alte serii (chase)**: are anii lui (rândul de butoane de sus, implicit „Toți anii”), separat de „Ani” de la mainline, fiindcă premium-urile stau ani de zile pe raft. Camera și căutarea folosesc aceiași ani. Pentru fiecare linie apar întâi chase-urile și TH-urile, apoi
  seturile (se deschid la atingere). Fișa unei mașini arată setul, numărul din set, culoarea, roțile, tirajul și
  **ce chase are setul**, ca să știi ce să cauți lângă.
- **Căutarea** găsește în ambele baze (de exemplu „Skyline” sau numele unui set, „Japan Historics”).
- **Camera / poza** recunoaște și cartonașele premium. Ele nu au „N/250”, așa că aplicația folosește:
  1. numele mașinii;
  2. numele setului tipărit pe cartonaș (de exemplu „Mountain Drifters”);
  3. cuvintele liniei: „Car Culture”, „Boulevard”, „Pop Culture”, „Team Transport”, „Fast & Furious”, „Monster Trucks”,
     și textele de pe cartonașele premium: „Metal/Metal”, „Real Riders”, „Premium”.

  Un nume care există și în mainline (de exemplu Subaru Impreza WRX) e luat ca premium doar dacă apare semnul 2 sau 3.
  Atunci, eticheta mainline citită doar după nume e înlocuită: fără regula asta, Impreza-ul din Car Culture
  ieșea „SUPER TH” mainline.
- **Etichete pe cameră**: mov = CHASE / TH sau „Posibil CHASE ?”, gri-albastru = premium obișnuit, cu „Setul are
  CHASE: …” dacă setul lui are chase. „Posibil CHASE ?” apare când mașina există și normal, și ca chase, iar
  numărul „0/5” nu a fost citit.

## Testat

- `node tools/test-match.mjs`: 53/53, inclusiv 6 teste premium (Car Culture cu set, nume mainline fără semne de premium,
  F&F 2026 chase, „0/5” = chase, „3/5” = normal, „posibil CHASE” fără număr).
- Poze reale de cartonaș de pe wiki, prin „Fă o poză”: Car Culture 2026 Subaru Impreza WRX → corect
  (Thrill Climbers 1/5, „Setul are CHASE: '55 Chevy Bel Air Gasser”); Boulevard 2026 Nissan 300ZX → corect;
  F&F 2026 Mitsubishi Eclipse → CHASE. Chase-ul Car Culture BMW M3 (poză mică, numele n-a fost citit) → nimic.
- IMG_2749 (raft mainline), pas cu pas: 0 detecții premium false; rezultatul mainline e identic cu și fără
  recunoașterea premium (`&premium=0` o dezactivează, pentru comparații).

## Ce nu e încă

- Exclusivitățile de magazin din SUA ale mainline-ului (Target Red Edition, Walmart ZAMAC, Kroger, Dollar General)
  sunt în datele brute, dar nu și în aplicație: nu apar în magazinele din Europa.
- Nu am încă nicio filmare cu cartonașe premium din magazin; pragurile sunt reglate pe pozele de pe wiki.
  O sesiune înregistrată la un raft Car Culture ar fi primul test real.
