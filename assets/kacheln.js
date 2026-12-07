// Baut die Kacheln aus window.TOOLS (siehe tools.js). Hier muss normalerweise nichts geändert werden.
(function () {
  const grid = document.getElementById("kacheln");
  const tools = Array.isArray(window.TOOLS) ? window.TOOLS : [];
  grid.textContent = "";

  for (const tool of tools) {
    const a = document.createElement("a");
    a.className = "kachel";
    a.href = tool.link;

    const bildBox = document.createElement("div");
    bildBox.className = "bild";
    if (tool.bild) {
      const img = document.createElement("img");
      img.src = tool.bild;
      img.alt = "";
      img.loading = "lazy";
      bildBox.append(img);
    }

    const text = document.createElement("div");
    text.className = "text";
    const h2 = document.createElement("h2");
    h2.textContent = tool.titel;
    const p = document.createElement("p");
    p.textContent = tool.beschreibung;
    text.append(h2, p);

    if (tool.tags && tool.tags.length) {
      const tags = document.createElement("div");
      tags.className = "tags";
      for (const t of tool.tags) {
        const span = document.createElement("span");
        span.textContent = t;
        tags.append(span);
      }
      text.append(tags);
    }

    const pfeil = document.createElement("span");
    pfeil.className = "oeffnen";
    pfeil.textContent = "Öffnen →";
    text.append(pfeil);

    a.append(bildBox, text);
    grid.append(a);
  }

  document.getElementById("anzahl").textContent =
    tools.length === 1 ? "1 Tool" : `${tools.length} Tools`;
})();
