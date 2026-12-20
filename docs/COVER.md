# Cover image

`docs/images/cover.png` (1600 x 1000, 16:10) is the catalog cover. It is made by a script, never by hand:

    node dev/make-cover.mjs [out-dir]

`node dev/make-shots.mjs` runs the same script at its end, so it writes the cover in this style and never the old unframed screenshot.

## How it is made

1. `dev/cover-scene.mjs` selects the [milled enclosure recipe](../examples/milled-enclosure.3dparam), the dark theme and the title and badge.
2. The browser harness (`dev/harness_server.py`) opens the example in the editor at 1280 × 800 CSS pixels. The editor exports a transparent PNG of the model, and the generator trims its transparent margins.
3. The frame in `dev/make-cover.mjs` places the title and badge on the left and fits the model on the right, with space around both for catalog cropping. Gold highlights mark the outer chamfer and visible edges in the cover render. The radius label and leader use the resolved outer fillet in the recipe.
4. The framed picture is reduced to a 256-color palette and saved as an indexed PNG.

The generator uses the Playwright Chromium headless shell (`npx playwright install chromium-headless-shell`). `CHROME` can select an existing headless shell. With `COVER_KEEP=<dir>`, the generator also keeps the trimmed render (`model.png`) and the frame before palette reduction (`framed.png`).
