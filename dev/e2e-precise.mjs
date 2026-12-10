#!/usr/bin/env node
// End-to-end test of the PRECISE edition in headless Chrome under Orca's frame policy (no eval, WebAssembly yes; set CHROME to a Chromium-based headless shell):
// the soap dish (fillet, fillet, shell, chamfer) opens WITHOUT a notice, is calculated by the precise worker (loaded on demand), is watertight with the exact
// volume, STEP bytes come from the same shape; a recipe without such a step does not start the precise worker. Counter-probes (review 1187, P2 1/2): in a copy
// of editor/ and dev/ whose module parts are swapped or changed, the page builds nothing and says that the plugin's files are damaged ('kernelbroken'),
// never "error in the recipe".
//   node dev/e2e-precise.mjs [--shots <dir>]        (in the small edition there is nothing to test here: exit 0)
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launch } from './cdp.mjs'
import { edition } from '../editor/src/edition.js'

if (!edition.precise) {
  console.log('skipped: this is the small edition')
  process.exit(0)
}
const here = dirname(fileURLToPath(import.meta.url))
const soap = resolve(here, '..', 'examples', 'soap-dish.3dparam')
const plate = resolve(here, '..', 'editor', 'templates', 'plate.3dparam')
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
if (shots) mkdirSync(shots, { recursive: true })
let failures = 0
const check = (ok, what, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + extra}`)
  if (!ok) failures++
}
const b = await launch({ width: 1100, height: 720 })
const state = (expr) => b.ev(`(() => { const s = window.__h.state; return ${expr} })()`)
const q = (file) => `/h/index.html?file=${encodeURIComponent(file)}&lang=en`
try {
  await b.open(q(plate))
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'plate build')
  check((await b.ev('window.__h.engines.precise')) === null, 'a plate (no fillet, chamfer or shell) is built by the mesh kernel: the precise worker does not exist')
  await b.open(q(soap))
  await b.waitFor('window.__h && window.__h.state.build && window.__h.state.build.analysis', 60000, 'soap dish build')
  check(!(await state('s.buildError')), 'no error and no notice', JSON.stringify(await state('s.buildError')))
  check((await b.ev('window.__h.engines.precise')) !== null, 'the precise worker was made on demand')
  const a = await state('s.build.analysis')
  check(a.watertight === true && a.parts === 1, 'one watertight part', JSON.stringify(a))
  check(Math.abs(a.volume_mm3 - 34407.23245412561) < 1e-3, 'volume equals the precise kernel in Node: 34407.2325 mm3', String(a.volume_mm3))
  check(JSON.stringify(a.size_mm.map((v) => Math.round(v * 1000) / 1000)) === '[110,75,22]', '110 x 75 x 22 mm', JSON.stringify(a.size_mm))
  const step = await b.ev(`window.__h.clientFor('precise').request({ type: 'step' }).then((r) => { const u = r.bytes || r.data || r; return [u.byteLength || u.length, String.fromCharCode(...new Uint8Array(u.buffer || u).slice(0, 12))] })`)
  check(step[0] > 50000 && step[1].startsWith('ISO-10303-21'), 'STEP bytes of the same shape', JSON.stringify(step))
  check(!(await b.ev(`document.getElementById('b-export').disabled`)), 'Export is on')
  check(!b.logs().some((l) => /csp-violation|EXCEPTION|rejection/.test(l)), 'no exception, no CSP violation', b.logs().filter((l) => /csp|EXC|rejection/.test(l)).join(' | '))
  if (shots) await b.shot(join(shots, 'precise-soap-dish.png'))
} catch (e) {
  console.log('FAIL (stopped) ' + (e && e.message))
  failures++
} finally {
  await b.close()
}

// The page on a copy whose module parts were damaged by `damage(occtFolder)`: no build, the error 'kernelbroken', the chip and the banner name the kernel.
async function brokenProbe(what, damage) {
  const tmp = mkdtempSync(join(tmpdir(), 'm3d-broken-'))
  let bb = null
  try {
    for (const d of ['editor', 'dev']) cpSync(resolve(here, '..', d), join(tmp, d), { recursive: true })
    damage(join(tmp, 'editor', 'vendor', 'occt'))
    const { launch: launchCopy } = await import(pathToFileURL(join(tmp, 'dev', 'cdp.mjs')).href) // its harness server serves the copy's editor/
    bb = await launchCopy({ width: 1100, height: 720 })
    for (const lang of ['en', 'de']) {
      await bb.open(`/h/index.html?file=${encodeURIComponent(soap)}&lang=${lang}`)
      await bb.waitFor('window.__h && window.__h.state.buildError', 60000, `${what}: error`)
      const r = await bb.ev(`(() => { const s = window.__h.state; return { code: s.buildError.code, build: !!s.build, chips: document.getElementById('chips').textContent, banner: document.getElementById('banner').textContent } })()`)
      const words = lang === 'en' ? [/precise kernel not loaded/, /could not be loaded: .*damaged or incomplete; install the plugin again/] : [/präziser Kern nicht geladen/, /Dateien des Plugins sind beschädigt oder unvollständig.*neu installieren/]
      check(r.code === 'kernelbroken' && !r.build, `${what} (${lang}): nothing is built, the error is 'kernelbroken'`, JSON.stringify(r))
      check(words[0].test(r.chips) && !/error in the recipe|Fehler im Rezept/.test(r.chips + r.banner) && words[1].test(r.banner), `${what} (${lang}): chip and banner say the plugin's files are damaged, not the recipe`, JSON.stringify(r))
    }
  } finally {
    if (bb) await bb.close()
    rmSync(tmp, { recursive: true, force: true })
  }
}
try {
  await brokenProbe('parts in the wrong order', (dir) => {
    const f = join(dir, 'replicad_single.parts.json')
    const m = JSON.parse(readFileSync(f, 'utf8'))
    m.parts.reverse()
    writeFileSync(f, JSON.stringify(m))
  })
  await brokenProbe('one byte of part 2 changed', (dir) => {
    const f = join(dir, 'replicad_single.2.wasm')
    const b = readFileSync(f)
    b[1000] ^= 0xff
    writeFileSync(f, b)
  })
} catch (e) {
  console.log('FAIL (stopped) ' + (e && e.message))
  failures++
}
console.log(failures ? `${failures} FAILED` : 'all passed')
process.exit(failures ? 1 : 0)
