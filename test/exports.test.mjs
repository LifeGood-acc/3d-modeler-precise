// The pure parts of the export dialog (src/exports.js): saved choices are checked against their lists, names, the size guess.
import test from 'node:test'
import assert from 'node:assert/strict'
import { exportChoices, mediaName, estimateImage, exportName, IMAGE_SIZES, FILM_SIZES, FILM_SECONDS, EXPORT_KINDS } from '../editor/src/exports.js'
import { prefsFromStore } from '../editor/src/prefs.js'

test('exportChoices: defaults for nothing, for rubbish and for prototype keys', () => {
  const d = { kind: 'file', format: '3mf', imageSize: 0, imageClear: false, filmSeconds: 8, filmSize: 720 }
  for (const bad of [undefined, null, 5, 'x', [], {}, { exportKind: 'x', exportFormat: 'zip', imageSize: 3000, imageClear: 'yes', filmSeconds: 99, filmSize: '720' }, { __proto__: { exportKind: 'film' } }, { exportKind: 'constructor', exportFormat: 'toString' }]) assert.deepEqual(exportChoices(bad), d, JSON.stringify(bad))
})
test('exportChoices: every listed value is taken, and only those', () => {
  for (const kind of EXPORT_KINDS) assert.equal(exportChoices({ exportKind: kind }).kind, kind)
  for (const v of IMAGE_SIZES) assert.equal(exportChoices({ imageSize: v }).imageSize, v)
  for (const v of FILM_SIZES) assert.equal(exportChoices({ filmSize: v }).filmSize, v)
  for (const v of FILM_SECONDS) assert.equal(exportChoices({ filmSeconds: v }).filmSeconds, v)
  assert.equal(exportChoices({ exportFormat: 'step' }).format, 'step')
  assert.equal(exportChoices({ imageClear: true }).imageClear, true)
})
test('saved preferences keep the export choices only as plain values', () => {
  const saved = { exportKind: 'film', exportFormat: 'stl', imageSize: 2048, imageClear: true, filmSeconds: 4, filmSize: 480 }
  assert.deepEqual(prefsFromStore(JSON.stringify(saved)), saved)
  assert.deepEqual(prefsFromStore(JSON.stringify({ exportKind: { a: 1 }, imageSize: '5', filmSize: null, imageClear: 1 })), {})
})
test('file names: the recipe file or recipe name, unsafe characters out, the extension by kind', () => {
  assert.equal(mediaName('Plate.3dparam', 'x', 'image'), 'Plate.png')
  assert.equal(mediaName('', 'Gear blank', 'film'), 'Gear blank.webm')
  assert.equal(mediaName('a/b:c.3dparam', '', 'image'), 'a-b-c.png')
  assert.equal(mediaName('', '', 'film'), 'model.webm')
  assert.equal(exportName('P.3dparam', '', 'stl'), 'P.stl')
})
test('estimateImage: grows with the pixels, 0.4 bytes per pixel', () => {
  assert.equal(estimateImage(1000, 1000), 400000)
  assert.ok(estimateImage(2048, 1024) > estimateImage(1024, 512) * 3.9)
})
