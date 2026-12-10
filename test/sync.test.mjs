// The bridge to an agent: it writes the file, the editor takes the change; with Orca's own test kit (mockEditorHost) when `orca plugin test` runs it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openRecipeDocument } from '../editor/src/doc-sync.js'
import { stringifyRecipe, setParam } from '../editor/src/params.js'
import { parseRecipe } from '../editor/src/recipe.js'
import { diffRecipes, describeItems } from '../editor/src/diff.js'
import { t } from '../editor/src/strings.js'
import { stubEditorHost } from './orca-stub.mjs'
import { tplText } from './helpers.mjs'

let kit = null
try {
  kit = await import('orca/testing')
} catch {
  // plain `node --test` has no such module; `orca plugin test` does
}
const plate = tplText('plate')
const recipe = () => parseRecipe(plate)
// every scenario runs against the stand-in always, and against Orca's own kit when `orca plugin test` has it
const hosts = [['stub', stubEditorHost]]
if (kit) hosts.push(['mockEditorHost', (init) => kit.mockEditorHost(init, { fileType: '.3dparam' })])
const scenario = (name, fn) => {
  for (const [label, make] of hosts) test(`${label}: ${name}`, () => fn(make))
}

scenario('an agent writes the file, the editor is told; the editor writes, Orca gets it after the flush', async (make) => {
  const host = make({ text: plate })
  const heard = []
  const { doc, text } = await openRecipeDocument(globalThis.orca, (next) => heard.push(next))
  assert.equal(text, plate)
  const agent = stringifyRecipe(setParam(recipe(), 'length', 120))
  host.replace(agent)
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(heard, [agent], 'the outside write arrives at once')
  const mine = stringifyRecipe(setParam(parseRecipe(agent), 'width', 66))
  doc.change(mine)
  await host.flush()
  assert.equal(host.text, mine, 'our edit is in the file after a save')
  doc.dispose()
  host.dispose()
})
scenario('an agent write that lands while an edit waits is merged by parameter name', async (make) => {
  const host = make({ text: plate })
  const { doc } = await openRecipeDocument(globalThis.orca, () => {})
  const mine = stringifyRecipe(setParam(recipe(), 'width', 61)) // I change the width ...
  doc.change(mine)
  const agent = stringifyRecipe(setParam(recipe(), 'length', 90)) // ... the agent changes the length first
  host.replace(agent)
  await host.flush() // as a save: conflict, merge, resend
  const merged = parseRecipe(host.text)
  assert.equal(merged.params.width.value, 61)
  assert.equal(merged.params.length.value, 90)
  doc.dispose()
  host.dispose()
})
scenario('the other way, an agent write that is not a recipe is the file, ours is dropped', async (make) => {
  const host = make({ text: plate })
  const { doc } = await openRecipeDocument(globalThis.orca, () => {})
  doc.change(stringifyRecipe(setParam(recipe(), 'width', 61)))
  host.replace('{ half written')
  await host.flush()
  assert.equal(host.text, '{ half written')
  doc.dispose()
  host.dispose()
})
test('the notice names what changed', () => {
  const before = recipe()
  const after = setParam(setParam(before, 'length', 100), 'edge', 'width/4')
  after.params.extra = 3
  after.features.push({ type: 'sphere', d: 5 })
  const items = diffRecipes(before, after, 'en')
  assert.deepEqual(items.map((i) => i.kind), ['param', 'param', 'added', 'steps'])
  const text = describeItems(items, (k, a) => t('en', k, a), 3)
  assert.equal(text, 'Length 80 → 100; Hole distance from the edge 8 → width/4; extra added; and 1 more')
  assert.equal(describeItems([], t.bind(null, 'en')), '')
  assert.deepEqual(diffRecipes(before, before), [])
})
