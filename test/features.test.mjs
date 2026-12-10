import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ADDABLE, newFeature, addFeature, removeFeature, moveFeature, duplicateFeature, setAtPath, formOf, summarize, DEFAULT_PROFILE } from '../editor/src/features.js'
import { parseRecipe, planRecipe, MAX_FEATURES } from '../editor/src/recipe.js'
import { buildFromText } from '../tools/lib.mjs'
import { edition } from '../editor/src/edition.js'
import { isNotice } from '../editor/src/recipe.js'
import { tpl } from './helpers.mjs'

const plate = () => tpl('plate')
const text = (r) => JSON.stringify(r)

test('every addable step is a valid step as it comes (it builds after a box)', async () => {
  for (const type of ADDABLE) {
    const base = { format: '3dparam', version: 1, engine: type === 'fillet' || type === 'chamfer' || type === 'shell' ? 'precise' : 'auto', features: [{ type: 'box', size: [40, 40, 20] }] }
    const res = addFeature(base, newFeature(type))
    assert.equal(res.index, 1)
    if (!edition.precise && (type === 'fillet' || type === 'chamfer' || type === 'shell')) {
      // the small edition lists these steps but cannot calculate them: it says so with the notice
      await assert.rejects(buildFromText(text(res.recipe)), (e) => isNotice(e) && e.step === 1, type)
      continue
    }
    const out = await buildFromText(text(res.recipe))
    assert.equal(out.analysis.watertight, true, type)
    out.dispose && out.dispose()
  }
})
test('adding: the very first step must be a solid; a hole or modifier goes to the end instead; the limit holds', () => {
  const r = plate()
  assert.equal(addFeature(r, newFeature('hole'), -1).index, 3)
  const first = addFeature({ ...r, features: [] }, newFeature('box'), -1)
  assert.equal(first.index, 0)
  const two = addFeature(r, newFeature('sphere'), 0)
  assert.equal(two.index, 1, 'after step 0')
  assert.equal(addFeature(r, newFeature('hole'), -2).index, 3)
  const many = { ...r, features: Array.from({ length: MAX_FEATURES }, () => newFeature('box')) }
  assert.equal(addFeature(many, newFeature('box')), null)
})
test('removing, moving, duplicating: new recipe objects, the original is untouched, the last step cannot be removed', () => {
  const r = plate()
  const removed = removeFeature(r, 1)
  assert.equal(removed.features.length, 2)
  assert.equal(r.features.length, 3)
  assert.equal(removeFeature({ ...r, features: [r.features[0]] }, 0), null)
  const moved = moveFeature(r, 2, -1)
  assert.deepEqual(moved.features.map((f) => f.type), ['box', 'extrude', 'hole'])
  assert.equal(moveFeature(r, 0, -1), null)
  assert.equal(moveFeature(r, 2, 1), null)
  const dup = duplicateFeature(r, 1)
  assert.equal(dup.features[2].name, '4 holes 2')
  assert.equal(dup.features[1].name, '4 holes')
})
test('setAtPath sets and removes deep values without touching the original', () => {
  const r = plate()
  const a = setAtPath(r, ['features', 0, 'size', 2], 9)
  assert.equal(a.features[0].size[2], 9)
  assert.equal(r.features[0].size[2], 'thickness')
  const b = setAtPath(r, ['features', 1, 'pattern', 'n', 0], 3)
  assert.equal(b.features[1].pattern.n[0], 3)
  const c = setAtPath(r, ['features', 1, 'pattern'], undefined)
  assert.equal('pattern' in c.features[1], false)
  const d = setAtPath(r, ['features', 0, 'mirror'], 'x')
  assert.equal(d.features[0].mirror, 'x')
  const e = setAtPath(r, ['features', 0, 'counterbore', 'd'], 8)
  assert.equal(e.features[0].counterbore.d, 8, 'missing objects on the way are made')
  assert.throws(() => setAtPath(r, ['features', 0, '__proto__', 'x'], 1), /bad path/)
  assert.throws(() => setAtPath(r, ['constructor', 'prototype', 'x'], 1), /bad path/)
  assert.equal(({}).x, undefined, 'no prototype pollution')
})
test('form data and summaries cover every type', () => {
  for (const type of ADDABLE) {
    const f = formOf(type)
    assert.ok(f.fields.length > 0, type)
    assert.ok(summarize(newFeature(type)).length > 0, type)
  }
  assert.equal(formOf('fillet').placement, false)
  assert.equal(formOf('hole').op, false)
  assert.equal(formOf('box').op, true)
  assert.equal(summarize({ type: 'box', size: [1, 'w', 3] }), '1 × w × 3')
  for (const p of Object.values(DEFAULT_PROFILE)) assert.doesNotThrow(() => planRecipe(parseRecipe(text({ format: '3dparam', version: 1, features: [{ type: 'extrude', h: 2, profile: p }] }))), p.kind)
})
