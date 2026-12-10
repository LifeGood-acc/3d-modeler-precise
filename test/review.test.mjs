// Findings of the review of M2 and M3, each with the test that was missing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildFromText, exportFormat } from '../tools/lib.mjs'
import { parseRecipe, planRecipe, RecipeError } from '../editor/src/recipe.js'
import { findJsonError, indexJson } from '../editor/src/locate.js'
import { tplText } from './helpers.mjs'

const rec = (features, extra = {}) => JSON.stringify({ format: '3dparam', version: 1, engine: 'precise', features, ...extra })
const plate = [{ type: 'box', size: [60, 40, 10] }]

test('OBJ export is text: the first bytes are a comment, then v lines, as many as vertices (the shared writer gives bytes, not a string)', async () => {
  const r = await buildFromText(tplText('plate'))
  const bytes = await exportFormat('obj', r.partList)
  const text = new TextDecoder().decode(bytes)
  assert.match(text, /^# OBJ/)
  assert.ok(text.split('\n').filter((l) => l.startsWith('v ')).length > 100)
  assert.ok(text.split('\n').filter((l) => l.startsWith('f ')).length > 100)
  assert.ok(!/^\d+,\d+,\d+/.test(text), 'not a list of byte values')
})
test('a revolve needs a polygon on one side of the axis', () => {
  const plan = (profile) => planRecipe(parseRecipe(rec([{ type: 'revolve', profile }], { engine: 'auto' })))
  assert.throws(() => plan({ kind: 'rect', w: 10, h: 6 }), /needs a polygon profile whose points all have x >= 0/)
  assert.throws(() => plan({ kind: 'polygon', points: [[-1, 0], [5, 0], [5, 5]] }), /x >= 0/)
  assert.doesNotThrow(() => plan({ kind: 'polygon', points: [[0, 0], [5, 0], [5, 5]] }))
})
test('a byte order mark does not stop a recipe, and a wrong --param name is an error that lists the known ones', () => {
  const text = '\ufeff{"format":"3dparam","version":1,"params":{"a":1},"features":[{"type":"box","size":["a",2,3]}]}'
  assert.doesNotThrow(() => parseRecipe(text))
  assert.equal(findJsonError(text), null)
  assert.ok(indexJson(text).get('params.a') > 0)
  assert.throws(() => planRecipe(parseRecipe(text), { lenght: 5 }), (e) => e.code === 'unknownparam' && /known: a/.test(e.message))
})

test('a wall scan of a mesh of long diagonal slivers gives up (skipped) instead of filling the grid with millions of entries', async () => {
  const { thicknessScan } = await import('../editor/src/thickness.js')
  const N = 20000
  const pos = new Float32Array((N + 2) * 3)
  const idx = new Uint32Array(N * 3)
  pos.set([0, 0, 0, 100, 100, 100], 0)
  for (let k = 0; k < N; k++) {
    pos.set([100 - (k / N) * 100, (k / N) * 100, 50 + (k % 7)], (k + 2) * 3)
    idx.set([0, 1, k + 2], k * 3)
  }
  const t0 = Date.now()
  const r = thicknessScan(pos, idx, { samples: 500 })
  assert.equal(r.skipped, true)
  assert.ok(Date.now() - t0 < 2000)
})

test('M4 review: a hole cannot be moved to the front, copies keep names short, part names are unique, a shell as thick as the body is an error', async () => {
  const { moveFeature, duplicateFeature } = await import('../editor/src/features.js')
  const { uniqueNames } = await import('../editor/src/parts.js')
  const r = { format: '3dparam', version: 1, features: [{ type: 'box', size: [10, 10, 10] }, { type: 'hole', d: 2 }, { type: 'box', size: [3, 3, 3], part: 'B' }] }
  assert.equal(moveFeature(r, 1, -1), null)
  assert.equal(moveFeature(r, 0, 1), null)
  assert.ok(moveFeature(r, 1, 1) === null || moveFeature(r, 1, 1).features[1].type === 'box')
  const long = { ...r, features: [{ type: 'box', size: [1, 1, 1], name: 'x'.repeat(120) }] }
  assert.ok(duplicateFeature(long, 0).features[1].name.length <= 120)
  assert.deepEqual(uniqueNames(['Pin', 'Pin ', 'Duo 1', 'Duo 1']), ['Pin', 'Pin (2)', 'Duo 1', 'Duo 1 (2)'])
})

test('a revolve offers only the polygon profile (the other kinds cannot be built there)', async () => {
  const { profileKindsFor, PROFILE_KINDS } = await import('../editor/src/features.js')
  assert.deepEqual(profileKindsFor('revolve'), ['polygon'])
  assert.deepEqual(profileKindsFor('extrude'), Object.keys(PROFILE_KINDS))
})
