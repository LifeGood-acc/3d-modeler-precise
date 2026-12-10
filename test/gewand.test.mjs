// The Modeler in the clothes of the viewers: what can be checked without a browser. The browser part is dev/e2e-gewand.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ICONS } from '../editor/shared/icons.js'
import { PLUGIN_VERSION } from '../editor/version.js'
import { t, STRINGS } from '../editor/src/strings.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => readFileSync(join(root, f), 'utf8')
const css = read('editor/modeler.css')
const app = read('editor/app.js')
const html = read('editor/index.html')

test('the version in the status bar is the version of the manifest and the newest CHANGELOG entry', () => {
  const manifest = JSON.parse(read('orca-plugin.json'))
  assert.equal(PLUGIN_VERSION, manifest.version)
  assert.equal(JSON.parse(read('package.json')).version, manifest.version)
  assert.equal(read('CHANGELOG.md').match(/^## (\d+\.\d+\.\d+)/m)[1], manifest.version)
})

test('colour values stand as tokens in the :root blocks only (also in this file), the dark theme swaps tokens', () => {
  const body = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/:root(\.dark)?\s*\{[^}]*\}/g, '')
  const hits = body.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g)
  assert.equal(hits, null, `a colour literal outside :root: ${hits}`)
  assert.ok(/:root\.dark\s*\{[^}]*--view:/.test(css), 'the dark theme sets the view colour')
})

test('reduce motion: the Modeler adds no movement of its own (no transition, no animation in modeler.css); the shell rules carry their off switch', () => {
  assert.ok(!/\b(transition|animation)\s*:/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'modeler.css moves nothing')
  const shell = read('editor/shared/shell.css')
  assert.match(shell, /prefers-reduced-motion: reduce/)
})

test('every symbol the bar and the cards ask for exists in the shared symbol set', () => {
  const names = [...app.matchAll(/'b-[a-z]+': '([a-z]+)'/g)].map((m) => m[1])
  names.push(...[...app.matchAll(/TAB_ICON = \{([^}]*)\}/g)].flatMap((m) => [...m[1].matchAll(/: '([a-z]+)'/g)].map((x) => x[1])))
  names.push('invert')
  assert.ok(names.length >= 14, `${names.length} names found`)
  for (const n of names) assert.ok(ICONS[n], `unknown symbol ${n}`)
})

test('every button of the bar has a spoken name (aria-label key or visible word), and the sidebar button sits in the status bar', () => {
  const bar = html.slice(html.indexOf('<header id="bar"'), html.indexOf('</header>'))
  for (const m of bar.matchAll(/<button id="([^"]+)"([^>]*)>/g)) {
    if (m[1] === 'b-surface') continue // its name is set from the state (syncSurfaceButton)
    assert.ok(/data-i18n-aria="/.test(m[2]), `${m[1]} has no data-i18n-aria`)
  }
  assert.ok(!/id="b-panel"/.test(bar), 'the sidebar button is not in the bar')
  assert.match(html.slice(html.indexOf('<footer id="status">')), /id="b-panel"/)
  for (const lang of ['de', 'en']) for (const k of ['new_btn', 'undo', 'redo', 'view_btn', 'look_btn', 'meas_btn', 'export_btn', 'more_btn', 'panel_btn']) assert.ok(t(lang, k) !== k && !/[⋯↶↷]/.test(t(lang, k)), `${lang} ${k}: ${t(lang, k)}`)
  assert.equal(t('de', 'panel_btn'), 'Seitenleiste')
  assert.equal(t('en', 'panel_btn'), 'Sidebar')
})

test('the start page uses the catalog icon', () => {
  const icon = JSON.parse(read('orca-plugin.json')).icon
  const match = app.slice(app.indexOf('function showStart')).match(/h\('img', \{ class: 'brand-mark', src: '\.\/([^']+)'/)
  assert.equal('editor/' + match?.[1], icon)
})

test('the sidebar button, the version and the status slot exist once; the columns of the three-column layout come from the shell limits', () => {
  for (const id of ['status', 'status-slot', 'status-version', 'col-l', 'b-panel']) assert.equal((html.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, id)
  assert.match(app, /layoutFor\(w\)/)
  assert.match(app, /cardFor\(w\)/)
  assert.ok(html.indexOf('id="col-l"') < html.indexOf('id="stage"') && html.indexOf('id="stage"') < html.indexOf('<aside id="side"'), 'the DOM order is the Tab order: left column, view, right column')
})

test('one name for the side panel: "Seitenleiste" / "Sidebar" everywhere the Modeler\'s own panel is meant; "Leiste" alone stays only for the toolbar and for Orca\'s own panel', () => {
  const de = STRINGS.de
  const alone = Object.entries(de).filter(([, v]) => typeof v === 'string' && /(^|[^\p{L}-])Leiste/u.test(v)).map(([k]) => k).sort()
  assert.deepEqual(alone, ['close_text', 'new_dlg_lead_panel', 'overhang_where'], 'a text calls the sidebar just "Leiste": ' + alone)
  for (const k of ['panel_btn', 'panel_tip', 'more_panel', 'tabs_label']) assert.match(de[k], /Seitenleiste/, k)
  for (const k of ['panel_btn', 'panel_tip', 'more_panel', 'tabs_label']) assert.match(STRINGS.en[k], /[Ss]idebar/, 'en ' + k)
})

test('the fields of a form wear the page\'s face (modeler.css sets font and colour on input and textarea; shell.css only did it for buttons and selects)', () => {
  assert.match(css, /input, textarea \{ font: inherit; color: var\(--fg\); \}/)
})

test('type sizes come from tokens (--fs-*), no loose pixel size in modeler.css but the caret glyph', () => {
  const loose = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/font-size:\s*(\d+px)/g)].map((m) => m[1])
  assert.deepEqual(loose, ['10px'], 'loose sizes: ' + loose)
})
