# 3D Modeler Precise 0.15.3

A small release: a new cover image for the plugin catalog, and clear names so that it can be installed together with 3D Modeler, 3D Model Viewer and STEP Viewer 3D.

## What is new

- **New cover image:** the catalog cover shows the plugin's name, icon and a one-line description above a screenshot of a soap dish with rounded corners, a hollow shell and a chamfered rim, made with the precise kernel.
- The README describes the new cover image.
- Developer tools only: `dev/make-cover.mjs` and `dev/cover-scene.mjs` make the cover again from the plugin's own files (`docs/COVER.md`); `dev/make-shots.mjs` runs them at its end and no longer writes the old unframed cover.
- **Install it together with 3D Modeler:** the description and the README no longer say "install only one"; this edition is recommended for fillets, chamfers, shells and STEP. With both installed Orca opens a `.3dparam` file in 3D Modeler first (Orca orders two default editors by plugin id, which a plugin cannot change); choose **3D Modeler Precise** in the view toggle above the file. The editor and the panel of this edition are unchanged; its templates are now called "3D Modeler Precise: …" (the small edition's are "3D Modeler (small): …"), so every template in the + menu is unique when both are installed.
- A new test (`test/names.test.mjs`) checks that no template, editor or panel title repeats one of 3D Modeler, 3D Model Viewer or STEP Viewer 3D.

## Permissions

`sandboxed-ui`, no capabilities, no network, no `eval`.
