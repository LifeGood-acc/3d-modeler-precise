# Changelog (3D Modeler Precise)

The precise edition is a separate plugin (`3d-modeler-precise`) made from the small edition `3d-modeler` plus the precise kernel. The history of the shared code before this edition is in the changelog of the small edition.

## 0.15.3

Release notes: `RELEASE-NOTES-0.15.3.md`.

- **New cover image:** the catalog cover shows the plugin's name, icon and a one-line description above a screenshot of a soap dish with rounded corners, a hollow shell and a chamfered rim, made with the precise kernel.
- The README describes the new cover image.
- Developer tools only: `dev/make-cover.mjs` and `dev/cover-scene.mjs` make the cover again from the plugin's own files (`docs/COVER.md`); `dev/make-shots.mjs` runs them at its end and no longer writes the old unframed cover.
- **Install it together with 3D Modeler:** the description and the README no longer say "install only one"; this edition is recommended for fillets, chamfers, shells and STEP. With both installed Orca opens a `.3dparam` file in 3D Modeler first (Orca orders two default editors by plugin id, which a plugin cannot change); choose **3D Modeler Precise** in the view toggle above the file. The editor and the panel of this edition are unchanged; its templates are now called "3D Modeler Precise: …" (the small edition's are "3D Modeler (small): …"), so every template in the + menu is unique when both are installed.
- A new test (`test/names.test.mjs`) checks that no template, editor or panel title repeats one of 3D Modeler, 3D Model Viewer or STEP Viewer 3D.
- Same permissions: `sandboxed-ui`, no capabilities, no network, no `eval`.

## 0.15.2

Release notes: `RELEASE-NOTES-0.15.2.md`.

- **Accepted by the plugin catalog:** 0.15.1 was refused because `editor/vendor/occt/replicad_single.2.wasm` was the raw rest of a cut module, not WebAssembly. The OpenCascade module is now shipped as two complete WebAssembly modules of at most 15 MiB (`replicad_single.1.wasm`, `replicad_single.2.wasm`), made by `tools/split-kernel.mjs` from the unchanged npm module: the main module forwards the moved functions through a table, the second module holds their bodies byte for byte. No instruction of OpenCascade is changed.
- The worker checks the SHA-256 of both files and starts the second module right after the main one; a missing, changed or swapped file still gives the message that the plugin's files are damaged.
- A new test checks that every shipped `.wasm` file starts with the WebAssembly header, is valid WebAssembly and has at most 16 MiB.
- Licenses: `licenses/source/SOURCES.md` and `THIRD_PARTY_NOTICES.md` describe the split as a change of the module's form; the corresponding source is the same archive plus `tools/split-kernel.mjs`.
- Recipes, fillet, chamfer, shell, STEP and the permissions are unchanged: `sandboxed-ui`, no capabilities, no network, no `eval`.

## 0.15.1

Release notes: `RELEASE-NOTES-0.15.1.md`.

- **Easy to tell apart from the small edition:** the icon has an amber **P** badge (every other pixel is the icon of 3D Modeler), and the editor and the panel are called **3D Modeler Precise** instead of "3D Modeler". Their internal ids stay `modeler`: Orca keys them by plugin, so they never clash with the small edition, and a file keeps the editor picked for it.
- **Install only one of the two:** both plugins open `.3dparam` files. The description and the README say so and link the small edition, 3D Modeler (https://github.com/LifeGood-acc/3d-modeler).
- **Shorter description** in the catalog (242 characters instead of 497).
- **From the small edition 0.14.1:** its agent guide names this plugin as the precise edition.
- The precise kernel, the recipes and the permissions are unchanged: `sandboxed-ui`, no capabilities, no network, no `eval`.

## 0.15.0

First release of the precise edition. Release notes: `RELEASE-NOTES-0.15.0.md`.

- **Precise kernel included:** OpenCascade 8.0.1 through replicad 1.2.1, loaded only when a recipe needs it. Fillet, chamfer and shell work on any shape, and STEP is an export format. Every recipe without these steps still runs on the fast mesh kernel.
- **Chamfer or fillet before a shell:** a chamfer or fillet smaller than the wall placed before a shell no longer makes the shell fail or leave the part solid. The kernel retries OpenCascade's offset in its intersection mode when the plain shell fails or removes nothing; shapes that worked before give the same result.
- **Clear message when a shell still cannot be made:** the error says, in English and German, to put the shell first and the chamfer or fillet after it.
- **Catalog and frame file rules:** the OpenCascade module is shipped raw, not as `.gz`, in parts of at most 15 MiB (`editor/vendor/occt/replicad_single.<n>.wasm` with `replicad_single.parts.json`), because Orca serves a WebAssembly file of at most 16 MiB to a plugin frame. The worker puts the parts together and checks the SHA-256 of the whole module (the unchanged npm file); `tools/split-kernel.mjs` splits your own build.
- **From the small edition 0.14.0:** the clearance-hole picker (M1.6 to M12, series fine, medium or coarse), English public texts with the English check, and the privacy check.
- **Starter template:** "3D Modeler Precise: Rounded box".
- **Licenses:** the plugin's own code is MIT; the OpenCascade files are LGPL-2.1-only with the Open CASCADE exception 1.0 (`LICENSES.md`, `THIRD_PARTY_NOTICES.md`, `licenses/`). The corresponding source archive is meant to be attached to the release (`licenses/source/SOURCE-OFFER.md`).
- Permissions unchanged: `sandboxed-ui`, no capabilities, no network, no `eval`.
