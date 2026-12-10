// The page calls methods on `view`; without WebGL a stand-in answers them. A method that the page calls but the stand-in lacks made every build fail without WebGL (review of 0.7.0).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { VIEW_METHODS } from '../editor/src/view-methods.js'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
test('every view.method() the page code calls is in VIEW_METHODS (so the stand-in has it) and in the real view', () => {
  const real = read('editor/view.js')
  const returned = real.slice(real.indexOf('\n  return {'))
  const called = new Set()
  for (const f of ['editor/app.js', 'editor/check-ui.js', 'editor/features-ui.js', 'editor/export-dialog.js', 'editor/measuring.js']) for (const m of read(f).matchAll(/\bview\.(\w+)\(/g)) called.add(m[1])
  for (const name of called) {
    if (name === 'info') continue // the stand-in answers info() itself
    assert.ok(VIEW_METHODS.includes(name), `view.${name}() is called but missing from VIEW_METHODS`)
  }
  for (const name of VIEW_METHODS) assert.match(returned, new RegExp(`\\b${name}\\b`), `${name} is not a method of the real view`)
  assert.ok(readdirSync(new URL('../editor/', import.meta.url)).includes('view.js'))
})
