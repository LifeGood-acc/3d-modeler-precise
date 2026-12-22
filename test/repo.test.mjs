// Facts about the plugin folder itself: the manifest, the rules of the frame, sizes, shared copies, vendored files, strings used by the page.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { checkVendor } from '../dev/vendor.mjs'
import { STRINGS } from '../editor/src/strings.js'
import { parseRecipe, planRecipe } from '../editor/src/recipe.js'
import { TEMPLATES } from '../editor/src/templates.js'
import { EDGE_RULES, SHELL_OPEN, FEATURE_TYPES } from '../editor/src/recipe.js'
import { FIELDS } from '../editor/src/recipe.js'
import { PROFILE_KINDS } from '../editor/src/features.js'
import { edition } from '../editor/src/edition.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (p) => readFileSync(join(root, p), 'utf8')
const manifest = JSON.parse(read('orca-plugin.json'))
const walk = (dir, out = []) => {
  for (const n of readdirSync(join(root, dir))) {
    const rel = join(dir, n)
    if (n === 'node_modules' || n === '.git' || n === '.orca' || n === 'out') continue
    statSync(join(root, rel)).isDirectory() ? walk(rel, out) : out.push(rel)
  }
  return out
}
const files = walk('.')
const own = files.filter((f) => /^editor\/(?!vendor\/|shared\/).*\.(js|html)$/.test(f))

test('manifest: key, name, profile, no capabilities, one editor, templates exist', () => {
  // the dev key is local.3d-modeler; the precise edition (dev/make-precise.mjs) is a second plugin with its own id
  assert.equal(manifest.id, edition.precise ? '3d-modeler-precise' : '3d-modeler')
  assert.equal(manifest.name, edition.precise ? '3D Modeler Precise' : '3D Modeler')
  assert.ok(!/^orca/i.test(manifest.name))
  assert.equal(manifest.execution, 'sandboxed-ui')
  assert.deepEqual(manifest.capabilities, [])
  assert.equal(manifest.main, undefined)
  const ed = manifest.contributes.customEditors
  assert.equal(ed.length, 1)
  assert.deepEqual(ed[0].extensions, ['.3dparam'])
  assert.equal(ed[0].contentKind, 'text')
  assert.equal(ed[0].frame, 'isolated')
  assert.ok(manifest.contributes.newFiles.length >= 5 && manifest.contributes.newFiles.length <= 16)
  for (const n of manifest.contributes.newFiles) {
    assert.ok(statSync(join(root, n.template)).size <= 256 * 1024)
    planRecipe(parseRecipe(read(n.template)))
  }
  for (const p of [ed[0].entry, manifest.contributes.panels[0].entry]) assert.ok(existsSync(join(root, p)))
})

test('the templates: the list, the files and the manifest agree (one source of truth)', () => {
  const onDisk = readdirSync(join(root, 'editor/templates')).filter((f) => f.endsWith('.3dparam')).map((f) => f.replace('.3dparam', '')).sort()
  assert.deepEqual(TEMPLATES.map((t) => t.id).sort(), onDisk)
  assert.deepEqual(manifest.contributes.newFiles.map((n) => n.template).sort(), onDisk.map((id) => `editor/templates/${id}.3dparam`).sort()) // sorted as file names: "-" comes before "."
})

test('the panel page is the editor page (a copy: a panel entry that is also an editor entry is given the document API, so it cannot be one file)', () => {
  assert.equal(read('editor/panel.html'), read('editor/index.html'), 'editor/panel.html differs from editor/index.html: run `sh dev/make-panel.sh`')
})

test('no dynamic code, no network: the page policy and the sources', () => {
  const csp = read('editor/index.html').match(/Content-Security-Policy" content="([^"]+)"/)[1]
  assert.ok(!/(?<!wasm-)unsafe-eval/.test(csp) && /wasm-unsafe-eval/.test(csp))
  assert.match(csp, /connect-src 'self' data: blob:/)
  assert.match(csp, /default-src 'none'/)
  for (const f of [...own, ...files.filter((f) => /^editor\/vendor\/.*\.js$/.test(f))]) {
    const text = read(f)
    assert.ok(!/\beval\s*\(/.test(text), `${f}: eval(`)
    assert.ok(!/new\s+Function\s*\(/.test(text), `${f}: new Function(`)
    assert.ok(!/\bimportScripts\b/.test(text), `${f}: importScripts`)
  }
  for (const f of own) {
    const text = read(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
    assert.ok(!/XMLHttpRequest|WebSocket|EventSource|sendBeacon/.test(text), `${f}: network API`)
    for (const m of text.matchAll(/fetch\(\s*([`'"])([^`'"]*)/g)) assert.ok(m[2].startsWith('./'), `${f}: fetch of ${m[2]} (only files of the plugin)`)
    assert.ok(!/https?:\/\//.test(text.replace(/http:\/\/www\.w3\.org\/\d+\/svg/g, '')), `${f}: a web address in code`)
  }
  assert.ok(!/<script[^>]+src="https?:/.test(read('editor/index.html')))
})

// Orca's limits (docs/reference/plugin-authoring.md "Validate"; src/shared/plugins/frames/plugin-frame-entry-limits.ts: PLUGIN_FRAME_CHECKED_MAX_BYTES,
// documents, scripts and WASM are read whole to check their digest, at most 16 MiB). `orca plugin validate` does not check the 16 MiB: a raw 22.9 MB
// WebAssembly file passed it and would not be served to the frame (item 1187, the reason the precise kernel ships in parts).
test('size rules: entry under 10 MiB, every file at most 16 MiB, whole plugin under 50 MiB, fewer than 2000 files', () => {
  const MiB = 1024 * 1024
  let total = 0
  for (const f of files.filter((f) => !f.startsWith('.git/'))) {
    const s = statSync(join(root, f)).size
    total += s
    assert.ok(s <= 16 * MiB, `${f} is ${s} bytes`)
  }
  assert.ok(files.length < 2000)
  assert.ok(total < 50 * MiB, `plugin is ${total} bytes`)
  assert.ok(statSync(join(root, 'editor/index.html')).size < 10 * MiB)
})

test('vendored files match dev/vendor.json; shared copies are untouched', () => {
  assert.deepEqual(checkVendor(), [])
  const sums = read('editor/shared/SHARED.sha256').split('\n').slice(1).filter(Boolean)
  assert.ok(sums.length >= 4)
  for (const line of sums) {
    const [sum, name] = line.split(/\s+/)
    const got = execFileSync('shasum', ['-a', '256', join(root, 'editor/shared', name)]).toString().split(' ')[0]
    assert.equal(got, sum, `${name} was edited; edit the shared code upstream and copy it again`)
  }
})

test('every text key the page uses exists in German and English', () => {
  const html = read('editor/index.html')
  const keys = new Set([...html.matchAll(/data-i18n(?:-title|-aria)?="([\w]+)"/g)].map((m) => m[1]))
  for (const f of ['editor/app.js', 'editor/assembly-ui.js', 'editor/features-ui.js', 'editor/export-dialog.js']) for (const m of read(f).matchAll(/\bT\('([a-z0-9_]+)'[,)]/g)) keys.add(m[1])
  // the families the form builds from tables
  for (const rule of EDGE_RULES) keys.add('edge_' + rule).add('edge_' + rule + '_tip')
  for (const o of SHELL_OPEN.filter((x) => x !== 'none')) keys.add('f_open_' + o)
  for (const k of Object.keys(PROFILE_KINDS)) keys.add('p_' + k)
  for (const fields of Object.values(PROFILE_KINDS)) for (const k of fields) keys.add('p_' + k)
  for (const type of Object.keys(FIELDS)) for (const k of FIELDS[type]) keys.add('f_' + (type === 'chamfer' && k === 'size' ? 'chamfer' : k))
  // keys built from a type or a template name
  for (const t of FEATURE_TYPES) keys.add('type_' + t) // every step type, modifiers too (a missing key showed "type_fillet" in the step list)
  for (const { key } of TEMPLATES) keys.add('tpl_' + key).add('tpl_' + key + '_hint')
  for (const v of ['all', 'iso', 'front', 'back', 'left', 'right', 'top', 'bottom']) keys.add('v_' + v)
  for (const lang of ['de', 'en']) for (const k of keys) assert.ok(Object.prototype.hasOwnProperty.call(STRINGS[lang], k), `${lang}: ${k}`)
})

test('every element id the page script looks up is declared in index.html or a page module', () => {
  const html = read('editor/index.html')
  const ids = new Set([...html.matchAll(/\bid="([\w-]+)"/g)].map((m) => m[1]))
  const app = read('editor/app.js')
  // The page delegates rendering to directly imported modules such as check-ui.js.
  const imports = [...app.matchAll(/^import\s+[^;'"]+?\s+from\s+['"](\.\/[^'"]+\.js)['"]/gm)]
  for (const source of [app, ...imports.map(([, path]) => read(join('editor', path)))]) {
    for (const [, id] of source.matchAll(/\bid: '([\w-]+)'/g)) ids.add(id)
  }
  for (const [, id] of app.matchAll(/\$\('([\w-]+)'\)/g)) {
    assert.ok(ids.has(id), `#${id}: declare the ID in index.html or the page module that renders it`)
  }
})

// every copy in editor/shared is the file in the canonical shared folder, apart from its header line (the first line says "do not edit the copies")
function canonicalShared() {
  return [join(root, '..', '..', 'plugins', '_shared'), join(root, '..', '_shared'), join(root, '..', '..', '_shared')].find((p) => existsSync(join(p, 'sync-shared.sh')))
}
test('every editor/shared copy equals the canonical file in the shared folder (header line excepted)', (t) => {
  const canon = canonicalShared()
  if (!canon) return t.skip('no shared folder next to this folder (a plain copy of the plugin): nothing to compare with')
  const body = (p) => readFileSync(p, 'utf8').split('\n').slice(1).join('\n')
  const dir = join(root, 'editor', 'shared')
  const bad = []
  for (const f of readdirSync(dir)) {
    if (f === 'SHARED.sha256') continue
    if (!existsSync(join(canon, f))) bad.push(`${f}: not in the shared folder`)
    else if (body(join(dir, f)) !== body(join(canon, f))) bad.push(`${f}: differs from the shared folder`)
  }
  assert.deepEqual(bad, [], 'run the shared folders sync script and commit the copies')
})
test('dev/browser.mjs equals the canonical file in the shared folder (header line excepted)', (t) => {
  const canon = canonicalShared()
  if (!canon || !existsSync(join(canon, 'dev', 'browser.mjs'))) return t.skip('no shared folder next to this folder: nothing to compare with')
  const body = (p) => readFileSync(p, 'utf8').split('\n').slice(1).join('\n')
  assert.equal(body(join(root, 'dev', 'browser.mjs')), body(join(canon, 'dev', 'browser.mjs')), 'copy dev/browser.mjs from the shared folder again')
})
