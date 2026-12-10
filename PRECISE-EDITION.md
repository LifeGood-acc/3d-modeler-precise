# 3D Modeler Precise 0.15.2

Made by `dev/make-precise.mjs` from the small edition (8e7b401) and the precise kernel of the full tree 0.13.0 (28d50de).
Second plugin id `3d-modeler-precise`: fillet, chamfer, shell and STEP export through OpenCascade (LGPL-2.1 with the Open CASCADE exception 1.0), loaded only when needed. The mesh kernel stays the fast way for everything else.

The OpenCascade module is raw WebAssembly, two complete modules of at most 15 MiB (editor/vendor/occt/replicad_single.<n>.wasm with replicad_single.parts.json, made by tools/split-kernel.mjs from the npm module): the catalog takes no .gz file and Orca serves a WebAssembly file of at most 16 MiB to a frame. Licenses: LICENSES.md, THIRD_PARTY_NOTICES.md, docs/VENDORED.md, licenses/. The corresponding source archive belongs to the release (see licenses/source/SOURCE-OFFER.md). The small edition stays the one without any LGPL part.
