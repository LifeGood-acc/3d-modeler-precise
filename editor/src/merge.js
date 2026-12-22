// Three-way merge of recipe texts, for orca.document.session({ merge }): "base" is the last text Orca accepted from us (or the disk text our edits
// started from), "outside" what is in the file now (an agent wrote it, git switched branches), "mine" our unsent draft. Parameters are merged BY NAME,
// never by position; a thing only one side changed is taken from that side; where both changed the same thing, the outside wins (it is what is on disk).
// Anything that is not a valid recipe on the outside gives the outside text (nothing sensible can be merged into it).
import { pairKey, parseRecipe, planRecipe } from './recipe.js'
import { stringifyRecipe } from './params.js'

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

/** Three-way merge of two lists whose entries have a key: like the parameters, by key and never by position; where both sides changed the same entry the outside wins. */
function mergeList(base = [], outside = [], mine = [], keyOf) {
  const byKey = (list) => new Map(list.map((x) => [keyOf(x), x]))
  const b = byKey(base)
  const o = byKey(outside)
  const m = byKey(mine)
  const out = []
  for (const [k, x] of o) {
    const untouched = b.has(k) && same(x, b.get(k)) // the outside left this entry alone, so my version (or my removal) counts
    if (!untouched) out.push(x)
    else if (m.has(k)) out.push(m.get(k))
  }
  for (const [k, x] of m) if (!o.has(k) && !b.has(k)) out.push(x) // an entry I added
  return structuredClone(out)
}

/** The assembly when both sides changed it: instances by id, pairs by their two ids (no base: both sides added one). A side that removed the whole field: the outside wins. */
function mergeAssembly(base, outside, mine) {
  if (!outside || !mine) return outside
  const { instances: baseInstances, pairs: basePairs } = base || {}
  const out = { ...outside, instances: mergeList(baseInstances, outside.instances, mine.instances, (x) => x.id) }
  const has = (id) => out.instances.some((x) => x.id === id)
  const pairs = mergeList(basePairs, outside.pairs, mine.pairs, (x) => pairKey(x.a, x.b)).filter((p) => {
    for (const id of [p.a, p.b]) {
      if (has(id)) continue
      const kept = outside.instances.find((x) => x.id === id)
      if (!kept) return false // the outside removed this instance, so my pair with it goes too
      out.instances.push(structuredClone(kept)) // I removed it, but the outside uses it in a pair: it stays
    }
    return true
  })
  if (pairs.length || outside.pairs) out.pairs = pairs
  return out
}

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
  for (const k of ['name', 'engine', 'print', 'features', 'unit', 'assembly']) {
    if (!same(mine[k], base[k]) && same(outside[k], base[k])) {
      if (mine[k] === undefined) delete out[k]
      else out[k] = structuredClone(mine[k])
    }
  }
  if (!same(mine.assembly, base.assembly) && !same(outside.assembly, base.assembly)) {
    const both = mergeAssembly(base.assembly, outside.assembly, mine.assembly)
    if (both !== undefined) out.assembly = both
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
