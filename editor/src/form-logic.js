// The decisions behind the Features form, without the DOM: what a typed value does to the recipe, what a checkbox does, what a new
// pattern or counterbore starts with, what one line of the list shows. features-ui.js only draws and wires events; test/form-logic.test.mjs tests this.
// An edit answers { kind: 'commit', recipe, group } (make one undo step), { kind: 'invalid' } (mark the field), { kind: 'rerender' } (put the old value back) or { kind: 'none' }.
import { setAtPath, isModifier, EDGE_RULES } from './features.js'
import { parseInput } from './params.js'

/** The value at a path inside a recipe, or undefined. */
export const valueAt = (r, path) => path.reduce((o, k) => (o === undefined || o === null ? undefined : o[k]), r)

/** A number or expression is valid when it is a number or `check(expression)` does not throw. */
export const isValidInput = (v, check) => {
  if (typeof v === 'number') return true
  try {
    check(v)
    return true
  } catch {
    return false
  }
}

/** What typing in a number-or-expression field does. `final` is the change event (leaving the field), otherwise it is the input event. */
export function numberEdit(r, path, raw, { final, optional = false, check }) {
  const v = parseInput(raw)
  if (v === null) {
    if (final && optional) return { kind: 'commit', recipe: setAtPath(r, path, undefined), group: 'f:' + path.join('.'), refocus: false }
    return final ? { kind: 'rerender' } : { kind: 'none' }
  }
  if (!final && !isValidInput(v, check)) return { kind: 'invalid' }
  return { kind: 'commit', recipe: setAtPath(r, path, v), group: 'f:' + path.join('.') }
}

/** One component (k) of a vector field (at, rotate); a vector of zeros is removed. */
export function vectorEdit(r, base, key, current, k, raw, { final, check }) {
  const p = parseInput(raw)
  if (p === null) return final ? { kind: 'rerender' } : { kind: 'none' }
  if (!final && !isValidInput(p, check)) return { kind: 'invalid' }
  const next = [...(Array.isArray(current) ? current : [0, 0, 0])]
  next[k] = p
  return { kind: 'commit', recipe: setAtPath(r, [...base, key], next.every((x) => x === 0) ? undefined : next), group: 'f:' + key }
}

/** Ticking or clearing one edge rule: the rules stay in table order, one rule is written as a word, at least one stays. */
export function edgeRuleEdit(r, path, current, rule, checked) {
  const next = new Set([].concat(current))
  checked ? next.add(rule) : next.delete(rule)
  if (next.size === 0) return { kind: 'rerender' }
  const list = EDGE_RULES.filter((x) => next.has(x))
  return { kind: 'commit', recipe: setAtPath(r, path, list.length === 1 ? list[0] : list), group: 'f:edges' }
}

/** A linear pattern may leave out n (one copy each way): the form shows 1 and the first number typed makes a complete pair. */
export function completeLinearPattern(r, i) {
  const lin = r.features[i].pattern
  return lin && lin.kind === 'linear' && !(Array.isArray(lin.n) && lin.n.length === 2) ? setAtPath(r, ['features', i, 'pattern', 'n'], [1, 1]) : r
}

export const newPattern = (kind) => (kind === 'linear' ? { kind: 'linear', n: [2, 1], d: [10, 10] } : kind === 'circular' ? { kind: 'circular', n: 6 } : undefined)
export const newCounter = (key, on) => (!on ? undefined : key === 'counterbore' ? { d: 8, depth: 3 } : { d: 6, angle: 90 })
export const depthFor = (mode) => (mode === 'through' ? undefined : 5)
export const isThrough = (f) => f.depth === undefined || f.depth === 'through'

/** One line of the list: the operation (add, cut, intersect, modify), the title and the detail text pieces (the page adds the translated type). */
export function listRow(f, built) {
  const op = f && f.type === 'hole' ? 'cut' : (f && f.op) || (f && isModifier(f.type) ? 'modify' : 'add')
  return { op, instances: built && built.instances > 1 ? built.instances : 0, part: (f && f.part) || '' }
}

/** The limits of the Check tab (print.minWall 0 to 20 mm, print.overhang 10 to 80 degrees): a number inside the limits commits, anything else puts the old value back. */
export const PRINT_LIMITS = { minWall: [0, 20], overhang: [10, 80] }
export function printLimitEdit(r, key, raw) {
  const v = parseInput(raw)
  const [lo, hi] = PRINT_LIMITS[key]
  if (typeof v !== 'number' || v < lo || v > hi) return { kind: 'rerender' }
  return { kind: 'commit', recipe: { ...r, print: { ...(r.print || {}), [key]: v } }, group: 'print' }
}
