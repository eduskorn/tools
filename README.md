# EduSkorn · Tools

Kleine Browser-Werkzeuge für den Schulalltag, veröffentlicht über GitHub Pages.
Alle Tools laufen vollständig im Browser – Dateien werden nicht hochgeladen.

## Aufbau

```
index.html                 Startseite mit Kacheln (dunkel, umschaltbar)
tools.js                   Liste der Tools  ← hier neue Tools eintragen
assets/style.css           Aussehen der Startseite
assets/kacheln.js          baut die Kacheln aus tools.js
assets/theme.js            Hell/Dunkel-Schalter für alle Seiten
assets/vorschau/           Vorschaubilder für die Kacheln
pdf-schwaerzen/            Tool: PDFs lokal schwärzen (inkl. vendor/ mit PDF.js, pdf-lib, JSZip)
pseudonym-generator/       Tool: zufällige Kenncodes für Klausuren aus einer CSV-Liste (eine HTML-Datei)
```

## Neues Tool hinzufügen

1. Eigenen Ordner anlegen, z. B. `mein-tool/` mit einer `index.html`.
2. Vorschaubild (Querformat, etwa 16:9) nach `assets/vorschau/` legen.
3. In `tools.js` einen Eintrag ergänzen (Titel, Beschreibung, Link, Bild, Tags).
4. Committen und pushen – GitHub Pages aktualisiert die Seite nach ein bis zwei Minuten.

Jedes Tool bringt seine Bibliotheken selbst mit, damit Änderungen an einem Tool kein anderes beeinflussen.

## Hell/Dunkel-Modus

Standard ist der dunkle Modus. Der Schalter „☀ Hell / ☾ Dunkel“ oben rechts merkt sich die Wahl im Browser
(`localStorage`, Schlüssel `tools-theme`), sie gilt dann für die Startseite und alle Tools.

Für ein neues Tool:

1. Im `<head>` **ohne** `defer` einbinden: `<script src="../assets/theme.js"></script>`
2. Schalter einbauen: `<button type="button" class="theme-toggle" data-theme-toggle>☀ Hell</button>`
3. Farben als CSS-Variablen anlegen und unter `:root[data-theme="light"] { … }` die hellen Werte setzen.

Ausnahme: Der Pseudonym-Generator enthält den Schalter-Code direkt in seiner `index.html`, weil seine
Content-Security-Policy nur eingebettete Skripte erlaubt. Änderungen an `theme.js` dort von Hand nachziehen.

## Datenschutz

Keine PDFs, ZIPs oder Schülerdaten in dieses Repository legen (`.gitignore` schließt PDFs und ZIPs aus).
GitHub Pages ist öffentlich erreichbar; GitHub sieht dabei nur den Seitenaufruf, nicht die verarbeiteten Dateien.
