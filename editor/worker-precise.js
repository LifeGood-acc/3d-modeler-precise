// The precise calculation worker (module worker): replicad on OpenCascade (the npm module of 22,942,327 bytes of raw WebAssembly), loaded the first time a recipe needs it.
// The module ships as two linked WebAssembly modules (editor/vendor/occt/replicad_single.<n>.wasm, listed in replicad_single.parts.json, made by
// tools/split-kernel.mjs, items 1187 and 1206): the Orca catalog takes no .gz file and no file that is not what its name says, and Orca serves a
// WebAssembly file of at most 16 MiB to a frame. src/kernel-parts.js checks the SHA-256 of each part before it starts them; a damaged module is the
// error 'kernelbroken', one that does not start 'kernelstart'.
// Same protocol as worker.js (src/worker-handler.js), plus { type: 'step' } with the STEP bytes of the last built shape, and progress messages
// { type: 'progress', phase: 'download' | 'start', loaded, total } while the module loads.
import opencascade from './vendor/occt/replicad_single.js'
import * as R from './vendor/replicad/replicad.js'
import { checkRecipe, checkPreciseLimit, planRecipe } from './src/recipe.js'
import { buildPlanOcc, resultOfOcc, stepBytes } from './src/kernel-occt.js'
import { createHandler } from './src/worker-handler.js'
import { instantiateKernel, kernelStart, loadKernelParts } from './src/kernel-parts.js'

let oc = null
let loading = null
let lastBuild = null // the shape stays alive for the STEP request until the next build

function load() {
  loading ??= (async () => {
    try {
      const t0 = performance.now()
      const kernel = await loadKernelParts(fetch, new URL('./vendor/occt/', import.meta.url).href, (loaded, total) => self.postMessage({ type: 'progress', phase: 'download', loaded, total }))
      const wasmBytes = kernel.parts.reduce((a, p) => a + p.length, 0)
      self.postMessage({ type: 'progress', phase: 'start', loaded: wasmBytes, total: wasmBytes })
      const t1 = performance.now()
      try {
        let refuse
        const refused = new Promise((_, reject) => (refuse = reject)) // a module that does not instantiate would otherwise never call done
        oc = await Promise.race([
          opencascade({
            print() {},
            printErr() {},
            instantiateWasm: (imports, done) => void instantiateKernel(kernel, imports).then((res) => done(res.instance, res.module), refuse)
          }),
          refused
        ])
      } catch (e) {
        throw kernelStart(e)
      }
      R.setOC(oc)
      return { fetchMs: t1 - t0, instantiateMs: performance.now() - t1, wasmBytes }
    } catch (e) {
      loading = null // a failed load can be retried by the next message
      throw e
    }
  })()
  return loading
}

function release() {
  if (lastBuild) lastBuild.dispose()
  lastBuild = null
}

function build(recipeObject, exportingStep = false) {
  const t0 = performance.now()
  const recipe = checkRecipe(recipeObject)
  const plan = planRecipe(recipe)
  if (exportingStep && plan.engine !== 'precise') checkPreciseLimit(plan.steps, plan.needsPrecise, true)
  const b = buildPlanOcc(R, oc, plan, ({ done, total, name, type: featureType, index }) => {
    self.postMessage({ type: 'progress', phase: 'build', done, total, name, featureType, index })
  })
  const t1 = performance.now()
  try {
    const m = resultOfOcc(R, b, recipe.name || '')
    lastBuild = b
    return { plan, holeReferences: b.holeReferences, analysis: m.analysis, part: m.part, partList: m.partList, buildMs: t1 - t0, analyzeMs: 0, meshMs: performance.now() - t1, liveObjects: 0 }
  } catch (e) {
    b.dispose()
    throw e
  }
}

async function step(recipe, { assembled = false } = {}) {
  if (recipe !== undefined) {
    release()
    build(recipe, true)
    self.postMessage({ type: 'progress', phase: 'step' })
  }
  if (!lastBuild) throw new Error('nothing to export yet')
  return stepBytes(lastBuild, R, { assembled })
}

const handle = createHandler({ engine: 'precise', load, build, release, step })
self.onmessage = async (ev) => {
  const { reply, transfer } = await handle(ev.data)
  self.postMessage(reply, transfer || [])
}
