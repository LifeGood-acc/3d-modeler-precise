// Loads the OpenCascade module from its parts (items 1187, 1206): editor/vendor/occt/replicad_single.<n>.wasm, listed in order in
// replicad_single.parts.json (made by tools/split-kernel.mjs). Each part is a complete, valid WebAssembly module: the main module and the module of
// the moved function bodies, which imports the main module under the name in `link`. Each part is checked by length and SHA-256 before anything
// starts it; instantiateKernel instantiates the moved module right after the main one, before the glue runs any code. Plain functions with the
// fetch passed in, so Node tests the same path the worker takes (test/kernel-parts.test.mjs: a swapped, changed, missing or foreign part is refused).
// Every failure is a RecipeError with code 'kernelbroken' (the plugin's files are damaged or incomplete), never 'internal': the page then says what
// is wrong instead of "error in the recipe".
import { RecipeError } from './recipe.js'

export const PARTS_MANIFEST = 'replicad_single.parts.json'
const PART = /^replicad_single\.\d+\.wasm$/

/** The error of a module that cannot be loaded from the plugin's files; `why` names the file or the check that failed (English). */
export function kernelBroken(why) {
  return new RecipeError(`the precise kernel could not be loaded: ${why}. The plugin's files are damaged or incomplete; install the plugin again.`, { code: 'kernelbroken', args: { why } })
}

/** The error of a module that was loaded and checked but did not start (WebAssembly.instantiate or the glue failed). */
export function kernelStart(e) {
  const why = String((e && e.message) || e).slice(0, 160)
  return new RecipeError(`the precise kernel could not be started: ${why}. Open the editor again; if that does not help, install the plugin again.`, { code: 'kernelstart', args: { why } })
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

/**
 * Fetches the parts list and the parts below `base` (a URL ending in '/'), returns { parts: [Uint8Array, ...], link } in the order of the list.
 * onProgress(loaded, total) is called while it reads (at most every 60 ms).
 */
export async function loadKernelParts(fetchFn, base, onProgress = () => {}) {
  let manifest
  try {
    const m = await fetchFn(base + PARTS_MANIFEST)
    if (!m.ok) throw new Error()
    manifest = await m.json()
  } catch {
    throw kernelBroken(`${PARTS_MANIFEST} is missing or not readable`)
  }
  const list = manifest && manifest.parts
  if (!Array.isArray(list) || !list.length || list.length > 2 || typeof manifest.link !== 'string' || !manifest.link) throw kernelBroken(`${PARTS_MANIFEST} has no valid list of parts`)
  for (const p of list) if (!p || typeof p.file !== 'string' || !PART.test(p.file) || !Number.isInteger(p.bytes) || p.bytes <= 0 || typeof p.sha256 !== 'string') throw kernelBroken(`${PARTS_MANIFEST} names a file that is not a part`)
  if (!list.every((p, k) => p.role === (k === 0 ? 'main' : 'moved'))) throw kernelBroken(`${PARTS_MANIFEST} lists the parts in the wrong order (the main module comes first)`)
  const total = list.reduce((a, p) => a + p.bytes, 0)
  const parts = []
  let loaded = 0
  let lastPost = 0
  for (const part of list) {
    let r
    try {
      r = await fetchFn(base + part.file)
    } catch {
      r = null
    }
    if (!r || !r.ok || !r.body) throw kernelBroken(`${part.file} is missing`)
    const reader = r.body.getReader()
    const chunks = []
    let got = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      got += value.length
      loaded += value.length
      if (got > part.bytes) {
        reader.cancel().catch(() => {})
        throw kernelBroken(`${part.file} is longer than ${PARTS_MANIFEST} says`)
      }
      const now = performance.now()
      if (now - lastPost > 60) {
        lastPost = now
        onProgress(loaded, total)
      }
    }
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
    if (bytes.length !== part.bytes) throw kernelBroken(`${part.file} has ${bytes.length} bytes, ${PARTS_MANIFEST} says ${part.bytes}`)
    if (hex(await crypto.subtle.digest('SHA-256', bytes)) !== part.sha256) throw kernelBroken(`${part.file} does not have the SHA-256 that ${PARTS_MANIFEST} names (the file is changed or in the wrong place)`)
    parts.push(bytes)
  }
  return { parts, link: manifest.link }
}

/**
 * Instantiates the main module with the glue's imports, then the moved module (if any) with the main module's exports under `link`, which fills the
 * main module's forwarding table. Resolves to { instance, module } of the main module, which the glue then uses as if it were the whole module.
 */
export async function instantiateKernel({ parts, link }, imports) {
  const main = await WebAssembly.instantiate(parts[0], imports)
  for (const moved of parts.slice(1)) await WebAssembly.instantiate(moved, { [link]: main.instance.exports })
  return main
}
