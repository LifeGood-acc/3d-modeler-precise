// Fuzz: broken and hostile recipes must end in a RecipeError (or a valid build), never in another error, a hang, a leak or a changed prototype.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { loadManifold } from './load-manifold.mjs'
import { evaluate, resolveParamsSafe, ExprError } from '../editor/src/expr.js'
import { parseRecipe, planRecipe, RecipeError, MAX_TEXT } from '../editor/src/recipe.js'
import { buildPlan } from '../editor/src/kernel-manifold.js'
import { stringifyRecipe } from '../editor/src/params.js'

const M = await loadManifold()
const dir = new URL('../editor/templates/', import.meta.url)
const templates = readdirSync(dir).filter((f) => f.endsWith('.3dparam')).map((f) => readFileSync(new URL(f, dir), 'utf8'))
// deterministic random numbers: a failing case can be replayed with the seed in the message
let seed = 20261121
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
const pick = (a) => a[Math.floor(rnd() * a.length)]
const HOSTILE = [NaN, Infinity, -Infinity, 0, -0, -1, 1e30, -1e30, 1e5, 1e5 + 1, 0.0000001, 2 ** 53, '', ' ', 'x', '1e999', '-', '(', ')', '((((', '1/0', '0/0', 'a.b', 'a[0]', '__proto__', 'constructor', 'toString()', 'process.exit()', 'this', '`x`', '"x"', "'x'", 'x=1', 'a;b', '1'.repeat(300), '(' .repeat(300), null, true, false, [], {}, [1], [[[]]], { value: 1 }, { __proto__: null }, 'sin(', 'sin()', 'max()', 'min(1,)', '5 % 0', '2^2^2^2^2^2^2^2', 'pi*pi', '-(-(-1))', 'width', 'length']
let rate = 0.02 // chance per value; a case picks 0.004, 0.01 or 0.03 so that many mutants still build
function mutate(value, depth = 0) {
  if (Array.isArray(value)) {
    const out = value.map((v) => (rnd() < rate * 3 ? pick(HOSTILE) : mutate(v, depth + 1)))
    if (rnd() < rate) out.push(pick(HOSTILE))
    if (rnd() < rate) out.pop()
    return out
  }
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) {
      if (rnd() < rate / 2) continue
      out[k] = rnd() < rate * 3 ? pick(HOSTILE) : mutate(v, depth + 1)
    }
    if (rnd() < rate) out[pick(['__proto__', 'constructor', 'prototype', 'x', 'type', 'op', 'name', 'at'])] = pick(HOSTILE)
    return out
  }
  return value
}
const OK = (e) => e instanceof RecipeError || e instanceof ExprError

test('fuzz: mutated templates give a RecipeError or a plan, never another error', () => {
  let plans = 0
  let errors = 0
  for (let i = 0; i < (Number(process.env.FUZZ_N) || 4000); i++) {
    const base = JSON.parse(pick(templates))
    rate = pick([0.004, 0.01, 0.03])
    const text = rnd() < 0.5 ? JSON.stringify(mutate(base)) : mutate0(JSON.stringify(base))
    const t0 = performance.now()
    try {
      planRecipe(parseRecipe(text))
      plans++
    } catch (e) {
      assert.ok(OK(e), `case ${i}: ${e && e.stack}\n${text.slice(0, 300)}`)
      errors++
    }
    assert.ok(performance.now() - t0 < 500, `case ${i} took long: ${text.slice(0, 200)}`)
  }
  assert.ok(plans > 100 && errors > 100, `a useful mix: ${plans} plans, ${errors} errors`)
  assert.equal(({}).polluted, undefined)
  assert.deepEqual(Object.keys(Object.prototype), [])
})
// text level: cut, flip, duplicate a part of the text
function mutate0(text) {
  let t = text
  for (let k = 0; k < 1 + Math.floor(rnd() * 4); k++) {
    const i = Math.floor(rnd() * t.length)
    const m = rnd()
    if (m < 0.3) t = t.slice(0, i)
    else if (m < 0.6) t = t.slice(0, i) + pick(['{', '}', '[', ']', '"', ',', ':', '\\', '\u0000', '\ud800', '1e', '--']) + t.slice(i + 1)
    else if (m < 0.8) t = t.slice(0, i) + t.slice(i, i + 40) + t.slice(i)
    else t = t.slice(0, i) + t.slice(i + Math.floor(rnd() * 20))
  }
  return t
}

test('fuzz: a few hundred mutated recipes build or fail cleanly, and nothing leaks', () => {
  const rss = () => process.memoryUsage().rss / 1e6
  let built = 0
  for (let i = 0; i < 60; i++) buildOne(i) // warm-up
  const before = rss()
  for (let i = 0; i < 400; i++) built += buildOne(i) ? 1 : 0
  assert.equal(M.__live, null)
  assert.ok(built > 40, `built ${built}`)
  assert.ok(rss() - before < 120, `grew ${(rss() - before).toFixed(0)} MB`)
})
function buildOne(i) {
  const base = JSON.parse(pick(templates))
  rate = pick([0.004, 0.01, 0.03])
  let plan
  try {
    plan = planRecipe(parseRecipe(JSON.stringify(mutate(base))))
  } catch (e) {
    assert.ok(OK(e), String(e && e.stack))
    return false
  }
  const t0 = performance.now()
  try {
    const b = buildPlan(M, plan)
    b.dispose()
    return true
  } catch (e) {
    assert.ok(e instanceof RecipeError, `case ${i}: ${e && e.stack}`)
    return false
  } finally {
    assert.ok(performance.now() - t0 < 8000, `case ${i} took ${performance.now() - t0} ms`)
  }
}

test('hostile sizes are refused before anything is calculated', () => {
  const big = (features, extra = {}) => JSON.stringify({ format: '3dparam', version: 1, features, ...extra })
  const box = { type: 'box', size: [10, 10, 10] }
  const fails = (text, re) => assert.throws(() => planRecipe(parseRecipe(text)), (e) => OK(e) && re.test(e.message), re.toString())
  fails(big([box, { type: 'sphere', d: 2, segments: 256, op: 'cut', positions: Array.from({ length: 2000 }, (_, i) => [i, 0]) }]), /too complex/)
  fails(big([box, { ...box, positions: Array.from({ length: 2001 }, () => [0, 0]) }]), /positions/)
  fails(big([box, { ...box, pattern: { kind: 'linear', n: [100, 100], d: [1, 1] } }]), /at most 2000 instances/)
  fails(big([box, { ...box, pattern: { kind: 'circular', n: 5000 } }]), /at most 2000 instances/)
  fails(big(Array.from({ length: 201 }, () => box)), /at most 200 features/)
  fails('x'.repeat(MAX_TEXT + 1), /larger than/)
  fails('['.repeat(100000), /not valid JSON|nested/)
  fails(JSON.stringify(JSON.parse('{"format":"3dparam","version":1,"features":[{"type":"box","size":[1,1,1],"a":' + '[' .repeat(50) + ']'.repeat(50) + '}]}')), /nested deeper|unknown field/)
  fails(big([{ type: 'extrude', h: 1, profile: { kind: 'polygon', points: Array.from({ length: 1001 }, (_, i) => [i, i * i]) } }]), /points needs/)
  const params = Object.fromEntries(Array.from({ length: 201 }, (_, i) => ['p' + i, i]))
  fails(big([box], { params }), /at most 200 parameters/)
})
test('hostile expressions: only arithmetic, bounded', () => {
  const t0 = performance.now()
  for (const e of ['2^2^2^2^2^2^2', '9^9^9^9', '1e308*10', '0/0', '5 % 0', '-'.repeat(100) + '1', '('.repeat(40) + '1' + ')'.repeat(40)]) {
    try {
      const v = evaluate(e, {})
      assert.ok(Number.isFinite(v), e)
    } catch (err) {
      assert.ok(err instanceof ExprError, e)
    }
  }
  assert.ok(performance.now() - t0 < 200)
  // parameter graph: long chains and cycles
  const chain = Object.fromEntries(Array.from({ length: 150 }, (_, i) => ['c' + i, i === 0 ? 1 : `c${i - 1} + 1`]))
  assert.equal(resolveParamsSafe(chain).values.c149, 150)
  const cyc = resolveParamsSafe({ a: 'b', b: 'c', c: 'a', d: 1 })
  assert.deepEqual(Object.keys(cyc.errors).sort(), ['a', 'b', 'c'])
  assert.equal(cyc.values.d, 1)
  assert.match(cyc.errors.a.message, /cycle/)
})
test('prototype keys in params and features do not pollute or crash', () => {
  const text = '{"format":"3dparam","version":1,"params":{"__proto__":1,"constructor":2,"prototype":3,"a":"constructor"},"features":[{"type":"box","size":[1,1,1],"__proto__":{"polluted":1}}]}'
  assert.throws(() => planRecipe(parseRecipe(text)), OK)
  assert.equal(({}).polluted, undefined)
  const r = parseRecipe('{"format":"3dparam","version":1,"features":[{"type":"box","size":[1,1,1],"constructor":1}]}')
  assert.throws(() => planRecipe(r), /unknown field "constructor"/)
})
test('the text form round-trips every template', () => {
  for (const t of templates) {
    const r = JSON.parse(t)
    assert.deepEqual(JSON.parse(stringifyRecipe(r)), r)
  }
})
