import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadManifold } from './load-manifold.mjs'
import { evaluate, resolveParams, resolveParamsSafe, ExprError } from '../editor/src/expr.js'
import { parseRecipe, planRecipe, RecipeError } from '../editor/src/recipe.js'
import { buildRecipe, analyze, toPart, wallScan, resultOf } from '../editor/src/kernel-manifold.js'
import { writeSTL, writeGLB, writeOBJ, writePLY, write3MF } from '../editor/shared/export.js'
import { tpl } from './helpers.mjs'

const M = await loadManifold()
const plate = () => tpl('plate')
const thin = (b, minWall) => wallScan(toPart(b.manifold), minWall)
const vol = (r, o) => {
  const b = buildRecipe(M, r, o)
  const a = resultOf(M, b).analysis // all parts together
  b.dispose()
  return a
}
// a regular polygon with 48 segments has this area (the circle would be pi/4 * d^2)
const poly = (r) => 0.5 * 48 * r * r * Math.sin((2 * Math.PI) / 48)

test('expressions: arithmetic, names, functions', () => {
  assert.equal(evaluate('width/2 - 5', { width: 50 }), 20)
  assert.equal(evaluate('-2^2'), -4)
  assert.equal(evaluate('2*(3+4)'), 14)
  assert.equal(evaluate('sin(30)*10'), 5)
  assert.equal(evaluate('max(1, 5)'), 5)
  assert.deepEqual(resolveParams({ a: 5, b: 'a*2', c: { value: 'b+1' } }), { a: 5, b: 10, c: 11 })
})

test('expressions: nothing but arithmetic is accepted (no eval path)', () => {
  for (const bad of ['constructor', '__proto__', 'toString(1)', 'process.exit()', 'a.b', '1+', '(1', 'x=1', '"a"', '`a`', 'a;b', 'this', 'globalThis', 'Function("x")()'])
    assert.throws(() => evaluate(bad, {}), ExprError, bad)
  assert.throws(() => evaluate('1' + '+1'.repeat(200)), ExprError)
  assert.throws(() => evaluate('('.repeat(60) + '1' + ')'.repeat(60)), /too deep/)
  assert.throws(() => resolveParams({ a: 'b', b: 'a' }), /cycle/)
  assert.throws(() => resolveParams({ a: 'zzz' }), /unknown name zzz/)
  assert.throws(() => resolveParams({ 'a b': 1 }), /bad parameter name/)
  assert.throws(() => resolveParams(JSON.parse('{"__proto__": 1}')), /reserved/)
})

test('resolveParamsSafe reports each broken parameter and keeps the good ones', () => {
  const { values, errors } = resolveParamsSafe({ a: 5, b: 'a*', c: 'b+1', d: 'a+1' })
  assert.deepEqual(values, { a: 5, d: 6 })
  assert.deepEqual(Object.keys(errors).sort(), ['b', 'c'])
})

test('plate 80x50x6 with 4 holes and a slot: exact volume, one watertight part', () => {
  const b = buildRecipe(M, plate())
  const a = analyze(M, b.manifold)
  assert.equal(a.status, 'NoError')
  assert.equal(a.watertight, true)
  assert.equal(a.parts, 1)
  assert.deepEqual(a.size_mm.map((v) => Math.round(v * 1000) / 1000), [80, 50, 6])
  assert.equal(a.holes_genus, 5)
  const slotA = 2 * 9 * 6 + poly(3) // 18 mm straight part x 6 + two half circles (= one circle polygon)
  const expected = (80 * 50 - 4 * poly(2.5) - slotA) * 6
  assert.ok(Math.abs(a.volume_mm3 - expected) < 1, `volume ${a.volume_mm3} vs ${expected}`)
  b.dispose()
})

test('overrides change the result without touching the recipe', () => {
  const r = plate()
  const b = buildRecipe(M, r, { length: 120 })
  assert.ok(Math.abs(analyze(M, b.manifold).size_mm[0] - 120) < 1e-9)
  assert.equal(r.params.length.value, 80)
  b.dispose()
})

test('thin wall hint: 1 mm plate is flagged at a 1.2 mm minimum, 6 mm plate is not', () => {
  const t = buildRecipe(M, plate(), { thickness: 1 })
  const th = thin(t, 1.2)
  assert.equal(th.hint, true)
  assert.ok(Math.abs(th.min - 1) < 1e-4, 'thinnest wall is the plate itself: ' + th.min)
  t.dispose()
  const ok = buildRecipe(M, plate())
  const th2 = thin(ok, 1.2)
  assert.equal(th2.hint, false)
  assert.ok(th2.min > 2.4, 'thinnest: ' + th2.min)
  ok.dispose()
})

test('the wall scan stays inside its budget on a big mesh', () => {
  const r = { format: '3dparam', version: 1, features: [{ type: 'box', size: [300, 300, 10] }, { type: 'hole', d: 3, depth: 'through', at: [-140, -140, 0], pattern: { kind: 'linear', n: [20, 20], d: [14, 14] } }] }
  const b = buildRecipe(M, r)
  const part = toPart(b.manifold)
  const t0 = performance.now()
  const th = wallScan(part, 1.2)
  const ms = performance.now() - t0
  assert.ok(part.indices.length / 3 > 10000)
  assert.ok(ms < 1500, `scan took ${ms} ms`)
  assert.ok(th.sampled > 0)
  b.dispose()
})

test('errors name the feature and never throw raw', () => {
  const r = plate()
  r.features[1].d = 'nope'
  assert.throws(() => buildRecipe(M, r), (e) => e instanceof RecipeError && /feature 2/.test(e.message) && e.step === 1 && e.featureIndex === 1 && e.path === 'features[1].d')
  assert.throws(() => parseRecipe('{'), /not valid JSON/)
  assert.throws(() => parseRecipe('{"format":"x"}'), /format/)
  const r2 = plate()
  r2.features.push({ type: 'eval', code: '1' })
  assert.throws(() => buildRecipe(M, r2), /unknown type/)
  const r3 = plate()
  r3.features[0].size = ['length', -1, 5]
  assert.throws(() => buildRecipe(M, r3), /greater than 0/)
})

test('freeing: every WASM object is released by dispose()', () => {
  const b = buildRecipe(M, plate())
  assert.ok(b.liveCount() > 20)
  const objs = b.objects()
  b.dispose()
  assert.equal(b.liveCount(), 0)
  assert.ok(objs.every((o) => o.isDeleted()), 'every object created while building is freed, none needs a hand-written delete()')
})

test('export parts reuse the shared writers: STL, GLB, OBJ, PLY, 3MF are written', async () => {
  const b = buildRecipe(M, plate())
  const part = toPart(b.manifold, 'Plate')
  const stl = writeSTL([part])
  assert.equal(new DataView(stl.buffer).getUint32(80, true), b.manifold.numTri())
  assert.equal(new TextDecoder().decode(writeGLB([part]).slice(0, 4)), 'glTF')
  assert.ok(writeOBJ([part]).length > 100)
  assert.ok(writePLY([part]).length > 100)
  const mf = await write3MF([part], { unit: 'mm' })
  assert.equal(mf[0], 0x50)
  b.dispose()
})

// the templates against the formulas the mockup shows
test('template enclosure with lid: wall by exact 2D offset, volume = tub + lid', () => {
  const a = vol(tpl('enclosure'))
  const expected = 70 * 45 * 28 - 65.2 * 40.2 * 25.6 + 70 * 45 * 2.4
  assert.ok(Math.abs(a.volume_mm3 - expected) < 1e-6, `${a.volume_mm3} vs ${expected}`)
  assert.equal(a.parts, 2)
  assert.equal(a.watertight, true)
})
test('template angle bracket: L profile on its side, two holes in each leg', () => {
  const a = vol(tpl('angle'))
  const expected = (60 * 4 + 40 * 4) * 30 - 4 * poly(2.5) * 4
  assert.ok(Math.abs(a.volume_mm3 - expected) < 1e-6, `${a.volume_mm3} vs ${expected}`)
  assert.deepEqual(a.size_mm.map((v) => Math.round(v * 1e6) / 1e6), [60, 30, 44])
})
test('template spacer: expression id = m*1.1 follows its parameter', () => {
  const a = vol(tpl('spacer'))
  assert.ok(Math.abs(a.volume_mm3 - (poly(6) - poly(2.2)) * 15) < 1e-6)
  const b = vol(tpl('spacer'), { m: 5 })
  assert.ok(Math.abs(b.volume_mm3 - (poly(6) - poly(2.75)) * 15) < 1e-6)
})
test('template gear blank: disc + hub, bore through both', () => {
  const a = vol(tpl('gear-blank'))
  assert.ok(Math.abs(a.volume_mm3 - (poly(24) * 8 + poly(8) * 6 - poly(4) * 14)) < 1e-6)
  assert.equal(a.holes_genus, 1)
})
test('bolt-circle flange stays closed as the bolt count changes', () => {
  for (const bolts of [4, 6]) {
    const part = vol(tpl('flange'), { bolts })
    assert.equal(part.watertight, true)
    assert.equal(part.parts, 1)
    assert.equal(part.holes_genus, bolts + 1)
  }
})
test('offset that eats the whole profile is an error, not a crash', () => {
  const r = tpl('enclosure')
  r.params.wall = 40
  assert.throws(() => buildRecipe(M, r), /leaves nothing/)
})

const mk = (features, params = {}) => ({ format: '3dparam', version: 1, params, features })
const box = { type: 'box', size: [20, 20, 10] }
const fails = (features, re, params) => assert.throws(() => buildRecipe(M, mk(features, params)), (e) => e instanceof RecipeError && re.test(e.message), re.toString())

test('a failed build frees everything it created (400 failures stay flat)', () => {
  const rss = () => process.memoryUsage().rss / 1e6
  const bad = mk([box, { type: 'hole', d: 3, depth: 'through', at: [0, 0, 0] }, { type: 'cylinder', d: 5, h: 5, op: 'cut', at: [0, 0, 0] }, { type: 'box', size: [1e6, 1, 1], op: 'cut' }])
  for (let i = 0; i < 20; i++) assert.throws(() => buildRecipe(M, bad), RecipeError)
  const before = rss()
  for (let i = 0; i < 400; i++) assert.throws(() => buildRecipe(M, bad), RecipeError)
  assert.ok(rss() - before < 40, `grew ${(rss() - before).toFixed(0)} MB`)
  assert.equal(M.__live, null)
})
test('unknown fields, prototype keys and reserved names are clean errors', () => {
  fails([box, { ...box, bogus: 1 }], /unknown field "bogus"/)
  fails([{ ...box, mirror: 'toString' }], /mirror must be x, y or z/)
  fails([{ ...box, mirror: 'constructor' }], /mirror must be x, y or z/)
  fails([{ ...box, pattern: { kind: 'linear', n: 3, d: [1, 1] } }], /pattern.n must be \[nx, ny\]/)
  fails([{ ...box, name: {} }], /name must be text/)
  fails([{ ...box, pattern: { kind: 'toString' } }], /pattern.kind/)
})
test('ranges and empty results are errors at the right feature', () => {
  const prof = { kind: 'rect', w: 5, h: 5 }
  fails([box, { type: 'revolve', profile: { kind: 'polygon', points: [[6, 0], [8, 0], [8, 4]] }, angle: -90 }], /angle must be greater than 0/)
  fails([box, { type: 'revolve', profile: prof, angle: 0 }], /angle must be greater than 0/)
  fails([box, { type: 'hole', d: 3, countersink: { d: 6, angle: 0 } }], /countersink.angle/)
  fails([box, { type: 'hole', d: 3, countersink: { d: 6, angle: 180 } }], /countersink.angle/)
  fails([{ type: 'box', size: [1e30, 1, 1] }], /out of range/)
  fails([box, { type: 'box', size: [100, 100, 100], op: 'cut' }], /result is empty/)
})
test('a through hole goes through a 3000 mm body, rotated holes work, an enclosed cavity is not a second part', () => {
  const tall = buildRecipe(M, mk([{ type: 'box', size: [50, 50, 3000] }, { type: 'hole', d: 10, depth: 'through', at: [0, 0, 0] }]))
  assert.equal(analyze(M, tall.manifold).holes_genus, 1)
  tall.dispose()
  const cav = buildRecipe(M, mk([{ type: 'box', size: [30, 30, 30] }, { type: 'sphere', d: 10, op: 'cut', at: [0, 0, 15] }]))
  assert.equal(analyze(M, cav.manifold).parts, 1, 'cavity is inside one part')
  cav.dispose()
})
test('every kind of feature: circular pattern, mirror, revolve, intersect, counterbore, countersink, polygon', () => {
  const v = (features, params) => vol(mk(features, params))
  const disc = { type: 'cylinder', d: 60, h: 6 }
  const six = v([disc, { type: 'hole', d: 4, positions: [[20, 0]], pattern: { kind: 'circular', n: 6 } }])
  assert.equal(six.holes_genus, 6)
  assert.ok(Math.abs(six.volume_mm3 - (poly(30) - 6 * poly(2)) * 6) < 1e-6)
  const mir = v([{ type: 'cylinder', d: 10, h: 5, at: [10, 0, 0], mirror: 'x' }])
  assert.equal(mir.parts, 2)
  const rev = v([{ type: 'revolve', profile: { kind: 'polygon', points: [[5, 0], [10, 0], [10, 10], [5, 10]] } }])
  assert.ok(rev.volume_mm3 > 0 && rev.holes_genus === 1)
  const inter = v([{ type: 'box', size: [20, 20, 20] }, { type: 'sphere', d: 24, at: [0, 0, 10], op: 'intersect' }])
  assert.ok(inter.volume_mm3 < 8000 && inter.volume_mm3 > 4000)
  const cb = v([{ type: 'box', size: [30, 30, 10] }, { type: 'hole', d: 4, counterbore: { d: 8, depth: 3 } }])
  assert.ok(Math.abs(cb.volume_mm3 - (30 * 30 * 10 - poly(2) * 7 - poly(4) * 3)) < 1e-6)
  const cs = v([{ type: 'box', size: [30, 30, 10] }, { type: 'hole', d: 4, countersink: { d: 8, angle: 90 } }])
  assert.ok(cs.volume_mm3 < 30 * 30 * 10 - poly(2) * 10 && cs.holes_genus === 1)
  const pg = v([{ type: 'extrude', h: 2, profile: { kind: 'polygon', points: [[0, 0], [10, 0], [0, 10]] } }])
  assert.ok(Math.abs(pg.volume_mm3 - 100) < 1e-6)
})
test('every error names its feature, unknown keys fail at every level, hole/op/unit/min/max rules', () => {
  fails([{ type: 'box', size: ['5', -1, 5] }], /^feature 1: .*greater than 0/)
  fails([box, { ...box, name: 'x', profile: 1 }], /unknown field "profile"/)
  fails([{ type: 'extrude', h: 2, profile: { kind: 'rect', w: 4, h: 4, color: 1 } }], /unknown profile field "color"/)
  fails([{ ...box, pattern: { kind: 'linear', n: [1, 1], d: [1, 1], x: 1 } }], /pattern: unknown field "x"/)
  fails([{ type: 'hole', d: 3 }], /first feature must add material/)
  fails([box, { type: 'hole', d: 3, op: 'add' }], /a hole always cuts/)
  assert.throws(() => parseRecipe('{"format":"3dparam","version":1,"bogus":1,"features":[{}]}'), /unknown field "bogus" at the top level/)
  assert.throws(() => parseRecipe('{"format":"3dparam","version":1,"unit":"cm","features":[{}]}'), /unit/)
  assert.throws(() => buildRecipe(M, mk([box], { w: { value: 500, max: 10 } })), /above its maximum 10/)
  assert.throws(() => buildRecipe(M, mk([box], { w: { value: -1, min: 0 } })), /below its minimum/)
})
test('segments (cylinder, sphere, circle profile) are checked and change the mesh', () => {
  const tri = (s) => {
    const b = buildRecipe(M, mk([{ type: 'cylinder', d: 10, h: 5, segments: s }]))
    const n = b.manifold.numTri()
    b.dispose()
    return n
  }
  assert.ok(tri(96) > tri(24))
  fails([{ type: 'cylinder', d: 10, h: 5, segments: 3 }], /segments must be 8..256/)
})
test('planning needs no WebAssembly and carries step and path in every error', () => {
  const p = planRecipe(plate())
  assert.equal(p.steps.length, 3)
  assert.equal(p.steps[1].placements.length, 4)
  assert.equal(p.params.length, 80)
  try {
    planRecipe(mk([box, { ...box, size: [1, 'x', 3] }]))
    assert.fail('should throw')
  } catch (e) {
    assert.equal(e.step, 1)
    assert.equal(e.path, 'features[1].size[1]')
    assert.equal(e.code, 'expr')
  }
})
test('labels may be text or one text per language', () => {
  const r = parseRecipe('{"format":"3dparam","version":1,"params":{"a":{"value":1,"label":{"en":"A","de":"Ä"}}},"features":[{"type":"box","size":[1,1,1]}]}')
  assert.equal(r.params.a.label.de, 'Ä')
  assert.throws(() => parseRecipe('{"format":"3dparam","version":1,"params":{"a":{"value":1,"label":{"xx_yy":"A"}}},"features":[]}'), /label/)
})
