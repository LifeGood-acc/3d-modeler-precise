#!/usr/bin/env node
// Compare the temporary part highlight and the unmarked exports in the real editor.
//   node dev/e2e-selection.mjs [--shots <dir>]
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './cdp.mjs'

const enclosure = fileURLToPath(new URL('../editor/templates/enclosure.3dparam', import.meta.url))
const shotFlag = process.argv.indexOf('--shots')
const shots = shotFlag < 0 ? null : process.argv[shotFlag + 1]
if (shots) mkdirSync(shots, { recursive: true })

const browser = await launch()
const part = '#part-row-0'
const preview = () => browser.ev(`(() => {
  const { view } = window.__h
  const meshes = view.host().modelRoot.children.filter((child) => child.isMesh)
  const base = meshes.find((child) => child.material.isMeshStandardMaterial)
  const cover = meshes.find((child) => child.material.isMeshBasicMaterial)
  return {
    selected: view.info().selected,
    pressed: document.querySelector('#part-row-0').getAttribute('aria-pressed'),
    material: { id: base.material.uuid, colour: base.material.color.getHexString() },
    cover: cover ? { id: cover.uuid, colour: '#' + cover.material.color.getHexString(), visible: cover.visible } : null,
    accent: getComputedStyle(document.getElementById('gl')).getPropertyValue('--on').trim()
  }
})()`)
const checkCover = (state) => {
  assert.equal(state.selected, 0)
  assert.equal(state.pressed, 'true')
  assert.equal(state.cover?.colour, state.accent)
  assert.equal(state.cover.visible, true)
}
const shot = async (name) => {
  if (!shots) return
  await browser.waitFor('document.getElementById("toast").hidden', 6000, 'selection toast dismissed')
  await browser.ev('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
  await browser.shot(join(shots, name + '.png'))
}
const save = async (kind, shotName) => {
  await browser.click('#b-export')
  await browser.click(`#ex-kind [data-v="${kind}"]`)
  if (kind === 'file') await browser.click('#ex-format [data-v="glb"]')
  if (shotName) await shot(shotName)
  await browser.click('#b-ex-make')
  await browser.waitFor('document.getElementById("b-ex-make").textContent === "Save file…"', 20000, 'export generated')
  await browser.ev('window.__saved = null')
  await browser.click('#b-ex-make')
  await browser.waitFor('window.__saved && !document.getElementById("b-ex-make").disabled', 5000, 'export saved')
  const data = await browser.ev(kind === 'file' ? `(() => {
    let bytes = ''
    for (const byte of new Uint8Array(window.__savedData)) bytes += String.fromCharCode(byte)
    return btoa(bytes)
  })()` : `(async () => {
    const bitmap = await createImageBitmap(new Blob([window.__savedData], { type: 'image/png' }))
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
    context.drawImage(bitmap, 0, 0)
    const rgba = context.getImageData(0, 0, bitmap.width, bitmap.height).data
    const digest = await crypto.subtle.digest('SHA-256', rgba)
    return { width: bitmap.width, height: bitmap.height, hash: Array.from(new Uint8Array(digest)) }
  })()`)
  await browser.key('Escape')
  assert.ok(await browser.ev('!document.querySelector(".dialog")'))
  return data
}

try {
  await browser.open(`/h/index.html?file=${encodeURIComponent(enclosure)}&lang=en&theme=light`)
  await browser.waitFor('window.__h?.state.build?.partList?.length === 2 && !window.__h.state.noWebgl', 30000, 'two rendered parts')
  await browser.click('#tab-check')
  const light = await preview()
  assert.equal(light.cover, null)
  await shot('light-unselected')

  const glb = Buffer.from(await save('file'), 'base64')
  assert.equal(glb.toString('ascii', 0, 4), 'glTF')
  const gltf = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  assert.deepEqual(gltf.meshes.map((mesh) => mesh.name), ['Tub', 'Lid'])
  // Both kernels assign the model colour #B0B8C4. GLB stores it in linear sRGB.
  const expectedColour = [176, 184, 196].map((channel) => ((channel / 255 + 0.055) / 1.055) ** 2.4)
  for (const { primitives: [primitive] } of gltf.meshes) {
    assert.deepEqual(gltf.materials[primitive.material].pbrMetallicRoughness.baseColorFactor, [...expectedColour, 1])
  }
  const lightPng = await save('image')

  await browser.click(part)
  const picked = await preview()
  checkCover(picked)
  assert.deepEqual(picked.material, light.material)
  await shot('light-selected')
  assert.deepEqual(Buffer.from(await save('file', 'light-export'), 'base64'), glb)
  assert.deepEqual(await save('image'), lightPng)
  checkCover(await preview())
  console.log('ok light: GLB bytes, both glTF material colours and decoded PNG pixels are unchanged by selection')

  await browser.ev('window.__theme("dark")')
  const darkPicked = await preview()
  checkCover(darkPicked)
  assert.notEqual(darkPicked.cover.colour, picked.cover.colour)
  assert.equal(darkPicked.cover.id, picked.cover.id)
  assert.equal(darkPicked.material.id, light.material.id)
  await shot('dark-selected')
  assert.deepEqual(Buffer.from(await save('file', 'dark-export'), 'base64'), glb)
  const darkPng = await save('image')
  checkCover(await preview())

  await browser.click(part)
  const dark = await preview()
  assert.equal(dark.selected, -1)
  assert.equal(dark.pressed, 'false')
  assert.equal(dark.cover, null)
  assert.deepEqual(dark.material, darkPicked.material)
  await shot('dark-unselected')
  assert.deepEqual(await save('image'), darkPng)
  console.log('ok dark: deselection removes the cover, restores the view and leaves GLB colours and PNG pixels unchanged')

  await browser.click(part)
  await browser.ev('window.__theme("light")')
  checkCover(await preview())
  await browser.click(part)
  assert.deepEqual(await preview(), light)
  console.log('ok theme round trip: active cover follows the theme and the original light material is restored')
  assert.ok(!browser.logs().some((line) => /EXCEPTION|csp-violation|rejection/.test(line)), 'browser errors or CSP violations')
} finally {
  await browser.close()
}
