// The decisions of the Features form (src/form-logic.js), tested without a browser.
import test from 'node:test'
import assert from 'node:assert/strict'
import { numberEdit, vectorEdit, edgeRuleEdit, completeLinearPattern, newPattern, newCounter, depthFor, isThrough, listRow, valueAt, isValidInput } from '../editor/src/form-logic.js'
import { evaluate } from '../editor/src/expr.js'

const recipe = () => ({ format: '3dparam', version: 1, params: { L: 40 }, features: [{ type: 'box', size: [10, 20, 30] }, { type: 'fillet', radius: 1, edges: ['top', 'bottom'] }, { type: 'hole', d: 3, depth: 'through', at: [1, 2, 0], pattern: { kind: 'linear', d: [5, 5] } }] })
const check = (v) => evaluate(v, { L: 40 })

test('number field: a number commits with a group per path; text is an expression; "12,5" is 12.5', () => {
  const r = recipe()
  const a = numberEdit(r, ['features', 0, 'size', 1], '25', { final: false, check })
  assert.equal(a.kind, 'commit')
  assert.deepEqual(a.recipe.features[0].size, [10, 25, 30])
  assert.equal(a.group, 'f:features.0.size.1')
  assert.deepEqual(r.features[0].size, [10, 20, 30], 'the old recipe is not changed')
  assert.equal(numberEdit(r, ['features', 1, 'radius'], '2,5', { final: true, check }).recipe.features[1].radius, 2.5)
  assert.equal(numberEdit(r, ['features', 1, 'radius'], 'L/10', { final: false, check }).recipe.features[1].radius, 'L/10')
})
test('number field: a half-typed expression marks the field while typing and is still written when you leave it', () => {
  const r = recipe()
  assert.equal(numberEdit(r, ['features', 1, 'radius'], 'L/', { final: false, check }).kind, 'invalid')
  assert.equal(numberEdit(r, ['features', 1, 'radius'], 'nope', { final: false, check }).kind, 'invalid')
  assert.equal(numberEdit(r, ['features', 1, 'radius'], 'L/', { final: true, check }).kind, 'commit', 'the recipe check explains it, as before')
})
test('number field: empty removes an optional value on leave, restores a required one, and does nothing while typing', () => {
  const r = recipe()
  const p = ['features', 2, 'd']
  assert.equal(numberEdit(r, p, '  ', { final: false, check }).kind, 'none')
  assert.equal(numberEdit(r, p, '', { final: true, check }).kind, 'rerender')
  const opt = numberEdit(r, p, '', { final: true, optional: true, check })
  assert.equal(opt.kind, 'commit')
  assert.equal('d' in opt.recipe.features[2], false)
})
test('vector field: sets one component, keeps the others, and an all-zero vector is removed', () => {
  const r = recipe()
  const a = vectorEdit(r, ['features', 2], 'at', [1, 2, 0], 2, '7', { final: true, check })
  assert.deepEqual(a.recipe.features[2].at, [1, 2, 7])
  assert.equal(a.group, 'f:at')
  const z = vectorEdit({ ...r, features: [{ type: 'box', size: [1, 1, 1], at: [4, 0, 0] }] }, ['features', 0], 'at', [4, 0, 0], 0, '0', { final: true, check })
  assert.equal('at' in z.recipe.features[0], false)
  assert.deepEqual(vectorEdit(r, ['features', 0], 'rotate', undefined, 1, '90', { final: true, check }).recipe.features[0].rotate, [0, 90, 0])
  assert.equal(vectorEdit(r, ['features', 0], 'at', [0, 0, 0], 0, '1+', { final: false, check }).kind, 'invalid')
  assert.equal(vectorEdit(r, ['features', 0], 'at', [0, 0, 0], 0, '', { final: true, check }).kind, 'rerender')
})
test('edge rules: table order, one rule is a word, the last rule cannot be cleared', () => {
  const r = recipe()
  const p = ['features', 1, 'edges']
  assert.deepEqual(edgeRuleEdit(r, p, ['top', 'bottom'], 'all', true).recipe.features[1].edges.sort(), ['all', 'bottom', 'top'])
  assert.equal(edgeRuleEdit(r, p, ['top', 'bottom'], 'bottom', false).recipe.features[1].edges, 'top')
  assert.equal(edgeRuleEdit(r, p, 'top', 'top', false).kind, 'rerender')
  assert.equal(edgeRuleEdit(r, p, 'top', 'bottom', true).group, 'f:edges')
})
test('a linear pattern without n shows one copy each way and is completed', () => {
  const r = recipe()
  assert.deepEqual(completeLinearPattern(r, 2).features[2].pattern.n, [1, 1])
  assert.equal(completeLinearPattern(r, 0), r)
  const full = { ...r, features: [{ ...r.features[2], pattern: { kind: 'linear', n: [3, 2], d: [5, 5] } }] }
  assert.equal(completeLinearPattern(full, 0), full)
})
test('starting values: patterns, counterbore, countersink, depth', () => {
  assert.deepEqual(newPattern('linear'), { kind: 'linear', n: [2, 1], d: [10, 10] })
  assert.deepEqual(newPattern('circular'), { kind: 'circular', n: 6 })
  assert.equal(newPattern(''), undefined)
  assert.deepEqual(newCounter('counterbore', true), { d: 8, depth: 3 })
  assert.deepEqual(newCounter('countersink', true), { d: 6, angle: 90 })
  assert.equal(newCounter('countersink', false), undefined)
  assert.equal(depthFor('through'), undefined)
  assert.equal(depthFor('blind'), 5)
  assert.equal(isThrough({}), true)
  assert.equal(isThrough({ depth: 'through' }), true)
  assert.equal(isThrough({ depth: 4 }), false)
})
test('list row: holes cut, modifiers modify, an op is kept, instances only above one', () => {
  assert.equal(listRow({ type: 'hole' }).op, 'cut')
  assert.equal(listRow({ type: 'fillet' }).op, 'modify')
  assert.equal(listRow({ type: 'box', op: 'intersect' }).op, 'intersect')
  assert.equal(listRow({ type: 'box' }).op, 'add')
  assert.equal(listRow(null).op, 'add')
  assert.equal(listRow({ type: 'box', part: 'Lid' }, { instances: 4 }).instances, 4)
  assert.equal(listRow({ type: 'box' }, { instances: 1 }).instances, 0)
  assert.equal(listRow({ type: 'box', part: 'Lid' }).part, 'Lid')
})
test('valueAt and isValidInput', () => {
  const r = recipe()
  assert.equal(valueAt(r, ['features', 0, 'size', 2]), 30)
  assert.equal(valueAt(r, ['features', 9, 'x']), undefined)
  assert.equal(isValidInput(3, check), true)
  assert.equal(isValidInput('L*2', check), true)
  assert.equal(isValidInput('L*', check), false)
})
import { printLimitEdit } from '../editor/src/form-logic.js'
test('emptying an optional field leaves the focus alone (no refocus), a typed value keeps it', () => {
  const r = recipe()
  assert.equal(numberEdit(r, ['features', 2, 'd'], '', { final: true, optional: true, check }).refocus, false)
  assert.equal(numberEdit(r, ['features', 2, 'd'], '4', { final: true, check }).refocus, undefined)
})
test('Check tab limits: wall 0 to 20 mm, overhang 10 to 80 degrees, edges included, anything else puts the old value back', () => {
  const r = recipe()
  for (const [k, ok, bad] of [['minWall', ['0', '20', '1,5'], ['-0.1', '20.1', 'abc', '']], ['overhang', ['10', '80', '45'], ['9.9', '80.1', 'x']]]) {
    for (const v of ok) assert.equal(printLimitEdit(r, k, v).kind, 'commit', `${k} ${v}`)
    for (const v of bad) assert.equal(printLimitEdit(r, k, v).kind, 'rerender', `${k} ${v}`)
  }
  const c = printLimitEdit({ ...r, print: { material: 'PETG' } }, 'minWall', '2')
  assert.deepEqual(c.recipe.print, { material: 'PETG', minWall: 2 })
  assert.equal(c.group, 'print')
})
