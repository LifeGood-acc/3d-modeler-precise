// What changed between two recipes, in a few words for the notice "the file was changed from outside": parameter values (by name), parameters added or
// removed, the number of steps. Pure; the page turns the items into text.
import { labelOf } from './recipe.js'
import { rawValue } from './expr.js'

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** items: [{ kind: 'param', name, label, from, to } | { kind: 'added'|'removed', name, label } | { kind: 'steps', from, to } | { kind: 'steps-edited' } | { kind: 'other', field }] */
export function diffRecipes(before, after, lang = 'en') {
  const items = []
  if (!before || !after) return items
  const bp = before.params || {}
  const ap = after.params || {}
  for (const k of Object.keys(ap)) {
    if (!Object.prototype.hasOwnProperty.call(bp, k)) items.push({ kind: 'added', name: k, label: labelOf(k, ap[k], lang) })
    else if (!same(rawValue(bp[k]), rawValue(ap[k]))) items.push({ kind: 'param', name: k, label: labelOf(k, ap[k], lang), from: rawValue(bp[k]), to: rawValue(ap[k]) })
  }
  for (const k of Object.keys(bp)) if (!Object.prototype.hasOwnProperty.call(ap, k)) items.push({ kind: 'removed', name: k, label: labelOf(k, bp[k], lang) })
  const bf = before.features || []
  const af = after.features || []
  if (bf.length !== af.length) items.push({ kind: 'steps', from: bf.length, to: af.length })
  else if (!same(bf, af)) items.push({ kind: 'steps-edited' })
  for (const k of ['name', 'engine', 'print', 'unit', 'assembly']) if (!same(before[k], after[k])) items.push({ kind: 'other', field: k })
  return items
}

/** A short text from the items (at most `max` listed, then "and n more"); `t` is the text function of the page. */
export function describeItems(items, t, max = 3) {
  const text = (it) => {
    switch (it.kind) {
      case 'param':
        return `${it.label} ${it.from} → ${it.to}`
      case 'added':
        return t('chg_added', { label: it.label })
      case 'removed':
        return t('chg_removed', { label: it.label })
      case 'steps':
        return t('chg_steps', { from: it.from, to: it.to })
      case 'steps-edited':
        return t('chg_steps_edited')
      default:
        return t('chg_other', { field: it.field })
    }
  }
  const shown = items.slice(0, max).map(text)
  if (items.length > max) shown.push(t('chg_more', { n: items.length - max }))
  return shown.join('; ')
}
