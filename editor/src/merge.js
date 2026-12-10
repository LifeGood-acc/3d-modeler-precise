// Three-way merge of recipe texts, for orca.document.session({ merge }): "base" is the last text Orca accepted from us (or the disk text our edits
// started from), "outside" what is in the file now (an agent wrote it, git switched branches), "mine" our unsent draft. Parameters are merged BY NAME,
// never by position; a thing only one side changed is taken from that side; where both changed the same thing, the outside wins (it is what is on disk).
// Anything that is not a valid recipe on the outside gives the outside text (nothing sensible can be merged into it).
import { parseRecipe, planRecipe } from './recipe.js'
import { stringifyRecipe } from './params.js'

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

export function mergeRecipeTexts(baseText, outsideText, mineText) {
  let base, outside, mine
  try {
    outside = parseRecipe(outsideText)
    mine = parseRecipe(mineText)
  } catch {
    return outsideText
  }
  try {
    base = parseRecipe(baseText)
  } catch {
    base = null
  }
  if (!base) return outsideText // nothing to compare with: the file wins
  const out = structuredClone(outside)
  // whole fields (name, engine, print, features, unit)
  for (const k of ['name', 'engine', 'print', 'features', 'unit']) {
    if (!same(mine[k], base[k]) && same(outside[k], base[k])) {
      if (mine[k] === undefined) delete out[k]
      else out[k] = structuredClone(mine[k])
    }
  }
  // parameters by name
  const mp = mine.params || {}
  const bp = base.params || {}
  const op = outside.params || {}
  const params = { ...op }
  for (const k of Object.keys(mp)) {
    if (!has(bp, k)) {
      if (!has(op, k)) params[k] = structuredClone(mp[k]) // a parameter I added
    } else if (!same(mp[k], bp[k]) && same(op[k], bp[k])) params[k] = structuredClone(mp[k]) // I changed it, they did not
  }
  for (const k of Object.keys(bp)) if (!has(mp, k) && has(op, k) && same(op[k], bp[k])) delete params[k] // I removed it, they did not touch it
  if (Object.keys(params).length || out.params) out.params = params
  const text = stringifyRecipe(out)
  try {
    planRecipe(parseRecipe(text)) // a merge of two valid recipes can still be broken (a renamed parameter an outside step uses): then the file wins
  } catch {
    return outsideText
  }
  return text
}
