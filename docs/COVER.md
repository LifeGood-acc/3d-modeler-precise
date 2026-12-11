# Cover image

`docs/images/cover.png` (1600 x 1000, 16:10) is the catalog cover. It is made by a script, never by hand:

    node dev/make-cover.mjs [out-dir]

`node dev/make-shots.mjs` runs the same script at its end, so it writes the cover in this style and never the old unframed screenshot.

## How it is made

1. `dev/cover-scene.mjs` names the scene: the plugin's own example or generated sample file, the theme, the steps in the page (zoom, selection, look) and the texts of the frame (name, tag line, colors). Nothing outside the plugin folder is read.
2. The page is opened in the browser harness (`dev/harness_server.py`) at 1280 x 800 with device scale 2, and a screenshot is taken.
3. The frame (an HTML page inside `dev/make-cover.mjs`, 1600 x 1000) puts the plugin icon, the name and the tag line above the screenshot.
4. The framed picture is reduced to a palette of 256 colors (k-means on a fixed sample of pixels, Floyd-Steinberg dithering) and written as an indexed PNG. Every step is deterministic; no random numbers are used.

The browser is the headless shell of Playwright (`npx playwright install chromium-headless-shell`), or the program named by the `CHROME` environment variable. An app bundle such as Google Chrome is refused. With `COVER_KEEP=<dir>` the script also keeps the raw screenshot (`shot.png`) and the framed picture before the palette step (`framed.png`) in that folder.

## Same result again

The cover shows the plugin version in the status bar, so it changes with every version and is made again for each release.

- 3D Model Viewer and STEP Viewer 3D: two runs give the same file, byte for byte.
- 3D Modeler and 3D Modeler Precise: the status bar shows the measured build time of the model (for example "10 + 1 ms"), which can differ from run to run. Such a run changes only those few pixels, and through them the palette can shift slightly, so a few colors elsewhere may differ by a small amount. Everything else is the same.
