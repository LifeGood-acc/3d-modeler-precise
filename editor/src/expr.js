// Safe arithmetic for recipe values: numbers, + - * / % ^, parentheses, parameter names, a few functions. A hand-written parser: there is no
// eval and no new Function anywhere in this plugin (the frame forbids both). Pure: runs in the page, in a worker and in Node.

const r12 = (x) => Math.round(x * 1e12) / 1e12
const FUNCS = {
  sin: (d) => r12(Math.sin((d * Math.PI) / 180)),
  cos: (d) => r12(Math.cos((d * Math.PI) / 180)),
  tan: (d) => r12(Math.tan((d * Math.PI) / 180)),
  asin: (x) => r12((Math.asin(Math.max(-1, Math.min(1, x))) * 180) / Math.PI),
  acos: (x) => r12((Math.acos(Math.max(-1, Math.min(1, x))) * 180) / Math.PI),
  atan2: (y, x) => r12((Math.atan2(y, x) * 180) / Math.PI),
  sqrt: Math.sqrt,
  abs: Math.abs,
  sign: Math.sign,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  min: Math.min,
  max: Math.max,
  hypot: Math.hypot,
  clamp: (x, lo, hi) => Math.max(lo, Math.min(hi, x)),
  lerp: (a, b, t) => a + (b - a) * t,
  pow: (a, b) => Math.pow(a, b)
}
/** [fewest, most] arguments; a wrong count is an error, not a silently ignored value */
const ARITY = { sin: [1, 1], cos: [1, 1], tan: [1, 1], asin: [1, 1], acos: [1, 1], atan2: [2, 2], sqrt: [1, 1], abs: [1, 1], sign: [1, 1], round: [1, 1], floor: [1, 1], ceil: [1, 1], min: [1, 8], max: [1, 8], hypot: [1, 8], clamp: [3, 3], lerp: [3, 3], pow: [2, 2] }
const CONSTS = { pi: Math.PI }
export const MAX_EXPR_LENGTH = 200
export const MAX_EXPR_DEPTH = 40
export const MAX_PARAMS = 200
export const RESERVED_NAMES = ['__proto__', 'constructor', 'prototype']
export const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

/** `code` is a stable key for translations; `args` its values. `message` stays English (agents and logs read it). */
export class ExprError extends Error {
  constructor(message, code = 'expr', args = {}) {
    super(message)
    this.code = code
    this.args = args
  }
}

function tokenize(src) {
  const out = []
  const re = /\s*(?:((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|([-+*/%^(),]))/gy
  let pos = 0
  while (pos < src.length) {
    re.lastIndex = pos
    const m = re.exec(src)
    if (!m) {
      if (/^\s*$/.test(src.slice(pos))) break
      throw new ExprError(`unexpected character at ${pos}: ${JSON.stringify(src[pos])}`, 'char', { ch: src[pos], pos })
    }
    pos = re.lastIndex
    if (m[1] !== undefined) out.push({ t: 'num', v: Number(m[1]) })
    else if (m[2] !== undefined) out.push({ t: 'id', v: m[2] })
    else out.push({ t: 'op', v: m[3] })
  }
  return out
}

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

/** Evaluate `src` (number or string) with `vars` (name -> number). Throws ExprError for anything that is not plain arithmetic. */
export function evaluate(src, vars = {}) {
  if (typeof src === 'number') {
    if (!Number.isFinite(src)) throw new ExprError('number is not finite', 'notfinite')
    return src
  }
  if (typeof src !== 'string') throw new ExprError('expected a number or an expression', 'expected')
  if (src.length > MAX_EXPR_LENGTH) throw new ExprError('expression too long', 'toolong')
  const toks = tokenize(src)
  let i = 0
  const peek = () => toks[i]
  const eat = (v) => (toks[i] && toks[i].t === 'op' && toks[i].v === v ? (i++, true) : false)

  function primary(depth) {
    if (depth > MAX_EXPR_DEPTH) throw new ExprError('expression nested too deep', 'deep')
    const tk = toks[i++]
    if (!tk) throw new ExprError('unexpected end', 'end')
    if (tk.t === 'num') return tk.v
    if (tk.t === 'id') {
      if (eat('(')) {
        if (!own(FUNCS, tk.v)) throw new ExprError(`unknown function ${tk.v}`, 'func', { name: tk.v })
        const args = []
        if (!eat(')')) {
          do args.push(sum(depth + 1))
          while (eat(','))
          if (!eat(')')) throw new ExprError('missing )', 'paren')
        }
        const [lo, hi] = ARITY[tk.v]
        if (args.length < lo || args.length > hi) throw new ExprError(`${tk.v} takes ${lo === hi ? lo : lo + ' to ' + hi} argument${hi === 1 ? '' : 's'}, not ${args.length}`, 'arity', { name: tk.v, lo, hi, got: args.length })
        return FUNCS[tk.v](...args)
      }
      if (own(vars, tk.v)) return vars[tk.v]
      if (own(CONSTS, tk.v)) return CONSTS[tk.v]
      throw new ExprError(`unknown name ${tk.v}`, 'name', { name: tk.v })
    }
    if (tk.v === '(') {
      const v = sum(depth + 1)
      if (!eat(')')) throw new ExprError('missing )', 'paren')
      return v
    }
    throw new ExprError(`unexpected ${tk.v}`, 'unexpected', { tok: tk.v })
  }
  function power(depth) {
    if (depth > MAX_EXPR_DEPTH) throw new ExprError('expression nested too deep', 'deep')
    if (eat('-')) return -power(depth + 1)
    if (eat('+')) return power(depth + 1)
    const base = primary(depth)
    return eat('^') ? Math.pow(base, power(depth + 1)) : base
  }
  function product(depth) {
    let v = power(depth)
    for (;;) {
      if (eat('*')) v *= power(depth)
      else if (eat('/')) v /= power(depth)
      else if (eat('%')) v %= power(depth)
      else return v
    }
  }
  function sum(depth) {
    let v = product(depth)
    for (;;) {
      if (eat('+')) v += product(depth)
      else if (eat('-')) v -= product(depth)
      else return v
    }
  }
  const v = sum(0)
  if (peek()) throw new ExprError(`unexpected ${peek().v}`, 'unexpected', { tok: peek().v })
  if (!Number.isFinite(v)) throw new ExprError('result is not finite', 'notfinite')
  return v
}

/** Names an expression refers to (for dependency order and cycle detection). */
export function namesIn(src) {
  if (typeof src !== 'string' || src.length > MAX_EXPR_LENGTH) return []
  try {
    return tokenize(src)
      .filter((t) => t.t === 'id')
      .map((t) => t.v)
      .filter((n) => !own(CONSTS, n))
  } catch {
    return []
  }
}

/** The value of a params entry: a number, an expression, or { value, ... }. */
export const rawValue = (p) => (p !== null && typeof p === 'object' ? p.value : p)

/**
 * params: { name: number | "expression" | { value, label?, min?, max? } } -> { values, errors }.
 * values: every parameter that could be computed; errors: name -> ExprError (a bad name, a cycle, an unknown name, a bad expression).
 * A parameter that depends on a broken one is broken too (errors[name] says which name).
 */
export function resolveParamsSafe(params = {}) {
  const raw = Object.create(null)
  const errors = Object.create(null)
  const keys = Object.keys(params)
  if (keys.length > MAX_PARAMS) throw new ExprError(`at most ${MAX_PARAMS} parameters`, 'maxparams', { max: MAX_PARAMS })
  for (const k of keys) {
    if (RESERVED_NAMES.includes(k)) errors[k] = new ExprError(`parameter name ${JSON.stringify(k)} is reserved`, 'reserved', { name: k })
    else if (!NAME_RE.test(k)) errors[k] = new ExprError(`bad parameter name ${JSON.stringify(k)}`, 'badname', { name: k })
    else raw[k] = rawValue(params[k])
  }
  const values = Object.create(null)
  const state = Object.create(null)
  const visit = (k, path) => {
    if (state[k] === 2) {
      if (errors[k]) throw errors[k]
      return
    }
    if (state[k] === 1) throw new ExprError(`cycle: ${[...path, k].join(' -> ')}`, 'cycle', { path: [...path, k].join(' → ') })
    state[k] = 1
    try {
      for (const n of namesIn(raw[k])) {
        if (!own(raw, n)) throw new ExprError(`${k}: unknown name ${n}`, 'name', { name: n })
        visit(n, [...path, k])
      }
      values[k] = evaluate(raw[k], values)
    } catch (e) {
      if (!(e instanceof ExprError)) throw e
      errors[k] ||= e
      state[k] = 2
      throw e
    }
    state[k] = 2
  }
  for (const k of Object.keys(raw)) {
    try {
      visit(k, [])
    } catch {
      // recorded in errors
    }
  }
  return { values: { ...values }, errors }
}

/** Strict version: throws the first error. */
export function resolveParams(params = {}) {
  const { values, errors } = resolveParamsSafe(params)
  const first = Object.keys(errors)[0]
  if (first !== undefined) throw errors[first]
  return values
}
