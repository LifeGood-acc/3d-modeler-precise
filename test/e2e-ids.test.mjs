// The browser tests (dev/e2e-*.mjs) name elements by id. An id that the page no longer has made 3 e2e runs fail only when somebody ran them (the "Maße" button became
// "Messen"). This test, which runs everywhere, checks that every id an e2e script asks for is written somewhere in the page code.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')
const pageCode = ['editor/index.html', ...readdirSync(new URL('editor/', root)).filter((f) => f.endsWith('.js')).map((f) => 'editor/' + f), ...readdirSync(new URL('editor/src/', root)).map((f) => 'editor/src/' + f), ...readdirSync(new URL('editor/shared/', root)).filter((f) => f.endsWith('.js')).map((f) => 'editor/shared/' + f)].map(read).join('\n')

// ids that the page builds from names (form fields of a step, the fields of the New dialog): only their prefix can be looked up
const DYNAMIC = /^(?:ff-|np-|card-|part-row-)/
/** The ids a script asks for: getElementById('x'), '#x' in a selector, and the .click('#x') helper. */
export function idsAskedFor(text) {
  const ids = new Set()
  for (const m of text.matchAll(/getElementById\('([\w-]+)'\)/g)) ids.add(m[1])
  for (const m of text.matchAll(/['"`]#([a-z][\w-]*)[ '"`\[.:]/g)) ids.add(m[1])
  return ids
}
test('every id the e2e scripts ask for exists in the page code', () => {
  const missing = []
  for (const f of readdirSync(new URL('dev/', root)).filter((n) => /^e2e-.*\.mjs$/.test(n))) {
    for (const id of idsAskedFor(read('dev/' + f))) {
      const prefix = id.match(DYNAMIC)?.[0]
      if (!pageCode.includes(id) && !(prefix && pageCode.includes(prefix))) missing.push(`${f}: #${id}`)
    }
  }
  assert.deepEqual(missing, [], 'rename the id in the e2e script too (or the page)')
})
test('the scan itself finds ids (it is not an empty loop)', () => {
  const found = idsAskedFor(read('dev/e2e-keys.mjs'))
  assert.ok(found.has('b-surface') && found.has('b-look') && found.size >= 8, [...found].join())
  assert.deepEqual([...idsAskedFor(`document.getElementById('gone-id'); b.click('#gone-id2 button')`)].sort(), ['gone-id', 'gone-id2'])
})
