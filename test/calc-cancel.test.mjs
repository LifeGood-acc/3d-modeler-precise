// P2 (item 1236): a long calculation shows seconds and the feature it is on, and can be ended with a Cancel button.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { calcStatus, CALC_SHOW_MS } from '../editor/src/calc-status.js'
import { createWorkerClient, Cancelled } from '../editor/src/worker-client.js'
import { STRINGS, t } from '../editor/src/strings.js'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

test('the line stays away for a quick calculation and shows seconds and the feature of a long one', () => {
  const base = { busy: true, startedAt: 1000, progress: null }
  assert.equal(calcStatus({ ...base, now: 1000 + CALC_SHOW_MS - 1 }), null)
  assert.equal(calcStatus({ ...base, busy: false, now: 99999 }), null)
  assert.equal(calcStatus({ ...base, startedAt: null, now: 99999 }), null)
  assert.deepEqual(calcStatus({ ...base, now: 1000 + 12500 }), { key: 'calc_working', args: { s: 12 } })
  const step = calcStatus({ ...base, now: 1000 + 5000, progress: { phase: 'build', done: 1, total: 3, name: 'Bolt holes' } })
  assert.deepEqual(step, { key: 'calc_step', args: { n: 2, total: 3, name: 'Bolt holes', s: 5 } })
  // loading news of the kernel is not a feature
  assert.equal(calcStatus({ ...base, now: 1000 + 5000, progress: { phase: 'download', loaded: 1, total: 2 } }).key, 'calc_working')
})

function fakeWorld() {
  const workers = []
  const spawn = () => {
    const w = { posted: [], terminated: false, postMessage(m) { this.posted.push(m) }, terminate() { this.terminated = true } }
    workers.push(w)
    return w
  }
  return { workers, spawn }
}

test('cancel ends a running build: its worker is terminated, the request fails with Cancelled, the next request gets a fresh worker', async () => {
  const { workers, spawn } = fakeWorld()
  let respawned = 0
  const c = createWorkerClient({ spawn, onRespawn: () => respawned++ })
  const first = c.request({ type: 'build', recipe: {} })
  assert.equal(c.busy, true)
  assert.equal(c.cancel(), true)
  await assert.rejects(first, (e) => e instanceof Cancelled && e.cancelled === true && e.code === 'cancelled')
  assert.equal(workers[0].terminated, true)
  assert.equal(c.busy, false)
  assert.equal(respawned, 1)
  const second = c.request({ type: 'build', recipe: {} })
  assert.equal(workers.length, 2, 'a fresh worker')
  workers[1].onmessage({ data: { id: 2, type: 'built' } })
  assert.equal((await second).type, 'built')
})

test('cancel does nothing when nothing builds, and never cuts short a STEP copy or a wall scan', async () => {
  const { workers, spawn } = fakeWorld()
  const c = createWorkerClient({ spawn })
  assert.equal(c.cancel(), false)
  const step = c.request({ type: 'step' })
  assert.equal(c.cancel(), false)
  assert.equal(workers[0].terminated, false)
  workers[0].onmessage({ data: { id: 1, type: 'stepped' } })
  await step
})

test('progress messages of the worker reach the page and are no answer', () => {
  const { workers, spawn } = fakeWorld()
  const seen = []
  const c = createWorkerClient({ spawn, onProgress: (d) => seen.push(d) })
  c.request({ type: 'build', recipe: {} })
  workers[0].onmessage({ data: { type: 'progress', phase: 'build', done: 0, total: 2, name: 'Disc' } })
  assert.equal(seen.length, 1)
  assert.equal(c.busy, true, 'still waiting for the answer')
})

test('messages and errors from an ended worker cannot affect a newer calculation', async () => {
  const { workers, spawn } = fakeWorld()
  const shown = []
  const client = createWorkerClient({ spawn, onProgress: (progress) => shown.push(progress) })
  const first = client.request({ type: 'build' })
  client.cancel()
  await assert.rejects(first, Cancelled)
  const next = client.request({ type: 'build' })
  workers[0].onmessage({ data: { type: 'progress' } })
  workers[0].onmessage({ data: { id: 2, type: 'built' } })
  workers[0].onerror({ message: 'late worker error' })
  assert.deepEqual(shown, [])
  assert.equal(workers[1].terminated, false)
  workers[1].onmessage({ data: { id: 2, type: 'built' } })
  assert.equal((await next).type, 'built')
})

test('the Cancel button and the strings exist in both languages and the page wires them', () => {
  for (const k of ['calc_working', 'calc_step', 'calc_cancel', 'calc_cancel_tip', 'calc_cancelled', 'chip_cancelled']) {
    assert.ok(STRINGS.en[k] && STRINGS.de[k], k)
    assert.notEqual(STRINGS.en[k], STRINGS.de[k], k)
  }
  assert.match(t('de', 'calc_step', { n: 2, total: 3, name: 'X', s: 7 }), /Schritt 2 von 3.*7 s/)
  assert.match(read('../editor/index.html'), /id="calc-cancel"[^>]*data-i18n="calc_cancel"/)
  const app = read('../editor/app.js')
  assert.match(app, /\$\('calc-cancel'\)\.onclick = cancelCalc/)
  assert.match(app, /e && e\.cancelled/)
})

test('the precise worker reports each feature as a progress message', () => {
  assert.match(read('../editor/worker-precise.js'), /phase: 'build'/)
  assert.match(read('../editor/src/kernel-occt.js'), /onStep\(\{ done: done\+\+/)
})
