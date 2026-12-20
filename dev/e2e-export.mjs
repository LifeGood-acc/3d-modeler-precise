#!/usr/bin/env node
// The export dialog's three kinds in headless Chrome: a 3D file, a PNG of the view (size, transparent background; the bytes are decoded and measured), a turntable film
// (WebM; the file is checked, a cancelled recording saves nothing), keys in the dialog, the choices kept. Chrome only: the real Orca's recorder is not tested here.
//   node dev/e2e-export.mjs [--shots <dir>]
import { mkdirSync, writeFileSync } from 'node:fs'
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
const plate = resolve(here, '..', 'editor', 'templates', 'plate.3dparam')
const url = `/h/index.html?file=${encodeURIComponent(plate)}&lang=de`
const choose = (group, v) => b.ev(`document.querySelector('#${group} [data-v="${v}"]').click()`)
const make = async () => {
  await b.ev(`document.getElementById('b-ex-make').click()`)
  await b.waitFor(`document.getElementById('b-ex-make').textContent === 'Datei speichern …'`, 60000, 'copy made')
}
const save = async () => {
  await b.ev(`window.__saved = null; document.getElementById('b-ex-make').click()`)
  await b.waitFor('window.__saved', 10000, 'saved')
  return b.ev('window.__saved')
}
/** Decode the PNG that was saved and measure it: width, height, alpha of the corner and of the middle. */
const decode = () => b.ev(`(async () => {
  const bmp = await createImageBitmap(new Blob([window.__savedData], { type: 'image/png' }))
  const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d'); x.drawImage(bmp, 0, 0)
  const px = (X, Y) => [...x.getImageData(X, Y, 1, 1).data]
  const head = [...new Uint8Array(window.__savedData).slice(0, 8)]
  return { w: bmp.width, h: bmp.height, corner: px(2, 2), mid: px(bmp.width >> 1, bmp.height >> 1), head }
})()`)
try {
  await b.open(url)
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'first build')
  await b.click('#b-export')
  await b.waitFor(`document.querySelector('#b-ex-make')`, 5000, 'export dialog')
  check(await b.ev(`[...document.querySelectorAll('#ex-kind button')].map((x) => x.textContent).join('|') === '3D-Datei|Bild|Film'`), 'the dialog offers 3D-Datei | Bild | Film')
  check(await b.ev(`document.querySelector('#ex-kind [data-v="file"]').getAttribute('aria-checked') === 'true' && !document.getElementById('ex-format').closest('.field').hidden && document.getElementById('ex-img-size').closest('.field').hidden`), 'the 3D file is the default and shows only its format row')
  const ax = await b.ax('#ex-kind')
  check(ax && ax.role === 'radiogroup' && ax.name === 'Was speichern', 'the kind row is a radio group "Was speichern"', JSON.stringify(ax))
  if (shots) await b.shot(join(shots, 'export-file.png'))

  // ----- picture -----
  await b.ev(`document.querySelector('#ex-kind [data-v="image"]').focus()`)
  await b.key(' ')
  await sleep(100)
  check(await b.ev(`document.querySelector('#ex-kind [data-v="image"]').getAttribute('aria-checked') === 'true' && document.getElementById('ex-format').closest('.field').hidden`), 'Space on Bild chooses it and hides the format row')
  check(/\.png$/.test(await b.ev(`document.getElementById('ex-name').textContent`)) && (await b.ev(`document.getElementById('b-ex-make').textContent`)) === 'Bild erstellen', 'name ends in .png, the button says "Bild erstellen"')
  await b.key('ArrowRight')
  await sleep(50)
  check((await b.ev(`document.querySelector('#ex-kind [data-v="film"]').getAttribute('aria-checked')`)) === 'true', 'ArrowRight moves from Bild to Film (arrow keys in the radio row)')
  await b.key('ArrowLeft')
  await sleep(50)
  await choose('ex-img-size', 1024)
  const view = await b.ev(`(() => { const c = document.getElementById('gl'); return [c.clientWidth, c.clientHeight] })()`)
  const want = view[0] >= view[1] ? [1024, Math.round((1024 * view[1]) / view[0])] : [Math.round((1024 * view[0]) / view[1]), 1024]
  check((await b.ev(`document.getElementById('ex-size').textContent`)).startsWith(`${want[0]} × ${want[1]} px`), 'the size row announces the pixels before making them', await b.ev(`document.getElementById('ex-size').textContent`))
  await make()
  let r = await save()
  check(r.mime === 'image/png' && /\.png$/.test(r.name) && r.bytes > 2000, 'the PNG is saved with its mime type', JSON.stringify(r))
  let d = await decode()
  check(d.head.join(',') === '137,80,78,71,13,10,26,10', 'the bytes start with the PNG signature')
  check(Math.abs(d.w - want[0]) <= 1 && Math.abs(d.h - want[1]) <= 1, `the picture is ${want[0]} × ${want[1]} px (long edge 1024, the view's aspect)`, `${d.w}x${d.h}`)
  check(d.corner[3] === 255, 'with the view background the corner is opaque', JSON.stringify(d.corner))
  check(d.mid[3] === 255 && Math.abs(d.mid[0] - d.corner[0]) + Math.abs(d.mid[1] - d.corner[1]) + Math.abs(d.mid[2] - d.corner[2]) > 8, 'the middle shows the model (a different colour from the background)', JSON.stringify([d.corner, d.mid]))
  if (shots) {
    await b.shot(join(shots, 'export-image.png'))
    writeFileSync(join(shots, 'export-result.png'), Buffer.from(await b.ev(`(() => { let s = ''; const u = new Uint8Array(window.__savedData); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s) })()`), 'base64'))
  }
  await choose('ex-img-bg', 'true')
  await make()
  r = await save()
  d = await decode()
  check(d.corner[3] === 0 && d.mid[3] === 255, 'transparent: the corner has alpha 0, the model stays opaque', JSON.stringify([d.corner, d.mid]))
  check(await b.ev(`window.__h.view.info().gridVisible === true && document.querySelector('.dimlab') !== null`), 'the view itself is back to normal after the picture (grid, dimension labels)')
  await choose('ex-img-size', 0)
  await make()
  await save()
  d = await decode()
  check(Math.abs(d.w - view[0] * (await b.ev('window.devicePixelRatio'))) <= 1 && Math.abs(d.h - view[1] * (await b.ev('window.devicePixelRatio'))) <= 1, '"wie gezeigt": the picture has the size of the view', `${d.w}x${d.h} vs ${view}`)

  // ----- film -----
  await choose('ex-kind', 'film')
  check(await b.ev(`!document.getElementById('ex-film-sec').closest('.field').hidden && /\\.webm$/.test(document.getElementById('ex-name').textContent) && document.getElementById('b-ex-make').textContent === 'Film aufnehmen'`), 'Film: length and size rows, name .webm, button "Film aufnehmen"')
  await choose('ex-film-sec', 4)
  await choose('ex-film-size', 480)
  const t0 = Date.now()
  await b.ev(`document.getElementById('b-ex-make').click()`)
  await b.waitFor(`document.getElementById('b-ex-stop') && !document.getElementById('b-ex-stop').hidden`, 5000, 'stop button')
  check(await b.ev(`[...document.querySelectorAll('#ex-kind button, #ex-film-sec button')].every((x) => x.disabled)`), 'while recording the choices are locked')
  await sleep(700)
  check(/Aufnahme … [\d,]+ von 4 s/.test(await b.ev(`document.getElementById('ex-progress').textContent`)) && (await b.ev(`document.getElementById('ex-progress').getAttribute('aria-hidden')`)) === 'true' && (await b.ev(`document.getElementById('ex-result').textContent`)) === 'Die Aufnahme läuft.', 'the running seconds are shown but not announced (aria-hidden); the live line says once that recording runs', await b.ev(`document.getElementById('ex-progress').textContent`))
  const bc = await b.ev('window.__h.view.info().bounds.center.join()')
  const angle = await b.ev(`(() => { const g = window.__h.view.info(); return g.camera })()`)
  await b.waitFor(`document.getElementById('b-ex-make').textContent === 'Datei speichern …'`, 30000, 'film made')
  const secs = (Date.now() - t0) / 1000
  check(secs > 3.5 && secs < 12, `the recording took about its 4 s (${secs.toFixed(1)} s)`)
  r = await save()
  const head = await b.ev(`[...new Uint8Array(window.__savedData).slice(0, 4)].join(',')`)
  check(r.mime === 'video/webm' && /\.webm$/.test(r.name) && r.bytes > 3000 && head === '26,69,223,163', 'the WebM is saved: mime video/webm, EBML header 1A 45 DF A3', JSON.stringify([r, head]))
  const camAfter = await b.ev('window.__h.view.info().camera')
  check(camAfter.every((v, k) => Math.abs(v - angle[k]) < 1e-6 * (1 + Math.abs(v))) && (await b.ev('window.__h.view.info().gridVisible')) === true && (await b.ev('window.__h.view.info().bounds.center.join()')) === bc, 'the camera and the view are back as they were after the film')
  // cancel
  await b.ev(`window.__saved = null`)
  await choose('ex-film-sec', 8)
  await b.ev(`document.getElementById('b-ex-make').click()`)
  await b.waitFor(`document.getElementById('b-ex-stop') && !document.getElementById('b-ex-stop').hidden`, 5000, 'stop button')
  await sleep(600)
  await b.ev(`document.getElementById('b-ex-stop').click()`)
  await b.waitFor(`/abgebrochen/.test(document.getElementById('ex-result').textContent)`, 8000, 'cancelled message')
  check((await b.ev('window.__saved')) === null && (await b.ev(`document.getElementById('b-ex-make').textContent`)) === 'Film aufnehmen', 'cancelling saves nothing and the button goes back to "Film aufnehmen"')
  check(await b.ev(`[...document.querySelectorAll('#ex-kind button')].every((x) => !x.disabled)`) && (await b.ev('document.activeElement.id')) === 'b-ex-make', 'the choices are free again after a cancel and the focus is on the main button')
  // Esc in the middle of a recording: it stops, nothing is saved, the view is back
  await b.ev(`window.__saved = null`)
  await choose('ex-film-sec', 8)
  await b.ev(`document.getElementById('b-ex-make').click()`)
  await b.waitFor(`document.getElementById('b-ex-stop') && !document.getElementById('b-ex-stop').hidden`, 5000, 'stop button')
  await sleep(500)
  check((await b.ev(`document.activeElement.id`)) === 'b-ex-stop', 'while recording the keyboard rests on "Aufnahme abbrechen"')
  await b.key('Escape')
  await sleep(1500)
  const camEsc = await b.ev('window.__h.view.info().camera')
  check((await b.ev(`document.querySelector('.dialog') === null`)) && (await b.ev('window.__saved')) === null && (await b.ev('window.__h.state.exported')) === null, 'Esc during a recording closes the dialog, saves nothing and keeps no copy in memory')
  check(camEsc.every((v, k) => Math.abs(v - angle[k]) < 1e-6 * (1 + Math.abs(v))) && (await b.ev('window.__h.view.info().gridVisible')) === true, 'the camera is back where it was after Esc in the middle of the recording')
  await b.click('#b-export')
  await b.waitFor(`document.querySelector('#b-ex-make')`, 5000, 'dialog again')
  // the focus while a picture is made stays in the dialog
  await choose('ex-kind', 'image')
  await b.ev(`document.getElementById('b-ex-make').focus(); document.getElementById('b-ex-make').click()`)
  check(await b.ev(`document.activeElement.closest('.dialog') !== null`), 'while a picture is made the focus is inside the dialog (Esc still works)')
  await b.waitFor(`document.getElementById('b-ex-make').textContent === 'Datei speichern …'`, 20000, 'picture made')
  await b.key('Escape')
  await sleep(100)
  check((await b.ev('window.__h.state.exported')) === null, 'closing the dialog drops the finished copy')
  // choices kept
  await b.key('Escape')
  await sleep(100)
  check(await b.ev(`document.querySelector('.dialog') === null`), 'Esc closes the dialog')
  await b.open(url)
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'rebuild')
  await b.click('#b-export')
  await b.waitFor(`document.querySelector('#b-ex-make')`, 5000, 'dialog again')
  check(await b.ev(`document.querySelector('#ex-kind [data-v="image"]').getAttribute('aria-checked') === 'true' && document.querySelector('#ex-film-sec [data-v="8"]').getAttribute('aria-checked') === 'true' && document.querySelector('#ex-film-size [data-v="480"]').getAttribute('aria-checked') === 'true'`), 'the kind (last: picture) and the film choices are kept after a reload')
  // a 3D file still works after all this
  await choose('ex-kind', 'file')
  await choose('ex-format', 'stl')
  await make()
  r = await save()
  check(r.mime === 'model/stl' && /\.stl$/.test(r.name) && r.bytes === 84 + 50 * (await b.ev('window.__h.state.build.analysis.triangles')), 'the 3D file path is unchanged: binary STL of exactly 84 + 50 bytes per triangle', JSON.stringify(r))
  // a Retina screen: "wie gezeigt" names and makes the pixels of the screen, not the CSS pixels
  await b.key('Escape')
  await b.resize(1100, 720, 2)
  await b.open(url)
  await b.waitFor('window.__h && window.__h.state.build', 30000, 'rebuild at ratio 2')
  await b.click('#b-export')
  await b.waitFor(`document.querySelector('#b-ex-make')`, 5000, 'dialog at ratio 2')
  await choose('ex-kind', 'image')
  await choose('ex-img-size', 0)
  const cw = await b.ev(`[document.getElementById('gl').clientWidth, document.getElementById('gl').clientHeight]`)
  check((await b.ev(`document.getElementById('ex-size').textContent`)).startsWith(`${cw[0] * 2} × ${cw[1] * 2} px`), 'ratio 2: the dialog names the doubled pixels', await b.ev(`document.getElementById('ex-size').textContent`))
  await make()
  await save()
  d = await decode()
  check(d.w === cw[0] * 2 && d.h === cw[1] * 2, 'ratio 2: the file has exactly those pixels', `${d.w}x${d.h} vs ${cw}`)
  check(!b.logs().some((l) => /csp-violation|EXCEPTION|rejection/.test(l)), 'no CSP violation, no exception in the whole run', b.logs().filter((l) => /csp|EXC|rejection/.test(l)).join(' | '))
} catch (e) {
  console.log('FAIL exception', e && e.message)
  failures++
} finally {
  await b.close()
}
console.log(failures ? `${failures} FAILED` : 'all export checks passed')
process.exit(failures ? 1 : 0)
