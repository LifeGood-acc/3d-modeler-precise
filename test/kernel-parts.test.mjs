// The loading path of the kernel module in parts (review 1187, P2 1 and 2; item 1206): editor/src/kernel-parts.js is what editor/worker-precise.js
// calls, here with a fetch over files. The real parts load as two valid WebAssembly modules (tools/split-kernel.mjs made them from the npm module) and
// start together; parts in the wrong order, a changed byte, a missing or foreign part and a broken parts list are refused with the error
// 'kernelbroken', which the worker sends on and the page explains (never 'internal').
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadKernelParts, kernelBroken, kernelStart } from '../editor/src/kernel-parts.js'
import { createHandler } from '../editor/src/worker-handler.js'
import { explain, STRINGS } from '../editor/src/strings.js'
import { readKernel, PART_BYTES } from '../tools/split-kernel.mjs'

const occt = fileURLToPath(new URL('../editor/vendor/occt/', import.meta.url))
const sha = (b) => createHash('sha256').update(b).digest('hex')
// fetch over a folder, like the frame serves the plugin's files
const fileFetch = (dir) => async (url) => {
  const f = join(dir, url.slice('mem:/'.length))
  return existsSync(f) ? new Response(readFileSync(f)) : new Response(null, { status: 404 })
}
const load = (dir) => loadKernelParts(fileFetch(dir), 'mem:/')
const refused = async (dir, why) => {
  await assert.rejects(load(dir), (e) => {
    assert.equal(e.code, 'kernelbroken', e.message)
    assert.match(e.message, why)
    assert.match(e.message, /damaged or incomplete; install the plugin again/)
    return true
  })
}
// a copy of the real parts in a folder of its own, removed afterwards
async function withCopy(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'kernel-parts-'))
  try {
    cpSync(occt, dir, { recursive: true })
    await fn(dir, join(dir, 'replicad_single.parts.json'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('the real parts load as two valid WebAssembly modules of at most 15 MiB, with their SHA-256 and progress up to the whole length', async () => {
  const manifest = JSON.parse(readFileSync(join(occt, 'replicad_single.parts.json'), 'utf8'))
  const seen = []
  const { parts, link } = await loadKernelParts(fileFetch(occt), 'mem:/', (loaded, total) => seen.push([loaded, total]))
  const total = manifest.parts.reduce((a, p) => a + p.bytes, 0)
  assert.equal(parts.length, 2)
  assert.equal(link, 'p')
  assert.deepEqual(manifest.parts.map((p) => p.role), ['main', 'moved'])
  parts.forEach((b, k) => {
    assert.equal(b.length, manifest.parts[k].bytes)
    assert.equal(sha(b), manifest.parts[k].sha256)
    assert.ok(b.length <= PART_BYTES)
    assert.equal(new DataView(b.buffer, b.byteOffset).getUint32(0), 0x0061736d, `${manifest.parts[k].file} starts with the WebAssembly header`)
    assert.ok(WebAssembly.validate(b), `${manifest.parts[k].file} is valid WebAssembly`)
  })
  assert.deepEqual(readKernel(occt).map((b) => sha(b)), parts.map((b) => sha(b)), 'the tools read the same parts')
  assert.ok(seen.every(([l, t]) => l <= t && t === total))
})

test('the real parts listed in the wrong order are refused before anything starts them (the review swapped them in parts.json)', async () => {
  await withCopy(async (dir, f) => {
    const m = JSON.parse(readFileSync(f, 'utf8'))
    m.parts.reverse()
    writeFileSync(f, JSON.stringify(m))
    await refused(dir, /wrong order/)
    m.parts.reverse()
    m.parts[1].role = 'main'
    writeFileSync(f, JSON.stringify(m))
    await refused(dir, /wrong order/)
  })
})

test('a changed byte, a missing, shortened, longer or swapped part and a broken parts list are refused with kernelbroken', async () => {
  await withCopy(async (dir, parts) => {
    const m = JSON.parse(readFileSync(parts, 'utf8'))
    const p1 = readFileSync(join(dir, 'replicad_single.1.wasm'))
    const p2 = readFileSync(join(dir, 'replicad_single.2.wasm'))
    const put = (n, b) => writeFileSync(join(dir, n), b)
    const fresh = () => {
      put('replicad_single.1.wasm', p1)
      put('replicad_single.2.wasm', p2)
      writeFileSync(parts, JSON.stringify(m))
    }

    const flipped = Buffer.from(p2)
    flipped[100] ^= 0xff
    put('replicad_single.2.wasm', flipped)
    await refused(dir, /replicad_single\.2\.wasm does not have the SHA-256/)

    fresh()
    put('replicad_single.1.wasm', p2)
    put('replicad_single.2.wasm', p1)
    await refused(dir, /replicad_single\.1\.wasm (has|is longer)/)

    fresh()
    rmSync(join(dir, 'replicad_single.2.wasm'))
    await refused(dir, /replicad_single\.2\.wasm is missing/)

    fresh()
    put('replicad_single.2.wasm', p2.subarray(0, 10))
    await refused(dir, /replicad_single\.2\.wasm has 10 bytes/)

    fresh()
    put('replicad_single.2.wasm', Buffer.concat([p2, Buffer.alloc(1)]))
    await refused(dir, /longer than/)

    fresh()
    writeFileSync(parts, JSON.stringify({ ...m, parts: [{ ...m.parts[0], file: '../replicad_single.js' }] }))
    await refused(dir, /names a file that is not a part/)

    writeFileSync(parts, JSON.stringify({ ...m, parts: [] }))
    await refused(dir, /no valid list of parts/)

    writeFileSync(parts, JSON.stringify({ ...m, parts: [...m.parts, { ...m.parts[1], file: 'replicad_single.3.wasm' }] }))
    await refused(dir, /no valid list of parts/)

    writeFileSync(parts, JSON.stringify({ ...m, link: '' }))
    await refused(dir, /no valid list of parts/)

    writeFileSync(parts, '{ not json')
    await refused(dir, /missing or not readable/)

    rmSync(parts)
    await refused(dir, /missing or not readable/)
  })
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

test('the worker loads the module only through kernel-parts.js, starts both modules through instantiateKernel and turns a failed start into kernelstart', () => {
  const w = readFileSync(fileURLToPath(new URL('../editor/worker-precise.js', import.meta.url)), 'utf8')
  assert.match(w, /import \{ instantiateKernel, kernelStart, loadKernelParts \} from '\.\/src\/kernel-parts\.js'/)
  assert.match(w, /loadKernelParts\(fetch, new URL\('\.\/vendor\/occt\/', import\.meta\.url\)\.href/)
  assert.match(w, /instantiateWasm: \(imports, done\) => void instantiateKernel\(kernel, imports\)/, 'the moved module is linked before the glue runs any code')
  assert.match(w, /throw kernelStart\(e\)/)
  assert.doesNotMatch(w, /replicad_single\.parts\.json'\)|crypto\.subtle/, 'no second loading path in the worker')
})
