// The fit check of an assembly in a worker of its own, beside the calculation: the page ends it by closing the worker (WebAssembly cannot be interrupted).
//   in : { id, type: 'fit', assembly (plan.assembly), parts: [{ name, positions, indices }], precise }
//   out: { id, type: 'fitted', result } | { id, type: 'error', ... } and, now and then, { type: 'progress', done, total } (pairs)
import Module from './vendor/manifold.js'
import { checkAssembly } from './src/assembly.js'
import { errorReply } from './src/worker-handler.js'

async function load() {
  const r = await fetch('./vendor/manifold.wasm')
  if (!r.ok) throw new Error('manifold.wasm not available')
  const M = await Module({ wasmBinary: new Uint8Array(await r.arrayBuffer()) })
  M.setup()
  return M
}

self.onmessage = async ({ data: { id, assembly, parts, precise } }) => {
  try {
    const M = await load()
    let last = performance.now()
    const onProgress = (done, total) => {
      const now = performance.now()
      if (now - last < 100) return
      last = now
      self.postMessage({ type: 'progress', done, total })
    }
    self.postMessage({ id, type: 'fitted', result: checkAssembly(M, { assembly }, parts, { precise, onProgress }) })
  } catch (error) {
    self.postMessage(errorReply(id, error))
  }
}
