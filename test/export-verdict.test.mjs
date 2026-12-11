// The export dialog refuses a copy only when the Save dialog would (over 64 MiB), and the open limit depends on the format.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { exportVerdict } from '../editor/src/exports.js'

const MiB = 1024 * 1024
test('a binary format between 50 and 64 MiB opens, OBJ over 50 MiB does not, over 64 MiB is too large', () => {
  assert.equal(exportVerdict(60 * MiB, 'file', 'glb'), 'opens')
  assert.equal(exportVerdict(60 * MiB, 'file', 'obj'), 'no-open')
  assert.equal(exportVerdict(70 * MiB, 'file', 'glb'), 'too-large')
  assert.equal(exportVerdict(70 * MiB, 'image', 'png'), 'too-large')
})
test('the dialog asks exportVerdict with the format and reads the string result', () => {
  const src = readFileSync(fileURLToPath(new URL('../editor/export-dialog.js', import.meta.url)), 'utf8')
  assert.match(src, /exportVerdict\(bytes\.length, kind, format\)/)
  assert.match(src, /=== 'too-large'/)
  assert.doesNotMatch(src, /verdict\.save/)
})
