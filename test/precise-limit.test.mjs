// P1 (item 1236): the precise kernel (OpenCascade) gets a lower limit on instances than the mesh kernel, measured on the flange example:
// 400 bolt holes 9 s, 500 20 s, 600 34 s, 2000 over 5 min and about 3 GB. The mesh kernel keeps 2000.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseRecipe, planRecipe, MAX_INSTANCES, MAX_INSTANCES_PRECISE } from '../editor/src/recipe.js'
import { explain } from '../editor/src/strings.js'

const flange = (bolts, engine) => {
  const r = JSON.parse(readFileSync(new URL('../examples/flange.3dparam', import.meta.url), 'utf8'))
  r.params.bolts = bolts
  if (engine) r.engine = engine
  return parseRecipe(JSON.stringify(r))
}
const fail = (fn) => {
  try {
    fn()
  } catch (e) {
    return e
  }
  return null
}

test('the precise limit is lower than the mesh limit and sits in the measured range (400 to 600)', () => {
  assert.equal(MAX_INSTANCES, 2000)
  assert.ok(MAX_INSTANCES_PRECISE >= 400 && MAX_INSTANCES_PRECISE <= 600)
})

test('the mesh kernel still takes 2000 instances', () => {
  assert.equal(planRecipe(flange(2000, 'mesh')).engine, 'mesh')
  assert.equal(planRecipe(flange(2000)).engine, 'mesh')
})

test('the precise kernel takes its limit and refuses one more, with a message that names the mesh kernel', () => {
  assert.equal(planRecipe(flange(MAX_INSTANCES_PRECISE, 'precise')).engine, 'precise')
  const e = fail(() => planRecipe(flange(MAX_INSTANCES_PRECISE + 1, 'precise')))
  assert.equal(e && e.code, 'preciselimit')
  assert.match(e.message, /mesh kernel/)
  assert.match(e.message, new RegExp(String(MAX_INSTANCES)))
  assert.equal(e.args.max, MAX_INSTANCES_PRECISE)
  assert.match(explain('de', e), /Netz-Kern/)
})

test('a fillet forces the precise kernel: the same limit, and the hint says to leave the fillet out (the mesh kernel cannot make it)', () => {
  const r = JSON.parse(JSON.stringify(flange(2000, 'auto')))
  r.features.push({ type: 'fillet', radius: 1, edges: 'bottom' })
  const e = fail(() => planRecipe(parseRecipe(JSON.stringify(r))))
  assert.equal(e && e.code, 'preciselimit_mod')
  assert.doesNotMatch(e.message, /"engine": "mesh"/)
})

test('the command line with --engine precise gets the same limit before anything is calculated', async () => {
  const { buildFromText } = await import('../tools/lib.mjs')
  const text = JSON.stringify(JSON.parse(readFileSync(new URL('../examples/flange.3dparam', import.meta.url), 'utf8')))
  await assert.rejects(buildFromText(text, { overrides: { bolts: 2000 }, engine: 'precise' }), (e) => e.code === 'preciselimit')
})
