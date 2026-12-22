// The fit check on parts of the precise kernel: two meshes of one curved face differ by their accuracy, and that is not an overlap.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkRecipe, near, tplText } from './helpers.mjs'
import { buildFromText, loadOcct } from '../tools/lib.mjs'
import { assembledParts } from '../editor/src/assembly-view.js'
import { boundsOf } from '../editor/src/normals.js'

const fit = async (recipe) => {
  const r = await buildFromText(JSON.stringify(recipe), { engine: 'precise' })
  r.dispose()
  assert.equal(r.assembly.pairs.length, 1)
  return r.assembly.pairs[0]
}
/** A cone in its seat, modelled `x` mm away; `lift` moves it along its axis. */
const cone = (x, rotate, lift = 0) => mkRecipe([
  { type: 'box', part: 'Seat', size: [40, 40, 20] },
  { type: 'cylinder', part: 'Seat', op: 'cut', d: 10.3, d2: 25.7, h: 20 },
  { type: 'cylinder', part: 'Cone', d: 10.3, d2: 25.7, h: 20, at: [x, 1.7, 0] }
], { assembly: { instances: [{ id: 'seat', part: 'Seat', rotate }, { id: 'cone', part: 'Cone', from: [x, 1.7, -lift], rotate }] } })

test('a cone in its seat touches, at 8 places, straight and turned', async () => {
  for (let k = 0; k < 8; k++) {
    const p = await fit(cone(57.13 + k * 3.71, k % 2 ? [k * 7.3, k * 13.7, k * 3.1] : [0, 0, 0]))
    assert.equal(p.state, 'contact', JSON.stringify(p))
  }
})
test('a cone pushed 0.2 mm too deep is an overlap', async () => {
  assert.equal((await fit(cone(60, [0, 0, 0], -0.2))).state, 'overlap')
})
test('a rounded pin in a bore: the gap is the nominal one within the accuracy of the meshes', async () => {
  const p = await fit(mkRecipe([
    { type: 'box', part: 'Block', size: [40, 40, 10] },
    { type: 'hole', part: 'Block', d: 20.4 },
    { type: 'cylinder', part: 'Pin', d: 20, h: 30, at: [100, 0, 0] },
    { type: 'fillet', part: 'Pin', radius: 1, edges: 'top' }
  ], { assembly: { instances: [{ id: 'block', part: 'Block' }, { id: 'pin', part: 'Pin', from: [100, 0, 10] }], pairs: [{ a: 'pin', b: 'block', expect: 'gap', min: 0.2, max: 0.3 }] } }))
  assert.equal(p.ok, true, JSON.stringify(p))
  assert.ok(Math.abs(p.gap_mm - 0.2) <= p.tolerance_mm, JSON.stringify(p))
})
test('rounded blocks lie flush in 30 positions', async () => {
  const flush = (rotate) => mkRecipe([
    { type: 'box', part: 'A', size: [40, 30, 10] },
    { type: 'fillet', part: 'A', radius: 4, edges: 'parallel-z' },
    { type: 'box', part: 'B', size: [40, 30, 5], at: [100, 0, 0] },
    { type: 'fillet', part: 'B', radius: 4, edges: 'parallel-z' }
  ], { assembly: { instances: [{ id: 'a', part: 'A', rotate }, { id: 'b', part: 'B', from: [100, 0, -10], rotate }] } })
  for (let k = 0; k < 30; k++) assert.equal((await fit(flush([k * 7.3, k * 13.7, k * 3.1]))).state, 'contact', String(k))
})
test('the accuracy of the meshes does not make a gap out of contact, and hides an overlap thinner than itself', async () => {
  const lid = (z, pair) => mkRecipe([{ type: 'box', part: 'A', size: [300, 300, 10] }, { type: 'box', part: 'B', size: [300, 300, 10], at: [400, 0, 0] }],
    { assembly: { instances: [{ id: 'a', part: 'A' }, { id: 'b', part: 'B', from: [400, 0, 0], at: [0, 0, z] }], pairs: [{ a: 'a', b: 'b', ...pair }] } })
  assert.equal((await fit(lid(10, { expect: 'gap', min: 0.1 }))).ok, false)
  assert.equal((await fit(lid(10.04, { expect: 'gap', min: 0.1 }))).ok, false)
  assert.equal((await fit(lid(10.1, { expect: 'gap', min: 0.1 }))).ok, true)
  assert.equal((await fit(lid(9.95, { expect: 'contact' }))).state, 'contact') // 0.05 mm deep, the two meshes are good for 0.1 mm
  assert.equal((await fit(lid(9.8, { expect: 'contact' }))).state, 'overlap')
})
test('STEP of the assembly: every instance where the meshes are, read back', async () => {
  const { R } = await loadOcct()
  const turned = mkRecipe([{ type: 'box', part: 'A', size: [20, 10, 4] }, { type: 'cylinder', part: 'B', d: 3, h: 30, at: [50, 0, 0] }],
    { assembly: { instances: [{ id: 'a', part: 'A' }, { id: 'b1', part: 'B', from: [50, 0, 0], at: [0, 20, 5], rotate: [35, -70, 125] }, { id: 'b2', part: 'B', from: [50, 0, 15], at: [0, -30, 0], rotate: [90, 0, 0] }] } })
  for (const [text, solids] of [[JSON.stringify(turned), 3], [tplText('enclosure-assembled'), 6], [JSON.stringify(mkRecipe([{ type: 'box', part: 'A', size: [20, 10, 4] }], { assembly: { instances: [{ id: 'a', part: 'A', at: [5, 6, 7], rotate: [0, 90, 0] }] } })), 1]]) {
    const r = await buildFromText(text, { engine: 'precise' })
    const read = async (options) => R.importSTEP(new Blob([await r.step(options)]))
    const put = await read({ assembled: true })
    assert.equal(put.solids.length, solids)
    const [lo, hi] = put.boundingBox.bounds
    const { parts } = assembledParts(r.plan.assembly, r.partList)
    const all = parts.map((p) => boundsOf(p.positions))
    for (const k of [0, 1, 2]) {
      assert.ok(Math.abs(lo[k] - Math.min(...all.map((b) => b.min[k]))) < 0.06, `min ${k}`)
      assert.ok(Math.abs(hi[k] - Math.max(...all.map((b) => b.max[k]))) < 0.06, `max ${k}`)
    }
    const print = await read()
    near(R.measureShapeVolumeProperties(print).volume, r.analysis.volume_mm3, 1e-6, 'without the choice: the print layout')
    put.delete()
    print.delete()
    r.dispose()
  }
})
