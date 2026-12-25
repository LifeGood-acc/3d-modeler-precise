# 3D Modeler Precise (Orca-Plugin)

[English](README.md) · Deutsch

<img src="editor/icon.png" width="96" height="96" alt="Logo von 3D Modeler Precise: weißer Extrusionspfeil über einem Block auf grüner Kachel, mit bernsteinfarbenem P-Abzeichen">

Erstelle Volumenkörper aus Zahlen. Ein **Rezept** (eine kleine `.3dparam`-JSON-Datei mit Parametern und Schritten) wird zu einem geschlossenen 3D-Modell, das du ansehen, messen, auf 3D-Druck prüfen und **als Kopie exportieren** kannst (3MF, STL, GLB, OBJ, PLY). Ändere eine Zahl und die Form folgt sofort. Ein Agent kann die Rezeptdatei schreiben; der Editor übernimmt die Änderung. Funktioniert vollständig offline.

**Dies ist die präzise Edition** (Plugin-ID `3d-modeler-precise`). Neben dem schnellen Mesh-Kern (manifold-3d) enthält sie den **präzisen Rechenkern**: OpenCascade über replicad, der erst geladen wird, wenn ein Rezept ihn benötigt. Er ergänzt die Schritte **Verrundung**, **Fase** und **Hohlkörper** auf beliebigen Formen sowie den **STEP-Export**. Der präzise Kern steht unter **LGPL-2.1** (OpenCascade mit der Open-CASCADE-Ausnahme); der eigene Plugin-Code bleibt MIT (siehe „Lizenzen“ unten). Die kleine Edition [3D Modeler](https://github.com/LifeGood-acc/3d-modeler) (`3d-modeler`, nur Mesh-Kern, ohne LGPL-Anteil) ist ein separates Plugin. **Beide lassen sich gemeinsam installieren**; diese Edition empfiehlt sich für Verrundungen, Fasen, Hohlkörper und STEP. Beide öffnen `.3dparam`-Dateien. Sind beide installiert, öffnet Orca eine solche Datei in 3D Modeler (Orca wählt bei zwei Standardeditoren anhand der Plugin-ID; ein Plugin kann das nicht ändern). Wähle deshalb **3D Modeler Precise** in der Ansichtsumschaltung oberhalb der Datei. Die Auswahl gilt für diese Datei bis zum Neustart von Orca. In Orca heißt diese Edition **3D Modeler Precise** (Editor, Seitenleiste und Symbol mit **P**-Abzeichen).

![3D Modeler Precise: gefrästes Gehäuse mit verrundeter Tasche, angefastem Rand, vier zylindrisch gesenkten Schraubbohrungen und markiertem Außenradius von 10 mm](docs/images/cover.png)

[Bedienung](#bedienung) · [Rezeptformat](#das-rezeptformat-version-1) · [Agenten-Anbindung](#die-agenten-anbindung) · [Installation](#installation) · [Tests](#tests)

### Probiere einen Lochkreisflansch aus

Wähle im **+**-Menü der Tab-Leiste **3D Modeler Precise: Lochkreisflansch**. Ändere unter *Parameter* den Wert *Anzahl Schraubenlöcher* von 6 auf 4. Die zylindrisch gesenkten Bohrungen verteilen sich nun in Vierteldrehungen auf dem 60-mm-Lochkreis. Nutze *Prüfen*, um das Teil zu kontrollieren, und anschließend *Exportieren…*, um eine Mesh-Kopie zu speichern.

![Flansche mit sechs beziehungsweise vier Bohrungen bei gleichem Außendurchmesser und Lochkreis](docs/images/flange-bolt-count.png)

![Ein Bohrungsschritt, beim Durchgangsloch ist M5 gewählt und der Durchmesser auf 5,5 mm gesetzt](docs/images/clearance-hole.png)

Wähle für eine Bohrung die Schraubengröße (M1.6 bis M12, Reihe fein, mittel oder grob) in der Zeile *Durchgangsloch für Schraube* unter *Durchmesser*: Der passende Durchgangslochdurchmesser wird als einfache Zahl in den Schritt eingetragen und lässt sich weiterhin ändern.

[Sieh dir Gehäuse und Deckel gemeinsam im Editor an](docs/images/enclosure.png). [Sieh dir den ausgewählten Gehäusekörper im Dunkelmodus an](docs/images/selection-dark.png).

### Teile zusammenbauen

Wähle die Vorlage **Gehäuse, zusammengebaut** und wechsle unter der Ansicht zu **Zusammenbau**. Ziehe die Teile mit dem Regler auseinander und sieh unter **Prüfen** nach, wie sie zusammenpassen.

![Das Gehäuse im Zusammenbau, Deckel und Füße auseinandergezogen, daneben die Liste der Paare, die anliegen](docs/images/assembly.png)

## Angeforderte Berechtigungen

`execution: "sandboxed-ui"` und **keine zusätzlichen Fähigkeiten**: „Zeigt seinen eigenen Code in abgeschotteten Panels oder Editoren in Orca; ein Editor liest jede Datei, die er öffnet.“

Das Plugin kann keine Tabs öffnen, keine Befehle ausführen, keine anderen Dateien lesen und nicht auf das Netzwerk zugreifen (`connect-src 'self' data: blob:`, kein `eval`; die Seitenrichtlinie gestattet außerdem `wasm-unsafe-eval`, das WebAssembly benötigt, sowie Inline-Skripte). Beim Speichern einer Kopie verwendet Orca seinen eigenen Dialog *Speichern unter…* (das Plugin erfährt den Pfad nicht); das Rezept wird über Orcas normalen Dateispeichervorgang gespeichert.

## Bedienung

- **Öffnen:** Eine `*.3dparam`-Datei öffnen (sie öffnet sich in diesem Editor; falls auch 3D Modeler installiert ist, wähle „3D Modeler Precise“ in der Ansichtsumschaltung), oder über das **+**-Menü der Tab-Leiste erstellen, zum Beispiel „3D Modeler Precise: Platte mit Löchern“. Das Panel („3D Modeler Precise“ in der rechten Seitenleiste) funktioniert ohne Datei: Vorlage wählen, bearbeiten, exportieren oder mit *Rezept speichern unter…* das Rezept sichern.
- *Parameter*: eine Zahl oder ein Ausdruck (`width/2 - 5`, `max(a, b)`, `sin(30)*r`); ↑ ↓ ändern um 1 mm (⇧ 10, ⌥ 0,1). Ein Fehler wird unter der jeweiligen Zeile erklärt.
- *Merkmale*: Schritte von oben nach unten als Liste und Editor: *+ Merkmal* (Quader, Zylinder, Kugel, Extrusion, Rotation, Bohrung, Verrundung, Fase, Hohlkörper), verschieben, kopieren, löschen sowie ein Formular für den gewählten Schritt mit Zahlen, Lage und Drehung, *Muster* (in Reihe / im Kreis), *Spiegeln an*, *Zylindersenkung* und *Kegelsenkung*, **Durchgangsloch nach Schraubengröße** (M1.6 bis M12, Reihe fein/mittel/grob; trägt nur die Zahl in den Durchmesser ein, selbst eingegebene Werte bleiben erhalten; Tabelle und Quelle in `editor/src/clearance.js`, nicht gegen den Wortlaut von ISO 273 geprüft), die **Kantenregeln** einer Verrundung oder Fase (Kontrollkästchen) und das Profil einer Extrusion. Jede Änderung ist ein Rückgängig-Schritt; ein Klick markiert die Parameter, die der Schritt benutzt.
- *Prüfen*: Wasserdichtigkeit, Maße, Volumen, Gewicht (Material und Dichte), Teile (Liste, wenn das Rezept mehrere enthält), Löcher, Dreiecke, dünnste Wand (ein *Hinweis* aus einer Strahlen-Stichprobe über ein Raster, kein Beweis) und **Überhänge** (ein Hinweis: nach unten gerichtete Flächen, die mehr als 45° abweichen und nicht auf der Platte aufliegen; unter *Darstellung* → *Überhänge einfärben* werden sie markiert; die Grenze ist `print.overhang`).
- *Zusammenbau*: Ein Rezept mit `assembly` ([Format](docs/FORMAT.md)) legt auch fest, wo die Teile im zusammengebauten Zustand sitzen. Unter der Ansicht zwischen *Druck* und *Zusammenbau* wechseln, die Teile mit dem Regler auseinanderziehen und unter *Prüfen* sehen, welche Paare anliegen, Spiel haben oder sich überschneiden; ein Klick auf ein Paar zeigt die Stelle. Die Stückliste darunter sagt, wie oft jedes Teil gedruckt werden muss. Exportierte Dateien behalten die Druckanordnung; bei GLB und STEP bietet der Dialog auch den Zusammenbau an. Die Vorlage *Gehäuse, zusammengebaut* zeigt alles zusammen.
- *Rezept*: dieselbe Datei als Text; so schreibt sie auch ein Agent.
- *Exportieren…*: Format wählen (3MF, STL, GLB, OBJ, PLY, STEP), dann *Export vorbereiten* und *Datei speichern …*. Der Dialog zeigt Dateigröße, Einheit, Hochachse und Verluste der Kopie. Die STEP-Vorbereitung lässt sich abbrechen und wiederholen. Orca bekommt die nummerierte Kopie beim Öffnen seines Speicherdialogs. Ändert sich das Rezept währenddessen, brich den Speicherdialog ab und bereite eine neue Kopie vor.
- Tasten: `R` alles zeigen, `1`–`8` Ansichten, `D` Gesamtmaße, `P` Seitenleiste, `E` Export, `⌘Z` / `⇧⌘Z` Rückgängig/Wiederholen, `⌘S` an Orca übergeben (Orca speichert).

![Parameter einstellen, CAD-Formschritte bauen, Modell prüfen und exportieren.](docs/images/workflow.svg)

## Das Rezeptformat (Version 1)

```json
{
  "format": "3dparam", "version": 1, "unit": "mm", "name": "Plate",
  "params": { "length": { "value": 80, "label": { "en": "Length", "de": "Länge" }, "min": 20, "max": 300 }, "hole": 5 },
  "features": [
    { "type": "box", "name": "Plate", "size": ["length", 50, 6] },
    { "type": "hole", "name": "Corner holes", "d": "hole", "depth": "through", "at": ["-(length/2 - 8)", -17, 0],
      "pattern": { "kind": "linear", "n": [2, 2], "d": ["length - 16", 34] } }
  ]
}
```

Neben Volumenkörpern kann ein Rezept **Änderungsschritte** enthalten. Sie laufen auf dem präzisen Kern dieser Edition; das Rezeptformat selbst ist in allen Editionen gleich:

```json
{ "type": "fillet",  "name": "Rounded corners", "radius": 6,   "edges": "parallel-z" },
{ "type": "chamfer", "name": "Bevel the top",   "size": 1,     "edges": ["top"] },
{ "type": "shell",   "name": "Hollow",          "thickness": 2.4, "open": "top" }
```

`edges` ist **eine Regel, kein Klick**: `all`, `outer` (konvexe Kanten, nicht der Lochrand), `inner` (konkave Kanten), `top`, `bottom`, `holes` (Lochränder), `parallel-x`, `parallel-y`, `parallel-z` oder eine Liste daraus. Es werden nur echte Kanten berücksichtigt (Flächenwinkel mindestens 10°, niemals die Naht eines Zylinders oder ein glatter Übergang). Eine Regel ohne Treffer oder ein Radius, den die Kanten nicht zulassen, ist ein Fehler mit Schrittnummer. Die Reihenfolge ist wie in der Werkstatt wichtig: zuerst den Block verrunden, dann die Löcher schneiden, oder nach dem Verrunden aushöhlen (ein Verrundungsradius muss größer als die Wandstärke bleiben, damit das Innere folgen kann). Eine Fase oder Verrundung vor einem Hohlkörper ist möglich. Wenn OpenCascade eine Form dennoch nicht aushöhlen kann, weist der Fehler darauf hin, zuerst den Hohlkörper und danach die Fase oder Verrundung anzulegen.

Ein Rezept ist **Daten**: Nichts darin wird ausgeführt. Jedes Feld wird in einer Tabelle nachgeschlagen, ein unbekannter Schlüssel ist ein Fehler. Ausdrücke durchlaufen einen handgeschriebenen Parser (`+ - * / % ^`, Klammern, Parameternamen, `pi`, `sin cos tan asin acos atan2` in Grad, `sqrt abs sign round floor ceil min max hypot clamp lerp pow`). Polygonprofile dürfen in beide Richtungen angegeben werden (im Uhrzeigersinn angegebene Profile werden umgedreht), dürfen sich aber nicht selbst schneiden. Grenzen: 200 Merkmale, 2000 Instanzen eines Musters (400, wenn der präzise Kern es berechnet: 400 Bohrungen brauchen etwa 9 s und 600 etwa 34 s, abhängig von der Auslastung des Mac), 200 Zeichen pro Ausdruck, 1 MiB Text, Werte bis 100.000 mm, Dreiecksbudget von 1,5 Millionen für die Werkzeuge eines Rezepts.
Z ist oben (Konvention für den Druck); GLB-Kopien werden auf Y oben gedreht. Die vollständige Feldliste steht in `docs/FORMAT.md` (und in `docs/3dparam.schema.json`, aus den Tabellen des Readers erzeugt); wie ein Agent ein Rezept schreibt, steht in `docs/AGENT-GUIDE.md`. Beispiele befinden sich unter `examples/`.

## Die Agenten-Anbindung

- **Orca-Seite:** Ein Agent (oder Git oder eine Person) schreibt die `.3dparam`-Datei; der offene Editor übernimmt sie sofort (`orca.document.session` mit Drei-Wege-Zusammenführung nach Parameternamen, falls eine eigene Bearbeitung noch anstand), meldet die Änderung („Die Datei wurde von außen geändert: Länge 80 → 100. Mit ↶ zurücknehmen.“), und die Änderung ist ein Rückgängig-Schritt. Text, der kein Rezept ist, wird mit seiner **Zeile** gemeldet; der Reiter *Rezept* zeigt dieselbe Zeile und eine Schaltfläche, die den Cursor dorthin setzt.
- **Kommandozeile, gleicher Code, ohne Orca:** `node tools/3dparam.mjs check part.3dparam` (optional `--json`, `--param name=value`) gibt Maße, Volumen, Gewicht, Wasserdichtigkeit, Teile, dünnste Wand aus oder `file:line:column: error: ... [step N, path]` mit Exit-Code 1; `node tools/3dparam.mjs build part.3dparam --out part.3mf` (auch `.glb .stl .obj .ply .step`) schreibt dieselben Bytes wie der Export im Editor (ein Test vergleicht sie). `node tools/3dparam.mjs schema` gibt das JSON-Schema aus.

## Präzise Edition

- **Mesh-Kern** (manifold-3d, wenige Millisekunden): boolesche Operationen, Extrusionen, Muster, Bohrungen. Kreise sind 48-eckige Polygone (`segments` 8 bis 256). Das Ergebnis ist immer ein geschlossenes Mesh. Jedes Rezept ohne Verrundung, Fase oder Hohlkörper läuft hier (`"engine": "auto"`).
- **Präziser Kern** (OpenCascade 8.0.1 über replicad 1.2.1, eine WebAssembly-Datei von 22.942.327 Bytes, die beim ersten Bedarf geladen wird): exakte Kreise, Verrundungen und Fasen an gewählten Kanten, Aushöhlen und STEP-Export. Er läuft in einem eigenen Worker; die Ansicht zeigt den Ladevorgang an.
- **Startvorlage:** „3D Modeler Precise: Abgerundete Box“ im **+**-Menü; `examples/soap-dish.3dparam` verwendet Verrundung, Fase und Hohlkörper.

![Unter der Rohrschelle im Reiter Prüfen die Maße in einem schmalen Fenster ansehen](docs/images/narrow-dark.png)

## Bedienlogik

Die Werkzeugleiste folgt den Viewern: Ansicht ▾ · [Fläche ⇄ | Darstellung ▾] · Messen · Exportieren… · Mehr ⋯ · Seitenleiste; Tasten R, 1–8, F, M, D, W, G, P, E, + −, Esc (Einzeltasten lassen sich unter *Mehr* → *Tastenkürzel* ausschalten). Messen, Bild- und Filmexport sowie die Tasten verwenden den gemeinsamen Code der Viewer.

## Verzeichnisstruktur

- `editor/src/`: reiner Code, der im Frame, im Worker und in Node läuft: `expr.js` (Ausdrücke), `recipe.js` (Prüfung und Plan), `kernel-manifold.js` (Plan → Volumenkörper), `thickness.js`, `exports.js`, `history.js`, `params.js`, `worker-client.js`, `normals.js`, `strings.js` (Deutsch und Englisch).
- `assembly.js` (Passungsprüfung), `assembly-view.js` (zusammengebaute und auseinandergezogene Teile, Texte je Paar), `editor/assembly-ui.js` (Umschalter, Regler, Liste), `editor/worker-assembly.js` (Prüfung in eigenem Worker)
- `worker-handler.js` (Worker-Protokoll, in Node testbar), `merge.js` (Drei-Wege-Zusammenführung von Rezepttexten); `editor/app.js`, `view.js`, `ui.js` (Seite); `editor/worker.js` (Berechnungs-Worker); `src/edition.js` und `src/engines.js` benennen die Edition und ihre Worker; `editor/templates/` (Startvorlagen); `features-ui.js` (Merkmale-Reiter, ein Formular pro Schritt), `export-dialog.js` (Exportdialog); `src/features.js` (Bearbeitungen der Schritte), `src/parts.js` (mehrere Teile), `src/overhang.js`, `src/locate.js` (Zeilennummern), `src/diff.js`.
- `editor/vendor/`: manifold-3d und three.js (`dev/vendor.json`, `docs/VENDORED.md`); `editor/shared/` enthält Kopien des gemeinsamen Hilfscodes, den auch die verwandten Viewer-Plugins nutzen (ein Test schlägt fehl, wenn eine Kopie hier geändert wird).
- `tools/lib.mjs`: Node-Seite (gleicher Code, kein Orca), `tools/3dparam.mjs`: Kommandozeile, `tools/schema.mjs`: Schema; `docs/`: Format, Schema und Agenten-Leitfaden; `examples/`: Rezepte als Ausgangspunkt für Agenten. `test/`: Unit-Tests, Fuzzing, Repository-Regeln. `dev/`: Test-Infrastruktur, End-to-End-Tests, Vendor- und Synchronisationsskripte.

## Tests

`orca plugin test .` (Unit-Tests, Fuzzing, Repository-Regeln), `orca plugin check .`, `orca plugin validate .` sowie die Browsertests `node dev/e2e-modeler.mjs` (benötigt die Playwright Chromium Headless Shell und python3: lädt den Editor unter Orcas Frame-Richtlinie, bearbeitet, macht Änderungen rückgängig, exportiert die Formate und vergleicht deren Bytes mit den Node-Ergebnissen aus demselben Rezept), `e2e-m4.mjs`, `e2e-keys.mjs` (echte Tastaturereignisse und Chromes Bedienungshilfen-Baum, kein Screenreader), `e2e-export.mjs` (PNG und WebM werden gemessen) und `e2e-measure.mjs` (echte Klicks gegen bekannte Maße).
`dev/e2e-precise.mjs` ist der Browsertest des präzisen Kerns (`CHROME=<headless shell of Playwright Chromium> node dev/e2e-precise.mjs`); `sh dev/e2e-all.sh [log-folder]` führt alle Browsertests nacheinander aus und gibt jeweils den Exit-Code aus. `FUZZ_N=150000 node --test test/fuzz.test.mjs` führt einen längeren Fuzz-Test durch.

## Installation

Um einen Checkout oder den Release-Ordner direkt auszuprobieren: `orca plugin dev load <folder>`. Release-Tags `v<version>` liegen in [diesem Repository](https://github.com/LifeGood-acc/3d-modeler-precise); Orcas Plugin-Verzeichnis listet öffentliche Repositories mit dem Thema `orca-plugin`. Sobald es gelistet ist: in Orca **Einstellungen → Plugins** öffnen, **3D Modeler Precise** suchen, prüfen, worauf es zugreifen kann (nichts), installieren und aktivieren.

## Lizenzen

Der eigene Plugin-Code steht unter MIT ([LICENSE](LICENSE)). Das Paket enthält **OpenCascade** (Open CASCADE Technology 8.0.1, **LGPL-2.1-only mit der Open CASCADE exception 1.0**, npm `replicad-opencascadejs@1.2.1`), **replicad 1.2.1 (MIT)**, **manifold-3d 3.5.5 (Apache-2.0)** und **three.js 0.187.0 (MIT)** als getrennte Dateien. Übersicht: [LICENSES.md](LICENSES.md); Texte, Herkunft und Prüfsummen: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), [docs/VENDORED.md](docs/VENDORED.md) und [licenses/](licenses/).

**Der LGPL-Anteil:** Das OpenCascade-Modul `editor/vendor/occt/replicad_single.wasm` (roh, ausgeliefert als zwei WebAssembly-Module mit jeweils höchstens 15 MiB und `replicad_single.parts.json`, von `tools/split-kernel.mjs` aus dem npm-Modul ohne Änderung einer Instruktion erzeugt; dasselbe Werkzeug erstellt sie auch aus deinem eigenen Build) und sein Glue-Code `editor/vendor/occt/replicad_single.js` (an zwei Stellen geändert, damit nichts aus einem String ausgewertet wird; reproduzierbar mit `dev/patch-occt.mjs` aus dem Original in `licenses/original/`) sind zwei austauschbare Dateien; [licenses/source/SOURCES.md](licenses/source/SOURCES.md) erklärt, wie du sie durch deinen eigenen Build ersetzt. *This software makes use of or is based on facilities provided by the Open CASCADE Technology software.*

**Quellcode des LGPL-Anteils:** Die genauen Upstream-Versionen (Open CASCADE Technology V8_0_1 `b8f597c677811d1f9f4d8a97f5ae2825c0353a42`, OpenCascade.js v3.1.0 `341fa789f49ce73db76a0209d89ae518cc64a52d`, replicad `5e4ad9bb5a35bb9ae0571e91c25fa1897ba0570c`) sind in `licenses/source/SOURCES.md` festgelegt; `sh dev/fetch-source.sh <folder>` lädt sie herunter. Das Archiv `replicad-opencascadejs-1.2.1-corresponding-source.tar.gz` (SHA-256 `aa69ef932dc4c1546bd983aaa5e009c53c25020ee01ed3ee1656698d6daee7c2`) soll jeder Veröffentlichung beigefügt werden. Ein schriftliches Angebot (über die Issues des Repositorys, keine E-Mail erforderlich) findet sich in [licenses/source/SOURCE-OFFER.md](licenses/source/SOURCE-OFFER.md).

Das ist keine Rechtsberatung; die Pflichten ergeben sich aus den Lizenztexten.

## Entwicklung

Führe die vorhandenen Node-Tests ohne Orca aus, mit Node.js 20 oder neuer und Python 3 (für Test-Fixtures, wo erforderlich):

```sh
npm ci
npm test
```

Installiere für Browsertests die Playwright Headless Shell mit `npx playwright install chromium-headless-shell`. Die Orca-spezifische Validierung und Smoke-Tests in der App benötigen die Orca-Desktop-CLI.

```sh
orca plugin validate . && orca plugin check . && orca plugin test .
npm test                                     # unit tests, fuzz, repository rules and the precise kernel
npm ci && npm run build                      # rebuild editor/vendor from the locked npm packages (package-lock.json); the result must equal the committed files
npm run verify-build                         # the same comparison without writing (also: node dev/vendor.mjs --check, offline)
sh dev/privacy-check.sh                      # no private data in any file or in the whole Git history (0 findings expected)
node dev/package-size.mjs .                  # size of the package and the catalog's file rules (no .gz, no archive, no link)
node dev/e2e-modeler.mjs                     # browser tests in headless Chrome (see "Tests" above)
```

## Unterstützung

Fehler und Wünsche: [GitHub Issues](https://github.com/LifeGood-acc/3d-modeler-precise/issues). Bitte keine privaten Modelle anhängen; eine Beschreibung oder ein Rezept genügt.
