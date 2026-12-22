#!/usr/bin/env node
// The assembly in the real editor: the switch, the fit list, the place of an overlap, pulling apart, cancelling, and the layout at 420, 1100 and 1400 px in both themes.
//   node dev/e2e-assembly.mjs [--shots <dir>]
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './cdp.mjs'

const shotFlag = process.argv.indexOf('--shots')
const shots = shotFlag < 0 ? null : process.argv[shotFlag + 1]
if (shots) mkdirSync(shots, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'm3d-asm-e2e-'))
const write = (name, value) => (writeFileSync(join(dir, name), JSON.stringify(value)), join(dir, name))

const plain = JSON.parse(readFileSync(new URL('../editor/templates/enclosure.3dparam', import.meta.url), 'utf8'))
const enclosure = (z) => ({
  ...plain,
  assembly: {
    instances: [{ id: 'tub', part: 'Tub', from: ['-(L/2 + 12)', 0, 0] }, { id: 'lid', part: 'Lid', from: ['L/2 + 12', 0, 0], at: [0, 0, z] }],
    pairs: [{ a: 'lid', b: 'tub', expect: 'contact' }]
  }
})
const misfit = write('misfit.3dparam', enclosure('H - 1'))
const without = write('without.3dparam', plain)
const heavy = write('heavy.3dparam', { format: '3dparam', version: 1, features: [{ type: 'sphere', part: 'Ball', d: 40, segments: 256 }], assembly: { instances: Array.from({ length: 60 }, (_, i) => ({ id: 'ball ' + i, part: 'Ball', at: [i / 10, 0, 0] })) } })

const browser = await launch()
const ev = (code) => browser.ev(`(() => { const { state, view, asm, measuring } = window.__h; return ${code} })()`)
const until = (code, what, ms = 30000) => browser.waitFor(`(() => { const { state, view, asm, measuring } = window.__h; return ${code} })()`, ms, what)
const open = async (file, { lang = 'en', theme = 'light' } = {}) => {
  await browser.open(`/h/index.html?file=${encodeURIComponent(file)}&lang=${lang}&theme=${theme}`)
  await browser.waitFor('window.__h?.state.build && !window.__h.state.noWebgl', 30000, 'a build')
}
const size = () => ev('view.info().bounds.size.map((v) => Math.round(v * 100) / 100)')
const frames = () => browser.ev('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')

try {
  await open(misfit)
  await until("asm.info().phase === 'done'", 'the fit check')
  assert.equal(await browser.ev('document.getElementById("layout-bar").hidden'), false)
  assert.equal(await browser.ev('document.getElementById("b-layout-print").getAttribute("aria-pressed")'), 'true')
  assert.deepEqual(await size(), [164, 45, 28])
  assert.match(await browser.ev('document.getElementById("chips").textContent'), /does not fit: 1/)
  await browser.click('#tab-check')
  assert.match(await browser.ev('document.getElementById("fit-block").textContent'), /Pairs that do not fit: 1.*tub and lid: overlap by 528\.96 mm³.*wanted: contact/)
  console.log('ok the print layout is shown first; the chip and the Check tab name the misfit')

  await browser.click('#b-layout-assembly')
  assert.deepEqual(await size(), [70, 45, 29.4])
  assert.deepEqual(await ev('[view.info().parts, view.info().overhangColoured]'), [2, true])
  await browser.click('[data-fit="tub/lid"]')
  const spot = await ev('view.info().spot')
  assert.ok(Math.abs(spot[2] - 27.5) < 0.01, String(spot))
  assert.ok(await browser.ev('document.activeElement.dataset.fit === "tub/lid"'), 'the focus stays on the pair')
  console.log('ok the assembly: both parts in place, the misfit coloured, a click on the pair marks the overlap')

  await browser.ev('(() => { const s = document.getElementById("layout-explode"); s.value = "50"; s.dispatchEvent(new Event("input")) })()')
  await frames()
  assert.ok((await size())[2] > 35, 'pulled apart')
  const labels = () => browser.ev('[...document.querySelectorAll(".dimlab")].filter((e) => !e.hidden).map((e) => e.textContent)')
  assert.deepEqual(await labels(), [], 'no size of parts that are pulled apart')
  const pull = (value) => browser.ev(`(() => { const s = document.getElementById("layout-explode"); s.value = "${value}"; s.dispatchEvent(new Event("input")) })()`)
  await pull(0)
  await frames()
  assert.equal((await size())[2], 29.4)
  assert.deepEqual(await labels(), ['70 mm', '45 mm', '29.4 mm'])
  assert.match(await browser.ev('document.getElementById("chips").textContent'), /70 × 45 × 29\.4 mm/)
  console.log('ok pulling apart moves the parts and hides the sizes')

  // measurements belong to the arrangement they were made in
  await browser.click('#b-measure')
  const count = () => ev('measuring.measure.store.count()')
  const draft = () => ev('measuring.measure.draft()?.count ?? 0')
  await ev("view.frame('iso')")
  const clickModel = async (x, y, z) => browser.clickAt(...(await browser.ev(`window.__h.view.project(${x}, ${y}, ${z})`)))
  await clickModel(-20, 0, 29.4)
  await clickModel(20, 0, 29.4)
  assert.equal(await count(), 1)
  await clickModel(0, -10, 29.4)
  assert.equal(await draft(), 1)
  await browser.click('#b-layout-print')
  assert.deepEqual([await count(), await draft()], [0, 0], 'the print layout has none, and the unfinished one is given up')
  await browser.click('#b-layout-assembly')
  assert.equal(await count(), 1, 'the assembly still has its own')
  assert.equal(await ev('measuring.measure.store.list()[0].no'), 1, 'under its old number')
  await pull(50)
  await frames()
  assert.deepEqual([await count(), await ev('measuring.measure.suspended()')], [1, true], 'hidden while pulled apart, not lost')
  await pull(0)
  await frames()
  assert.deepEqual([await count(), await ev('measuring.measure.suspended()')], [1, false])
  await ev('measuring.measure.clearAll()')
  await browser.click('#b-ms-done')
  console.log('ok each arrangement keeps its measurements; pulled apart they are hidden')

  await ev("view.frame('iso')")
  const at = await ev('view.project(0, 0, 29.4)')
  await browser.clickAt(at[0], at[1])
  assert.deepEqual(await ev('[state.selectedPart, state.selectedAt, view.info().selected]'), [1, 1, 1])
  assert.match(await browser.ev('document.getElementById("toast").textContent'), /lid/)
  await browser.key('Escape')
  assert.equal(await ev('view.info().selected'), -1)
  await browser.click('#part-row-0')
  assert.deepEqual(await ev('[state.selectedPart, view.info().selected]'), [0, 0])
  await browser.click('#part-row-0')
  console.log('ok a click selects the instance, the list its part')

  await browser.ev(`window.__outside(${JSON.stringify(JSON.stringify(enclosure('H')))})`)
  await until("asm.info().phase === 'done' && asm.info().result.ok", 'the repaired fit')
  assert.deepEqual(await ev('[asm.on, view.info().overhangColoured, view.info().spot]'), [true, false, null])
  assert.match(await browser.ev('document.getElementById("chips").textContent'), /fit ok/)
  await browser.ev(`window.__outside(${JSON.stringify(JSON.stringify(plain))})`)
  await until('!asm.on && view.info().bounds.size[0] > 160', 'the print layout again')
  assert.equal(await browser.ev('document.getElementById("layout-bar").hidden'), true)
  assert.equal(await browser.ev('document.getElementById("fit-block")'), null)
  console.log('ok an outside change is checked again; without an assembly the switch and the list are gone')

  await open(without)
  assert.equal(await browser.ev('document.getElementById("layout-bar").hidden'), true)

  // the panel: the same file opened twice keeps its assembly, and starts in the print layout
  await browser.open('/h/index.html?lang=en&theme=light')
  await browser.waitFor('window.__h && document.getElementById("file-input")', 20000, 'the panel')
  const choose = () => browser.ev(`(() => {
    const data = new DataTransfer()
    data.items.add(new File([${JSON.stringify(JSON.stringify(enclosure('H')))}], 'box.3dparam', { type: 'application/json' }))
    const input = document.getElementById('file-input')
    input.files = data.files
    input.dispatchEvent(new Event('change'))
  })()`)
  await choose()
  await until("asm.info().phase === 'done'", 'the check in the panel')
  await browser.click('#b-layout-assembly')
  assert.deepEqual(await size(), [70, 45, 30.4])
  await choose()
  await until('!asm.on && view.info().bounds.size[0] > 160', 'the print layout after opening the file again')
  assert.equal(await browser.ev('document.getElementById("layout-bar").hidden'), false)
  console.log('ok the same file opened again: print layout, the switch stays')

  // a change of the assembly alone leaves the measurements of the print layout
  await open(misfit)
  await until("asm.info().phase === 'done'", 'the fit check')
  await browser.click('#b-measure')
  await ev("view.frame('iso')")
  for (const x of [30, 60]) await browser.clickAt(...(await ev(`view.project(${x}, 0, 2.4)`)))
  assert.equal(await count(), 1)
  await browser.click('#b-layout-assembly')
  assert.equal(await count(), 0)
  await browser.ev(`window.__outside(${JSON.stringify(JSON.stringify(enclosure('H + 1')))})`)
  await until("asm.info().phase === 'done' && view.info().bounds.size[2] > 31", 'the lid moved')
  await browser.click('#b-layout-print')
  assert.equal(await count(), 1)
  // and the other way round: the material changes while the print layout is on show
  await browser.click('#b-layout-assembly')
  for (const x of [-20, 20]) await browser.clickAt(...(await ev(`view.project(${x}, 0, 31.4)`)))
  assert.equal(await count(), 1)
  await browser.click('#b-layout-print')
  const before = await ev('state.build.rev')
  await browser.ev(`window.__outside(${JSON.stringify(JSON.stringify({ ...enclosure('H + 1'), print: { material: 'PETG', density: 1.27 } }))})`)
  await until(`state.build.rev > ${before} && asm.info().phase === 'done'`, 'the build with another material')
  await browser.click('#b-layout-assembly')
  assert.equal(await count(), 1)
  await ev('measuring.measure.clearAll()')
  await browser.click('#b-ms-done')
  console.log('ok a change of the assembly alone leaves the measurements of the print layout')

  // the template: parts list, and the Export dialog with the arrangement to save
  await open(fileURLToPath(new URL('../editor/templates/enclosure-assembled.3dparam', import.meta.url)))
  await until("asm.info().phase === 'done'", 'the fit check')
  await browser.click('#tab-check')
  assert.match(await browser.ev('document.getElementById("chips").textContent'), /fit ok/)
  assert.match(await browser.ev('document.getElementById("parts-list").textContent'), /1 × Tub.*1 × Lid.*4 × Foot.*6 pieces/)
  const seen = (id) => browser.ev(`!document.getElementById('${id}').closest('.field').hidden`)
  const cell = (id) => browser.ev(`document.getElementById('${id}').textContent`)
  await browser.click('#b-export')
  await browser.click('#ex-format [data-v="3mf"]')
  assert.equal(await seen('ex-layout'), false, 'a print format has no choice')
  await browser.click('#ex-format [data-v="glb"]')
  assert.equal(await seen('ex-layout'), true)
  assert.match(await cell('ex-dimensions'), /^164 × 57 × 28 mm$/)
  await browser.click('#ex-layout [data-v="assembly"]')
  assert.match(await cell('ex-dimensions'), /^70 × 45 × 33\.4 mm$/)
  assert.match(await cell('ex-name'), /-assembly-/)
  assert.match(await cell('ex-note'), /not to print/)
  if (shots) await browser.shot(join(shots, 'assembly-export.png'))
  const save = async () => {
    await browser.click('#b-ex-make')
    await browser.waitFor('document.getElementById("b-ex-make").textContent === "Save file…"', 60000, 'the copy')
    await browser.ev('window.__saved = null')
    await browser.click('#b-ex-make')
    await browser.waitFor('window.__saved && !document.getElementById("b-ex-make").disabled', 5000, 'the saved copy')
    return browser.ev('new TextDecoder("latin1").decode(new Uint8Array(window.__savedData))')
  }
  const names = (text) => JSON.parse(text.slice(20, 20 + new DataView(Uint8Array.from(text.slice(12, 16), (c) => c.charCodeAt(0)).buffer).getUint32(0, true))).meshes.map((m) => m.name)
  assert.deepEqual(names(await save()), ['tub', 'lid', 'foot 1', 'foot 2', 'foot 3', 'foot 4'])
  await browser.click('#ex-format [data-v="stl"]')
  await browser.click('#ex-format [data-v="glb"]')
  assert.equal(await browser.ev('document.querySelector("#ex-layout [aria-checked=true]").dataset.v'), 'print', 'back to the print layout after a print format')
  assert.deepEqual(names(await save()), ['Tub', 'Lid', 'Foot'])
  await browser.click('#ex-format [data-v="step"]')
  const step = await browser.ev('document.getElementById("b-ex-make").disabled === false')
  assert.equal(await seen('ex-layout'), step, 'STEP has the choice only where it can be made')
  if (step) {
    const solids = (text) => text.split('MANIFOLD_SOLID_BREP').length - 1
    assert.equal(solids(await save()), 3)
    await browser.click('#ex-layout [data-v="assembly"]')
    assert.equal(solids(await save()), 6)
  }
  await browser.click('#ex-format [data-v="glb"]')
  await browser.click('#ex-layout [data-v="assembly"]')
  await browser.key('Escape')
  await browser.click('#b-export')
  assert.equal(await browser.ev('document.querySelector("#ex-layout [aria-checked=true]").dataset.v'), 'print', 'the dialog opens with the print layout again')
  await browser.key('Escape')
  await open(without)
  await browser.click('#b-export')
  await browser.click('#ex-format [data-v="glb"]')
  assert.equal(await seen('ex-layout'), false, 'a recipe without an assembly has no choice')
  await browser.key('Escape')
  console.log(`ok the parts list; the assembly as GLB${step ? ' and STEP' : ''}, only when it is chosen`)

  // two instances of one part: a click in the view marks that one, the list clears it
  await open(write('twins.3dparam', { format: '3dparam', version: 1, features: [{ type: 'box', part: 'Foot', size: [10, 10, 10] }, { type: 'box', part: 'Spare', size: [5, 5, 5], at: [30, 0, 0] }], assembly: { instances: [{ id: 'left', part: 'Foot' }, { id: 'right', part: 'Foot', at: [30, 0, 0] }] } }))
  await browser.click('#tab-check')
  await browser.click('#b-layout-assembly')
  const right = await ev('view.project(30, 0, 10)')
  await browser.clickAt(right[0], right[1])
  assert.deepEqual(await ev('[state.selectedPart, state.selectedAt]'), [0, 1])
  await browser.click('#part-row-0')
  assert.deepEqual(await ev('[state.selectedPart, state.selectedAt]'), [-1, -1])
  await browser.click('#part-row-1')
  assert.match(await browser.ev('document.getElementById("toast").textContent'), /not in the assembly/)
  await browser.ev('document.querySelector(".fit-row")?.focus()')
  console.log('ok two instances of one part are told apart; a part without an instance says so')

  // a recipe that is broken while the check runs, then repaired; a pair by keyboard
  await open(misfit)
  await browser.click('#tab-check')
  await browser.ev('window.__outside("{ half written")')
  assert.equal(await ev('asm.info().phase'), '')
  await browser.ev(`window.__outside(${JSON.stringify(JSON.stringify(enclosure('H - 1')))})`)
  await until("asm.info().phase === 'done'", 'the check after the repair')
  await browser.ev('document.querySelector(".fit-row").focus()')
  await browser.key('Enter')
  assert.deepEqual(await ev('[asm.on, view.info().spot !== null]'), [true, true])
  console.log('ok a broken recipe stops the check, a repaired one starts it; Enter on a pair shows its place')

  await open(heavy)
  await browser.click('#tab-check')
  await until('asm.info().progress && asm.info().progress.done > 0', 'progress of a long check')
  await browser.click('#c-fit-action')
  assert.deepEqual(await ev('[asm.info().phase, asm.info().progress]'), ['cancelled', null])
  assert.match(await browser.ev('document.getElementById("c-fit-status").textContent'), /cancelled/)
  await browser.click('#c-fit-action')
  await until("asm.info().phase === 'running' && asm.info().progress", 'the check runs again')
  await browser.click('#c-fit-action')
  console.log('ok a long check shows its progress, can be cancelled and started again')

  for (const theme of ['light', 'dark'])
    for (const [width, height] of [[420, 760], [1100, 720], [1400, 800]]) {
      await browser.resize(width, height)
      await open(misfit, { lang: 'de', theme })
      await until("asm.info().phase === 'done'", 'the fit check')
      if (width < 1200) await browser.click('#tab-check')
      await browser.click('#b-layout-assembly')
      await frames()
      const bad = await browser.ev(`(() => {
        const rect = (id) => document.getElementById(id).getBoundingClientRect()
        const [bar, stage, chips] = ['layout-bar', 'stage', 'chips'].map(rect)
        const out = []
        if (bar.left < stage.left || bar.right > stage.right || bar.bottom > stage.bottom) out.push('the bar leaves the view')
        if (bar.top < chips.bottom) out.push('the bar covers the chips')
        for (const e of document.querySelectorAll('#layout-bar button, .fit-row, #c-fit-status')) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') out.push('cut off: ' + e.textContent)
        const block = document.getElementById('fit-block').getBoundingClientRect()
        if (block.width < 100) out.push('no room for the list')
        return out
      })()`)
      assert.deepEqual(bad, [], `${width} px ${theme}`)
      await browser.click('#b-measure')
      await frames()
      assert.ok(await browser.ev('document.getElementById("measure-bar").getBoundingClientRect().bottom <= document.getElementById("layout-bar").getBoundingClientRect().top || document.getElementById("measure-bar").getBoundingClientRect().left >= document.getElementById("layout-bar").getBoundingClientRect().right'), `${width} px ${theme}: the measuring bar and the switch do not cover each other`)
      await browser.click('#b-ms-done')
      if (width < 1200) await browser.click('#tab-check')
      if (shots) {
        await browser.waitFor('document.getElementById("toast").hidden', 6000, 'toast gone')
        await browser.ev('document.getElementById("fit-block").scrollIntoView({ block: "center" })')
        await frames()
        await browser.shot(join(shots, `assembly-${width}-${theme}.png`))
      }
    }
  console.log('ok 420, 1100 and 1400 px, light and dark: the bar stays in the view and nothing is cut off')
  assert.deepEqual(browser.logs().filter((line) => /EXCEPTION|csp-violation|rejection/.test(line)), [])
} finally {
  await browser.close()
  rmSync(dir, { recursive: true, force: true })
}
