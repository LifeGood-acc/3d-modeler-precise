// The Check tab must not give an all-clear based on missing samples or samples below the chosen limit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { thicknessScan, wallScanVerdict } from '../editor/src/thickness.js'

test('a pending or empty wall scan cannot be a positive result', () => {
  assert.equal(wallScanVerdict(null), 'pending')
  const empty = thicknessScan(new Float32Array(), new Uint32Array())
  assert.equal(empty.sampled, 0)
  assert.equal(wallScanVerdict(empty), 'unknown')
  const openFace = thicknessScan(new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]), new Uint32Array([0, 1, 2]))
  assert.equal(openFace.min, null)
  assert.equal(wallScanVerdict(openFace), 'unknown')
})

test('a skipped wall scan gives no verdict', () => {
  const N = 20000
  const positions = new Float32Array((N + 2) * 3)
  const indices = new Uint32Array(N * 3)
  positions.set([0, 0, 0, 100, 100, 100])
  for (let k = 0; k < N; k++) {
    positions.set([100 - (k / N) * 100, (k / N) * 100, 50 + (k % 7)], (k + 2) * 3)
    indices.set([0, 1, k + 2], k * 3)
  }
  const scan = thicknessScan(positions, indices, { samples: 500 })
  assert.equal(scan.skipped, true)
  assert.equal(scan.sampled, 0)
  assert.equal(wallScanVerdict(scan), 'unknown')
})

test('an isolated thin sample does not falsely report all-clear or change the warning threshold', () => {
  assert.equal(wallScanVerdict({ sampled: 100, min: 0.8, belowCount: 1, belowFraction: 0.01, hint: false }), 'some')
  assert.equal(wallScanVerdict({ sampled: 100, min: 0.8, belowCount: 2, belowFraction: 0.02, hint: false }), 'some')
  assert.equal(wallScanVerdict({ sampled: 100, min: 0.8, belowCount: 3, belowFraction: 0.03, hint: true }), 'warning')
  assert.equal(wallScanVerdict({ sampled: 100, min: 1.5, belowCount: 0, belowFraction: 0, hint: false }), 'clear')
})
