#!/usr/bin/env node
// Makes the store pictures in docs/images (enclosure 1600 x 1000, screenshots 1280 x 800, and one narrow 420 x 800 for the README only: the catalog wants screenshots of at least 1280 x 800) from the plugin's own templates and example
// recipes, in headless Chrome through the harness (dev/cdp.mjs). Nothing here reads a file that is not part of the plugin folder. The pictures come from the
// browser harness, not from the Orca window.   node dev/make-shots.mjs [out-dir]
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './cdp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const plugin = resolve(here, '..')
const out = process.argv[2] ? resolve(process.argv[2]) : join(plugin, 'docs', 'images')
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const tpl = (n) => join(plugin, 'editor', 'templates', n + '.3dparam')
const example = (n) => join(plugin, 'examples', n + '.3dparam')
const needsPrecise = join(plugin, 'test', 'fixtures', 'needs-precise.3dparam') // fillet and shell steps

const b = await launch({ width: 1280, height: 800 })
const load = async (file, { theme = 'light', w = 1024, h = 640, scale = 1.25, notice = false } = {}) => {
  await b.resize(w, h, scale)
  await b.open(`/h/index.html?file=${encodeURIComponent(file)}&lang=en&theme=${theme}`)
  await b.waitFor(notice ? `window.__h && window.__h.state.buildError && window.__h.state.buildError.code === 'noprecise'` : 'window.__h && window.__h.state.build', 60000, 'the build')
  await sleep(700)
}
const shot = async (name) => { await sleep(300); await b.shot(join(out, name)); console.log('wrote', name) }
try {
  // Use tabbed layouts so source JSON containing localized label dictionaries stays off screen.
  await load(tpl('enclosure'), { w: 1152, h: 720, scale: 1600 / 1152 })
  await b.click('#tab-check')
  await shot('enclosure.png')

  await load(tpl("enclosure"), { theme: "dark" })
  await b.click("#tab-check")
  await b.click("#part-row-0")
  await b.waitFor(`document.querySelector("#part-row-0").getAttribute("aria-pressed") === "true"`, 5000, "selected enclosure part")
  await b.waitFor(`document.getElementById("toast").hidden`, 6000, "selection toast dismissed")
  await shot("selection-dark.png")

  await load(tpl("flange"), { w: 1152, h: 720, scale: 1600 / 1152 })
  await b.click("#tab-params")
  const originalVolume = await b.ev("window.__h.state.build.analysis.volume_mm3")
  await b.ev(`(() => {
    const field = document.querySelector("#pane input[data-name=bolts]")
    field.value = "4"
    field.dispatchEvent(new Event("input", { bubbles: true }))
    field.dispatchEvent(new Event("change", { bubbles: true }))
  })()`)
  await b.waitFor(`window.__h.state.build.analysis.volume_mm3 > ${originalVolume}`, 10000, "four bolt holes")
  await shot("cover.png")

  await load(tpl('plate'))
  await b.click('#tab-params')
  await b.ev(`(() => {
    const field = document.querySelector('#pane input[data-name="length"]')
    field.focus()
    field.value = '100'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await b.waitFor('window.__h.state.build?.analysis.size_mm[0] === 100', 10000, 'resized plate')
  await shot('params-light.png')

  await load(needsPrecise, { notice: true })
  await b.click('#tab-features')
  await shot('notice-light.png')

  await load(tpl('flange'))
  await b.click('#tab-features')
  await b.click('#pane .fr:last-child')
  await b.waitFor("document.querySelector('#pane .fr:last-child[aria-selected=true]')", 5000, 'bolt holes')
  await shot('features-light.png')

  await load(example('pipe-clamp'), { theme: 'dark' })
  await b.click('#tab-check')
  await shot('check-dark.png')

  await load(tpl('flange'))
  await b.click('#b-export')
  await b.waitFor("document.querySelector('#ex-format [data-f=\"3mf\"]')", 5000, 'export dialog')
  await b.click('#ex-format [data-f="3mf"]')
  await b.click('#b-ex-make')
  await b.waitFor(`document.getElementById('b-ex-make').textContent.includes('Save as')`, 20000, 'prepared copy')
  await shot('export-light.png')

  await load(example('bracket-two-slots'))
  await b.click('#tab-recipe')
  await shot('recipe-light.png')

  await load(example('pipe-clamp'), { theme: 'dark', w: 420, h: 800, scale: 1 })
  await b.click('#tab-check')
  await shot('narrow-dark.png')
  const bad = b.logs().filter((l) => /EXCEPTION|csp-violation/.test(l))
  if (bad.length) throw new Error('errors in the page: ' + bad.join(' | '))
} finally {
  await b.close()
}
