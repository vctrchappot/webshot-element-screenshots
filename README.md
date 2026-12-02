<img src="assets/icon.svg" width="64" height="64" alt="">

# WebShot

Chrome-Erweiterung für Screenshots einzelner HTML-Elemente – mit einstellbarem Abstand (Padding),
Füllung, abgerundeten Ecken, Rahmen, Hintergrund, Schatten, HD-Auflösung und Editor mit Verlauf.

<p align="center">
  <img src="docs/screenshots/popup.png" width="300" alt="Popup mit Abstands-Einstellungen">
  <img src="docs/screenshots/editor.png" width="560" alt="Editor im Dunkelmodus">
</p>

Das vollständige Konzept steht in [docs/KONZEPT.md](docs/KONZEPT.md).

## Installation (Entwicklermodus)

1. `chrome://extensions` öffnen.
2. Oben rechts den **Entwicklermodus** einschalten.
3. **Entpackte Erweiterung laden** → den Ordner [`extension/`](extension) auswählen.
4. WebShot in der Symbolleiste anheften (Puzzle-Symbol → Pin).

Es gibt keinen Build-Schritt. Nach Codeänderungen auf der Erweiterungskarte auf ↻ klicken.

## Benutzung

- **Popup → „Element auswählen“** oder **`Alt+Shift+S`** oder **Rechtsklick → „Element aufnehmen (WebShot)“**.
- Mit der Maus auf das gewünschte Element zeigen und klicken.
- Alternativ im Popup einen **CSS-Selektor** eingeben (z. B. `#header`, `.card:nth-child(2)`).

| Taste | Funktion im Auswahlmodus |
| --- | --- |
| Klick / `Enter` | Element aufnehmen |
| Ziehen | Vordergrund-Elemente im Bereich auswählen (sonst freien Bereich aufnehmen) |
| `Alt`+Ziehen | freien Bereich erzwingen |
| `Shift`+Klick / `Shift`+Ziehen | mehrere Elemente/Bereiche sammeln, dann `Enter` |
| `Rücktaste` | zuletzt gesammeltes Ziel entfernen |
| `T` | Timer umschalten (aus, 3, 5, 10 s) – z. B. um ein Menü per Hover zu öffnen |
| `↑` / `↓` | Eltern- / Kind-Element |
| `Tab` / `Shift+Tab` | Ebene dahinter / davor (z. B. Menü → Blur-Hintergrund → Seite) |
| `←` / `→` | vorheriges / nächstes Geschwister-Element |
| `+` / `−` | Abstand um 4 px ändern |
| `H` / `U` | markiertes Element ausblenden / wieder einblenden |
| `Esc` | abbrechen |

### Optionen

- **Abstand:** für alle Seiten oder einzeln. Füllung mit dem echten **Seiteninhalt**, einer **Farbe** oder **transparent**.
- **Form:** Eckenradius, Rahmen (Breite, Farbe).
- **Hintergrund & Schatten:** äußerer Rand mit Farbe oder Verlauf, weicher Schatten.
- **Export:** Skalierung (Auto, 1×–4×), PNG/JPEG/WebP, Qualität, Dateiname mit Platzhaltern
  `{host}` `{title}` `{tag}` `{date}` `{time}`.
- **Nach der Aufnahme:** Standardmäßig direkt in die Zwischenablage kopieren (mit Hinweis-Toast am Bildschirmrand zum Öffnen im Editor); alternativ direkt im Editor öffnen oder herunterladen.
- **Mehrere Ziele:** als ein gemeinsames Bild oder als einzelne, nummerierte Bilder.
- **Timer:** Countdown vor der Aufnahme, damit Hover-Zustände und Menüs mit aufs Bild kommen.
- **Fixierte Elemente:** *Auto* blendet Sticky-Header und schwebende Buttons nur bei langen, zusammengesetzten
  Bildern aus; offene Menüs, Dialoge und Blur-Flächen bleiben sonst sichtbar. Alternativ immer ausblenden oder zeigen.
- **HD-Modus:** echte hohe Auflösung und große Elemente ohne Scrollen (über das DevTools-Protokoll;
  die Berechtigung wird erst beim Einschalten angefragt).

Elemente, die größer als das Browserfenster sind, werden automatisch gescrollt und zusammengesetzt.

### Oberfläche

Ruhig und reduziert, hell und dunkel nach Systemeinstellung. Das Popup und der Editor teilen sich dieselben
Einstellungen in vier Tabs: **Abstand** (mit Box-Modell-Diagramm), **Stil**, **Export** und **Aufnahme**.
Im Auswahlmodus zeigt `?` die vollständige Tastenübersicht.

### Menüs, Dialoge und Hover-Zustände

Der Auswahlmodus lässt die Seite unberührt: Geöffnete Menüs und Hover-Menüs bleiben offen und lassen sich anwählen.

1. Menü öffnen (bzw. mit der Maus darüberfahren).
2. **`Alt+Shift+S`** drücken – der Klick auf das Symbol in der Symbolleiste würde der Seite den Fokus nehmen
   und manche Menüs schließen.
3. Auf das Menü zeigen. Mit **`Tab`** wählst du die Ebene dahinter, etwa die Blur-Fläche, mit `↑` das Elternelement.
4. Klicken. Oder einen **Bereich** über Menü und Umgebung aufziehen.

Für Menüs, die sich erst nach einer Aktion öffnen, den **Timer** verwenden.

### Editor

Jede Aufnahme landet im Editor-Verlauf (lokal, letzte 30). Dort lassen sich alle Gestaltungs- und
Exportoptionen nachträglich ändern. `Strg+S` lädt herunter, `Strg+C` kopiert,
„Als Standard übernehmen“ speichert die Einstellungen für künftige Aufnahmen.

## Entwicklung

```sh
npm install          # nur für die E2E-Tests (puppeteer-core, nutzt das installierte Chrome)
npm run lint         # Manifest, Dateiverweise, Syntax
npm test             # Unit-Tests
npm run test:e2e     # End-to-End im echten Chrome (CHROME_PATH setzen, falls nicht gefunden)
```

## Projektstruktur

```
extension/
├─ manifest.json
├─ background.js        Service Worker: Ablauf der Aufnahme, Export, Kontextmenü, Tastenkürzel
├─ content/picker.js    Auswahlmodus in der Seite, Messen/Scrollen, Zwischenablage, Hinweise
├─ popup/               Start und Einstellungen
├─ editor/              Vorschau, Nachbearbeitung, Verlauf
├─ lib/                 Einstellungen, Formular, Bildaufbau, IndexedDB, Hilfsfunktionen
└─ icons/
scripts/check.mjs       statische Prüfung (npm run lint)
tests/unit/             Unit-Tests
tests/e2e/              End-to-End-Tests mit Testseite
```

## Datenschutz

Alles bleibt lokal: Einstellungen in `chrome.storage.local`, Aufnahmen in IndexedDB der Erweiterung.
WebShot greift nur auf den Tab zu, in dem es aktiv aufgerufen wurde (`activeTab`).
