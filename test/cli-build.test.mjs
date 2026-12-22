// The command line, part 2 (own file so the runs share the machine): build in every format, STEP, and the examples.
import { edition } from '../editor/src/edition.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildFromText, exportFormat } from '../tools/lib.mjs'
import { recipeSchema } from '../tools/schema.mjs'
import { FIELDS, FEATURE_TYPES, EDGE_RULES } from '../editor/src/recipe.js'
const NEEDS_PRECISE = new Set(['soap-dish.3dparam']) // examples with a fillet or shell step

const root = fileURLToPath(new URL('..', import.meta.url))
const cli = join(root, 'tools/3dparam.mjs')
const run = (args, input) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', input, cwd: root })
const dir = mkdtempSync(join(tmpdir(), 'm3d-cli-'))
const write = (name, text) => (writeFileSync(join(dir, name), text), join(dir, name))
const plate = join(root, 'editor/templates/plate.3dparam')
const examples = readdirSync(join(root, 'examples')).filter((f) => f.endsWith('.3dparam'))
const poly = (r) => 0.5 * 48 * r * r * Math.sin((2 * Math.PI) / 48)

test('build: every format, the same bytes as the editor writes (the export of the shared writers)', async () => {
  const text = readFileSync(plate, 'utf8')
  const ref = await buildFromText(text)
  for (const ext of ['glb', 'stl', 'obj', 'ply', '3mf']) {
    const out = join(dir, 'plate.' + ext)
    const r = run(['build', plate, '--out', out])
    assert.equal(r.status, 0, r.stderr)
    const expected = await exportFormat(ext, { ...ref.part, name: ref.recipe.name })
    const got = readFileSync(out)
    if (ext === '3mf') assert.equal(got.length > 1000, true)
    else assert.ok(Buffer.compare(got, Buffer.from(expected)) === 0, ext)
    if (ext === 'obj') assert.match(got.toString('utf8', 0, 40), /^# OBJ/, 'OBJ is text')
  }
  const many = run(['build', plate, '--out', join(dir, 'm.glb'), '--out', join(dir, 'm.stl'), '--json'])
  assert.deepEqual(JSON.parse(many.stdout).written.map((w) => w.format), ['glb', 'stl'])
})
test('build: STEP comes from the precise kernel, and a recipe with a fillet too (the small edition refuses both and writes nothing)', () => {
  const out = join(dir, 'p.step')
  if (!edition.precise) {
    const r = run(['build', plate, '--out', out])
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /precise kernel is not included in this edition/)
    assert.throws(() => readFileSync(out), 'nothing is written')
    return
  }
  const r = run(['build', plate, '--out', out, '--json'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(JSON.parse(r.stdout).engine, 'precise')
  assert.match(readFileSync(out, 'utf8').slice(0, 20), /^ISO-10303-21;/)
  assert.equal(JSON.parse(run(['check', join(root, 'editor/templates/rounded-box.3dparam'), '--json']).stdout).engine, 'precise')
  const forced = write('mesh.3dparam', '{"format":"3dparam","version":1,"engine":"mesh","features":[{"type":"box","size":[5,5,5]},{"type":"fillet","radius":1}]}')
  assert.match(run(['check', forced]).stderr, /needs the precise kernel/)
})
test('every example checks ok through the command line (one watertight body for each part)', () => {
  assert.ok(examples.length >= 6)
  for (const f of examples) {
    if (!edition.precise && NEEDS_PRECISE.has(f)) {
      const r = run(['check', join(root, 'examples', f)]) // the small edition reads it and says why it is not calculated
      assert.equal(r.status, 1, f)
      assert.match(r.stderr, /needs the precise kernel \(not included in this edition\)/, f)
      continue
    }
    const j = JSON.parse(run(['check', join(root, 'examples', f), '--json']).stdout)
    assert.equal(j.ok, true, f)
    assert.equal(j.watertight, true, f)
    assert.equal(j.parts, j.parts_list ? j.parts_list.rows.length : 1, f) // an example with an assembly has one body for each of its parts
  }
})
test('examples against their formulas', async () => {
  const j = async (f, o) => (await buildFromText(readFileSync(join(root, 'examples', f), 'utf8'), o)).analysis
  const slot = (16 - 5.5) * 5.5 + poly(2.75)
  const br = await j('bracket-two-slots.3dparam')
  assert.ok(Math.abs(br.volume_mm3 - ((50 * 3 + 35 * 3) * 25 - 2 * slot * 3)) < 1e-6, `bracket ${br.volume_mm3}`)
  assert.deepEqual(br.size_mm.map((v) => Math.round(v * 1e6) / 1e6), [50, 25, 38])
  const fl = await j('flange.3dparam')
  assert.ok(Math.abs(fl.volume_mm3 - (poly(40) * 8 - poly(12) * 8 - 6 * (poly(3.25) * 5 + poly(5.5) * 3))) < 1e-6, `flange ${fl.volume_mm3}`)
  assert.equal(fl.holes_genus, 7)
  const cross = await j('cross-spacer.3dparam')
  assert.ok(Math.abs(cross.volume_mm3 - (28 * 3 * 2 + 3 * 25 * 2)) < 1e-9)
  const pp = await j('post-plate.3dparam')
  assert.ok(Math.abs(pp.volume_mm3 - (60 * 40 * 3 + 4 * poly(4) * 10 - 4 * poly(1.25) * 13)) < 1e-6, `post plate ${pp.volume_mm3}`)
  const cl = await j('pipe-clamp.3dparam')
  assert.deepEqual(cl.size_mm.map((v) => Math.round(v * 100) / 100), [49, 14, 14])
  if (edition.precise) {
    const sd = await j('soap-dish.3dparam')
    assert.deepEqual(sd.size_mm.map((v) => Math.round(v * 1e3) / 1e3), [110, 75, 22])
  }
})
test.after(() => rmSync(dir, { recursive: true, force: true }))

