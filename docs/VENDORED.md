# Vendored third-party files

Every file below `editor/vendor/` is a third-party file that this project does **not** write. Each one is a copy of a file in a pinned npm package, except where a note says otherwise. This page lists, for every such file, where it comes from, its version, its license, its size and its SHA-256, and how to verify and rebuild it. Sizes and SHA-256 values were measured on the files of this folder (version 0.15.2) and agree with `dev/vendor.json`; `node dev/gen-vendored.mjs --check` (run by a unit test) fails when this page and the files drift apart.

## Verify and rebuild

```sh
npm ci                         # installs the exact packages locked in package-lock.json (integrity hashes)
npm run build                  # copies the files out of node_modules into editor/vendor
npm run verify-build           # compares what the locked packages give with the files in the folder (exit 1 on any difference)
node dev/vendor.mjs --check    # offline: the SHA-256 of every vendored file against dev/vendor.json
node dev/vendor.mjs --update   # fetches each package with `npm pack`, checks its integrity and rewrites the files
```

`dev/vendor.json` is the machine-readable source of this page (package, version, tarball integrity, file path inside the package, SHA-256). `THIRD_PARTY_NOTICES.md` has the license notices and `LICENSES.md` the one-page list. Anything that is not listed here is the project's own code (MIT, see `LICENSE`), including `editor/shared/`. No file listed here is minified, compressed or edited by this project: each one is byte for byte the file of the npm package (the small edition has no patched file and no file that is not from an npm package).

`npm ci` also installs the packages that `manifold-3d` needs for its own tools (for example `sharp` and `@gltf-transform/*`); they are only used when somebody runs those tools and **none of their files is part of this plugin** (see `package-lock.json`).

## three 0.187.0 (MIT)

- npm: https://www.npmjs.com/package/three/v/0.187.0
- source: https://github.com/mrdoob/three.js/tree/r187
- tarball integrity: `sha512-Qiu7R+Cmh8CstZsY1uJOSWnVlfo7ZtNLV7mF8Jltk3LB3AtDu9cRZlcnRKkAk8Y4z6KKw35z7Y7Urd7jWY8etA==` (equals the entry in `package-lock.json`)

| File in this repository | Path in the package | Size | License | SHA-256 |
| --- | --- | ---: | --- | --- |
| `editor/vendor/three.module.js` | `build/three.module.js` | 658,900 B | MIT (three 0.187.0) | `104f56145899722094556490d787aae0617cc2fc3382f31df02d724ea1aee341` |
| `editor/vendor/three.core.js` | `build/three.core.js` | 1,474,799 B | MIT (three 0.187.0) | `613e370f76638fdef83926642bf256dc9615684922de1ce1f63a8583e5d78578` |
| `editor/vendor/LICENSE.three.txt` | `LICENSE` | 1,081 B | license text | `8b378ebe60e2fe500158cb0ac71cb5e8b7d92953c2abcc63a0eb90499653b5bc` |
| `editor/vendor/addons/controls/OrbitControls.js` | `examples/jsm/controls/OrbitControls.js` | 40,918 B | MIT (three 0.187.0) | `e7fca2fe9e7670a828af9b28084669a5909445b7f36f1f26cee9bf8f2961c32c` |

Subtotal of this package: 2,175,698 B.

## manifold-3d 3.5.5 (Apache-2.0)

- npm: https://www.npmjs.com/package/manifold-3d/v/3.5.5
- source: https://github.com/elalish/manifold
- tarball integrity: `sha512-IinnMlac/DNvde+nJTqxmqeyAA9fmFVZ9Vupqgl5juXLbh0lw5KNaPIh8BEwWIORu240D5YvH0FGw9f10uW7Yg==` (equals the entry in `package-lock.json`)

| File in this repository | Path in the package | Size | License | SHA-256 |
| --- | --- | ---: | --- | --- |
| `editor/vendor/manifold.js` | `manifold.js` | 82,371 B | Apache-2.0 (manifold-3d 3.5.5) | `ca3c8a88df63bb3083013d1eb7f700bf23216594f6e98a2566e34f55d7341ce8` |
| `editor/vendor/manifold.wasm` | `manifold.wasm` | 542,744 B | Apache-2.0 (manifold-3d 3.5.5) | `b172438703ef72dea983481a9a0328d43a9f09e224f6ab093e7bbc99f4372314` |
| `editor/vendor/LICENSE.manifold-apache-2.0.txt` | `LICENSE` | 11,357 B | license text | `c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4` |

Subtotal of this package: 636,472 B.

Total of all files listed on this page: 2,812,170 B.

## Precise kernel (3D Modeler Precise)

Measured by `dev/make-precise.mjs` on the made folder. replicad 1.2.1 (MIT) and replicad-opencascadejs 1.2.1 (LGPL-2.1-only with the Open CASCADE exception 1.0, Open CASCADE Technology 8.0.1), taken from the full tree 0.13.0 (28d50de) and checked by SHA-256 when this folder was made. The two WebAssembly modules `editor/vendor/occt/replicad_single.<n>.wasm` (listed in `editor/vendor/occt/replicad_single.parts.json`) are made by `tools/split-kernel.mjs` (MIT) from the npm file `dist/replicad_single.wasm` (22,942,327 B, SHA-256 `a9335919fa64bfeaee3e241d3139ad134022682429c6688e20d8ca12093d33d9`, also named in that list): the main module keeps every function and forwards the moved ones through a table, the second module holds the moved function bodies byte for byte and imports the rest from the main module. No instruction of OpenCascade is changed; `node tools/split-kernel.mjs <file>` makes the same two modules again from the npm file or from a build of your own. Each module is complete, valid WebAssembly of at most 15 MiB: the catalog takes raw .wasm only as WebAssembly, and Orca serves a .wasm file of at most 16 MiB to a frame. `editor/vendor/occt/replicad_single.js` is its glue changed by `dev/patch-occt.mjs` (original in `licenses/original/`). Corresponding source: `licenses/source/SOURCES.md`.

| File | Size | SHA-256 |
| --- | ---: | --- |
| `editor/vendor/occt/replicad_single.1.wasm` | 14,948,685 B | `ef41ddb12ab973fe3b1a50c413971f2f2fd9ef1c8933f018d442590be819fb06` |
| `editor/vendor/occt/replicad_single.2.wasm` | 8,554,730 B | `f8f21a4646322a06ef396ad16b452708769f708ce92c9832b8d0a37a101ef1ec` |
| `editor/vendor/occt/replicad_single.js` | 60,366 B | `53e98f4646966eb6dcef330d73079f858d4fc62eb9771a58da6f9ee9e468f6a4` |
| `editor/vendor/occt/replicad_single.parts.json` | 538 B | `055b307ff7a86c44a0a4701174d7df2eb0dce90c870df5fd349c2450189a91bc` |
| `editor/vendor/replicad/LICENSE.replicad-MIT.txt` | 1,063 B | `7a3c098c1cf5d8de05efa0b930e7c8398c221da2a59032b617057fb7f122cf70` |
| `editor/vendor/replicad/casting-BnJHCnOw.js` | 41,543 B | `4d43e542b6b7022077468ac8fd960bb9ce3591e4b829c1d0fe30f5e8b2005e2a` |
| `editor/vendor/replicad/replicad.js` | 708,324 B | `ffedeeac651bd5ecb1e519a9906174e5d291d6f08f3a4384452716bf7b10e545` |
| `licenses/LICENSE-LGPL-2.1.txt` | 26,526 B | `20c17d8b8c48a600800dfd14f95d5cb9ff47066a9641ddeab48dc54aec96e331` |
| `licenses/OCCT-LGPL-EXCEPTION-1.0.txt` | 947 B | `121ba3ff45b104d133fd1bd5072e1b821c20dbcf217c560f437b9e341b11e61d` |
| `licenses/original/replicad_single-1.2.1.js` | 60,483 B | `465b68c209b416396857fad30a6e33e7f5407907373cfe240c194af6d80c4a1d` |
| `licenses/source/SOURCE-OFFER.md` | 2,178 B | `5275b9cf9bef1749d33f1e18693854c55d8e95815fe3bd74f0d1b6e703c1c40e` |
| `licenses/source/SOURCES.md` | 8,501 B | `1fc69a026320311e03a9367524260706d8ef1617985ab832a1605812cecd62bf` |
| `licenses/source/replicad-opencascadejs-build/custom_build_multi.yml` | 476 B | `bfd9d9ef45b56514b00a3f4c82d927629cd50ad4155697b86217c586b22651e9` |
| `licenses/source/replicad-opencascadejs-build/custom_build_single.yml` | 368 B | `7eb203c951bafefa7942e1d12bb020c743220e642ca3e93d0da47c658c1eb644` |
| `licenses/source/replicad-opencascadejs-build/defaults.yml` | 9,293 B | `fd352fea684a4ae8b9f95c6c56ba1c0334b9a03b6343f73e8db646c4ae10cc35` |
| `licenses/third-party/LICENSE.flatbush-ISC.txt` | 750 B | `08a9d45b1300baf1925a966bcbec26cf9bd4137883d96b79089cba2c72d872bc` |
| `licenses/third-party/LICENSE.opentype.js-MIT.txt` | 1,085 B | `a5b87c9bc191e7f9c06b07bd7cbbed3ed846dfdb50e859484b2c245aa1ab2e61` |

Total of this section: 24,425,856 B in 17 files.
