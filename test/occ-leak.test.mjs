// Memory of the precise kernel: builds and failed builds must give their shapes back. Own file because it is the slowest test (Scout M4 V7).
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadOcct } from '../tools/lib.mjs'
import { planRecipe, parseRecipe } from '../editor/src/recipe.js'
import { buildPlanOcc, resultOfOcc } from '../editor/src/kernel-occt.js'

const { R, oc } = await loadOcct()
const mk = (features) => JSON.stringify({ format: '3dparam', version: 1, engine: 'precise', features })
const build = (text) => {
  const b = buildPlanOcc(R, oc, planRecipe(parseRecipe(text)))
  const r = resultOfOcc(R, b)
  b.dispose()
  return r
}
const box = { type: 'box', size: [80, 50, 6] }
test('builds and failed builds do not leak (40 of each after a warm-up of 25)', () => {
  const rss = () => process.memoryUsage().rss / 1e6
  const good = mk([box, { type: 'hole', d: 5, depth: 'through', at: [0, 0, 0] }, { type: 'fillet', radius: 1, edges: 'parallel-z' }])
  const bad = mk([box, { type: 'fillet', radius: 100, edges: 'outer' }])
  const run = (t) => {
    try {
      build(t)
    } catch {
      // expected for the bad one
    }
  }
  for (let i = 0; i < 25; i++) (run(good), run(bad)) // the heap of WebAssembly grows in steps at first; a leak keeps growing after it
  const before = rss()
  for (let i = 0; i < 40; i++) (run(good), run(bad))
  const grew = rss() - before
  assert.ok(grew < 70, `grew ${grew.toFixed(0)} MB`)
})
test('dispose() gives back every object a build made (counted, not measured by memory)', () => {
  const b = buildPlanOcc(R, oc, planRecipe(parseRecipe(mk([box, { type: 'hole', d: 5, depth: 'through', at: [0, 0, 0] }, { type: 'fillet', radius: 1, edges: 'parallel-z' }]))))
  resultOfOcc(R, b)
  assert.ok(b.undeleted() > 0, 'a build holds objects before dispose: ' + b.undeleted())
  b.dispose()
  assert.equal(b.undeleted(), 0)
})
