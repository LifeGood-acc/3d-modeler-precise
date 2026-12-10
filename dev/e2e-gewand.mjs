#!/usr/bin/env node
// The Modeler in the clothes of the viewers. Real browser (headless Chrome, the harness of dev/cdp.mjs, NOT the Orca window):
// the frame (bar with symbols, the view as a card, the side with cards, the status bar with the version), the three-column layout from 1200 px with a card for each tab,
// that nothing is doubled and nothing lost when the width crosses the limit, the keyboard and the accessible names, the plugin mark only in the empty view, the 4 states.
//   node dev/e2e-gewand.mjs [--shots <dir>]
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './cdp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
if (shots) mkdirSync(shots, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failures = 0
const check = (ok, what, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + extra}`)
  if (!ok) failures++
}
const manifest = JSON.parse(readFileSync(resolve(here, '..', 'orca-plugin.json'), 'utf8'))
const plate = resolve(here, '..', 'editor', 'templates', 'plate.3dparam')
const b = await launch({ width: 1400, height: 800 })
const st = (expr) => b.ev(`(() => { const s = window.__h.state; return ${expr} })()`)
const focusId = () => b.ev(`document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : null`)
const press = async (key, mods = 0) => { await b.key(key, mods); await sleep(60) }
const load = async (w, extra = '') => {
  await b.resize(w, w >= 900 ? 800 : 760)
  await b.open(`/h/index.html?file=${encodeURIComponent(plate)}&lang=de${extra}`)
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'build')
  await sleep(400)
}
const geo = () => b.ev(`(() => {
  const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const x = e.getBoundingClientRect(); return { l: Math.round(x.left), r: Math.round(x.right), t: Math.round(x.top), b: Math.round(x.bottom), w: Math.round(x.width), shown: !e.closest('[hidden]') && x.width > 0 && getComputedStyle(e).display !== 'none' } }
  const sc = getComputedStyle(document.getElementById('stage'))
  return { layout: document.body.dataset.layout, three: document.body.classList.contains('three'), card: document.body.classList.contains('stage-card'), col: r('#col-l'), stage: r('#stage'), side: r('#side'), tabs: r('#tabs'), pane: r('#pane'), bar: r('#bar'), status: r('#status'),
    style: { border: sc.borderTopWidth, radius: sc.borderTopLeftRadius, margin: sc.marginLeft }, scroll: document.documentElement.scrollWidth - innerWidth,
    cards: [...document.querySelectorAll('section.card[id^="card-"]')].filter((c) => !c.hidden).map((c) => ({ id: c.id, parent: c.parentElement.id, name: c.getAttribute('aria-labelledby') && document.getElementById(c.getAttribute('aria-labelledby')).textContent })) }
})()`)
try {
  // ===== three columns from 1200 px =====
  await load(1400)
  let g = await geo()
  check(g.layout === 'three' && g.three && g.card, `1400 px: three columns, the view is a card (layout ${g.layout})`)
  check(g.col.shown && g.col.w === 292 && g.side.shown && g.tabs && !g.tabs.shown && !g.pane.shown, `the left column is 292 px, the tab row and the single pane are gone (col ${g.col.w}, tabs shown ${g.tabs.shown})`)
  check(g.style.border === '1px' && g.style.radius === '12px' && g.style.margin === '8px', `the view is a card: border ${g.style.border}, rounding ${g.style.radius}, gap ${g.style.margin}`)
  check(g.col.r <= g.stage.l && g.stage.r <= g.side.l && g.stage.t - g.bar.b === 8 && g.status.t - g.stage.b === 8 && g.scroll <= 0, `column, view, column stand side by side with 8 px above and below (${g.stage.t - g.bar.b}/${g.status.t - g.stage.b}), no sideways scrolling`)
  const ids = g.cards.map((c) => `${c.parent}:${c.id}`).join(' ')
  check(ids === 'col-l:card-params side:card-features side:card-check side:card-recipe', `the Parameters card on the left, Steps, Check and Recipe on the right, Measure not yet (${ids})`)
  check(g.cards.every((c) => c.name), `each card is named by its title (${g.cards.map((c) => c.name).join(', ')})`)
  check(await b.ev(`document.querySelectorAll('#card-params input[data-name]').length === 7 && document.querySelectorAll('#card-check table.kv').length === 1 && !!document.querySelector('#card-recipe textarea#code') && document.querySelectorAll('#card-features .fr').length === 3`), 'every card holds its content at once: 7 parameters, the check table, the recipe text, 3 steps')
  check(await b.ev(`document.querySelectorAll('#code').length === 1 && document.querySelectorAll('#pane > *').length === 0`), 'nothing doubled (one recipe text), the single pane is empty')
  // typing in a parameter: the shape follows, the field keeps the focus and what is typed
  await b.ev(`(() => { const i = document.querySelector('#card-params input[data-name="length"]'); i.focus(); i.value = '90'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await b.waitFor(`window.__h.state.build && window.__h.state.build.analysis.size_mm[0] === 90`, 20000, 'rebuild with 90')
  check((await b.ev(`document.activeElement && document.activeElement.dataset.name`)) === 'length', 'after the rebuild the focus is still in the parameter field')
  check(await b.ev(`/90 × 50 × 6 mm/.test(document.querySelector('#card-check').textContent) && /90 × 50 × 6 mm/.test(document.getElementById('chips').textContent)`), 'the Check card and the chips show the new size at once')
  check(await b.ev(`/Dreiecke/.test(document.getElementById('status-slot').textContent) && document.getElementById('status-version').textContent === 'v${manifest.version}'`), `the status bar names the triangles and carries the version v${manifest.version} (the manifest's)`)
  // the field of a form wears the page's face (13 px of the system font), not the browser's own
  const font = await b.ev(`(() => { const f = (e) => { const c = getComputedStyle(e); return c.fontFamily + '|' + c.fontSize }; return { body: f(document.body), param: f(document.querySelector('#card-params input[data-name]')), code: getComputedStyle(document.getElementById('code')).fontSize } })()`)
  check(font.param === font.body && font.body.endsWith('|13px'), `a parameter field has the page's font and 13 px (${font.param} / ${font.body})`)
  // the Tab walks the regions in the order of the page: bar, left column, view, right column, status bar
  await b.ev(`document.getElementById('b-new').focus()`)
  const regions = []
  for (let i = 0; i < 80; i++) {
    await press('Tab')
    const r = await b.ev(`(() => { const a = document.activeElement; const r = a && (a.closest('#bar') ? 'bar' : a.closest('#col-l') ? 'col-l' : a.closest('#stage') ? 'stage' : a.closest('#side') ? 'side' : a.closest('#status') ? 'status' : a.tagName); return r })()`)
    if (regions[regions.length - 1] !== r) regions.push(r)
    if (r === 'status') break
  }
  check(regions.join(' > ') === 'bar > col-l > stage > side > status', `the Tab walks bar, left column, view, right column, status bar in that order (${regions.join(' > ')})`)
  await b.ev(`document.activeElement.blur()`)
  // a step chosen: the parameters it uses are marked (the same as with tabs)
  await b.ev(`document.querySelector('#card-features .fr[data-i="1"]').click()`)
  await sleep(300)
  check(await b.ev(`document.querySelectorAll('#card-params tr.hl').length > 0 && document.querySelector('#card-features .fr[aria-selected="true"]') !== null`), 'a chosen step marks its parameters in the other card')
  // the recipe card: the text is the recipe; a change of the text becomes the recipe (and the same textarea stays: it is not rebuilt by choosing a step)
  const taBefore = await b.ev(`(() => { window.__ta = document.getElementById('code'); return true })()`)
  await b.ev(`(() => { const t = document.getElementById('code'); t.focus(); const o = JSON.parse(t.value); o.name = 'Gewand test'; t.value = JSON.stringify(o, null, 2); t.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await sleep(400)
  check((await st("s.recipe && s.recipe.name === 'Gewand test'")) && (await st('!s.parseError')), 'the recipe text card edits the recipe (the name typed into the text is the recipe\'s name)')
  await b.ev(`document.querySelector('#card-features .fr[data-i="2"]').click()`)
  await sleep(300)
  check(await b.ev(`document.getElementById('code') === window.__ta`), 'choosing a step does not rebuild the recipe text (same element, the cursor stays)')
  if (shots) await b.shot(join(shots, 'gewand-1400.png'))

  // ===== the Measure card comes with the mode, first in the right column and in sight =====
  await b.click('#b-measure')
  await sleep(300)
  g = await geo()
  check(g.cards.some((c) => c.id === 'card-measure' && c.parent === 'side') && g.cards.filter((c) => c.parent === 'side')[0].id === 'card-measure', 'measuring on: the Measure card appears first in the right column')
  check((await b.ev(`document.getElementById('b-measure').getAttribute('aria-pressed')`)) === 'true', 'the Measure button says it is pressed')
  await b.ev(`window.__h.view.frame('top')`)
  await sleep(250)
  const bounds = await b.ev('window.__h.view.info().bounds')
  const [x0, y0, , x1, , z1] = [bounds.min[0], bounds.min[1], bounds.min[2], bounds.max[0], bounds.max[1], bounds.max[2]]
  for (const [x, y] of [[x0 + 10, y0 + 10], [x1 - 10, y0 + 10]]) {
    const [px, py] = await b.ev(`window.__h.view.project(${x}, ${y}, ${z1})`)
    await b.clickAt(px, py)
    await sleep(150)
  }
  check((await b.ev(`window.__h.measuring.measure.store.list().length`)) === 1 && (await b.ev(`document.querySelectorAll('#card-measure #measure-list .mrow').length`)) === 1, 'two clicks make one measurement; its row is in the Measure card')
  check(await b.ev(`(() => { const r = document.getElementById('card-measure').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 150 })()`), 'the Measure card with its entry is in sight, not below the fold')
  await b.click('#b-measure')
  await sleep(300)
  g = await geo()
  check(g.cards.some((c) => c.id === 'card-measure') && (await b.ev(`document.getElementById('b-measure').getAttribute('aria-pressed')`)) === 'false', 'measuring off with an entry in the list: the card stays, the button is not pressed')

  // ===== the sidebar button in the status bar closes both columns =====
  await b.click('#b-panel')
  await sleep(300)
  g = await geo()
  check(!g.col.shown && !g.side.shown && g.stage.l === 8 && g.stage.r === 1400 - 8, `the sidebar button closes both columns, the view keeps its card (from ${g.stage.l} to ${g.stage.r})`)
  await b.click('#b-panel')
  await sleep(300)
  g = await geo()
  check(g.col.shown && g.side.shown, 'and opens them again')
  check((await b.ev(`document.getElementById('b-panel').getAttribute('aria-pressed')`)) === 'true', 'the sidebar button is pressed again')
  // the key P with the focus in the sidebar: the sidebar goes, the focus goes to its button (not to the page)
  await b.ev(`document.querySelector('#card-features .fr').focus()`)
  await press('p')
  await sleep(250)
  check((await focusId()) === 'b-panel' && !(await geo()).side.shown, 'P with the focus in a card closes the sidebar and the focus is on its button')
  await press('p')
  await sleep(250)

  // ===== across the limit: 1200 -> 1199 -> 1200; the tabs come back, nothing is lost or doubled =====
  await b.ev(`document.querySelector('#card-params input[data-name="length"]').focus()`)
  for (const w of [1199, 1200, 1100, 1400]) {
    await b.resize(w, 800)
    await sleep(500)
    g = await geo()
    const tag = `${w} px`
    if (w < 1200) {
      check(g.layout === 'wide' && !g.three && g.tabs.shown && g.pane.shown && !g.col.shown && g.cards.length === 0, `${tag}: one column with tabs again, no cards (layout ${g.layout})`)
      check(g.style.border === '1px' && g.stage.l === 8, `${tag}: the view is still a card (from 700 px)`)
    } else check(g.three && g.col.shown && g.cards.length >= 4, `${tag}: three columns, ${g.cards.length} cards`)
    check(await b.ev(`document.querySelectorAll('input[data-name="length"]').length === 1 && document.querySelectorAll('#code').length <= 1 && document.querySelectorAll('[data-card]').length === document.querySelectorAll('section.card[id^="card-"]').length`), `${tag}: the parameter field exists once, the recipe text at most once`)
    if (w === 1199 || w === 1100) check((await b.ev(`document.activeElement && document.activeElement.dataset.name`)) === 'length', `${tag}: the focus went with the parameter field`)
    check((await st('s.recipe.params.length.value ?? s.recipe.params.length')) !== undefined && (await st('s.build.analysis.size_mm[0] === 90')), `${tag}: what was typed (length 90) is still there`)
  }
  // tabs: the keys of a tab list still work below 1200 px
  await b.resize(1100, 800)
  await sleep(500)
  await b.ev(`document.getElementById('tab-params').focus()`)
  await press('ArrowRight')
  check((await b.ev(`document.querySelector('#tabs [aria-selected="true"]').id`)) === 'tab-features' && (await focusId()) === 'tab-features', 'under 1200 px the arrow keys still move along the tabs')

  // ===== the frame: bar with symbols, words give way, names stay =====
  await load(1400)
  const names = await b.ev(`[...document.querySelectorAll('#bar button')].map((x) => ({ id: x.id, name: x.getAttribute('aria-label') || x.textContent.trim(), svg: !!x.querySelector('svg.i'), word: !!x.querySelector('.lbl') && x.querySelector('.lbl').offsetParent !== null }))`)
  check(names.every((n) => n.svg && n.name), `every button of the bar has a symbol and a name (${names.map((n) => n.id).join(' ')})`)
  const wantNames = { 'b-new': 'Neu', 'b-undo': 'Rückgängig', 'b-redo': 'Wiederholen', 'b-view': 'Ansicht', 'b-look': 'Darstellung', 'b-measure': 'Messen', 'b-export': 'Exportieren…', 'b-more': 'Mehr' }
  check(Object.entries(wantNames).every(([id, nm]) => names.find((n) => n.id === id)?.name === nm), 'the names are the words (as before, only "Mehr" without the dots)', JSON.stringify(names.map((n) => [n.id, n.name])))
  check(names.filter((n) => !['b-undo', 'b-redo', 'b-surface'].includes(n.id)).every((n) => n.word), 'at 1400 px the words stand next to the symbols')
  const lv = {}
  for (const w of [900, 600, 420, 320]) {
    await b.resize(w, 760)
    await sleep(400)
    lv[w] = await b.ev(`(() => { const bar = document.getElementById('bar'); return { lv: Number(bar.dataset.lv), over: bar.scrollWidth - bar.clientWidth, words: [...bar.querySelectorAll('.lbl')].filter((l) => l.offsetParent !== null).length, unnamed: [...bar.querySelectorAll('button')].filter((x) => !(x.getAttribute('aria-label') || x.textContent.trim())).length, page: document.documentElement.scrollWidth - innerWidth } })()`)
    check(lv[w].over <= 1 && lv[w].unnamed === 0 && lv[w].page <= 0, `${w} px: the bar fits (${lv[w].over}), every button is named, the page does not scroll (${lv[w].page}), words left ${lv[w].words}`)
  }
  check(lv[900].words >= lv[600].words && lv[600].words >= lv[420].words && lv[420].words >= lv[320].words, `the words go one after the other as the window narrows (${JSON.stringify(Object.fromEntries(Object.entries(lv).map(([k, v]) => [k, v.words])))})`)

  // ===== the empty view: the start page carries the plugin mark, nothing else does =====
  await b.resize(1400, 800)
  await b.open(`/h/index.html?lang=de`)
  await b.waitFor(`document.getElementById('start') && !document.getElementById('start').hidden`, 20000, 'start')
  await sleep(300)
  g = await geo()
  check(await b.ev(`document.querySelectorAll('.brand-mark').length === 1 && document.getElementById('start').contains(document.querySelector('.brand-mark')) && document.querySelector('.brand-mark').naturalWidth === 256`), 'empty view: one plugin mark, inside the start page, loaded from the catalog image')
  check(!g.col.shown && !g.side.shown, 'empty view: no columns (the start page has the width)')
  check(await b.ev(`document.getElementById('status-version').textContent === 'v${manifest.version}'`), 'empty view: the status bar carries the version too')
  check(await b.ev(`getComputedStyle(document.getElementById('b-panel')).display === 'none'`), 'empty view (three columns): there is no sidebar to switch, the button is not shown')
  check(await b.ev(`[...document.querySelectorAll('#bar button.primary, #bar button[style]')].length === 0 && [...document.querySelectorAll('button')].every((x) => getComputedStyle(x).backgroundColor !== 'rgb(5, 150, 105)')`), 'the plugin green is no button colour')
  const N = manifest.contributes.newFiles.length
  check(await b.ev(`document.querySelectorAll('.cards .card').length === ${N}`), `${N} templates to start from`)
  if (shots) await b.shot(join(shots, 'gewand-leer.png'))
  await load(1400)
  check(await b.ev(`document.querySelectorAll('.brand-mark').length === 0`), 'with a recipe the mark is gone')

  // ===== states: an error in the recipe shows in the banner and the card, the shape stays =====
  await b.ev(`(() => { const t = document.getElementById('code'); t.focus(); t.value = '{ nope'; t.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await sleep(500)
  check(await st('!!s.parseError') && (await b.ev(`document.getElementById('code-err').textContent.length > 0 && document.getElementById('code').getAttribute('aria-invalid') === 'true'`)), 'a broken recipe: the problem is told under the text, the field is marked invalid')
  const gErr = await geo()
  check(gErr.three && gErr.col.shown && gErr.cards.some((c) => c.id === 'card-recipe'), 'the cards stay for the repair (the Recipe card is there)')

  // ===== dark =====
  await load(1400, '&theme=dark')
  g = await geo()
  check(g.three && g.style.border === '1px', 'dark: the same layout')
  check(await b.ev(`(() => { const c = getComputedStyle(document.body); const r = c.backgroundColor.match(/\\d+/g).map(Number); return document.documentElement.classList.contains('dark') && r[0] < 60 })()`), 'dark: the page is dark (the class on <html>)')
  if (shots) await b.shot(join(shots, 'gewand-1400-dark.png'))
  const errs = b.logs().filter((l) => /^EXCEPTION|csp-violation|3d-modeler-state/.test(l))
  check(errs.length === 0, 'no exception, no CSP violation, no error line in the whole run', errs.join(' | '))
} catch (e) {
  console.log('FAIL exception', e && e.message)
  failures++
} finally {
  await b.close()
}
console.log(failures ? `${failures} check(s) failed` : 'all gewand checks passed')
process.exit(failures ? 1 : 0)
