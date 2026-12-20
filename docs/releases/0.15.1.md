# 3D Modeler Precise 0.15.1

A small release of the precise edition (`3d-modeler-precise`): it is now easy to tell apart from the small edition, 3D Modeler.

## What is new

- **Own icon:** the same logo with an amber **P** badge in the top right corner.
- **Own name in Orca:** the editor (also in the editor switch of a tab) and the panel in the right sidebar are called **3D Modeler Precise**.
- **Install only one of the two plugins:** 3D Modeler Precise and 3D Modeler (https://github.com/LifeGood-acc/3d-modeler) both open `.3dparam` files. With both installed, Orca offers two editors for the same file.
- **Shorter catalog description.**

The precise kernel and the recipes are unchanged from 0.15.0.

## Licenses

The plugin's own code is MIT. The OpenCascade module and its glue are LGPL-2.1-only with the Open CASCADE exception 1.0; they are two replaceable files (`licenses/source/SOURCES.md`). The corresponding source is the same as for 0.15.0, `replicad-opencascadejs-1.2.1-corresponding-source.tar.gz` (SHA-256 `aa69ef932dc4c1546bd983aaa5e009c53c25020ee01ed3ee1656698d6daee7c2`); the written offer is `licenses/source/SOURCE-OFFER.md`.

## Permissions

`sandboxed-ui`, no capabilities, no network, no `eval`.
