// A .3dparam recipe is DATA: parameters (numbers or expressions) and an ordered list of features. Nothing in it is executed.
// This module reads the text, checks every field against the tables below (an unknown key is an error) and turns the recipe into a
// PLAN: the same steps with every expression evaluated to a number. It needs no WebAssembly, so it runs (and is fuzzed) anywhere.
// The geometry kernels (kernel-manifold.js, later the precise one) only execute a plan.
import { ExprError, MAX_PARAMS, evaluate, resolveParamsSafe } from './expr.js'
import { edition } from './edition.js'

export const FORMAT = '3dparam'
export const VERSION = 1
export const MAX_TEXT = 1 << 20 // bytes of recipe text a reader looks at
export const MAX_FEATURES = 200
export const MAX_INSTANCES = 2000
export const MAX_INSTANCES_PRECISE = 400 // the precise kernel (OpenCascade) slows down faster than the number of instances: measured on the flange example, 400 holes 9 s, 500 20 s, 600 34 s, 2000 over 5 min and about 3 GB (item 1236)
export const MAX_POINTS = 1000
export const MAX_VALUE = 1e5 // mm: anything larger is a typo (1e30 used to give an "empty but valid" solid)
export const MAX_JSON_DEPTH = 24
export const SEG = 48 // circle segments unless a feature says otherwise
export const MAX_TRIS = 1_500_000 // rough triangle budget of a whole recipe (instances x triangles of the tool); beyond it the kernel could run for minutes

/** The errors that are a notice, not a mistake: the recipe is fine, this edition just cannot calculate it (no precise kernel). */
export const isNotice = (e) => !!e && (e.code === 'noprecise' || e.code === 'noprecise_engine')

/** `step` is the 0-based feature index (or -1); `path` points at the field, like features[1].size[0]; `code` is a stable key for translations. */
export class RecipeError extends Error {
  constructor(message, { step = -1, path = '', code = 'recipe', args = {} } = {}) {
    super(message)
    this.step = step
    this.path = path
    this.code = code
    this.args = args
  }
  get featureIndex() {
    return this.step
  }
}

export const ROOT_KEYS = ['format', 'version', 'unit', 'name', 'engine', 'params', 'features', 'print', 'assembly']
export const ENGINES = ['auto', 'mesh', 'precise']
const PARAM_KEYS = ['value', 'label', 'min', 'max', 'unit']
export const PARAM_UNITS = ['mm', 'deg', 'count']
const PRINT_KEYS = ['minWall', 'density', 'material', 'overhang']
const PROFILE_KEYS = { rect: ['w', 'h', 'r'], circle: ['d', 'segments'], slot: ['length', 'width'], ngon: ['n', 'd'], polygon: ['points'] }
const PATTERN_KEYS = { linear: ['n', 'd'], circular: ['n', 'angle', 'center'] }
export const FEATURE_TYPES = ['box', 'cylinder', 'sphere', 'extrude', 'revolve', 'hole', 'fillet', 'chamfer', 'shell']
/** Steps that change the body so far instead of adding a solid: they need the precise kernel (OpenCascade). */
export const MODIFIER_TYPES = ['fillet', 'chamfer', 'shell']
/** Which edges a fillet or chamfer takes: rules instead of clicks. Only sharp edges (a dihedral angle of 10° or more) are ever taken, never a seam of a cylinder. */
export const EDGE_RULES = ['all', 'outer', 'inner', 'top', 'bottom', 'holes', 'parallel-x', 'parallel-y', 'parallel-z']
export const SHELL_OPEN = ['top', 'bottom']
const OPS = ['add', 'cut', 'intersect']
const COMMON = ['type', 'name', 'part', 'op', 'at', 'rotate', 'positions', 'pattern', 'mirror']
export const MAX_PARTS = 24
/** The assembly: where the parts sit when they are put together (the features place them side by side, as they are printed) and which fit is wanted. */
export const ASSEMBLY_KEYS = ['instances', 'pairs']
export const INSTANCE_KEYS = ['id', 'part', 'from', 'at', 'rotate']
export const PAIR_KEYS = ['a', 'b', 'expect', 'min', 'max']
export const EXPECTS = ['contact', 'gap', 'overlap']
export const MAX_ASSEMBLY_INSTANCES = 100
export const MAX_ASSEMBLY_PAIRS = 500
export const MAX_FIT_GAP = 5 // mm: the search for the distance of two bodies gets slow with its reach (measured: 1 mm 2 ms, 20 mm 2.8 s on dense meshes)
export const FIELDS = {
  box: ['size'],
  cylinder: ['d', 'h', 'd2', 'segments'],
  sphere: ['d', 'segments'],
  extrude: ['profile', 'h'],
  revolve: ['profile', 'angle'],
  hole: ['d', 'depth', 'z', 'counterbore', 'countersink'],
  fillet: ['radius', 'edges'],
  chamfer: ['size', 'edges'],
  shell: ['thickness', 'open']
}
const AXES = ['x', 'y', 'z']
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

const fail = (message, where = {}) => {
  throw new RecipeError(message, where)
}

/** A parameter label: text, or one text per language (`{ "en": "Length", "de": "Länge" }`, the "de" text is the German interface). */
export const validLabel = (l) =>
  (typeof l === 'string' && l.length <= 80) ||
  (isObj(l) && Object.keys(l).length <= 8 && Object.entries(l).every(([k, v]) => /^[a-z]{2}$/.test(k) && typeof v === 'string' && v.length <= 80))

/** The label to show for a parameter in `lang`: its text, else the English one, else the name. */
export function labelOf(name, entry, lang = 'en') {
  const l = isObj(entry) ? entry.label : undefined
  if (typeof l === 'string') return l
  if (isObj(l)) return l[lang] || l.en || name
  return name
}

/** Nesting depth of parsed JSON, counted without recursion (a hostile file must not overflow the stack). */
export function jsonDepth(v) {
  let max = 0
  const stack = [[v, 1]]
  while (stack.length) {
    const [x, d] = stack.pop()
    if (x === null || typeof x !== 'object') continue
    if (d > max) max = d
    if (d > MAX_JSON_DEPTH + 2) return d
    for (const k of Object.keys(x)) stack.push([x[k], d + 1])
  }
  return max
}

/** Parse + check the file text. Returns the recipe object, or throws RecipeError with a plain message. */
export function parseRecipe(text) {
  if (typeof text !== 'string') fail('recipe text expected', { code: 'text' })
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1) // a byte order mark (some editors on Windows write one)
  if (text.length > MAX_TEXT) fail(`recipe is larger than ${MAX_TEXT >> 10} KiB`, { code: 'big', args: { kib: MAX_TEXT >> 10 } })
  let r
  try {
    r = JSON.parse(text)
  } catch (e) {
    fail('not valid JSON: ' + String((e && e.message) || e).slice(0, 160), { code: 'json', args: { why: String((e && e.message) || e).slice(0, 160) } })
  }
  return checkRecipe(r)
}

/** Check an already parsed recipe object (the headline fields and their keys; the features are checked while planning). */
export function checkRecipe(r) {
  if (!isObj(r)) fail('recipe must be a JSON object', { code: 'object' })
  if (jsonDepth(r) > MAX_JSON_DEPTH) fail(`recipe is nested deeper than ${MAX_JSON_DEPTH} levels`, { code: 'depth', args: { max: MAX_JSON_DEPTH } })
  if (r.format !== FORMAT) fail(`"format" must be "${FORMAT}"`, { path: 'format', code: 'format', args: { want: FORMAT } })
  const extra = Object.keys(r).find((k) => !ROOT_KEYS.includes(k))
  if (extra) fail(`unknown field "${extra}" at the top level (allowed: ${ROOT_KEYS.join(', ')})`, { path: extra, code: 'topkey', args: { key: extra, allowed: ROOT_KEYS.join(', ') } })
  if (r.unit !== undefined && r.unit !== 'mm') fail('"unit" must be "mm" (the only unit in version 1)', { path: 'unit', code: 'unit' })
  if (r.version !== VERSION) fail(`"version" ${JSON.stringify(r.version)} is not supported (this reader: ${VERSION})`, { path: 'version', code: 'version', args: { got: String(r.version), want: VERSION } })
  if (r.engine !== undefined && !ENGINES.includes(r.engine)) fail(`"engine" must be one of ${ENGINES.join(', ')}`, { path: 'engine', code: 'engine', args: { allowed: ENGINES.join(', ') } })
  if (r.name !== undefined && (typeof r.name !== 'string' || r.name.length > 120)) fail('"name" must be text (at most 120 characters)', { path: 'name', code: 'name' })
  if (r.params !== undefined) {
    if (!isObj(r.params)) fail('"params" must be an object', { path: 'params', code: 'paramsobj' })
    if (Object.keys(r.params).length > MAX_PARAMS) fail(`at most ${MAX_PARAMS} parameters`, { path: 'params', code: 'maxparams', args: { max: MAX_PARAMS } })
    for (const [k, p] of Object.entries(r.params)) {
      const where = { path: `params.${k}` }
      if (isObj(p)) {
        const bad = Object.keys(p).find((x) => !PARAM_KEYS.includes(x))
        if (bad) fail(`parameter ${k}: unknown field "${bad}" (allowed: ${PARAM_KEYS.join(', ')})`, { ...where, code: 'paramkey', args: { name: k, key: bad } })
        if (p.label !== undefined && !validLabel(p.label)) fail(`parameter ${k}: label must be text (at most 80 characters) or { "en": "...", "de": "..." }`, { ...where, code: 'paramlabel', args: { name: k } })
        for (const m of ['min', 'max']) if (p[m] !== undefined && !(typeof p[m] === 'number' && Number.isFinite(p[m]))) fail(`parameter ${k}: ${m} must be a number`, { ...where, code: 'parammm', args: { name: k, key: m } })
        if (p.unit !== undefined && !PARAM_UNITS.includes(p.unit)) fail(`parameter ${k}: unit must be one of ${PARAM_UNITS.join(', ')}`, { ...where, code: 'paramunit', args: { name: k, allowed: PARAM_UNITS.join(', ') } })
        if (!('value' in p)) fail(`parameter ${k}: value is missing`, { ...where, code: 'paramvalue', args: { name: k } })
      }
      const v = isObj(p) ? p.value : p
      if (typeof v !== 'number' && typeof v !== 'string') fail(`parameter ${k}: a number or an expression is expected`, { ...where, code: 'paramtype', args: { name: k } })
    }
  }
  if (!Array.isArray(r.features) || r.features.length === 0) fail('"features" must be a non-empty list', { path: 'features', code: 'features' })
  if (r.features.length > MAX_FEATURES) fail(`at most ${MAX_FEATURES} features`, { path: 'features', code: 'maxfeatures', args: { max: MAX_FEATURES } })
  if (r.print !== undefined) {
    if (!isObj(r.print)) fail('"print" must be an object', { path: 'print', code: 'printobj' })
    const bad = Object.keys(r.print).find((k) => !PRINT_KEYS.includes(k))
    if (bad) fail(`print: unknown field "${bad}" (allowed: ${PRINT_KEYS.join(', ')})`, { path: `print.${bad}`, code: 'printkey', args: { key: bad } })
    const { minWall, density, material, overhang } = r.print
    if (overhang !== undefined && !(typeof overhang === 'number' && overhang >= 10 && overhang <= 80)) fail('print.overhang must be a number of degrees from 10 to 80', { path: 'print.overhang', code: 'printoverhang' })
    if (minWall !== undefined && !(typeof minWall === 'number' && minWall >= 0 && minWall <= 20)) fail('print.minWall must be a number from 0 to 20 (mm)', { path: 'print.minWall', code: 'printwall' })
    if (density !== undefined && !(typeof density === 'number' && density > 0 && density <= 30)) fail('print.density must be a number above 0 and at most 30 (g/cm³)', { path: 'print.density', code: 'printdensity' })
    if (material !== undefined && (typeof material !== 'string' || material.length > 40)) fail('print.material must be text (at most 40 characters)', { path: 'print.material', code: 'printmaterial' })
  }
  if (r.assembly !== undefined) checkAssemblyShape(r.assembly)
  return r
}

/** The unordered key of a pair of instance ids: a/b and b/a are the same pair. */
export const pairKey = (a, b) => JSON.stringify(a < b ? [a, b] : [b, a])

/** Check the form of "assembly": keys, lists, unique ids, pairs that name two different instances. Numbers and part names are checked while planning. */
function checkAssemblyShape(asm) {
  const keys = (o, allowed, where) => {
    const bad = Object.keys(o).find((k) => !allowed.includes(k))
    if (bad !== undefined) fail(`${where}: unknown field "${bad}" (allowed: ${allowed.join(', ')})`, { path: `${where}.${bad}`, code: 'asmkey', args: { where, key: bad, allowed: allowed.join(', ') } })
  }
  if (!isObj(asm)) fail('"assembly" must be an object with a list "instances"', { path: 'assembly', code: 'asmobj' })
  keys(asm, ASSEMBLY_KEYS, 'assembly')
  const { instances, pairs = [] } = asm
  if (!Array.isArray(instances) || instances.length === 0 || instances.length > MAX_ASSEMBLY_INSTANCES) fail(`assembly.instances must be a list of 1 to ${MAX_ASSEMBLY_INSTANCES} instances`, { path: 'assembly.instances', code: 'asminstances', args: { max: MAX_ASSEMBLY_INSTANCES } })
  const ids = new Set()
  instances.forEach((it, i) => {
    const where = `assembly.instances[${i}]`
    if (!isObj(it)) fail(`${where} must be an object`, { path: where, code: 'asmentry', args: { where } })
    keys(it, INSTANCE_KEYS, where)
    if (typeof it.id !== 'string' || it.id.trim() === '' || it.id.length > 60) fail(`${where}: "id" must be a name (text of 1 to 60 characters)`, { path: `${where}.id`, code: 'asmid', args: { where } })
    if (ids.has(it.id)) fail(`${where}: the id ${JSON.stringify(it.id)} is used twice`, { path: `${where}.id`, code: 'asmdup', args: { where, id: it.id } })
    ids.add(it.id)
  })
  if (!Array.isArray(pairs) || pairs.length > MAX_ASSEMBLY_PAIRS) fail(`assembly.pairs must be a list of at most ${MAX_ASSEMBLY_PAIRS} pairs`, { path: 'assembly.pairs', code: 'asmpairs', args: { max: MAX_ASSEMBLY_PAIRS } })
  const seen = new Set()
  pairs.forEach((p, i) => {
    const where = `assembly.pairs[${i}]`
    if (!isObj(p)) fail(`${where} must be an object`, { path: where, code: 'asmentry', args: { where } })
    keys(p, PAIR_KEYS, where)
    for (const k of ['a', 'b']) if (typeof p[k] !== 'string' || !ids.has(p[k])) fail(`${where}: "${k}" must be the id of an instance (known: ${[...ids].join(', ')})`, { path: `${where}.${k}`, code: 'asmref', args: { where, key: k, known: [...ids].join(', ') } })
    if (p.a === p.b) fail(`${where}: "a" and "b" must be two different instances`, { path: `${where}.b`, code: 'asmself', args: { where } })
    if (seen.has(pairKey(p.a, p.b))) fail(`${where}: the pair ${p.a} / ${p.b} is listed twice`, { path: where, code: 'asmpairdup', args: { where, a: p.a, b: p.b } })
    seen.add(pairKey(p.a, p.b))
    if (typeof p.expect !== 'string' || !EXPECTS.includes(p.expect)) fail(`${where}: "expect" must be one of ${EXPECTS.join(', ')}`, { path: `${where}.expect`, code: 'asmexpect', args: { where, allowed: EXPECTS.join(', ') } })
    const limits = ['min', 'max'].filter((k) => p[k] !== undefined)
    if (p.expect === 'gap' ? limits.length === 0 : limits.length > 0) fail(p.expect === 'gap' ? `${where}: a gap needs "min", "max" or both (mm)` : `${where}: "${limits[0]}" is only for "expect": "gap"`, { path: limits.length ? `${where}.${limits[0]}` : where, code: p.expect === 'gap' ? 'asmgapneeds' : 'asmgaponly', args: { where, key: limits[0] || '' } })
  })
}

/**
 * "assembly" -> { instances: [{ id, part (index into plan.parts), from, at, rotate }], pairs: [{ a, b (indexes of instances), expect, min, max, path }], parts (the names of plan.parts) } with every
 * expression evaluated, or null when the recipe has none.
 */
function planAssembly(asm, params, partNames) {
  if (asm === undefined) return null
  checkAssemblyShape(asm)
  const num = (v, where, sub) => {
    try {
      const x = evaluate(v, params)
      if (Math.abs(x) > MAX_VALUE) throw new ExprError(`${x} is out of range (at most ${MAX_VALUE} mm)`, 'range', { value: x, max: MAX_VALUE })
      return x
    } catch (e) {
      if (e instanceof ExprError) fail(`${where}: ${sub}: ${e.message}`, { path: `${where}.${sub}`, code: 'asmvalue', args: { where, what: sub, why: e.message, ecode: e.code, eargs: e.args } })
      throw e
    }
  }
  const known = partNames.map((n) => n || '(no name)').join(', ')
  const instances = asm.instances.map((it, i) => {
    const where = `assembly.instances[${i}]`
    const vec = (k) => {
      const v = it[k]
      if (v === undefined) return [0, 0, 0]
      if (!Array.isArray(v) || v.length !== 3) fail(`${where}: "${k}" needs 3 values`, { path: `${where}.${k}`, code: 'asmvec', args: { where, key: k } })
      return v.map((x, n) => num(x, where, `${k}[${n}]`))
    }
    const part = it.part === undefined ? partNames.indexOf('') : typeof it.part === 'string' && it.part !== '' ? partNames.indexOf(it.part) : -1
    if (part < 0 && it.part === undefined) fail(`${where}: "part" is missing (known parts: ${known})`, { path: where, code: 'asmnopart', args: { where, known } })
    if (part < 0) {
      const name = String(JSON.stringify(it.part)).slice(0, 80)
      fail(`${where}: there is no part ${name} (known: ${known})`, { path: `${where}.part`, code: 'asmpart', args: { where, part: name, known } })
    }
    return { id: it.id, part, from: vec('from'), at: vec('at'), rotate: vec('rotate') }
  })
  const index = new Map(instances.map((it, i) => [it.id, i]))
  const pairs = (asm.pairs || []).map((p, i) => {
    const where = `assembly.pairs[${i}]`
    const limit = (k) => {
      if (p[k] === undefined) return null
      const x = num(p[k], where, k)
      if (!(x >= 0 && x <= MAX_FIT_GAP)) fail(`${where}: "${k}" must be from 0 to ${MAX_FIT_GAP} mm (is ${x})`, { path: `${where}.${k}`, code: 'asmgaprange', args: { where, key: k, max: MAX_FIT_GAP, value: x } })
      return x
    }
    const min = limit('min')
    const max = limit('max')
    if (min !== null && max !== null && min > max) fail(`${where}: "min" (${min}) is larger than "max" (${max})`, { path: `${where}.min`, code: 'asmgaporder', args: { where, min, max } })
    return { a: index.get(p.a), b: index.get(p.b), expect: p.expect, min, max, path: where }
  })
  return { instances, pairs, parts: partNames }
}

/**
 * Recipe -> plan. `overrides` replaces parameter values (name -> number or expression) without touching the recipe.
 * Throws RecipeError (with step and path) for the first problem. The plan: { name, params, steps }, each step
 * { index, type, name, op, rot, placements: [{ t, rz }], mirror, shape }, shape kinds box, cylinder, sphere, extrude, revolve, hole.
 */
export function planRecipe(recipe, overrides = {}) {
  const merged = { ...(recipe.params || {}) }
  for (const [k, v] of Object.entries(overrides)) {
    if (!own(merged, k)) fail(`unknown parameter ${JSON.stringify(k)} (known: ${Object.keys(merged).join(', ') || 'none'})`, { path: `params.${k}`, code: 'unknownparam', args: { name: k, known: Object.keys(merged).join(', ') || '–' } })
    merged[k] = isObj(merged[k]) ? { ...merged[k], value: v } : v
  }
  const { values: params, errors } = resolveParamsSafe(merged)
  const bad = Object.keys(errors)[0]
  if (bad !== undefined) fail(`parameter ${bad}: ${errors[bad].message}`, { path: `params.${bad}`, code: 'param', args: { name: bad, why: errors[bad].message, ecode: errors[bad].code, eargs: errors[bad].args } })
  for (const [k, p] of Object.entries(recipe.params || {})) {
    if (!isObj(p)) continue
    if (typeof p.min === 'number' && params[k] < p.min) fail(`parameter ${k} = ${params[k]} is below its minimum ${p.min}`, { path: `params.${k}`, code: 'pmin', args: { name: k, value: params[k], limit: p.min } })
    if (typeof p.max === 'number' && params[k] > p.max) fail(`parameter ${k} = ${params[k]} is above its maximum ${p.max}`, { path: `params.${k}`, code: 'pmax', args: { name: k, value: params[k], limit: p.max } })
  }
  let budget = 0
  const seenParts = new Set()
  const steps = recipe.features.map((f, i) => {
    const pname = isObj(f) && typeof f.part === 'string' ? f.part : ''
    const first = !seenParts.has(pname)
    seenParts.add(pname)
    if (seenParts.size > MAX_PARTS) fail(`at most ${MAX_PARTS} parts`, { step: i, path: `features[${i}].part`, code: 'maxparts', args: { max: MAX_PARTS, n: i + 1 } })
    const st = planStep(f, i, params, first)
    budget += st.tris
    if (budget > MAX_TRIS) fail(`feature ${i + 1}: the recipe is too complex (about ${Math.round(budget / 1000)}k triangles of tools; at most ${MAX_TRIS / 1000}k): fewer instances or fewer segments`, { step: i, path: `features[${i}]`, code: 'toocomplex', args: { n: i + 1, tris: Math.round(budget / 1000), max: MAX_TRIS / 1000 } })
    return st
  })
  const parts = []
  for (const st of steps) {
    let p = parts.find((x) => x.name === st.part)
    if (!p) parts.push((p = { name: st.part, steps: [] }))
    p.steps.push(st)
  }
  const needsPrecise = steps.some((st) => st.modifier)
  const engine = recipe.engine || 'auto'
  // the small edition has no precise kernel: a recipe that needs it is understood and shown, but not calculated (a notice, not a mistake of the recipe); this comes before the contradiction with "mesh": the step cannot be made here either way
  if (!edition.precise) {
    const m = steps.find((st) => st.modifier)
    if (m) fail(`feature ${m.index + 1}: ${m.type} needs the precise kernel (not included in this edition)`, { step: m.index, path: `features[${m.index}]`, code: 'noprecise', args: { n: m.index + 1, type: m.type } })
    if (engine === 'precise') fail('the recipe asks for the precise kernel ("engine": "precise"), which is not included in this edition: remove "engine" or set it to "auto"', { path: 'engine', code: 'noprecise_engine', args: {} })
  }
  if (needsPrecise && engine === 'mesh') fail(`feature ${steps.find((st) => st.modifier).index + 1}: ${steps.find((st) => st.modifier).type} needs the precise kernel, but the recipe says "engine": "mesh"`, { step: steps.find((st) => st.modifier).index, path: 'engine', code: 'enginemesh', args: { n: steps.find((st) => st.modifier).index + 1 } })
  const chosen = needsPrecise || engine === 'precise' ? 'precise' : 'mesh'
  if (chosen === 'precise') checkPreciseLimit(steps, needsPrecise)
  const assembly = planAssembly(recipe.assembly, params, parts.map((p) => p.name))
  return { name: typeof recipe.name === 'string' ? recipe.name : '', params, steps, parts, assembly, print: recipe.print || {}, triEstimate: budget, needsPrecise, engine: chosen }
}

// The precise kernel (OpenCascade) calculates at most MAX_INSTANCES_PRECISE repeated tools; fails with a message that names the way out. The command line calls it too when `--engine precise` forces the kernel.
export function checkPreciseLimit(steps, needsPrecise, exportingStep = false) {
  let total = 0
  for (const st of steps) {
    if (st.placements.length > 1) total += st.placements.length // a single placement is no pattern: only repeated tools slow the kernel down
    if (total <= MAX_INSTANCES_PRECISE) continue
    const hint = exportingStep ? 'reduce the number of repeated tools before preparing STEP again' :
      needsPrecise ? 'fewer instances, or leave out the fillet, chamfer or shell (only the precise kernel can make them)' :
      'fewer instances, or set "engine": "mesh" (the mesh kernel calculates up to ' + MAX_INSTANCES + ')'
    const code = exportingStep ? 'preciselimit_step' : needsPrecise ? 'preciselimit_mod' : 'preciselimit'
    throw new RecipeError(`feature ${st.index + 1}: the precise kernel calculates at most ${MAX_INSTANCES_PRECISE} instances (this recipe has ${total} so far; more than that takes minutes and several GB of memory): ${hint}`, { step: st.index, path: `features[${st.index}]`, code, args: { n: st.index + 1, max: MAX_INSTANCES_PRECISE, total, mesh: MAX_INSTANCES } })
  }
}

/** The first pair of polygon edges that cross (not just neighbours that share a corner), or null. O(n²), n <= 1000. */
export function findCrossing(pts) {
  const n = pts.length
  const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const onSeg = (a, b, c) => Math.min(a[0], b[0]) <= c[0] && c[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= c[1] && c[1] <= Math.max(a[1], b[1])
  for (let i = 0; i < n; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue // neighbours share a corner
      const c = pts[j]
      const d = pts[(j + 1) % n]
      const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b)
      if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return [i, j]
      if ((o1 === 0 && onSeg(a, b, c)) || (o2 === 0 && onSeg(a, b, d)) || (o3 === 0 && onSeg(c, d, a)) || (o4 === 0 && onSeg(c, d, b))) return [i, j]
    }
  }
  return null
}

/** A rough number of triangles one instance of a shape makes (for the budget; not exact). */
export function estimateTris(shape) {
  const profileTris = (p) => (p.kind === 'polygon' ? p.points.length * 2 : p.kind === 'ngon' ? p.n * 2 : (p.kind === 'rect' && p.r === 0 ? 4 : SEG * 2) * (p.offset === null ? 1 : 2) + 4)
  switch (shape.kind) {
    case 'box':
      return 12
    case 'cylinder':
      return shape.segments * 4
    case 'sphere':
      return Math.ceil((shape.segments * shape.segments) / 2)
    case 'extrude':
      return profileTris(shape.profile) * 2 + 8
    case 'revolve':
      return SEG * profileTris(shape.profile)
    case 'hole':
      return SEG * 4 * (1 + (shape.counterbore ? 1 : 0) + (shape.countersink ? 2 : 0))
    default:
      return 0 // fillet, chamfer, shell
  }
}

function planStep(f, i, params, first) {
  const base = `features[${i}]`
  const w = `feature ${i + 1}`
  const err = (msg, sub = '', code = 'feature', args = {}) => fail(`${w}: ${msg.startsWith(w) ? msg.slice(w.length).replace(/^\./, '') : msg}`, { step: i, path: sub ? `${base}.${sub}` : base, code, args: { n: i + 1, ...args, ...(typeof args.what === 'string' ? { what: args.what.replace(/^feature \d+\.?/, '') || 'polygon' } : {}) } })
  const num = (v, what, sub) => {
    try {
      const x = evaluate(v, params)
      if (Math.abs(x) > MAX_VALUE) throw new ExprError(`${x} is out of range (at most ${MAX_VALUE} mm)`, 'range', { value: x, max: MAX_VALUE })
      return x
    } catch (e) {
      if (e instanceof ExprError) err(`${what}: ${e.message}`, sub, 'expr', { what: what.replace(/^feature \d+\.?/, ''), why: e.message, ecode: e.code, eargs: e.args })
      throw e
    }
  }
  const vec = (v, n, what, sub, def) => {
    if (v === undefined) return def
    if (!Array.isArray(v) || v.length !== n) err(`${what} needs ${n} values`, sub, 'vecn', { what, n })
    return v.map((x, k) => num(x, `${what}[${k}]`, `${sub}[${k}]`))
  }
  const positive = (x, what, sub) => {
    if (!(x > 0)) err(`${what} must be greater than 0 (is ${x})`, sub, 'positive', { what, value: x })
    return x
  }
  const segs = (o, what, sub) => {
    if (o.segments === undefined) return SEG
    const n = Math.round(num(o.segments, `${what}.segments`, `${sub}.segments`))
    if (!(n >= 8 && n <= 256)) err(`${what}.segments must be 8..256 (is ${n})`, `${sub}.segments`, 'segments', { what, value: n })
    return n
  }

  if (!isObj(f) || typeof f.type !== 'string' || !FEATURE_TYPES.includes(f.type)) err(`unknown type ${JSON.stringify(isObj(f) ? f.type : f)} (known: ${FEATURE_TYPES.join(', ')})`, 'type', 'type', { type: JSON.stringify(isObj(f) ? f.type : f), known: FEATURE_TYPES.join(', ') })
  const modifier = MODIFIER_TYPES.includes(f.type)
  const allowed = modifier ? ['type', 'name', 'part', ...FIELDS[f.type]] : [...COMMON, ...FIELDS[f.type]]
  for (const k of Object.keys(f)) if (!allowed.includes(k)) err(`unknown field "${k}" (allowed: ${allowed.join(', ')})`, k, 'key', { key: k, allowed: allowed.join(', ') })
  if (f.name !== undefined && (typeof f.name !== 'string' || f.name.length > 120)) err('name must be text', 'name', 'fname')
  if (f.part !== undefined && (typeof f.part !== 'string' || f.part.trim() === '' || f.part.length > 60)) err('part must be a name (text of 1 to 60 characters)', 'part', 'part')
  const op = f.op === undefined ? 'add' : f.op
  if (typeof op !== 'string' || !OPS.includes(op)) err('op must be add, cut or intersect', 'op', 'op')
  if (f.type === 'hole' && f.op !== undefined && f.op !== 'cut') err('a hole always cuts; remove "op"', 'op', 'holeop')
  if (first && (op !== 'add' || f.type === 'hole' || modifier)) err(`the first feature${typeof f.part === 'string' ? ' of part ' + JSON.stringify(f.part) : ''} must add material`, modifier ? 'type' : 'op', 'first')

  // ----- 2D profile -----
  function profile(p, what, sub) {
    if (!isObj(p)) err(`${what}: profile missing`, sub, 'noprofile', { what })
    if (typeof p.kind !== 'string' || !own(PROFILE_KEYS, p.kind)) err(`${what}: unknown profile kind ${JSON.stringify(p.kind)}`, `${sub}.kind`, 'pkind', { what, kind: JSON.stringify(p.kind) })
    for (const k of Object.keys(p)) if (k !== 'kind' && k !== 'offset' && !PROFILE_KEYS[p.kind].includes(k)) err(`${what}: unknown profile field "${k}" (allowed: ${PROFILE_KEYS[p.kind].join(', ')}, offset)`, `${sub}.${k}`, 'pkey', { what, key: k })
    const out = { kind: p.kind, offset: null }
    switch (p.kind) {
      case 'rect': {
        out.w = positive(num(p.w, `${what}.w`, `${sub}.w`), `${what}.w`, `${sub}.w`)
        out.h = positive(num(p.h, `${what}.h`, `${sub}.h`), `${what}.h`, `${sub}.h`)
        out.r = p.r === undefined ? 0 : num(p.r, `${what}.r`, `${sub}.r`)
        if (out.r < 0 || out.r > Math.min(out.w, out.h) / 2) err(`${what}.r must be between 0 and half the short side`, `${sub}.r`, 'rectr', { what })
        break
      }
      case 'circle':
        out.d = positive(num(p.d, `${what}.d`, `${sub}.d`), `${what}.d`, `${sub}.d`)
        out.segments = segs(p, what, sub)
        break
      case 'slot': {
        out.length = num(p.length, `${what}.length`, `${sub}.length`)
        out.width = positive(num(p.width, `${what}.width`, `${sub}.width`), `${what}.width`, `${sub}.width`)
        if (out.length < out.width) err(`${what}.length must be at least the width`, `${sub}.length`, 'slotlen', { what })
        break
      }
      case 'ngon': {
        out.n = Math.round(num(p.n, `${what}.n`, `${sub}.n`))
        if (out.n < 3 || out.n > 256) err(`${what}.n must be 3..256`, `${sub}.n`, 'ngon', { what })
        out.d = positive(num(p.d, `${what}.d`, `${sub}.d`), `${what}.d`, `${sub}.d`)
        break
      }
      case 'polygon': {
        if (!Array.isArray(p.points) || p.points.length < 3 || p.points.length > MAX_POINTS) err(`${what}.points needs 3..${MAX_POINTS} points`, `${sub}.points`, 'points', { what, max: MAX_POINTS })
        out.points = orient(p.points.map((pt, k) => vec(pt, 2, `${what}.points[${k}]`, `${sub}.points[${k}]`)), what, `${sub}.points`)
        break
      }
    }
    if (p.offset !== undefined) out.offset = num(p.offset, `${what}.offset`, `${sub}.offset`)
    return out
  }

  if (modifier) {
    let shape
    if (f.type === 'shell') {
      const open = f.open === undefined ? 'top' : f.open
      if (typeof open !== 'string' || !SHELL_OPEN.includes(open)) err(`open must be one of ${SHELL_OPEN.join(', ')}`, 'open', 'shellopen', { allowed: SHELL_OPEN.join(', ') })
      shape = { kind: 'shell', thickness: positive(num(f.thickness, `${w}.thickness`, 'thickness'), `${w}.thickness`, 'thickness'), open }
    } else {
      const field = f.type === 'fillet' ? 'radius' : 'size'
      const rules = f.edges === undefined ? ['outer'] : Array.isArray(f.edges) ? f.edges : [f.edges]
      if (rules.length < 1 || rules.length > 8 || !rules.every((r) => typeof r === 'string' && EDGE_RULES.includes(r))) err(`edges must be one of ${EDGE_RULES.join(', ')} (or a list of them)`, 'edges', 'edges', { allowed: EDGE_RULES.join(', ') })
      shape = { kind: f.type, [field]: positive(num(f[field], `${w}.${field}`, field), `${w}.${field}`, field), edges: [...new Set(rules)] }
    }
    return { index: i, type: f.type, name: typeof f.name === 'string' ? f.name : '', part: typeof f.part === 'string' ? f.part : '', op: 'modify', rot: [0, 0, 0], placements: [], mirror: null, shape, tris: 0, modifier: true }
  }

  /** A polygon must enclose an area and not cross itself; one written clockwise is turned round (the kernels want counter-clockwise). */
  function orient(pts, what, sub) {
    let area = 0
    for (let k = 0; k < pts.length; k++) {
      const [x0, y0] = pts[k]
      const [x1, y1] = pts[(k + 1) % pts.length]
      area += x0 * y1 - x1 * y0
    }
    const crossing = findCrossing(pts)
    if (crossing) err(`${what}.points cross themselves (edge ${crossing[0] + 1} meets edge ${crossing[1] + 1}); the outline must not intersect itself`, sub, 'polycross', { what, a: crossing[0] + 1, b: crossing[1] + 1 })
    if (!(Math.abs(area) > 1e-9)) err(`${what}.points do not enclose an area (all on one line, or repeated)`, sub, 'polyarea', { what })
    return area < 0 ? [...pts].reverse() : pts
  }

  // ----- the shape of this feature -----
  let shape
  switch (f.type) {
    case 'box': {
      const size = vec(f.size, 3, `${w}.size`, 'size')
      if (!size) err('size is missing', 'size', 'nosize')
      size.forEach((v, k) => positive(v, `size ${'xyz'[k]}`, `size[${k}]`))
      shape = { kind: 'box', size }
      break
    }
    case 'cylinder': {
      const h = positive(num(f.h, `${w}.h`, 'h'), `${w}.h`, 'h')
      const d = positive(num(f.d, `${w}.d`, 'd'), `${w}.d`, 'd')
      const d2 = f.d2 === undefined ? d : num(f.d2, `${w}.d2`, 'd2')
      if (d2 < 0) err(`${w}.d2 must not be negative`, 'd2', 'd2')
      shape = { kind: 'cylinder', d, h, d2, segments: segs(f, w, '') }
      break
    }
    case 'sphere':
      shape = { kind: 'sphere', d: positive(num(f.d, `${w}.d`, 'd'), `${w}.d`, 'd'), segments: segs(f, w, '') }
      break
    case 'extrude':
      shape = { kind: 'extrude', profile: profile(f.profile, w, 'profile'), h: positive(num(f.h, `${w}.h`, 'h'), `${w}.h`, 'h') }
      break
    case 'revolve': {
      const angle = f.angle === undefined ? 360 : num(f.angle, `${w}.angle`, 'angle')
      if (!(angle > 0 && angle <= 360)) err(`${w}.angle must be greater than 0 and at most 360 (is ${angle})`, 'angle', 'angle', { value: angle })
      const rp = profile(f.profile, w, 'profile')
      if (rp.kind !== 'polygon' || rp.points.some((pt) => pt[0] < 0)) err('a revolve needs a polygon profile whose points all have x >= 0 (x is the distance from the axis)', 'profile', 'revolve')
      shape = { kind: 'revolve', profile: rp, angle }
      break
    }
    case 'hole': {
      const d = positive(num(f.d, `${w}.d`, 'd'), `${w}.d`, 'd')
      const through = f.depth === undefined || f.depth === 'through'
      shape = { kind: 'hole', d, through, depth: through ? null : positive(num(f.depth, `${w}.depth`, 'depth'), `${w}.depth`, 'depth'), z: f.z === undefined ? null : num(f.z, `${w}.z`, 'z'), counterbore: null, countersink: null }
      if (f.counterbore !== undefined) {
        const c = f.counterbore
        if (!isObj(c)) err('counterbore must be { d, depth }', 'counterbore', 'cbobj')
        for (const k of Object.keys(c)) if (k !== 'd' && k !== 'depth') err(`counterbore: unknown field "${k}"`, `counterbore.${k}`, 'key', { key: k, allowed: 'd, depth' })
        const cd = positive(num(c.d, `${w}.counterbore.d`, 'counterbore.d'), `${w}.counterbore.d`, 'counterbore.d')
        const cdepth = positive(num(c.depth, `${w}.counterbore.depth`, 'counterbore.depth'), `${w}.counterbore.depth`, 'counterbore.depth')
        if (cd <= d) err(`${w}.counterbore.d must be larger than the hole`, 'counterbore.d', 'cblarger')
        shape.counterbore = { d: cd, depth: cdepth }
      }
      if (f.countersink !== undefined) {
        const c = f.countersink
        if (!isObj(c)) err('countersink must be { d, angle }', 'countersink', 'csobj')
        for (const k of Object.keys(c)) if (k !== 'd' && k !== 'angle') err(`countersink: unknown field "${k}"`, `countersink.${k}`, 'key', { key: k, allowed: 'd, angle' })
        const sd = positive(num(c.d, `${w}.countersink.d`, 'countersink.d'), `${w}.countersink.d`, 'countersink.d')
        const ang = c.angle === undefined ? 90 : num(c.angle, `${w}.countersink.angle`, 'countersink.angle')
        if (sd <= d) err(`${w}.countersink.d must be larger than the hole`, 'countersink.d', 'cslarger')
        if (!(ang > 0 && ang < 180)) err(`${w}.countersink.angle must be between 0 and 180 (is ${ang})`, 'countersink.angle', 'csangle', { value: ang })
        shape.countersink = { d: sd, angle: ang }
      }
      break
    }
  }

  // ----- placement: at, rotate, positions, pattern, mirror -----
  const at = vec(f.at, 3, `${w}.at`, 'at', [0, 0, 0])
  const rot = vec(f.rotate, 3, `${w}.rotate`, 'rotate', [0, 0, 0])
  let list = [{ t: at, rz: 0 }]
  if (f.positions !== undefined) {
    if (!Array.isArray(f.positions) || f.positions.length === 0 || f.positions.length > MAX_INSTANCES) err(`positions: a list of 1..${MAX_INSTANCES} [x,y] pairs`, 'positions', 'positions', { max: MAX_INSTANCES })
    list = f.positions.map((p, k) => {
      const [x, y] = vec(p, 2, `${w}.positions[${k}]`, `positions[${k}]`)
      return { t: [at[0] + x, at[1] + y, at[2]], rz: 0 }
    })
  }
  const pat = f.pattern
  if (pat !== undefined) {
    if (!isObj(pat) || typeof pat.kind !== 'string' || !own(PATTERN_KEYS, pat.kind)) err('pattern.kind must be "linear" or "circular"', 'pattern.kind', 'pkindpat')
    for (const k of Object.keys(pat)) if (k !== 'kind' && !PATTERN_KEYS[pat.kind].includes(k)) err(`pattern: unknown field "${k}" (allowed: ${PATTERN_KEYS[pat.kind].join(', ')})`, `pattern.${k}`, 'key', { key: k, allowed: PATTERN_KEYS[pat.kind].join(', ') })
    if (pat.kind === 'linear') {
      if (pat.n !== undefined && !Array.isArray(pat.n)) err('pattern.n must be [nx, ny]', 'pattern.n', 'patn')
      if (pat.n !== undefined && pat.n.length !== 2) err('pattern.n must be [nx, ny]', 'pattern.n', 'patn')
      const [nx, ny] = (pat.n || [1, 1]).map((v, k) => Math.round(num(v, `pattern.n[${k}]`, `pattern.n[${k}]`)))
      const [dx, dy] = vec(pat.d, 2, 'pattern.d', 'pattern.d', [0, 0])
      if (!(nx >= 1 && ny >= 1) || nx * ny * list.length > MAX_INSTANCES) err(`pattern: counts must be >= 1 and at most ${MAX_INSTANCES} instances`, 'pattern.n', 'patcount', { max: MAX_INSTANCES })
      const out = []
      for (const b of list) for (let a = 0; a < nx; a++) for (let c = 0; c < ny; c++) out.push({ t: [b.t[0] + a * dx, b.t[1] + c * dy, b.t[2]], rz: b.rz })
      list = out
    } else {
      const n = Math.round(num(pat.n, 'pattern.n', 'pattern.n'))
      const total = pat.angle === undefined ? 360 : num(pat.angle, 'pattern.angle', 'pattern.angle')
      if (!(total > 0 && total <= 360)) err(`pattern.angle must be greater than 0 and at most 360 (is ${total})`, 'pattern.angle', 'patangle', { value: total })
      const [cx, cy] = vec(pat.center, 2, 'pattern.center', 'pattern.center', [0, 0])
      if (!(n >= 1) || n * list.length > MAX_INSTANCES) err(`pattern.n must be >= 1 and at most ${MAX_INSTANCES} instances`, 'pattern.n', 'patcount', { max: MAX_INSTANCES })
      const step = total === 360 ? 360 / n : n > 1 ? total / (n - 1) : 0
      const out = []
      for (const b of list)
        for (let k = 0; k < n; k++) {
          const a = (step * k * Math.PI) / 180
          const x = b.t[0] - cx
          const y = b.t[1] - cy
          out.push({ t: [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a), b.t[2]], rz: step * k })
        }
      list = out
    }
  }
  let mirror = null
  if (f.mirror !== undefined) {
    if (typeof f.mirror !== 'string' || !AXES.includes(f.mirror)) err('mirror must be x, y or z', 'mirror', 'mirror')
    mirror = f.mirror
  }
  const tris = estimateTris(shape) * list.length * (mirror ? 2 : 1)
  return { index: i, type: f.type, name: typeof f.name === 'string' ? f.name : '', part: typeof f.part === 'string' ? f.part : '', op: f.type === 'hole' ? 'cut' : op, rot, placements: list, mirror, shape, tris }
}
