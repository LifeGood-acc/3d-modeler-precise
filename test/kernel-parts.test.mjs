// The loading path of the kernel module in parts (review 1187, P2 1 and 2): editor/src/kernel-parts.js is what editor/worker-precise.js calls, here with a
// fetch over files. The real parts load to the module that tools/split-kernel.mjs puts together; parts in the wrong order, a changed byte, a missing or
// foreign part and a broken parts list are refused with the error 'kernelbroken', which the worker sends on and the page explains (never 'internal').
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadKernelBytes, kernelBroken, kernelStart } from '../editor/src/kernel-parts.js'
import { createHandler } from '../editor/src/worker-handler.js'
import { explain, STRINGS } from '../editor/src/strings.js'
import { writeKernel, joinKernel, PART_BYTES } from '../tools/split-kernel.mjs'

const occt = fileURLToPath(new URL('../editor/vendor/occt/', import.meta.url))
const sha = (b) => createHash('sha256').update(b).digest('hex')
// fetch over a folder, like the frame serves the plugin's files
const fileFetch = (dir) => async (url) => {
  const f = join(dir, url.slice('mem:/'.length))
  return existsSync(f) ? new Response(readFileSync(f)) : new Response(null, { status: 404 })
}
const load = (dir) => loadKernelBytes(fileFetch(dir), 'mem:/')
const refused = async (dir, why) => {
  await assert.rejects(load(dir), (e) => {
    assert.equal(e.code, 'kernelbroken', e.message)
    assert.match(e.message, why)
    assert.match(e.message, /damaged or incomplete; install the plugin again/)
    return true
  })
}

test('the real parts load to the module split-kernel puts together, with its SHA-256 and progress up to the whole length', async () => {
  const manifest = JSON.parse(readFileSync(join(occt, 'replicad_single.parts.json'), 'utf8'))
  const seen = []
  const bytes = await loadKernelBytes(fileFetch(occt), 'mem:/', (loaded, total) => seen.push([loaded, total]))
  assert.equal(bytes.length, manifest.bytes)
  assert.equal(sha(bytes), manifest.sha256)
  assert.ok(Buffer.from(bytes).equals(joinKernel(occt)))
  assert.equal(new DataView(bytes.buffer).getUint32(0), 0x0061736d, 'a WebAssembly module')
  assert.ok(seen.every(([l, t]) => l <= t && t === manifest.bytes))
})

test('the real parts in the wrong order are refused (the review swapped them in parts.json)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kernel-parts-'))
  try {
    cpSync(occt, dir, { recursive: true })
    const f = join(dir, 'replicad_single.parts.json')
    const m = JSON.parse(readFileSync(f, 'utf8'))
    m.parts.reverse()
    writeFileSync(f, JSON.stringify(m))
    await refused(dir, /wrong order/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a changed byte, a missing, shortened or foreign part and a broken parts list are refused with kernelbroken', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kernel-parts-'))
  const mod = Buffer.alloc(PART_BYTES + 4096, 3)
  mod.writeUInt32BE(0x0061736d, 0)
  const fresh = () => writeKernel(dir, mod)
  const parts = join(dir, 'replicad_single.parts.json')
  try {
    fresh()
    assert.ok(Buffer.from(await load(dir)).equals(mod), 'the made parts load')

    const p2 = readFileSync(join(dir, 'replicad_single.2.wasm'))
    p2[100] ^= 0xff
    writeFileSync(join(dir, 'replicad_single.2.wasm'), p2)
    await refused(dir, /SHA-256/)

    fresh()
    rmSync(join(dir, 'replicad_single.2.wasm'))
    await refused(dir, /replicad_single\.2\.wasm is missing/)

    fresh()
    writeFileSync(join(dir, 'replicad_single.2.wasm'), Buffer.alloc(10, 3))
    await refused(dir, /the parts have \d+ bytes/)

    fresh()
    writeFileSync(join(dir, 'replicad_single.2.wasm'), Buffer.alloc(PART_BYTES, 3))
    await refused(dir, /longer than/)

    const m = fresh()
    writeFileSync(parts, JSON.stringify({ ...m, parts: [{ file: '../replicad_single.js' }] }))
    await refused(dir, /names a file that is not a part/)

    writeFileSync(parts, JSON.stringify({ ...m, parts: [] }))
    await refused(dir, /no valid list of parts/)

    writeFileSync(parts, '{ not json')
    await refused(dir, /missing or not readable/)

    rmSync(parts)
    await refused(dir, /missing or not readable/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the worker sends kernelbroken and kernelstart on as they are, and the page explains them in both languages, never as an error in the recipe', async () => {
  for (const err of [kernelBroken('replicad_single.2.wasm is missing'), kernelStart(new Error('out of memory'))]) {
    const handle = createHandler({ engine: 'precise', load: () => Promise.reject(err), build() {} })
    const { reply } = await handle({ id: 7, type: 'build', recipe: {} })
    assert.equal(reply.type, 'error')
    assert.equal(reply.code, err.code)
    assert.notEqual(reply.code, 'internal')
    assert.equal(reply.message, err.message.slice(0, 300))
    const de = explain('de', reply)
    const en = explain('en', reply)
    assert.match(de, err.code === 'kernelbroken' ? /Dateien des Plugins sind beschädigt oder unvollständig.*neu installieren/ : /ließ sich nicht starten/)
    assert.match(en, err.code === 'kernelbroken' ? /could not be loaded: replicad_single\.2\.wasm is missing\. The plugin's files are damaged/ : /could not be started: out of memory/)
    assert.doesNotMatch(de + en, /Interner Fehler|internal error|Fehler im Rezept|error in the recipe/)
  }
  assert.equal(STRINGS.de.chip_kernel, 'präziser Kern nicht geladen')
  assert.equal(STRINGS.en.chip_kernel, 'precise kernel not loaded')
  const app = readFileSync(fileURLToPath(new URL('../editor/app.js', import.meta.url)), 'utf8')
  assert.match(app, /e\.code === 'kernelbroken' \|\| e\.code === 'kernelstart'\) \? 'chip_kernel' : 'chip_error'/, 'the chip of a kernel failure is not "error in the recipe"')
})

test('the worker loads the module only through kernel-parts.js and turns a failed start into kernelstart', () => {
  const w = readFileSync(fileURLToPath(new URL('../editor/worker-precise.js', import.meta.url)), 'utf8')
  assert.match(w, /import \{ kernelStart, loadKernelBytes \} from '\.\/src\/kernel-parts\.js'/)
  assert.match(w, /loadKernelBytes\(fetch, new URL\('\.\/vendor\/occt\/', import\.meta\.url\)\.href/)
  assert.match(w, /throw kernelStart\(e\)/)
  assert.doesNotMatch(w, /replicad_single\.parts\.json'\)|crypto\.subtle/, 'no second loading path in the worker')
})
