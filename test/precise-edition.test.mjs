// The precise edition (second plugin id): rounding, chamfering and hollowing of ANY shape through the precise kernel, a watertight soap dish, STEP, and the
// seams that make this edition (flag, engines, manifest, texts). Runs in the folder dev/make-precise.mjs makes; the small edition has its own tests.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { edition } from '../editor/src/edition.js'
import { ENGINE_NAMES, spawnWorker } from '../editor/src/engines.js'
import { parseRecipe, planRecipe, isNotice } from '../editor/src/recipe.js'
import { STRINGS, explain } from '../editor/src/strings.js'
import { TEMPLATES } from '../editor/src/templates.js'
import { analyzeMesh } from '../editor/shared/mesh-tools.js'
import { buildFromText } from '../tools/lib.mjs'
import { near } from './helpers.mjs'

const PI = Math.PI
const here = (p) => fileURLToPath(new URL(p, import.meta.url))
const mk = (features, extra = {}) => JSON.stringify({ format: '3dparam', version: 1, unit: 'mm', features, ...extra })
const run = async (text, opts) => {
  const r = await buildFromText(text, opts)
  try {
    const a = analyzeMesh(r.part.positions, r.part.indices)
    return { engine: r.engine || 'mesh', analysis: r.analysis, mesh: a, step: r.step ? await r.step() : null }
  } finally {
    r.dispose && r.dispose()
  }
}
const sealed = (a) => assert.ok(a.watertight && a.boundaryEdges === 0 && a.nonManifoldEdges === 0 && a.flippedEdges === 0 && a.degenerate === 0 && a.components === 1, JSON.stringify(a))

test('this is the precise edition: flag on, both engines named, a modifier step is calculated, not a notice', () => {
  assert.equal(edition.precise, true)
  assert.deepEqual(ENGINE_NAMES, ['mesh', 'precise'])
  assert.equal(typeof spawnWorker, 'function')
  assert.throws(() => spawnWorker('nope'), /unknown engine/)
  const plan = planRecipe(parseRecipe(mk([{ type: 'box', size: [10, 10, 10] }, { type: 'fillet', radius: 1, edges: 'all' }])))
  assert.equal(plan.engine, 'precise')
  assert.equal(isNotice({ code: 'noprecise' }), true) // the helper exists, nothing raises it here
})

test('auto keeps the fast mesh kernel for a recipe without fillet, chamfer or shell', () => {
  for (const f of [[{ type: 'box', size: [10, 10, 10] }], [{ type: 'cylinder', d: 10, h: 5 }, { type: 'hole', d: 2, depth: 3 }]]) {
    assert.equal(planRecipe(parseRecipe(mk(f))).engine, 'mesh')
  }
})

test('soap dish (box, corner fillet 14, bottom fillet 3.6, shell 2.4 open at the top, rim chamfer 0.6): watertight, one part, exact volume, STEP', async () => {
  const text = readFileSync(here('../examples/soap-dish.3dparam'), 'utf8')
  const r = await run(text) // no engine given: auto picks the precise kernel because of the fillet
  assert.equal(r.engine, 'precise')
  sealed(r.mesh)
  assert.equal(r.analysis.watertight, true)
  assert.equal(r.analysis.parts, 1)
  assert.deepEqual(r.analysis.size_mm.map((v) => Math.round(v * 1e6) / 1e6), [110, 75, 22])
  // a REGRESSION value, not a formula: the kernel's own result, measured in spike G-M1 (2026-12-09); correctness is shown by the closed formulas below and the self-check
  near(r.analysis.volume_mm3, 34407.23245412561, 1e-9, 'soap dish volume as measured before (regression)')
  near(r.mesh.volume, r.analysis.volume_mm3, 2e-3, 'tessellated volume against the exact one')
  assert.ok(r.step && Buffer.from(r.step).toString('latin1', 0, 20).startsWith('ISO-10303-21'), 'a STEP file')
})

test('any shape, closed formulas: a rounded, chamfered, hollow housing (80 x 50 x 30, r 3, chamfer 0.6 at the bottom, wall 2, open at the top)', async () => {
  const L = 80, W = 50, H = 30, r = 3, c = 0.6, t = 2
  // shell first: the chamfer then takes the outer bottom edges only (the inner floor is not in the lowest plane); the other order is the next test
  const text = mk([
    { type: 'box', size: [L, W, H] },
    { type: 'fillet', radius: r, edges: 'parallel-z' },
    { type: 'shell', thickness: t, open: 'top' },
    { type: 'chamfer', size: c, edges: 'bottom' }
  ])
  const out = (L * W - (4 - PI) * r * r) * H
  const chamfer = 0.5 * c * c * (2 * (L - 2 * r) + 2 * (W - 2 * r) + 2 * PI * (r - c / 3)) // the wedge along the bottom edge, its corner arcs by Pappus
  const inner = ((L - 2 * t) * (W - 2 * t) - (4 - PI) * (r - t) ** 2) * (H - t)
  const r1 = await run(text)
  sealed(r1.mesh)
  near(r1.analysis.volume_mm3, out - chamfer - inner, 1e-6, 'housing volume')
})

test('curved bodies, closed formulas: cylinder with a rounded top edge (Pappus), a rounded and hollow cup, a sphere has nothing to open', async () => {
  const R = 20, h = 20, rr = 3
  const cyl = await run(mk([{ type: 'cylinder', d: 2 * R, h }, { type: 'fillet', radius: rr, edges: 'top' }]))
  sealed(cyl.mesh)
  near(cyl.analysis.volume_mm3, PI * R * R * (h - rr) + PI * (R - rr) ** 2 * rr + ((PI * rr * rr) / 4) * 2 * PI * (R - rr + (4 * rr) / (3 * PI)), 1e-6, 'cylinder fillet')
  // rounding AND hollowing of a rounded body: the inner wall follows (outer fillet 6 with wall 2 -> inner fillet 4), formula by the same Pappus rule
  const Rr = 25, hh = 30, f = 6, w = 2
  const cup = await run(mk([{ type: 'cylinder', d: 2 * Rr, h: hh }, { type: 'fillet', radius: f, edges: 'bottom' }, { type: 'shell', thickness: w, open: 'top' }]))
  sealed(cup.mesh)
  const body = (R0, h0, r0) => PI * R0 * R0 * (h0 - r0) + PI * (R0 - r0) ** 2 * r0 + ((PI * r0 * r0) / 4) * 2 * PI * (R0 - r0 + (4 * r0) / (3 * PI))
  near(cup.analysis.volume_mm3, body(Rr, hh, f) - body(Rr - w, hh - w, f - w), 1e-6, 'rounded cup')
  // a sphere has no flat face to open: the kernel says so with the step instead of returning a wrong solid
  await assert.rejects(() => run(mk([{ type: 'sphere', d: 40 }, { type: 'shell', thickness: 2, open: 'top' }])), (e) => /feature 2/.test(e.message) && /flat face/.test(e.message))
})

test('a chamfer or fillet SMALLER than the wall BEFORE the shell works (item 1187; red before: OpenCascade\'s offset lost the small face): closed formulas', async () => {
  // box 80 x 50 x 20, wall 2 open at the top: a vertical chamfer 1 or fillet 1 vanishes in the offset, so the inner corners are sharp: inner = 76 x 46 x 18
  const box = { type: 'box', size: [80, 50, 20] }
  const shell = { type: 'shell', thickness: 2, open: 'top' }
  const inner = 76 * 46 * 18
  const ch = await run(mk([box, { type: 'chamfer', size: 1, edges: 'parallel-z' }, shell]))
  sealed(ch.mesh)
  assert.equal(ch.analysis.parts, 1)
  near(ch.analysis.volume_mm3, 80 * 50 * 20 - 4 * 0.5 * 20 - inner, 1e-9, 'chamfer 1 then shell 2')
  const fi = await run(mk([box, { type: 'fillet', radius: 1, edges: 'parallel-z' }, shell]))
  sealed(fi.mesh)
  near(fi.analysis.volume_mm3, (80 * 50 - (4 - PI)) * 20 - inner, 1e-9, 'fillet 1 then shell 2')
  // the housing of the test above in the other order (chamfer 0.6 at the bottom BEFORE the shell): the inner floor edges stay sharp, so it is the same solid
  const L = 80, W = 50, H = 30, r = 3, c = 0.6, t = 2
  const hs = await run(mk([{ type: 'box', size: [L, W, H] }, { type: 'fillet', radius: r, edges: 'parallel-z' }, { type: 'chamfer', size: c, edges: 'bottom' }, { type: 'shell', thickness: t, open: 'top' }]))
  sealed(hs.mesh)
  const out = (L * W - (4 - PI) * r * r) * H
  const chamfer = 0.5 * c * c * (2 * (L - 2 * r) + 2 * (W - 2 * r) + 2 * PI * (r - c / 3))
  near(hs.analysis.volume_mm3, out - chamfer - ((L - 2 * t) * (W - 2 * t) - (4 - PI) * (r - t) ** 2) * (H - t), 1e-6, 'housing, chamfer before shell')
  // a chamfer as large as or larger than the wall takes the first way and stays what it was (regression of the old result)
  const big = await run(mk([box, { type: 'chamfer', size: 3, edges: 'parallel-z' }, shell]))
  near(big.analysis.volume_mm3, 16832.352813, 1e-6, 'chamfer 3 then shell 2 (unchanged)')
})

test('a shell that still cannot be made (wall 6 in a 10 mm cube) is an error with the step and the way out in German and English, never a silent wrong body', async () => {
  let err = null
  await assert.rejects(() => run(mk([{ type: 'box', size: [10, 10, 10] }, { type: 'shell', thickness: 6, open: 'top' }])), (e) => ((err = e), /feature 2/.test(e.message) && /shell/.test(e.message)))
  assert.match(explain('en', err), /feature 2/)
  assert.match(explain('en', err), /put the shell first/)
  assert.match(explain('de', err), /^Schritt 2: /)
  assert.match(explain('de', err), /erst den Hohlkörper/)
  // other errors get no shell hint
  assert.doesNotMatch(explain('en', { code: 'occ', args: { n: 2, type: 'fillet' }, message: 'feature 2: fillet failed' }), /shell first/)
  assert.doesNotMatch(explain('de', { code: 'occ', args: { n: 2, type: 'fillet' } }), /erst den Hohlkörper/)
})

test('a modifier on the wrong thing is an error that names the step, never a body without its rounding', async () => {
  await assert.rejects(() => run(mk([{ type: 'box', size: [10, 10, 10] }, { type: 'fillet', radius: 6, edges: 'all' }])), (e) => /feature 2/.test(e.message))
  await assert.rejects(() => run(mk([{ type: 'box', size: [10, 10, 10] }, { type: 'shell', thickness: 6, open: 'top' }])), (e) => /feature 2/.test(e.message))
})

test('the texts of this edition: the OpenCascade notice, the replaceable file and the source offer exist; the small edition notice is not used', () => {
  for (const lang of ['de', 'en']) {
    for (const k of ['about_occt', 'about_swap', 'about_offer']) assert.ok(STRINGS[lang][k] && STRINGS[lang][k] !== k, `${lang} ${k}`)
    assert.ok(STRINGS[lang].tpl_rounded && STRINGS[lang].tpl_rounded_hint)
  }
  assert.ok(TEMPLATES.some((x) => x.id === 'rounded-box'))
})

test('second plugin id: its own id and name, the license of the precise kernel, the rounded-box template listed, every template file there', () => {
  const m = JSON.parse(readFileSync(here('../orca-plugin.json'), 'utf8'))
  assert.equal(m.id, '3d-modeler-precise')
  assert.equal(m.name, '3D Modeler Precise')
  assert.equal(m.license, 'MIT AND LGPL-2.1-only')
  assert.ok(m.contributes.newFiles.some((n) => n.id === 'rounded-box'))
  for (const n of m.contributes.newFiles) assert.ok(readFileSync(here('../' + n.template), 'utf8').length > 10, n.template)
  assert.equal(m.version, '0.16.0')
  assert.ok(readFileSync(here('../PRECISE-EDITION.md'), 'utf8').startsWith(`# 3D Modeler Precise ${m.version}\n`), 'PRECISE-EDITION.md names this version')
  // item 1196: editor and panel carry the edition's name (ids stay 'modeler', Orca keys them per plugin); a short description (item 1221: both editions can be installed)
  for (const c of [...m.contributes.customEditors, ...m.contributes.panels]) assert.deepEqual([c.id, c.title], ['modeler', '3D Modeler Precise'])
  assert.ok(m.description.length >= 200 && m.description.length <= 250, `the description has ${m.description.length} characters`)
  assert.match(m.description, /Can be installed with 3D Modeler; recommended for fillets, chamfers, shells and STEP\./) // item 1221: both can be installed
  assert.doesNotMatch(m.description, /only one|not both/i)
  assert.equal(readFileSync(here('../CHANGELOG.md'), 'utf8').match(/^## (\d+\.\d+\.\d+)/m)[1], m.version, 'the newest changelog entry is this version')
  assert.ok(readFileSync(here('../README.md'), 'utf8').includes('https://github.com/LifeGood-acc/3d-modeler)'), 'the README links the small edition')
})

test('the kernel module is raw WebAssembly, two modules of at most 16 MiB (items 1187, 1206): the worker loads the parts list, the texts name it, no .gz anywhere', () => {
  const w = readFileSync(here('../editor/worker-precise.js'), 'utf8') + readFileSync(here('../editor/src/kernel-parts.js'), 'utf8') // the worker loads through kernel-parts.js
  assert.match(w, /'\.\/vendor\/occt\/'/)
  assert.match(w, /PARTS_MANIFEST = 'replicad_single\.parts\.json'/)
  assert.match(w, /crypto\.subtle\.digest\('SHA-256'/)
  assert.doesNotMatch(w, /\.wasm\.gz|DecompressionStream|replicad_single\.wasm'\)/)
  for (const lang of ['de', 'en']) {
    assert.match(STRINGS[lang].about_swap, /replicad_single\.wasm, .*WebAssembly.*replicad_single\.parts\.json; tools\/split-kernel\.mjs/)
    assert.doesNotMatch(STRINGS[lang].about_swap + STRINGS[lang].about_offer, /\.wasm\.gz|QUELLANGEBOT|LIZENZEN|in Teilen|in parts/)
  }
  const m = JSON.parse(readFileSync(here('../editor/vendor/occt/replicad_single.parts.json'), 'utf8'))
  assert.ok(m.parts.length === 2 && m.bytes > 16 * 1024 * 1024)
  for (const p of m.parts) {
    const b = readFileSync(here('../editor/vendor/occt/' + p.file))
    assert.ok(b.length <= 16 * 1024 * 1024, p.file)
    assert.ok(WebAssembly.validate(b), `${p.file} is a whole WebAssembly module`)
  }
})

test('tools/split-kernel.mjs: two valid modules of at most 15 MiB that start as the whole module does; the same bytes every time; a changed part, a foreign file, a module it cannot split are refused', async () => {
  const { splitKernel, writeKernel, readKernel, PART_BYTES } = await import('../tools/split-kernel.mjs')
  const { instantiateKernel } = await import('../editor/src/kernel-parts.js')
  const { mkdtempSync, writeFileSync, rmSync, readdirSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  // a small module of the shape the tool knows (table, memory, exports), with function bodies large enough that it must split: f(x) = x + k for k = 0..n-1,
  // each body padded with nops; "sum" calls every one, so the moved bodies are reached through the main module's forwarding table
  const uleb = (n) => { const o = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; o.push(b) } while (n); return o }
  const sec = (id, body) => [id, ...uleb(body.length), ...body]
  const vec = (items) => [...uleb(items.length), ...items.flat()]
  const str = (s) => [...uleb(s.length), ...Buffer.from(s)]
  const n = 40
  const pad = Math.ceil((PART_BYTES * 1.4) / n)
  const types = sec(1, vec([[0x60, 1, 0x7f, 1, 0x7f], [0x60, 0, 1, 0x7f]]))
  const funcs = sec(3, vec([...Array.from({ length: n }, () => [0]), [1]]))
  const table = sec(4, vec([[0x70, 0, 0]]))
  const memory = sec(5, vec([[0, 1]]))
  const exports = sec(7, vec([[...str('sum'), 0, ...uleb(n)], [...str('memory'), 2, 0]]))
  const body = (k) => { const tail = [0x20, 0, 0x41, ...uleb(k), 0x6a, 0x0b]; const b = Buffer.alloc(pad, 0x01); b[0] = 0; Buffer.from(tail).copy(b, pad - tail.length); return Buffer.concat([Buffer.from(uleb(pad)), b]) }
  const sum = (() => { const b = [0]; for (let k = 0; k < n; k++) { b.push(0x41, ...uleb(1), 0x10, ...uleb(k)); if (k) b.push(0x6a) } b.push(0x0b); return [...uleb(b.length), ...b] })()
  const codeBody = Buffer.concat([Buffer.from(uleb(n + 1)), ...Array.from({ length: n }, (_, k) => body(k)), Buffer.from(sum)])
  const code = Buffer.concat([Buffer.from([10, ...uleb(codeBody.length)]), codeBody])
  const mod = Buffer.concat([Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...types, ...funcs, ...table, ...memory, ...exports]), code])
  assert.ok(WebAssembly.validate(mod) && mod.length > PART_BYTES)
  const want = (n * (n - 1)) / 2 + n
  assert.equal((await WebAssembly.instantiate(mod)).instance.exports.sum(), want)

  const dir = mkdtempSync(join(tmpdir(), 'split-kernel-'))
  try {
    writeFileSync(join(dir, 'replicad_single.9.wasm'), 'an old part') // a part of an earlier build is removed
    writeFileSync(join(dir, 'replicad_single.js'), 'glue') // anything else stays
    const m = writeKernel(dir, mod)
    assert.deepEqual(m.parts.map((p) => p.role), ['main', 'moved'])
    assert.deepEqual(readdirSync(dir).sort(), ['replicad_single.1.wasm', 'replicad_single.2.wasm', 'replicad_single.js', 'replicad_single.parts.json'])
    const parts = readKernel(dir)
    for (const p of parts) {
      assert.ok(p.length <= PART_BYTES)
      assert.equal(p.readUInt32BE(0), 0x0061736d)
      assert.ok(WebAssembly.validate(p))
    }
    assert.ok(splitKernel(mod).parts.every((p, k) => p.bytes.equals(parts[k])), 'the same module gives the same parts')
    const main = await instantiateKernel({ parts, link: m.link }, {})
    assert.equal(main.instance.exports.sum(), want, 'the two modules together compute what the whole module computes')
    await assert.rejects(WebAssembly.instantiate(parts[1], {}), 'the moved module does not start alone')

    writeFileSync(join(dir, 'replicad_single.2.wasm'), Buffer.from(parts[1]).fill(8, 100, 101))
    assert.throws(() => readKernel(dir), /does not match/)
    writeFileSync(join(dir, 'replicad_single.parts.json'), JSON.stringify({ ...m, parts: [{ ...m.parts[0], file: '../x.wasm' }] }))
    assert.throws(() => readKernel(dir), /no valid list/)
    writeFileSync(join(dir, 'replicad_single.parts.json'), JSON.stringify({ ...m, parts: [...m.parts].reverse() }))
    assert.throws(() => readKernel(dir), /no valid list/)
    assert.throws(() => splitKernel(Buffer.from('not wasm')), /not a WebAssembly module/)
    const started = Buffer.concat([mod.subarray(0, 8 + types.length + funcs.length + table.length + memory.length + exports.length), Buffer.from(sec(8, [n])), code])
    // (a start section is refused when the module is read, whatever function it names)
    assert.throws(() => splitKernel(started), /start function/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('tools/split-kernel.mjs keeps every body with ref.func or a segment instruction in the main module, even the largest (review 1206, P3): the moved module could not name them', async () => {
  const { splitKernel, scanBody, PART_BYTES } = await import('../tools/split-kernel.mjs')
  const { instantiateKernel } = await import('../editor/src/kernel-parts.js')
  const uleb = (n) => { const o = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; o.push(b) } while (n); return o }
  const sec = (id, body) => Buffer.from([id, ...uleb(body.length), ...body])
  const vec = (items) => [...uleb(items.length), ...items.flat()]
  const str = (s) => [...uleb(s.length), ...Buffer.from(s)]
  // each instruction alone: a body of "locals 0; <instruction>; end"
  const scan = (ins) => { const b = Buffer.from([0, ...ins, 0x0b]); return [...scanBody(b, 0, b.length)].sort() }
  assert.deepEqual(scan([0xd2, 0, 0x1a]), ['ref.func'], 'ref.func 0; drop')
  for (const [name, ins] of [['memory.init', [0x41, 0, 0x41, 0, 0x41, 0, 0xfc, 8, 0, 0]], ['data.drop', [0xfc, 9, 0]], ['table.init', [0x41, 0, 0x41, 0, 0x41, 0, 0xfc, 12, 0, 0]], ['elem.drop', [0xfc, 13, 0]]]) assert.deepEqual(scan(ins), ['segment'], name)
  for (const ins of [[0x41, 0, 0x41, 0, 0x41, 0, 0xfc, 10, 0, 0], [0x41, 0, 0x41, 0, 0x41, 0, 0xfc, 11, 0], [0x41, 0, 0x1a]]) assert.deepEqual(scan(ins), [], 'memory.copy, memory.fill and plain code move')

  // a module that must split, whose two LARGEST bodies use ref.func and data.drop: f(x) = x + k for k < n, r(x) = x after ref.func 0, d(x) = x after
  // data.drop 0, "sum" calls all; a declarative element segment declares function 0, a passive data segment and a data count make the module valid
  const n = 30
  const pad = Math.ceil((PART_BYTES * 1.3) / (n + 4))
  const padded = (head, tail, size) => { const b = Buffer.alloc(size, 0x01); b[0] = 0; Buffer.from(head).copy(b, 1); Buffer.from(tail).copy(b, size - tail.length); return Buffer.concat([Buffer.from(uleb(size)), b]) }
  const bodies = Array.from({ length: n }, (_, k) => padded([], [0x20, 0, 0x41, ...uleb(k), 0x6a, 0x0b], pad))
  const refBody = padded([0xd2, 0, 0x1a], [0x20, 0, 0x0b], pad * 2)
  const dropBody = padded([0xfc, 9, 0], [0x20, 0, 0x0b], pad * 2)
  const sum = (() => { const b = [0]; for (let k = 0; k < n + 2; k++) { b.push(0x41, 1, 0x10, ...uleb(k)); if (k) b.push(0x6a) } b.push(0x0b); return Buffer.from([...uleb(b.length), ...b]) })()
  const all = [...bodies, refBody, dropBody, sum]
  const codeBody = Buffer.concat([Buffer.from(uleb(all.length)), ...all])
  const mod = Buffer.concat([
    Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]),
    sec(1, vec([[0x60, 1, 0x7f, 1, 0x7f], [0x60, 0, 1, 0x7f]])),
    sec(3, vec([...Array.from({ length: n + 2 }, () => [0]), [1]])),
    sec(4, vec([[0x70, 0, 0]])),
    sec(5, vec([[0, 1]])),
    sec(7, vec([[...str('sum'), 0, ...uleb(n + 2)], [...str('memory'), 2, 0]])),
    sec(9, vec([[3, 0, ...vec([[0]])]])),
    sec(12, uleb(1)),
    Buffer.concat([Buffer.from([10, ...uleb(codeBody.length)]), codeBody]),
    sec(11, vec([[1, ...uleb(2), 7, 7]]))
  ])
  assert.ok(WebAssembly.validate(mod) && mod.length > PART_BYTES)
  const want = (n * (n - 1)) / 2 + n + 2
  assert.equal((await WebAssembly.instantiate(mod)).instance.exports.sum(), want)

  const { parts, manifest } = splitKernel(mod)
  const [main, moved] = parts.map((p) => p.bytes)
  for (const b of [refBody, dropBody]) {
    assert.ok(main.includes(b), 'the body with ref.func or data.drop stays whole in the main module')
    assert.ok(!moved.includes(b.subarray(b.length - pad)), 'and is not in the moved module')
  }
  assert.ok(bodies.some((b) => moved.includes(b.subarray(b.length - pad + 1))), 'plain bodies were moved')
  const started = await instantiateKernel({ parts: [main, moved], link: manifest.link }, {})
  assert.equal(started.instance.exports.sum(), want, 'the two modules compute what the whole module computes')
})
