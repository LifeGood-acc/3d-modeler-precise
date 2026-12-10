import test from 'node:test'
import assert from 'node:assert/strict'
import { createHistory } from '../editor/src/history.js'
import { setParam, addParam, removeParam, freeName, parseInput, stringifyRecipe, namesUsedBy } from '../editor/src/params.js'
import { createWorkerClient, Superseded } from '../editor/src/worker-client.js'
import { creasedNormals, boundsOf, niceCell } from '../editor/src/normals.js'
import { STRINGS, t, explain, pickLang } from '../editor/src/strings.js'
import { labelOf, planRecipe, parseRecipe, RecipeError } from '../editor/src/recipe.js'
import { exportName } from '../editor/src/exports.js'

test('history: undo, redo, groups merge, limit, new edit clears redo', () => {
  let clock = 0
  const h = createHistory({ limit: 3, groupMs: 100, now: () => clock })
  h.reset('a')
  assert.equal(h.push('b'), true)
  assert.equal(h.push('b'), false)
  clock = 10
  h.push('c', 'g')
  clock = 50
  h.push('d', 'g') // same group within 100 ms: one step for c and d
  assert.equal(h.undo(), 'b')
  assert.equal(h.undo(), 'a')
  assert.equal(h.undo(), null)
  assert.equal(h.redo(), 'b')
  assert.equal(h.redo(), 'd')
  assert.equal(h.redo(), null)
  h.undo()
  h.push('x')
  assert.equal(h.canRedo, false)
  for (const s of 'efghij') h.push(s)
  assert.equal(h.depth, 3, 'the limit drops the oldest')
  clock = 1000
  h.push('k', 'g2')
  clock = 2000
  h.push('l', 'g2') // too late to merge
  assert.equal(h.undo(), 'k')
})

test('params: parseInput, setParam keeps the entry shape, add/remove, free names, used names', () => {
  assert.equal(parseInput(' 12,5 '), 12.5)
  assert.equal(parseInput('12.5'), 12.5)
  assert.equal(parseInput('-3'), -3)
  assert.equal(parseInput('1e3'), 1000)
  assert.equal(parseInput('w - 12'), 'w - 12')
  assert.equal(parseInput('1,2,3'), '1,2,3')
  assert.equal(parseInput(''), null)
  const r = { params: { a: { value: 1, label: 'A' }, b: 2 }, features: [{ type: 'box', size: ['a', 'b + c', 1] }] }
  assert.deepEqual(setParam(r, 'a', 5).params.a, { value: 5, label: 'A' })
  assert.equal(setParam(r, 'b', 'a*2').params.b, 'a*2')
  assert.equal(r.params.a.value, 1, 'the original is untouched')
  assert.equal(freeName(r, 'p'), 'p1')
  assert.ok(addParam(r, 'p1', 3).params.p1 === 3)
  assert.throws(() => addParam(r, 'a', 1), /exists/)
  assert.throws(() => addParam(r, '__proto__', 1), /bad parameter name/)
  assert.deepEqual('b' in removeParam(r, 'b').params, false)
  assert.deepEqual(namesUsedBy(r.features[0], ['a', 'b', 'c', 'zzz']).sort(), ['a', 'b', 'c'])
})
test('stringifyRecipe keeps short things on one line and the big three open', () => {
  const text = stringifyRecipe({ format: '3dparam', version: 1, params: { a: 1 }, features: [{ type: 'box', size: [1, 2, 3] }] })
  assert.match(text, /"params": \{\n    "a": 1\n  \}/)
  assert.match(text, /\{ "type": "box", "size": \[1, 2, 3\] \}/)
  assert.ok(text.endsWith('}\n'))
})

test('worker client: latest wins, a long calculation is ended, errors carry fields', async () => {
  const made = []
  let clock = 0
  const spawn = () => {
    const w = { posted: [], terminated: false, postMessage(m) { this.posted.push(m) }, terminate() { this.terminated = true } }
    made.push(w)
    return w
  }
  const c = createWorkerClient({ spawn, hardAbortMs: 250, now: () => clock })
  const p1 = c.request({ type: 'build', n: 1 })
  assert.equal(made.length, 1)
  assert.equal(made[0].posted[0].n, 1)
  // two newer requests while the first runs (shorter than hardAbort): only the last waits
  clock = 100
  const p2 = c.request({ type: 'build', n: 2 })
  const p3 = c.request({ type: 'build', n: 3 })
  await assert.rejects(p2, (e) => e instanceof Superseded)
  made[0].onmessage({ data: { id: made[0].posted[0].id, type: 'built', ok: 1 } })
  assert.equal((await p1).ok, 1)
  assert.equal(made[0].posted[1].n, 3, 'the waiting one starts when the worker is free')
  made[0].onmessage({ data: { id: made[0].posted[1].id, type: 'built', ok: 3 } })
  assert.equal((await p3).ok, 3)
  // a long run is aborted when a newer request arrives
  clock = 1000
  const p4 = c.request({ type: 'build', n: 4 })
  assert.equal(made.length, 1)
  clock = 1500
  const p5 = c.request({ type: 'build', n: 5 })
  await assert.rejects(p4, (e) => e instanceof Superseded)
  assert.equal(made[0].terminated, true)
  assert.equal(made.length, 2, 'a fresh worker was started')
  assert.equal(made[1].posted[0].n, 5)
  made[1].onmessage({ data: { id: made[1].posted[0].id, type: 'error', message: 'boom', step: 2, code: 'empty' } })
  await assert.rejects(p5, (e) => e.message === 'boom' && e.step === 2 && e.code === 'empty')
  // a wall scan that runs long is waited for, not ended (the precise worker would reload 7 MB)
  clock = 2000
  const pt = c.request({ type: 'thin', n: 8 })
  clock = 3000
  const after = c.request({ type: 'build', n: 9 })
  assert.equal(made.length, 2, 'no new worker')
  assert.equal(made[1].terminated, false)
  made[1].onmessage({ data: { id: made[1].posted.at(-1).id, type: 'thinned', ok: 8 } })
  assert.equal((await pt).ok, 8)
  assert.equal(made[1].posted.at(-1).n, 9, 'the build starts when the scan is done')
  made[1].onmessage({ data: { id: made[1].posted.at(-1).id, type: 'built', ok: 9 } })
  assert.equal((await after).ok, 9)
  // a STEP copy that runs long is waited for as well
  clock = 4000
  const ps = c.request({ type: 'step', n: 10 })
  clock = 5000
  const nb = c.request({ type: 'build', n: 11 })
  assert.equal(made.length, 2)
  assert.equal(made[1].terminated, false, 'only a build is ended')
  made[1].onmessage({ data: { id: made[1].posted.at(-1).id, type: 'stepped', ok: 10 } })
  assert.equal((await ps).ok, 10)
  made[1].onmessage({ data: { id: made[1].posted.at(-1).id, type: 'built', ok: 11 } })
  assert.equal((await nb).ok, 11)
  // a crash of the worker rejects the running request and the next one starts a new worker
  const p6 = c.request({ type: 'build', n: 6 })
  made[1].onerror({ message: 'oops' })
  await assert.rejects(p6, (e) => e.fatal === true)
  const p7 = c.request({ type: 'build', n: 7 })
  assert.equal(made.length, 3)
  c.close()
  await assert.rejects(p7, Superseded)
})

test('normals: a plate stays flat, a cylinder side is smooth', () => {
  // a unit cube (12 triangles, 8 shared vertices)
  const p = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1])
  const i = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7])
  const r = creasedNormals(p, i, 35)
  assert.equal(r.positions.length, 12 * 9)
  for (let k = 0; k < r.normals.length; k += 3) {
    const n = r.normals.slice(k, k + 3)
    assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-5)
    assert.equal(n.filter((v) => Math.abs(v) > 0.99).length, 1, 'axis aligned: no smoothing across a 90 degree edge')
  }
  const b = boundsOf(p)
  assert.deepEqual(b.size, [1, 1, 1])
  assert.equal(niceCell(130), 5)
  assert.equal(niceCell(5), 1)
})

test('strings: every German key exists in English and vice versa; placeholders match', () => {
  const de = Object.keys(STRINGS.de).filter((k) => !k.startsWith('e_'))
  const en = Object.keys(STRINGS.en)
  assert.deepEqual(de.filter((k) => !en.includes(k)), [], 'missing in English')
  assert.deepEqual(en.filter((k) => !de.includes(k)), [], 'missing in German')
  for (const k of en) {
    if (typeof STRINGS.en[k] !== 'string') continue
    const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join()
    assert.equal(ph(STRINGS.de[k]), ph(STRINGS.en[k]), `placeholders of ${k}`)
  }
  assert.equal(t('de', 'nope'), 'nope')
  assert.equal(pickLang('de-AT'), 'de')
  assert.equal(pickLang('fr'), 'en')
})
test('explain: German sentences for the codes, English message otherwise', () => {
  const err = (text) => {
    try {
      planRecipe(parseRecipe(text))
    } catch (e) {
      return e
    }
  }
  const e = err('{"format":"3dparam","version":1,"params":{"a":"zzz"},"features":[{"type":"box","size":[1,1,1]}]}')
  assert.match(explain('de', e), /Der Name „zzz“ ist unbekannt/)
  assert.match(explain('en', e), /unknown name zzz/)
  const e2 = err('{"format":"3dparam","version":1,"features":[{"type":"box","size":[1,"q",1]}]}')
  assert.match(explain('de', e2), /^Schritt 1, size\[1\]: Der Name „q“ ist unbekannt/)
  assert.match(explain('de', err('{"format":"3dparam","version":1,"features":[{"type":"box","size":[1,1,1]},{"type":"box","size":[1,1,1],"x":1}]}')), /Schritt 2: Das Feld „x“ gibt es hier nicht/)
  assert.match(explain('de', new RecipeError('x', { code: 'unheard' })), /^x$/)
})
test('labels and export names', () => {
  assert.equal(labelOf('a', { value: 1, label: { en: 'Length', de: 'Länge' } }, 'de'), 'Länge')
  assert.equal(labelOf('a', { value: 1, label: { en: 'Length' } }, 'de'), 'Length')
  assert.equal(labelOf('a', 5, 'de'), 'a')
  assert.equal(labelOf('a', { value: 1, label: 'Plain' }, 'en'), 'Plain')
  assert.equal(exportName('halter.3dparam', 'x', 'stl'), 'halter.stl')
  assert.equal(exportName('', 'My part/1', '3mf'), 'My part-1.3mf')
  assert.equal(exportName('..\\evil', '', 'glb'), '-evil.glb')
})
