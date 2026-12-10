// Where in the recipe TEXT a problem is: the line (and column) of a path like features[1].size[0], and the position of a JSON syntax error.
// An agent that wrote the file and a person who typed in the Recipe tab both get "line 12" instead of a bare message. Pure; no DOM.

const WS = /[ \t\r\n\uFEFF]/

export const EXPECTED_EN = {
  value: 'a value (a number, "text", true, false, null, [ or {)',
  key: 'a "key" in quotes',
  colon: "':' after the key",
  'comma-brace': "',' or '}'",
  'comma-bracket': "',' or ']'",
  quote: 'a closing quote',
  linebreak: 'the end of the text before the line break',
  shallow: 'a less deeply nested structure',
  end: 'nothing after the end of the recipe'
}

/** Index of the values in a JSON text: a Map from path ("features[1].size[0]", "params.length") to the offset where that value (or key) starts. */
export function indexJson(text) {
  const map = new Map()
  let i = 0
  const n = text.length
  const skip = () => {
    while (i < n && WS.test(text[i])) i++
  }
  function string() {
    const start = i
    i++ // opening quote
    while (i < n && text[i] !== '"') i += text[i] === '\\' ? 2 : 1
    i++
    return JSON.parse(text.slice(start, i))
  }
  function value(path, depth) {
    skip()
    if (depth > 40) throw new Error('too deep')
    map.set(path, i)
    const c = text[i]
    if (c === '{') {
      i++
      skip()
      if (text[i] === '}') return void i++
      for (;;) {
        skip()
        const keyAt = i
        const key = string()
        const p = path ? `${path}.${key}` : key
        skip()
        i++ // colon
        value(p, depth + 1)
        map.set(p + '#key', keyAt)
        skip()
        if (text[i] === ',') i++
        else break
      }
      skip()
      i++ // closing brace
    } else if (c === '[') {
      i++
      skip()
      if (text[i] === ']') return void i++
      for (let k = 0; ; k++) {
        value(`${path}[${k}]`, depth + 1)
        skip()
        if (text[i] === ',') i++
        else break
      }
      skip()
      i++ // closing bracket
    } else if (c === '"') string()
    else while (i < n && !/[,\]}\s]/.test(text[i])) i++
  }
  try {
    value('', 0)
  } catch {
    // not valid JSON: whatever was indexed so far is still right
  }
  return map
}

/** 1-based { line, column } of an offset. */
export function lineCol(text, offset) {
  let line = 1
  let last = -1
  for (let k = 0; k < offset && k < text.length; k++) {
    if (text[k] === '\n') {
      line++
      last = k
    }
  }
  return { line, column: offset - last }
}

/** The position of a path in the text: the longest known prefix wins (an unknown key is reported where its object starts). Prefers the key of an object member. */
export function locatePath(text, path, index = indexJson(text)) {
  let p = String(path || '')
  while (p) {
    const at = index.get(p + '#key') ?? index.get(p)
    if (at !== undefined) return { ...lineCol(text, at), offset: at, path: p }
    const cut = Math.max(p.lastIndexOf('.'), p.lastIndexOf('['))
    p = cut > 0 ? p.slice(0, cut) : ''
  }
  const root = index.get('')
  return root === undefined ? null : { ...lineCol(text, root), offset: root, path: '' }
}

/**
 * The first syntax error of a JSON text as { offset, expected } (a strict scan; JSON.parse's own message often has no position), or null when the text is valid.
 * `expected` is a key (value, key, colon, comma-brace, comma-bracket, quote, linebreak, shallow, end); EXPECTED_EN says it in English, strings.js (jx_<key>) in German too.
 */
export function findJsonError(text) {
  let i = 0
  const n = text.length
  const skip = () => {
    while (i < n && WS.test(text[i])) i++
  }
  const bad = (expected) => ({ offset: Math.min(i, n), expected })
  function str() {
    i++
    while (i < n && text[i] !== '"') {
      if (text[i] === '\\') i++
      else if (text[i] < ' ') return bad('linebreak')
      i++
    }
    if (i >= n) return bad('quote')
    i++
    return null
  }
  function val(depth) {
    skip()
    if (depth > 200) return bad('shallow')
    const c = text[i]
    if (c === '{') {
      i++
      skip()
      if (text[i] === '}') return void i++ ?? null
      for (;;) {
        skip()
        if (text[i] !== '"') return bad('key')
        let e = str()
        if (e) return e
        skip()
        if (text[i] !== ':') return bad('colon')
        i++
        e = val(depth + 1)
        if (e) return e
        skip()
        if (text[i] === ',') {
          i++
          continue
        }
        if (text[i] === '}') return void i++ ?? null
        return bad('comma-brace')
      }
    }
    if (c === '[') {
      i++
      skip()
      if (text[i] === ']') return void i++ ?? null
      for (;;) {
        const e = val(depth + 1)
        if (e) return e
        skip()
        if (text[i] === ',') {
          i++
          continue
        }
        if (text[i] === ']') return void i++ ?? null
        return bad('comma-bracket')
      }
    }
    if (c === '"') return str()
    const lit = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 40))
    if (!lit) return bad('value')
    i += lit[0].length
    return null
  }
  const e = val(0)
  if (e) return e
  skip()
  return i < n ? bad('end') : null
}

/** The position of a JSON.parse error from its message ("... at position 12 (line 2 column 3)" or an older "... at position 12"). */
export function locateJsonError(text, message) {
  const m = /line (\d+) column (\d+)/.exec(message || '')
  const pos = /position (\d+)/.exec(message || '')
  if (m) return { line: Number(m[1]), column: Number(m[2]), offset: pos ? Number(pos[1]) : undefined }
  if (pos) return { ...lineCol(text, Number(pos[1])), offset: Number(pos[1]) }
  if (/end of JSON input|Unexpected end/i.test(message || '')) return { ...lineCol(text, text.length), offset: text.length }
  return null
}

/** The line to point at for an error object (RecipeError, or the same fields from the worker): a position, or null. */
export function locateError(text, err) {
  if (!err) return null
  if (err.code === 'json') {
    const e = findJsonError(text)
    if (e) return { ...lineCol(text, e.offset), offset: e.offset, expected: e.expected }
    return locateJsonError(text, (err.args && err.args.why) || err.message)
  }
  if (err.path) return locatePath(text, err.path)
  return null
}
