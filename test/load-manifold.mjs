// Node helper: loads the vendored manifold-3d exactly as shipped (the raw wasm file) and returns { Manifold, CrossSection, ... }.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import Module from '../editor/vendor/manifold.js'
const dir = fileURLToPath(new URL('../editor/vendor/', import.meta.url))
export async function loadManifold() {
  const wasm = await Module({ wasmBinary: readFileSync(dir + 'manifold.wasm') })
  wasm.setup()
  return wasm
}
