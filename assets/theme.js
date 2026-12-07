/*
  Hell/Dunkel-Schalter für alle Tools.
  Standard ist der dunkle Modus. Die Wahl wird im Browser gespeichert (localStorage, Schlüssel "tools-theme")
  und gilt für die Startseite und alle Tools. Einbinden im <head> OHNE defer, damit die Seite nicht kurz aufblitzt:
    <script src="../assets/theme.js"></script>
  Schalter im HTML:  <button type="button" class="theme-toggle" data-theme-toggle></button>
  Hinweis: Der Pseudonym-Generator enthält eine Kopie dieses Codes direkt in seiner index.html,
  weil seine Content-Security-Policy nur eingebettete Skripte erlaubt.
*/
(function () {
  var KEY = "tools-theme";
  var root = document.documentElement;

  function gespeichert() {
    try { return localStorage.getItem(KEY) === "light" ? "light" : "dark"; } catch (e) { return "dark"; }
  }

  function beschriften() {
    var hell = root.getAttribute("data-theme") === "light";
    var knoepfe = document.querySelectorAll("[data-theme-toggle]");
    for (var i = 0; i < knoepfe.length; i++) {
      knoepfe[i].textContent = hell ? "☾ Dunkel" : "☀ Hell";
      knoepfe[i].title = hell ? "Zum dunklen Modus wechseln" : "Zum hellen Modus wechseln";
      knoepfe[i].setAttribute("aria-label", knoepfe[i].title);
    }
  }

  function setzen(modus, speichern) {
    root.setAttribute("data-theme", modus);
    if (speichern) { try { localStorage.setItem(KEY, modus); } catch (e) {} }
    beschriften();
  }

  setzen(gespeichert(), false);

  document.addEventListener("DOMContentLoaded", function () {
    beschriften();
    document.addEventListener("click", function (ev) {
      var knopf = ev.target.closest ? ev.target.closest("[data-theme-toggle]") : null;
      if (knopf) setzen(root.getAttribute("data-theme") === "light" ? "dark" : "light", true);
    });
  });

  // Andere offene Tabs ziehen mit
  window.addEventListener("storage", function (ev) {
    if (ev.key === KEY) setzen(gespeichert(), false);
  });
})();
