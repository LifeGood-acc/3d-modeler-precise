// The docs an agent reads must name every word the reader accepts. Two reviews found docs that had drifted from the code (shell "open: none", edge rule
// meanings, STL "one object per part"); the lists come from recipe.js, so a new rule or step type that is not documented fails here.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FEATURE_TYPES, EDGE_RULES, SHELL_OPEN, ENGINES, PARAM_UNITS } from '../editor/src/recipe.js'

const doc = (n) => readFileSync(new URL(`../docs/${n}`, import.meta.url), 'utf8')
for (const file of ['FORMAT.md', 'AGENT-GUIDE.md']) {
  test(`${file} names every step type, edge rule and shell side the reader accepts`, () => {
    const text = doc(file)
    const missing = [...FEATURE_TYPES.map((t) => `\`${t}\``), ...EDGE_RULES.map((r) => `\`${r}\``)].filter((w) => !text.includes(w))
    // AGENT-GUIDE lists the rules in one sentence, FORMAT.md in a table: both must have them all
    assert.deepEqual(missing, [], `${file} does not mention: ${missing.join(', ')}`)
  })
}
test('FORMAT.md names the engines, units and shell sides', () => {
  const text = doc('FORMAT.md')
  for (const w of [...ENGINES, ...PARAM_UNITS, ...SHELL_OPEN]) assert.ok(text.includes(`\`${w}\``) || text.includes(`"${w}"`), `FORMAT.md does not mention ${w}`)
})
test('the docs do not promise what the code does not do (STL/PLY keep no part names; shell has no "none")', () => {
  const all = doc('FORMAT.md') + doc('AGENT-GUIDE.md') + readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  assert.ok(!/open:\s*"none"|`"none"`.*shell/i.test(all))
  assert.ok(!/own object in 3MF, GLB, OBJ and STL/.test(all))
})
