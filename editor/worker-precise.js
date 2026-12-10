// The precise calculation worker (module worker): replicad on OpenCascade (22,942,327 bytes of raw WebAssembly, the unchanged npm file), loaded the first time a recipe needs it.
// The module ships raw in parts (editor/vendor/occt/replicad_single.<n>.wasm, listed in replicad_single.parts.json, made by tools/split-kernel.mjs): the Orca
// catalog takes no .gz file and Orca serves a WebAssembly file of at most 16 MiB to a frame (item 1187). The parts are put together and the SHA-256 of the
// whole module is checked before it starts.
// Same protocol as worker.js (src/worker-handler.js), plus { type: 'step' } with the STEP bytes of the last built shape, and progress messages
// { type: 'progress', phase: 'download' | 'start', loaded, total } while the module loads.
import opencascade from './vendor/occt/replicad_single.js'
import * as R from './vendor/replicad/replicad.js'
import { checkRecipe, planRecipe } from './src/recipe.js'
import { buildPlanOcc, resultOfOcc, stepBytes } from './src/kernel-occt.js'
import { createHandler } from './src/worker-handler.js'

let oc = null
let loading = null
let lastBuild = null // the shape stays alive for the STEP request until the next build

function load() {
  loading ??= (async () => {
    try {
      const t0 = performance.now()
      const m = await fetch('./vendor/occt/replicad_single.parts.json')
      if (!m.ok) throw new Error('replicad_single.parts.json not available')
      const manifest = await m.json()
      const total = manifest.bytes
      const chunks = []
      let loaded = 0
      let lastPost = 0
      for (const part of manifest.parts) {
        if (!/^replicad_single\.\d+\.wasm$/.test(part.file)) throw new Error('replicad_single.parts.json names a file that is not a part')
        const r = await fetch('./vendor/occt/' + part.file)
        if (!r.ok || !r.body) throw new Error(part.file + ' not available')
        const reader = r.body.getReader()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          chunks.push(value)
          loaded += value.length
          const now = performance.now()
          if (now - lastPost > 60) {
            lastPost = now
            self.postMessage({ type: 'progress', phase: 'download', loaded, total })
          }
        }
      }
      self.postMessage({ type: 'progress', phase: 'start', loaded, total })
      const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
      const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')
      if (bytes.length !== manifest.bytes || hex !== manifest.sha256) throw new Error('the parts of replicad_single.wasm do not match replicad_single.parts.json')
      const t1 = performance.now()
      oc = await opencascade({
        print() {},
        printErr() {},
        instantiateWasm: (imports, done) => void WebAssembly.instantiate(bytes, imports).then((res) => done(res.instance, res.module))
      })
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
