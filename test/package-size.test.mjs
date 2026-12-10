// dev/package-size.mjs (item 1187): the catalog takes no archive or packed binary (.gz) and no link; a raw .wasm passes. The counter-probe is the
// kernel module as the first precise edition shipped it (replicad_single.wasm.gz): it must be a finding.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { measure } from '../dev/package-size.mjs'

const script = fileURLToPath(new URL('../dev/package-size.mjs', import.meta.url))

test('a raw .wasm passes, a .gz kernel and a symbolic link are findings with exit 1, a wrong argument is exit 2', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pkgsize-'))
  try {
    mkdirSync(join(dir, 'editor/vendor/occt'), { recursive: true })
    writeFileSync(join(dir, 'editor/vendor/occt/replicad_single.wasm'), Buffer.alloc(1000))
    writeFileSync(join(dir, 'README.md'), 'x')
    const ok = measure(dir)
    assert.deepEqual(ok.findings, [])
    assert.equal(ok.bytes, 1001)
    assert.equal(spawnSync(process.execPath, [script, dir], { encoding: 'utf8' }).status, 0)
    writeFileSync(join(dir, 'editor/vendor/occt/replicad_single.wasm.gz'), Buffer.alloc(10))
    symlinkSync('README.md', join(dir, 'link.md'))
    const bad = measure(dir)
    assert.deepEqual(bad.findings.map((f) => f.file).sort(), ['editor/vendor/occt/replicad_single.wasm.gz', 'link.md'])
    assert.equal(spawnSync(process.execPath, [script, dir], { encoding: 'utf8' }).status, 1)
    assert.equal(spawnSync(process.execPath, [script, dir, '--bogus'], { encoding: 'utf8' }).status, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
