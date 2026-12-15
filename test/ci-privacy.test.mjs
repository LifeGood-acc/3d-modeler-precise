import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('CI checks the complete published Git history and requires the same source as the merge result', () => {
  const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  assert.match(workflow, /^\s+fetch-depth: 0\s*$/m)
  assert.match(workflow, /ref: \$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/)
  assert.match(workflow, /git -C \.\.\/merge-result rev-parse/)
  assert.match(workflow, /exit 1/)
  assert.match(workflow, /^\s+run: npm run privacy\s*$/m)
})
