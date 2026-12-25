# The .3dparam format, version 1

A recipe is a JSON object. It is **data**: nothing in it is executed. Every key is looked up in a table; an unknown key is an error. The machine-readable
form is `docs/3dparam.schema.json` (generated from the reader's tables by `node tools/3dparam.mjs schema`; a test keeps the two equal). Where a field says
*number*, a number or an expression (a string) is allowed.

## Top level

| Key | Meaning |
|---|---|
| `format` | `"3dparam"` (required) |
| `version` | `1` (required) |
| `unit` | `"mm"` (the only unit; may be left out) |
| `name` | text, at most 120 characters; the name of the part in exported files |
| `engine` | `"auto"` (default: the precise kernel only if a `fillet`, `chamfer` or `shell` step needs it), `"mesh"`, `"precise"` (the small edition has no precise kernel: a recipe that needs it is read, but not calculated) |
| `params` | name → number, expression, or `{ value, label?, min?, max?, unit? }` (`label`: text or `{ "en": "...", "de": "..." }`; `unit`: `mm`, `deg`, `count`) |
| `features` | the steps, 1 to 200 (required) |
| `print` | `{ minWall (mm, 0 to 20), density (g/cm³), material (text), overhang (degrees, 10 to 80; default 45) }`, for the check |
| `assembly` | where the parts sit when they are put together and which fit is wanted (see Assembly) |

Names: letters, digits and `_`, not starting with a digit, at most 64 characters; `__proto__`, `constructor`, `prototype` are not allowed. At most 200 parameters.
Expressions: at most 200 characters, 40 levels of brackets; `+ - * / % ^`, brackets, numbers (`1`, `.5`, `1e3`), parameter names, `pi`, `sin cos tan asin acos atan2` (degrees), `sqrt abs sign round floor ceil min max hypot clamp lerp pow`.
A cycle (`a` uses `b` uses `a`) and an unknown name are errors that name the parameter. Values larger than 100 000 mm are errors.

## Steps (`features`)

All steps may have `type` (required), `name` and `part`: steps with the same `part` name build one separate body (several parts in one recipe, up to 24, each listed in the check and written as its own named object in 3MF, GLB and OBJ; STL and PLY have one body with all parts and no names, and a STEP file holds one compound without part names; the first step of every part must add material; a fillet, chamfer or shell works on its own part). Without `part` there is one body. Steps that add or cut a solid also have `op` (`add` default, `cut`, `intersect`; the first step must add), `at`, `rotate`, `positions`,
`pattern`, `mirror`.

| `type` | Fields | Notes |
|---|---|---|
| `box` | `size` [x, y, z] | stands on z = 0, centred in x and y |
| `cylinder` | `d`, `h`, `d2` (top diameter, a cone), `segments` (8 to 256) | axis along z, base on z = 0 |
| `sphere` | `d`, `segments` | centred on the origin |
| `extrude` | `profile`, `h` | along +z |
| `revolve` | `profile`, `angle` (degrees, default 360) | around z; the profile's x is the radius, y the height |
| `hole` | `d`, `depth` (`"through"` default, or a number), `z` (height of the face; default the top of the body so far), `counterbore` `{ d, depth }`, `countersink` `{ d, angle }` | always cuts; `at` moves it, `rotate` turns it. The editor's size picker only writes a number into `d` (see below); the recipe has no field for it |
| `fillet` | `radius`, `edges` | precise kernel |
| `chamfer` | `size`, `edges` | precise kernel |
| `shell` | `thickness`, `open` (`"top"`, `"bottom"`) | precise kernel; hollows the body and removes the flat face at the top or bottom (the body needs one) |

Placement: `at` [x, y, z]; `rotate` [rx, ry, rz] degrees (x, then y, then z); `positions` [[x, y], ...] (copies at these offsets from `at`); `pattern` `{ kind: "linear", n: [nx, ny], d: [dx, dy] }` or
`{ kind: "circular", n, angle (default 360), center [x, y] }`; `mirror` `"x"`, `"y"` or `"z"` adds the mirror image. At most 2000 copies in all (400 when the precise kernel calculates the recipe: see Limits).

Profiles: `{ kind: "rect", w, h, r? }`, `{ kind: "circle", d, segments? }`, `{ kind: "slot", length, width }`, `{ kind: "ngon", n, d }`, `{ kind: "polygon", points: [[x, y], ...] }` (3 to 1000 points, either direction, no self-crossing);
every profile may have `offset` (mm, negative inward).

Edge rules (`fillet`, `chamfer`): `all`; `outer` (convex edges that are not hole rims); `inner` (every concave edge, also the foot of a boss); `top`, `bottom` (edges in the highest or lowest horizontal plane); `holes` (convex rims of holes); `parallel-x`, `parallel-y`, `parallel-z`; or a list. Only sharp edges (dihedral angle of 10° or more) are taken, never the seam of a cylinder.

## Assembly (`assembly`)

The steps place the parts side by side, as they are printed. `assembly` says where they sit when they are put together, and the check then looks for parts that overlap or have the wrong gap.
Exported files keep the print layout; a GLB file (each instance as an object under its `id`) and a STEP file can also have the assembly.

```json
"assembly": {
  "instances": [
    { "id": "tub", "part": "Tub", "from": ["-(L/2 + 12)", 0, 0] },
    { "id": "lid", "part": "Lid", "from": ["L/2 + 12", 0, 0], "at": [0, 0, "H"] }
  ],
  "pairs": [ { "a": "lid", "b": "tub", "expect": "contact" } ]
}
```

`instances` (1 to 100, required): `id` (required, unique); `part` (the `part` name of the steps; leave it out for the steps without one); `from` [x, y, z], a point of the part in the print layout; `at` [x, y, z], where that point goes; `rotate` [rx, ry, rz], degrees around that point (x, then y, then z). All three default to 0, 0, 0 and take expressions. One part may have several instances.

`pairs` (at most 500): `a` and `b` (two instance ids), `expect`, and for a gap `min`, `max` or both (mm, 0 to 5).

| `expect` | The check complains when |
|---|---|
| pair not listed | the two parts overlap (touching is fine) |
| `contact` | they do not touch, or overlap |
| `gap` | the smallest distance is below `min` or above `max`, or they overlap |
| `overlap` | they do not overlap (a screw in its core hole, for example) |

What is measured is the mesh that is printed. A circle is a polygon with 48 sides, so a round fit measures a little less than its numbers: 0.2 mm measured 0.178 mm at 20 mm and 0.135 mm at 60 mm in the worst rotation. More `segments` on a cylinder help; a `hole` always has 48. Overlaps thinner than 0.0005 mm or smaller than 0.001 mm³ count as touching (parts that reach farther than 1677 mm from the origin of the print layout: 0.005 mm). With the precise kernel the limit is the accuracy of its two meshes (0.01 to 0.1 mm together, `tolerance_mm` in the JSON answer); it also applies to `contact` and to `min` and `max`, but at least half of a wanted `min` must really be there. Two parts that are not listed and more than 1 mm apart are not reported. Nothing here knows the tolerance of a printer.

## Limits

1 MiB of text, 24 levels of nesting, 200 features, 2000 pattern instances (400 repeated tools for the precise kernel, measured: 400 holes 9 s, 500 20 s, 600 34 s), 1000 polygon points, a triangle budget of 1.5 million for the tools of one recipe.

## Clearance holes by screw size

In the Features form of a `hole`, **Clearance hole for screw** sets `d` to a metric clearance diameter (M1.6, M2, M3, M4, M5, M6, M8, M10, M12; series fine, medium or coarse, default medium). Only the number is written into `d`; the recipe format is unchanged and keeps no size or series. You can type any number or expression into `d` at any time; it is never replaced unasked (the picker then shows "free"). The values are one table in `editor/src/clearance.js` with the source: "ISO 273 (fine/medium/coarse), values from Albany County Fasteners, Clearance Hole Chart", passed on by ORCA on 8 December 2026. They were **not checked against the text of ISO 273** and the column assignment was not verified against that chart; other tables differ at M12. The page claims no standard.
