import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { thicknessScan, thicknessScanBrute, sampleTriangles } from '../editor/src/thickness.js'
import { buildFromText } from '../tools/lib.mjs'

const dir = new URL('../editor/templates/', import.meta.url)
const names = readdirSync(dir).filter((f) => f.endsWith('.3dparam'))

test('the grid scan gives what brute force gives, on every template (same samples)', async () => {
  for (const f of names) {
    const r = await buildFromText(readFileSync(new URL(f, dir), 'utf8'))
    const a = thicknessScan(r.part.positions, r.part.indices, { minWall: 1.2 })
    const b = thicknessScanBrute(r.part.positions, r.part.indices, { minWall: 1.2 })
    assert.equal(a.sampled, b.sampled, f)
    assert.ok(Math.abs((a.min ?? 0) - (b.min ?? 0)) < 1e-9, `${f}: ${a.min} vs ${b.min}`)
    assert.equal(a.hint, b.hint, f)
    assert.equal(a.belowCount, b.belowCount, f)
    r.dispose && r.dispose()
  }
})
test('samples are spread by area and stay deterministic; few triangles are all used', async () => {
  const r = await buildFromText(JSON.stringify({ format: '3dparam', version: 1, features: [{ type: 'box', size: [100, 100, 2] }, { type: 'hole', d: 3, depth: 'through', at: [0, 0, 0] }] }))
  const s1 = sampleTriangles(r.part.positions, r.part.indices, 100)
  assert.deepEqual(s1, sampleTriangles(r.part.positions, r.part.indices, 100))
  assert.ok(s1.length <= 100 && s1.length > 50, String(s1.length))
  assert.equal(sampleTriangles(r.part.positions, r.part.indices, 1e6).length, r.part.indices.length / 3)
})
test('a 1 mm plate is found thin; a big plate with 400 holes is scanned fast', async () => {
  const thin = await buildFromText(JSON.stringify({ format: '3dparam', version: 1, features: [{ type: 'box', size: [30, 30, 1] }] }), { minWall: 1.2 })
  assert.equal(thin.thin.hint, true)
  assert.ok(Math.abs(thin.thin.min - 1) < 1e-4)
  const big = await buildFromText(JSON.stringify({ format: '3dparam', version: 1, features: [{ type: 'box', size: [300, 300, 10] }, { type: 'hole', d: 3, depth: 'through', at: [-140, -140, 0], pattern: { kind: 'linear', n: [20, 20], d: [14, 14] } }] }))
  // the budget is RELATIVE (the grid scan against brute force on the same mesh, run one after the other): a busy machine slows both, a fixed number of milliseconds failed under load
  const t0 = performance.now()
  const th = thicknessScan(big.part.positions, big.part.indices, { minWall: 1.2 })
  const ms = performance.now() - t0
  const t1 = performance.now()
  thicknessScanBrute(big.part.positions, big.part.indices, { minWall: 1.2 })
  const bruteMs = performance.now() - t1
  assert.ok(big.part.indices.length / 3 > 30000)
  assert.ok(th.sampled > 1500, `sampled ${th.sampled}`)
  assert.ok(ms < bruteMs / 4, `grid ${ms.toFixed(0)} ms against brute force ${bruteMs.toFixed(0)} ms`)
  assert.ok(Math.abs(th.min - 2.7) < 1.5 || th.min > 1, String(th.min))
})
