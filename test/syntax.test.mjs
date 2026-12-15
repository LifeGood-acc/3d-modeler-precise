// The browser files (app.js, features-ui.js, ...) are not loaded by the unit tests: a typo there passed 106 green tests once. Parse every one.
// One child process parses them all (vm.SourceTextModule: parse only, nothing runs), instead of one `node --check` per file.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

// every .js/.mjs under editor/ (except the vendored libraries), tools/ and dev/: a new folder is covered without a change here
const walk = (d) => readdirSync(new URL(`../${d}/`, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' ? [] : walk(`${d}/${e.name}`)) : /\.m?js$/.test(e.name) ? [`${d}/${e.name}`] : []))
// lite/ is the small edition's overlay (only in the full tree): a typo there would show only after the small package is built
const files = ['editor', 'tools', 'dev', 'lite'].filter((d) => existsSync(new URL(`../${d}/`, import.meta.url))).flatMap(walk)
const parser = `
const vm = require('node:vm'), fs = require('node:fs')
const out = {}
for (const f of process.argv.slice(1)) {
  let src = fs.readFileSync(f === 'stdin-fixture' ? 0 : f, 'utf8')
  if (src.startsWith('#!')) src = '//' + src // a script line is not module syntax
  try { new vm.SourceTextModule(src, { identifier: f }); out[f] = '' } catch (e) { out[f] = String(e.message) }
}
process.stdout.write(JSON.stringify(out))
`
const root = new URL('../', import.meta.url).pathname
const result = JSON.parse(execFileSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', '-e', parser, ...files.map((f) => root + f)], { encoding: 'utf8', maxBuffer: 1e7 }))
for (const f of files) {
  test(`syntax: ${f}`, () => assert.equal(result[root + f], '', `${f}: ${result[root + f]}`))
}
test('the walk finds the known files, including editor/src and editor/shared', () => {
  for (const f of ['editor/app.js', 'editor/src/hold-load.js', 'editor/shared/export.js', 'tools/3dparam.mjs', 'dev/e2e-m4.mjs']) assert.ok(files.includes(f), f)
  assert.ok(!files.some((f) => f.includes('/vendor/')))
})
test('the parser can fail: a missing bracket is reported (the check is not blind)', () => {
  const bad = execFileSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', '-e', parser, 'stdin-fixture'], { encoding: 'utf8', input: 'export const a = (1 + \n' })
  assert.match(JSON.parse(bad)['stdin-fixture'], /.+/)
})
