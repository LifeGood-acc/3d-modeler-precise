// Edits of a recipe object as pure functions (the editor never mutates a recipe; each edit gives a new one, which becomes one undo step),
// and the text form of a recipe. No DOM.
import { NAME_RE, RESERVED_NAMES } from './expr.js'

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const clone = (v) => JSON.parse(JSON.stringify(v))

/** What a person typed in a parameter field: a number, or an expression (text). "12,5" is 12.5; an empty field is null. */
export function parseInput(s) {
  const t = String(s).trim()
  if (t === '') return null
  const dec = /^[-+]?\d+,\d+$/.test(t) ? t.replace(',', '.') : t
  if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(dec)) {
    const n = Number(dec)
    if (Number.isFinite(n)) return n
  }
  return t
}

export function setParam(recipe, name, value) {
  const r = clone(recipe)
  r.params ||= {}
  const cur = r.params[name]
  if (isObj(cur)) cur.value = value
  else r.params[name] = value
  return r
}

export function addParam(recipe, name, value = 10, label) {
  if (!NAME_RE.test(name) || RESERVED_NAMES.includes(name)) throw new Error('bad parameter name')
  const r = clone(recipe)
  r.params ||= {}
  if (Object.prototype.hasOwnProperty.call(r.params, name)) throw new Error('parameter exists')
  r.params[name] = label ? { value, label } : value
  return r
}

export function removeParam(recipe, name) {
  const r = clone(recipe)
  if (r.params) delete r.params[name]
  return r
}

/** A free parameter name starting with `base` (p1, p2, ...). */
export function freeName(recipe, base = 'p') {
  const have = recipe.params || {}
  for (let i = 1; i < 1000; i++) if (!Object.prototype.hasOwnProperty.call(have, base + i)) return base + i
  return base + Date.now()
}

/** The names a feature refers to, for highlighting the parameters of a selected step. */
export function namesUsedBy(feature, known) {
  const found = new Set()
  const walk = (v) => {
    if (typeof v === 'string') {
      for (const m of v.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) if (known.includes(m[0])) found.add(m[0])
    } else if (Array.isArray(v)) v.forEach(walk)
    else if (isObj(v)) Object.values(v).forEach(walk)
  }
  walk(feature)
  return [...found]
}

// ----- text form: short things stay on one line, so a recipe an agent wrote in a compact style does not explode when a number changes -----
const INLINE = 110
function compact(v) {
  if (Array.isArray(v)) return '[' + v.map(compact).join(', ') + ']'
  if (isObj(v)) return Object.keys(v).length ? '{ ' + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ': ' + compact(x)).join(', ') + ' }' : '{}'
  return JSON.stringify(v)
}
function pretty(v, indent, alwaysOpen) {
  const pad = '  '.repeat(indent)
  const one = compact(v)
  if (!alwaysOpen && one.length <= INLINE) return one
  if (Array.isArray(v)) return v.length ? '[\n' + v.map((x) => pad + '  ' + pretty(x, indent + 1, false)).join(',\n') + '\n' + pad + ']' : '[]'
  if (isObj(v)) {
    const keys = Object.keys(v)
    if (!keys.length) return '{}'
    return '{\n' + keys.map((k) => pad + '  ' + JSON.stringify(k) + ': ' + pretty(v[k], indent + 1, indent === 0 && (k === 'params' || k === 'features'))).join(',\n') + '\n' + pad + '}'
  }
  return JSON.stringify(v)
}
export function stringifyRecipe(recipe) {
  return pretty(recipe, 0, true) + '\n'
}
