# 3D Modeler Precise 0.16.0

Progress and a Cancel button for long calculations, a lower and measured limit for instances in the precise kernel, labelled examples, and the shared page code brought up to date.

## What is new

- **Lower limit for the precise kernel:** a recipe that the precise kernel builds may place at most 400 repeated tools (the copies of patterns and mirrors count, a tool placed once does not), not 2000 instances. Measured with the flange example in this kernel (timings vary with the load of the Mac): 500 instances took 20.4 s and 600 took 34.1 s; 2000 did not finish in 300 s and needed 2.98 GB. Over the limit the editor and the command line say so and name the mesh kernel (3D Modeler), which keeps its limit of 2000 instances; a recipe with a fillet, chamfer or shell needs this kernel and gets the same message.
- **Progress and Cancel:** a long calculation in the precise kernel shows which step it is on after two seconds, with a **Cancel** button (English and German). Cancelling ends the calculation, keeps the last good view and says so in the banner and the status chip. A STEP export or a thin-wall check is not cancelled by it.
- **Labelled examples:** every parameter of the six examples has an English and a German label. A new test keeps it that way.
- **Shared code brought up to date:** the drop area of the shared page shell centres safely (it was cut off at the top when there was little room), and the parts list keeps its height. A copy of a binary format (GLB, STL, 3MF, PLY) is now judged against Orca's 64 MiB limit for opening a file in a tab (OBJ stays at 50 MiB); the limit comes from Orca's source and was not measured in the window.
- A new test compares every file in `editor/shared` with the shared source (apart from its first line) and is skipped when that folder is not next to the repository.
- Developer tools only: the browser tests and the cover tool start the Playwright headless shell through one finder (`dev/browser.mjs`); they no longer start Google Chrome, and an app bundle is refused.

## Permissions

`sandboxed-ui`, no capabilities, no network, no `eval`.

> Correction: the statement here that binary copies open in a tab up to 64 MiB is wrong; it was corrected in 0.16.1: a tab opens a copy only up to 50 MiB, whatever the format.
