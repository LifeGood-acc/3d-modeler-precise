// The self-check table that also runs inside Orca: here in Node against OpenCascade, so a wrong formula in the table cannot make the frame look wrong or right.
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadOcct } from '../tools/lib.mjs'
import { planRecipe, checkRecipe } from '../editor/src/recipe.js'
import { buildPlanOcc, resultOfOcc, stepBytes } from '../editor/src/kernel-occt.js'
import { CASES, runSelfcheck, shouldSelfcheck } from '../editor/src/selfcheck.js'
import { createHandler } from '../editor/src/worker-handler.js'

const { R, oc } = await loadOcct()
let lastShape = null
const client = {
  async request(m) {
    if (m.type === 'build') {
      lastShape?.dispose()
      lastShape = buildPlanOcc(R, oc, planRecipe(checkRecipe(m.recipe)))
      return { analysis: resultOfOcc(R, lastShape).analysis }
    }
    return { bytes: await stepBytes(lastShape, R) }
  }
}

test('selfcheck table: OpenCascade equals every closed formula to 1e-6, STEP has its header', async () => {
  const lines = []
  const r = await runSelfcheck(client, (tag, o) => lines.push([tag, o]))
  assert.equal(r.cases.length, CASES.length)
  for (const c of r.cases) assert.ok(c.ok, `${c.name}: expected ${c.expected}, got ${c.got}`)
  assert.equal(r.step.ok, true)
  assert.equal(lines.length, CASES.length + 1)
})
test('selfcheck table: a wrong formula is caught (the check can fail)', async () => {
  const bad = { request: async (m) => (m.type === 'build' ? { analysis: { volume_mm3: 1 } } : { bytes: new Uint8Array(10) }) }
  const r = await runSelfcheck(bad)
  assert.ok(r.cases.every((c) => !c.ok))
  assert.equal(r.step.ok, false)
})

// the real worker protocol: the handler with the OpenCascade kernel, as worker-precise.js wires it
const handlerClient = () => {
  let lastBuild = null
  const handle = createHandler({
    engine: 'precise',
    load: async () => ({}),
    release: () => (lastBuild?.dispose(), (lastBuild = null)),
    build: (recipe) => {
      const plan = planRecipe(checkRecipe(recipe))
      const b = buildPlanOcc(R, oc, plan)
      const m = resultOfOcc(R, b)
      lastBuild = b
      return { plan, analysis: m.analysis, part: m.part, partList: m.partList, buildMs: 0, analyzeMs: 0, meshMs: 0, liveObjects: 0 }
    },
    step: () => stepBytes(lastBuild, R)
  })
  return { request: async (m) => { const { reply } = await handle({ id: 1, ...m }); if (reply.type === 'error') throw new Error(reply.message); return reply } }
}
test('selfcheck through the real worker protocol: the same formulas hold, and the STEP is of the last case', async () => {
  const r = await runSelfcheck(handlerClient())
  assert.ok(r.cases.every((c) => c.ok), JSON.stringify(r.cases.filter((c) => !c.ok)))
  assert.equal(r.step.ok, true)
})
test('selfcheck: 1e-4 off is red, 1e-9 off is green, a throwing client is red with its message, a STEP with a wrong head is red', async () => {
  const off = (rel) => ({ request: async (m) => (m.type === 'build' ? { analysis: { volume_mm3: CASES[0].volume * (1 + rel) } } : { bytes: new TextEncoder().encode('ISO-10303-21;' + ' '.repeat(600)) }) })
  assert.equal((await runSelfcheck(off(1e-4))).cases[0].ok, false)
  assert.equal((await runSelfcheck(off(1e-9))).cases[0].ok, true)
  const thrower = await runSelfcheck({ request: async () => { throw new Error('worker ended') } })
  assert.ok(thrower.cases.every((c) => !c.ok && c.error === 'worker ended'))
  const wrongHead = await runSelfcheck({ request: async (m) => (m.type === 'build' ? { analysis: { volume_mm3: 1 } } : { bytes: new TextEncoder().encode('SOLID' + ' '.repeat(600)) }) })
  assert.equal(wrongHead.step.ok, false)
})
test('shouldSelfcheck: panel, precise build, not yet run, key "1" - nothing else', () => {
  const ok = { isEditor: false, engine: 'precise', done: false, key: '1' }
  assert.equal(shouldSelfcheck(ok), true)
  for (const bad of [{ isEditor: true }, { engine: 'mesh' }, { done: true }, { key: null }, { key: '0' }]) assert.equal(shouldSelfcheck({ ...ok, ...bad }), false, JSON.stringify(bad))
})
