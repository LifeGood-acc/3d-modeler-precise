// Calculation worker (module worker): loads manifold-3d (WebAssembly, the raw manifold.wasm) from the plugin folder and builds recipes off the page's thread.
// The protocol itself is src/worker-handler.js (testable in Node); this file only loads the kernel and passes messages through.
import Module from './vendor/manifold.js'
import { checkRecipe, planRecipe } from './src/recipe.js'
import { buildPlan, resultOf } from './src/kernel-manifold.js'
import { createHandler } from './src/worker-handler.js'

let M = null
let loading = null

function load() {
  loading ??= (async () => {
    try {
      const t0 = performance.now()
      const r = await fetch('./vendor/manifold.wasm') // the file as the package ships it: no compression step, the catalog takes no .gz
      if (!r.ok) throw new Error('manifold.wasm not available')
      const bytes = new Uint8Array(await r.arrayBuffer())
      const t1 = performance.now()
      M = await Module({ wasmBinary: bytes })
      M.setup()
      return { fetchMs: t1 - t0, instantiateMs: performance.now() - t1, wasmBytes: bytes.length }
    } catch (e) {
      loading = null // a failed load can be retried by the next message
      throw e
    }
  })()
  return loading
}

function build(recipeObject) {
  const t0 = performance.now()
  const recipe = checkRecipe(recipeObject) // checked again here: the page is not trusted
  const plan = planRecipe(recipe)
  const b = buildPlan(M, plan)
  try {
    const t1 = performance.now()
    const r = resultOf(M, b, recipe.name || '')
    const t2 = performance.now()
    return { plan, holeReferences: b.holeReferences, analysis: r.analysis, part: r.part, partList: r.partList, buildMs: t1 - t0, analyzeMs: t2 - t1, meshMs: 0, liveObjects: b.liveCount() }
  } finally {
    b.dispose()
  }
}

const handle = createHandler({ engine: 'mesh', load, build })
self.onmessage = async (ev) => {
  const { reply, transfer } = await handle(ev.data)
  self.postMessage(reply, transfer || [])
}
