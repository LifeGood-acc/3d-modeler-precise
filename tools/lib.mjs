// The Node side of the modeler: the SAME code the plugin frame runs (editor/src, editor/vendor/manifold), without Orca.
// Used by the command line (tools/3dparam.mjs) and by the tests. Pure functions around the vendored manifold-3d.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import Module from '../editor/vendor/manifold.js'
import { parseRecipe, planRecipe, RecipeError, checkPreciseLimit } from '../editor/src/recipe.js'
import { buildPlan, resultOf, wallScan } from '../editor/src/kernel-manifold.js'
import { exportFormat, EXPORT_FORMATS } from '../editor/src/exports.js'
import { overhangs } from '../editor/src/overhang.js'
import { checkAssembly } from '../editor/src/assembly.js'
import { buildPrecise, loadOcct } from './precise.mjs'

const vendor = fileURLToPath(new URL('../editor/vendor/', import.meta.url))
let loaded = null
/** The vendored manifold-3d exactly as shipped (the raw wasm file). */
export function loadManifold() {
  loaded ??= (async () => {
    const wasm = await Module({ wasmBinary: readFileSync(vendor + 'manifold.wasm') })
    wasm.setup()
    return wasm
  })()
  return loaded
}

/** The overhang numbers of a mesh with the recipe's limit (default 45 degrees). */
function overhangOf(recipe, part) {
  const limit = (recipe.print && recipe.print.overhang) || 45
  return { limit, ...overhangs(part.positions, part.indices, { angle: limit }), mask: undefined }
}

/** Recipe text -> { recipe, plan, part, analysis, thin, assembly? } or throws RecipeError (with step/path/code). `assembly` is the fit check (src/assembly.js), only for a recipe that has one. */
export async function buildFromText(text, options) {
  const res = await buildParts(text, options)
  if (!res.plan.assembly) return res
  try {
    res.assembly = checkAssembly(await loadManifold(), res.plan, res.partList, { precise: res.engine === 'precise' })
    return res
  } catch (e) {
    if (res.dispose) res.dispose()
    throw e
  }
}

async function buildParts(text, { overrides = {}, minWall, engine } = {}) {
  const recipe = parseRecipe(text)
  const plan = planRecipe(recipe, overrides)
  if (engine === 'precise' && plan.engine !== 'precise') checkPreciseLimit(plan.steps, false) // the command line forces the precise kernel: the same limit
  if ((engine || plan.engine) === 'precise') return buildPrecise(recipe, plan, minWall, overhangOf)
  const M = await loadManifold()
  const b = buildPlan(M, plan)
  try {
    const { analysis, part, partList } = resultOf(M, b, recipe.name || '')
    const wall = minWall ?? (recipe.print && recipe.print.minWall) ?? 1.2
    const thin = wall > 0 ? wallScan(part, wall) : null
    return { recipe, plan, part, partList, analysis, thin, overhang: overhangOf(recipe, part) }
  } finally {
    b.dispose()
  }
}

export { exportFormat, EXPORT_FORMATS, RecipeError, loadOcct }
