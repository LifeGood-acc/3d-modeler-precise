// Every .wasm the plugin ships is a real WebAssembly module (item 1206): the catalog of Orca takes raw .wasm only as WebAssembly and refused 0.15.1,
// whose replicad_single.2.wasm was the raw rest of a cut module without the header. Each file starts with the header "\0asm" version 1, validates
// as a whole and stays at most 16 MiB (the limit of a checked file in an Orca frame). Red on the release folder of 0.15.1.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const FRAME_CHECKED_MAX = 16 * 1024 * 1024

function wasmFiles(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules') continue
    const p = join(dir, e.name)
    if (e.isDirectory()) wasmFiles(p, out)
    else if (e.name.toLowerCase().endsWith('.wasm')) out.push(p)
  }
  return out
}

test('every shipped .wasm starts with the WebAssembly header, is valid WebAssembly and at most 16 MiB', () => {
  const files = wasmFiles(root)
  assert.ok(files.some((f) => f.endsWith('replicad_single.1.wasm')), 'the kernel module is in the package')
  const bad = []
  for (const f of files) {
    const b = readFileSync(f)
    const name = relative(root, f)
    if (b.length < 8 || b.readUInt32BE(0) !== 0x0061736d || b.readUInt32LE(4) !== 1) bad.push(`${name}: no WebAssembly header`)
    else if (!WebAssembly.validate(b)) bad.push(`${name}: not valid WebAssembly`)
    if (b.length > FRAME_CHECKED_MAX) bad.push(`${name}: ${b.length} bytes, more than 16 MiB`)
  }
  assert.deepEqual(bad, [])
})
