// The worker protocol (worker-handler.js) with the mesh kernel, in Node; the three-way merge; the review findings of M1. (The precise kernel's part is test/precise-handler.test.mjs.)
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadManifold, buildFromText } from '../tools/lib.mjs'
import { createHandler } from '../editor/src/worker-handler.js'
import { checkRecipe, planRecipe, parseRecipe, findCrossing } from '../editor/src/recipe.js'
import { buildPlan, analyze, toPart, resultOf } from '../editor/src/kernel-manifold.js'
import { mergeRecipeTexts } from '../editor/src/merge.js'
import { stringifyRecipe } from '../editor/src/params.js'
import { evaluate, ExprError } from '../editor/src/expr.js'
import { tplText } from './helpers.mjs'

const M = await loadManifold()
const tpl = tplText
const meshKernel = {
  engine: 'mesh',
  load: async () => ({ ok: 1 }),
  build(recipeObject) {
    const recipe = checkRecipe(recipeObject)
    const plan = planRecipe(recipe)
    const b = buildPlan(M, plan)
    try {
      const r = resultOf(M, b, recipe.name)
      return { plan, analysis: r.analysis, part: r.part, partList: r.partList, buildMs: 1, analyzeMs: 1, meshMs: 1, liveObjects: b.liveCount() }
    } finally {
      b.dispose()
    }
  }
}

test('handler: init, build, thin, thin without a build, unknown type, errors carry step/path/code', async () => {
  const h = createHandler(meshKernel)
  assert.equal((await h({ id: 1, type: 'init' })).reply.type, 'ready')
  assert.equal((await h({ id: 2, type: 'thin' })).reply.scan, null, 'thin before any build has nothing to scan')
  const built = (await h({ id: 3, type: 'build', recipe: JSON.parse(tpl('plate')) })).reply
  assert.equal(built.type, 'built')
  assert.equal(built.id, 3)
  assert.equal(built.analysis.triangles, 1000)
  assert.equal(built.steps.length, 3)
  assert.equal(built.steps[1].instances, 4)
  const thin = (await h({ id: 4, type: 'thin', minWall: 1.2 })).reply
  assert.equal(thin.type, 'thinned')
  assert.equal(thin.scan.hint, false)
  const bad = JSON.parse(tpl('plate'))
  bad.features[1].d = 'nope'
  const err = (await h({ id: 5, type: 'build', recipe: bad })).reply
  assert.deepEqual([err.type, err.step, err.path, err.code], ['error', 1, 'features[1].d', 'expr'])
  assert.equal((await h({ id: 6, type: 'thin' })).reply.scan, null, 'a failed build leaves nothing to scan')
  assert.equal((await h({ id: 7, type: 'nonsense' })).reply.message, 'internal error')
  assert.equal((await h({ id: 8, type: 'build', recipe: 'not an object' })).reply.type, 'error')
  assert.equal((await h({ id: 9, type: 'step' })).reply.type, 'error', 'the mesh kernel has no STEP')
})
const plan = (features, params) => planRecipe(parseRecipe(JSON.stringify({ format: '3dparam', version: 1, params, features })))
const poly = (points) => ({ type: 'extrude', h: 5, profile: { kind: 'polygon', points } })
test('polygons: clockwise is turned round, a line and a self-crossing are errors (review M1/M2)', () => {
  const ccw = [[0, 0], [10, 0], [10, 10], [0, 10]]
  const cw = [...ccw].reverse()
  for (const pts of [ccw, cw]) {
    const b = buildPlan(M, plan([poly(pts)]))
    assert.equal(analyze(M, b.manifold).volume_mm3, 500)
    b.dispose()
  }
  assert.throws(() => plan([poly([[0, 0], [5, 0], [10, 0]])]), /do not enclose an area|cross themselves/)
  assert.throws(() => plan([poly([[0, 0], [5, 0], [5, 0], [0, 0]])]), /do not enclose an area|cross themselves/)
  assert.throws(() => plan([poly([[0, 0], [10, 10], [10, 0], [0, 10]])]), /cross themselves/)
  assert.throws(() => plan([{ type: 'box', size: [5, 5, 5] }, poly([[0, 0], [10, 10], [10, 0], [0, 10]])]), (e) => e.step === 1 && e.code === 'polycross')
  assert.equal(findCrossing(ccw), null)
  assert.ok(findCrossing([[0, 0], [10, 0], [10, 10], [5, -5]]))
  assert.equal(plan([poly(cw)]).steps[0].shape.profile.points[0][0], 0, 'normalised to counter-clockwise')
})
test('a hole is moved by at[2], and sizes: a hole with z and a hole with at[2] agree', () => {
  const vol = (hole) => {
    const b = buildPlan(M, plan([{ type: 'box', size: [30, 30, 10] }, hole]))
    const v = analyze(M, b.manifold).volume_mm3
    b.dispose()
    return v
  }
  assert.ok(vol({ type: 'hole', d: 4, depth: 3 }) < 9000)
  assert.equal(vol({ type: 'hole', d: 4, depth: 3, at: [0, 0, 20] }), 9000, 'a tool moved above the plate cuts nothing')
  assert.ok(Math.abs(vol({ type: 'hole', d: 4, depth: 3, at: [0, 0, -4] }) - vol({ type: 'hole', d: 4, depth: 3, z: 6 })) < 1e-9)
})
test('expressions: 1E3, .5 and 5. are numbers; a wrong count of arguments is an error (review N9)', () => {
  assert.equal(evaluate('1E3'), 1000)
  assert.equal(evaluate('.5*2'), 1)
  assert.equal(evaluate('5.'), 5)
  assert.throws(() => evaluate('sqrt(4, 9)'), (e) => e instanceof ExprError && e.code === 'arity')
  assert.throws(() => evaluate('max()'), ExprError)
  assert.equal(evaluate('max(1, 5, 3)'), 5)
})
test('parameter unit is checked and shown', () => {
  assert.throws(() => parseRecipe('{"format":"3dparam","version":1,"params":{"a":{"value":1,"unit":"furlong"}},"features":[{}]}'), /unit must be one of/)
  assert.equal(parseRecipe('{"format":"3dparam","version":1,"params":{"a":{"value":1,"unit":"deg"}},"features":[{}]}').params.a.unit, 'deg')
})

const base = { format: '3dparam', version: 1, params: { a: 10, b: { value: 20, label: 'B' }, c: 30 }, features: [{ type: 'box', size: ['a', 'b', 'c'] }] }
const T = (o) => stringifyRecipe(o)
test('merge: parameters by name; one-sided changes are taken, conflicts go to the outside', () => {
  const mine = structuredClone(base); mine.params.a = 11
  const outside = structuredClone(base); outside.params.b.value = 21; outside.params.d = 40
  const merged = JSON.parse(mergeRecipeTexts(T(base), T(outside), T(mine)))
  assert.equal(merged.params.a, 11, 'mine')
  assert.equal(merged.params.b.value, 21, 'theirs')
  assert.equal(merged.params.d, 40, 'their new one')
  assert.equal(merged.params.c, 30)
  // both changed the same one: the file wins
  const m2 = structuredClone(base); m2.params.a = 99
  const o2 = structuredClone(base); o2.params.a = 55
  assert.equal(JSON.parse(mergeRecipeTexts(T(base), T(o2), T(m2))).params.a, 55)
  // a parameter I added and one I removed
  const base2 = structuredClone(base); base2.params.spare = 1
  const m3 = structuredClone(base2); m3.params.e = 5; delete m3.params.spare
  const merged3 = JSON.parse(mergeRecipeTexts(T(base2), T(base2), T(m3)))
  assert.equal(merged3.params.e, 5)
  assert.ok(!('spare' in merged3.params))
  // a merge that would be broken (I removed c, an outside step uses it) gives the file, not a broken recipe
  const m3b = structuredClone(base); delete m3b.params.c
  const o3b = structuredClone(base); o3b.features.push({ type: 'cylinder', d: 'c', h: 3 })
  assert.equal(mergeRecipeTexts(T(base), T(o3b), T(m3b)), T(o3b))
  const rename = structuredClone(base); rename.params.L = rename.params.a; delete rename.params.a; rename.features[0].size[0] = 'L'
  const o3c = structuredClone(base); o3c.features.push({ type: 'cylinder', d: 'a', h: 3 })
  assert.equal(mergeRecipeTexts(T(base), T(o3c), T(rename)), T(o3c), 'a rename the outside change does not know about')
  // features: mine only / theirs only / both
  const m4 = structuredClone(base); m4.features.push({ type: 'cylinder', d: 5, h: 5 })
  assert.equal(JSON.parse(mergeRecipeTexts(T(base), T(base), T(m4))).features.length, 2)
  const o4 = structuredClone(base); o4.features.push({ type: 'sphere', d: 5 })
  const bothF = JSON.parse(mergeRecipeTexts(T(base), T(o4), T(m4)))
  assert.equal(bothF.features[1].type, 'sphere', 'both changed the features: the file wins')
  // an outside text that is not a recipe wins, as does a missing base
  assert.equal(mergeRecipeTexts(T(base), '{ half', T(base)), '{ half')
  assert.equal(mergeRecipeTexts('', T(base), T(m4)), T(base))
})

test('several parts: each part is built on its own, numbers add up, exports carry one object per part', async () => {
  const r = JSON.parse(tpl('enclosure'))
  const res = await buildFromText(JSON.stringify(r))
  assert.equal(res.partList.length, 2)
  assert.deepEqual(res.partList.map((p) => p.name), ['Tub', 'Lid'])
  assert.equal(res.analysis.perPart.length, 2)
  assert.equal(res.analysis.parts, 2)
  assert.ok(Math.abs(res.analysis.perPart[0].volume_mm3 + res.analysis.perPart[1].volume_mm3 - res.analysis.volume_mm3) < 1e-9)
  assert.ok(Math.abs(res.analysis.volume_mm3 - (70 * 45 * 28 - 65.2 * 40.2 * 25.6 + 70 * 45 * 2.4)) < 1e-6)
  assert.equal(res.part.indices.length / 3, res.analysis.triangles, 'the merged mesh is all of them')
  const { exportFormat } = await import('../tools/lib.mjs')
  const xml = new TextDecoder().decode(await exportFormat('stl', res.partList)).length // writes
  assert.ok(xml > 0)
  const glb = await exportFormat('glb', res.partList)
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true))))
  assert.equal(json.meshes.length, 2, 'two meshes in the GLB')
  assert.deepEqual(json.nodes.map((n) => n.name), ['Tub', 'Lid'])
  // a part that starts with a cut is an error that names the part
  r.features.splice(2, 0, { type: 'hole', d: 3, part: 'Screws' })
  assert.throws(() => planRecipe(parseRecipe(JSON.stringify(r))), /first feature of part "Screws" must add material/)
  // unnamed features build one part named like the recipe
  const one = await buildFromText(tpl('plate'))
  assert.equal(one.partList.length, 1)
  assert.equal(one.partList[0].name, 'Plate with holes')
  assert.equal(one.analysis.perPart, undefined)
})
