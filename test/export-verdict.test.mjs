// The export dialog refuses a copy only when the Save dialog would (over 64 MiB); a tab opens a copy up to 50 MiB, whatever the format.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { exportVerdict } from '../editor/src/exports.js'

const MiB = 1024 * 1024
test('every format opens in a tab up to 50 MiB, a copy over 50 MiB is saved but not opened, over 64 MiB is too large', () => {
  // measured in the Orca window on 11 Dec 2026: a binary STL of 54.9 MB is refused by the tab, one of 45 MB opens
  for (const f of ['obj', 'glb', 'glbc', 'stl', 'ply', '3mf']) {
    assert.equal(exportVerdict(45 * MiB, 'file', f), 'opens', f)
    assert.equal(exportVerdict(Math.round(54.9 * 1000 * 1000), 'file', f), 'no-open', f)
    assert.equal(exportVerdict(60 * MiB, 'file', f), 'no-open', f)
    assert.equal(exportVerdict(70 * MiB, 'file', f), 'too-large', f)
  }
  assert.equal(exportVerdict(60 * MiB, 'image', 'png'), 'no-open')
  assert.equal(exportVerdict(70 * MiB, 'image', 'png'), 'too-large')
  assert.equal(exportVerdict(60 * MiB, 'film', 'webm'), 'no-open')
})
test('the limits are exact: 50 MiB opens, one byte more does not, the Save limit is 64 MiB - 8192 bytes: that still passes, one byte more and 64 MiB are refused', () => {
  for (const f of ['obj', 'glb', 'stl']) {
    assert.equal(exportVerdict(50 * MiB, 'file', f), 'opens', f)
    assert.equal(exportVerdict(50 * MiB + 1, 'file', f), 'no-open', f)
    assert.equal(exportVerdict(64 * MiB - 8192, 'file', f), 'no-open', f)
    assert.equal(exportVerdict(64 * MiB - 8191, 'file', f), 'too-large', f)
    assert.equal(exportVerdict(64 * MiB, 'file', f), 'too-large', f)
  }
})
test('the dialog asks exportVerdict with the format and reads the string result', () => {
  const src = readFileSync(fileURLToPath(new URL('../editor/export-dialog.js', import.meta.url)), 'utf8')
  assert.match(src, /exportVerdict\(bytes\.length, kind, format\)/)
  assert.match(src, /=== 'too-large'/)
  assert.doesNotMatch(src, /verdict\.save/)
})
