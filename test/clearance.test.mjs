// Metric clearance holes: the picker writes only a number into the existing `d`; the one table (editor/src/clearance.js) is read by the form and by these tests.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { CLEARANCE_MM, CLEARANCE_SIZES, CLEARANCE_SERIES, DEFAULT_SERIES, clearanceFor, matchSize, presetEdit, seriesEdit } from '../editor/src/clearance.js'
import { STRINGS } from '../editor/src/strings.js'
import { newFeature } from '../editor/src/features.js'
import { parseRecipe, planRecipe } from '../editor/src/recipe.js'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const recipe = (d) => ({ format: '3dparam', version: 1, params: { bore: 5 }, features: [{ type: 'box', size: [40, 40, 10] }, { type: 'hole', name: 'bore', d, depth: 'through', at: [5, 5, 0] }] })
const PATH = ['features', 1, 'd']

test('the table has the nine agreed sizes in three series, with growing positive diameters above the nominal size', () => {
  assert.deepEqual(CLEARANCE_SIZES, ['M1.6', 'M2', 'M3', 'M4', 'M5', 'M6', 'M8', 'M10', 'M12'])
  assert.deepEqual(CLEARANCE_SERIES, ['fine', 'medium', 'coarse'])
  assert.equal(DEFAULT_SERIES, 'medium')
  for (const size of CLEARANCE_SIZES) {
    const [a, b, c] = CLEARANCE_MM[size]
    assert.ok(a >= parseFloat(size.slice(1)) && a <= b && b <= c, size)
  }
})

test('every selectable size and series gives its table number, and only d changes (the recipe keeps its form)', () => {
  const r = recipe(3)
  for (const size of CLEARANCE_SIZES) {
    CLEARANCE_SERIES.forEach((series, k) => {
      const res = presetEdit(r, PATH, size, series)
      assert.equal(res.kind, 'commit', `${size} ${series}`)
      assert.equal(res.recipe.features[1].d, CLEARANCE_MM[size][k])
      assert.equal(typeof res.recipe.features[1].d, 'number')
      // same keys everywhere, same other values: the saved text differs only in the number of d
      const back = JSON.parse(JSON.stringify(res.recipe))
      back.features[1].d = 3
      assert.equal(JSON.stringify(back), JSON.stringify(r), `${size} ${series}`)
      assert.deepEqual(Object.keys(res.recipe.features[1]), Object.keys(r.features[1]))
      assert.doesNotThrow(() => planRecipe(parseRecipe(JSON.stringify(res.recipe))), `${size} ${series} is a valid recipe`)
    })
  }
  assert.equal(r.features[1].d, 3, 'the input is not changed')
})

test('a new hole picked by size keeps the form of a new step (type, d, depth)', () => {
  const r = { format: '3dparam', version: 1, features: [{ type: 'box', size: [20, 20, 5] }, newFeature('hole')] }
  const res = presetEdit(r, PATH, 'M6')
  assert.deepEqual(res.recipe.features[1], { type: 'hole', d: 6.6, depth: 'through' })
})

test('free numbers and expressions are never overwritten: no match, no edit on a series change, choosing "free" or an unknown size does nothing', () => {
  for (const d of ['bore', 'bore + 0.2', '4.4', 4.4, 3.3]) {
    const r = recipe(d)
    assert.equal(matchSize(d, 'medium'), '', String(d))
    for (const a of CLEARANCE_SERIES) for (const b of CLEARANCE_SERIES) assert.equal(seriesEdit(r, PATH, a, b).kind, 'none', `${d} ${a}->${b}`)
  }
  const r = recipe(4.5)
  assert.equal(presetEdit(r, PATH, '').kind, 'none')
  assert.equal(presetEdit(r, PATH, 'M99').kind, 'none')
  assert.equal(presetEdit(r, PATH, '__proto__').kind, 'none')
  assert.equal(presetEdit(r, PATH, 'M4', 'tight').kind, 'none')
  assert.equal(clearanceFor('M4', 'tight'), undefined)
})

test('a table value follows the series: M4 medium 4.5 becomes 4.3 fine and 4.8 coarse; the matching finds every table value back', () => {
  const r = recipe(4.5)
  assert.equal(matchSize(4.5, 'medium'), 'M4')
  assert.equal(seriesEdit(r, PATH, 'medium', 'fine').recipe.features[1].d, 4.3)
  assert.equal(seriesEdit(r, PATH, 'medium', 'coarse').recipe.features[1].d, 4.8)
  for (const size of CLEARANCE_SIZES) for (const series of CLEARANCE_SERIES) assert.equal(matchSize(clearanceFor(size, series), series), size)
})

test('the table is written once: no other file of the page has a second copy, and its source line is next to it', () => {
  const files = ['editor/app.js', 'editor/features-ui.js', ...readdirSync(new URL('../editor/src/', import.meta.url)).filter((f) => f.endsWith('.js') && f !== 'clearance.js').map((f) => 'editor/src/' + f)]
  for (const f of files) assert.ok(!/'M1\.6'|\bM12\b/.test(read(f)), `${f} must not carry its own size table`)
  assert.match(read('editor/features-ui.js'), /from '\.\/src\/clearance\.js'/, 'the form reads the table')
  const src = read('editor/src/clearance.js')
  assert.ok(src.indexOf('Albany County Fasteners') > 0 && src.indexOf('Albany County Fasteners') < src.indexOf('CLEARANCE_MM = {'), 'the source stands above the table')
  assert.match(src, /NOT checked against the text of the standard/)
})

test('texts: every key the picker uses is there in German and English, and the page claims no standard', () => {
  const keys = ['f_clear', 'f_clear_free', 'f_series', 'f_clear_note', ...CLEARANCE_SERIES.map((k) => 'series_' + k)]
  for (const lang of ['de', 'en']) {
    for (const k of keys) assert.ok(typeof STRINGS[lang][k] === 'string' && STRINGS[lang][k].length > 0, `${lang}: ${k}`)
    for (const k of keys) assert.ok(!/ISO|DIN|norm/i.test(STRINGS[lang][k]), `${lang}: ${k} claims a standard`)
  }
  assert.match(STRINGS.de.f_clear_note, /Durchgangsloch für \{size\}, \{series\}/)
})
