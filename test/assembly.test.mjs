// The assembly: the format (reader, schema, merge, change notice), the fit check (src/assembly.js) and the command line.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadManifold } from './load-manifold.mjs'
import { mkRecipe, near, tpl, tplText } from './helpers.mjs'
import { ASSEMBLY_KEYS, EXPECTS, INSTANCE_KEYS, MAX_ASSEMBLY_INSTANCES, PAIR_KEYS, RecipeError, parseRecipe, planRecipe } from '../editor/src/recipe.js'
import { checkAssembly, fitMessage, placementOf } from '../editor/src/assembly.js'
import { diffRecipes } from '../editor/src/diff.js'
import { mergeRecipeTexts } from '../editor/src/merge.js'
import { stringifyRecipe } from '../editor/src/params.js'
import { explain } from '../editor/src/strings.js'
import { buildFromText } from '../tools/lib.mjs'
import { recipeSchema } from '../tools/schema.mjs'

const M = await loadManifold()
const root = fileURLToPath(new URL('..', import.meta.url))

/** The enclosure template put together; `lid` changes the lid's instance, `pairs` the wanted fits. */
const enclosure = ({ lid = {}, pairs, ...extra } = {}) => ({
  ...tpl('enclosure'),
  assembly: {
    instances: [
      { id: 'tub', part: 'Tub', from: ['-(L/2 + 12)', 0, 0] },
      { id: 'lid', part: 'Lid', from: ['L/2 + 12', 0, 0], at: [0, 0, 'H'], ...lid }
    ],
    ...(pairs ? { pairs } : {})
  },
  ...extra
})
const fit = async (recipe, options) => (await buildFromText(JSON.stringify(recipe), options)).assembly
const only = (result) => {
  assert.equal(result.pairs.length, 1)
  return result.pairs[0]
}
/** Two blocks modelled apart; `b` is the instance of the second one. */
const blocks = (a, b, inst = {}, pairs) => mkRecipe(
  [{ type: 'box', part: 'A', size: a }, { type: 'box', part: 'B', size: b, at: [500, 0, 0] }],
  { assembly: { instances: [{ id: 'a', part: 'A', ...(inst.a || {}) }, { id: 'b', part: 'B', from: [500, 0, 0], ...(inst.b || {}) }], ...(pairs ? { pairs } : {}) } }
)

test('a recipe without an assembly has none in its plan and no fit result', async () => {
  assert.equal(planRecipe(tpl('enclosure')).assembly, null)
  assert.equal((await buildFromText(tplText('enclosure'))).assembly, undefined)
})
test('an assembly changes neither the parts nor the numbers of the print layout', async () => {
  const plain = await buildFromText(tplText('enclosure'))
  const put = await buildFromText(JSON.stringify(enclosure()))
  assert.deepEqual(put.analysis, plain.analysis)
  assert.deepEqual(put.partList, plain.partList)
})
test('expressions of the assembly are evaluated with the parameters', () => {
  const p = planRecipe(enclosure({ pairs: [{ a: 'lid', b: 'tub', expect: 'gap', min: 'wall/24', max: 1 }] }), { H: 40 }).assembly
  assert.deepEqual(p.instances[1], { id: 'lid', part: 1, from: [47, 0, 0], at: [0, 0, 40], rotate: [0, 0, 0] })
  near(p.pairs[0].min, 0.1)
  assert.deepEqual([p.pairs[0].a, p.pairs[0].b, p.pairs[0].max, p.pairs[0].path], [1, 0, 1, 'assembly.pairs[0]'])
})
test('the steps without a part name are the part of an instance without "part"', () => {
  const r = mkRecipe([{ type: 'box', size: [1, 1, 1] }], { assembly: { instances: [{ id: 'x' }] } })
  assert.equal(planRecipe(r).assembly.instances[0].part, 0)
})

const broken = [
  ['asmobj', 'assembly', []],
  ['asmkey', 'assembly.joints', { instances: [{ id: 'a', part: 'Tub' }], joints: [] }],
  ['asminstances', 'assembly.instances', {}],
  ['asminstances', 'assembly.instances', { instances: [] }],
  ['asminstances', 'assembly.instances', { instances: Array.from({ length: MAX_ASSEMBLY_INSTANCES + 1 }, (_, i) => ({ id: 'n' + i, part: 'Tub' })) }],
  ['asmentry', 'assembly.instances[0]', { instances: [null] }],
  ['asmkey', 'assembly.instances[0].pos', { instances: [{ id: 'a', part: 'Tub', pos: [0, 0, 0] }] }],
  ['asmid', 'assembly.instances[0].id', { instances: [{ part: 'Tub' }] }],
  ['asmdup', 'assembly.instances[1].id', { instances: [{ id: 'a', part: 'Tub' }, { id: 'a', part: 'Lid' }] }],
  ['asmpart', 'assembly.instances[0].part', { instances: [{ id: 'a', part: 'Tubb' }] }],
  ['asmnopart', 'assembly.instances[0]', { instances: [{ id: 'a' }] }],
  ['asmvec', 'assembly.instances[0].at', { instances: [{ id: 'a', part: 'Tub', at: [1, 2] }] }],
  ['asmvalue', 'assembly.instances[0].at[2]', { instances: [{ id: 'a', part: 'Tub', at: [0, 0, 'nope'] }] }],
  ['asmvalue', 'assembly.instances[0].at[0]', { instances: [{ id: 'a', part: 'Tub', at: [1e6, 0, 0] }] }]
]
const two = { instances: [{ id: 'a', part: 'Tub' }, { id: 'b', part: 'Lid' }] }
const brokenPairs = [
  ['asmpairs', 'assembly.pairs', {}],
  ['asmentry', 'assembly.pairs[0]', ['a']],
  ['asmkey', 'assembly.pairs[0].c', [{ a: 'a', b: 'b', expect: 'contact', c: 1 }]],
  ['asmref', 'assembly.pairs[0].b', [{ a: 'a', b: 'x', expect: 'contact' }]],
  ['asmself', 'assembly.pairs[0].b', [{ a: 'a', b: 'a', expect: 'contact' }]],
  ['asmpairdup', 'assembly.pairs[1]', [{ a: 'a', b: 'b', expect: 'contact' }, { a: 'b', b: 'a', expect: 'overlap' }]],
  ['asmexpect', 'assembly.pairs[0].expect', [{ a: 'a', b: 'b' }]],
  ['asmgapneeds', 'assembly.pairs[0]', [{ a: 'a', b: 'b', expect: 'gap' }]],
  ['asmgaponly', 'assembly.pairs[0].min', [{ a: 'a', b: 'b', expect: 'contact', min: 1 }]],
  ['asmgaprange', 'assembly.pairs[0].max', [{ a: 'a', b: 'b', expect: 'gap', max: 6 }]],
  ['asmgaporder', 'assembly.pairs[0].min', [{ a: 'a', b: 'b', expect: 'gap', min: 2, max: 1 }]]
].map(([code, path, pairs]) => [code, path, { ...two, pairs }])
for (const [code, path, assembly] of [...broken, ...brokenPairs])
  test(`error ${code} at ${path}, with a German sentence`, () => {
    let error = null
    try {
      planRecipe(parseRecipe(JSON.stringify({ ...tpl('enclosure'), assembly })))
    } catch (e) {
      error = e
    }
    assert.ok(error instanceof RecipeError, String(error))
    assert.deepEqual([error.code, error.path, error.step], [code, path, -1])
    const german = explain('de', error)
    assert.notEqual(german, error.message)
    assert.ok(!/\{\w+\}/.test(german), german)
  })
test('prototype names are ordinary ids', () => {
  const p = planRecipe(parseRecipe(JSON.stringify({ ...tpl('enclosure'), assembly: { instances: [{ id: 'constructor', part: 'Tub' }, { id: '__proto__', part: 'Lid' }], pairs: [{ a: '__proto__', b: 'constructor', expect: 'overlap' }] } })))
  assert.deepEqual([p.assembly.pairs[0].a, p.assembly.pairs[0].b], [1, 0])
})
test('the schema and the format document have every key and every expectation of the reader', () => {
  const s = recipeSchema().properties.assembly
  assert.deepEqual(Object.keys(s.properties), ASSEMBLY_KEYS)
  assert.deepEqual(Object.keys(s.properties.instances.items.properties), INSTANCE_KEYS)
  assert.deepEqual(Object.keys(s.properties.pairs.items.properties), PAIR_KEYS)
  assert.deepEqual(s.properties.pairs.items.properties.expect.enum, EXPECTS)
  const doc = readFileSync(join(root, 'docs/FORMAT.md'), 'utf8')
  for (const k of [...ASSEMBLY_KEYS, ...INSTANCE_KEYS, ...PAIR_KEYS, ...EXPECTS]) assert.ok(doc.includes('`' + k + '`'), k)
})

// ----- merge and notice -----
const withAssembly = (change) => {
  const r = enclosure({ pairs: [{ a: 'lid', b: 'tub', expect: 'contact' }] })
  change && change(r)
  return stringifyRecipe(r)
}
test('merge: my assembly survives when an agent changes a parameter at the same time, and the other way round', () => {
  const base = withAssembly()
  const mine = withAssembly((r) => (r.assembly.instances[1].at = [0, 0, 'H + 1']))
  const agent = withAssembly((r) => (r.params.L.value = 90))
  for (const text of [mergeRecipeTexts(base, agent, mine), mergeRecipeTexts(base, mine, agent)]) {
    const r = parseRecipe(text)
    assert.equal(r.params.L.value, 90)
    assert.deepEqual(r.assembly.instances[1].at, [0, 0, 'H + 1'])
  }
})
test('merge: both change the assembly: by id and by pair, the outside wins the same entry', () => {
  const base = withAssembly()
  const mine = withAssembly((r) => {
    r.assembly.instances[1].at = [0, 0, 'H + 1']
    r.assembly.instances.push({ id: 'spare', part: 'Lid', at: [200, 0, 0] })
    r.assembly.pairs = []
  })
  const agent = withAssembly((r) => {
    r.assembly.instances.reverse()
    r.assembly.instances[1].rotate = [0, 0, 90] // the tub, which I left alone
    r.assembly.pairs[0] = { a: 'tub', b: 'lid', expect: 'gap', max: 2 } // the same pair the other way round
  })
  const { assembly } = parseRecipe(mergeRecipeTexts(base, agent, mine))
  assert.deepEqual(assembly.instances.map((i) => i.id), ['lid', 'tub', 'spare'])
  assert.deepEqual(assembly.instances[0].at, [0, 0, 'H + 1'])
  assert.deepEqual(assembly.instances[1].rotate, [0, 0, 90])
  assert.deepEqual(assembly.pairs, [{ a: 'tub', b: 'lid', expect: 'gap', max: 2 }])
})
test('merge: an instance I removed stays when the agent uses it in a pair, and my other changes are kept', () => {
  const base = withAssembly((r) => delete r.assembly.pairs)
  const mine = withAssembly((r) => { r.assembly.instances.pop(); delete r.assembly.pairs; r.params.L.value = 90 }) // I remove the lid ...
  const agent = withAssembly() // ... the agent adds a pair with it
  const merged = parseRecipe(mergeRecipeTexts(base, agent, mine))
  assert.deepEqual(merged.assembly, parseRecipe(agent).assembly)
  assert.equal(merged.params.L.value, 90)
})
test('merge: my pair goes when the agent removed one of its instances', () => {
  const base = withAssembly((r) => delete r.assembly.pairs)
  const agent = withAssembly((r) => { r.assembly.instances.pop(); delete r.assembly.pairs })
  assert.deepEqual(parseRecipe(mergeRecipeTexts(base, agent, withAssembly())).assembly, parseRecipe(agent).assembly)
})
test('merge: both add an assembly to a recipe that had none', () => {
  const base = tplText('enclosure')
  const mine = withAssembly((r) => { r.assembly.instances[1].id = 'my lid'; r.assembly.pairs[0].a = 'my lid' })
  const { assembly } = parseRecipe(mergeRecipeTexts(base, withAssembly(), mine))
  assert.deepEqual(assembly.instances.map((i) => i.id), ['tub', 'lid', 'my lid'])
  assert.deepEqual(assembly.pairs.map((p) => p.a), ['lid', 'my lid'])
})
test('the notice names a changed assembly', () => {
  assert.deepEqual(diffRecipes(tpl('enclosure'), enclosure()), [{ kind: 'other', field: 'assembly' }])
})

// ----- the fit check -----
test('the lid on the tub touches; it follows the height; a fixed height is an overlap with its place', async () => {
  assert.equal(only(await fit(enclosure())).state, 'contact')
  assert.equal(only(await fit(enclosure(), { overrides: { H: 40 } })).state, 'contact')
  const r = await fit(enclosure({ lid: { at: [0, 0, 28] } }), { overrides: { H: 40 } })
  const p = only(r)
  assert.deepEqual([r.ok, p.ok, p.state, p.path], [false, false, 'overlap', 'assembly.instances[1]'])
  near(p.overlap_mm3, (70 * 45 - 65.2 * 40.2) * 2.4, 1e-4) // the ring of the wall, as high as the lid
  assert.deepEqual(p.at_mm.map(Math.round), [0, 0, 29])
  assert.match(fitMessage(p), /^tub and lid overlap by 1269\.5\d* mm3 near \[.*\], expected no overlap$/)
})
test('a turned lid (upside down) still lies flush', async () => {
  assert.equal(only(await fit(enclosure({ lid: { rotate: [180, 0, 0], at: [0, 0, 'H + lid'] } }))).state, 'contact')
})
test('what is expected decides: contact, gap with min and max, overlap', async () => {
  const at = async (z, pair) => only(await fit(enclosure({ lid: { at: [0, 0, z] }, pairs: [{ a: 'lid', b: 'tub', ...pair }] })))
  const table = [
    ['H', { expect: 'contact' }, true, 'contact'],
    ['H + 0.3', { expect: 'contact' }, false, 'gap'],
    ['H + 0.3', { expect: 'gap', min: 0.2, max: 0.4 }, true, 'gap'],
    ['H + 0.3', { expect: 'gap', min: 0.3 }, true, 'gap'], // exactly the limit
    ['H + 0.3', { expect: 'gap', min: 0.35 }, false, 'gap'],
    ['H + 0.3', { expect: 'gap', max: 0.25 }, false, 'gap'],
    ['H - 1', { expect: 'gap', min: 0 }, false, 'overlap'],
    ['H + 9', { expect: 'gap', min: 5 }, true, 'apart'],
    ['H + 9', { expect: 'gap', max: 5 }, false, 'apart'],
    ['H + 5.5', { expect: 'gap', min: 1, max: 5 }, false, 'gap'],
    ['H - 1', { expect: 'overlap' }, true, 'overlap'],
    ['H', { expect: 'overlap' }, false, 'contact'],
    ['H + 50', { expect: 'contact' }, false, 'apart']
  ]
  for (const [z, pair, ok, state] of table) {
    const p = await at(z, pair)
    assert.deepEqual([p.ok, p.state], [ok, state], `${z} ${JSON.stringify(pair)}: ${fitMessage(p)}`)
  }
})
test('a part inside another one is an overlap; pairs far apart are only counted', async () => {
  assert.equal(only(await fit(blocks([20, 20, 20], [5, 5, 5], { b: { at: [0, 0, 7] } }))).overlap_mm3, 125)
  const r = await fit(blocks([20, 20, 20], [5, 5, 5], { b: { at: [100, 0, 0] } }))
  assert.deepEqual([r.ok, r.pairs, r.not_near], [true, [], 1])
})
test('flush faces are never an overlap: 200 heights that 32-bit floats cannot hold, straight and turned', async () => {
  for (let k = 0; k < 200; k++) {
    const h = +(20 + k * 0.37).toFixed(2)
    const rotate = k % 2 ? [k * 7.3, k * 13.7, k * 3.1] : [0, 0, 0]
    const { r } = placementOf({ from: [0, 0, 0], at: [0, 0, 0], rotate })
    const p = only(await fit(blocks([70, 45, h], [70, 45, 2.4], { a: { rotate }, b: { rotate, at: r.map((row) => row[2] * h) } })))
    assert.equal(p.state, 'contact', `height ${h}, turned ${rotate}: ${fitMessage(p)}`)
  }
})
test('a small real overlap on a large flush face is found, straight and turned', async () => {
  for (const rotate of [[0, 0, 0], [13, 47, 81]]) {
    const { r } = placementOf({ from: [0, 0, 0], at: [0, 0, 0], rotate })
    const recipe = blocks([300, 300, 127.3], [300, 300, 2.4], { a: { rotate }, b: { rotate, at: r.map((row) => row[2] * 127.3) } })
    recipe.features.push({ type: 'box', part: 'B', size: [1, 1, 1], at: [503, 5, -1] })
    const p = only(await fit(recipe))
    assert.equal(p.state, 'overlap', `turned ${rotate}: ${fitMessage(p)}`)
    near(p.overlap_mm3, 1, 0.01)
  }
})
test('a closed film of noise around a ball that fills its cavity is contact, a real one an overlap', async () => {
  const ball = (d, ...more) => mkRecipe([
    { type: 'box', part: 'Shell', size: [40, 40, 40] },
    { type: 'sphere', part: 'Shell', op: 'cut', d: 20, at: [0, 0, 20] },
    { type: 'sphere', part: 'Ball', d, at: [100, 0, 20] },
    ...more
  ], { assembly: { instances: [{ id: 'shell', part: 'Shell' }, { id: 'ball', part: 'Ball', from: [100, 0, 0] }] } })
  assert.equal(only(await fit(ball(20.0004))).state, 'contact')
  const p = only(await fit(ball(20.2)))
  assert.equal(p.state, 'overlap')
  assert.ok(p.overlap_mm3 > 100 && p.overlap_mm3 < 130, String(p.overlap_mm3)) // 4 pi r² * 0.1 = 126, less for the polygon
  assert.ok(Math.abs(Math.hypot(p.at_mm[0], p.at_mm[1], p.at_mm[2] - 20) - 10) < 0.2, `on the ball, not in its middle: ${p.at_mm}`)
  const both = only(await fit(ball(20.0004, { type: 'box', part: 'Ball', size: [1, 1, 1], at: [115, 0, 5] }))) // the film does not hide a real overlap elsewhere
  assert.equal(both.state, 'overlap')
  near(both.overlap_mm3, 1, 0.001)
  assert.deepEqual(both.at_mm, [15, 0, 5.5])
})
test('24 plates in a stack: only neighbours are measured, each with its gap', async () => {
  const plate = [{ type: 'box', part: 'Plate', size: [40, 40, 6] }, { type: 'hole', part: 'Plate', d: 5, at: [-14, -14, 0], pattern: { kind: 'linear', n: [2, 2], d: [28, 28] } }]
  const r = await fit(mkRecipe(plate, { assembly: { instances: Array.from({ length: 24 }, (_, i) => ({ id: 'p' + i, part: 'Plate', at: [0, 0, i * 6.2] })) } }))
  assert.deepEqual([r.pairs.length, r.not_near], [23, 253])
  assert.ok(r.pairs.every((p) => p.state === 'gap' && Math.abs(p.gap_mm - 0.2) < 1e-3))
})
test('an overlap of 0.01 mm depth is found', async () => {
  near(only(await fit(blocks([70, 45, 28], [70, 45, 2.4], { b: { at: [0, 0, 27.99] } }))).overlap_mm3, 31.5, 0.01)
})
test('the placement is the one of the kernel: from goes to at, x then y then z', () => {
  const inst = { from: [3, -4, 5], at: [10, 20, 30], rotate: [35, -70, 125] }
  const { r, t } = placementOf(inst)
  const point = [7, 8, 9]
  const cube = M.Manifold.cube([1e-3, 1e-3, 1e-3], true).translate(point)
  const moved = cube.translate(inst.from.map((v) => -v)).rotate(inst.rotate).translate(inst.at)
  const box = moved.boundingBox()
  for (const k of [0, 1, 2]) near(r[k][0] * point[0] + r[k][1] * point[1] + r[k][2] * point[2] + t[k], (box.min[k] + box.max[k]) / 2, 1e-6)
  for (const o of [cube, moved]) o.delete()
})
test('where an overlap is, is told in the assembly, also when both parts are turned', async () => {
  const p = only(await fit(blocks([20, 20, 20], [20, 20, 20], { a: { rotate: [0, 90, 0], at: [100, 0, 0] }, b: { at: [115, 0, -10] } })))
  // block a: z 0..20 becomes x 100..120, x and y -10..10; block b: x 105..125, z -10..10
  near(p.overlap_mm3, 15 * 20 * 20)
  assert.deepEqual(p.at_mm, [112.5, 0, 0])
})
test('a round fit measures at most its numbers (the polygon of the printed mesh)', async () => {
  const pin = (turn, d = 20) => mkRecipe([
    { type: 'box', part: 'Block', size: [80, 80, 10] },
    { type: 'hole', part: 'Block', d: d + 0.4 },
    { type: 'cylinder', part: 'Pin', d, h: 10, at: [200, 0, 0] }
  ], { assembly: { instances: [{ id: 'block', part: 'Block' }, { id: 'pin', part: 'Pin', from: [200, 0, 0], rotate: [0, 0, turn] }] } })
  const straight = only(await fit(pin(0))).gap_mm
  const worst = only(await fit(pin(3.75))).gap_mm
  assert.ok(straight <= 0.2 + 1e-3 && straight > 0.199, String(straight))
  assert.ok(worst < straight && worst > 0.17, String(worst))
  for (const [d, gap] of [[5, 0.194], [20, 0.178], [60, 0.135]]) near(only(await fit(pin(3.75, d))).gap_mm, gap, 0.005, `d ${d}:`) // the numbers in FORMAT.md
})
test('one part several times: every pair is judged', async () => {
  const r = await fit(mkRecipe([{ type: 'box', part: 'Foot', size: [10, 10, 10] }], { assembly: { instances: [0, 10, 15].map((x, i) => ({ id: 'foot ' + i, part: 'Foot', at: [x, 0, 0] })) } }))
  assert.deepEqual(r.pairs.map((p) => [p.a, p.b, p.state]), [['foot 0', 'foot 1', 'contact'], ['foot 1', 'foot 2', 'overlap']])
  assert.equal(r.not_near, 1)
})
test('the check frees what it makes, also when it fails, and leaves an open session open', async () => {
  const built = await buildFromText(JSON.stringify(enclosure()))
  const rss = () => process.memoryUsage().rss / 1e6
  for (let i = 0; i < 20; i++) checkAssembly(M, built.plan, built.partList)
  const before = rss()
  for (let i = 0; i < 400; i++) checkAssembly(M, built.plan, built.partList)
  assert.ok(rss() - before < 40, `grew ${(rss() - before).toFixed(0)} MB`)
  const open = built.partList.map((p) => ({ ...p, indices: p.indices.slice(3) })) // a hole in the mesh
  assert.throws(() => checkAssembly(M, built.plan, open), (e) => e instanceof RecipeError && e.code === 'asmsolid')
  assert.equal(M.__live, null)
  const session = (M.__live = [])
  checkAssembly(M, built.plan, built.partList)
  assert.equal(M.__live, session)
  assert.equal(session.length, 0)
  M.__live = null
})

// ----- the command line -----
const cli = (args) => spawnSync(process.execPath, [join(root, 'tools/3dparam.mjs'), ...args], { encoding: 'utf8', cwd: root })
test('command line: a fit is exit 0, a misfit exit 1 with file:line:column; build writes the files all the same', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'm3d-asm-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const write = (name, recipe) => (writeFileSync(join(dir, name), stringifyRecipe(recipe)), join(dir, name))
  const good = write('good.3dparam', enclosure({ pairs: [{ a: 'lid', b: 'tub', expect: 'contact' }] }))
  const ok = cli(['check', good])
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /^good\.3dparam: ok \(/)
  assert.match(ok.stdout, /assembly: 2 instance\(s\), 1 near or listed pair\(s\), all fit\nfit: tub and lid touch\n/)
  const bad = write('bad.3dparam', enclosure({ lid: { at: [0, 0, 'H - 1'] }, pairs: [{ a: 'lid', b: 'tub', expect: 'contact' }] }))
  const no = cli(['check', bad])
  assert.equal(no.status, 1)
  assert.match(no.stdout, /^bad\.3dparam: DOES NOT FIT \(/)
  assert.match(no.stdout, /1 DO NOT FIT/)
  const line = readFileSync(bad, 'utf8').split('\n').findIndex((l) => l.includes('"expect"')) + 1
  assert.match(no.stderr, new RegExp(`^bad\\.3dparam:${line}:\\d+: error: tub and lid overlap by .*expected contact \\[assembly\\.pairs\\[0\\]\\]`))
  const j = JSON.parse(cli(['check', bad, '--json']).stdout)
  assert.deepEqual([j.ok, j.error.code, j.error.line, j.assembly.ok, j.assembly.pairs.length, j.parts], [false, 'fit', line, false, 1, 2])
  const out = join(dir, 'x.stl')
  const plain = join(dir, 'plain.stl')
  assert.equal(cli(['build', bad, '--out', out]).status, 1)
  assert.equal(cli(['build', join(root, 'editor/templates/enclosure.3dparam'), '--out', plain]).status, 0)
  assert.deepEqual(readFileSync(out), readFileSync(plain), 'the print file does not depend on the assembly')
})
test('command line: --assembled writes the instances into a GLB; the other formats and a recipe without an assembly are refused', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'm3d-asm-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(root, 'editor/templates/enclosure-assembled.3dparam')
  const glb = (name, args) => {
    const r = cli(['build', file, '--out', join(dir, name), ...args])
    assert.equal(r.status, 0, r.stderr)
    const bytes = readFileSync(join(dir, name))
    const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
    const heights = json.accessors.filter((a) => a.type === 'VEC3' && a.min).map((a) => [a.min[1], a.max[1]]) // Y is up in a GLB
    return { names: json.meshes.map((m) => m.name), low: Math.min(...heights.map((h) => h[0])), high: Math.max(...heights.map((h) => h[1])), scale: json.nodes }
  }
  assert.deepEqual(glb('print.glb', []).names, ['Tub', 'Lid', 'Foot'])
  const put = glb('put.glb', ['--assembled'])
  assert.deepEqual(put.names, ['tub', 'lid', 'foot 1', 'foot 2', 'foot 3', 'foot 4'])
  const print = glb('print2.glb', [])
  near((put.high - put.low) / (print.high - print.low), (28 + 2.4 + 3) / 28, 1e-4) // feet, tub and lid on top of each other
  for (const args of [['build', file, '--out', join(dir, 'x.stl'), '--assembled'], ['check', file, '--assembled'], ['build', join(root, 'editor/templates/plate.3dparam'), '--out', join(dir, 'x.glb'), '--assembled']]) assert.equal(cli(args).status, 2, args.join(' '))
})
test('the template: everything fits, the feet are needed four times, the rim keeps its gap when the sizes change, and a negative gap is an overlap', async () => {
  const file = join(root, 'editor/templates/enclosure-assembled.3dparam')
  const j = JSON.parse(cli(['check', file, '--json']).stdout)
  assert.equal(j.ok, true, JSON.stringify(j.error))
  assert.deepEqual(j.parts_list.rows.map((r) => [r.name, r.count]), [['Tub', 1], ['Lid', 1], ['Foot', 4]])
  assert.equal(j.parts_list.pieces, 6)
  assert.deepEqual(j.assembly.pairs.map((p) => p.state), Array(5).fill('contact'))
  for (const overrides of [{ L: 120, B: 80, H: 60 }, { wall: 1.6, gap: 0.4, foot: 12 }]) assert.equal((await buildFromText(tplText('enclosure-assembled'), { overrides })).assembly.ok, true, JSON.stringify(overrides))
  const tight = (await buildFromText(tplText('enclosure-assembled'), { overrides: { gap: -0.1 } })).assembly
  assert.deepEqual([tight.ok, tight.pairs.find((p) => !p.ok).state], [false, 'overlap'])
})
