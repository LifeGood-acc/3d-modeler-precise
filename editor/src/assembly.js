// The fit check: puts the parts where "assembly" says and measures every pair that is near (overlap volume, smallest distance). It gets the finished
// meshes of the parts, so it works for both kernels, and measures what is printed: a circle is the polygon of the mesh. Pure besides the module M.
//
// Two things keep flush faces from looking like an overlap (measured, 800 flush positions without a false alarm):
// - the vertices go onto a grid of 0.0001 mm and are handed over as whole numbers, which 32-bit floats hold exactly (28.1 mm is not exact in them);
// - each body of an intersection is judged by its mean depth 2V/A, not only by its volume: a film of rounding noise over a large face has volume too.
import { MAX_FIT_GAP, RecipeError, pairKey } from './recipe.js'
import { tracked } from './kernel-manifold.js'
import { meshTolerance } from './parts.js'

export const NEAR = 1 // mm: how far the distance of a pair is looked for when no gap is asked for
const MIN_OVERLAP = 1e-3 // mm³
const TOUCH = 1e-3 // mm: closer than this is contact
const GRID = 1e-4 // mm

/** sin and cos in degrees, exact at right angles (as Manifold's own rotate does it). */
function sinCos(deg) {
  const quarter = (((deg % 360) + 360) % 360) / 90
  if (Number.isInteger(quarter)) return [[0, 1], [1, 0], [0, -1], [-1, 0]][quarter % 4]
  const r = (deg * Math.PI) / 180
  return [Math.sin(r), Math.cos(r)]
}
/** The matrix (rows) of "x, then y, then z". */
function rotation([x, y, z]) {
  const [sx, cx] = sinCos(x)
  const [sy, cy] = sinCos(y)
  const [sz, cz] = sinCos(z)
  return [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx]
  ]
}
const times = (r, v) => r.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2])
const turnedBack = (r, v) => [0, 1, 2].map((k) => r[0][k] * v[0] + r[1][k] * v[1] + r[2][k] * v[2])

/** Print layout -> assembly for one instance: p goes to r * p + t (`from` goes to `at`). */
export function placementOf(inst) {
  const r = rotation(inst.rotate)
  const f = times(r, inst.from)
  return { r, t: inst.at.map((v, k) => v - f[k]) }
}

/** Where b sits seen from a. Two parts turned the same way get an exact identity, so their flush faces stay flush. */
function relative(a, b) {
  const snap = (v) => Math.round(v * 1e14) / 1e14
  const columns = [0, 1, 2].map((k) => turnedBack(a.r, b.r.map((row) => row[k])).map(snap))
  return { columns, t: turnedBack(a.r, b.t.map((v, k) => v - a.t[k])) }
}

const boxOf = (positions) => {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i++) {
    const k = i % 3
    if (positions[i] < min[k]) min[k] = positions[i]
    if (positions[i] > max[k]) max[k] = positions[i]
  }
  return { min, max }
}
/** The box around a turned box (never too small). */
function placedBox(box, place) {
  const corners = []
  for (let c = 0; c < 8; c++) corners.push(...times(place.r, [0, 1, 2].map((k) => (c & (1 << k) ? box.max[k] : box.min[k]))).map((v, k) => v + place.t[k]))
  return boxOf(corners)
}
const apart = (a, b, reach) => [0, 1, 2].some((k) => a.min[k] - reach > b.max[k] || b.min[k] - reach > a.max[k])

/** A finer grid than the numbers can hold would round again: a coordinate must stay below 2^24 steps. */
function gridStep(boxes) {
  const largest = Math.max(...boxes.flatMap((b) => [...b.min, ...b.max]).map(Math.abs))
  let step = GRID
  while (largest / step >= 2 ** 24) step *= 10
  return step
}

function solidOf(M, part, step) {
  const vertProperties = new Float32Array(part.positions.length)
  for (let i = 0; i < vertProperties.length; i++) vertProperties[i] = Math.round(part.positions[i] / step)
  let solid = null
  try {
    const mesh = new M.Mesh({ numProp: 3, vertProperties, triVerts: new Uint32Array(part.indices) })
    mesh.merge()
    solid = M.Manifold.ofMesh(mesh)
  } catch {
    // not a closed mesh: reported below
  }
  if (!solid || solid.status() !== 'NoError' || solid.isEmpty()) throw new RecipeError(`the assembly cannot be checked: the part ${part.name} is not a closed solid`, { path: 'assembly', code: 'asmsolid', args: { part: part.name } })
  return solid
}

/** The real overlap of two solids in one frame (numbers in mm), or null when they only touch or are apart. */
function overlapOf(a, b, step, tolerance) {
  const bodies = a.intersect(b).decompose().map((solid) => ({ solid, box: solid.boundingBox(), volume: solid.volume() * step ** 3, area: solid.surfaceArea() * step ** 2, hollow: false }))
  const outer = bodies.filter((x) => x.volume > 0).sort((x, y) => x.volume - y.volume)
  // a negative volume is the inner shell of a hollow body (a ball that fills its cavity): it belongs to the smallest body around it, which is then a thin film and not solid
  for (const shell of bodies.filter((x) => x.volume < 0)) {
    const around = outer.find((x) => [0, 1, 2].every((k) => x.box.min[k] <= shell.box.min[k] && x.box.max[k] >= shell.box.max[k]))
    if (!around) continue
    around.volume += shell.volume
    around.area += shell.area
    around.hollow = true
  }
  const real = outer.filter((x) => x.volume >= MIN_OVERLAP && (2 * x.volume) / x.area > tolerance)
  if (!real.length) return null
  const largest = real.reduce((x, y) => (y.volume > x.volume ? y : x))
  const { min, max } = largest.box
  // the middle of a hollow body is not in the overlap: one of its corners is
  const place = largest.hollow ? [...largest.solid.getMesh().vertProperties.slice(0, 3)] : [0, 1, 2].map((k) => (min[k] + max[k]) / 2)
  return { volume: real.reduce((sum, x) => sum + x.volume, 0), center: place.map((v) => v * step) }
}

function fits(rule, state, gap, slack) {
  if (!rule) return state !== 'overlap'
  if (rule.expect !== 'gap') return state === rule.expect
  if (state === 'overlap') return false
  if (state === 'apart') return rule.max === null // farther than the search reaches, and it reaches past min and max
  // the accuracy of the meshes must not turn a missing gap into a good one: at least half of a wanted gap has to be there
  const least = rule.min === null ? 0 : rule.min - Math.min(slack, Math.max(TOUCH, rule.min / 2))
  return gap >= least && (rule.max === null || gap <= rule.max + slack)
}

const round = (v, digits) => +v.toFixed(digits) + 0 // + 0: never -0

/**
 * plan.assembly + the meshes of the parts (in the order of plan.parts) -> plain data:
 * { ok, instances: [{ id, part }], pairs: [{ a, b, expect, min, max, state, ok, overlap_mm3, gap_mm, searched_mm, tolerance_mm, at_mm, path }], not_near }.
 * state: overlap | contact | gap | apart (farther than searched_mm). Pairs that are neither listed nor near are only counted (not_near).
 * `onProgress(done, total)` hears of every pair.
 * `precise`: the meshes come from the precise kernel, where two meshes of one curved face differ by their accuracy.
 */
export function checkAssembly(M, plan, partList, { precise = false, onProgress = () => {} } = {}) {
  const { instances, pairs } = plan.assembly
  const rules = new Map(pairs.map((p) => [pairKey(instances[p.a].id, instances[p.b].id), p]))
  const boxes = new Map([...new Set(instances.map((i) => i.part))].map((k) => [k, boxOf(partList[k].positions)]))
  const step = gridStep([...boxes.values()])
  const placed = instances.map((inst) => {
    const place = placementOf(inst)
    return { ...inst, place, box: placedBox(boxes.get(inst.part), place) }
  })
  const accuracy = (k) => {
    if (!precise) return 0
    const { min, max } = boxes.get(k)
    return meshTolerance(Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]))
  }
  const out = []
  let notNear = 0
  let done = 0
  const total = (placed.length * (placed.length - 1)) / 2
  tracked(M, () => {
    const solids = new Map([...boxes.keys()].map((k) => [k, solidOf(M, partList[k], step)]))
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++) {
        onProgress(done++, total)
        const a = placed[i]
        const b = placed[j]
        const rule = rules.get(pairKey(a.id, b.id))
        const reach = rule && rule.expect === 'gap' ? Math.min(MAX_FIT_GAP, Math.max(rule.min ?? 0, rule.max ?? 0)) + NEAR : NEAR
        const far = apart(a.box, b.box, reach)
        if (far && !rule) {
          notNear++
          continue
        }
        const tolerance = Math.max(5 * step, accuracy(a.part) + accuracy(b.part))
        const slack = Math.max(TOUCH, tolerance)
        let state = 'apart'
        let gap = null
        let overlap = null
        if (!far) {
          const { columns, t } = relative(a.place, b.place)
          // a session of its own: the bodies of one pair are freed before the next one (100 instances make 4950 pairs)
          tracked(M, () => {
            const seen = solids.get(b.part).transform([...columns[0], 0, ...columns[1], 0, ...columns[2], 0, ...t.map((v) => Math.round((v / step) * 1e4) / 1e4), 1])
            const solid = solids.get(a.part)
            overlap = overlapOf(solid, seen, step, tolerance)
            if (overlap) state = 'overlap'
            else {
              const d = solid.minGap(seen, reach / step) * step
              if (d < reach * (1 - 1e-6)) {
                gap = d
                state = d <= slack ? 'contact' : 'gap'
              }
            }
          })
        }
        if (state === 'apart' && !rule) {
          notNear++
          continue
        }
        out.push({
          a: a.id,
          b: b.id,
          expect: rule ? rule.expect : null,
          min: rule ? rule.min : null,
          max: rule ? rule.max : null,
          state,
          ok: fits(rule, state, gap, slack),
          overlap_mm3: overlap ? round(overlap.volume, 3) : 0,
          gap_mm: gap === null ? null : round(gap, 4),
          searched_mm: reach,
          tolerance_mm: round(tolerance, 4),
          at_mm: overlap ? times(a.place.r, overlap.center).map((v, k) => round(v + a.place.t[k], 3)) : null, // where the largest overlap is, in the assembly
          path: rule ? rule.path : `assembly.instances[${j}]`
        })
      }
  })
  return { ok: out.every((p) => p.ok), instances: instances.map((i) => ({ id: i.id, part: partList[i.part].name })), pairs: out, not_near: notNear }
}

/** One sentence about a pair of the result: what was measured and, when it does not fit, what was wanted. */
export function fitMessage(p) {
  const found = {
    overlap: () => `${p.a} and ${p.b} overlap by ${p.overlap_mm3} mm3 near [${(p.at_mm || []).join(', ')}]`,
    contact: () => `${p.a} and ${p.b} touch${p.gap_mm > TOUCH ? ` within the accuracy of the meshes (${p.gap_mm} mm)` : ''}`,
    gap: () => `${p.a} and ${p.b} have a gap of ${p.gap_mm} mm`,
    apart: () => `${p.a} and ${p.b} are more than ${p.searched_mm} mm apart`
  }[p.state]()
  if (p.ok) return found
  if (p.expect !== 'gap') return `${found}, expected ${p.expect || 'no overlap'}`
  const limits = [p.min === null ? '' : `at least ${p.min} mm`, p.max === null ? '' : `at most ${p.max} mm`].filter(Boolean)
  return `${found}, expected a gap of ${limits.join(' and ')}`
}
