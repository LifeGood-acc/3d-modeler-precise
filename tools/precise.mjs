// The precise kernel for Node (command line and tests): the vendored replicad and OpenCascade exactly as shipped (patched glue, the two linked modules made by tools/split-kernel.mjs, instantiated the way the worker does it).
// This file exists only in the precise edition; the small edition's tools/precise.mjs says "not included".
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { MANIFEST, readKernel } from './split-kernel.mjs'
import { instantiateKernel } from '../editor/src/kernel-parts.js'
import opencascade from '../editor/vendor/occt/replicad_single.js'
import { wallScan } from '../editor/src/kernel-manifold.js'
import { buildPlanOcc, resultOfOcc, stepBytes } from '../editor/src/kernel-occt.js'

const vendor = fileURLToPath(new URL('../editor/vendor/', import.meta.url))
let occLoaded = null
// { R, oc }. About 100 ms and 100 MB, so only when asked for.
export function loadOcct() {
  occLoaded ??= (async () => {
    const kernel = { parts: readKernel(vendor + 'occt'), link: JSON.parse(readFileSync(vendor + 'occt/' + MANIFEST, 'utf8')).link }
    const oc = await opencascade({ print() {}, printErr() {}, instantiateWasm: (imports, done) => void instantiateKernel(kernel, imports).then((r) => done(r.instance, r.module)) })
    const R = await import('../editor/vendor/replicad/replicad.js')
    R.setOC(oc)
    return { R, oc }
  })()
  return occLoaded
}

// Builds a plan with the precise kernel: also gives the STEP bytes (`step()`) and must be released with `dispose()`.
export async function buildPrecise(recipe, plan, minWall, overhangOf) {
  const { R, oc } = await loadOcct()
  const b = buildPlanOcc(R, oc, plan)
  try {
    const { part, partList, analysis } = resultOfOcc(R, b, recipe.name || '')
    const wall = minWall ?? (recipe.print && recipe.print.minWall) ?? 1.2
    return { recipe, plan, part, partList, analysis, thin: wall > 0 ? wallScan(part, wall) : null, overhang: overhangOf(recipe, part), engine: 'precise', step: (options) => stepBytes(b, R, options), dispose: () => b.dispose() }
  } catch (e) {
    b.dispose()
    throw e
  }
}
