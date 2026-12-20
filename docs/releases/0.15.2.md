# 3D Modeler Precise 0.15.2

A fix release of the precise edition (`3d-modeler-precise`) so that the plugin catalog accepts it.

## What is fixed

- **Every shipped `.wasm` file is WebAssembly:** 0.15.1 cut the OpenCascade module into two pieces, and the second piece had no WebAssembly header, so the catalog refused it as an unknown binary file. 0.15.2 ships the module as two complete WebAssembly modules of at most 15 MiB, `editor/vendor/occt/replicad_single.1.wasm` and `replicad_single.2.wasm`. Orca serves a WebAssembly file of at most 16 MiB to a plugin frame, and the module has 22,942,327 bytes, so it still needs two files.
- **How the two modules are made:** `tools/split-kernel.mjs` takes the unchanged npm module `replicad_single.wasm` and moves the bodies of its largest functions, byte for byte, into the second module. The main module keeps every function and calls the moved ones through a table; the second module imports everything else from the main module. No instruction of OpenCascade is changed, and the same input always gives the same two files.
- **Loading:** the worker checks the SHA-256 of both files and starts the second module right after the main one, before any OpenCascade code runs.

Recipes, fillet, chamfer, shell and STEP export work as in 0.15.1.

## Licenses

The plugin's own code is MIT. The OpenCascade module and its glue are LGPL-2.1-only with the Open CASCADE exception 1.0. The two module files are a changed form of the npm module (`licenses/source/SOURCES.md`, "The form of the module"); `node tools/split-kernel.mjs <replicad_single.wasm>` makes them again from the npm module or from a build of your own. The corresponding source is the same archive as for 0.15.0, `replicad-opencascadejs-1.2.1-corresponding-source.tar.gz` (SHA-256 `aa69ef932dc4c1546bd983aaa5e009c53c25020ee01ed3ee1656698d6daee7c2`), together with `tools/split-kernel.mjs` in this plugin; the written offer is `licenses/source/SOURCE-OFFER.md`.

## Permissions

`sandboxed-ui`, no capabilities, no network, no `eval`.
