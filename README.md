# 3D Modeler Precise (Orca plugin)

English · [Deutsch](README.de.md)

<img src="editor/icon.png" width="96" height="96" alt="3D Modeler Precise logo, a white extrusion arrow above a block on a green tile, with an amber P badge">

Build solid parts from numbers. A **recipe** (a small `.3dparam` JSON file: parameters and steps) becomes a closed 3D model you can see, measure, check for
3D printing and **export as a copy** (3MF, STL, GLB, OBJ, PLY). Change a number and the shape follows at once. An agent can write the recipe file; the
editor takes the change over. Runs fully offline.

**This is the precise edition** (plugin id `3d-modeler-precise`). Besides the fast mesh kernel (manifold-3d) it ships the **precise kernel**: OpenCascade through replicad, loaded only when a recipe needs it. It adds the steps **fillet**, **chamfer** and **shell** on any shape and **STEP export**. The precise kernel is **LGPL-2.1** (OpenCascade, with the Open CASCADE exception); the plugin's own code stays MIT (see "Licenses" below). The small edition [3D Modeler](https://github.com/LifeGood-acc/3d-modeler) (`3d-modeler`, mesh kernel only, without any LGPL part) is a separate plugin. **Both can be installed together**, and this edition is recommended for fillets, chamfers, shells and STEP. Both open `.3dparam` files; with both installed, Orca opens such a file in 3D Modeler (Orca picks between two default editors by plugin id, and a plugin cannot change that), so choose **3D Modeler Precise** in the view toggle above the file. The pick holds for that file until Orca is restarted. In Orca this edition is called **3D Modeler Precise** (editor, panel, and an icon with a **P** badge).

![3D Modeler Precise: a milled enclosure with a rounded pocket, a chamfered rim, four counterbored screw holes and a labeled 10 mm outer corner radius](docs/images/cover.png)

[Using it](#using-it) · [Recipe format](#the-recipe-format-version-1) · [Agent bridge](#the-agent-bridge) · [Installation](#install) · [Tests](#tests)

### Try a bolt-circle flange

In the tab bar’s **+** menu, choose **3D Modeler Precise: Funnel** for a tapered nozzle, or **Bolt-circle flange**. In **Parameters**, change **Bolt count** from 6 to 4. The counterbored holes move to quarter turns around the 60 mm bolt circle. Use **Check** to inspect the part, then **Export…** to save a mesh copy.

![Six-hole and four-hole flanges with the same outer diameter and bolt circle](docs/images/flange-bolt-count.png)

![A hole step with the size M5 chosen from the clearance-hole picker, the diameter set to 5.5 mm](docs/images/clearance-hole.png)

For a hole, pick a screw size (M1.6 to M12, series fine, medium or coarse) in the **Clearance hole for screw** row below **Diameter**: the matching clearance-hole diameter is written into the step as a plain number you can still change.

[Inspect the enclosure and lid together in the editor](docs/images/enclosure.png). [See the selected enclosure body in dark mode](docs/images/selection-dark.png).

### Put the parts together

Choose the template **Enclosure, put together**, then switch to **Assembly** below the view. Pull the parts apart with the slider and open **Check** to see how they fit.

![The enclosure in the assembly view, its lid and feet pulled apart, beside the list of pairs that touch](docs/images/assembly.png)

## Rights it asks for

`execution: "sandboxed-ui"` and **no capabilities**: "Shows its own code in sandboxed panels or editors inside Orca; an editor reads every file it opens."
It cannot open tabs, run commands, read other files or use the network (`connect-src 'self' data: blob:`, no `eval`; the page policy also allows `wasm-unsafe-eval`, which WebAssembly needs, and inline scripts). Saving a copy goes through Orca's
own "Save as" dialog (the plugin never learns the path); saving the recipe is Orca's normal file save.

## Using it

- **Open** a `*.3dparam` file (it opens in this editor; with 3D Modeler installed too, choose "3D Modeler Precise" in the view toggle), or make one
  with the **"+"** menu of the tab bar, for example "3D Modeler Precise: Plate with holes". The panel ("3D Modeler Precise" in the right sidebar) works without a file: pick a template, edit, export, or save the recipe with "Save recipe as…".
- **Parameters**: a number or an expression (`width/2 - 5`, `max(a, b)`, `sin(30)*r`); ↑ ↓ change by 1 mm (⇧ 10, ⌥ 0.1). An error is explained under its row.
- **Features**: the steps from top to bottom as a list and an editor: **+ Feature** (box, cylinder, sphere, extrusion, revolve, hole, fillet, chamfer, shell), move, copy, delete, and a form for the selected step with its numbers, position and rotation, **pattern** (in a row / in a circle), **mirror**, **counterbore and countersink**, a **clearance hole by screw size** (M1.6 to M12, series fine/medium/coarse; it only writes the number into the diameter, typed values stay; table and source in `editor/src/clearance.js`, not checked against the text of ISO 273), the **edge rules** of a fillet or chamfer (check boxes) and the profile of an extrusion. Every change is one undo step; a click marks the parameters the step uses.
- **Check**: watertight, size, volume, weight (material and density), parts (a list when the recipe has several), holes, triangles, thinnest wall (a *hint* from a ray sample over a grid, not a proof) and **overhangs** (a hint: downward faces that lean out more than 45° and do not rest on the plate; tick "Mark overhangs in the view" to colour them; the limit is `print.overhang`).
- **Assembly**: a recipe with an `assembly` ([format](docs/FORMAT.md)) also says where its parts sit when they are put together. Switch between **Print** and **Assembly** below the view, pull the parts apart with the slider, and see in **Check** which pairs touch, have a gap or overlap; a click on a pair shows the place. The parts list below says how often each part has to be printed. The files you export keep the print layout; for GLB and STEP the dialog also offers the assembly. The template **Enclosure, put together** shows all of it.
- **Recipe**: the same file as text; what an agent writes.
- **Export…**: Choose 3MF, STL, GLB, OBJ, PLY or STEP. Select **Prepare export** and then **Save file…**. The dialog shows the copy’s file size, unit, up axis and format limitations. STEP preparation can be cancelled and retried. Orca receives the numbered copy when its save dialog opens. If the recipe changes while the save dialog is open, cancel the save dialog and prepare a new copy.
- Keys: `R` show all, `1`–`8` views, `D` dimensions, `P` panel, `E` export, `⌘Z` / `⇧⌘Z` undo/redo, `⌘S` hand over to Orca (which saves).

![Set parameters, build CAD features, check the model, and export.](docs/images/workflow.svg)

## The recipe format (version 1)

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

Besides solids a recipe can have **modifier steps**. They run on the precise kernel of this edition; the recipe format itself is the same in every edition:

```json
{ "type": "fillet",  "name": "Rounded corners", "radius": 6,   "edges": "parallel-z" },
{ "type": "chamfer", "name": "Bevel the top",   "size": 1,     "edges": ["top"] },
{ "type": "shell",   "name": "Hollow",          "thickness": 2.4, "open": "top" }
```

`edges` is a **rule, not a click**: `all`, `outer` (convex edges, not the rim of a hole), `inner` (concave edges), `top`, `bottom`, `holes` (the rims of holes), `parallel-x`, `parallel-y`, `parallel-z`, or a list of them. Only real edges are ever taken (a dihedral
angle of 10° or more; never the seam of a cylinder or a smooth join). A rule that matches nothing, or a radius the edges cannot take, is an error with the step number. Order matters like in a workshop: round the block, then cut the holes, or hollow after rounding
(a fillet radius must stay larger than the wall for the inside to follow). A chamfer or fillet before a shell works; when OpenCascade still cannot hollow a shape, the error says to put the shell first and the chamfer or fillet after it.

A recipe is **data**: nothing in it is executed. Every field is looked up in a table, an unknown key is an error, expressions go through a hand-written parser
(`+ - * / % ^`, parentheses, parameter names, `pi`, `sin cos tan` in degrees, `sqrt abs round floor ceil min max hypot`). Polygon profiles may be written either way round (a clockwise one is turned), must not cross themselves. Limits: 200 features, 2000
instances of a pattern (400 when the precise kernel calculates it: 400 holes take about 9 s and 600 about 34 s, depending on the load of the Mac), 200 characters per expression, 1 MiB of text, values up to 100 000 mm, a triangle budget of 1.5 M for the tools of one recipe.
Z is up (the print convention); GLB copies are turned to Y up. The full field list is `docs/FORMAT.md` (and `docs/3dparam.schema.json`, generated from the reader's tables); how an agent writes a recipe is `docs/AGENT-GUIDE.md`; examples are in `examples/`.

## The agent bridge

- **Orca side:** an agent (or git, or a person) writes the `.3dparam` file; the open editor takes it at once (`orca.document.session` with a three-way merge by parameter name when an edit of yours was waiting), says what changed ("The file was changed from outside: Length 80 → 100. Undo with ↶"), and the change is one undo step. A text that is not a recipe is reported with its **line**; the Recipe tab shows the same line and a button that puts the cursor there.
- **Command line, same code, no Orca:** `node tools/3dparam.mjs check part.3dparam` (add `--json`, `--param name=value`) prints size, volume, weight, watertight, parts, thinnest wall, or `file:line:column: error: ... [step N, path]` with exit code 1; `node tools/3dparam.mjs build part.3dparam --out part.3mf` (also `.glb .stl .obj .ply .step`) writes the same bytes as the editor's export (a test compares them). `node tools/3dparam.mjs schema` prints the JSON Schema.

## Precise edition

- **Mesh kernel** (manifold-3d, a few milliseconds): booleans, extrusions, patterns, holes. Circles are 48-sided polygons (`segments` 8 to 256). The result is always a closed mesh. Every recipe without fillet, chamfer or shell runs here (`"engine": "auto"`).
- **Precise kernel** (OpenCascade 8.0.1 through replicad 1.2.1, a WebAssembly file of 22,942,327 bytes loaded the first time a recipe needs it): exact circles, fillet and chamfer on chosen edges, hollowing, and STEP export. It runs in its own worker; the view shows the download while it loads.
- **Starter template:** "3D Modeler Precise: Rounded box" in the **+** menu; `examples/soap-dish.3dparam` uses fillet, chamfer and shell.

![Use the Check tab below the pipe clamp to inspect its dimensions in a narrow window](docs/images/narrow-dark.png)

## Operating logic

The toolbar follows the viewers: View ▾ · [Surface ⇄ | Appearance ▾] · Measure · Export… · More ⋯ · Panel; keys R, 1–8, F, M, D, W, G, P, E, + −, Esc (single-character keys can be turned off in More → Keyboard shortcuts). Measuring, picture and film export and the keys use the viewers' shared code.

## Folder

- `editor/src/` pure code that runs in the frame, in the worker and in Node: `expr.js` (expressions), `recipe.js` (check + plan), `kernel-manifold.js`
  (plan → solid), `thickness.js`, `exports.js`, `history.js`, `params.js`, `worker-client.js`, `normals.js`, `strings.js` (German and English).
- `assembly.js` (the fit check), `assembly-view.js` (the parts put together, pulled apart, the words for a pair), `editor/assembly-ui.js` the switch, the slider and the list, `editor/worker-assembly.js` the check in its own worker
- `worker-handler.js` (the worker protocol, testable in Node), `merge.js` (three-way merge of recipe texts); `editor/app.js`, `view.js`, `ui.js` the page; `editor/worker.js` the calculation worker; `src/edition.js` and `src/engines.js` say which edition this is and which workers it has; `editor/templates/` the starter templates; `features-ui.js` the Features tab (a form per step), `export-dialog.js` the export dialog; `src/features.js` (edits of the steps), `src/parts.js` (several parts), `src/overhang.js`, `src/locate.js` (line numbers), `src/diff.js`.
- `editor/vendor/` manifold-3d and three.js (`dev/vendor.json`, `docs/VENDORED.md`); `editor/shared/` holds copies of shared helper code that the sibling viewer plugins use too (a test fails if one is edited here).
- `tools/lib.mjs` the Node side (same code, no Orca), `tools/3dparam.mjs` the command line, `tools/schema.mjs` the schema; `docs/` format, schema and agent guide; `examples/` recipes an agent can start from. `test/` unit tests, fuzz, repo rules. `dev/` harness, end-to-end test, vendor and sync scripts.

## Tests

`orca plugin test .` (unit tests, fuzz, repo rules), `orca plugin check .`, `orca plugin validate .`, and the browser tests `node dev/e2e-modeler.mjs` (needs the Playwright Chromium headless shell and python3: loads
the editor under Orca's frame policy, edits, undoes, exports the formats and compares the bytes with what Node makes from the same recipe), `e2e-m4.mjs`, `e2e-keys.mjs` (real key events and Chrome's accessibility tree, not a screen reader), `e2e-export.mjs` (PNG and WebM measured) and `e2e-measure.mjs` (real clicks against known sizes).
`dev/e2e-precise.mjs` is the browser test of the precise kernel (`CHROME=<headless shell of Playwright Chromium> node dev/e2e-precise.mjs`); `sh dev/e2e-all.sh [log-folder]` runs all browser tests one after the other and prints the exit code of each. `FUZZ_N=150000 node --test test/fuzz.test.mjs` runs a longer fuzz.

## Install

To try a checkout or the release folder directly: `orca plugin dev load <folder>`. Release tags `v<version>` are hosted in [this repository](https://github.com/LifeGood-acc/3d-modeler-precise); Orca's plugin directory lists public repositories with the topic `orca-plugin`. Once it is listed: in Orca open **Settings → Plugins**, find **3D Modeler Precise**, check what it can access (nothing), install and enable it.

## Licenses

The plugin's own code is MIT ([LICENSE](LICENSE)). The package bundles **OpenCascade** (Open CASCADE Technology 8.0.1, **LGPL-2.1-only with the Open CASCADE exception 1.0**, npm `replicad-opencascadejs@1.2.1`), **replicad 1.2.1 (MIT)**, **manifold-3d 3.5.5 (Apache-2.0)** and **three.js 0.187.0 (MIT)** as separate files. One page: [LICENSES.md](LICENSES.md); texts, origin and checksums: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), [docs/VENDORED.md](docs/VENDORED.md) and [licenses/](licenses/).

**The LGPL part:** the OpenCascade module `editor/vendor/occt/replicad_single.wasm` (raw, shipped as two WebAssembly modules of at most 15 MiB with `replicad_single.parts.json`, made by `tools/split-kernel.mjs` from the npm module without changing an instruction; the same tool makes them from your own build) and its glue `editor/vendor/occt/replicad_single.js` (changed at two places so that nothing is evaluated from a string, reproducible with `dev/patch-occt.mjs` from the original in `licenses/original/`) are two replaceable files; [licenses/source/SOURCES.md](licenses/source/SOURCES.md) says how to put your own build in their place. *This software makes use of or is based on facilities provided by the Open CASCADE Technology software.*

**Source code of the LGPL part:** the exact upstream versions (Open CASCADE Technology V8_0_1 `b8f597c677811d1f9f4d8a97f5ae2825c0353a42`, OpenCascade.js v3.1.0 `341fa789f49ce73db76a0209d89ae518cc64a52d`, replicad `5e4ad9bb5a35bb9ae0571e91c25fa1897ba0570c`) are pinned in `licenses/source/SOURCES.md`; `sh dev/fetch-source.sh <folder>` fetches them. The archive `replicad-opencascadejs-1.2.1-corresponding-source.tar.gz` (SHA-256 `aa69ef932dc4c1546bd983aaa5e009c53c25020ee01ed3ee1656698d6daee7c2`) is meant to be attached to every release, and a written offer (through the issues of the repository, no e-mail needed) is in [licenses/source/SOURCE-OFFER.md](licenses/source/SOURCE-OFFER.md).

This is not legal advice; the duties come from the license texts.

## Development

See the [changelog](CHANGELOG.md) for the version history. For each new release, add its notes at `docs/releases/<version>.md` and link to them from the changelog.

Run the existing Node test suite without Orca using Node.js 20 or newer and Python 3 (for test fixtures where needed):

```sh
npm ci
npm test
```

For browser tests, install the Playwright headless shell with `npx playwright install chromium-headless-shell`. Orca-specific validation and in-app smoke tests require the Orca desktop CLI.

```sh
orca plugin validate . && orca plugin check . && orca plugin test .
npm test                                     # unit tests, fuzz, repository rules and the precise kernel
npm ci && npm run build                      # rebuild editor/vendor from the locked npm packages (package-lock.json); the result must equal the committed files
npm run verify-build                         # the same comparison without writing (also: node dev/vendor.mjs --check, offline)
sh dev/privacy-check.sh                      # no private data in any file or in the whole Git history (0 findings expected)
node dev/package-size.mjs .                  # size of the package and the catalog's file rules (no .gz, no archive, no link)
node dev/e2e-modeler.mjs                     # browser tests in headless Chrome (see "Tests" above)
```

## Support

Bugs and wishes: [GitHub issues](https://github.com/LifeGood-acc/3d-modeler-precise/issues). Please attach no private models; a description or a recipe is enough.
