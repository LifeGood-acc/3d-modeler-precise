// The panel holds its load event until the first build ends (src/hold-load.js), tested against a small stand-in for the document.
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdLoad } from '../editor/src/hold-load.js'

const makeDoc = () => {
  const log = []
  const doc = {
    log,
    createElement: () => ({ hidden: false, contentDocument: { open: () => log.push('open'), close: () => log.push('close') }, remove: () => log.push('remove') }),
    body: { append: () => log.push('append') }
  }
  return doc
}
test('a hold opens a child document and release closes it once, also when called again', () => {
  const d = makeDoc()
  const h = holdLoad(d, 60000)
  assert.deepEqual(d.log, ['append', 'open'])
  h.release()
  h.release()
  assert.deepEqual(d.log, ['append', 'open', 'close', 'remove'])
})
test('the time limit releases a hold that nobody released', async () => {
  const d = makeDoc()
  holdLoad(d, 20)
  await new Promise((r) => setTimeout(r, 60))
  assert.deepEqual(d.log, ['append', 'open', 'close', 'remove'])
})
test('a second hold first releases the one before (no orphan frame); the old timer does not touch the new hold', async () => {
  const d = makeDoc()
  holdLoad(d, 30)
  const second = holdLoad(d, 60000)
  assert.deepEqual(d.log, ['append', 'open', 'close', 'remove', 'append', 'open'])
  await new Promise((r) => setTimeout(r, 70))
  assert.deepEqual(d.log.slice(6), [], 'the first timer was cleared')
  second.release()
})
test('without a usable frame the hold does nothing and does not throw', () => {
  const doc = { createElement: () => ({ contentDocument: null, remove() {} }), body: { append() {} } }
  const h = holdLoad(doc, 10)
  assert.doesNotThrow(() => h.release())
})
