# Zegar startowy BnO

Zegar startowy do biegu na orientację jako aplikacja webowa (PWA). Można go zainstalować na komputerze, telefonie albo tablecie i używać bez internetu.

**Aplikacja:** https://deka3331.github.io/bno-zegar/

## Wersje zegara

| Plik | Tarcza | Lista startowa |
|---|---|---|
| `zegary/zegar-z-minutami.html` | czas od minuty zerowej (00:00, 01:00…) | – |
| `zegary/zegar-z-czasem-rzeczywistym.html` | godzina z sekundami + minuta startowa | – |
| `zegary/zegar-z-minutami-i-lista-startowa.html` | czas od minuty zerowej | tak (CSV) |
| `zegary/zegar-z-czasem-rzeczywistym-i-lista-startowa.html` | godzina + minuta startowa | tak (CSV) |

W każdej wersji ostatnie 10 sekund minuty to odliczanie z pikiem co sekundę, a na start wyższy sygnał. Zegar ma tryb pełnoekranowy i nie pozwala wygasić ekranu.

Lista startowa: CSV z nagłówkiem, kolumny `Imię i nazwisko`, `Kategoria` oraz `Minuta startowa` lub `Godzina startu` (separator `;`, `,` albo tabulator).

## Jak to działa

Czysty HTML/CSS/JS, bez budowania. `sw.js` zapisuje wszystkie pliki w pamięci przeglądarki, więc po pierwszym otwarciu aplikacja działa offline.

Po zmianie któregokolwiek pliku podbij `VERSION` w `sw.js`, żeby zainstalowane aplikacje pobrały nową wersję.

Lokalnie:

```
python -m http.server 8090
```
