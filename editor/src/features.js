// Editing the steps of a recipe: new steps with sensible numbers, moving and removing, setting one value deep inside a step. Pure functions on recipe
// objects (each returns a new recipe; the editor makes one undo step of it). The form of each step type is described as data so that the page draws it.
import { FIELDS, MODIFIER_TYPES, EDGE_RULES, SHELL_OPEN, MAX_FEATURES } from './recipe.js'

const clone = (v) => JSON.parse(JSON.stringify(v))
export const ADDABLE = ['box', 'cylinder', 'sphere', 'extrude', 'revolve', 'hole', 'fillet', 'chamfer', 'shell']
export const isModifier = (type) => MODIFIER_TYPES.includes(type)

/** A new step with numbers that build (a 10 mm box, a 3 mm hole through, a 1 mm fillet on the outer edges). */
export function newFeature(type) {
  switch (type) {
    case 'box':
      return { type, size: [10, 10, 10] }
    case 'cylinder':
      return { type, d: 10, h: 10 }
    case 'sphere':
      return { type, d: 10 }
    case 'extrude':
      return { type, h: 5, profile: { kind: 'rect', w: 10, h: 10 } }
    case 'revolve':
      return { type, profile: { kind: 'polygon', points: [[5, 0], [10, 0], [10, 10], [5, 10]] } }
    case 'hole':
      return { type, d: 3, depth: 'through' }
    case 'fillet':
      return { type, radius: 1, edges: 'outer' }
    case 'chamfer':
      return { type, size: 1, edges: 'outer' }
    case 'shell':
      return { type, thickness: 2, open: 'top' }
    default:
      throw new Error('unknown step type ' + type)
  }
}

/** The recipe with a new step after index `after` (or at the end). Returns { recipe, index } or null at the limit. */
export function addFeature(recipe, feature, after = -1) {
  if (recipe.features.length >= MAX_FEATURES) return null
  const r = clone(recipe)
  let at = after < 0 || after >= r.features.length ? r.features.length : after + 1
  // a solid or hole needs material before it: the very first step of the recipe must add
  if (at === 0 && (feature.type === 'hole' || isModifier(feature.type))) at = r.features.length
  r.features.splice(at, 0, feature)
  return { recipe: r, index: at }
}
export function removeFeature(recipe, i) {
  if (recipe.features.length <= 1 || i < 0 || i >= recipe.features.length) return null
  const r = clone(recipe)
  r.features.splice(i, 1)
  return r
}
/** Move step i up (-1) or down (+1); null at an end. */
export function moveFeature(recipe, i, delta) {
  const j = i + delta
  if (i < 0 || j < 0 || i >= recipe.features.length || j >= recipe.features.length) return null
  const r = clone(recipe)
  ;[r.features[i], r.features[j]] = [r.features[j], r.features[i]]
  // the first step of the recipe, and of each part, must add material: a hole or a modifier cannot be moved there
  const first = (list, k) => !list.slice(0, k).some((x) => (x.part || '') === (list[k].part || ''))
  for (const k of [i, j]) if (first(r.features, k) && (r.features[k].type === 'hole' || isModifier(r.features[k].type) || r.features[k].op === 'cut' || r.features[k].op === 'intersect')) return null
  return r
}
export function duplicateFeature(recipe, i) {
  if (recipe.features.length >= MAX_FEATURES || !recipe.features[i]) return null
  const r = clone(recipe)
  const copy = clone(r.features[i])
  if (typeof copy.name === 'string' && copy.name) copy.name = (copy.name.slice(0, 116) + ' 2').trim()
  r.features.splice(i + 1, 0, copy)
  return r
}

/** Set (or, with undefined, remove) the value at a path inside the recipe: ['features', 2, 'size', 1]. Missing objects on the way are made. */
export function setAtPath(recipe, path, value) {
  if (path.some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) throw new Error('bad path')
  const r = clone(recipe)
  let o = r
  for (let k = 0; k < path.length - 1; k++) {
    const key = path[k]
    if (o[key] === undefined || o[key] === null || typeof o[key] !== 'object') o[key] = typeof path[k + 1] === 'number' ? [] : {}
    o = o[key]
  }
  const last = path[path.length - 1]
  if (value === undefined) {
    if (Array.isArray(o)) o.splice(last, 1)
    else delete o[last]
  } else o[last] = value
  return r
}

/** What the form of a step offers, as data: the fields of its type, and which of the common groups apply. */
export function formOf(type) {
  const fields = FIELDS[type] || []
  return { fields, placement: !isModifier(type), op: !isModifier(type) && type !== 'hole', pattern: !isModifier(type), edges: fields.includes('edges'), open: fields.includes('open') }
}
export const PROFILE_KINDS = { rect: ['w', 'h', 'r'], circle: ['d'], slot: ['length', 'width'], ngon: ['n', 'd'], polygon: [] }
/** The profile kinds a step type takes: a revolve needs a polygon (points at x >= 0), the others take every kind. */
export const profileKindsFor = (type) => (type === 'revolve' ? ['polygon'] : Object.keys(PROFILE_KINDS))
export const DEFAULT_PROFILE = { rect: { kind: 'rect', w: 10, h: 10 }, circle: { kind: 'circle', d: 10 }, slot: { kind: 'slot', length: 16, width: 6 }, ngon: { kind: 'ngon', n: 6, d: 10 }, polygon: { kind: 'polygon', points: [[0, 0], [10, 0], [0, 10]] } }
export { EDGE_RULES, SHELL_OPEN }

/** One line about a step for the list: its main numbers as they are written. */
export function summarize(f) {
  const v = (x) => (typeof x === 'number' ? String(+x.toFixed(3)) : String(x))
  switch (f.type) {
    case 'box':
      return (f.size || []).map(v).join(' × ')
    case 'cylinder':
      return `Ø ${v(f.d)} × ${v(f.h)}`
    case 'sphere':
      return `Ø ${v(f.d)}`
    case 'extrude':
      return `${f.profile ? f.profile.kind : '?'}, h ${v(f.h)}`
    case 'revolve':
      return `${f.profile ? f.profile.kind : '?'}${f.angle !== undefined ? ', ' + v(f.angle) + '°' : ''}`
    case 'hole':
      return `Ø ${v(f.d)}${f.depth === undefined || f.depth === 'through' ? '' : ', ' + v(f.depth) + ' deep'}${f.counterbore ? ', counterbore' : ''}${f.countersink ? ', countersink' : ''}`
    case 'fillet':
      return `r ${v(f.radius)}, ${[].concat(f.edges ?? 'outer').join(' + ')}`
    case 'chamfer':
      return `${v(f.size)}, ${[].concat(f.edges ?? 'outer').join(' + ')}`
    default:
      return `${v(f.thickness)}, open ${f.open ?? 'top'}`
  }
}
