/*
  Liste aller Tools auf der Startseite.
  Neues Tool hinzufügen:
    1. Ordner für das Tool anlegen (z. B. "mein-tool/" mit einer index.html darin)
    2. Vorschaubild nach "assets/vorschau/" legen (Querformat, ca. 1280 × 800 px)
    3. Hier einen Eintrag nach dem Muster unten ergänzen (Komma zwischen den Einträgen nicht vergessen)
*/
window.TOOLS = [
  {
    titel: "PDFs lokal schwärzen",
    beschreibung: "Schülerdaten in vielen PDFs unkenntlich machen: Bereiche für alle Dateien oder einzelne Seiten markieren, Namen per Suchbegriff finden, schwarz, weiß oder als Platzhalter abdecken und alles als ZIP herunterladen. Die Dateien verlassen den Computer nicht.",
    link: "pdf-schwaerzen/",
    bild: "assets/vorschau/pdf-schwaerzen.png",
    tags: ["Datenschutz", "PDF", "läuft lokal"],
  },
  {
    titel: "Pseudonym-Generator",
    beschreibung: "Weist Schülerinnen und Schülern aus einer CSV-Liste zufällige Kenncodes zu, z. B. vor der KI-gestützten Auswertung von Klausuren. Ergebnis: die Liste mit Pseudonym-Spalte und ein PDF mit Zetteln zum Ausschneiden. Die Seite darf keine Netzwerkverbindung aufbauen.",
    link: "pseudonym-generator/",
    bild: "assets/vorschau/pseudonym-generator.png",
    tags: ["Datenschutz", "CSV", "Klausuren", "läuft lokal"],
  },
];
