# Planul aplicației de scanare

## Experiența dorită (ca la scanerul LEGO)

- Deschizi aplicația, ții telefonul spre raft.
- Pe fiecare cartonaș recunoscut apare o etichetă lipită de el: poza mașinii, numele, seria și un **badge colorat**:
  - **auriu** = Super Treasure Hunt (sunet + vibrație puternică); apare și pe varianta clasică a unui STH, iar verificarea o faci tu
  - **verde** = Treasure Hunt (sunet + vibrație)
  - **albastru** = model căutat (din `watchlist.json`)
  - gri = mașină obișnuită
- Mai multe cartonașe în cadru deodată, fiecare cu eticheta lui.
- **Lotul**: din mașinile recunoscute aplicația deduce anul colecției și îți arată TH/STH-urile acelui an.
- Butonul „+” adaugă mașina în colecția ta; istoricul arată ce ai găsit și unde.
- Funcționează **offline** (baza de date e în aplicație).

## Cum recunoaște un cartonaș

```
cadru cameră ──► OCR pe telefon ──► caută „N/250”, „n/m”, numele ──► potrivire în baza de date
                     │                                                    │
                     └─► poziția textului = unde e cartonașul             ▼
                                                              rarity → culoare badge + alertă
                                       (v2) crop pe zona cu mașina ──► comparație vizuală:
                                            • culoarea (1st / 2nd color)
                                            • flacăra aurie din spatele mașinii (STH)
```

1. **OCR în timp real** (pe telefon, fără internet): Google ML Kit Text Recognition (Android + iOS) sau Apple Vision (iOS). Rulează la ~5–15 cadre/secundă.
2. **Potrivire**: numărul `N/250` restrânge la 1–3 intrări pe an; numele de sub mașină (potrivire aproximativă, toleranță la erori OCR) alege intrarea corectă; seria `n/m` departajează cazurile rare.
3. **Stabilizare**: o etichetă apare doar după ce același rezultat e citit în 2–3 cadre la rând, ca să nu „pâlpâie”.
4. **Grafică (v2)**: decupăm zona cu randarea mașinii și o comparăm cu pozele din bază (embedding de imagine pe telefon) pentru culoarea exactă; un detector simplu de culoare caută flacăra aurie în cerc pentru STH.

## Etape

1. ✅ Baza de date (2024–2027, TH/STH/căutate, poze).
2. ✅ Prototip web: cameră + OCR + potrivire + etichete pe ecran + alerte (`app/`).
3. Test pe rafturi reale; reglăm potrivirea pe ce citește OCR-ul efectiv.
4. Recunoaștere vizuală (culoare, STH) + colecția mea + istoric.

## Platformă (de ales)

| Variantă | Pro | Contra |
|---|---|---|
| **Flutter + ML Kit** (recomandat) | OCR rapid în timp real, Android + iOS dintr-un singur cod | Pentru iPhone trebuie un Mac sau un serviciu de build în cloud |
| Aplicație web (PWA) | Merge imediat din browser pe orice telefon, fără instalare din magazin | OCR mai lent (~1–2 citiri/sec), detecție mai slabă |
| Android nativ (Kotlin) | Cel mai simplu de instalat de pe Windows | Doar Android |
