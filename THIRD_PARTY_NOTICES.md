# Third-party software in 3D Modeler Precise

3D Modeler Precise's own code is MIT-licensed (see `LICENSE`). It ships the following third-party files **unchanged**, with TWO exceptions: the glue file of the OpenCascade module, `editor/vendor/occt/replicad_single.js`, is changed at two places, and the OpenCascade module is split into two WebAssembly modules (see "OpenCascade (LGPL-2.1): what applies" below). No file is minified or compressed by this project. The files of manifold-3d and three.js are byte for byte the npm files as below; the files of the precise kernel (replicad, OpenCascade) are listed with their SHA-256 in `docs/VENDORED.md`, and `editor/vendor/occt/replicad_single.parts.json` names the length and SHA-256 of each of the two WebAssembly modules and the SHA-256 of the npm module they are made from. `dev/vendor.json` records, for each file, the npm
package, its path inside the package and its SHA-256, plus the package tarball's integrity (sha512); `docs/VENDORED.md` lists every file with origin, version, size and SHA-256. `npm ci && npm run build` rebuilds the files from the locked npm packages (`package-lock.json`), `npm run verify-build` and `node dev/vendor.mjs --check` verify them (unit tests run both); `node dev/vendor.mjs --update` downloads each package with `npm pack`, verifies the integrity and rebuilds the files.

| Component | Package | License | Files |
| --- | --- | --- | --- |
| **manifold-3d** (geometry kernel: Boolean operations, extrusion, offsets; Emscripten build of the Manifold C++ library) | `manifold-3d@3.5.5` | Apache-2.0 | `editor/vendor/manifold.js`, `editor/vendor/manifold.wasm`, `editor/vendor/LICENSE.manifold-apache-2.0.txt` |
| three.js (preview) | `three@0.187.0` | MIT, Copyright © 2010-2026 three.js authors | `editor/vendor/three.module.js`, `editor/vendor/three.core.js`, `editor/vendor/addons/controls/OrbitControls.js`, `editor/vendor/LICENSE.three.txt` |
| **replicad** (precise kernel: fillet, chamfer, shell, STEP; loaded only when a recipe needs it) | `replicad@1.2.1` | MIT, Copyright 2023 QuaroTech Sàrl | `editor/vendor/replicad/replicad.js` (bundles flatbush, ISC, and opentype.js, MIT: `licenses/third-party/`), `editor/vendor/replicad/casting-BnJHCnOw.js`, `editor/vendor/replicad/LICENSE.replicad-MIT.txt` |
| **OpenCascade build for replicad** (Open CASCADE Technology 8.0.1 as WebAssembly) | `replicad-opencascadejs@1.2.1` | **LGPL-2.1-only** with the Open CASCADE exception 1.0 | `editor/vendor/occt/replicad_single.<n>.wasm` (npm file `dist/replicad_single.wasm`, split into two WebAssembly modules by `tools/split-kernel.mjs`, see below), `editor/vendor/occt/replicad_single.js` (**modified**, see below), `licenses/` |
| Shared writers and helpers (STL, 3MF, GLB, OBJ, PLY, mesh check, confirm dialog) | copies of the shared helper code of the 3D Model Viewer and STEP Viewer 3D plugins (the checksums are recorded in `editor/shared/SHARED.sha256`; a test fails if a file is edited here) | MIT (this project's own code) | `editor/shared/*.js`, `editor/shared/shell.css` |

The WebAssembly module of manifold-3d also contains **Clipper2** (polygon clipping, used for the 2D profiles; the C++ symbols `Clipper2Lib` are visible in the binary; upstream licenses it under the Boost Software License 1.0, which asks for no notice when the code is shipped only as machine-executable object code; its version is not recorded in the binary and was not determined), the Manifold library and the Emscripten runtime (MIT/NCSA, musl libc MIT, libc++ Apache-2.0 with LLVM exception);
these parts are normally contained in such a build, they are not itemised in the binary and were not verified there.

## OpenCascade (LGPL-2.1): what applies

**Open CASCADE Technology** inside `replicad_single.wasm` is licensed under the GNU LGPL 2.1 with the Open CASCADE exception 1.0. Notice the exception asks for:
**this software makes use of or is based on facilities provided by the Open CASCADE Technology software.** The plugin's own code (MIT) uses the library
only through replicad's public API, in a separate worker (`editor/worker-precise.js`), and the library is a replaceable file. Exact upstream versions and commits,
the build recipe, what was changed and the instructions to replace the library are in `licenses/source/SOURCES.md`; the offer of source is
`licenses/source/SOURCE-OFFER.md`. Full texts: `licenses/LICENSE-LGPL-2.1.txt`, `licenses/OCCT-LGPL-EXCEPTION-1.0.txt`.

**What was changed:** `editor/vendor/occt/replicad_single.js` is the Emscripten glue of `replicad-opencascadejs@1.2.1` with two changes made by `dev/patch-occt.mjs`:
embind's two `new Function(...)` calls are replaced by equivalent closures (Orca's frames forbid `unsafe-eval`). The unmodified glue is kept in `licenses/original/`.
The WebAssembly module is split by `tools/split-kernel.mjs` (MIT, in this plugin) into two complete WebAssembly modules: the main module keeps every function and forwards the moved ones through a table, the second module holds the moved function bodies byte for byte and imports the rest from the main module; no instruction is changed (`replicad_single.1.wasm` and `replicad_single.2.wasm`, both named with their SHA-256 and the SHA-256 of the npm file in `replicad_single.parts.json`; Orca serves a WebAssembly file of at most 16 MiB to a frame). The two modules remain LGPL-2.1 (the banner of the changed glue still says "only gzip-compressed": the full tree shipped the same module
packed; its unpacked SHA-256 is the npm file's). The changed glue remains LGPL-2.1.

**Corresponding source:** the archive `replicad-opencascadejs-1.2.1-corresponding-source.tar.gz` (SHA-256 `aa69ef932dc4c1546bd983aaa5e009c53c25020ee01ed3ee1656698d6daee7c2`)
with the three source trees at their exact commits, meant to be attached to every release; `sh dev/fetch-source.sh <folder>` fetches the same trees.

**Inside the WebAssembly module** the binary shows Open CASCADE code, and normally the Emscripten runtime (MIT/NCSA); this was not itemised further.

## three.js (MIT)

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## manifold-3d (Apache-2.0)

The full license text is in `editor/vendor/LICENSE.manifold-apache-2.0.txt`. Manifold is Copyright The Manifold Authors; the project is
https://github.com/elalish/manifold. No NOTICE file is distributed in the npm package.
