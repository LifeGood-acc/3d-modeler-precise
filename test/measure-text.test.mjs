// The shared measuring tool asks for text keys; every one must be answered in German and English (modeler texts, then the viewers' tables), and the
// shared code's own formulas are checked against known numbers (the tool is the viewers', the numbers are plain geometry).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { measureT, MEASURE_MODES, tablesFor } from '../editor/src/measure-text.js'
import { computeMeasure } from '../editor/shared/measure-store.js'
import { angleAt, circleThrough } from '../editor/shared/measure.js'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

test('every text key the shared measuring code asks for exists in German and English', () => {
  const keys = new Set()
  for (const f of ['measure-three.js', 'measure-ui.js', 'measure-wire.js', 'measure-store.js']) for (const m of read('editor/shared/' + f).matchAll(/\bt\(\s*['"`]([a-z_0-9]+)['"`]/g)) keys.add(m[1])
  for (const k of [...keys]) if (k.endsWith('_')) keys.delete(k) // a prefix: the keys behind it are added by mode below
  for (const mode of MEASURE_MODES) keys.add('ms_hint_' + mode)
  for (const lang of ['de', 'en']) {
    const T = measureT(lang)
    const missing = [...keys].filter((k) => T(k) === k)
    assert.deepEqual(missing, [], `${lang}: keys nobody answers`)
  }
  assert.ok(keys.size > 40, 'the scan found the keys (' + keys.size + ')')
})
test('our own measuring texts exist in both languages and the modes are the five of the tool', () => {
  assert.deepEqual(MEASURE_MODES, ['distance', 'angle', 'circle', 'edge', 'chain'])
  for (const lang of ['de', 'en']) {
    const T = measureT(lang)
    for (const m of MEASURE_MODES) assert.notEqual(T('meas_mode_' + m), 'meas_mode_' + m)
    for (const k of ['meas_btn', 'meas_tip', 'meas_bar', 'meas_done', 'meas_finish_chain', 'tab_measure', 'm_distance', 'm_delta', 'part_selected', 'part_fit']) assert.notEqual(T(k), k, `${lang} ${k}`)
  }
  assert.equal(measureT('de')('part_selected', { name: 'Deckel' }), 'Teil „Deckel“ gewählt')
  assert.ok(tablesFor('xx').length === 4, 'an unknown language falls back to English')
})
test('known numbers: distance, angle, circle through three points (plain geometry of the shared tool)', () => {
  const d = computeMeasure({ kind: 'distance', pts: [[0, 0, 0], [30, 40, 0]] })
  assert.ok(d.ok && Math.abs(d.value - 50) < 1e-9)
  assert.deepEqual(d.delta.map((v) => Math.abs(v)), [30, 40, 0])
  assert.ok(Math.abs(angleAt([1, 0, 0], [0, 0, 0], [0, 1, 0]) - 90) < 1e-9)
  const c = circleThrough([5, 0, 0], [0, 5, 0], [-5, 0, 0])
  assert.ok(c && Math.abs(c.radius * 2 - 10) < 1e-9, 'diameter of a circle of radius 5')
})
