# Offer of source (LGPL-2.1 §6)

Contact for the offer: `https://github.com/LifeGood-acc/3d-modeler/issues`

This is the offer of source for the LGPL-2.1 parts of 3D Modeler Precise: the OpenCascade module `editor/vendor/occt/replicad_single.wasm` (shipped as two WebAssembly modules `replicad_single.<n>.wasm`, made by `tools/split-kernel.mjs`) and its glue
`editor/vendor/occt/replicad_single.js` (Open CASCADE Technology 8.0.1 through `replicad-opencascadejs` 1.2.1, LGPL-2.1 with the Open CASCADE exception 1.0).
No e-mail address is given on purpose: the contact is the issue list of the public repository named above.

1. **With the plugin:** the build configuration of the module (`licenses/source/replicad-opencascadejs-build/`), the unmodified glue (`licenses/original/`), the
   scripts that make the two changes (`dev/patch-occt.mjs` for the glue, `tools/split-kernel.mjs` for the form of the module; the latter also puts a module of your own in place), the license texts (`licenses/`) and `dev/fetch-source.sh`.
2. **Next to every release:** the archive `replicad-opencascadejs-1.2.1-corresponding-source.tar.gz` (SHA-256
   `aa69ef932dc4c1546bd983aaa5e009c53c25020ee01ed3ee1656698d6daee7c2`) holds the three source trees at their exact commits (Open CASCADE Technology V8_0_1
   `b8f597c677811d1f9f4d8a97f5ae2825c0353a42`, OpenCascade.js v3.1.0 `341fa789f49ce73db76a0209d89ae518cc64a52d`, replicad `5e4ad9bb5a35bb9ae0571e91c25fa1897ba0570c`);
   `licenses/source/SOURCES.md` lists the tree checksums. `sh dev/fetch-source.sh <folder>` fetches the same trees from their public addresses and checks them
   (about 430 MB).
3. **On request:** if the archive or a source is no longer available, open an issue at the address above. For at least three years from the day you received this
   plugin, you get, on request and for no more than the cost of the physical act of providing it, a complete machine-readable copy of the corresponding source.

Note: a request by public issue needs a GitHub account and is visible to everyone. The offer stays valid for three years even if the repository is renamed;
copies given out earlier keep the address they were given with.
