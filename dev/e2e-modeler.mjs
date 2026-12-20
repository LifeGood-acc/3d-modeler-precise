#!/usr/bin/env node
// End-to-end test of the editor in headless Chrome under Orca's frame policy (no eval, WebAssembly yes): load, edit, undo, errors, outside
// changes, export in five formats (bytes compared with what Node makes from the same recipe), panel mode, narrow width.
//   node dev/e2e-modeler.mjs [--shots <dir>]
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './cdp.mjs'
import { edition } from '../editor/src/edition.js'
import { TEMPLATES } from '../editor/src/templates.js'
import { buildFromText, exportFormat } from '../tools/lib.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const tpl = (n) => resolve(here, '..', 'editor', 'templates', n + '.3dparam')
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
if (shots) mkdirSync(shots, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failures = 0
const check = (ok, what, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + extra}`)
  if (!ok) failures++
}
const sha = (u8) => createHash('sha256').update(u8).digest('hex').slice(0, 16)
const b = await launch({ width: 1100, height: 720 })
const state = (expr) => b.ev(`(() => { const s = window.__h.state; return ${expr} })()`)
const build = async (url, extra = '') => {
  await b.open(url + extra)
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'first build')
}
const setParam = async (name, value, final = true) => {
  await b.ev(`(() => { const i = document.querySelector('input[data-name="${name}"]'); i.focus(); i.value = ${JSON.stringify(String(value))}; i.dispatchEvent(new Event('input', { bubbles: true })); ${final ? "i.dispatchEvent(new Event('change', { bubbles: true }))" : ''} })()`)
}
try {
  const plate = readFileSync(tpl('plate'), 'utf8')
  const q = (f, extra = '') => `/h/index.html?file=${encodeURIComponent(tpl(f))}&lang=de${extra}`
  // ----- load -----
  await build(q('plate'))
  check((await state('s.build.analysis.triangles')) === 1000, 'plate builds: 1000 triangles')
  check(Math.abs((await state('s.build.analysis.volume_mm3')) - 22712.944) < 0.01, 'plate volume 22712.944 mm³ (same as Node)')
  const chips = await b.ev(`[...document.querySelectorAll('#chips .chip')].map((c) => c.textContent)`)
  check(chips.some((c) => /wasserdicht/.test(c)) && chips.includes('80 × 50 × 6 mm') && chips.some((c) => /22,71 cm³/.test(c)), 'chips: wasserdicht, size, volume (German number format)', JSON.stringify(chips))
  check(!b.logs().some((l) => /csp-violation|EXCEPTION|rejection/.test(l)), 'no CSP violation, no exception on load', b.logs().filter((l) => /csp|EXC|rejection/.test(l)).join(' | '))
  check(await b.ev(`document.querySelectorAll('#pane input[data-name]').length === 7`), 'seven parameter fields')
  if (shots) await b.shot(join(shots, 'editor-1100-params.png'))

  // ----- edit: typing in a field changes the shape and the file -----
  await setParam('length', 100)
  await b.waitFor(`window.__h.state.build && window.__h.state.build.analysis.size_mm[0] === 100`, 10000, 'length 100')
  check(true, 'typing 100 in Länge rebuilds to 100 mm')
  const written = await b.ev('window.__changes.at(-1)')
  check(/"length": \{ "value": 100,/.test(written), 'the change is written to the document in compact style', written.slice(0, 200))
  check(JSON.parse(written).features.length === 3, 'the written recipe is complete')
  await b.ev(`document.activeElement.blur()`)
  // arrow keys
  await b.ev(`document.querySelector('input[data-name="width"]').focus()`)
  await b.key('ArrowUp')
  await b.waitFor(`window.__h.state.build.analysis.size_mm[1] === 51`, 10000, 'width 51 by ArrowUp')
  check(true, 'ArrowUp in a field adds 1 mm')
  // expression
  await setParam('edge', 'width/4')
  await b.waitFor(`document.querySelector('[data-unit="edge"]').textContent.startsWith('= 12,75')`, 10000, 'expression shown')
  check(true, 'an expression shows its value next to the field (= 12,75 mm)')
  // ----- undo / redo -----
  const undoCount = await b.ev('window.__h.history.depth')
  check(undoCount >= 3, 'history has steps', String(undoCount))
  await b.ev('document.activeElement.blur()')
  await b.key('z', 4) // Meta+Z
  await b.waitFor(`window.__h.state.build.analysis.size_mm[1] === 51 && document.querySelector('input[data-name="edge"]').value === '8'`, 10000, 'undo of edge')
  check(true, '⌘Z takes back the expression')
  await b.key('z', 4 | 8) // Meta+Shift+Z
  await b.waitFor(`document.querySelector('input[data-name="edge"]').value === 'width/4'`, 10000, 'redo')
  check(true, '⇧⌘Z repeats it')
  // ----- errors -----
  await setParam('length', 'width/(0')
  await b.waitFor(`document.querySelector('#banner') && !document.querySelector('#banner').hidden || document.querySelector('td.err[data-err="length"]').textContent !== ''`, 10000, 'error shown')
  const errText = await b.ev(`document.querySelector('td.err[data-err="length"]').textContent`)
  check(/„\)“ fehlt|Ausdruck|Zeichen/.test(errText), 'an unfinished expression is explained in German under its row', errText)
  await b.waitFor(`document.querySelector('#b-export').disabled`, 10000, 'export disabled for invalid expression')
  check(await b.ev(`document.querySelector('#b-export').disabled`), 'invalid expression cannot export stale geometry')
  await b.key('z', 4)
  await b.waitFor(`document.querySelector('td.err[data-err="length"]').textContent === ''`, 10000, 'error gone')
  check(true, '⌘Z brings the valid state back')
  check((await b.ev(`document.querySelector('input[data-name="length"]').value`)) === '100', 'the field that had the focus shows the restored value, not the old typing')
  // a step error names the step
  await b.click('#tab-recipe')
  await b.ev(`(() => { const ta = document.getElementById('code'); const r = JSON.parse(ta.value); r.features[1].d = 'nope'; ta.value = JSON.stringify(r, null, 2); ta.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await b.waitFor(`window.__h.state.buildError && window.__h.state.buildError.step === 1`, 10000, 'step error')
  const banner = await b.ev(`document.getElementById('banner').textContent`)
  check(/Schritt 2/.test(banner) && /nope/.test(banner), 'a wrong step is reported with its number', banner)
  check(/^Zeile \d+: /.test(banner), 'and with its line in the recipe text', banner)
  const codeErr = await b.ev(`document.getElementById('code-err').textContent`)
  check(/^Zeile \d+: .*Schritt 2/.test(codeErr) && !(await b.ev(`document.getElementById('go-line').hidden`)), 'the Recipe tab shows the line and a button to it', codeErr)
  await b.click('#go-line')
  const sel = await b.ev(`(() => { const ta = document.getElementById('code'); const line = ta.value.slice(0, ta.selectionStart).split('\\n').length; return { line, focused: document.activeElement === ta, at: ta.value.slice(ta.selectionStart, ta.selectionStart + 3) } })()`)
  check(sel.focused && sel.at === '"d"' && sel.line === Number(codeErr.match(/^Zeile (\d+)/)[1]), 'the button puts the cursor on the key that is wrong', JSON.stringify(sel))
  check(await b.ev(`document.getElementById('b-export').disabled`), 'export is off while the recipe has an error')
  await b.click('#b-undo')
  await b.waitFor(`!window.__h.state.buildError`, 10000, 'step error gone')

  // ----- outside change (an agent writes the file) -----
  const outside = JSON.parse(plate)
  outside.params.thickness.value = 12
  await b.ev(`window.__outside(${JSON.stringify(JSON.stringify(outside))})`)
  await b.waitFor(`window.__h.state.build && window.__h.state.build.analysis.size_mm[2] === 12`, 10000, 'outside change')
  check(/von außen geändert: .*Dicke 6 → 12/.test(await b.ev(`document.getElementById('banner').textContent`)), 'an outside change is taken at once and the notice says what changed', await b.ev(`document.getElementById('banner').textContent`))
  check((await b.ev('window.__h.history.canUndo')) === true, 'the outside change is one undo step')
  await b.ev(`window.__outside('{ not json')`)
  await b.waitFor(`window.__h.state.parseError`, 10000, 'bad outside text')
  check(/^Zeile 1: .*JSON/.test(await b.ev(`document.getElementById('banner').textContent`)), 'invalid outside text is reported with its line, the last good shape stays')
  check((await b.ev(`window.__h.state.build.analysis.size_mm[2]`)) === 12, 'the last valid shape is still there')
  await b.ev(`window.__outside(${JSON.stringify(plate)})`)
  await b.waitFor(`!window.__h.state.parseError && window.__h.state.build.analysis.size_mm[2] === 6`, 10000, 'good again')

  // ----- check tab -----
  await b.click('#tab-check')
  await b.waitFor(`document.querySelector('#pane table.kv') && /mm/.test(document.querySelector('#pane table.kv').textContent)`, 10000, 'check tab')
  await b.waitFor(`window.__h.state.thin`, 15000, 'wall scan')
  const kv = await b.ev(`document.querySelector('#pane table.kv').textContent`)
  check(/Wasserdicht/.test(kv) && /22,71 cm³/.test(kv) && /Gewicht, PLA/.test(kv), 'Prüfen shows watertight, volume and weight', kv)
  // the weight is volume times a density from the material list: an estimate, with its mark; 22,71 cm³ x 1,24 g/cm³ = 28,16 g
  check((await b.ev(`document.getElementById('c-weight').textContent`)) === '≈ 28,2 g' && (await b.ev(`document.querySelector('#c-weight-row .tag.est').textContent`)) === 'Schätzung', 'Prüfen: the weight is shown as an estimate ("≈ 28,2 g" with the mark "Schätzung")')
  check((await state('s.thin.hint')) === false && (await state('s.thin.min')) > 2.4, 'thin wall scan finds no thin wall in the plate')
  // Render deterministic scan results in a detached panel: no worker, recipe, or document state is changed.
  const scans = await b.ev(`(async () => {
    const { renderCheck } = await import('/h/check-ui.js')
    const { t } = await import('/h/src/strings.js')
    const s = window.__h.state
    const cases = [
      { sampled: 0, min: null, belowCount: 0, hint: false, skipped: true },
      { sampled: 100, min: 0.8, belowCount: 1, hint: false },
      { sampled: 100, min: 0.8, belowCount: 3, hint: true }
    ]
    return ['de', 'en'].map((lang) => cases.map((thin) => {
      const pane = document.createElement('div')
      renderCheck(pane, { state: { ...s, thin, thinRev: s.build.rev }, T: (key, args) => t(lang, key, args), fmt: String, readOnly: () => true })
      const row = [...pane.querySelectorAll('tr')].find((r) => r.cells[0].textContent === t(lang, 'c_wall'))
      return { cell: row.cells[1].textContent, cls: row.cells[1].className, note: pane.querySelector('.note-box').textContent }
    }))
  })()`)
  check(scans[0][0].cell === '–' && scans[0][0].cls === '' && /keine gültigen Stichproben/.test(scans[0][0].note) && scans[1][0].cell === '–' && scans[1][0].cls === '' && /no valid samples/.test(scans[1][0].note), 'a skipped scan is unknown, not all-clear in either language', JSON.stringify(scans))
  check(scans.every((r) => !/[✓⚠]/.test(r[1].cell) && r[1].cls === '') && /Warnschwelle wurde nicht erreicht/.test(scans[0][1].note) && /warning threshold was not reached/.test(scans[1][1].note), 'rare thin samples are reported without changing the warning threshold', JSON.stringify(scans))
  check(scans.every((r) => r[2].cls === 'warnc' && r[2].cell.includes('⚠')), 'scans above the warning threshold still warn', JSON.stringify(scans))
  if (shots) await b.shot(join(shots, 'editor-1100-check.png'))

  // ----- export: five formats, bytes equal to Node -----
  const ref = await buildFromText(plate)
  await b.click('#tab-params')
  await b.click('#b-export')
  await b.waitFor(`document.querySelector('#b-ex-make')`, 5000, 'export dialog')
  if (shots) await b.shot(join(shots, 'editor-1100-export.png'))
  for (const fmt of ['stl', 'ply', 'glb', 'obj', '3mf']) {
    await b.click(`#ex-format [data-f="${fmt}"]`)
    await b.click('#b-ex-make')
    await b.waitFor(`document.getElementById('b-ex-make').textContent.includes('Datei speichern')`, 10000, fmt + ' copy')
    await b.ev('window.__saved = null')
    await b.click('#b-ex-make')
    await b.waitFor('window.__saved', 5000, 'saveAs for ' + fmt)
    const saved = await b.ev(`({ s: window.__saved, b64: (() => { const u = new Uint8Array(window.__savedData); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s) })() })`)
    const bytes = Buffer.from(saved.b64, 'base64')
    const node = await exportFormat(fmt, { ...ref.part, name: ref.recipe.name })
    if (fmt === '3mf') {
      const dirT = mkdtempSync(join(tmpdir(), 'm3d-3mf-'))
      writeFileSync(join(dirT, 'a.3mf'), bytes)
      writeFileSync(join(dirT, 'b.3mf'), node)
      const xml = (f) => execFileSync('unzip', ['-p', join(dirT, f), '3D/3dmodel.model'])
      check(xml('a.3mf').equals(xml('b.3mf')), '3MF: the model XML in the frame equals Node (the ZIP wrapper may differ)')
      check(execFileSync('unzip', ['-t', join(dirT, 'a.3mf')]).toString().includes('No errors'), '3MF: unzip test passes')
    } else check(sha(bytes) === sha(node), `${fmt.toUpperCase()}: frame bytes equal Node bytes (${bytes.length} B, ${sha(bytes)})`, `${sha(bytes)} vs ${sha(node)}`)
    check(saved.s.name === `plate.${fmt}` || saved.s.name === `Plate with holes.${fmt}` || saved.s.name.endsWith('.' + fmt), `${fmt}: suggested name ${saved.s.name}`)
  }
  await b.key('Escape')
  await sleep(100)
  check(!(await b.ev(`!!document.querySelector('.dialog')`)), 'Esc closes the export dialog')
  const kb = await b.ev('document.body.innerText')
  check(kb.length > 0, 'page has text')

  // ----- menus and keys -----
  await b.click('#b-view')
  check(await b.ev(`document.querySelectorAll('.menu button').length === 9`), 'the View menu lists Alles zeigen + 8 views (with Hero)')
  await b.key('Escape')
  await b.ev('document.getElementById("gl").focus()')
  await b.key('6')
  await sleep(150)
  const cam = await b.ev('window.__h.view.info().camera')
  check(cam[2] > Math.abs(cam[0]) + Math.abs(cam[1]), 'key 6 looks from above', JSON.stringify(cam))
  await b.key('d')
  check((await b.ev(`window.__h.state.look.dims`)) === false && (await b.ev(`document.querySelectorAll('.dimlab').length > 0 && [...document.querySelectorAll('.dimlab')].every((x) => x.hidden)`)), 'key D toggles the dimensions (labels hidden)')
  await b.key('p')
  check(await b.ev(`document.getElementById('main').classList.contains('side-closed')`), 'key P hides the panel')
  await b.key('p')

  // ----- panel mode: start page, template, close with a question -----
  await b.open('/h/index.html?lang=de')
  await b.waitFor(`document.querySelector('#start:not([hidden])')`, 10000, 'start page')
  check((await b.ev(`document.querySelectorAll('#start .card').length`)) === TEMPLATES.length, `start page offers the ${TEMPLATES.length} templates`)
  await b.click('#start .card[data-tpl="angle"]')
  await b.waitFor('window.__h.state.build', 30000, 'angle bracket')
  check(Math.abs((await state('s.build.analysis.volume_mm3')) - ((60 * 4 + 40 * 4) * 30 - 4 * 0.5 * 48 * 6.25 * Math.sin((2 * Math.PI) / 48) * 4)) < 1e-3, 'angle bracket from the start page has the formula volume')
  await b.click('#b-new')
  await b.click('.dialog .card[data-tpl="gear-blank"]')
  await b.waitFor(`document.getElementById('b-np-make')`, 5000, 'template numbers')
  check((await b.ev(`document.querySelectorAll('#np-d, #np-thickness, #np-shaft').length`)) === 3, 'choosing a template first asks for its main numbers')
  await b.click('#b-np-make')
  await b.waitFor(`document.querySelector('.confirm')`, 5000, 'replace question')
  check(await b.ev(`document.activeElement.textContent === 'Abbrechen'`), 'the question starts on Abbrechen')
  await b.key('Escape')
  await sleep(100)
  check(!(await b.ev(`!!document.querySelector('.confirm')`)) && (await state('s.recipe.name')) === 'Angle bracket', 'Esc answers no: nothing replaced')
  await b.click('#b-new')
  await b.click('.dialog .card[data-tpl="gear-blank"]')
  await b.waitFor(`document.getElementById('b-np-make')`, 5000, 'template numbers again')
  await b.ev(`(() => { const i = document.getElementById('np-d'); i.value = '60'; i.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await b.click('#b-np-make')
  await b.waitFor(`document.querySelector('.confirm')`, 5000, 'replace question again')
  await b.click('.confirm button.danger, .confirm .confirm-buttons button:first-child')
  await b.waitFor(`window.__h.state.recipe && window.__h.state.recipe.name === 'Gear blank'`, 30000, 'gear blank')
  check((await state('s.recipe.params.d.value')) === 60, 'confirming replaces the recipe, with the number typed in the template dialog')
  await b.click('#b-more')
  await b.ev(`[...document.querySelectorAll('.menu button')].find((x) => /Rezept schließen/.test(x.textContent)).click()`)
  await b.waitFor(`document.querySelector('.confirm')`, 5000, 'close question')
  await b.click('.confirm .confirm-buttons button:first-child')
  await b.waitFor(`document.querySelector('#start:not([hidden])')`, 5000, 'back to start')
  check(true, 'closing the recipe (with a question) returns to the start page')

  // ----- review findings (M1 review): export only of the current build, invalid text is not overwritten silently, read-only, one build per edit -----
  await build(q('plate'))
  await setParam('width', 55, false)
  check(await b.ev(`document.getElementById('b-export').disabled || window.__h.state.build.rev === window.__h.rev`), 'export is off, or the build is the current one, right after an edit')
  await b.waitFor(`!document.getElementById('b-export').disabled`, 10000, 'export on again')
  const builds0 = b.logs().filter((l) => /3d-modeler-build/.test(l)).length
  await setParam('width', 56, false)
  await b.waitFor(`window.__h.state.build.rev === window.__h.rev`, 10000, 'build after input')
  await b.ev(`document.querySelector('input[data-name="width"]').dispatchEvent(new Event('change', { bubbles: true }))`)
  await sleep(300)
  check(b.logs().filter((l) => /3d-modeler-build/.test(l)).length === builds0 + 1, 'input followed by change makes ONE build, not two')
  await b.ev(`window.__outside('{"format":"3dparam","version":1,"features":[ AGENT HALF WRITTEN')`)
  await b.waitFor('window.__h.state.parseError', 10000, 'half written text')
  const docBefore = await b.ev('window.__docText')
  await setParam('width', 57)
  await b.waitFor(`document.querySelector('.confirm')`, 5000, 'overwrite question')
  await b.key('Escape')
  await sleep(150)
  check((await b.ev('window.__docText')) === docBefore, 'a change while the text is invalid asks first; Esc keeps the text untouched')
  await setParam('width', 58)
  await b.waitFor(`document.querySelector('.confirm')`, 5000, 'overwrite question 2')
  await b.click('.confirm .confirm-buttons button:first-child')
  await b.waitFor(`!window.__h.state.parseError && window.__h.state.build.analysis.size_mm[1] === 58`, 10000, 'overwritten')
  await b.key('z', 4)
  await b.waitFor('window.__h.state.parseError', 10000, 'undo back to the invalid text')
  check(true, 'the invalid text became an undo step: ⌘Z brings it back')
  await b.open(q('plate', '&readonly=1'))
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'read-only build')
  check(await b.ev(`document.querySelector('input[data-name="length"]').disabled && document.getElementById('b-undo').disabled && document.getElementById('b-new').disabled`), 'a read-only document: fields, undo and New are locked')
  check(/schreibgeschützt/.test(await b.ev(`document.getElementById('banner').textContent`)), 'and the page says so')
  await b.open('/h/index.html?lang=de')
  await b.waitFor(`document.querySelector('#start:not([hidden])')`, 10000, 'panel start')
  await b.click('#start .card[data-tpl="spacer"]')
  await b.waitFor('window.__h.state.build', 30000, 'spacer')
  await setParam('h', 33)
  await b.waitFor(`window.__h.state.build.analysis.size_mm[2] === 33`, 10000, 'spacer 33')
  await b.open('/h/index.html?lang=de')
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'panel restored')
  check((await b.ev(`window.__h.state.build.analysis.size_mm[2]`)) === 33, 'panel mode: the edited recipe is kept across a reload')
  await b.ev(`localStorage.clear()`)

  // ----- the precise kernel: loaded lazily, progress, fillet recipe, STEP copy ----- (full edition only; the small edition is in e2e-lite.mjs)
  if (edition.precise) {
    await b.open(q('plate'))
    await b.waitFor('window.__h && window.__h.state.build', 30000, 'plate again')
    check((await b.ev('window.__h.engines.precise')) === null, 'the precise kernel is NOT loaded for a recipe that does not need it')
    check(!(await b.ev(`performance.getEntriesByType('resource').some((r) => /replicad|occt/.test(r.name))`)), 'its files were not even requested')
    await b.click('#b-export')
    await b.click('#ex-format [data-f="step"]')
    check(await b.ev(`document.getElementById('ex-size-label').textContent === 'Größe (geschätzt)' &&
      document.getElementById('ex-size').textContent === 'nach dem Vorbereiten' &&
      window.__h.state.exported === null`), 'STEP: the size is available after preparation')
    await b.click('#b-ex-make')
    await b.waitFor(`/Präziser Rechenkern/.test(document.getElementById('ex-result').textContent) || document.getElementById('b-ex-make').textContent.includes('Datei speichern')`, 30000, 'progress text')
    await b.waitFor(`document.getElementById('b-ex-make').textContent.includes('Datei speichern')`, 60000, 'STEP copy')
    const prepared = await b.ev(`({
      label: document.getElementById('ex-size-label').textContent,
      size: document.getElementById('ex-size').textContent,
      bytes: window.__h.state.exported?.bytes.length
    })`)
    const formattedKB = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(prepared.bytes / 1000)
    check(prepared.bytes > 1000 && prepared.bytes < 1e6 && prepared.label === 'Dateigröße' && prepared.size === formattedKB + ' KB',
      'STEP: the prepared size matches the generated bytes', JSON.stringify(prepared))
    await b.ev('window.__saved = null')
    await b.click('#b-ex-make')
    await b.waitFor('window.__saved', 5000, 'saveAs STEP')
    const stepSaved = await b.ev(`({ s: window.__saved, head: new TextDecoder().decode(new Uint8Array(window.__savedData).subarray(0, 40)), len: window.__savedData.byteLength })`)
    check(/^ISO-10303-21;/.test(stepSaved.head) && stepSaved.len === prepared.bytes && stepSaved.s.name.endsWith('.step') && stepSaved.s.mime === 'application/step',
      `STEP bytes saved (${stepSaved.len} B, ${stepSaved.s.name})`, JSON.stringify(stepSaved))
    check((await state('s.build.engine')) === 'mesh', 'the shape on screen is still the mesh kernel\'s')
    await b.key('Escape')
    // The recipe interleaves A and B. OpenCascade groups by part, so recipe
    // steps 1, 3, 2, 4 execute in that order while the progress count increases.
    const alternatingParts = {
      format: '3dparam', version: 1, name: 'Alternating parts',
      features: [
        { type: 'box', part: 'A', size: [12, 12, 4], at: [-12, 0, 0] },
        { type: 'box', part: 'B', size: [12, 12, 4], at: [12, 0, 0] },
        { type: 'hole', part: 'A', d: 2, depth: 'through', at: [-12, 0, 0] },
        { type: 'hole', part: 'B', d: 2, depth: 'through', at: [12, 0, 0] }
      ]
    }
    for (const [lang, save, pattern] of [
      ['de', 'Datei speichern', /Rezeptschritt (\d+)\. Berechnung (\d+) von (\d+)\./],
      ['en', 'Save file', /Recipe step (\d+)\. Processing (\d+) of (\d+)\./]
    ]) {
      await build(`/h/index.html?doctext=${encodeURIComponent(JSON.stringify(alternatingParts))}&lang=${lang}`)
      await b.click('#b-export')
      await b.click('#ex-format [data-f="step"]')
      await b.ev(`(() => {
        const status = document.getElementById('ex-result')
        window.__stepStatus = []
        window.__stepMessages = []
        const BrowserWorker = window.Worker
        window.Worker = class extends BrowserWorker {
          constructor(url, options) {
            super(url, options)
            if (String(url).endsWith('/worker-precise.js')) {
              this.addEventListener('message', ({ data }) => {
                if (data.phase === 'build') {
                  window.__stepMessages.push([data.type, data.featureType, data.index, data.done, data.total])
                }
              })
            }
          }
        }
        new MutationObserver(() => window.__stepStatus.push(status.textContent)).observe(status, { childList: true })
      })()`)
      await b.click('#b-ex-make')
      await b.waitFor(`document.getElementById('b-ex-make').textContent.includes(${JSON.stringify(save)})`, 60000, 'two-part STEP copy')
      const messages = await b.ev('window.__stepMessages')
      const expected = [
        ['progress', 'box', 0, 0, 4], ['progress', 'hole', 2, 1, 4],
        ['progress', 'box', 1, 2, 4], ['progress', 'hole', 3, 3, 4]
      ]
      check(JSON.stringify(messages) === JSON.stringify(expected),
        `STEP (${lang}): real Worker messages preserve the feature type, recipe index and calculation counter`, JSON.stringify(messages))
      const progress = (await b.ev('window.__stepStatus')).map((line) => line.match(pattern)).filter(Boolean)
        .map((match) => match.slice(1).map(Number))
      check(JSON.stringify(progress) === JSON.stringify([[1, 1, 4], [3, 2, 4], [2, 3, 4], [4, 4, 4]]),
        `STEP (${lang}): recipe step follows the grouped execution and progress counts all four steps`, JSON.stringify(progress))
      await b.key('Escape')
    }
    await b.open(q('rounded-box'))
    await b.waitFor(`window.__h && window.__h.state.progress`, 30000, 'progress chip').catch(() => {})
    await b.waitFor('window.__h && window.__h.state.build', 90000, 'rounded box build')
    check((await state('s.build.engine')) === 'precise', 'a recipe with fillet and shell builds with the precise kernel')
    const rb = await b.ev(`({ chips: [...document.querySelectorAll('#chips .chip')].map((c) => c.textContent), a: window.__h.state.build.analysis })`)
    check(rb.chips.includes('präzise') && rb.chips.some((c) => /wasserdicht/.test(c)), 'chips show wasserdicht and präzise', JSON.stringify(rb.chips))
    check(rb.a.watertight && Math.abs(rb.a.size_mm[0] - 70) < 1e-6 && rb.a.parts === 1, 'rounded box: watertight, 70 mm long, one part')
    await setParam('corner', 8)
    await b.waitFor(`window.__h.state.build.rev === window.__h.rev && window.__h.state.build.analysis.volume_mm3 !== ${rb.a.volume_mm3}`, 30000, 'rebuild precise')
    check(true, 'changing a number rebuilds with the precise kernel')
    await setParam('corner', 400)
    await b.waitFor(`window.__h.state.buildError`, 30000, 'fillet error')
    const fe = await b.ev(`document.getElementById('banner').textContent`)
    check(/Schritt 2/.test(fe) && /präzise/i.test(fe), 'a fillet that cannot be made is explained with its step', fe)
    if (shots) {
      await b.key('z', 4)
      await b.waitFor(`!window.__h.state.buildError`, 30000, 'back')
      await b.shot(join(shots, 'editor-1100-precise.png'))
    }
    check(!b.logs().some((l) => /csp-violation|EXCEPTION/.test(l)), 'no CSP violation while the precise kernel loads and runs (patched glue, no eval)', b.logs().filter((l) => /csp|EXC/.test(l)).join(' | '))
  }

  // ----- narrow -----
  await b.resize(420, 800)
  await b.open(q('angle', '&w=420'))
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'narrow build')
  await sleep(300)
  check(await b.ev(`(() => { const bs = [...document.querySelectorAll('#bar button')]; return document.body.classList.contains('narrow') && bs.every((x) => x.offsetParent !== null && (x.getAttribute('aria-label') || x.textContent.trim())) && !!document.getElementById('b-new').querySelector('svg.i') && document.getElementById('b-panel').closest('#status') !== null })()`), 'at 420 px every button of the bar stays (the words go, the symbols stay, each keeps its name) and the sidebar button is in the status bar')
  check(await b.ev(`(() => { const w = [...document.querySelectorAll('#bar .lbl')].filter((l) => l.offsetParent !== null); return document.getElementById('bar').dataset.lv > 0 })()`), 'at 420 px the bar gave up words first (lv > 0)')
  check(await b.ev(`(() => { const bar = document.getElementById('bar'); return bar.scrollWidth <= bar.clientWidth + 1 })()`), 'the toolbar fits at 420 px')
  check(await b.ev(`document.getElementById('pane').getBoundingClientRect().height > 200`), 'the panel stays open under the view at 420 px')
  if (shots) await b.shot(join(shots, 'editor-420-params.png'))
  const errs = b.logs().filter((l) => /^EXCEPTION|csp-violation|3d-modeler-state/.test(l))
  check(errs.length === 0, 'no exception or violation in the whole run', errs.join(' | '))
  // the probe is a function of the page's own script (DevTools evaluation is not bound by the page policy)
  const probe = await b.ev('window.__probeCsp()')
  check(probe.eval === 'blocked' && probe.fn === 'blocked', 'eval and new Function are blocked by the page policy', JSON.stringify(probe))
  check(probe.wasm === 'allowed', 'WebAssembly compilation is allowed (the kernel needs it)')
} catch (e) {
  console.log('FAIL (exception)', e.message)
  console.log(b.logs().slice(-12).join('\n'))
  failures++
} finally {
  await b.close()
}
console.log(failures ? `${failures} FAILED` : 'all e2e checks passed')
process.exit(failures ? 1 : 0)
