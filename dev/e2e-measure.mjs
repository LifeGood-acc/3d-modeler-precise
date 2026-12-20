#!/usr/bin/env node
// Measuring and choosing parts with REAL mouse clicks in headless Chrome. The numbers are compared with the known size of the plate template (80 x 50 x 6 mm, four holes
// of 5 mm, 8 mm from the edge): a distance between two chosen points, a straight edge end to end, the diameter of a hole from three rim points, an angle; then the
// list tab, dragging nothing, Esc, a changed recipe drops the old measurements, and in the enclosure template a click chooses a part (blue cover, card, F fits it).
//   node dev/e2e-measure.mjs [--shots <dir>]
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
const b = await launch({ width: 1100, height: 720 })
const tpl = (n) => resolve(here, '..', 'editor', 'templates', n + '.3dparam')
const open = async (n, lang = 'de') => {
  await b.open(`/h/index.html?file=${encodeURIComponent(tpl(n))}&lang=${lang}`)
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'first build')
}
const proj = (x, y, z) => b.ev(`window.__h.view.project(${x}, ${y}, ${z})`)
const clickWorld = async (x, y, z) => {
  const [px, py] = await proj(x, y, z)
  await b.clickAt(px, py)
  await sleep(120)
}
const list = () => b.ev(`window.__h.measuring.measure.store.list().map((m) => ({ kind: m.kind, c: window.__h.measuring.measure.compute(m) }))`)
const circlePoint = (x, radius, angle, z) => {
  const a = angle * Math.PI / 180
  return [x + radius * Math.cos(a), radius * Math.sin(a), z]
}
const rimTargetShown = () => b.ev(`document.getElementById('measure-rim-target')?.hidden === false`)
const pickCirclePoint = async (point, input = 'hover', hold = 0) => {
  const [x, y] = await proj(...point)
  if (input === 'hover') {
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 })
    await sleep(50)
  }
  const preview = await rimTargetShown()
  if (input === 'touch') {
    await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } else {
    await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
    if (hold) await sleep(hold)
    await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
  }
  await sleep(120)
  return preview
}
const circleResult = () => b.ev(`(() => {
  const { measure } = window.__h.measuring
  const current = measure.store.get(measure.store.selected())
  const out = document.getElementById('measure-out')
  return { id: current?.id, count: measure.store.count(), value: current && measure.compute(current).value,
    summary: out.firstElementChild?.textContent, approximate: current && measure.summary(current)[0],
    recipe: document.getElementById('measure-recipe-rim')?.textContent ?? null,
    target: document.getElementById('measure-rim-target')?.hidden === false }
})()`)
try {
  for (const [lang, label, start, stop] of [
    ['en', 'Hole center from edge', 'Start measuring', 'Stop measuring'],
    ['de', 'Lochmitte vom Rand', 'Messen starten', 'Messen beenden']
  ]) {
    await open('plate', lang)
    await b.click('#tab-params')
    const edge = await b.ev(`({
      row: document.querySelector('input[data-name="edge"]').closest('tr').querySelector('.l').textContent,
      selected: window.__h.state.selected
    })`)
    check(edge.selected === -1 && edge.row.startsWith(label), `(${lang}) the parameter labels the hole center before feature selection`, JSON.stringify(edge))
    await b.click('#tab-measure')
    const action = () => b.ev(`document.getElementById('b-ms-start').textContent`)
    check(await action() === start, `(${lang}) empty measurement list offers Start when measuring is off`)
    await b.click('#b-ms-start')
    check(await action() === stop && await b.ev('window.__h.measuring.isOn()'), `(${lang}) the same action offers Stop while measuring`)
    await b.click('#b-ms-start')
    check(await action() === start && await b.ev(`!window.__h.measuring.isOn() && document.activeElement.id === 'b-measure'`),
      `(${lang}) stopping from the list restores Start and returns focus to the toolbar`)
  }
  await b.click('#tab-params')
  await b.ev(`window.__h.view.frame('top')`)
  await sleep(200)
  const bounds = await b.ev('window.__h.view.info().bounds')
  const [x0, y0, z0] = bounds.min
  const [x1, y1, z1] = bounds.max
  check(Math.abs(x1 - x0 - 80) < 1e-6 && Math.abs(y1 - y0 - 50) < 1e-6 && Math.abs(z1 - z0 - 6) < 1e-6, 'the plate is 80 x 50 x 6 mm in the view', JSON.stringify(bounds))

  // ----- the button, the bar, the key -----
  check((await b.ev(`document.getElementById('b-measure').getAttribute('aria-pressed')`)) === 'false' && (await b.ev(`document.getElementById('measure-bar').hidden`)), 'Messen is off at the start')
  await b.ev(`document.getElementById('b-measure').focus()`)
  await b.key('Enter')
  await sleep(100)
  check((await b.ev(`document.getElementById('b-measure').getAttribute('aria-pressed')`)) === 'true' && !(await b.ev(`document.getElementById('measure-bar').hidden`)), 'Enter on Messen switches it on and shows the bar')
  check((await b.ev(`[...document.querySelectorAll('#measure-modes button')].map((x) => x.textContent).join('|')`)) === 'Abstand|Winkel|Kreis|Kante|Kette', 'the bar offers Abstand | Winkel | Kreis | Kante | Kette')
  let ax = await b.ax('#b-measure')
  check(ax && ax.role === 'button' && ax.name === 'Messen' && ax.props.pressed === 'true', 'screen reader: button "Messen", pressed', JSON.stringify(ax))
  ax = await b.ax('#measure-modes')
  check(ax && ax.role === 'radiogroup' && ax.name === 'Messen: Art wählen', 'the kinds are a radio group "Messen: Art wählen"', JSON.stringify(ax))
  check(/Zwei Punkte/.test(await b.ev(`document.getElementById('measure-out').textContent`)), 'the hint says what to click', await b.ev(`document.getElementById('measure-out').textContent`))
  await b.ev(`document.activeElement.blur()`)
  await b.key('m')
  check((await b.ev(`window.__h.measuring.isOn()`)) === false, 'key M switches it off again')
  await b.key('m')
  check(await b.ev(`window.__h.measuring.isOn()`), 'key M switches it on')

  // ----- distance: two points on the top face, 60 mm apart -----
  await clickWorld(x0 + 10, y0 + 10, z1)
  await clickWorld(x1 - 10, y0 + 10, z1)
  let l = await list()
  check(l.length === 1 && l[0].kind === 'distance' && Math.abs(l[0].c.value - 60) < 0.4, 'distance of two clicked points 60 mm apart: 60 mm (tolerance: one pixel is 0.2 mm)', JSON.stringify(l))
  check(Math.abs(Math.abs(l[0].c.delta[0]) - 60) < 0.4 && Math.abs(l[0].c.delta[1]) < 0.4 && Math.abs(l[0].c.delta[2]) < 0.05, 'along X, Y, Z: 60, 0, 0 (the points lie in the top face)', JSON.stringify(l[0].c.delta))
  if (shots) await b.shot(join(shots, 'measure-distance.png'))

  // ----- edge: the long front edge of the top face, end to end -----
  await b.ev(`window.__h.measuring.setMode('edge')`)
  await clickWorld(0, y0 + 0.6, z1)
  l = await list()
  check(l.length === 2 && l[1].kind === 'edge' && Math.abs(l[1].c.value - 80) < 0.01, 'edge: a straight edge of the plate is measured end to end: 80.00 mm', JSON.stringify(l[1]))
  await b.ev(`window.__h.measuring.setMode('edge')`)
  await clickWorld(x1 - 0.6, 0, z1)
  l = await list()
  check(l.length === 3 && Math.abs(l[2].c.value - 50) < 0.01, 'edge: the short edge, 50.00 mm', JSON.stringify(l[2]))

  // ----- angle: a right angle at a corner of the top face -----
  await b.ev(`window.__h.measuring.setMode('angle')`)
  await clickWorld(x0 + 10, y0 + 10, z1)
  await clickWorld(x1 - 10, y0 + 10, z1)
  await clickWorld(x1 - 10, y1 - 10, z1)
  l = await list()
  check(l.length === 4 && l[3].kind === 'angle' && Math.abs(l[3].c.value - 90) < 0.6, 'angle at the second of three corner points: 90 degrees', JSON.stringify(l[3]))

  // ----- the list in its own tab -----
  await b.click('#tab-measure')
  await sleep(150)
  check((await b.ev(`document.querySelectorAll('#measure-list .mrow').length`)) === 4, 'the Messen tab lists the four measurements')
  check(await b.ev(`/Abstand/.test(document.querySelector('#measure-list .mrow').textContent) && /60/.test(document.querySelector('#measure-list .mrow').textContent)`), 'the first row says Abstand and 60', await b.ev(`document.querySelector('#measure-list .mrow').textContent`))
  if (shots) await b.shot(join(shots, 'measure-tab.png'))
  await b.click('#tab-params')

  // ----- Esc: the unfinished point, then measuring -----
  await b.ev(`window.__h.measuring.setMode('distance')`)
  await clickWorld(x0 + 10, y0 + 10, z1)
  check((await b.ev(`window.__h.measuring.measure.draft() && window.__h.measuring.measure.draft().count`)) === 1, 'one click is an unfinished measurement')
  const draftFocus = await b.ev(`document.activeElement.id`)
  await b.key('Escape')
  check(await b.ev(`window.__h.measuring.measure.draft() === null && window.__h.measuring.isOn() && document.activeElement.id === ${JSON.stringify(draftFocus)}`),
    'Esc drops the canvas draft and keeps focus and measurement mode')
  await b.key('Escape')
  check((await b.ev(`document.activeElement.id`)) === 'b-measure', 'leaving measuring after a canvas click returns focus to the Messen button')
  check((await b.ev(`window.__h.measuring.isOn()`)) === false && (await b.ev(`document.getElementById('b-measure').getAttribute('aria-pressed')`)) === 'false', 'a second Esc leaves measuring')
  check((await list()).length === 4, 'the finished measurements stay')

  // ----- a changed shape drops the old measurements; a hole of 20 mm: the circle through three rim points -----
  await b.ev(`(() => { const set = (n, v) => { const i = document.querySelector('input[data-name="' + n + '"]'); i.focus(); i.value = String(v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })) }; set('hole_d', 20); set('edge', 15) })()`)
  await b.waitFor(`window.__h.state.build && window.__h.state.build.rev === window.__h.rev && window.__h.state.build.analysis.volume_mm3 < 22000`, 15000, 'rebuilt with the big holes')
  await sleep(300)
  check((await list()).length === 0 && /alten Messungen|old measurements/.test(await b.ev(`document.getElementById('toast').textContent`)), 'a changed shape drops the old measurements and says so', await b.ev(`document.getElementById('toast').textContent`))
  await b.ev(`document.activeElement.blur(); window.__h.measuring.setOn(true); window.__h.measuring.setMode('circle')`)
  const hx = x0 + 15
  const hy = y0 + 15
  const rim = 10.15
  for (const a of [0, 120, 240]) await clickWorld(hx + rim * Math.cos((a * Math.PI) / 180), hy + rim * Math.sin((a * Math.PI) / 180), z1)
  l = await list()
  check(l.length === 1 && l[0].kind === 'circle' && Math.abs(l[0].c.value - 20) < 0.6, 'circle through three points at the rim of a 20 mm hole: diameter 20 mm (within 0.6)', JSON.stringify(l))
  if (shots) await b.shot(join(shots, 'measure-circle.png'))
  await b.ev(`window.__h.measuring.setOn(false)`)

  // ----- parts: a click chooses one (enclosure: Tub and Lid) -----
  await open('enclosure')
  await b.ev(`window.__h.view.frame('top')`)
  await sleep(250)
  const P = await b.ev(`(() => { const p = window.__h.state.recipe.params; const v = (k) => (typeof p[k] === 'object' ? p[k].value : p[k]); return { L: v('L'), B: v('B'), wall: v('wall'), lid: v('lid'), H: v('H'), names: window.__h.state.build.analysis.perPart.map((x) => x.name) } })()`)
  check(P.names.length === 2 && P.names.includes('Tub') && P.names.includes('Lid'), 'the enclosure has two parts, Tub and Lid', JSON.stringify(P))
  const lidIx = P.names.indexOf('Lid')
  check((await b.ev('window.__h.view.info().selected')) === -1, 'nothing is chosen at the start')
  await b.click('#tab-check')
  await sleep(150)
  check((await b.ev(`document.querySelectorAll('#parts-block .part-row').length`)) === 2 && /Ein Teil im Bild anklicken/.test(await b.ev(`document.getElementById('part-hint').textContent`)), 'the Prüfen tab lists the two parts and says how to choose one')
  await clickWorld(P.L / 2 + 12, 0, P.lid)
  check((await b.ev('window.__h.view.info().selected')) === lidIx && (await b.ev('window.__h.view.info().selectionVisible')), 'a click on the lid chooses the part "Lid" (blue cover in the view)', JSON.stringify(await b.ev('window.__h.view.info().selected')))
  check(await b.ev(`document.getElementById('part-card') && /Lid/.test(document.getElementById('part-card').getAttribute('aria-label')) && document.querySelector('.part-row[aria-pressed=true]').dataset.part === '${lidIx}'`), 'the card of the part "Lid" is shown, its row is pressed')
  check(/Lid/.test(await b.ev(`document.getElementById('toast').textContent`)), 'the choice is announced (a status line)', await b.ev(`document.getElementById('toast').textContent`))
  if (shots) await b.shot(join(shots, 'part-selected.png'))
  await b.ev(`window.__h.view.frame('iso')`)
  await b.ev(`document.activeElement.blur()`)
  await b.key('f')
  await sleep(150)
  const tgt = await b.ev('window.__h.view.info().target')
  check(Math.abs(tgt[0] - (P.L / 2 + 12)) < 1 && Math.abs(tgt[1]) < 1, 'F fits the chosen part: the camera looks at the lid', JSON.stringify(tgt))
  await b.key('Escape')
  check((await b.ev('window.__h.view.info().selected')) === -1 && !(await b.ev('window.__h.view.info().selectionVisible')), 'Esc clears the choice')
  await b.ev(`window.__h.view.frame('top')`)
  await sleep(200)
  const tubIx = P.names.indexOf('Tub')
  await clickWorld(-(P.L / 2 + 12), 0, P.wall)
  check((await b.ev('window.__h.view.info().selected')) === tubIx, 'a click on the floor of the tub chooses "Tub"')
  await b.click('.part-row[data-part="' + lidIx + '"]')
  check((await b.ev('window.__h.view.info().selected')) === lidIx, 'a click on a row of the list chooses that part')
  await b.click('.part-row[data-part="' + lidIx + '"]')
  check((await b.ev('window.__h.view.info().selected')) === -1, 'the same row again clears it')
  // by keyboard: Enter on a row chooses the part and the focus stays on that row (the tab is redrawn)
  await b.ev(`document.getElementById('part-row-${lidIx}').focus()`)
  await b.key('Enter')
  await sleep(150)
  check((await b.ev('window.__h.view.info().selected')) === lidIx && (await b.ev('document.activeElement.id')) === 'part-row-' + lidIx, 'Enter on a row of the parts list chooses it and the focus stays on the row')
  await b.key('Enter')
  await sleep(150)
  check((await b.ev('window.__h.view.info().selected')) === -1 && (await b.ev('document.activeElement.id')) === 'part-row-' + lidIx, 'Enter again clears it, the focus stays')
  await b.ev(`window.__h.selectPart(${tubIx})`)
  await b.ev(`document.activeElement.blur()`)
  await b.key('m')
  await clickWorld(-(P.L / 2 + 12), 0, P.wall)
  check((await b.ev('window.__h.view.info().selected')) === tubIx && (await b.ev(`window.__h.measuring.measure.draft().count`)) === 1, 'while measuring a click sets a point and does not change the chosen part')
  // the chosen part does not end up in a picture
  await b.ev(`window.__h.selectPart(${lidIx})`)
  await b.ev(`window.__h.view.frame('top')`)
  await sleep(300)
  const [lx, ly] = await proj(P.L / 2 + 12, 0, P.lid)
  const px = await b.ev(`(async () => { const r = await window.__h.view.png({ size: 0, transparent: false }); const bmp = await createImageBitmap(new Blob([r.bytes], { type: 'image/png' })); const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d'); x.drawImage(bmp, 0, 0); const box = document.getElementById('gl').getBoundingClientRect(); return [...x.getImageData(Math.round((${lx} - box.left) * bmp.width / box.width), Math.round((${ly} - box.top) * bmp.height / box.height), 1, 1).data] })()`)
  check(px[2] - px[0] < 40, 'the chosen part is not blue in the picture (the cover is left out; a grey surface, not 37/99/235)', JSON.stringify(px))
  check((await b.ev('window.__h.view.info().selectionVisible')) === true, 'the choice is shown again after the picture')

  // Only an actual cap-to-wall rim in the final part can support a hole pair.
  const separate = JSON.parse(readFileSync(resolve(here, '..', 'examples', 'hole-spacing-separated.3dparam'), 'utf8'))
  const pattern = structuredClone(separate)
  pattern.features.pop()
  pattern.features[1].pattern = { kind: 'linear', n: [2, 1], d: ['spacing', 0] }
  const outside = structuredClone(separate)
  outside.features[2].at = [85, 0, 0]
  const sameRim = structuredClone(separate)
  sameRim.features[2].at = [-29.9999, 0, 0]
  sameRim.features[2].d = 19.99
  const fillHole = { type: 'box', name: 'Flush fill', size: [22, 22, 6], at: [30, 0, 0] }
  const filled = { ...separate, features: [...separate.features, fillHole] }
  const offsetPattern = structuredClone(pattern)
  offsetPattern.features[1].at = [-34, 0, 0]
  const fillPatternAt = (x) => ({ ...offsetPattern, features: [...offsetPattern.features, { ...fillHole, at: [x, 0, 0] }] })
  const offsetRims = [[-34, 0, 10], [26, 0, 10]]
  const plate = JSON.parse(readFileSync(tpl('plate'), 'utf8'))
  const edge = plate.params.edge.value
  const holeX = plate.params.length.value / 2 - edge
  const holeY = plate.params.width.value / 2 - edge
  const fourRings = [[-holeX, -holeY], [-holeX, holeY], [holeX, -holeY], [holeX, holeY]].map(([x, y]) => [x, y, plate.params.hole_d.value / 2])
  const leftRim = [-30, 0, 10]
  const rightRim = [30, 0, 10]
  const otherPart = structuredClone(separate)
  otherPart.features[2].part = 'Second part'
  otherPart.features.splice(2, 0, { type: 'box', part: 'Second part', size: [35, 35, 6], at: [30, 0, 0] })
  for (const [lang, tool, partner, center, gap, toolOnly, edgeText, recipeRim, pickRim] of [
    ['de', 'Lochwerkzeug im Rezept', 'Nächste Bohrung:', 'Mitte–Mitte 60 mm', 'Innenkanten laut Rezept 40 mm',
      'Werkzeugpositionen ohne bestätigten Lochrand:', 'Bestätigte Lochmitte', 'Passender Lochrand im Rezept: Ø 20 mm', 'Lochrand wählen'],
    ['en', 'Recipe hole tool', 'Nearest hole:', 'Center to center 60 mm', 'Recipe rim spacing 40 mm',
      'Tool positions without a confirmed rim:', 'Confirmed hole center', 'Matching hole rim in the recipe: Ø 20 mm', 'Pick hole rim']
  ]) {
    for (const engine of ['mesh', 'precise']) {
      await open('plate', lang)
      await b.click('#tab-features')
      await b.ev(`(() => {
        const view = window.__h.view
        const guide = view.setHoleGuide.bind(view)
        view.setHoleGuide = (lines, options) => {
          window.__guideLines = lines
          guide(lines, options)
        }
      })()`)
      for (const [name, fixture, paired, named, probes, retained, remaining] of [
        ['separate Ø20 holes', separate, true, true, [leftRim, rightRim], [true, true]],
        ['two-hole pattern', pattern, true, false, [leftRim, rightRim], [true, true]],
        ['hole tool outside the plate', outside, false, false, [leftRim, rightRim], [true, false]],
        ['flush filled hole', filled, false, false, [leftRim, rightRim], [true, false]],
        ['filled second pattern hole', fillPatternAt(26), false, false, offsetRims, [true, false], { center: 1, x: -34, filledX: 26, edgeX: -60, offset: 26 }],
        ['filled first pattern hole', fillPatternAt(-34), false, false, offsetRims, [false, true], { center: 2, x: 26, filledX: -34, edgeX: 60, offset: 34 }],
        ['hole on another part', otherPart, false, false, [leftRim, rightRim], [true, false]],
        ['two tools sharing a single rim', sameRim, false, false, [leftRim, rightRim], [true, false]],
        ['four holes in the plate template', plate, false, false, fourRings, [true, true, true, true]]
      ]) {
        await b.ev(`window.__outside(${JSON.stringify(JSON.stringify({ ...fixture, engine }))})`)
        await b.waitFor(`window.__h.state.build?.rev === window.__h.rev && window.__h.state.build.engine === ${JSON.stringify(engine)}`, 60000, name)
        await b.click('.fr[data-i="0"]')
        await b.click('.fr[data-i="1"]')
        const guide = await b.ev(`(() => {
          const status = document.getElementById('hole-reference')
          const lines = window.__guideLines || []
          const rims = ${JSON.stringify(probes)}.map(([x, y, radius]) => {
            const onRim = (j) => Math.abs(Math.hypot(lines[j] - x, lines[j + 1] - y) - radius) < 0.1
            for (let i = 0; i < lines.length; i += 6) {
              if (onRim(i) && onRim(i + 3)) return true
            }
            return false
          })
          const segments = Array.from({ length: lines.length / 6 }, (_, i) => lines.slice(i * 6, i * 6 + 6).join(','))
          return { text: status.hidden ? '' : status.textContent, rims, segments, outside: lines.some((v, i) => i % 3 === 0 && v > 60) }
        })()`)
        check(guide.text.includes(tool) && guide.text.includes(partner) === named &&
          guide.text.includes(center) === paired && guide.text.includes(gap) === paired &&
          JSON.stringify(guide.rims) === JSON.stringify(retained) && !guide.outside,
          `(${lang}, ${engine}) ${name}: rim guide requires a retained rim on the same part`, JSON.stringify({ text: guide.text, rims: guide.rims }))
        if (fixture === pattern) {
          await b.click('#b-measure')
          await b.click('#measure-modes button[data-v="circle"]')
          await b.click('#b-ms-rim')
          await b.ev(`window.__h.view.frame('top'); window.__h.view.zoom(1.65)`)
          await sleep(200)
          const before = (await list()).length
          const targets = []
          for (const [cx, angle] of [[leftRim[0], 0], [leftRim[0], 120], [rightRim[0], 240]]) {
            targets.push(await pickCirclePoint(circlePoint(cx, 10.1, angle, fixture.features[0].size[2])))
          }
          const mixed = await circleResult()
          check(targets.every(Boolean) && mixed.count === before + 1 && mixed.recipe === null,
            `(${lang}, ${engine}) ${name}: three valid picks on different rims give no recipe diameter`, JSON.stringify({ targets, mixed }))
          await b.click('#b-measure')
        }
        if (!remaining) continue
        const { center: n, x, filledX, edgeX, offset } = remaining
        const top = fixture.features[0].size[2]
        const labels = guide.text.split(' · ')
        check(labels.includes(`${toolOnly} ${3 - n}`) && !labels.some((s) => s.startsWith(`${edgeText} ${3 - n} `)) &&
          labels.some((s) => s.startsWith(`${edgeText} ${n} `) && s.endsWith(`X ${offset} mm / Y 25 mm`)) &&
          guide.segments.includes([x, 0, top, edgeX, 0, top].join(',')) && guide.segments.includes([x, 0, top, x, -25, top].join(',')),
          `(${lang}, ${engine}) ${name}: X/Y are drawn and labeled from the remaining confirmed center`, guide.text)

        await b.click('#b-measure')
        await b.click('#measure-modes button[data-v="circle"]')
        await b.ev(`window.__h.view.frame('top'); window.__h.view.zoom(1.65)`)
        await sleep(200)
        const rimAction = () => b.ev(`(() => {
          const button = document.getElementById('b-ms-rim')
          return { text: button?.textContent, pressed: button?.getAttribute('aria-pressed') }
        })()`)
        const initialAction = await rimAction()
        check(initialAction.text === pickRim && initialAction.pressed === 'false', `(${lang}, ${engine}) ${name}: rim selection is a localized opt-in`, JSON.stringify(initialAction))
        let count = (await list()).length
        const measureCircle = async (description, cx, radius, expected, input = 'hover') => {
          const previews = []
          for (const step of [0, 120, 240]) {
            previews.push(await pickCirclePoint(circlePoint(cx, radius, step, top), input))
            if (step === 0) check(await b.ev(`!document.getElementById('measure-recipe-rim')`),
              `(${lang}, ${engine}) ${name}: new ${description} draft clears the previous recipe label`)
          }
          const result = await circleResult()
          const diameter = expected ? 20 : 2 * radius
          check(result.count === ++count && Math.abs(result.value - diameter) < 0.35 && result.summary === result.approximate &&
            result.recipe === expected && previews.every((shown) => shown === !!expected) && !result.target,
            `(${lang}, ${engine}) ${name}: ${description} reports the measured diameter and the correct rim status`, JSON.stringify({ result, previews }))
          return result.id
        }
        const measureAfterLongPress = async (label, expectedMarker) => {
          const point = circlePoint(x, 10.1, 0, top)
          const hitMarker = await b.ev(`(() => {
            const { view, measuring } = window.__h
            const { canvas, camera } = view.host()
            const box = canvas.getBoundingClientRect()
            const [px, py] = view.project(${point.join(',')})
            return !!measuring.measure.pickMarker(camera, px - box.left, py - box.top)
          })()`)
          const preview = await pickCirclePoint(point, 'hover', 650)
          const afterLong = await b.ev(`({ target: !document.getElementById('measure-rim-target').hidden,
            draft: window.__h.measuring.measure.draft()?.count ?? 0 })`)
          const shortPreview = await pickCirclePoint(point, 'mouse')
          const afterShort = await b.ev(`window.__h.measuring.measure.draft()?.count ?? 0`)
          const second = await pickCirclePoint(circlePoint(x, 10.1, 120, top))
          const third = await pickCirclePoint(circlePoint(x, 10.1, 240, top))
          const result = await circleResult()
          count++
          check(hitMarker === expectedMarker && preview && !afterLong.target && afterLong.draft === 0 && !shortPreview && afterShort === 1 &&
            second && third && result.count === count && result.recipe === null && Number.isFinite(result.value),
            `(${lang}, ${engine}) ${name}: ${label} long press discards the preview before a short click without movement`,
            JSON.stringify({ hitMarker, preview, afterLong, shortPreview, afterShort, second, third, result }))
        }
        await measureCircle('circle next to the rim with selection off', x, 10.1, null)
        await measureCircle('concentric free circle at 10.4 mm', x, 10.4, null)
        await measureCircle('concentric free circle at 10.8 mm', x, 10.8, null)
        await b.ev(`document.getElementById('b-ms-rim').focus()`)
        await b.key('Enter')
        check((await rimAction()).pressed === 'true', `(${lang}, ${engine}) ${name}: Enter enables rim selection`)
        // Clear all markers to exercise the ordinary canvas path before testing clicks on existing markers.
        await b.ev(`window.__h.measuring.measure.clearAll()`)
        count = 0
        await measureAfterLongPress('canvas', false)
        await b.ev(`window.__h.measuring.measure.clearAll()`)
        count = 0
        await measureCircle('mouse press and release without a prior preview', x, 10.1, null, 'mouse')
        const confirmed = await measureCircle('three picks snapped to the real rim', x, 10.1, recipeRim)
        await measureAfterLongPress('existing measurement marker', true)
        await measureCircle('mouse press and release on existing markers without Mousemove', x, 10.1, null, 'mouse')
        await measureCircle('touch press and release without a prior preview', x, 10.1, null, 'touch')
        const freeAfterPreview = await measureCircle('another free circle after the confirmed measurement', x, 10.8, null)
        await measureCircle('concentric 10.4 mm circle outside the snap tolerance', x, 10.4, null)
        await measureCircle('concentric 10.8 mm circle outside the snap tolerance', x, 10.8, null)
        await measureCircle('circle around the filled position', filledX, 10.1, null)
        await measureCircle('real rim repeated via existing markers', x, 10.1, recipeRim)
        await b.click('#tab-measure')
        await b.click(`.mrow[data-id="${freeAfterPreview}"] .mmain`)
        check((await circleResult()).recipe === null, `(${lang}, ${engine}) ${name}: selecting a free measurement clears the recipe diameter`)
        await b.click(`.mrow[data-id="${confirmed}"] .mmain`)
        check((await circleResult()).recipe === recipeRim, `(${lang}, ${engine}) ${name}: a confirmed measurement restores its own recipe diameter`)
        await b.click('#tab-features')

        const firstPreview = await pickCirclePoint(circlePoint(x, 10.1, 0, top))
        const afterFirst = await b.ev(`({ rev: window.__h.rev, draft: window.__h.measuring.measure.draft()?.count })`)
        const revised = { ...fixture, engine, name: 'Same geometry, new recipe revision' }
        await b.ev(`window.__outside(${JSON.stringify(JSON.stringify(revised))})`)
        await b.waitFor(`window.__h.state.build?.rev === window.__h.rev && window.__h.rev > ${afterFirst.rev}`, 60000, 'geometry for the revised recipe')
        check(afterFirst.draft === 1 && firstPreview && !(await rimTargetShown()) && (await circleResult()).recipe === null,
          `(${lang}, ${engine}) ${name}: a recipe revision invalidates the first rim pick and its marker`)
        for (const angle of [120, 240]) await pickCirclePoint(circlePoint(x, 10.1, angle, top))
        const revisedResult = await circleResult()
        check(revisedResult.count === ++count && Number.isFinite(revisedResult.value) && revisedResult.recipe === null,
          `(${lang}, ${engine}) ${name}: clicks across revisions produce no nominal diameter`, JSON.stringify(revisedResult))

        const covered = { ...revised, features: [...revised.features,
          { type: 'box', part: 'Cover', size: [7, 7, 0.2], at: [x + 10.1, 0, top + 0.1] }] }
        await b.ev(`window.__outside(${JSON.stringify(JSON.stringify(covered))})`)
        await b.waitFor(`window.__h.state.build?.rev === window.__h.rev && window.__h.state.build.partKeys.includes('Cover')`, 60000, 'foreign part covering a rim pick')
        const beforeCover = (await list()).length
        const firstPoint = circlePoint(x, 10.1, 0, top)
        const coveringPart = await b.ev(`(() => {
          const { view, state } = window.__h
          return state.build.partKeys[view.partAt(...view.project(${firstPoint.join(',')}))]
        })()`)
        const targetOnCover = await pickCirclePoint(firstPoint)
        for (const angle of [120, 240]) await pickCirclePoint(circlePoint(x, 10.1, angle, top))
        const coverResult = await circleResult()
        check(coveringPart === 'Cover' && !targetOnCover && coverResult.count === beforeCover + 1 && coverResult.recipe === null,
          `(${lang}, ${engine}) ${name}: a foreign part blocks a rim pick without blocking free measurement`, JSON.stringify(coverResult))

        await clickWorld(0, 17, top)
        check(await b.ev(`window.__h.measuring.measure.draft()?.count === 1`), `(${lang}, ${engine}) ${name}: a canvas draft is in progress`)
        const focus = await b.ev(`document.activeElement.id`)
        await b.key('Escape')
        check(await b.ev(`window.__h.measuring.isOn() && !window.__h.measuring.measure.draft() && document.activeElement.id === ${JSON.stringify(focus)}`),
          `(${lang}, ${engine}) ${name}: first Escape cancels the draft and keeps focus`)
        await b.key('Escape')
        check(await b.ev(`!window.__h.measuring.isOn() && document.activeElement.id === 'b-measure'`),
          `(${lang}, ${engine}) ${name}: second Escape restores focus to Measure`)
      }
    }
  }
  check(!b.logs().some((x) => /csp-violation|EXCEPTION|rejection/.test(x)), 'no CSP violation, no exception in the whole run', b.logs().filter((x) => /csp|EXC|rejection/.test(x)).join(' | '))
} catch (e) {
  console.log('FAIL exception', e && e.message)
  failures++
} finally {
  await b.close()
}
console.log(failures ? `${failures} FAILED` : 'all measure checks passed')
process.exit(failures ? 1 : 0)
