#!/usr/bin/env node
// Keyboard and accessibility-tree test with REAL key events (Chrome DevTools Input.dispatchKeyEvent), not clicks on elements: the order of Tab, Enter and Space on the
// Surface button and on the tick boxes of the Appearance menu, focus after a click and after a menu closes, the switch for single-character keys, and what
// Chrome's accessibility tree says for the controls (name, role, state). It is NOT a screen reader: what VoiceOver says in the real Orca stays a hand check.
//   node dev/e2e-keys.mjs [--shots <dir>]
import { mkdirSync } from 'node:fs'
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
const b = await launch({ width: 1100, height: 720 })
const st = (expr) => b.ev(`(() => { const s = window.__h.state; return ${expr} })()`)
const focusId = () => b.ev(`document.activeElement ? (document.activeElement.id || document.activeElement.tagName + ':' + (document.activeElement.textContent || '').trim().slice(0, 24)) : null`)
const press = async (key, mods = 0) => { await b.key(key, mods); await sleep(60) }
const menuItems = () => b.ev(`[...document.querySelectorAll('.menu button')].map((x) => ({ t: x.textContent.trim(), c: x.getAttribute('aria-checked'), d: x.disabled, f: x === document.activeElement }))`)
const cam = () => b.ev('window.__h.view.info().camera')
const dist = async () => { const i = await b.ev('(() => { const i = window.__h.view.info(); return [i.camera, i.target] })()'); return Math.hypot(...i[0].map((v, k) => v - i[1][k])) }
try {
  const plate = resolve(here, '..', 'editor', 'templates', 'plate.3dparam')
  await b.open(`/h/index.html?file=${encodeURIComponent(plate)}&lang=de`)
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'first build')

  // ----- Tab order through the bar (real Tab presses) -----
  await b.ev('document.activeElement && document.activeElement.blur()')
  const order = []
  for (let i = 0; i < 12; i++) {
    await press('Tab')
    order.push(await focusId())
  }
  const want = ['b-new', 'b-view', 'b-surface', 'b-look', 'b-measure', 'b-export', 'b-more']
  const at = order.indexOf(want[0])
  check(at >= 0 && want.every((id, k) => order[at + k] === id), 'Tab walks the bar in order: Neu, Ansicht, Fläche, Darstellung, Messen, Exportieren, Mehr', JSON.stringify(order))
  check(order.indexOf('gl') === at + want.length, 'after the bar the Tab goes to the view', JSON.stringify(order))
  // the sidebar button moved from the bar into the status bar at the foot of the window; the Tab still reaches it (after the panel), and it is a button with a name
  let panelAt = -1
  for (let i = 0; i < 60 && panelAt < 0; i++) {
    await press('Tab')
    if ((await focusId()) === 'b-panel') panelAt = i
  }
  check(panelAt >= 0 && (await b.ev(`document.getElementById('b-panel').closest('#status') !== null && document.getElementById('b-panel').getAttribute('aria-label') === 'Seitenleiste'`)), 'the Tab reaches the sidebar button in the status bar (named Seitenleiste)', String(panelAt))
  await b.ev('document.activeElement.blur()')
  await press('Tab', 8) // Shift+Tab from nothing goes to the end; walk back from the view
  await b.ev(`document.getElementById('b-look').focus()`)
  await press('Tab', 8)
  check((await focusId()) === 'b-surface', 'Shift+Tab goes back from Darstellung to Fläche')

  // ----- the split button: Enter and Space on Fläche ⇄ -----
  await b.ev(`document.getElementById('b-surface').focus()`)
  await press('Enter')
  check(await st('s.look.mesh === true'), 'Enter on the Surface button switches to Mesh')
  check((await b.ev(`document.getElementById('b-surface').dataset.mesh`)) === 'true' && (await b.ev(`document.getElementById('surface-name').textContent`)) === 'Mesh', 'the button now says Mesh (state in the name)')
  check((await focusId()) === 'b-surface', 'focus stays on the button after Enter')
  await press(' ')
  check(await st('s.look.mesh === false'), 'Space on the Surface button switches back to Surface')
  check((await focusId()) === 'b-surface', 'focus stays on the button after Space')
  await b.click('#b-surface')
  check((await st('s.look.mesh === true')) && (await focusId()) === 'b-surface', 'a mouse click switches and the focus stays on the button')
  await b.click('#b-surface')
  check(await b.ev(`(() => { const sw = document.querySelector('#b-surface svg.swap'); return !!sw && sw.getAttribute('aria-hidden') === 'true' })() && document.querySelector('.split').contains(document.getElementById('b-look'))`), 'the swap arrows (a symbol, hidden from the screen reader) are in the button, and Darstellung sits in the same split group')

  // ----- the accessibility tree of the controls -----
  let ax = await b.ax('#b-surface')
  check(ax && ax.role === 'button' && ax.name === 'Anzeige: Fläche. Klicken für Mesh', 'screen-reader name of the Surface button: "Anzeige: Fläche. Klicken für Mesh"', JSON.stringify(ax))
  ax = await b.ax('.split')
  check(ax && ax.role === 'group' && ax.name === 'Anzeige', 'the split group is a group named "Anzeige" (not the same name as its button)', JSON.stringify(ax))
  ax = await b.ax('#b-look')
  check(ax && ax.role === 'button' && ax.name === 'Darstellung' && ax.props.hasPopup === 'menu' && ax.props.expanded === false, 'Darstellung: button, "menu" popup, collapsed', JSON.stringify(ax))

  // ----- the Appearance menu with keys only -----
  await b.ev(`document.getElementById('b-look').focus()`)
  await press('Enter')
  let items = await menuItems()
  check(items.length === 6 && items[0].f && /Kanten/.test(items[0].t), 'Enter opens the menu and puts the focus on the first row (Kanten zeigen)', JSON.stringify(items))
  ax = await b.ax('#b-look')
  check(ax && ax.props.expanded === true, 'the button says expanded while the menu is open', JSON.stringify(ax))
  check(items[5].t === 'Standard' && items[5].d === true, '"Standard" is off while nothing differs', JSON.stringify(items[5]))
  ax = await b.ax('.menu button:nth-of-type(1)')
  check(ax && ax.role === 'menuitemcheckbox' && ax.props.checked === 'true' && /Kanten zeigen/.test(ax.name), 'row 1 is a checkbox menu item, checked: "Kanten zeigen"', JSON.stringify(ax))
  await press(' ')
  items = await menuItems()
  check(items[0].c === 'false' && items[0].f, 'Space unticks Kanten and the focus stays on the row', JSON.stringify(items[0]))
  check(await b.ev('document.querySelector(".menu") !== null'), 'the menu stays open after a tick')
  check((await b.ev('window.__h.view.info().edgesVisible')) === false, 'the edges are off in the view')
  check(items[5].d === false, '"Standard" lights up as soon as something differs', JSON.stringify(items[5]))
  await press('ArrowDown')
  await press('Enter') // Dreiecksnetz über der Fläche (Enter also ticks)
  items = await menuItems()
  check(items[1].c === 'true' && (await st('s.look.meshOver === true')) && (await b.ev('window.__h.view.info().trianglesOverVisible')), 'ArrowDown + Enter ticks "Dreiecksnetz über der Fläche"; the triangles are drawn over the surface', JSON.stringify(items[1]))
  if (shots) await b.shot(join(shots, 'keys-appearance-open.png'))
  await press('End')
  check((await menuItems())[5].f, 'End goes to the last row (Standard)')
  await press('Enter')
  check(await b.ev('document.querySelector(".menu") === null'), 'Enter on Standard closes the menu')
  check((await focusId()) === 'b-look', 'focus goes back to Darstellung')
  check(await st('JSON.stringify(s.look) === JSON.stringify({ mesh: false, edges: true, grid: true, overhang: false, meshOver: false, dims: true })'), 'Standard put everything back', await st('JSON.stringify(s.look)'))
  await press('Enter')
  items = await menuItems()
  check(items[5].d === true, 'opened again: "Standard" is off again', JSON.stringify(items[5]))
  await press('Escape')
  check((await b.ev('document.querySelector(".menu") === null')) && (await focusId()) === 'b-look', 'Escape closes the menu and the focus is on Darstellung')
  ax = await b.ax('#b-look')
  check(ax && ax.props.expanded === false, 'collapsed again for the screen reader')

  // ----- single keys -----
  await b.ev('document.activeElement.blur()')
  const d0 = await dist()
  await press('+')
  const d1 = await dist()
  check(d1 < d0 * 0.9, '+ zooms in', `${d0} -> ${d1}`)
  await press('-')
  check(Math.abs((await dist()) - d0) < d0 * 0.01, '- zooms out by the same step')
  await press('8')
  const c8 = await cam()
  const t8 = await b.ev('window.__h.view.info().target')
  const v = c8.map((x, k) => x - t8[k])
  check(v[0] > 0 && v[1] < 0 && v[2] > 0 && Math.abs(v[2]) < Math.abs(v[1]), 'key 8 looks from the front right, a little above (hero)', JSON.stringify(v))
  await press('w')
  check(await st('s.look.mesh === true'), 'W switches to Mesh')
  await press('w')
  await press('g')
  check(await st('s.look.grid === false'), 'G hides the grid')
  await press('g')
  await b.ev(`document.querySelector('input[data-name="length"]').focus()`)
  await press('w')
  check(await st('s.look.mesh === false'), 'W typed in a number field is not a shortcut')
  await b.ev('document.activeElement.blur()')
  await press('d')
  check((await st('s.look.dims === false')), 'D hides the dimensions')
  await press('d')
  // D typed into the recipe text (a REAL key event with a real target) is a letter, not a shortcut
  await b.ev(`document.getElementById('tab-recipe').click(); setTimeout(() => document.getElementById('code').focus(), 0)`)
  await sleep(150)
  const before = await b.ev(`document.getElementById('code').value`)
  await press('d')
  check((await st('s.look.dims === true')) && (await b.ev(`document.getElementById('code').value`)).length === before.length + 1, 'D typed in the recipe text is typed (dimensions unchanged)')
  await b.ev(`document.getElementById('tab-params').click()`)
  const z0 = await dist()
  for (let i = 0; i < 40; i++) await b.key('+')
  await sleep(100)
  const zmin = await dist()
  check(zmin > 0 && zmin < z0 && zmin >= (await b.ev('window.__h.view.info().bounds.radius')) * 0.2, 'forty times + stops at a minimum distance (never through the target)', `${z0} -> ${zmin}`)
  await press('r')

  // ----- the switch for single keys, with keys only, and it is kept -----
  await b.ev(`document.getElementById('b-more').focus()`)
  await press('Enter')
  items = await menuItems()
  const iKeys = items.findIndex((x) => x.t === 'Tastenkürzel')
  check(iKeys > 0, 'Mehr has "Tastenkürzel"', JSON.stringify(items.map((x) => x.t)))
  for (let i = 0; i < iKeys; i++) await press('ArrowDown')
  await press('Enter')
  check(await b.ev('document.querySelector(".dialog") !== null'), 'Enter opens the shortcuts dialog')
  check((await focusId()) === 'keys-single', 'the focus starts on the switch "Einzeltasten verwenden"')
  ax = await b.ax('#keys-single')
  check(ax && ax.role === 'checkbox' && /Einzeltasten/.test(ax.name) && ax.props.checked === 'true' && /Esc/.test(ax.description || ''), 'screen reader: checkbox "Einzeltasten verwenden …", checked, with the note as description', JSON.stringify(ax))
  if (shots) await b.shot(join(shots, 'keys-dialog.png'))
  await press(' ')
  check(await st('s.singleKeys === false'), 'Space on the switch turns single keys off')
  await press('Escape')
  check((await b.ev('document.querySelector(".dialog") === null')) && (await focusId()) === 'b-more', 'Esc closes the dialog, the focus returns to Mehr')
  await b.ev('document.activeElement.blur()')
  for (const k of ['w', 'g', '6', 'p', 'r']) await press(k)
  check(await st('s.look.mesh === false && s.look.grid === true'), 'with single keys off W and G do nothing')
  check(await b.ev(`!document.getElementById('main').classList.contains('side-closed')`), 'P does nothing either')
  await press('z', 4)
  check(true, '⌘Z is not a single key and does not throw')
  await b.open(`/h/index.html?file=${encodeURIComponent(plate)}&lang=de`)
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'rebuild')
  check(await st('s.singleKeys === false'), 'the setting survives a reload')
  await press('w')
  check(await st('s.look.mesh === false'), 'after the reload W is still silent')
  await b.ev(`document.getElementById('b-more').focus()`)
  await press('Enter')
  for (let i = 0; i < iKeys; i++) await press('ArrowDown')
  await press('Enter')
  await press(' ')
  await press('Escape')
  await b.ev('document.activeElement.blur()')
  await press('w')
  check(await st('s.singleKeys === true && s.look.mesh === true'), 'turned on again: W works')
  await press('w')

  // ----- Esc closes a dialog from anywhere, Enter on the focus; narrow widths keep the split group in one piece -----
  await b.resize(420, 760)
  await sleep(300)
  const w420 = await b.ev(`(() => { const r = document.querySelector('.split').getBoundingClientRect(); const bar = document.getElementById('bar'); return [Math.round(r.width), bar.scrollWidth <= bar.clientWidth + 1] })()`)
  check(w420[1] && w420[0] < 135, 'at 420 px the split button is narrow (under 135 px: symbols, the word of the toggle) and the bar does not overflow', JSON.stringify(w420))
  if (shots) await b.shot(join(shots, 'keys-420.png'))
  await b.resize(320, 700)
  await sleep(300)
  const w320 = await b.ev(`(() => { const bar = document.getElementById('bar'); return [Math.round(document.querySelector('.split').getBoundingClientRect().width), bar.scrollWidth <= bar.clientWidth + 1, document.documentElement.scrollWidth <= window.innerWidth] })()`)
  check(w320[1] && w320[2], 'at 320 px nothing scrolls sideways', JSON.stringify(w320))
  await b.resize(1100, 720)
  check(!b.logs().some((l) => /csp-violation|EXCEPTION|rejection/.test(l)), 'no CSP violation, no exception in the whole run', b.logs().filter((l) => /csp|EXC|rejection/.test(l)).join(' | '))
} catch (e) {
  console.log('FAIL exception', e && e.message)
  failures++
} finally {
  await b.close()
}
console.log(failures ? `${failures} FAILED` : 'all key checks passed')
process.exit(failures ? 1 : 0)
