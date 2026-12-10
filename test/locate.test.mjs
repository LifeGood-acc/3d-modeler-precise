import test from 'node:test'
import assert from 'node:assert/strict'
import { indexJson, locatePath, locateError, findJsonError, lineCol, EXPECTED_EN } from '../editor/src/locate.js'
import { parseRecipe, planRecipe, RecipeError } from '../editor/src/recipe.js'
import { STRINGS } from '../editor/src/strings.js'

const text = `{
  "format": "3dparam",
  "version": 1,
  "params": { "a": 1, "b": "a*2" },
  "features": [
    { "type": "box", "size": ["a", "b", 3] },
    { "type": "hole", "d": "nope" }
  ]
}
`
test('a path is found at its line and column; the key is preferred; an unknown path falls back to the nearest parent', () => {
  const b = locatePath(text, 'params.b')
  assert.equal(b.line, 4)
  assert.equal(b.offset, text.indexOf('"b"'))
  assert.equal(text.slice(b.offset, b.offset + 3), '"b"', 'the key, not the value')
  assert.equal(locatePath(text, 'features[1].d').line, 7)
  assert.equal(locatePath(text, 'features[0].size[1]').line, 6)
  assert.equal(locatePath(text, 'features[1].zzz').path, 'features[1]')
  assert.equal(locatePath(text, 'nothing').path, '', 'the root as a last resort')
  assert.equal(locatePath('', 'a').offset, 0)
  assert.deepEqual(lineCol('a\nbc', 3), { line: 2, column: 2 })
})
test('a plan error is placed at the field that caused it', () => {
  let err
  try {
    planRecipe(parseRecipe(text))
  } catch (e) {
    err = e
  }
  assert.ok(err instanceof RecipeError)
  const at = locateError(text, err)
  assert.equal(at.line, 7)
  assert.equal(text.slice(at.offset, at.offset + 3), '"d"')
})
test('JSON syntax errors: the first bad position and what was expected', () => {
  for (const [t, key] of [['{\n "a": ,}', 'value'], ['{"a":1,}', 'key'], ['[1,2', 'comma-bracket'], ['{"a" 1}', 'colon'], ['{"a":"x', 'quote'], ['{"a":1} x', 'end'], ['', 'value']]) assert.equal(findJsonError(t).expected, key, t)
  assert.equal(findJsonError(text), null)
  assert.equal(findJsonError('{"a":[1,{"b":null}],"c":true,"d":-1.5e3}'), null)
  const e = new RecipeError('x', { code: 'json' })
  assert.equal(locateError('{\n  "a": 1,\n  "b": ,\n}', e).line, 3)
  for (const k of Object.keys(EXPECTED_EN)) for (const lang of ['de', 'en']) assert.ok(STRINGS[lang]['jx_' + k], `${lang} jx_${k}`)
})
test('the index survives hostile text without throwing', () => {
  for (const t of ['{', '[[[[', '{"a":', '"', '{"a":"\\', '\u0000', '{"a":{"b":[1,2,{"c"']) assert.doesNotThrow(() => indexJson(t))
  assert.doesNotThrow(() => indexJson('['.repeat(5000)))
  assert.doesNotThrow(() => findJsonError('['.repeat(5000)))
})
