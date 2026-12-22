# How an agent writes a recipe

## The loop

1. Write `part.3dparam` (see the example below).
2. Check it: `node tools/3dparam.mjs check part.3dparam` (add `--json` for a machine-readable answer). A problem is printed as `part.3dparam:LINE:COLUMN: error: message [step N, path]` and the exit code is 1. Fix the line it names and run it again.
3. Look at the numbers it prints: size, volume, weight, `watertight`, parts, thinnest wall. Compare them with what the user asked for (a 3 mm bracket should say 3 mm somewhere; 2 parts when you meant one means two bodies do not touch).
4. If the file is open in Orca's 3D Modeler it has already taken your change (the notice names what changed; the person can undo it with ↶). To make a print file: `node tools/3dparam.mjs build part.3dparam --out part.3mf` (also `.stl .glb .obj .ply`, and `.step` for CAD).

## The smallest recipe

```json
{
  "format": "3dparam", "version": 1, "unit": "mm", "name": "Plate",
  "params": { "length": 80, "width": 50, "thickness": 6, "hole": 5 },
  "features": [
    { "type": "box", "name": "Plate", "size": ["length", "width", "thickness"] },
    { "type": "hole", "name": "Corner holes", "d": "hole", "depth": "through",
      "at": ["-(length/2 - 8)", "-(width/2 - 8)", 0],
      "pattern": { "kind": "linear", "n": [2, 2], "d": ["length - 16", "width - 16"] } }
  ]
}
```

## Rules that save you a round trip

- **Units are millimetres. Z is up.** A `box` or `cylinder` (a cone with `d2`) stands on z = 0 and is centred in x and y; a `sphere` is centred on the origin. A `hole` bores down (towards -z) from the top of the body so far (`z` sets another height; `depth: "through"` is the default).
- **Everything numeric may be an expression** (a string): `"width/2 - 5"`, `"max(a, b)"`, `"sin(30)*r"`. Names are your `params`. Functions: `sin cos tan` (degrees), `sqrt abs round floor ceil min max hypot`; constant `pi`. Nothing else (no variables you did not declare, no JavaScript).
- **Parameters** are what a person will change: give them short names (`[A-Za-z_][A-Za-z0-9_]*`) and, where it helps, `{ "value": 80, "label": "Length", "min": 20, "max": 300, "unit": "mm" }` (`label` may be `{ "en": "...", "de": "..." }`). A parameter may be an expression of other parameters.
- **Steps run top to bottom.** The first step must add material. `"op"` is `add` (default), `cut` or `intersect`. A `hole` always cuts. `fillet`, `chamfer` and `shell` change the body so far and need the precise kernel (see below).
- **Placement:** `at: [x, y, z]`, `rotate: [rx, ry, rz]` in degrees (applied x, then y, then z), `positions: [[x, y], ...]` for several copies, `pattern` (`linear`: `n: [nx, ny]`, `d: [dx, dy]`; `circular`: `n`, optional `angle` and `center`), `mirror: "x" | "y" | "z"` (adds the mirror image). At most 2000 copies; with the precise kernel (fillet, chamfer, shell or `"engine": "precise"`) at most 400 repeated tools, because OpenCascade needs minutes and several GB beyond that (measured: 400 holes 9 s, 600 34 s). Set `"engine": "mesh"` for more when no fillet, chamfer or shell is needed.
- **Several parts:** give steps a `"part": "lid"`; each part is built on its own (its first step must add material) and exported as its own object. Unnamed steps are one body.
- **Do the parts fit together?** Add an `assembly` (see FORMAT.md): each instance names a `part`, a point `from` in the print layout and the place `at` where that point goes, and `pairs` say what you expect (`contact`, `gap` with `min`/`max`, `overlap`). Use the same parameters as the steps, so that the assembly follows when a size changes. `check` prints each pair and ends with exit code 1 when one does not fit; `--json` has `assembly.pairs` with `overlap_mm3`, `gap_mm` and `at_mm` (where). `parts_list` says how often each part has to be printed. `build` still writes the files, in the print layout; with `--assembled` a `.glb` or `.step` file has the parts put together (to look at and to pass on, not to print). In the editor a person switches between **Print** and **Assembly** and sees the same pairs in the Check tab. For a round fit set `min` a little below the nominal gap.
- **Profiles** for `extrude` (along +z, `h`) and `revolve` (around z; x = radius, y = height): `rect {w,h,r}`, `circle {d}`, `slot {length,width}` (rounded ends), `ngon {n,d}`, `polygon {points}` (either direction, must not cross itself). Add `offset` (mm, negative = inward) to make a wall: `{ "kind": "rect", "w": 70, "h": 45, "offset": "-wall" }`.
- **Walls and overhangs for 3D printing:** keep walls at least 1.2 mm (the check says "THIN WALL" below the limit in `print.minWall`); a downward-facing surface that leans out more than `print.overhang` degrees (default 45) without resting on the plate is reported as an overhang (flat ceilings always are).
- Unknown keys are errors on purpose (a typo is not silently ignored). `format`, `version` and `features` are required.

## Rounded, hollow, STEP: the precise kernel

**Two editions.** The precise edition (the separate plugin 3D Modeler Precise, plugin id `3d-modeler-precise`, https://github.com/LifeGood-acc/3d-modeler-precise) has this kernel. The **small edition** (the one without OpenCascade) does not: there `fillet`, `chamfer`, `shell` and STEP export are marked "needs the precise kernel (not included in this edition)", and a recipe that uses them (or says `"engine": "precise"`) is read and listed but not calculated: the editor shows a notice, and `node tools/3dparam.mjs check` reports the step with exit code 1. Ask the person which edition they have before you write such a step, or leave them out and say so.

`fillet` (needs `radius`), `chamfer` (needs `size`) and `shell` (needs `thickness`, `open: "top" | "bottom"`; the body needs a flat face there) run on OpenCascade. Choose edges by a **rule**, not a click, with `"edges"`: `outer` (all convex edges except hole rims; the default), `inner` (every concave edge, also the foot of a boss), `top` and `bottom` (edges in the highest or lowest plane), `holes` (the convex rims of holes), `parallel-x`, `parallel-y`, `parallel-z`, `all`, or a list of these. Round **before** you cut small holes, and keep a fillet radius larger than the wall when you hollow afterwards. A rule that matches nothing, or a radius the edges cannot take, is an error with the step number. `"engine": "mesh"` forbids this kernel; STEP files always come from it.

## Check list before you answer

- `check` says `ok`, `watertight`, the expected `size_mm`, `parts` = the number of bodies you meant.
- Parameters hold the numbers the user will want to change; nothing is buried in an expression.
- The file ends with a newline and has no comments (JSON has none).

## For a project's AGENTS.md

```
3D parts: write a recipe file (*.3dparam, see docs/AGENT-GUIDE.md of the 3D Modeler plugin), check it with
`node <plugin>/tools/3dparam.mjs check <file>` until it says ok, then tell the user which parameters to change. The schema is
`node <plugin>/tools/3dparam.mjs schema`. Examples: <plugin>/examples/*.3dparam.
```

Examples: `examples/bracket-two-slots.3dparam` ("a bracket with two slots, 3 mm thick"), `pipe-clamp.3dparam`, `flange.3dparam`, `post-plate.3dparam`, `cross-spacer.3dparam`, `pin-joint.3dparam` (an `assembly` with a wanted gap), `soap-dish.3dparam` (needs the precise kernel: in the small edition it opens with the notice).
