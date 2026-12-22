// The assembly was added under a budget: no new library, no new rights, at most half a MiB more than the last release before it (Orca allows a plugin 50 MiB
// and a WebAssembly file 16 MiB; large packages can wait for a review of the catalog). Raise a number here on purpose, with the reason in the changelog.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const manifest = JSON.parse(readFileSync(join(root, 'orca-plugin.json'), 'utf8'))
const BEFORE = { '3d-modeler-precise': 30_988_689, '3d-modeler': 6_404_559 } // tracked bytes of 0.17.1 and 0.15.1
const BUDGET = 512 * 1024

test('no rights beyond a sandboxed page', () => {
  assert.equal(manifest.execution, 'sandboxed-ui')
  assert.deepEqual(manifest.capabilities, [])
})
test('the package stays within its budget, and so does every WebAssembly file', { skip: !existsSync(join(root, '.git')) && 'needs the Git checkout (the package is what Git tracks)' }, () => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean).filter((f) => existsSync(join(root, f)))
  const size = (f) => statSync(join(root, f)).size
  const total = files.reduce((n, f) => n + size(f), 0)
  assert.ok(BEFORE[manifest.id], manifest.id)
  assert.ok(total <= BEFORE[manifest.id] + BUDGET, `${total} bytes, ${total - BEFORE[manifest.id]} more than before; the budget is ${BUDGET}`)
  for (const f of files.filter((x) => x.endsWith('.wasm'))) assert.ok(size(f) <= 15 * 1024 * 1024, `${f}: ${size(f)}`)
})
