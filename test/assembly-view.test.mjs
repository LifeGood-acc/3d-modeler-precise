// The assembly as the page shows it (src/assembly-view.js), the words of its pairs, and what the page needs around it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadManifold } from './load-manifold.mjs'
import { mkRecipe, near } from './helpers.mjs'
import { assembledParts, assemblyShape, explodeOffsets, misfitsOf, numbersOf, pairWords, partsList, partsOf, spotOf } from '../editor/src/assembly-view.js'
import { checkAssembly } from '../editor/src/assembly.js'
import { boundsOf } from '../editor/src/normals.js'
import { STRINGS } from '../editor/src/strings.js'
import { buildFromText } from '../tools/lib.mjs'

const M = await loadManifold()
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
/** A block, a pin in its middle and a cap turned upside down. */
const recipe = mkRecipe([
  { type: 'box', part: 'Block', size: [20, 20, 10] },
  { type: 'box', part: 'Pin', size: [4, 4, 10], at: [50, 0, 0] },
  { type: 'box', part: 'Cap', size: [10, 6, 2], at: [100, 0, 0] }
], { assembly: { instances: [
  { id: 'block', part: 'Block' },
  { id: 'pin', part: 'Pin', from: [50, 0, 0] },
  { id: 'cap', part: 'Cap', from: [100, 0, 0], at: [0, 0, 12], rotate: [180, 0, 90] }
] } })
const built = await buildFromText(JSON.stringify(recipe))
const box = (positions, from, count) => boundsOf(positions.slice(from, from + count))

test('the shape: every instance where it sits, one mesh, the triangles of each instance', () => {
  const s = assemblyShape(built.plan.assembly, built.partList)
  assert.deepEqual(s.counts, built.partList.map((p) => p.indices.length / 3))
  assert.equal(s.part.indices.length / 3, s.counts.reduce((a, b) => a + b))
  assert.equal(s.mask, null)
  const start = built.partList[0].positions.length + built.partList[1].positions.length
  const cap = box(s.part.positions, start, built.partList[2].positions.length)
  cap.min.forEach((v, k) => near(v, [-3, -5, 10][k], 1e-6))
  cap.max.forEach((v, k) => near(v, [3, 5, 12][k], 1e-6))
  assert.ok(s.part.indices.every((i) => i < s.part.positions.length / 3))
  assert.deepEqual(s.boxes.map((b) => b.min.length), [3, 3, 3])
})
test('it agrees with the fit check about where the parts are', () => {
  const { pairs } = checkAssembly(M, built.plan, built.partList)
  assert.deepEqual(pairs.map((p) => [p.a, p.b, p.state]), [['block', 'pin', 'overlap'], ['block', 'cap', 'contact'], ['pin', 'cap', 'contact']])
  const s = assemblyShape(built.plan.assembly, built.partList, { misfits: misfitsOf(built.plan.assembly.instances, pairs) })
  const [block, pin, cap] = s.counts
  assert.equal(s.mask.length, block + pin + cap)
  assert.ok(s.mask.slice(0, block + pin).every((v) => v === 1) && s.mask.slice(block + pin).every((v) => v === 0))
  const spot = spotOf(pairs[0], built.plan.assembly.instances, s.boxes)
  assert.deepEqual([spot.center, spot.mark], [[0, 0, 5], true])
  assert.deepEqual(spotOf(pairs[1], built.plan.assembly.instances, s.boxes).center, [0, 0, 6])
  assert.equal(spotOf(pairs[1], built.plan.assembly.instances, s.boxes).mark, false)
})
test('pulling apart: nothing moves at 0; parts move away from the middle, parts around the same middle move up one by one; the boxes stay', () => {
  const boxes = [{ min: [0, 0, 0], max: [10, 10, 10] }, { min: [0, 0, 10], max: [10, 10, 20] }]
  assert.deepEqual(explodeOffsets(boxes, 1), [[0, 0, -7.5], [0, 0, 7.5]])
  const same = explodeOffsets([boxes[0], { min: [4, 4, 0], max: [6, 6, 10] }], 1)
  assert.deepEqual(same[0], [0, 0, 0])
  assert.ok(same[1][2] > 10)
  const rest = assemblyShape(built.plan.assembly, built.partList)
  const apart = assemblyShape(built.plan.assembly, built.partList, { amount: 0.5 })
  assert.deepEqual(apart.boxes, rest.boxes)
  assert.deepEqual(apart.rest(), rest.part.positions)
  assert.equal(rest.rest(), rest.part.positions)
  assert.ok(boundsOf(apart.part.positions).size[2] > boundsOf(rest.part.positions).size[2] + 1)
})
test('to export: one part per instance, under its id, where it sits', () => {
  const { parts, size, part } = assembledParts(built.plan.assembly, built.partList)
  assert.deepEqual(parts.map((p) => p.name), ['block', 'pin', 'cap'])
  size.forEach((v, k) => near(v, [20, 20, 12][k], 1e-6))
  assert.equal(parts.reduce((n, p) => n + p.indices.length, 0), part.indices.length)
  parts.forEach((p, k) => {
    assert.deepEqual([...p.indices], [...built.partList[k].indices], 'the triangles of the part, counted from its own vertices')
    assert.equal(p.positions.length, built.partList[k].positions.length)
  })
  assert.equal(boundsOf(parts[2].positions).min[2], 10)
})
test('the parts list: how often each part is needed, also one the assembly does not use', () => {
  const twice = { instances: [{ part: 0 }, { part: 0 }, { part: 2 }], parts: ['Block', 'Pin', 'Cap'] }
  const list = partsList(twice, numbersOf(built), 1.24)
  assert.deepEqual(list.rows.map((r) => [r.name, r.count]), [['Block', 2], ['Pin', 0], ['Cap', 1]])
  assert.equal(list.pieces, 3)
  near(list.weight_g, (2 * 4000 + 120) / 1000 * 1.24, 1e-6)
  assert.deepEqual(numbersOf({ part: { name: 'One' }, analysis: { size_mm: [1, 2, 3], volume_mm3: 6 } }), [{ name: 'One', size_mm: [1, 2, 3], volume_mm3: 6 }])
})
test('the parts list names the only part by its own name, not by the recipe', async () => {
  const one = await buildFromText(JSON.stringify(mkRecipe([{ type: 'box', part: 'Foot', size: [10, 10, 10] }], { name: 'Table', assembly: { instances: [{ id: 'a', part: 'Foot' }, { id: 'b', part: 'Foot', at: [30, 0, 0] }] } })))
  assert.deepEqual(partsList(one.plan.assembly, numbersOf(one), 1).rows.map((r) => [r.name, r.count, r.weight_g]), [['Foot', 2, 1]])
})
test('a build with one part has no list: partsOf gives it all the same', () => {
  const one = { positions: [], indices: [] }
  assert.deepEqual(partsOf({ part: one }), [one])
  assert.equal(partsOf({ part: one, partList: [1, 2] }).length, 2)
})
test('the check tells its progress, pair by pair', () => {
  const heard = []
  checkAssembly(M, built.plan, built.partList, { onProgress: (done, total) => heard.push([done, total]) })
  assert.deepEqual(heard, [[0, 3], [1, 3], [2, 3]])
})
test('every state and every wish has words in both languages, with every number filled in', () => {
  const base = { a: 'lid', b: 'tub', overlap_mm3: 1.5, gap_mm: 0.2, searched_mm: 1, min: null, max: null, expect: null }
  const cases = [
    { state: 'overlap' }, { state: 'contact', gap_mm: 0 }, { state: 'contact', gap_mm: 0.02 }, { state: 'gap' }, { state: 'apart', gap_mm: null },
    { state: 'gap', expect: 'contact' }, { state: 'gap', expect: 'overlap' }, { state: 'gap', expect: 'gap', min: 0 }, { state: 'gap', expect: 'gap', max: 1 }, { state: 'gap', expect: 'gap', min: 0.1, max: 1 }
  ]
  const seen = new Set()
  for (const c of cases)
    for (const [key, args] of Object.values(pairWords({ ...base, ...c }, (v) => String(v)))) {
      seen.add(key)
      for (const lang of ['de', 'en']) {
        assert.ok(STRINGS[lang][key], `${lang}: ${key}`)
        for (const [, name] of STRINGS[lang][key].matchAll(/\{(\w+)\}/g)) assert.ok(args[name] !== undefined && args[name] !== '', `${key}: {${name}}`)
      }
    }
  assert.equal(seen.size, 11)
})
test('the texts of the switch exist, and the page has the bar in both of its copies', () => {
  for (const lang of ['de', 'en']) for (const k of ['layout_print', 'layout_print_tip', 'layout_assembly', 'layout_assembly_tip', 'fit_waiting', 'fit_running', 'fit_cancelled']) assert.ok(STRINGS[lang][k], `${lang}: ${k}`)
  for (const f of ['editor/index.html', 'editor/panel.html']) assert.match(read(f), /id="layout-bar"/)
})
