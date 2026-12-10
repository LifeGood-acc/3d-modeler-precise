# Licenses (3D Modeler Precise)

One page. The full texts, the origin and the checksums are in `THIRD_PARTY_NOTICES.md`, `docs/VENDORED.md`, `licenses/` and `editor/vendor/`.

The plugin's own code is **MIT** (`LICENSE`). This edition also ships the precise kernel: **OpenCascade** (Open CASCADE Technology 8.0.1, **LGPL-2.1-only with the Open CASCADE exception 1.0**) through **replicad** (MIT). The manifest therefore says `MIT AND LGPL-2.1-only`: MIT for the plugin, LGPL-2.1 for the OpenCascade files only.

| Component | Version | License | Where in the plugin | Replaceable? |
| --- | --- | --- | --- | --- |
| 3D Modeler Precise (own code) | see `orca-plugin.json` | MIT (`LICENSE`) | `editor/` (outside `editor/vendor/`), `tools/`, `docs/`, `test/`, `dev/` | – |
| **OpenCascade** (Open CASCADE Technology 8.0.1 as WebAssembly: fillet, chamfer, shell, STEP; loaded only when a recipe needs it) | 8.0.1 (npm `replicad-opencascadejs@1.2.1`) | **LGPL-2.1-only** with the Open CASCADE exception 1.0 | `editor/vendor/occt/replicad_single.<n>.wasm` (module, split into two WebAssembly modules by `tools/split-kernel.mjs`, no instruction changed) and `editor/vendor/occt/replicad_single.js` (glue, **changed**, see below) | **yes, two files; instructions in `licenses/source/SOURCES.md`** |
| **replicad** (layer on top of OpenCascade) | 1.2.1 | MIT | `editor/vendor/replicad/` | yes |
| flatbush, opentype.js (bundled inside `replicad.js`) | as bundled by replicad 1.2.1 | ISC, MIT (`licenses/third-party/`) | inside `editor/vendor/replicad/replicad.js` | with replicad |
| **manifold-3d** (mesh kernel: Boolean operations, extrusion) | 3.5.5 | **Apache-2.0** | `editor/vendor/manifold.js`, `manifold.wasm` | yes, two files |
| three.js (the view) | 0.187.0 | MIT | `editor/vendor/three.*.js`, `editor/vendor/addons/` | yes |
| Shared helper code of the 3D Model Viewer and STEP Viewer 3D plugins (copies) | see `editor/shared/SHARED.sha256` | MIT (this project's own code) | `editor/shared/` | – |
| Clipper2 (compiled into `manifold.wasm`; version not recorded) | not determined | Boost Software License 1.0 (as upstream states; the text is not shipped, the license asks for no notice in machine-executable object code) | inside the WebAssembly module of manifold-3d | with the module |
| Emscripten runtime and C/C++ libraries (inside both WebAssembly modules) | not recorded | MIT / NCSA, Apache-2.0 with LLVM exception, as such builds normally contain; not itemised in the binaries | inside the modules | with the module |

## OpenCascade: the LGPL part

- The plugin's MIT code calls OpenCascade only through replicad's public JavaScript API, in its own worker (`editor/worker-precise.js`). The module is **replaceable**: `editor/vendor/occt/replicad_single.wasm` (shipped as two WebAssembly modules `replicad_single.<n>.wasm` with `replicad_single.parts.json`; `tools/split-kernel.mjs` makes them from your own build) together with `replicad_single.js`. How to put your own build in its place: `licenses/source/SOURCES.md`.
- **Changed:** only the glue `replicad_single.js`, at two places, by `dev/patch-occt.mjs` (embind's `new Function(...)` replaced by closures; Orca's frames forbid `unsafe-eval`). The original is in `licenses/original/`. The module is not changed.
- **Source:** the archive `replicad-opencascadejs-1.2.1-corresponding-source.tar.gz` (SHA-256 `aa69ef932dc4c1546bd983aaa5e009c53c25020ee01ed3ee1656698d6daee7c2`) is meant to be attached to every release; the written offer is `licenses/source/SOURCE-OFFER.md`; `sh dev/fetch-source.sh <folder>` fetches the same trees at fixed commits.
- Notice the Open CASCADE exception asks for: *this software makes use of or is based on facilities provided by the Open CASCADE Technology software.* The interface shows it under More → Licenses and sources.

## Duties when the plugin is passed on (checklist)

1. `LICENSE` (MIT), `licenses/LICENSE-LGPL-2.1.txt`, `licenses/OCCT-LGPL-EXCEPTION-1.0.txt`, `licenses/third-party/` and the license files in `editor/vendor/` go with every copy.
2. The source archive (or the written offer, valid for three years) goes with every copy that contains the OpenCascade module.
3. The module and its glue stay separate, replaceable files; the change of the glue stays marked and reproducible (`node dev/patch-occt.mjs --check`).
4. No e-mail address and no personal name in public files.

## Open, not proven

- What else the Emscripten runs linked into the two WebAssembly modules: not itemised in the binaries and not checked there. The version of the compiled-in Clipper2 is not recorded.
- Whether the Boost Software License text must be added for Clipper2: read, not legally checked.
- This is not legal advice; the duties come from the license texts.
