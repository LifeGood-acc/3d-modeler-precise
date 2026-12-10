// The command line (tools/3dparam.mjs) and the examples: what an agent runs. The files must be the same bytes the editor makes.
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

const root = fileURLToPath(new URL('..', import.meta.url))
const cli = join(root, 'tools/3dparam.mjs')
const run = (args, input) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', input, cwd: root })
const dir = mkdtempSync(join(tmpdir(), 'm3d-cli-'))
const write = (name, text) => (writeFileSync(join(dir, name), text), join(dir, name))
const plate = join(root, 'editor/templates/plate.3dparam')
const poly = (r) => 0.5 * 48 * r * r * Math.sin((2 * Math.PI) / 48)

test('check: ok line, thin wall line, exit 0; --json has the numbers an agent needs', () => {
  const r = run(['check', plate])
  assert.equal(r.status, 0)
  assert.match(r.stdout, /^plate\.3dparam: ok \(mesh kernel\) 80 x 50 x 6 mm, 22\.7129 cm3, 28\.164 g, 1 part\(s\), watertight, 1000 triangles/)
  assert.match(r.stdout, /thin wall: 5\.5\d* mm \(hint limit 1\.2 mm\)/)
  const j = JSON.parse(run(['check', plate, '--json']).stdout)
  assert.equal(j.ok, true)
  assert.deepEqual(j.size_mm, [80, 50, 6])
  assert.equal(j.watertight, true)
  assert.equal(j.steps.length, 3)
  assert.equal(j.params.length, 80)
  assert.equal(j.engine, 'mesh')
})
test('check: a problem is file:line:column: error with step and path, exit 1; --json too', () => {
  const bad = write('bad.3dparam', '{\n  "format": "3dparam",\n  "version": 1,\n  "params": { "w": 20 },\n  "features": [\n    { "type": "box", "size": ["w", 10, 5] },\n    { "type": "hole", "d": "w/0" }\n  ]\n}\n')
  const r = run(['check', bad])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /bad\.3dparam:7:\d+: error: feature 2: d: result is not finite \[step 2, features\[1\]\.d\]/)
  const j = JSON.parse(run(['check', bad, '--json']).stdout)
  assert.deepEqual([j.ok, j.error.step, j.error.path, j.error.line, j.error.code], [false, 1, 'features[1].d', 7, 'expr'])
  const syntax = write('syntax.3dparam', '{\n  "format": "3dparam",\n  "version": 1,\n  "features": [\n    { "type": "box", "size": [1, 2, 3], },\n  ]\n}\n')
  const s = run(['check', syntax])
  assert.equal(s.status, 1)
  assert.match(s.stderr, /syntax\.3dparam:5:41: error: not valid JSON.*\(expected a "key" in quotes\)/)
  assert.equal(run(['check', '-'], '{}').status, 1)
  const unknown = write('unknown.3dparam', '{"format":"3dparam","version":1,"features":[{"type":"box","size":[1,1,1],"colour":"red"}]}')
  assert.match(run(['check', unknown]).stderr, /unknown field "colour" \(allowed: .*\) \[step 1, features\[0\]\.colour\]/)
})
test('check: --param overrides a parameter (a number or an expression) without touching the file', () => {
  const j = JSON.parse(run(['check', join(root, 'editor/templates/spacer.3dparam'), '--param', 'm=5', '--param', 'h=2*10', '--json']).stdout)
  assert.deepEqual(j.size_mm, [12, 12, 20])
  assert.equal(j.params.id, 5.5)
})
test('usage: wrong calls give exit 2 and the usage text', () => {
  for (const args of [[], ['frobnicate', 'x'], ['build', plate], ['build', plate, '--out', 'x.txt'], ['check'], ['check', plate, '--bogus'], ['check', plate, '--engine', 'warp'], ['check', '/no/such/file.3dparam'], ['check', plate, '--param', 'lenght=5'], ['check', plate, '--min-wall', 'abc'], ['check', plate, '--out', 'x.glb'], ['build', plate, '--out', '/no/such/dir/x.glb']]) {
    const r = run(args)
    assert.equal(r.status, args.length === 0 ? 0 : 2, JSON.stringify(args))
    assert.match(r.stdout + r.stderr, /usage|cannot read|cannot write/)
  }
})
test('usage errors are JSON with --json (an agent can parse them); an unknown parameter names the known ones', () => {
  const j = JSON.parse(run(['check', plate, '--param', 'lenght=5', '--json']).stdout)
  assert.deepEqual([j.ok, j.error.code], [false, 'usage'])
  assert.match(j.error.message, /unknown parameter "lenght" \(known: length, width/)
  assert.equal(run(['check', plate, '--min-wall', '-3', '--json']).status, 2)
})
test('schema: generated from the reader\'s tables; the committed file is current; it describes every type and field', () => {
  const schema = recipeSchema()
  assert.equal(readFileSync(join(root, 'docs/3dparam.schema.json'), 'utf8'), JSON.stringify(schema, null, 2) + '\n', 'run: node tools/3dparam.mjs schema > docs/3dparam.schema.json')
  const types = schema.properties.features.items.oneOf.map((f) => f.properties.type.const)
  assert.deepEqual(types, FEATURE_TYPES)
  for (const f of schema.properties.features.items.oneOf) for (const k of FIELDS[f.properties.type.const]) assert.ok(k in f.properties, `${f.properties.type.const}.${k}`)
  assert.deepEqual(schema.properties.features.items.oneOf[7].properties.edges.oneOf[0].enum, EDGE_RULES)
  assert.equal(JSON.parse(run(['schema']).stdout).title, schema.title)
})
test('the format document mentions every type, field and edge rule (it cannot fall behind the tables)', () => {
  const doc = readFileSync(join(root, 'docs/FORMAT.md'), 'utf8')
  for (const t of FEATURE_TYPES) assert.ok(doc.includes('`' + t + '`'), t)
  for (const t of FEATURE_TYPES) for (const f of FIELDS[t]) assert.ok(doc.includes('`' + f + '`'), `${t}.${f}`)
  for (const r of EDGE_RULES) assert.ok(doc.includes('`' + r + '`'), r)
  const guide = readFileSync(join(root, 'docs/AGENT-GUIDE.md'), 'utf8')
  for (const r of EDGE_RULES.filter((x) => x !== 'all')) assert.ok(guide.includes('`' + r + '`'), 'guide: ' + r)
})

const examples = readdirSync(join(root, 'examples')).filter((f) => f.endsWith('.3dparam'))
