#!/usr/bin/env node
// End-to-end test of the SMALL edition (no precise kernel) in headless Chrome under Orca's frame policy: a recipe that needs the precise kernel opens with a
// notice (not an error) and its steps stay editable; the steps fillet, chamfer and shell and STEP export are visible, marked, reachable with the keyboard and
// named for a screen reader (Chrome's accessibility tree); removing the steps gives the shape; nothing of the precise kernel is requested.
//   node dev/e2e-lite.mjs [--shots <dir>]        (in the full edition there is nothing to test here: exit 0)
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './cdp.mjs'
import { edition } from '../editor/src/edition.js'

if (edition.precise) {
  console.log('skipped: this is the full edition (the small edition has its own package: dev/make-release.sh --lite)')
  process.exit(0)
}
const here = dirname(fileURLToPath(import.meta.url))
const tpl = (n) => resolve(here, '..', 'editor', 'templates', n + '.3dparam')
const fixture = resolve(here, '..', 'test', 'fixtures', 'needs-precise.3dparam')
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
if (shots) mkdirSync(shots, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failures = 0
const check = (ok, what, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + extra}`)
  if (!ok) failures++
}
const NOT = 'braucht den präzisen Kern (in dieser Fassung nicht enthalten)'
const b = await launch({ width: 1100, height: 720 })
const state = (expr) => b.ev(`(() => { const s = window.__h.state; return ${expr} })()`)
const q = (file, extra = '') => `/h/index.html?file=${encodeURIComponent(file)}&lang=de${extra}`
const openNotice = async (extra = '') => {
  await b.open(q(fixture, extra))
  await b.waitFor('window.__h && window.__h.state.buildError', 30000, 'the notice')
}
try {
  // ----- the recipe opens with a notice, not an error -----
  await openNotice()
  check((await state('s.buildError.code')) === 'noprecise' && (await state('s.buildError.step')) === 1, 'the fixture (fillet at step 2) gives the code "noprecise" at step 2')
  const banner = await b.ev(`({ text: document.getElementById('banner').textContent, cls: document.getElementById('banner').className, hidden: document.getElementById('banner').hidden })`)
  check(!banner.hidden && banner.cls === 'warn' && /^(Zeile \d+: )?Schritt 2: Verrundung braucht den präzisen Kern \(in dieser Fassung nicht enthalten\)/.test(banner.text) && /nimm den Schritt heraus/.test(banner.text), 'the banner is a notice (warn, not bad) in German, names step 2 "Verrundung" and says what to do', JSON.stringify(banner))
  check((await b.ax('#banner')).role === 'alert', 'the notice is announced (role alert)')
  check((await state('s.build')) === null && (await b.ev(`document.getElementById('b-export').disabled`)), 'no shape is calculated and "Export" is off: nothing can be exported from this recipe')
  const chip = await b.ev(`[...document.querySelectorAll('#chips .chip')].map((c) => c.textContent + '|' + c.className)`)
  check(chip.some((c) => /^braucht den präzisen Kern\|chip warn/.test(c)) && !chip.some((c) => /Fehler/.test(c)), 'the chip says "braucht den präzisen Kern" (warn), not "Fehler im Rezept"', JSON.stringify(chip))
  check((await b.ev('window.__h.engines.precise')) === null && !(await b.ev(`performance.getEntriesByType('resource').some((r) => /replicad|occt|worker-pre/.test(r.name))`)), 'no precise worker, and no file of it was requested')
  check(!b.logs().some((l) => /csp-violation|EXCEPTION|rejection/.test(l)), 'no exception, no CSP violation', b.logs().filter((l) => /csp|EXC|rejection/.test(l)).join(' | '))
  if (shots) await b.shot(join(shots, 'lite-notice.png'))
  // English
  await openNotice('')
  await b.open(q(fixture).replace('lang=de', 'lang=en'))
  await b.waitFor('window.__h && window.__h.state.buildError', 30000, 'notice (en)')
  check(/^(Line \d+: )?feature 2: fillet needs the precise kernel \(not included in this edition\)/.test(await b.ev(`document.getElementById('banner').textContent`)), 'the same notice in English')
  // a recipe that only asks for the precise kernel by name
  await b.open(`/h/index.html?doctext=${encodeURIComponent('{"format":"3dparam","version":1,"engine":"precise","features":[{"type":"box","size":[20,20,20]}]}')}&lang=de`)
  await b.waitFor('window.__h && window.__h.state.buildError', 30000, 'engine notice')
  check((await state('s.buildError.code')) === 'noprecise_engine' && /„engine“.*„auto“/.test(await b.ev(`document.getElementById('banner').textContent`)), '"engine": "precise" is a notice that says to leave it out or use "auto"')

  // ----- the steps stay listed and editable -----
  await openNotice()
  await b.click('#tab-features')
  await b.waitFor(`document.querySelectorAll('#pane .fr').length === 4`, 5000, 'four steps')
  check(true, 'Merkmale lists all four steps, also those that cannot be calculated')
  await b.click('#pane .fr[data-i="1"]')
  await b.waitFor(`document.getElementById('ff-features-1-radius')`, 5000, 'fillet form')
  check(await b.ev(`document.getElementById('ff-features-1-edges-parallel-z').checked`), 'the form of the fillet shows its edge rule')
  const note = await b.ev(`(() => { const n = document.querySelector('#pane .note-box'); return n && { cls: n.className, role: n.getAttribute('role'), text: n.textContent } })()`)
  check(note && note.cls === 'note-box' && note.role === 'status' && /Verrundung braucht den präzisen Kern/.test(note.text), 'under the list the same notice in a plain box (not red), announced as status', JSON.stringify(note))
  await b.ev(`(() => { const i = document.getElementById('ff-features-1-radius'); i.focus(); i.value = '4'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await b.waitFor(`window.__changes.length > 0`, 5000, 'the edit reaches the document')
  check(JSON.parse(await b.ev('window.__changes.at(-1)')).features[1].radius === 4 && (await state('s.buildError.code')) === 'noprecise', 'a number of the step can be changed and goes to the file; the notice stays')

  // the Recipe tab and the Check tab say the same without red
  await b.click('#tab-recipe')
  await b.waitFor(`document.getElementById('code')`, 5000, 'recipe tab')
  const rec = await b.ev(`({ invalid: document.getElementById('code').getAttribute('aria-invalid'), cls: document.getElementById('code-err').className, text: document.getElementById('code-err').textContent })`)
  check(rec.invalid === 'false' && /notice/.test(rec.cls) && /Verrundung braucht den präzisen Kern/.test(rec.text), 'the Recipe tab shows the notice under the text (with its line), the text box is not marked invalid', JSON.stringify(rec))
  await b.click('#tab-check')
  await b.waitFor(`/nicht enthalten/.test(document.getElementById('pane').textContent)`, 5000, 'check tab')
  check(!/Fehler im Rezept beheben/.test(await b.ev(`document.getElementById('pane').textContent`)), 'the Check tab says there is nothing to check yet, not "fix the errors"')
  await b.click('#tab-features')

  // ----- "+ Feature": the steps that need the precise kernel are marked, reachable by keys, named for a screen reader, and choose nothing -----
  const before = await b.ev('JSON.stringify(window.__h.state.recipe.features)')
  await b.click('#f-add')
  await b.waitFor(`document.querySelectorAll('.menu button').length === 9`, 5000, 'the menu')
  const items = await b.ev(`[...document.querySelectorAll('.menu button')].map((x) => ({ text: x.querySelector('span').textContent, hint: x.querySelector('small') ? x.querySelector('small').textContent : '', ad: x.getAttribute('aria-disabled'), dis: x.disabled, label: x.getAttribute('aria-label') }))`)
  const marked = items.filter((i) => i.ad === 'true')
  check(marked.map((i) => i.text).join() === 'Verrundung,Fase,Hohlkörper' && marked.every((i) => i.hint === NOT && !i.dis && i.label === `${i.text}: ${NOT}`), 'exactly Verrundung, Fase and Hohlkörper are marked: visible hint, aria-disabled (not disabled), name with the sentence', JSON.stringify(marked))
  check(items.filter((i) => i.ad !== 'true').every((i) => !i.hint && !i.label), 'the other six steps are plain')
  let ax = await b.ax('.menu button.unavailable')
  check(ax && ax.role === 'menuitem' && ax.name === `Verrundung: ${NOT}` && ax.props.disabled === true, 'screen reader: "Verrundung: braucht den präzisen Kern (in dieser Fassung nicht enthalten)", menu item, dimmed', JSON.stringify(ax))
  if (shots) await b.shot(join(shots, 'lite-menu.png'))
  for (let i = 0; i < 6; i++) await b.key('ArrowDown')
  check(/^Verrundung/.test(await b.ev(`document.activeElement.textContent`)), 'the arrow keys reach "Verrundung" (it is not skipped)')
  await b.key('Enter')
  await b.waitFor(`!document.querySelector('.menu')`, 3000, 'menu closed')
  const t = await b.ev(`({ hidden: document.getElementById('toast').hidden, text: document.getElementById('toast').textContent, role: document.getElementById('toast').getAttribute('role'), focus: document.activeElement.id, same: JSON.stringify(window.__h.state.recipe.features) })`)
  check(!t.hidden && t.role === 'status' && /^Verrundung braucht den präzisen Kern\. Er ist in dieser Fassung nicht enthalten\.$/.test(t.text) && t.focus === 'f-add' && t.same === before, 'Enter says why it cannot be added (toast, announced), adds nothing, and the focus is back on "+ Merkmal"', JSON.stringify(t))
  // and a plain step is still added
  await b.click('#f-add')
  await b.waitFor(`document.querySelectorAll('.menu button').length === 9`, 5000, 'the menu again')
  await b.ev(`[...document.querySelectorAll('.menu button')].find((x) => /^Kugel/.test(x.textContent)).click()`)
  await b.waitFor(`window.__h.state.recipe.features.length === 5`, 5000, 'a sphere is added')
  check(true, 'a plain step (Kugel) is added as before')

  // ----- a hole: a metric size writes only the number into d; a typed number stays, also when the series changes -----
  await b.click('#f-add')
  await b.waitFor(`document.querySelectorAll('.menu button').length === 9`, 5000, 'the menu for the hole')
  await b.ev(`[...document.querySelectorAll('.menu button')].find((x) => /^Bohrung/.test(x.textContent)).click()`)
  await b.waitFor(`window.__h.state.recipe.features.length === 6`, 5000, 'a hole is added')
  const hi = await b.ev(`window.__h.state.selected`)
  await b.waitFor(`document.getElementById('ff-features-${hi}-d-clearance')`, 5000, 'the size picker of the hole')
  await b.ev(`(() => { const s = document.getElementById('ff-features-${hi}-d-clearance'); s.value = 'M4'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await b.waitFor(`window.__h.state.recipe.features[${hi}].d === 4.5`, 5000, 'M4 medium sets d')
  check(JSON.stringify(await b.ev(`Object.keys(window.__h.state.recipe.features[${hi}])`)) === JSON.stringify(['type', 'd', 'depth']), 'the size writes only the number into d (the step keeps its keys)')
  await b.ev(`(() => { const i = document.getElementById('ff-features-${hi}-d'); i.focus(); i.value = '5.1'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await b.waitFor(`window.__h.state.recipe.features[${hi}].d === 5.1`, 5000, 'a typed number')
  await b.ev(`(() => { const s = document.getElementById('ff-features-${hi}-d-clearance-series'); s.value = 'coarse'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(300)
  check((await b.ev(`window.__h.state.recipe.features[${hi}].d`)) === 5.1 && (await b.ev(`document.getElementById('ff-features-${hi}-d-clearance').value`)) === '', 'a typed number stays when the series changes; the picker shows "frei"')

  // ----- take the steps out: the shape comes -----
  await openNotice()
  await b.click('#tab-features')
  await b.waitFor(`document.querySelectorAll('#pane .fr').length === 4`, 5000, 'four steps')
  for (const i of [3, 2, 1]) {
    // after a removal the step before it is selected already (a second click would unselect it)
    if (!(await b.ev(`!!document.querySelector('#pane .fr[data-i="${i}"][aria-selected="true"]')`))) await b.click(`#pane .fr[data-i="${i}"]`)
    await sleep(150)
    await b.waitFor(`document.querySelector('#pane .fr[aria-selected="true"]') && document.querySelector('#pane .fr[aria-selected="true"]').dataset.i === '${i}'`, 3000, 'selected')
    await b.click('#f-del')
    await b.waitFor(`window.__h.state.recipe.features.length === ${i}`, 3000, 'removed')
  }
  await b.waitFor(`window.__h.state.build && !window.__h.state.buildError`, 20000, 'the shape')
  check((await state('s.build.analysis.watertight')) && (await b.ev(`document.getElementById('banner').hidden`)) && !(await b.ev(`document.getElementById('b-export').disabled`)), 'without the steps the shape is calculated, the notice is gone and Export is on')

  // ----- Export: STEP is listed and marked; "Make copy" stays off while it is chosen -----
  await b.open(q(tpl('plate')))
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'plate')
  await b.click('#b-export')
  await b.waitFor(`document.getElementById('ex-format')`, 5000, 'the export dialog')
  ax = await b.ax('#ex-format [data-f="step"]')
  check(ax && ax.role === 'radio' && ax.name === `STEP: ${NOT}`, 'screen reader: the STEP choice is named "STEP: braucht den präzisen Kern (in dieser Fassung nicht enthalten)"', JSON.stringify(ax))
  check(/STEP braucht den präzisen Kern und ist in dieser Fassung nicht enthalten/.test(await b.ev(`document.getElementById('ex-note').textContent`)), 'the dialog says it in plain text under the choices (visible without a pointer)')
  check(await b.ev(`document.getElementById('b-ex-make').disabled === false && document.querySelector('#ex-format [aria-checked="true"]').dataset.f === '3mf'`), '3MF is chosen and "Kopie erstellen" is on')
  await b.click('#ex-format [data-f="step"]')
  check(await b.ev(`document.getElementById('b-ex-make').disabled === true && document.getElementById('ex-size').textContent === '–'`), 'with STEP chosen "Kopie erstellen" is off')
  if (shots) await b.shot(join(shots, 'lite-export.png'))
  await b.key('Escape')
  await b.open(q(tpl('plate')))
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'plate again')
  await b.click('#b-export')
  await b.waitFor(`document.getElementById('ex-format')`, 5000, 'the export dialog again')
  check(await b.ev(`document.querySelector('#ex-format [aria-checked="true"]').dataset.f === '3mf'`), 'a remembered STEP choice is not offered again: the dialog opens with 3MF')
  await b.key('Escape')

  // ----- an agent writes a fillet into a recipe that was valid: the old shape may stay on screen, but nothing can be exported and the notice says so -----
  await b.open(q(tpl('plate')))
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'plate for the outside change')
  const plateText = await b.ev('window.__docText')
  const withFillet = JSON.parse(plateText)
  withFillet.features.push({ type: 'fillet', radius: 1, edges: 'outer' })
  await b.ev(`window.__outside(${JSON.stringify(JSON.stringify(withFillet))})`)
  await b.waitFor(`window.__h.state.buildError && window.__h.state.buildError.code === 'noprecise'`, 10000, 'the notice after the outside change')
  const kept = await b.ev(`({ build: !!window.__h.state.build, exportOff: document.getElementById('b-export').disabled, cls: document.getElementById('banner').className, text: document.getElementById('banner').textContent })`)
  check(kept.build && kept.exportOff && kept.cls === 'warn' && /ohne diesen Schritt\. Exportieren geht erst, wenn er heraus ist/.test(kept.text) && !/gültigen Stand/.test(kept.text), 'a fillet written into a valid recipe: the old shape stays, Export is off, the notice says the view lacks the step (not "last valid state")', JSON.stringify(kept))
  await b.key('e') // the keyboard way to the export must be shut too
  await sleep(300)
  check(!(await b.ev(`!!document.querySelector('.dialog')`)), 'the E key opens no export dialog while the notice stands')

  // ----- the greyed entries can still be read: contrast of the marked menu entry and the STEP choice (WCAG 1.4.3, at least 4.5:1), light and dark -----
  for (const theme of ['light', 'dark']) {
    await b.open(q(tpl('plate'), `&theme=${theme}`))
    await b.waitFor('window.__h && window.__h.state.build', 30000, 'plate for contrast')
    const ratio = (sel) => `(() => {
      const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null
      const rgba = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return [m[0], m[1], m[2], m.length > 3 ? m[3] : 1] }
      const lum = ([r, g, bl]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl) }
      let bg = [255, 255, 255]
      for (let n = el; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c[3] > 0.99) { bg = c; break } }
      const fg = rgba(getComputedStyle(el).color)
      const [a, c2] = [lum(fg), lum(bg)]
      return (Math.max(a, c2) + 0.05) / (Math.min(a, c2) + 0.05)
    })()`
    await b.click('#tab-features').catch(() => {})
    await b.click('#f-add')
    await b.waitFor(`document.querySelector('.menu button.unavailable')`, 5000, 'menu for contrast')
    const rl = await b.ev(ratio('.menu button.unavailable > span'))
    const rh = await b.ev(ratio('.menu button.unavailable > small'))
    check(rl >= 4.5 && rh >= 4.5, `${theme}: the marked menu entry (name ${rl && rl.toFixed(2)}:1, hint ${rh && rh.toFixed(2)}:1) is readable`, `${rl} ${rh}`)
    await b.key('Escape')
    await b.click('#b-export')
    await b.waitFor(`document.getElementById('ex-format')`, 5000, 'export dialog for contrast')
    const rs = await b.ev(ratio('#ex-format [data-f="step"]'))
    check(rs >= 4.5, `${theme}: the STEP choice (${rs && rs.toFixed(2)}:1) is readable`, String(rs))
    await b.key('Escape')
  }

  // ----- the start page and the New dialog: no template that needs the precise kernel -----
  await b.open('/h/index.html?lang=de')
  await b.waitFor(`document.querySelector('[data-tpl]')`, 15000, 'the start page')
  const ids = await b.ev(`[...document.querySelectorAll('[data-tpl]')].map((x) => x.dataset.tpl)`)
  check(ids.join() === 'plate,angle,enclosure,spacer,gear-blank,flange', 'the start page offers six templates, none that needs the precise kernel', ids.join())

  // ----- narrow: the notice fits -----
  await b.resize(420, 800)
  await openNotice('&w=420')
  await sleep(300)
  const fit = await b.ev(`({ page: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1, banner: document.getElementById('banner').scrollWidth <= document.getElementById('banner').clientWidth + 1, bar: document.getElementById('bar').scrollWidth <= document.getElementById('bar').clientWidth + 1 })`)
  check(fit.page && fit.banner && fit.bar, 'at 420 px the notice, the bar and the page fit without sideways scrolling', JSON.stringify(fit))
  const errs = b.logs().filter((l) => /^EXCEPTION|csp-violation|3d-modeler-state/.test(l))
  check(errs.length === 0, 'no exception or violation in the whole run', errs.join(' | '))
} catch (e) {
  console.log('FAIL (stopped) ' + (e && e.message))
  failures++
} finally {
  await b.close()
}
console.log(failures ? `${failures} FAILED` : 'all passed')
process.exit(failures ? 1 : 0)
