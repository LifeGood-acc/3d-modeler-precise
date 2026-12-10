import test from 'node:test'
import assert from 'node:assert/strict'
import { overhangs } from '../editor/src/overhang.js'
import { buildFromText } from '../tools/lib.mjs'

const rec = (features) => JSON.stringify({ format: '3dparam', version: 1, features })
const run = async (features, opts) => {
  const r = await buildFromText(rec(features))
  return overhangs(r.part.positions, r.part.indices, opts)
}
test('a plain block has no overhang: the underside rests on the plate', async () => {
  const o = await run([{ type: 'box', size: [20, 20, 10] }])
  assert.equal(o.count, 0)
  assert.equal(o.area_mm2, 0)
})
test('a T shape: the underside of the bar is an overhang of exactly its area', async () => {
  const o = await run([{ type: 'box', size: [10, 10, 20] }, { type: 'box', size: [40, 10, 5], at: [0, 0, 15] }])
  // the bar (40 x 10) hangs 15 mm per side over the plate: two 15 x 10 undersides
  assert.ok(Math.abs(o.area_mm2 - 2 * 15 * 10) < 1e-6, String(o.area_mm2))
  assert.ok(o.fraction > 0 && o.fraction < 0.5)
})
test('a cone wider at the top: a 30° lean is fine, a 60° lean is an overhang (45° limit); the limit can be changed', async () => {
  const cone = (deg) => [{ type: 'revolve', profile: { kind: 'polygon', points: [[0, 0], [10, 0], [10 + 20 * Math.tan((deg * Math.PI) / 180), 20], [0, 20]] } }]
  assert.equal((await run(cone(30))).count, 0)
  const steep = await run(cone(60))
  assert.ok(steep.count > 90 && steep.fraction > 0.3, `${steep.count} triangles, ${steep.fraction}`)
  assert.equal((await run(cone(60), { angle: 70 })).count, 0, 'with a limit of 70° a 60° lean is allowed')
  assert.ok((await run(cone(30), { angle: 20 })).count > 0, 'and a stricter limit of 20° flags the 30° lean')
})
