#!/usr/bin/env node
// End-to-end test of the finishing touches (M4) in headless Chrome: the Features tab as an editor, patterns, mirror, counterbores, edge rules, several
// parts, overhangs, light and dark, narrow widths, keyboard and ARIA, the guard for uncaught errors.   node dev/e2e-m4.mjs [--shots <dir>]
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './cdp.mjs'
import { edition } from '../editor/src/edition.js'

const here = dirname(fileURLToPath(import.meta.url))
const tpl = (n) => resolve(here, '..', 'editor', 'templates', n + '.3dparam')
const PRECISE = edition.precise // the full edition has the precise kernel; the small one lists those steps as not included
// a recipe with fillet and shell steps: the template of the full edition, a fixture in both
const ROUNDED = resolve(here, '..', 'test', 'fixtures', 'needs-precise.3dparam')
const ABOUT = PRECISE ? 'about-offer' : 'about-precise'
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
if (shots) mkdirSync(shots, { recursive: true })
const tmp = mkdtempSync(join(tmpdir(), 'm3d-m4-'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failures = 0
const check = (ok, what, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + extra}`)
  if (!ok) failures++
}
const b = await launch({ width: 1100, height: 720 })
const state = (expr) => b.ev(`(() => { const s = window.__h.state; return ${expr} })()`)
const open = async (file, extra = '') => {
  await b.open(`/h/index.html?file=${encodeURIComponent(file)}&lang=de${extra}`)
  await b.waitFor('window.__h && window.__h.state.build', 60000, 'first build')
}
const built = (cond) => b.waitFor(`window.__h.state.build && window.__h.state.build.rev === window.__h.rev && !window.__h.state.buildError && (${cond})`, 30000, cond)
const type = async (id, value, final = true) => b.ev(`(() => { const i = document.getElementById(${JSON.stringify(id)}); i.focus(); i.value = ${JSON.stringify(String(value))}; i.dispatchEvent(new Event('input', { bubbles: true })); ${final ? "i.dispatchEvent(new Event('change', { bubbles: true }))" : ''} })()`)
const choose = async (id, value) => b.ev(`(() => { const s = document.getElementById(${JSON.stringify(id)}); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
const pick = (i) => b.ev(`document.querySelector('#pane .fr[data-i="${i}"]').click()`) // the list may be scrolled out of sight after a long form
const recipe = () => state('JSON.parse(JSON.stringify(s.recipe))')
try {
  // ----- the Features tab as an editor -----
  await open(tpl('plate'))
  await b.click('#tab-features')
  await b.waitFor(`document.querySelectorAll('#pane .fr').length === 3`, 5000, 'three steps')
  check(true, 'Merkmale lists the three steps with their numbers')
  await pick(0)
  await b.waitFor(`document.getElementById('fform')`, 5000, 'form')
  await type('ff-features-0-size-0', 100)
  await built(`window.__h.state.build.analysis.size_mm[0] === 100`)
  check((await recipe()).features[0].size[0] === 100, 'typing a size in the form changes the shape and the recipe')
  check(await b.ev(`document.activeElement.id === 'ff-features-0-size-0'`), 'the field keeps the focus while the pane redraws')
  await type('ff-features-0-size-0', 'length*2', false)
  await built(`window.__h.state.build.analysis.size_mm[0] === 160`)
  check(true, 'an expression works in the form')
  // add, move, copy, delete
  await b.click('#f-add')
  check((await b.ev(`document.querySelectorAll('.menu button').length`)) === 9, 'the + Merkmal menu offers the nine kinds')
  await b.ev(`[...document.querySelectorAll('.menu button')].find((x) => /Kugel/.test(x.textContent)).click()`)
  await built(`window.__h.state.recipe.features.length === 4`)
  check((await state('s.selected')) === 1 && (await recipe()).features[1].type === 'sphere', 'a new step is added after the selected one and selected')
  await b.click('#f-down')
  await built(`window.__h.state.recipe.features[2].type === 'sphere'`)
  await b.click('#f-up')
  await built(`window.__h.state.recipe.features[1].type === 'sphere'`)
  await b.click('#f-copy')
  await built(`window.__h.state.recipe.features.length === 5`)
  await b.click('#f-del')
  await built(`window.__h.state.recipe.features.length === 4`)
  await pick(1)
  await b.click('#f-del')
  await built(`window.__h.state.recipe.features.length === 3`)
  check((await recipe()).features.map((f) => f.type).join() === 'box,hole,extrude', 'move up, move down, copy and delete work')
  // undo through the steps
  await b.ev('window.__h.undo()')
  await built(`window.__h.state.recipe.features.length === 4`)
  check(true, 'every step edit is one undo step')
  // pattern, mirror, counterbore on the holes (a fresh page)
  await open(tpl('plate'))
  await b.click('#tab-features')
  await pick(1)
  await b.waitFor(`document.getElementById('ff-features-1-pattern-kind')`, 5000, 'pattern select')
  check((await b.ev(`document.getElementById('ff-features-1-pattern-kind').value`)) === 'linear', 'the holes show their linear pattern')
  await type('ff-features-1-pattern-n-1', 1)
  await built(`window.__h.state.build.analysis.holes_genus === 3`)
  check(true, 'the count of a linear pattern: 2 x 1 holes + the slot = 3')
  await choose('ff-features-1-pattern-kind', 'circular')
  await built(`window.__h.state.recipe.features[1].pattern.kind === 'circular'`)
  check(await b.ev(`!!document.getElementById('ff-features-1-pattern-n') && !!document.getElementById('ff-features-1-pattern-center-0')`), 'a circular pattern shows count, angle and centre')
  await choose('ff-features-1-pattern-kind', '')
  await built(`!('pattern' in window.__h.state.recipe.features[1])`)
  await pick(1)
  await pick(1)
  await b.waitFor(`document.getElementById('ff-features-1-counterbore-on')`, 5000, 'counterbore checkbox')
  await b.click('#ff-features-1-counterbore-on')
  await built(`window.__h.state.recipe.features[1].counterbore && window.__h.state.recipe.features[1].counterbore.d === 8`)
  check(true, 'a counterbore is switched on with a checkbox (and builds)')
  await b.click('#ff-features-1-countersink-on')
  await built(`window.__h.state.recipe.features[1].countersink`)
  check((await recipe()).features[1].countersink.angle === 90, 'and a countersink too')
  await pick(0)
  await b.waitFor(`document.getElementById('ff-features-0-mirror')`, 5000, 'mirror select')
  await choose('ff-features-0-mirror', 'x')
  await built(`window.__h.state.recipe.features[0].mirror === 'x'`)
  check(true, 'mirror is a select (a mirrored plate builds)')
  if (shots) await b.shot(join(shots, 'm4-features-form-1100.png'))

  // ----- the edge rules of a fillet (precise kernel; in the small edition the form still shows them, see e2e-lite.mjs) -----
  if (PRECISE) {
    await open(ROUNDED)
    await b.click('#tab-features')
    await pick(1)
    await b.waitFor(`document.getElementById('ff-features-1-edges-parallel-z')`, 5000, 'edge rule boxes')
    check(await b.ev(`document.getElementById('ff-features-1-edges-parallel-z').checked && !document.getElementById('ff-features-1-edges-outer').checked`), 'a fillet shows its rule as a checked box')
    await b.click('#ff-features-1-edges-inner')
    await built(`Array.isArray(window.__h.state.recipe.features[1].edges)`)
    check((await recipe()).features[1].edges.join() === 'inner,parallel-z', 'a second rule makes a list')
    await b.click('#ff-features-1-edges-inner')
    await built(`typeof window.__h.state.recipe.features[1].edges === 'string'`)
    await b.click('#ff-features-1-edges-parallel-z')
    await sleep(300)
    check((await recipe()).features[1].edges === 'parallel-z', 'the last rule cannot be unchecked')
  }

  // ----- several parts, overhangs -----
  await open(tpl('enclosure'))
  await b.click('#tab-check')
  await b.waitFor(`document.querySelector('[aria-label="Die Teile"] .part-row')`, 5000, 'parts list')
  const rows = await b.ev(`[...document.querySelectorAll('[aria-label="Die Teile"] .part-row')].map((r) => r.firstChild.textContent)`)
  check(rows.join() === 'Tub,Lid', 'the Check tab lists the parts of a multi-part recipe', rows.join())
  check((await state('s.build.partList.length')) === 2, 'the page has one mesh per part for the export')
  const tee = join(tmp, 'tee.3dparam')
  writeFileSync(tee, JSON.stringify({ format: '3dparam', version: 1, name: 'Tee', features: [{ type: 'box', size: [10, 10, 20] }, { type: 'box', size: [40, 10, 5], at: [0, 0, 15] }] }))
  await open(tee)
  await b.click('#tab-check')
  await b.waitFor(`document.getElementById('c-overhang')`, 5000, 'overhang limit')
  const oh = await b.ev(`[...document.querySelectorAll('#pane table.kv tr')].find((r) => /Überhänge/.test(r.textContent)).lastChild.textContent`)
  check(/^3 cm² \(/.test(oh), 'overhangs: two 15 x 10 mm undersides = 3 cm²', oh)
  check(/Überhang/.test(await b.ev(`[...document.querySelectorAll('#chips .chip')].map((c) => c.textContent).join()`)), 'a chip warns of overhangs')
  check((await b.ev('window.__h.view.info().overhangColoured')) === false, 'the view is not coloured until asked')
  await b.click('#b-look')
  await b.ev(`[...document.querySelectorAll('[role=menuitemcheckbox]')].find((x) => /Überhänge einfärben/.test(x.textContent)).click()`)
  await b.key('Escape')
  check((await b.ev('window.__h.view.info().overhangColoured')) === true, 'Appearance colours the overhangs in the view (the one place for it)')
  if (shots) await b.shot(join(shots, 'm4-overhang-1100.png'))
  await type('c-overhang', 80)
  await built(`window.__h.state.recipe.print && window.__h.state.recipe.print.overhang === 80`)
  check(await b.ev(`[...document.querySelectorAll('#pane .note-box')].some((n) => /3 cm² .* mehr als 80° über/.test(n.textContent))`), 'the limit is changeable (a flat ceiling is still an overhang at 80°, and the text says which limit it used)')
  await b.click('#b-look')
  await b.ev(`[...document.querySelectorAll('[role=menuitemcheckbox]')].find((x) => /Überhänge einfärben/.test(x.textContent)).click()`)
  await b.key('Escape')

  // ----- light and dark -----
  await open(tpl('plate'), '&theme=light')
  const bg = (sel) => b.ev(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).backgroundColor`)
  const lightBg = await bg('body')
  check((await b.ev('window.__h.view.info().theme')) === 'light', 'light: the view palette is light')
  if (shots) await b.shot(join(shots, 'm4-light-1100.png'))
  await b.ev(`window.__theme('dark')`)
  await sleep(200)
  check((await bg('body')) !== lightBg && (await b.ev('window.__h.view.info().theme')) === 'dark', 'a theme event turns the page and the view dark without a reload')
  if (shots) await b.shot(join(shots, 'm4-dark-1100.png'))
  await b.ev(`window.__theme('light')`)
  await sleep(100)
  check((await bg('body')) === lightBg, 'and back to light')

  // ----- narrow widths -----
  for (const w of [420, 320]) {
    await b.resize(w, 800)
    await open(PRECISE ? ROUNDED : tpl('enclosure'))
    await sleep(300)
    for (const tab of ['params', 'features', 'check', 'recipe']) {
      await b.click(`#tab-${tab}`)
      if (tab === 'features') await pick(1)
      await sleep(150)
      const fit = await b.ev(`({ bar: document.getElementById('bar').scrollWidth <= document.getElementById('bar').clientWidth + 1, pane: document.getElementById('pane').scrollWidth <= document.getElementById('pane').clientWidth + 1, page: document.documentElement.scrollWidth <= window.innerWidth + 1 })`)
      check(fit.bar && fit.pane && fit.page, `${w} px, tab ${tab}: toolbar, panel and page fit without sideways scrolling`, JSON.stringify(fit))
    }
    if (shots && w === 320) await b.shot(join(shots, 'm4-320-features.png'))
    // the licenses dialog stays readable: no sideways scrolling inside it
    await b.click('#b-more')
    await b.ev(`[...document.querySelectorAll('.menu button')].find((x) => /Lizenzen und Quellen/.test(x.textContent)).click()`)
    await b.waitFor(`document.getElementById('${ABOUT}')`, 5000, 'about dialog')
    const dlg = await b.ev(`(() => { const d = document.querySelector('.dialog'); return { fits: d.scrollWidth <= d.clientWidth + 1, body: document.querySelector('.dialog-body').scrollWidth <= document.querySelector('.dialog-body').clientWidth + 1, inside: d.getBoundingClientRect().right <= window.innerWidth + 1 } })()`)
    check(dlg.fits && dlg.body && dlg.inside, `${w} px: the licenses dialog has no sideways scrolling and stays inside the window`, JSON.stringify(dlg))
    if (shots) await b.shot(join(shots, `v07-licenses-${w}.png`))
    await b.key('Escape')
  }
  await b.resize(1100, 720)

  // ----- keyboard and ARIA -----
  await open(tpl('plate'))
  const unnamed = await b.ev(`[...document.querySelectorAll('button, select, input:not([type=file]), textarea, canvas')].filter((e) => !e.hidden && e.offsetParent !== null).filter((e) => { const label = e.getAttribute('aria-label') || e.title || (e.id && document.querySelector('label[for="' + e.id + '"]') && document.querySelector('label[for="' + e.id + '"]').textContent) || e.textContent.trim(); return !label }).map((e) => e.id || e.tagName)`)
  check(unnamed.length === 0, 'every visible control has an accessible name', unnamed.join())
  check(await b.ev(`[...document.querySelectorAll('[role=tab]')].every((t) => t.getAttribute('aria-controls') === 'pane') && document.getElementById('pane').getAttribute('role') === 'tabpanel' && document.getElementById('pane').getAttribute('aria-labelledby') === 'tab-' + document.querySelector('[role=tab][aria-selected=true]').dataset.tab`), 'tabs, panel and labels are tied together')
  await b.ev(`document.getElementById('b-view').focus()`)
  await b.key('Enter')
  await b.waitFor(`document.querySelector('.menu')`, 3000, 'menu by keyboard')
  check(await b.ev(`document.activeElement.closest('.menu') !== null && document.getElementById('b-view').getAttribute('aria-expanded') === 'true'`), 'Enter opens the View menu and puts the focus into it')
  await b.key('ArrowDown')
  await b.key('Escape')
  await sleep(100)
  check(await b.ev(`!document.querySelector('.menu') && document.activeElement.id === 'b-view'`), 'Escape closes it and gives the focus back to the button')
  await b.ev(`document.getElementById('b-export').focus()`)
  await b.key('Enter')
  await b.waitFor(`document.querySelector('.dialog')`, 3000, 'dialog by keyboard')
  check(await b.ev(`document.querySelector('.dialog').getAttribute('role') === 'dialog' && document.querySelector('.dialog').getAttribute('aria-modal') === 'true' && document.getElementById('main').inert`), 'the export dialog is modal and the page behind it is inert')
  check((await b.ev(`document.activeElement.closest('#ex-kind') !== null`)), 'the focus starts on the kind row (3D-Datei | Bild | Film)')
  await b.ev(`document.querySelector('#ex-format [aria-checked=true]').focus()`)
  await b.key('ArrowRight')
  check((await b.ev(`document.querySelector('#ex-format [aria-checked=true]').dataset.f`)) !== '3mf', 'the format group moves with the arrow keys')
  await b.key('Escape')
  await sleep(100)
  check(await b.ev(`document.activeElement.id === 'b-export'`), 'and Escape gives the focus back to Export')

  // ----- Surface / Mesh, Appearance: one place for each, the same words and keys as the viewers -----
  const info = () => b.ev('window.__h.view.info()')
  const surf = () => b.ev(`(() => { const e = document.getElementById('b-surface'); return { t: document.getElementById('surface-name').textContent, mesh: e.dataset.mesh, aria: e.getAttribute('aria-label'), tip: e.title } })()`)
  let sf = await surf()
  check(sf.t === 'Fläche' && sf.mesh === 'false' && /Klicken für Mesh/.test(sf.aria) && /Klicken für Mesh \(W\)/.test(sf.tip), 'the button says "Fläche" and its tip names the goal', JSON.stringify(sf))
  check((await info()).wireframe === false && (await info()).edgesVisible === true, 'Surface: shaded body with its edge lines')
  await b.click('#b-surface')
  sf = await surf()
  check(sf.t === 'Mesh' && sf.mesh === 'true' && /Klicken für Fläche/.test(sf.aria), 'one click: the button says "Mesh" (blue) and the tip names Surface', JSON.stringify(sf))
  check((await info()).wireframe === true && (await info()).edgesVisible === false, 'Mesh: the triangles are drawn, the edge lines go')
  if (shots) await b.shot(join(shots, 'v07-mesh-1100.png'))
  await b.ev('document.getElementById("gl").focus()')
  await b.key('w')
  check((await surf()).t === 'Fläche' && (await info()).wireframe === false, 'key W switches back (the same button)')
  await b.key('g')
  check((await info()).gridVisible === false, 'key G hides the floor grid')
  await b.key('g')
  await b.click('#b-look')
  if (shots) await b.shot(join(shots, 'v07-appearance-1100.png'))
  check(await b.ev(`document.querySelectorAll('.menu [role=menuitemcheckbox]').length === 5 && /nie das Rezept/.test(document.querySelector('.menu .menu-note').textContent)`), 'Appearance: one sentence on top, five tick boxes')
  await b.ev(`[...document.querySelectorAll('[role=menuitemcheckbox]')].find((x) => /Kanten zeigen/.test(x.textContent)).click()`)
  check(await b.ev(`!!document.querySelector('.menu') && document.querySelector('[role=menuitemcheckbox]').getAttribute('aria-checked') === 'false'`), 'a tick box keeps the menu open and shows its new state')
  check((await info()).edgesVisible === false, 'edges off')
  await b.key('Escape')
  await open(tpl('plate'))
  check((await info()).edgesVisible === false, 'the look is remembered after a reload (preferences)')
  await b.click('#b-more')
  await b.ev(`[...document.querySelectorAll('.menu button')].find((x) => /Alles zurücksetzen/.test(x.textContent)).click()`)
  check((await info()).edgesVisible === true && (await info()).gridVisible === true && (await surf()).t === 'Fläche', 'More > Reset everything brings back the defaults')

  // ----- licenses: More > Licenses and sources shows the notice, the replaceable file and the offer of source -----
  await b.click('#b-more')
  await b.ev(`[...document.querySelectorAll('[role=menuitem]')].find((x) => /Lizenzen und Quellen/.test(x.textContent)).click()`)
  await b.waitFor(`document.getElementById('${ABOUT}')`, 5000, 'about dialog')
  if (PRECISE) {
    check(await b.ev(`/Open CASCADE Technology software/.test(document.body.textContent) && /replicad.single\\.wasm\\.gz/.test(document.getElementById('about-swap').textContent)`), 'the licenses dialog shows the Open CASCADE notice and the replaceable file')
    check(await b.ev(`/LGPL-2\\.1/.test(document.getElementById('about-offer').textContent) && /SOURCE.OFFER\\.md/.test(document.getElementById('about-offer').textContent) && /LICENSES\\.md/.test(document.body.textContent)`), 'and the offer of source (LGPL-2.1), the written offer and the one-page list')
  } else {
    check(await b.ev(`/manifold-3d/.test(document.body.textContent) && /three\\.js/.test(document.body.textContent) && /OpenCascade/.test(document.getElementById('about-precise').textContent) && !document.getElementById('about-offer') && !document.getElementById('about-swap') && !/Open CASCADE Technology software/.test(document.body.textContent) && /LICENSES\\.md/.test(document.body.textContent)`), 'the licenses dialog lists manifold-3d and three.js, says the precise kernel is not included, and has no OpenCascade notice, file or offer')
  }
  if (shots) await b.shot(join(shots, 'v06-licenses-dialog.png'))
  await b.key('Escape')
  await sleep(100)

  // ----- the guard for what nobody caught -----
  const before = b.logs().length
  await b.ev(`setTimeout(() => { throw new Error('boom from the test') }, 0)`)
  await b.waitFor(`/Unerwarteter Fehler: boom from the test/.test(document.getElementById('banner').textContent)`, 3000, 'guard banner')
  check(b.logs().slice(before).some((l) => /3d-modeler-state \{"state":"error","kind":"error","why":"boom from the test"\}/.test(l)), 'an uncaught error is logged as 3d-modeler-state and shown')
  await b.ev(`setTimeout(() => Promise.reject(new Error('rejected from the test')), 0)`)
  await b.waitFor(`/rejected from the test/.test(document.getElementById('banner').textContent)`, 3000, 'rejection banner')
  check(true, 'an unhandled rejection too')
} catch (e) {
  console.log('FAIL (exception)', e.message)
  console.log(b.logs().slice(-10).join('\n'))
  failures++
} finally {
  await b.close()
}
console.log(failures ? `${failures} FAILED` : 'all M4 e2e checks passed')
process.exit(failures ? 1 : 0)
