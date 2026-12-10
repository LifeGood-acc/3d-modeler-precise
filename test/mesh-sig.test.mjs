import test from 'node:test'
import assert from 'node:assert/strict'
import { meshSignature } from '../editor/src/mesh-sig.js'

test('the same coordinates give the same fingerprint, one moved vertex gives another (review of 0.11.0: volume, size and triangle count missed moved holes)', () => {
  const a = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0, 5, 5, 5])
  assert.equal(meshSignature(a), meshSignature(new Float32Array(a)))
  assert.equal(meshSignature(a), meshSignature(Array.from(a)), 'a plain array too')
  const b = new Float32Array(a)
  b[11] = 5.0001
  assert.notEqual(meshSignature(a), meshSignature(b))
  const c = new Float32Array(a.length + 3)
  c.set(a)
  assert.notEqual(meshSignature(a), meshSignature(c), 'a different length')
})
test('a view into a bigger buffer is read from its own offset', () => {
  const big = new Float32Array([9, 9, 1, 2, 3, 9])
  assert.equal(meshSignature(big.subarray(2, 5)), meshSignature(new Float32Array([1, 2, 3])))
})
