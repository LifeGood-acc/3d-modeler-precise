// Select test files explicitly; unlike shell globs, this also works with Windows npm.
import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const files = readdirSync(join(root, 'test')).filter((name) => name.endsWith('.test.mjs')).sort()
if (!files.length) throw new Error('No test files found')
const result = spawnSync(process.execPath, ['--test', ...files.map((name) => join('test', name))], { cwd: root, stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
