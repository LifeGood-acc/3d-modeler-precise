// Loads the OpenCascade module from its parts (item 1187): editor/vendor/occt/replicad_single.<n>.wasm, listed in order in replicad_single.parts.json
// (made by tools/split-kernel.mjs), put together and checked by length and SHA-256 before anything starts it. A plain function with the fetch passed
// in, so Node tests the same path the worker takes (test/kernel-parts.test.mjs: a swapped, changed, missing or foreign part is refused).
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
 * Fetches the parts list and the parts below `base` (a URL ending in '/'), returns the whole module as a Uint8Array.
 * onProgress(loaded, total) is called while it reads (at most every 60 ms).
 */
export async function loadKernelBytes(fetchFn, base, onProgress = () => {}) {
  let manifest
  try {
    const m = await fetchFn(base + PARTS_MANIFEST)
    if (!m.ok) throw new Error()
    manifest = await m.json()
  } catch {
    throw kernelBroken(`${PARTS_MANIFEST} is missing or not readable`)
  }
  const total = manifest && manifest.bytes
  if (!Number.isInteger(total) || total <= 0 || typeof manifest.sha256 !== 'string' || !Array.isArray(manifest.parts) || !manifest.parts.length) throw kernelBroken(`${PARTS_MANIFEST} has no valid list of parts`)
  for (const p of manifest.parts) if (!p || typeof p.file !== 'string' || !PART.test(p.file)) throw kernelBroken(`${PARTS_MANIFEST} names a file that is not a part`)
  const chunks = []
  let loaded = 0
  let lastPost = 0
  for (const part of manifest.parts) {
    let r
    try {
      r = await fetchFn(base + part.file)
    } catch {
      r = null
    }
    if (!r || !r.ok || !r.body) throw kernelBroken(`${part.file} is missing`)
    const reader = r.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      loaded += value.length
      if (loaded > total) throw kernelBroken(`the parts are longer than ${PARTS_MANIFEST} says`)
      const now = performance.now()
      if (now - lastPost > 60) {
        lastPost = now
        onProgress(loaded, total)
      }
    }
  }
  const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
  if (bytes.length !== total) throw kernelBroken(`the parts have ${bytes.length} bytes, ${PARTS_MANIFEST} says ${total}`)
  if (hex(await crypto.subtle.digest('SHA-256', bytes)) !== manifest.sha256) throw kernelBroken(`the parts put together do not have the SHA-256 that ${PARTS_MANIFEST} names (a part is changed or in the wrong order)`)
  return bytes
}
