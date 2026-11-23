# WebShot – Konzept

Chrome-Erweiterung (Manifest V3), mit der man einzelne HTML-Elemente einer Webseite
als Bild aufnimmt – mit frei wählbarem Abstand (Padding) und Nachbearbeitung.

## 1. Ziele

- **Präzise:** Genau ein Element aufnehmen, pixelgenau in der Auflösung des Bildschirms
  (oder höher im HD-Modus).
- **Schnell:** Ein Klick bzw. Tastenkürzel → Element anklicken → fertig.
- **Gestaltbar:** Abstand, Füllung, Ecken, Rahmen, Hintergrund und Schatten, damit das Bild
  direkt in Doku, Slides oder Tickets verwendet werden kann.
- **Sparsam bei Berechtigungen:** Kein dauerhafter Zugriff auf alle Webseiten. Die Erweiterung
  arbeitet nur im Tab, in dem sie aktiv aufgerufen wurde (`activeTab`).

## 2. Funktionen

### Aufnahme starten
| Weg | Beschreibung |
| --- | --- |
| Popup → „Element auswählen“ | Startet den Auswahlmodus im aktuellen Tab |
| Tastenkürzel `Alt+Shift+S` | Startet den Auswahlmodus direkt (änderbar unter `chrome://extensions/shortcuts`) |
| Rechtsklick → „Element aufnehmen (WebShot)“ | Kontextmenü-Eintrag |
| Popup → CSS-Selektor | Nimmt das erste Element auf, das auf den Selektor passt (z. B. `#header`, `.card:nth-child(2)`) |

### Auswahlmodus (auf der Webseite)
- Element unter dem Mauszeiger wird hervorgehoben, inkl. Vorschau des Abstands (gestrichelter Rahmen)
  und Info-Label (`div.card · 320 × 180`).
- Klick oder `Enter` nimmt auf, `Esc` bricht ab.
- **Ziehen** statt Klicken nimmt einen frei aufgezogenen **Bereich** auf (Phase 2).
- **Shift+Klick / Shift+Ziehen** sammelt mehrere Elemente und Bereiche (nummeriert markiert),
  `Enter` oder ein normaler Klick nimmt alle auf, `Rücktaste` entfernt das zuletzt gewählte (Phase 2).
- `T` schaltet den **Timer** um (aus, 3, 5, 10 s) (Phase 2).
- `↑` / `↓` wählt Eltern- bzw. Kind-Element, `←` / `→` Geschwister-Elemente.
- `Tab` / `Shift+Tab` wählt die **Ebene dahinter / davor**: Liegen mehrere Elemente übereinander
  (Menü → Blur-Hintergrund → Seiteninhalt), steht im Label z. B. „Ebene 2/3“ (v1.2).
- `+` / `−` ändert den Abstand live in 4-px-Schritten (wird gespeichert).
- `H` blendet das markierte Element aus (z. B. Cookie-Banner), `U` macht das rückgängig.
  Ausgeblendete Elemente werden nach der Aufnahme wiederhergestellt.
- Klicks und Tasten werden abgefangen, damit die Seite nicht reagiert (Links, Buttons).

### Menüs, Dialoge und Hover-Zustände (v1.2)
Der Auswahlmodus legt **keine Abdeckung** über die Seite, sondern fängt nur Klicks und Tasten ab.
Dadurch behält die Seite ihren Zustand:
- Ein **geöffnetes Menü** bleibt offen: dem fokussierten Element wird der Fokus nicht entzogen
  (sonst schließen viele Menüs sofort).
- **Hover-Menüs** bleiben offen und lassen sich direkt anwählen, da der Mauszeiger weiter auf der
  echten Seite steht. Mausbewegungen werden nicht blockiert.
- Das Mausrad scrollt die Seite selbst, Leer- und Eingabetaste lösen keine fokussierten Buttons aus.
- Der Klick nach dem Aufziehen eines Bereichs wird gesondert verschluckt (kein Menü-Schließen, keine Navigation).

Tipp für Menüs mit Blur-Hintergrund: Menü öffnen, `Alt+Shift+S` drücken (das Popup würde der Seite den
Fokus nehmen), auf das Menü zeigen und mit `Tab` zur **Hintergrund-Ebene** wechseln. Alternativ einen
**Bereich** über Menü und Umgebung aufziehen. Beides nimmt Blur und Inhalte dahinter mit auf.

### Mehrfachauswahl & Timer (Phase 2)
- **Ein Bild:** Alle gewählten Ziele landen in einem gemeinsamen Ausschnitt (umschließendes Rechteck),
  der Abstand liegt um diesen Ausschnitt.
- **Einzeln:** Ein Bild pro Ziel. Alle Bilder kommen in den Verlauf; beim Herunterladen werden sie
  nummeriert (`name-1.png`, `name-2.png`). In die Zwischenablage passt nur ein Bild – dann öffnet der Editor.
- **Timer:** Nach der Auswahl läuft ein sichtbarer Countdown. In dieser Zeit ist die Seite bedienbar
  (z. B. Dropdown per Hover öffnen); die Anzeige verschwindet vor der Aufnahme, `Esc` bricht ab.
  Funktioniert auch mit dem CSS-Selektor aus dem Popup. Tipp: Für Menüs, die erst beim Hover
  entstehen, den Bereich bzw. das Elternelement wählen, in dem das Menü erscheint.

### Abstand (Padding)
- Pro Seite (oben, rechts, unten, links) oder verknüpft für alle Seiten, Schnellwahl 0–64 px.
- Füllung des Abstands:
  - **Seiteninhalt** – der echte Seitenbereich rund um das Element wird mit aufgenommen.
  - **Farbe** – Abstand wird mit einer Farbe gefüllt (Element wird „freigestellt“).
  - **Transparent** – Abstand bleibt durchsichtig (PNG/WebP).
- Reicht der Seiteninhalt nicht (Element am Seitenrand), wird mit der Füllfarbe aufgefüllt.

### Gestaltung
- **Ecken:** Radius für abgerundete Ecken.
- **Rahmen:** Linie in Breite und Farbe.
- **Hintergrund & Schatten:** Äußerer Rand mit Hintergrund (transparent, Farbe oder Verlauf)
  und weichem Schatten – ideal für Präsentationen.

### Ausgabe
- **Skalierung:** Auto (= Pixeldichte des Bildschirms), 1×–4×.
- **Format:** PNG, JPEG, WebP (Qualität einstellbar).
- **Nach der Aufnahme:** Editor öffnen, direkt herunterladen oder in die Zwischenablage kopieren.
- **Dateiname** mit Platzhaltern: `{host}`, `{title}`, `{date}`, `{time}`, `{tag}`.
- **Fixierte Elemente** (Sticky-Header, Chat-Buttons, Menüs, Dialoge, Blur-Flächen):
  - **Auto** (Vorgabe): nur ausblenden, wenn das Bild aus mehreren Kacheln besteht bzw. über das Fenster
    hinausreicht, denn sonst würden sie in jeder Kachel erscheinen. Passt der Bereich ins Fenster, ist
    das Bild so, wie es auf dem Bildschirm aussieht – offene Menüs und Blur bleiben erhalten.
  - **Ausblenden:** immer ausblenden.
  - **Zeigen:** nie ausblenden.

### Editor & Verlauf
- Jede Aufnahme wird als Rohbild (inkl. Seiteninhalt um das Element) lokal gespeichert.
- Im Editor lassen sich alle Gestaltungs- und Ausgabeoptionen **nachträglich** live ändern.
- Herunterladen (`Strg+S`), Kopieren (`Strg+C`), Einstellungen als Standard übernehmen.
- Verlauf der letzten 30 Aufnahmen mit Vorschaubildern, einzeln löschbar.

## 3. Aufnahme-Verfahren

### Standard-Modus (`chrome.tabs.captureVisibleTab`)
1. Das Inhaltsskript misst das Element (`getBoundingClientRect`) und erweitert den Bereich
   um den Abstand (bei Füllung „Seiteninhalt“), begrenzt auf die Dokumentgröße.
2. Passt der Bereich in den sichtbaren Ausschnitt, wird ggf. dorthin gescrollt und **ein** Bild
   aufgenommen.
3. Ist er größer, wird **gekachelt**: Seite scrollen → Ausschnitt aufnehmen → Teilstück an die
   richtige Stelle im Gesamtbild zeichnen. Nach jedem Scrollen wird die Position neu gemessen,
   so funktionieren auch Sticky- und Fixed-Layouts. Chrome erlaubt max. 2 Aufnahmen/Sekunde,
   die Erweiterung drosselt automatisch.
4. Scrollposition, ausgeblendete Elemente und Stile werden danach wiederhergestellt.

### HD-Modus (optional, `chrome.debugger`)
- Nutzt das Chrome DevTools Protocol (`Page.captureScreenshot` mit `clip`, `scale`,
  `captureBeyondViewport`). Ergebnis: echte hohe Auflösung (bis 4×) ohne Kacheln.
- Die Berechtigung wird erst beim Einschalten angefragt (optionale Berechtigung).
  Chrome zeigt während der Aufnahme kurz den Hinweis „WebShot debuggt diesen Browser“.
- Schlägt der HD-Modus fehl, wird automatisch der Standard-Modus verwendet.

### Bildaufbau (gemeinsam für Service Worker und Editor, `lib/render.js`)
```
┌──────────── Rand (Hintergrund: transparent / Farbe / Verlauf) ───────────┐
│   ┌ Schatten ─────────────────────────────────────────────┐              │
│   │ ╭──────── abgerundete Ecken + Rahmen ───────────────╮ │              │
│   │ │  Abstand (Seiteninhalt / Farbe / transparent)     │ │              │
│   │ │     ┌───────────── Element ─────────────┐         │ │              │
│   │ │     └───────────────────────────────────┘         │ │              │
│   │ ╰───────────────────────────────────────────────────╯ │              │
│   └───────────────────────────────────────────────────────┘              │
└──────────────────────────────────────────────────────────────────────────┘
```
Gerendert wird mit `OffscreenCanvas`; sehr große Bilder werden automatisch auf die
Canvas-Grenzen von Chrome (16 384 px Kantenlänge) herunterskaliert.

## 4. Architektur

```
extension/
├─ manifest.json
├─ background.js          Service Worker: Start, Aufnahme-Ablauf, Export, Kontextmenü, Kürzel
├─ content/picker.js      Auswahlmodus, Messen, Scrollen, Zwischenablage, Hinweise
├─ popup/                 Start-Button, CSS-Selektor, Einstellungen
├─ editor/                Vorschau, Nachbearbeitung, Export, Verlauf
├─ lib/
│  ├─ settings.js         Standardwerte, Laden/Speichern (chrome.storage.local)
│  ├─ controls.js         Einstellungs-Formular (geteilt von Popup und Editor)
│  ├─ render.js           Bildaufbau (Abstand, Ecken, Rahmen, Hintergrund, Schatten, Export)
│  ├─ db.js               Verlauf in IndexedDB
│  └─ util.js             Dateinamen, Base64, kleine Helfer
└─ icons/
```

Ablauf einer Aufnahme:
```
Popup / Kürzel / Kontextmenü
        │  start-picker
        ▼
Service Worker ──scripting.executeScript──▶ picker.js (Auswahlmodus)
        ▲                                        │ Element gewählt
        │◀──────────── webshot:selected ─────────┘
        │── prepare / scroll / restore ─▶ picker.js (misst & scrollt)
        │── captureVisibleTab bzw. CDP ─▶ Rohbild
        │── IndexedDB speichern
        └─▶ Editor öffnen | herunterladen | kopieren (über picker.js)
```

## 5. Berechtigungen

| Berechtigung | Wofür |
| --- | --- |
| `activeTab` | Zugriff nur auf den Tab, in dem WebShot aufgerufen wurde |
| `scripting` | Auswahlmodus in die Seite laden |
| `storage`, `unlimitedStorage` | Einstellungen und Verlauf (lokal) |
| `downloads` | Bilder speichern |
| `contextMenus` | Rechtsklick-Eintrag |
| `clipboardWrite` | Bild in die Zwischenablage kopieren |
| `debugger` *(optional)* | Nur für den HD-Modus, wird bei Bedarf angefragt |

Keine Daten verlassen den Rechner.

## 6. Grenzen

- Nicht möglich auf geschützten Seiten (`chrome://`, Chrome Web Store, PDF-Viewer).
- Elemente in iframes werden als Teil der Hauptseite aufgenommen, die Auswahl erfolgt aber
  auf dem iframe-Element selbst.
- Sehr große Elemente in eigenen Scroll-Containern (nicht im Fenster scrollend) werden nur
  im sichtbaren Teil aufgenommen.
- Im Standard-Modus wirkt eine Skalierung über der Bildschirm-Pixeldichte nur als Vergrößerung;
  für echte Schärfe den HD-Modus verwenden.

## 6a. Oberfläche (v1.3)

Leitlinien: ruhig, neutral, ein Akzent (Indigo), viel Weißraum, 1-px-Linien statt Rahmen und Schatten,
System-Schriften (Segoe UI Variable / SF Pro), Hell und Dunkel nach System.

- **Design-System** in `lib/ui.css` (Farben, Radien, Schatten, Buttons, Regler, Schalter, segmentierte Auswahl)
  und `lib/icons.js` (einheitliche Linien-Icons). Popup und Editor nutzen dieselben Bausteine.
- **Einstellungen in vier Tabs** statt einer langen Liste: Abstand · Stil · Export · Aufnahme (nur im Popup).
  Der zuletzt gewählte Tab wird gemerkt, die Höhe bleibt konstant (kein Springen beim Wechsel).
- **Abstand als Box-Modell:** Vier Felder um ein Diagramm, dessen Ränder mit den Werten wachsen. Das Kettensymbol in
  der Mitte verknüpft alle Seiten. Darunter ein Regler für alle Seiten und Schnellwahl-Chips.
- **Editor als App-Fläche:** feste Höhe mit Leiste, Bühne, Einstellungs-Panel und Verlaufsleiste, Details zur Aufnahme
  einklappbar.
- **Auswahlmodus:** Glas-Leiste mit den wichtigsten Tasten in einer Zeile, `?` blendet die übrigen ein; Timer mit
  Fortschrittsring; Hinweise mit Statussymbol.
- **Geschützte Seiten:** Das Popup erklärt sofort, warum dort nichts geht, statt erst nach dem Klick.

## 7. Qualitätssicherung

| Befehl | Inhalt |
| --- | --- |
| `npm run lint` | Manifest gültig, referenzierte Dateien vorhanden, Syntax aller Skripte, Versionsgleichheit |
| `npm test` | Unit-Tests (Dateinamen, Einstellungen, Bildmaße) mit `node:test`, ohne Browser |
| `npm run test:e2e` | End-to-End im echten Chrome (`puppeteer-core`): Pixelprüfung der Bilder, Auswahlmodus, Downloads |

Die E2E-Tests laden eine Testkopie der Erweiterung mit Hostzugriff (ersetzt die `activeTab`-Geste).
In der CI laufen `lint` und `test`; `test:e2e` braucht ein lokales Chrome.

## 8. Phasenplan

| Phase | Inhalt | Stand |
| --- | --- | --- |
| 1 – Grundlage | Element-Auswahl, Abstand, Gestaltung, Standard- und HD-Aufnahme, Editor, Verlauf | ✅ v1.0 |
| 2 – Aufnahme-Modi & Qualität | Bereich aufziehen, Mehrfachauswahl (ein Bild / einzeln), Timer, Test-Suite im Repo, CI | ✅ v1.1 |
| 2.2 – Oberfläche | Neues Design-System (hell/dunkel), Tabs, Box-Modell für den Abstand, Editor als App-Layout, überarbeitete Einblendungen auf der Seite | ✅ v1.3 |
| 2.1 – Menüs & Überlagerungen | Auswahlmodus ohne Abdeckung (Menüs/Hover bleiben offen), Ebenenwahl mit `Tab`, fixierte Elemente nur bei Bedarf ausblenden | ✅ v1.2 |
| 3 – Anmerkungen | Pfeile, Rechtecke, Text, Hervorheben, Verpixeln/Unkenntlich machen im Editor; Rückgängig | geplant |
| 4 – Veröffentlichung | Mehrsprachigkeit (`_locales` de/en), Datenschutzerklärung, Store-Grafiken, ZIP-Paket | geplant |
| Später | Aufnahme in iframes, Scroll-Container innerhalb von Elementen, Zuschneiden im Editor | Ideen |
