# 3D Modeler Precise 0.15.0

The first release of the precise edition of 3D Modeler, a separate plugin (`3d-modeler-precise`) next to the small edition.

## What is new

- **Fillet, chamfer and shell on any shape**, with exact circles, through OpenCascade 8.0.1 and replicad 1.2.1. The kernel loads only when a recipe needs it; everything else stays on the fast mesh kernel.
- **STEP export** of the built part.
- **Chamfer or fillet before a shell works:** a chamfer or fillet smaller than the wall can now come before the shell. If OpenCascade still cannot hollow a shape, the message says to put the shell first and the chamfer or fillet after it.
- **Clearance hole for screw**, English texts and the privacy check, as in the small edition 0.14.0.
- New starter template: **Rounded box**.
- The OpenCascade module ships as raw WebAssembly in two parts of at most 15 MiB, checked by SHA-256 when it loads (the catalog takes no `.gz` file, and Orca serves at most 16 MiB per WebAssembly file).

## Licenses

The plugin's own code is MIT. The OpenCascade module and its glue are LGPL-2.1-only with the Open CASCADE exception 1.0; they are two replaceable files (`licenses/source/SOURCES.md`). The corresponding source is attached to this release as `replicad-opencascadejs-1.2.1-corresponding-source.tar.gz` (SHA-256 `aa69ef932dc4c1546bd983aaa5e009c53c25020ee01ed3ee1656698d6daee7c2`); the written offer is `licenses/source/SOURCE-OFFER.md`.

## Permissions

`sandboxed-ui`, no capabilities, no network, no `eval`.
