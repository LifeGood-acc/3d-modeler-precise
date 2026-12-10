#!/usr/bin/env node
// Render the real editor in both themes and measure computed sRGB colours.
//   node dev/e2e-accent.mjs [--shots <dir>]
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './cdp.mjs'

const plate = fileURLToPath(new URL('../editor/templates/plate.3dparam', import.meta.url))
const shotFlag = process.argv.indexOf('--shots')
const shots = shotFlag < 0 ? null : process.argv[shotFlag + 1]
if (shots) mkdirSync(shots, { recursive: true })

const rgb = (colour) => {
  const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(colour)
  assert.ok(match, `expected opaque sRGB, got ${colour}`)
  return match.slice(1).map(Number)
}
const luminance = (colour, brightness = 1) => rgb(colour)
  .map((channel) => Math.min(1, channel * brightness / 255))
  .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
  .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0)
function contrast(label, fg, bg, minimum, brightness = 1) {
  const channels = [luminance(fg, brightness), luminance(bg, brightness)].sort((a, b) => a - b)
  const ratio = (channels[1] + 0.05) / (channels[0] + 0.05)
  assert.ok(ratio >= minimum, `${label}: ${ratio.toFixed(2)} < ${minimum}`)
  console.log(`ok ${label}: ${ratio.toFixed(2)}:1 (${fg} / ${bg}${brightness === 1 ? '' : `, brightness ${brightness}`})`)
}
function emerald(colour) {
  const [red, green, blue] = rgb(colour)
  assert.ok(green > red && green > blue, `expected an emerald tone, got ${colour}`)
}

const browser = await launch()
const css = (selector, property) => browser.ev(
  `getComputedStyle(document.querySelector(${JSON.stringify(selector)}))[${JSON.stringify(property)}]`
)
try {
  for (const theme of ['light', 'dark']) {
    await browser.open(`/h/index.html?file=${encodeURIComponent(plate)}&lang=de&theme=${theme}`)
    await browser.waitFor('window.__h?.state.build && !window.__h.state.noWebgl', 30000, 'geometry')
    assert.equal(await css('html', 'colorScheme'), theme)
    assert.equal(await css('#stage', 'backgroundColor'), theme === 'light' ? 'rgb(236, 238, 241)' : 'rgb(21, 23, 26)')
    assert.equal(await css('#chips .chip.ok', 'color'), theme === 'light' ? 'rgb(30, 122, 69)' : 'rgb(111, 214, 154)')
    await browser.ev('document.documentElement.style.setProperty("--orca-ring", "#2563eb")')
    const tabsBg = await css('#tabs', 'backgroundColor')

    await browser.click('#tab-params')
    await browser.key('ArrowRight')
    assert.ok(await browser.ev('document.activeElement.matches("#tab-features[aria-selected=true]:focus-visible")'))
    const tab = '#tab-features'
    const tabInk = await css(tab, 'color')
    const ring = await css(tab, 'outlineColor')
    emerald(tabInk)
    emerald(ring)
    assert.equal(await css(tab, 'outlineStyle'), 'solid')
    assert.equal(await css(tab, 'outlineWidth'), '2px')
    contrast(`${theme} selected tab text`, tabInk, tabsBg, 4.5)
    contrast(`${theme} tab underline`, await css(tab, 'borderBottomColor'), tabsBg, 3)
    contrast(`${theme} keyboard focus`, ring, tabsBg, 3)
    if (shots) await browser.shot(join(shots, `${theme}-tastaturfokus.png`))

    await browser.click('#pane .fr[data-i="1"]')
    const selected = '#pane .fr[aria-selected=true]'
    const soft = await css(selected, 'backgroundColor')
    emerald(soft)
    contrast(`${theme} selected feature text`, await css(selected, 'color'), soft, 4.5)
    contrast(`${theme} selected feature border`, await css(selected, 'borderTopColor'), soft, 3)
    if (shots) await browser.shot(join(shots, `${theme}-merkmalauswahl.png`))

    await browser.click('#b-export')
    await browser.waitFor('document.querySelector("#b-ex-make")')
    const selectedFormat = '#ex-format [aria-checked=true]'
    await browser.click(selectedFormat)
    const before = await browser.ev(`document.querySelector('${selectedFormat}').dataset.f`)
    await browser.key('ArrowRight')
    assert.ok(await browser.ev(`document.activeElement.matches('${selectedFormat}:focus-visible') && document.activeElement.dataset.f !== ${JSON.stringify(before)}`))
    const dialogBg = await css('.dialog', 'backgroundColor')
    for (const [label, selector] of [['primary action', '#b-ex-make'], ['selected format', selectedFormat]]) {
      const fill = await css(selector, 'backgroundColor')
      const ink = await css(selector, 'color')
      emerald(fill)
      contrast(`${theme} ${label} text`, ink, fill, 4.5)
      contrast(`${theme} ${label} against dialog`, fill, dialogBg, 3)
    }
    contrast(`${theme} export focus against dialog`, await css(selectedFormat, 'outlineColor'), dialogBg, 3)
    if (shots) await browser.shot(join(shots, `${theme}-export.png`))

    const position = await browser.ev('(() => { const r = document.querySelector("#b-ex-make").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()')
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...position })
    await browser.waitFor('document.querySelector("#b-ex-make:hover")')
    const filter = await css('#b-ex-make', 'filter')
    const hoverBrightness = filter === 'none' ? 1 : Number(/^brightness\(([\d.]+)\)$/.exec(filter)?.[1])
    assert.ok(Number.isFinite(hoverBrightness), `unhandled hover filter: ${filter}`)
    contrast(`${theme} primary action hover text`, await css('#b-ex-make', 'color'), await css('#b-ex-make', 'backgroundColor'), 4.5, hoverBrightness)
    await browser.key('Escape')
    assert.ok(await browser.ev('!document.querySelector(".dialog") && document.activeElement.id === "b-export"'))
    assert.ok(!browser.logs().some((line) => /EXCEPTION|csp-violation|rejection/.test(line)), 'browser errors or CSP violations')
  }
} finally {
  await browser.close()
}
