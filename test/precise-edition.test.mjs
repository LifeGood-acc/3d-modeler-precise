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
  assert.equal(m.version, '0.15.1')
  assert.match(readFileSync(here('../PRECISE-EDITION.md'), 'utf8'), /3D Modeler Precise 0\.15\.1/)
  // item 1196: editor and panel carry the edition's name (ids stay 'modeler', Orca keys them per plugin); a short description that says to install only one
  for (const c of [...m.contributes.customEditors, ...m.contributes.panels]) assert.deepEqual([c.id, c.title], ['modeler', '3D Modeler Precise'])
  assert.ok(m.description.length >= 200 && m.description.length <= 250, `the description has ${m.description.length} characters`)
  assert.match(m.description, /Install this or 3D Modeler, not both: both open \.3dparam\./)
  assert.equal(readFileSync(here('../CHANGELOG.md'), 'utf8').match(/^## (\d+\.\d+\.\d+)/m)[1], m.version, 'the newest changelog entry is this version')
  assert.ok(readFileSync(here('../README.md'), 'utf8').includes('https://github.com/LifeGood-acc/3d-modeler)'), 'the README links the small edition')
})

test('the kernel module is raw WebAssembly in parts of at most 16 MiB (item 1187): the worker loads the parts list, the texts name it, no .gz anywhere', () => {
  const w = readFileSync(here('../editor/worker-precise.js'), 'utf8') + readFileSync(here('../editor/src/kernel-parts.js'), 'utf8') // the worker loads through kernel-parts.js
  assert.match(w, /'\.\/vendor\/occt\/'/)
  assert.match(w, /PARTS_MANIFEST = 'replicad_single\.parts\.json'/)
  assert.match(w, /crypto\.subtle\.digest\('SHA-256'/)
  assert.doesNotMatch(w, /\.wasm\.gz|DecompressionStream|replicad_single\.wasm'\)/)
  for (const lang of ['de', 'en']) {
    assert.match(STRINGS[lang].about_swap, /replicad_single\.wasm, .*replicad_single\.parts\.json; tools\/split-kernel\.mjs/)
    assert.doesNotMatch(STRINGS[lang].about_swap + STRINGS[lang].about_offer, /\.wasm\.gz|QUELLANGEBOT|LIZENZEN/)
  }
  const m = JSON.parse(readFileSync(here('../editor/vendor/occt/replicad_single.parts.json'), 'utf8'))
  assert.ok(m.parts.length >= 2 && m.bytes > 16 * 1024 * 1024)
  for (const p of m.parts) assert.ok(readFileSync(here('../editor/vendor/occt/' + p.file)).length <= 16 * 1024 * 1024, p.file)
})

test('tools/split-kernel.mjs: parts and back give the same bytes, every part at most 15 MiB; a changed part, a foreign file name and a non-module are refused', async () => {
  const { splitKernel, writeKernel, joinKernel, PART_BYTES } = await import('../tools/split-kernel.mjs')
  const { mkdtempSync, writeFileSync, rmSync, readdirSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'split-kernel-'))
  try {
    const mod = Buffer.alloc(2 * PART_BYTES + 5, 7)
    mod.writeUInt32BE(0x0061736d, 0)
    writeFileSync(join(dir, 'replicad_single.9.wasm'), 'an old part') // a part of an earlier build is removed
    writeFileSync(join(dir, 'replicad_single.js'), 'glue') // anything else stays
    const m = writeKernel(dir, mod)
    assert.deepEqual(m.parts.map((p) => p.bytes), [PART_BYTES, PART_BYTES, 5])
    assert.deepEqual(readdirSync(dir).sort(), ['replicad_single.1.wasm', 'replicad_single.2.wasm', 'replicad_single.3.wasm', 'replicad_single.js', 'replicad_single.parts.json'])
    assert.ok(joinKernel(dir).equals(mod))
    writeFileSync(join(dir, 'replicad_single.2.wasm'), Buffer.alloc(PART_BYTES, 8))
    assert.throws(() => joinKernel(dir), /do not match/)
    writeFileSync(join(dir, 'replicad_single.parts.json'), JSON.stringify({ ...m, parts: [{ file: '../x.wasm' }] }))
    assert.throws(() => joinKernel(dir), /no valid list/)
    assert.throws(() => splitKernel(Buffer.from('not wasm')), /not a WebAssembly module/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})