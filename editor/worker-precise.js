// The precise calculation worker (module worker): replicad on OpenCascade (22,942,327 bytes of raw WebAssembly, the unchanged npm file), loaded the first time a recipe needs it.
// The module ships raw in parts (editor/vendor/occt/replicad_single.<n>.wasm, listed in replicad_single.parts.json, made by tools/split-kernel.mjs): the Orca
// catalog takes no .gz file and Orca serves a WebAssembly file of at most 16 MiB to a frame (item 1187). src/kernel-parts.js puts the parts together and
// checks the SHA-256 of the whole module before it starts; a damaged module is the error 'kernelbroken', one that does not start 'kernelstart'.
// Same protocol as worker.js (src/worker-handler.js), plus { type: 'step' } with the STEP bytes of the last built shape, and progress messages
// { type: 'progress', phase: 'download' | 'start', loaded, total } while the module loads.
import opencascade from './vendor/occt/replicad_single.js'
import * as R from './vendor/replicad/replicad.js'
import { checkRecipe, planRecipe } from './src/recipe.js'
import { buildPlanOcc, resultOfOcc, stepBytes } from './src/kernel-occt.js'
import { createHandler } from './src/worker-handler.js'
import { kernelStart, loadKernelBytes } from './src/kernel-parts.js'

let oc = null
let loading = null
let lastBuild = null // the shape stays alive for the STEP request until the next build

function load() {
  loading ??= (async () => {
    try {
      const t0 = performance.now()
      const bytes = await loadKernelBytes(fetch, new URL('./vendor/occt/', import.meta.url).href, (loaded, total) => self.postMessage({ type: 'progress', phase: 'download', loaded, total }))
      self.postMessage({ type: 'progress', phase: 'start', loaded: bytes.length, total: bytes.length })
      const t1 = performance.now()
      try {
        let refuse
        const refused = new Promise((_, reject) => (refuse = reject)) // a module that does not instantiate would otherwise never call done
        oc = await Promise.race([
          opencascade({
            print() {},
            printErr() {},
            instantiateWasm: (imports, done) => void WebAssembly.instantiate(bytes, imports).then((res) => done(res.instance, res.module), refuse)
          }),
          refused
        ])
      } catch (e) {
        throw kernelStart(e)
      }
      R.setOC(oc)
      return { fetchMs: t1 - t0, instantiateMs: performance.now() - t1, wasmBytes: bytes.length }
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

function build(recipeObject) {
  const t0 = performance.now()
  const recipe = checkRecipe(recipeObject)
  const plan = planRecipe(recipe)
  const b = buildPlanOcc(R, oc, plan)
  const t1 = performance.now()
  try {
    const m = resultOfOcc(R, b, recipe.name || '')
    lastBuild = b
    return { plan, analysis: m.analysis, part: m.part, partList: m.partList, buildMs: t1 - t0, analyzeMs: 0, meshMs: performance.now() - t1, liveObjects: 0 }
  } catch (e) {
    b.dispose()
    throw e
  }
}

const handle = createHandler({ engine: 'precise', load, build, release, step: () => (lastBuild ? stepBytes(lastBuild, R) : Promise.reject(new Error('nothing to export yet'))) })
self.onmessage = async (ev) => {
  const { reply, transfer } = await handle(ev.data)
  self.postMessage(reply, transfer || [])
}
