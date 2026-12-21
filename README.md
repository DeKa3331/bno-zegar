# Zegar startowy BnO

Zegar startowy do biegu na orientację jako aplikacja webowa (PWA). Można go zainstalować na komputerze, telefonie albo tablecie i używać bez internetu.

**Aplikacja:** https://deka3331.github.io/bno-zegar/

## Zegar

Jedna aplikacja (`zegar.html`, `zegar.css`, `zegar.js`), wszystko ustawiane w panelu i zapamiętywane w przeglądarce:

- tarcza: czas od minuty zerowej albo godzina, minuta startowa, odliczanie, pasek postępu minuty,
- ostatnie sekundy na pomarańczowo, błysk START na cały ekran w chwili startu,
- starty co 1–5 minut, przesuwanie minuty zerowej ±1, korekta zegara o sekundy, jasny i ciemny motyw,
- sygnały: krótkie piki przez ostatnie 3/5/10 sekund i dłuższy sygnał startu, regulacja głośności,
- lista startowa z CSV (przeciąganie pliku, UTF-8 lub Windows-1250): następna minuta, kolejna, ci, którzy wystartowali, wyszukiwarka zawodnika.

Lista startowa: kolumny `Imię i nazwisko` oraz `Minuta startowa` lub `Godzina startu`, opcjonalnie `Kategoria` i `Klub` (separator `;`, `,` albo tabulator).

Stare adresy `zegary/*.html` przekierowują do `zegar.html` z odpowiednimi ustawieniami.

## Jak to działa

Czysty HTML/CSS/JS, bez budowania. `sw.js` zapisuje wszystkie pliki w pamięci przeglądarki, więc po pierwszym otwarciu aplikacja działa offline.

Po zmianie któregokolwiek pliku podbij `VERSION` w `sw.js`, żeby zainstalowane aplikacje pobrały nową wersję.

Lokalnie:

```
python -m http.server 8090
```

## Pilot na telefonie

Zegar na tablecie można połączyć z telefonem: Ustawienia → „Połącz telefon (pilot)”. Telefon skanuje kod QR z tabletu, potem tablet skanuje kod z telefonu. Od tej chwili telefon pokazuje tę samą listę startową, a odhaczenie zawodnika na jednym urządzeniu przekreśla go na drugim. Połączenie idzie bezpośrednio przez lokalne Wi-Fi (WebRTC, bez serwera i bez internetu), np. przez hotspot tabletu.

Biblioteki w `lib/`: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) i [jsQR](https://github.com/cozmo/jsQR) (Apache-2.0, licencja w `lib/jsQR-LICENSE.txt`).
