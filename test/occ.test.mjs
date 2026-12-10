// The precise kernel (replicad + OpenCascade) against formulas, against the mesh kernel, with errors, memory and STEP.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadOcct, buildFromText } from '../tools/lib.mjs'
import { parseRecipe, planRecipe, RecipeError } from '../editor/src/recipe.js'
import { buildPlanOcc, resultOfOcc, stepBytes } from '../editor/src/kernel-occt.js'
import { analyzeMesh } from '../editor/shared/mesh-tools.js'
import { tplText, near } from './helpers.mjs'

const { R, oc } = await loadOcct()
const tpl = tplText
const mk = (features, extra = {}) => JSON.stringify({ format: '3dparam', version: 1, engine: 'precise', features, ...extra })
const build = (text) => {
  const b = buildPlanOcc(R, oc, planRecipe(parseRecipe(text)))
  const r = resultOfOcc(R, b)
  b.dispose()
  return r
}
const box = { type: 'box', size: [80, 50, 6] }
const PI = Math.PI

test('plate: exact circles, the volume equals the formula (no 48-gon)', () => {
  const { analysis, part } = build(tpl('plate'))
  const slot = 18 * 6 + PI * 9
  near(analysis.volume_mm3, (80 * 50 - 4 * PI * 6.25 - slot) * 6, 1e-9, 'volume')
  assert.deepEqual(analysis.size_mm.map((v) => Math.round(v * 1e6) / 1e6), [80, 50, 6])
  assert.equal(analysis.watertight, true)
  assert.equal(analysis.parts, 1)
  assert.equal(analysis.holes_genus, 5)
  const a = analyzeMesh(part.positions, part.indices)
  assert.equal(a.boundaryEdges, 0)
  assert.equal(a.nonManifoldEdges, 0)
  near(a.volume, analysis.volume_mm3, 2e-3, 'mesh volume (tessellated) vs exact')
})
test('all five templates: precise and mesh kernel agree to 0.5 % (48-gon against circle)', async () => {
  for (const n of ['plate', 'angle', 'enclosure', 'spacer', 'gear-blank']) {
    const p = build(tpl(n))
    const m = await buildFromText(tpl(n), { engine: 'mesh' })
    near(p.analysis.volume_mm3, m.analysis.volume_mm3, 5e-3, n)
    assert.equal(p.analysis.parts, m.analysis.parts, n + ' parts')
    assert.equal(p.analysis.watertight, true, n)
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(p.analysis.size_mm[k] - m.analysis.size_mm[k]) < 0.06, `${n} size ${k}`)
  }
})
test('fillet of the vertical edges: V = (L*B - (4 - pi) r^2) * H', () => {
  const r = 4
  const { analysis } = build(mk([box, { type: 'fillet', radius: r, edges: 'parallel-z' }]))
  near(analysis.volume_mm3, (80 * 50 - (4 - PI) * r * r) * 6, 1e-9)
  assert.equal(analysis.watertight, true)
})
test('chamfer of the vertical edges: V = L*B*H - 4 * c^2/2 * H', () => {
  const { analysis } = build(mk([box, { type: 'chamfer', size: 2, edges: ['parallel-z'] }]))
  near(analysis.volume_mm3, 80 * 50 * 6 - 4 * 2 * 6 * 1, 1e-9 + 0, 'chamfer')
})
test('shell: open top, wall 2 -> V = L*B*H - (L-2t)(B-2t)(H-t)', () => {
  const { analysis } = build(mk([box, { type: 'shell', thickness: 2, open: 'top' }]))
  near(analysis.volume_mm3, 80 * 50 * 6 - 76 * 46 * 4, 1e-9)
  assert.equal(analysis.parts, 1)
  assert.equal(analysis.watertight, true)
})
test('edge rules: top takes the 4 top edges, outer the 12 of a box, holes the rims of a hole, a plate with holes keeps its holes round', () => {
  const vol = (features) => build(mk(features)).analysis.volume_mm3
  const v0 = 80 * 50 * 6
  // top edges r=1 on a box: more than the perimeter pieces minus overlaps; compare against the 12-edge fillet
  const top = vol([box, { type: 'fillet', radius: 1, edges: 'top' }])
  const all = vol([box, { type: 'fillet', radius: 1, edges: 'outer' }])
  assert.ok(top < v0 && all < top, `${all} < ${top} < ${v0}`)
  const perimeter = 2 * (80 + 50)
  near(v0 - top, (1 - PI / 4) * perimeter, 0.06, 'removed by the top fillet (corners overlap a little)')
  // holes: chamfer the rims of the four holes of the plate
  const plateR = JSON.parse(tpl('plate'))
  const plate = plateR.features
  const mkp = (f) => mk(f, { params: plateR.params })
  const vol2 = (f) => build(mkp(f)).analysis.volume_mm3
  const rim = vol2([...plate, { type: 'chamfer', size: 0.5, edges: 'holes' }])
  const base = vol2(plate)
  assert.ok(base - rim > 25 && base - rim < 40, `rims removed ${base - rim}`) // 5 rims top and bottom x 0.125 mm² x circumference
  // outer fillet AFTER the holes: the hole rims and seams are not touched, no failure
  const outer = vol2([...plate, { type: 'fillet', radius: 1.5, edges: 'outer' }])
  assert.ok(outer < base && base - outer > 10)
})
test('a rule that matches nothing, and a radius that is too large, are RecipeErrors with the step', () => {
  assert.throws(() => build(mk([{ type: 'cylinder', d: 10, h: 5 }, { type: 'fillet', radius: 1, edges: 'holes' }])), (e) => e instanceof RecipeError && e.code === 'noedges' && e.step === 1)
  assert.throws(() => build(mk([{ type: 'box', size: [10, 10, 2] }, { type: 'fillet', radius: 50, edges: 'outer' }])), (e) => e instanceof RecipeError && e.code === 'occ' && e.step === 1 && /BRep|NotDone|command|Fail/i.test(e.message), 'radius too large')
  assert.throws(() => build(mk([{ type: 'box', size: [10, 10, 2] }, { type: 'fillet', radius: 1, edges: 'sideways' }])), /edges must be one of/)
  assert.throws(() => build(mk([{ type: 'fillet', radius: 1 }])), /first feature must add material/)
  assert.throws(() => planRecipe(parseRecipe(mk([{ type: 'box', size: [1, 1, 1] }, { type: 'fillet', radius: 1, at: [1, 1, 1] }]))), /unknown field "at"/)
  assert.throws(() => planRecipe(parseRecipe(JSON.stringify({ format: '3dparam', version: 1, engine: 'mesh', features: [{ type: 'box', size: [5, 5, 5] }, { type: 'fillet', radius: 1 }] }))), /needs the precise kernel/)
})
test('every kind of feature runs in the precise kernel too: cone, sphere, revolve (partial), pattern, mirror, counterbore, countersink, intersect', () => {
  const v = (f) => build(mk(f)).analysis
  near(v([{ type: 'cylinder', d: 20, d2: 10, h: 10 }]).volume_mm3, (PI * 10 * (100 + 50 + 25)) / 3, 1e-9, 'frustum')
  near(v([{ type: 'sphere', d: 10 }]).volume_mm3, (4 / 3) * PI * 125, 1e-9, 'sphere')
  near(v([{ type: 'revolve', profile: { kind: 'polygon', points: [[5, 0], [10, 0], [10, 10], [5, 10]] }, angle: 90 }]).volume_mm3, (PI * 75 * 10) / 4, 1e-9, 'revolve 90')
  const six = v([{ type: 'cylinder', d: 60, h: 6 }, { type: 'hole', d: 4, positions: [[20, 0]], pattern: { kind: 'circular', n: 6 } }])
  near(six.volume_mm3, PI * 900 * 6 - 6 * PI * 4 * 6, 1e-9, 'six holes')
  assert.equal(six.holes_genus, 6)
  assert.equal(v([{ type: 'cylinder', d: 10, h: 5, at: [10, 0, 0], mirror: 'x' }]).parts, 2)
  const cb = v([{ type: 'box', size: [30, 30, 10] }, { type: 'hole', d: 4, counterbore: { d: 8, depth: 3 } }])
  near(cb.volume_mm3, 9000 - PI * 4 * 7 - PI * 16 * 3, 1e-9, 'counterbore')
  const cs = v([{ type: 'box', size: [30, 30, 10] }, { type: 'hole', d: 4, countersink: { d: 8, angle: 90 } }])
  near(cs.volume_mm3, 9000 - PI * 4 * 10 - ((PI * 2) / 3) * (16 + 8 + 4) + PI * 4 * 2, 1e-9, 'countersink') // the bore plus a frustum of height 2 between r=2 and r=4 (its inner cylinder is already in the bore)
  const inter = v([{ type: 'box', size: [20, 20, 20] }, { type: 'sphere', d: 24, at: [0, 0, 10], op: 'intersect' }])
  assert.ok(inter.volume_mm3 < 8000 && inter.volume_mm3 > 4000)
  const tilted = v([{ type: 'box', size: [40, 40, 10] }, { type: 'hole', d: 4, rotate: [0, 90, 0], at: [0, 0, 5], depth: 'through' }])
  assert.equal(tilted.watertight, true)
})
test('STEP: a valid file whose re-read shape has the same volume', async () => {
  const b = buildPlanOcc(R, oc, planRecipe(parseRecipe(mk([box, { type: 'fillet', radius: 3, edges: 'parallel-z' }]))))
  const bytes = await stepBytes(b, R)
  const text = new TextDecoder().decode(bytes.subarray(0, 4000))
  assert.match(text, /^ISO-10303-21;/)
  assert.match(new TextDecoder().decode(bytes), /ADVANCED_BREP_SHAPE_REPRESENTATION|MANIFOLD_SOLID_BREP/)
  const back = await R.importSTEP(new Blob([bytes]))
  near(R.measureShapeVolumeProperties(back).volume, R.measureShapeVolumeProperties(b.shape).volume, 1e-9, 'volume after STEP round trip')
  back.delete()
  b.dispose()
})
test('the glue has no Function constructor (the patch is complete and up to date)', async () => {
  const glue = readFileSync(new URL('../editor/vendor/occt/replicad_single.js', import.meta.url), 'utf8')
  assert.ok(!/new\s+Function\s*\(/.test(glue))
  const { patch } = await import('../dev/patch-occt.mjs')
  assert.equal(glue, patch(readFileSync(new URL('../licenses/original/replicad_single-1.2.1.js', import.meta.url), 'utf8')))
})
test('template rounded box: corners, bottom edges and hollow in one recipe', () => {
  const { analysis } = build(tpl('rounded-box'))
  // outside: 70 x 45 x 28 with r=6 corners; the bottom edge fillets and the shell make the rest; check the bounds and the wall instead of re-deriving the blend
  assert.deepEqual(analysis.size_mm.map((v) => Math.round(v * 1e6) / 1e6), [70, 45, 28])
  assert.equal(analysis.watertight, true)
  assert.equal(analysis.parts, 1)
  const solid = (70 * 45 - (4 - PI) * 36) * 28
  assert.ok(analysis.volume_mm3 < solid * 0.3 && analysis.volume_mm3 > solid * 0.1, `${analysis.volume_mm3} of a ${solid} block`)
})
