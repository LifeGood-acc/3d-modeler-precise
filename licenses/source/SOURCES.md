# Corresponding source and the right to replace the precise kernel (LGPL-2.1)

The "precise kernel" of 3D Modeler is made of these separate parts. Each is a plain file in this plugin folder; the plugin's own code only calls the
library through its public JavaScript API (`editor/src/kernel-occt.js`, `editor/worker-precise.js`).

| Part | Where it is here | License | Source |
| --- | --- | --- | --- |
| **OpenCascade build for replicad** (the WebAssembly module with Open CASCADE Technology 8.0.1 inside; the Emscripten glue) | `editor/vendor/occt/replicad_single.<n>.wasm` with `replicad_single.parts.json` (the npm file `dist/replicad_single.wasm`, SHA-256 `a9335919fa64bfeaee3e241d3139ad134022682429c6688e20d8ca12093d33d9`, split by `tools/split-kernel.mjs` (MIT, in this plugin) into two complete WebAssembly modules: the main module keeps every function and forwards the moved ones through a table, the second module holds the moved function bodies byte for byte and imports the rest from the main module; no instruction is changed; **modified** in this form only, see below), `editor/vendor/occt/replicad_single.js` (the glue, **modified**, see below); the unmodified glue is `licenses/original/replicad_single-1.2.1.js` | **LGPL-2.1-only** with the Open CASCADE exception 1.0 (`licenses/LICENSE-LGPL-2.1.txt`, `licenses/OCCT-LGPL-EXCEPTION-1.0.txt`) | npm package `replicad-opencascadejs@1.2.1` (sgenoud/replicad, `packages/replicad-opencascadejs`, git commit `5e4ad9bb5a35bb9ae0571e91c25fa1897ba0570c`); build configuration: `licenses/source/replicad-opencascadejs-build/` (the three files of `build-source/` at that commit) |
| **OpenCascade.js** (the build system that produced the module: Docker image `ghcr.io/taucad/opencascade.js:3.1.0-single-threaded`) | not shipped | LGPL-2.1 | https://github.com/taucad/opencascade.js, tag `v3.1.0`, commit `341fa789f49ce73db76a0209d89ae518cc64a52d` |
| **Open CASCADE Technology** (the B-rep kernel compiled into the module) | inside the module | LGPL-2.1 with the Open CASCADE exception 1.0 | https://github.com/Open-Cascade-SAS/OCCT, version V8_0_1, commit `b8f597c677811d1f9f4d8a97f5ae2825c0353a42` (the revision `DEPS.json` of OpenCascade.js v3.1.0 pins) |
| Emscripten runtime inside the module | inside the module | MIT / NCSA | Emscripten 6.0.5 (the version `DEPS.json` pins for that build image), https://github.com/emscripten-core/emscripten |
| **replicad** (JavaScript library on top; MIT) | `editor/vendor/replicad/` (unchanged) | MIT | npm `replicad@1.2.1`, https://github.com/sgenoud/replicad |

Notice the Open CASCADE exception asks for: *this software makes use of or is based on facilities provided by the Open CASCADE Technology software.*

## What was changed (LGPL-2.1 §2a, §2b)

Two things were changed, each by a script in this plugin.

**The glue:** the Emscripten glue `replicad_single.js` was changed at two places by the script `dev/patch-occt.mjs`: embind's two
uses of the `Function` constructor (the invoker of every bound C++ function, and the emval method caller) are replaced by closures that do what the
generated functions did, so that no string is ever evaluated (Orca's plugin frames forbid `unsafe-eval`). A banner at the top of the changed file says so.
`node dev/patch-occt.mjs --check` and the unit test "the glue has no Function constructor" verify the shipped glue is exactly the patch applied to the
original. The changed file stays LGPL-2.1.

**The form of the module (since 0.15.2):** Orca serves a WebAssembly file of at most 16 MiB to a plugin frame, and the plugin catalog takes a `.wasm` file
only if it is WebAssembly. The npm module has 22,942,327 bytes, so `node tools/split-kernel.mjs <replicad_single.wasm>` makes two modules of at most 15 MiB
from it: `replicad_single.1.wasm` (main) keeps every function index, type, import, data segment, table and export of the npm module; the bodies of the largest
functions it can move are replaced by a short stub that calls the same function through an added table, and the main module also exports its functions,
tables, memory, globals and tag. `replicad_single.2.wasm` (moved) imports all of these from the main module and holds the moved bodies, copied byte for byte,
and fills the added table. No instruction of OpenCascade is changed, and the tool gives the same two files every time for the same input. The worker starts
the moved module right after the main one, before the glue runs (`editor/src/kernel-parts.js`). `replicad_single.parts.json` names the SHA-256 of the npm
module and of each of the two files. The two modules stay LGPL-2.1; the tool is MIT. Corresponding source of the shipped modules = the corresponding source
of the npm module (below) plus `tools/split-kernel.mjs`.

## Offer of source (LGPL-2.1 §6)

The offer is written in `licenses/source/SOURCE-OFFER.md`. The complete corresponding source (the three source trees below at their exact commits, with a
`SOURCES.txt` that names them) is the archive `replicad-opencascadejs-1.2.1-corresponding-source.tar.gz`, meant to be attached to every release of this plugin,
SHA-256 `aa69ef932dc4c1546bd983aaa5e009c53c25020ee01ed3ee1656698d6daee7c2` (69,895,930 bytes). The archive was made for the 3D Modeler; its `SOURCES.txt` names the module
by the file name `replicad_single.wasm.gz` of that time, which is the same module as `replicad_single.wasm` here (unpacked, SHA-256 above).

- The build configuration and the original glue are in this folder (`licenses/source/replicad-opencascadejs-build/`, `licenses/original/`), so is the script that makes the one change (`dev/patch-occt.mjs`).
- `sh dev/fetch-source.sh <folder>` fetches the three source trees at the commits above and checks each commit and each **tree checksum** (the git tree hash covers every file name and content):

| Source | Commit | Tree checksum |
| --- | --- | --- |
| replicad (build configuration) | `5e4ad9bb5a35bb9ae0571e91c25fa1897ba0570c` | `ea6a672bafc68ea6ff7ebb6d4ed8741af766b00a` |
| OpenCascade.js v3.1.0 | `341fa789f49ce73db76a0209d89ae518cc64a52d` | `79a82b7b02c4cd5d95affa03e116b052f8039f37` |
| Open CASCADE Technology V8_0_1 | `b8f597c677811d1f9f4d8a97f5ae2825c0353a42` | `76543d44e49c73bfffa2d141089e6c5add106f9a` |

- Build image (to rebuild the module): `ghcr.io/taucad/opencascade.js:3.1.0-single-threaded`, image index digest `sha256:d7bf97ada840afb0f0e0f6bba04b1b55dd0d276e1679a3e40c1431a2cf44900b` (read from the registry on 2026-11-22). `ytt` appears in the v3.1.0 tree only in the documentation of the toolchain migration; no version of it is pinned there, so none is named here.

## How to replace the library with your own build (LGPL-2.1 §6, "work that uses the Library")

The module and its glue are separate files that the page loads by name (`editor/worker-precise.js`: the module's parts listed in
`./vendor/occt/replicad_single.parts.json`, and `./vendor/occt/replicad_single.js`). The module is shipped as two WebAssembly modules of at most 15 MiB (see "The form of the
module" above); the page checks the SHA-256 of each file named in the list. To run another build:

1. Build a replicad-compatible OpenCascade module from your modified source: install `ytt` and Docker, generate the build configuration with
   `ytt -f licenses/source/replicad-opencascadejs-build/ --output-files build-config` and run the OpenCascade.js build image as the `buildSingle` script of
   `replicad-opencascadejs` does (`docker run ... ghcr.io/taucad/opencascade.js:3.1.0-single-threaded link custom_build_single.yml`).
2. Remove the use of the `Function` constructor from your glue (apply what `dev/patch-occt.mjs` does; if your glue is laid out differently the script stops with
   "the expected start ... is not in the original file", and its two replacement snippets show what the closures must do).
3. Copy this plugin folder, overwrite `editor/vendor/occt/replicad_single.js` in the copy with your glue and run
   `node tools/split-kernel.mjs <your replicad_single.wasm>` in the copy: it writes your module as two WebAssembly modules `replicad_single.<n>.wasm` and
   `replicad_single.parts.json` (a module of at most 15 MiB stays one file; no compression, nothing else changed).
4. Load the copy with `orca plugin dev load <folder>` (an installed plugin refuses files that no longer match its recorded hash, so a change goes through a
   folder copy). The checksum tests (`orca plugin test`) will then report the changed files; update `dev/vendor.json` and `licenses/original/`.
