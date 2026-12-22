#!/usr/bin/env node
// 3dparam: the command line of the 3D Modeler. The SAME code as the editor (editor/src and the vendored kernels), without Orca.
// For agents and tests: check a recipe, turn it into a 3D file.
//
//   node tools/3dparam.mjs check <recipe.3dparam> [--param name=value ...] [--json] [--engine mesh|precise] [--min-wall <mm>]
//   node tools/3dparam.mjs build <recipe.3dparam> --out <file>.glb|.3mf|.stl|.obj|.ply|.step [--out <file> ...] [--assembled] [--param name=value ...] [--json]
//   node tools/3dparam.mjs schema                      the JSON Schema of the recipe format
//   node tools/3dparam.mjs help
//
// `--assembled` writes the parts where the recipe's assembly puts them (GLB and STEP, to look at and to pass on); without it every file has the print layout.
// `-` reads the recipe from standard input. Exit code: 0 ok, 1 the recipe has a problem (printed as file:line:column: error: ..., or as JSON with
// --json; also when the parts of an assembly do not fit as wanted), 2 wrong command line. A STEP file (and a recipe with fillet, chamfer or shell) needs the precise kernel, which only the full edition has; the small edition reports such a recipe with exit code 1.
import { readFileSync, writeFileSync } from 'node:fs'
import { extname, basename } from 'node:path'
import { buildFromText, exportFormat } from './lib.mjs'
import { RecipeError, parseRecipe, planRecipe } from '../editor/src/recipe.js'
import { locateError, locatePath, EXPECTED_EN } from '../editor/src/locate.js'
import { fitMessage } from '../editor/src/assembly.js'
import { assembledParts, numbersOf, partsList } from '../editor/src/assembly-view.js'
import { recipeSchema } from './schema.mjs'

const USAGE = `usage: 3dparam check <recipe> [--param name=value ...] [--json] [--engine mesh|precise] [--min-wall <mm>]
       3dparam build <recipe> --out <file>.glb|.3mf|.stl|.obj|.ply|.step [--out <file> ...] [--assembled] [--param name=value ...] [--json]
       3dparam schema | help`
const MAX_FIT_LINES = 20
const EXT = { '.glb': 'glb', '.3mf': '3mf', '.stl': 'stl', '.obj': 'obj', '.ply': 'ply', '.step': 'step', '.stp': 'step' }

function parseArgs(argv) {
  const o = { cmd: argv[0], file: null, out: [], params: {}, json: false, assembled: false, engine: undefined, minWall: undefined }
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`)
      return argv[++i]
    }
    if (a === '--json') o.json = true
    else if (a === '--assembled') o.assembled = true
    else if (a === '--out') o.out.push(next())
    else if (a === '--param') {
      const kv = next()
      const eq = kv.indexOf('=')
      if (eq < 1) throw new Error(`--param wants name=value, got ${kv}`)
      const v = kv.slice(eq + 1)
      o.params[kv.slice(0, eq)] = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(v.trim()) ? Number(v) : v
    } else if (a === '--engine') {
      o.engine = next()
      if (!['mesh', 'precise'].includes(o.engine)) throw new Error('--engine is mesh or precise')
    } else if (a === '--min-wall') {
      o.minWall = Number(next())
      if (!(o.minWall >= 0 && o.minWall <= 20)) throw new Error('--min-wall is a number of millimetres from 0 to 20')
    }
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`)
    else if (o.file === null) o.file = a
    else throw new Error(`unexpected argument ${a}`)
  }
  return o
}

const readText = (file) => (file === '-' ? readFileSync(0, 'utf8') : readFileSync(file, 'utf8'))

/** A problem of the recipe as one object (and, for people, as file:line:column: error: ...). */
function problem(file, text, e) {
  if (!(e instanceof RecipeError)) return { message: 'internal error: ' + String((e && e.message) || e), code: 'internal', step: -1, path: '' }
  const at = locateError(text, e)
  const hint = at && at.expected ? ` (expected ${EXPECTED_EN[at.expected] || at.expected})` : ''
  return { message: e.message + hint, code: e.code, step: e.step, path: e.path, line: at ? at.line : undefined, column: at ? at.column : undefined, args: e.args }
}
const printProblem = (file, p) => console.error(`${file}:${p.line ?? 1}:${p.column ?? 1}: error: ${p.message}${p.step >= 0 ? ` [step ${p.step + 1}${p.path ? ', ' + p.path : ''}]` : p.path ? ` [${p.path}]` : ''}`)

/** The pairs that do not fit as wanted, in the form of a problem (file:line:column: error: ...). */
const fitProblems = (text, assembly) =>
  assembly.pairs.filter((p) => !p.ok).map((p) => {
    const at = locatePath(text, p.path)
    return { message: fitMessage(p), code: 'fit', step: -1, path: p.path, line: at ? at.line : undefined, column: at ? at.column : undefined }
  })

/** The parts list with rounded numbers: { rows: [{ name, count, size_mm, volume_cm3, weight_g }], pieces, weight_g }. */
function listOf(res, density) {
  const { rows, pieces, weight_g } = partsList(res.plan.assembly, numbersOf(res), density)
  return { rows: rows.map((r) => ({ ...r, size_mm: r.size_mm.map((v) => +v.toFixed(4)), volume_cm3: +r.volume_cm3.toFixed(4), weight_g: +r.weight_g.toFixed(3) })), pieces, weight_g: +weight_g.toFixed(3) }
}

function summary(res, file) {
  const a = res.analysis
  const p = res.recipe.print || {}
  const density = p.density ?? 1.24
  return {
    ok: true,
    file: file === '-' ? '(stdin)' : basename(file),
    name: res.recipe.name || '',
    engine: res.engine || (res.plan.engine === 'precise' ? 'precise' : 'mesh'),
    watertight: a.watertight,
    size_mm: a.size_mm.map((v) => +v.toFixed(4)),
    volume_cm3: +(a.volume_mm3 / 1000).toFixed(4),
    weight_g: +((a.volume_mm3 / 1000) * density).toFixed(3),
    density_g_cm3: density,
    area_cm2: +(a.area_mm2 / 100).toFixed(3),
    parts: a.parts, // bodies that do not touch (a lid next to a tub is 2)
    per_part: a.perPart ? a.perPart.map((p) => ({ name: p.name, size_mm: p.size_mm.map((v) => +v.toFixed(4)), volume_cm3: +(p.volume_mm3 / 1000).toFixed(4) })) : undefined, // the named parts of a recipe with several parts
    overhang: res.overhang ? { limit_deg: res.overhang.limit, area_cm2: +(res.overhang.area_mm2 / 100).toFixed(3), fraction: +res.overhang.fraction.toFixed(4) } : null,
    holes_genus: a.holes_genus,
    triangles: a.triangles,
    thin_wall: res.thin ? { min_mm: res.thin.min === null ? null : +res.thin.min.toFixed(3), limit_mm: res.thin.minWall, hint: res.thin.hint, sampled: res.thin.sampled } : null,
    assembly: res.assembly, // the fit check: { ok, instances, pairs, not_near }
    parts_list: res.assembly ? listOf(res, density) : undefined, // how often each part is needed
    params: res.plan.params,
    steps: res.plan.steps.map((s) => ({ step: s.index + 1, type: s.type, name: s.name, part: s.part || undefined, op: s.op, instances: s.placements.length }))
  }
}

/** A wrong command line: exit code 2; as JSON when --json was among the arguments (an agent can parse it). */
function usage(message, json) {
  if (json) console.log(JSON.stringify({ ok: false, error: { code: 'usage', message, usage: USAGE } }, null, 2))
  else console.error('3dparam: ' + message + '\n' + USAGE)
  return 2
}
const argv0json = process.argv.includes('--json')

async function main() {
  let o
  try {
    o = parseArgs(process.argv.slice(2))
  } catch (e) {
    return usage(e.message, argv0json)
  }
  if (!o.cmd || o.cmd === 'help' || o.cmd === '--help') return console.log(USAGE), 0
  if (o.cmd === 'schema') return console.log(JSON.stringify(recipeSchema(), null, 2)), 0
  if (!['check', 'build'].includes(o.cmd) || !o.file) return usage(`a command (check or build) and a recipe file are needed`, o.json)
  if (o.cmd === 'build' && !o.out.length) return usage('build needs --out <file>', o.json)
  if (o.cmd === 'check' && o.out.length) return usage('check does not write files; use build --out', o.json)
  const formats = o.out.map((f) => EXT[extname(f).toLowerCase()])
  if (o.engine === 'mesh' && formats.includes('step')) return usage('a STEP file needs the precise kernel; leave out --engine mesh', o.json)
  if (o.assembled && (o.cmd !== 'build' || formats.some((f) => f !== 'glb' && f !== 'step'))) return usage('--assembled is for build with a .glb or .step file; the other formats are for printing and keep the print layout', o.json)
  if (formats.includes(undefined)) {
    return usage(`the extension of --out must be one of ${Object.keys(EXT).join(' ')}`, o.json)
  }
  let text
  try {
    text = readText(o.file)
  } catch (e) {
    return usage(`cannot read ${o.file}: ${e.code || e.message}`, o.json)
  }
  let res = null
  try {
    // the precise kernel is needed for STEP and for the steps that ask for it
    const engine = o.engine || (formats.includes('step') ? 'precise' : undefined)
    if (engine === 'mesh') planRecipe(parseRecipe(text)) // a recipe the mesh kernel cannot make is reported by buildFromText below
    res = await buildFromText(text, { overrides: o.params, minWall: o.minWall, engine })
    if (o.assembled && !res.plan.assembly) return usage('--assembled: the recipe has no "assembly"', o.json)
    const info = summary(res, o.file)
    const written = []
    if (o.cmd === 'build') {
      for (const [k, file] of o.out.entries()) {
        const format = formats[k]
        const name = res.recipe.name || 'Model'
        const parts = o.assembled ? assembledParts(res.plan.assembly, res.partList).parts : res.partList.length > 1 ? res.partList : { ...res.part, name }
        const bytes = format === 'step' ? await res.step({ assembled: o.assembled }) : await exportFormat(format, parts)
        writeFileSync(file, bytes)
        written.push({ file, format, bytes: bytes.length })
      }
      info.written = written
    }
    const misfits = res.assembly ? fitProblems(text, res.assembly) : []
    if (misfits.length) {
      info.ok = false
      info.error = misfits[0] // the first one; all of them are in assembly.pairs
    }
    if (o.json) console.log(JSON.stringify(info, null, 2))
    else {
      const t = info.thin_wall
      console.log(`${info.file}: ${misfits.length ? 'DOES NOT FIT' : 'ok'} (${info.engine} kernel) ${info.size_mm.join(' x ')} mm, ${info.volume_cm3} cm3, ${info.weight_g} g, ${info.parts} part(s), ${info.watertight ? 'watertight' : 'NOT watertight'}, ${info.triangles} triangles`)
      if (t) console.log(`thin wall: ${t.min_mm === null ? 'n/a' : t.min_mm + ' mm'} (hint limit ${t.limit_mm} mm${t.hint ? ': THIN WALL' : ''})`)
      if (info.overhang && info.overhang.area_cm2 > 0) console.log(`overhang: ${info.overhang.area_cm2} cm2 (${+(info.overhang.fraction * 100).toFixed(1)} %) steeper than ${info.overhang.limit_deg} deg`)
      for (const w of written) console.log(`wrote ${w.file} (${w.format}, ${w.bytes} bytes)`)
      if (res.assembly) {
        const { instances, pairs } = res.assembly
        console.log(`parts list: ${info.parts_list.rows.map((r) => `${r.count} x ${r.name}`).join(', ')}`)
        console.log(`assembly: ${instances.length} instance(s), ${pairs.length} near or listed pair(s), ${misfits.length ? misfits.length + ' DO NOT FIT' : 'all fit'}`)
        for (const p of pairs.filter((x) => x.ok).slice(0, MAX_FIT_LINES)) console.log(`fit: ${fitMessage(p)}`)
        for (const m of misfits.slice(0, MAX_FIT_LINES)) printProblem(info.file, m)
        if (Math.max(misfits.length, pairs.length - misfits.length) > MAX_FIT_LINES) console.log(`(at most ${MAX_FIT_LINES} pairs of each kind are listed; --json has all)`)
      }
    }
    return misfits.length ? 1 : 0
  } catch (e) {
    if (e && e.code === 'unknownparam') return usage(e.message, o.json) // the call is wrong, not the recipe
    if (e && (e.code === 'EACCES' || e.code === 'ENOENT' || e.code === 'EISDIR' || e.syscall === 'open')) return usage(`cannot write: ${e.code || e.message}`, o.json)
    const p = problem(o.file, text, e)
    if (o.json) console.log(JSON.stringify({ ok: false, file: o.file === '-' ? '(stdin)' : basename(o.file), error: p }, null, 2))
    else printProblem(o.file === '-' ? '(stdin)' : o.file, p)
    return 1
  } finally {
    if (res && res.dispose) res.dispose()
  }
}

const code = await main()
process.stdout.write('', () => process.exit(code)) // after the output is out: process.exit() on a pipe cuts it at 64 KB
