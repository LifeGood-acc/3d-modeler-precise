#!/usr/bin/env node
// The OpenCascade module in parts (item 1187). Orca serves a WebAssembly file of at most 16 MiB to a plugin frame (it reads the whole file to check
// its digest), and the catalog takes no .gz file; the module is 22,942,327 bytes. So it ships raw, cut into parts of at most PART_BYTES, with
// replicad_single.parts.json naming each part and the SHA-256 of the whole module. The worker (editor/worker-precise.js) and the command line
// (tools/precise.mjs) put the parts together and check that SHA-256 before they start the module. Only the first part starts with the WebAssembly
// header; the parts keep the extension .wasm all the same: listed catalog plugins ship raw .wasm files while other binary files are refused, and Orca
// checks a .wasm file it serves byte for byte (another extension would be served unchecked as application/octet-stream).
//
//   node tools/split-kernel.mjs <replicad_single.wasm> [folder]     replace the module with your own build (folder: editor/vendor/occt)
//
// Only the files replicad_single.<n>.wasm and replicad_single.parts.json in that folder are written or removed.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PART_BYTES = 15 * 1024 * 1024 // below Orca's 16 MiB per checked file
export const MANIFEST = 'replicad_single.parts.json'
export const PART_NAME = /^replicad_single\.\d+\.wasm$/
const sha = (b) => createHash('sha256').update(b).digest('hex')

export function splitKernel(bytes) {
  if (!bytes.length || bytes.readUInt32BE(0) !== 0x0061736d) throw new Error('not a WebAssembly module (no \\0asm header)')
  const parts = []
  for (let at = 0, n = 1; at < bytes.length; at += PART_BYTES, n++) {
    const b = bytes.subarray(at, Math.min(at + PART_BYTES, bytes.length))
    parts.push({ file: `replicad_single.${n}.wasm`, bytes: b })
  }
  const manifest = { module: 'replicad_single.wasm', bytes: bytes.length, sha256: sha(bytes), parts: parts.map((p) => ({ file: p.file, bytes: p.bytes.length, sha256: sha(p.bytes) })) }
  return { parts, manifest }
}

export function writeKernel(dir, bytes) {
  const { parts, manifest } = splitKernel(bytes)
  for (const n of readdirSync(dir)) if (PART_NAME.test(n)) rmSync(join(dir, n))
  for (const p of parts) writeFileSync(join(dir, p.file), p.bytes)
  writeFileSync(join(dir, MANIFEST), JSON.stringify(manifest, null, 2) + '\n')
  return manifest
}

export function joinKernel(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8'))
  if (!Array.isArray(manifest.parts) || !manifest.parts.length || !manifest.parts.every((p) => PART_NAME.test(p.file))) throw new Error(`${MANIFEST}: no valid list of parts`)
  const bytes = Buffer.concat(manifest.parts.map((p) => readFileSync(join(dir, p.file))))
  if (bytes.length !== manifest.bytes || sha(bytes) !== manifest.sha256) throw new Error(`the parts of replicad_single.wasm do not match ${MANIFEST}`)
  return bytes
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, folder, ...rest] = process.argv.slice(2)
  if (!file || rest.length || file.startsWith('-')) {
    console.error('usage: node tools/split-kernel.mjs <replicad_single.wasm> [folder]')
    process.exit(2)
  }
  const dir = folder || fileURLToPath(new URL('../editor/vendor/occt/', import.meta.url))
  try {
    const m = writeKernel(dir, readFileSync(file))
    console.log(`${m.parts.length} parts, ${m.bytes} bytes, SHA-256 ${m.sha256}`)
  } catch (e) {
    console.error(String(e.message || e))
    process.exit(1)
  }
}
