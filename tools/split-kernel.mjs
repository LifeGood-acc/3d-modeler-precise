#!/usr/bin/env node
// The OpenCascade module as linked WebAssembly modules (items 1187, 1206). Orca serves a WebAssembly file of at most 16 MiB to a plugin frame (it
// reads the whole file to check its digest; Orca 1.4.304: 16,777,216 bytes), and the catalog takes no .gz file and no file that only looks like a
// known format; the npm module is 22,942,327 bytes. So the module is split the way binaryen's wasm-split does it, into two modules that are each
// complete, valid WebAssembly (WebAssembly.validate is true for each):
//   replicad_single.1.wasm (main): the npm module with the bodies of the largest functions replaced by a short forward through a second table
//     ("$u"); every function, global, table, the memory and the tag are exported as well, under names starting with "$".
//   replicad_single.2.wasm (moved): imports all of that from the main module in index order (module name "p"), so the moved function bodies keep
//     every index they use and are copied BYTE FOR BYTE; an active element segment puts them into "$u" when the module is instantiated.
// Nothing in a function body is rewritten; types, imports, data, the original table and the original exports stay as they were.
// editor/src/kernel-parts.js loads and checks the parts (length and SHA-256 of each, listed in replicad_single.parts.json) and instantiates the moved
// module right after the main one, before the glue runs any code.
//
//   node tools/split-kernel.mjs <replicad_single.wasm> [folder]     replace the module with your own build (folder: editor/vendor/occt)
//
// Only the files replicad_single.<n>.wasm and replicad_single.parts.json in that folder are written or removed. A module whose functions use an
// instruction this tool does not know is refused (nothing written); functions that name a data or element segment or use ref.func stay in the main
// module.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PART_BYTES = 15 * 1024 * 1024 // each module at most this, below Orca's 16 MiB per checked file
export const MANIFEST = 'replicad_single.parts.json'
export const PART_NAME = /^replicad_single\.\d+\.wasm$/
export const LINK = 'p' // module name under which the moved module imports the main module
const sha = (b) => createHash('sha256').update(b).digest('hex')
const HEADER = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])

// ---- writing ---------------------------------------------------------------------------------------------------------------------------------------
const uleb = (n) => {
  const out = []
  do {
    let byte = n % 128
    n = Math.floor(n / 128)
    if (n) byte |= 0x80
    out.push(byte)
  } while (n)
  return Buffer.from(out)
}
const sleb32 = (n) => {
  const out = []
  for (;;) {
    const byte = n & 0x7f
    n >>= 7
    if ((n === 0 && !(byte & 0x40)) || (n === -1 && byte & 0x40)) return Buffer.from([...out, byte])
    out.push(byte | 0x80)
  }
}
const name = (s) => Buffer.concat([uleb(Buffer.byteLength(s)), Buffer.from(s)])
const vec = (items) => Buffer.concat([uleb(items.length), ...items])
const section = (id, body) => Buffer.concat([Buffer.from([id]), uleb(body.length), body])

// ---- reading ---------------------------------------------------------------------------------------------------------------------------------------
function reader(b, at = 0) {
  const r = {
    p: at,
    u() {
      let v = 0
      let s = 0
      let x
      do {
        x = b[r.p++]
        v += (x & 0x7f) * 2 ** s
        s += 7
      } while (x & 0x80)
      return v
    },
    skipLeb() {
      while (b[r.p++] & 0x80);
    },
    bytes(n) {
      r.p += n
      return b.subarray(r.p - n, r.p)
    },
    limits() {
      const f = b[r.p++]
      const min = r.u()
      return f & 1 ? { min, max: r.u() } : { min }
    }
  }
  return r
}

/** The sections of a module: [{ id, body }] in file order. */
function sections(b) {
  if (b.length < 8 || !b.subarray(0, 8).equals(HEADER)) throw new Error('not a WebAssembly module (no \\0asm header of version 1)')
  const r = reader(b, 8)
  const out = []
  while (r.p < b.length) {
    const id = b[r.p++]
    const size = r.u()
    if (r.p + size > b.length) throw new Error('a section runs past the end of the module')
    out.push({ id, body: b.subarray(r.p, r.p + size) })
    r.p += size
  }
  return out
}

const valtypeOk = (t) => [0x7f, 0x7e, 0x7d, 0x7c, 0x7b, 0x70, 0x6f].includes(t)

/** Walks one function body (after its size), returns the set of features that keep it in the main module; throws on an unknown instruction. */
export function scanBody(b, start, end) {
  const r = reader(b, start)
  const keep = new Set()
  const locals = r.u()
  for (let j = 0; j < locals; j++) {
    r.u()
    if (!valtypeOk(b[r.p++])) throw new Error('a local of a type this tool does not know')
  }
  const memarg = () => {
    if (r.u() & 64) r.u()
    r.u()
  }
  while (r.p < end) {
    const op = b[r.p++]
    if (op <= 0x01 || op === 0x05 || op === 0x0a || op === 0x0b || op === 0x0f || op === 0x19 || op === 0x1a || op === 0x1b || op === 0xd1) continue
    if (op >= 0x45 && op <= 0xc4) continue // numeric instructions without immediates
    if (op >= 0x28 && op <= 0x3e) {
      memarg()
      continue
    }
    switch (op) {
      case 0x02: case 0x03: case 0x04: case 0x06: // block, loop, if, try: block type
        r.skipLeb()
        break
      case 0x07: case 0x08: case 0x09: case 0x18: // catch, throw (tag), rethrow, delegate (depth)
      case 0x0c: case 0x0d: case 0x10: case 0x12: // br, br_if, call, return_call
      case 0x20: case 0x21: case 0x22: case 0x23: case 0x24: case 0x25: case 0x26: case 0x3f: case 0x40:
        r.u()
        break
      case 0x1f: { // try_table
        r.skipLeb()
        const n = r.u()
        for (let k = 0; k < n; k++) {
          if (b[r.p++] < 2) r.u()
          r.u()
        }
        break
      }
      case 0x0e: {
        const n = r.u()
        for (let k = 0; k <= n; k++) r.u()
        break
      }
      case 0x11: case 0x13:
        r.u()
        r.u()
        break
      case 0x1c: {
        const n = r.u()
        for (let k = 0; k < n; k++) if (!valtypeOk(b[r.p++])) throw new Error('select with a type this tool does not know')
        break
      }
      case 0x41: case 0x42: case 0xd0:
        r.skipLeb()
        break
      case 0x43:
        r.p += 4
        break
      case 0x44:
        r.p += 8
        break
      case 0xd2: // ref.func: the moved module would have to declare the function
        r.u()
        keep.add('ref.func')
        break
      case 0xfc: {
        const s = r.u()
        if (s <= 7) break
        if (s === 8 || s === 9 || s === 12 || s === 13) keep.add('segment') // memory.init, data.drop, table.init, elem.drop name a segment of the main module
        if (s === 8 || s === 10 || s === 12 || s === 14) {
          r.u()
          r.u()
        } else if (s === 9 || s === 11 || s === 13 || (s >= 15 && s <= 17)) r.u()
        else throw new Error(`unknown instruction 0xfc ${s}`)
        break
      }
      case 0xfd: {
        const s = r.u()
        if (s <= 11 || s === 92 || s === 93) memarg()
        else if (s === 12 || s === 13) r.p += 16
        else if (s >= 21 && s <= 34) r.p += 1
        else if (s >= 84 && s <= 91) {
          memarg()
          r.p += 1
        } else if (s > 0x113) throw new Error(`unknown instruction 0xfd ${s}`)
        break
      }
      default:
        throw new Error(`unknown instruction 0x${op.toString(16)}`)
    }
  }
  if (r.p !== end) throw new Error('a function body does not end where its size says')
  return keep
}

/** Parses what the split needs. */
function parse(b) {
  const secs = sections(b)
  for (const s of secs) if (s.id === 8) throw new Error('the module has a start function; the moved module could not be linked before it runs')
  const byId = (id) => secs.find((s) => s.id === id)
  const m = { secs, types: [], imports: [], funcTypes: [], tables: [], globals: [], tags: 0, memories: 0, exports: [] }
  const t = byId(1)
  if (t) {
    const r = reader(t.body)
    const n = r.u()
    for (let i = 0; i < n; i++) {
      const at = r.p
      if (t.body[r.p++] !== 0x60) throw new Error('a type this tool does not know')
      const np = r.u()
      for (let k = 0; k < np; k++) if (!valtypeOk(t.body[r.p++])) throw new Error('a parameter type this tool does not know')
      const nr = r.u()
      for (let k = 0; k < nr; k++) if (!valtypeOk(t.body[r.p++])) throw new Error('a result type this tool does not know')
      m.types.push({ params: np, bytes: t.body.subarray(at, r.p) })
    }
  }
  const imp = byId(2)
  const importedFuncs = []
  if (imp) {
    const r = reader(imp.body)
    const n = r.u()
    for (let i = 0; i < n; i++) {
      r.bytes(r.u())
      r.bytes(r.u())
      const kind = imp.body[r.p++]
      if (kind === 0) importedFuncs.push(r.u())
      else if (kind === 1) {
        const type = imp.body[r.p++]
        m.tables.push({ type, ...r.limits() })
      } else if (kind === 2) {
        r.limits()
        m.memories++
      } else if (kind === 3) {
        const at = r.p
        r.p += 2
        m.globals.push(imp.body.subarray(at, r.p))
      } else if (kind === 4) {
        r.p++
        r.u()
        m.tags++
      } else throw new Error('an import kind this tool does not know')
    }
  }
  m.importedFuncs = importedFuncs.length
  const fn = byId(3)
  if (fn) {
    const r = reader(fn.body)
    const n = r.u()
    for (let i = 0; i < n; i++) m.funcTypes.push(r.u())
  }
  m.allFuncTypes = [...importedFuncs, ...m.funcTypes]
  const tab = byId(4)
  if (tab) {
    const r = reader(tab.body)
    const n = r.u()
    for (let i = 0; i < n; i++) {
      const type = tab.body[r.p++]
      m.tables.push({ type, ...r.limits() })
    }
  }
  const mem = byId(5)
  if (mem) m.memories += reader(mem.body).u()
  const tag = byId(13)
  if (tag) m.tags += reader(tag.body).u()
  const glob = byId(6)
  if (glob) {
    const r = reader(glob.body)
    const n = r.u()
    for (let i = 0; i < n; i++) {
      const gt = r.bytes(2)
      m.globals.push(gt)
      // init expression: constant instructions until end
      for (;;) {
        const op = glob.body[r.p++]
        if (op === 0x0b) break
        if (op === 0x41 || op === 0x42 || op === 0x23 || op === 0xd2 || op === 0xd0) r.skipLeb()
        else if (op === 0x43) r.p += 4
        else if (op === 0x44) r.p += 8
        else throw new Error('a global initialiser this tool does not know')
      }
    }
  }
  const exp = byId(7)
  if (exp) {
    const r = reader(exp.body)
    const n = r.u()
    for (let i = 0; i < n; i++) {
      const at = r.p
      const nm = r.bytes(r.u()).toString()
      r.p++
      r.u()
      m.exports.push({ name: nm, bytes: exp.body.subarray(at, r.p) })
    }
  }
  const code = byId(10)
  m.bodies = []
  if (code) {
    const r = reader(code.body)
    const n = r.u()
    if (n !== m.funcTypes.length) throw new Error('the code and function sections do not agree')
    for (let i = 0; i < n; i++) {
      const size = r.u()
      const start = r.p
      const keep = scanBody(code.body, start, start + size)
      m.bodies.push({ start, size, keep, body: code.body.subarray(start, start + size) })
      r.p += size
    }
  }
  if (m.memories !== 1) throw new Error('the module must have exactly one memory')
  for (const e of m.exports) if (e.name.startsWith('$')) throw new Error('the module already exports a name starting with "$"')
  return m
}

const exportEntry = (nm, kind, index) => Buffer.concat([name(nm), Buffer.from([kind]), uleb(index)])

/** Builds both modules for a given set of moved (defined) function numbers; returns [main, moved]. */
function build(m, moved) {
  const nf = m.allFuncTypes.length
  const movedList = [...moved].sort((a, c) => a - c)
  const slot = new Map(movedList.map((d, k) => [d, k]))
  const extraTable = m.tables.length // index of the new table in the main module
  // main module
  const main = [HEADER]
  for (const s of m.secs) {
    if (s.id === 4) {
      const r = reader(s.body)
      const n = r.u()
      main.push(section(4, Buffer.concat([uleb(n + 1), s.body.subarray(r.p), Buffer.from([0x70, 0x01]), uleb(movedList.length), uleb(movedList.length)])))
    } else if (s.id === 7) {
      const extra = []
      for (let i = 0; i < nf; i++) extra.push(exportEntry('$f' + i.toString(36), 0, i))
      for (let i = 0; i < m.tables.length + 1; i++) extra.push(exportEntry('$t' + i, 1, i))
      extra.push(exportEntry('$m', 2, 0))
      for (let i = 0; i < m.globals.length; i++) extra.push(exportEntry('$g' + i, 3, i))
      for (let i = 0; i < m.tags; i++) extra.push(exportEntry('$e' + i, 4, i))
      main.push(section(7, vec([...m.exports.map((e) => e.bytes), ...extra])))
    } else if (s.id === 10) {
      const bodies = m.bodies.map((f, d) => {
        if (!slot.has(d)) return Buffer.concat([uleb(f.size), f.body])
        const type = m.funcTypes[d]
        const code = [uleb(0)]
        for (let k = 0; k < m.types[type].params; k++) code.push(Buffer.from([0x20]), uleb(k))
        code.push(Buffer.from([0x41]), sleb32(slot.get(d)), Buffer.from([0x11]), uleb(type), uleb(extraTable), Buffer.from([0x0b]))
        const body = Buffer.concat(code)
        return Buffer.concat([uleb(body.length), body])
      })
      main.push(section(10, vec(bodies)))
    } else main.push(section(s.id, s.body))
  }
  if (!m.secs.some((s) => s.id === 4)) throw new Error('the module has no table section') // emscripten always has one; keeps the section order simple
  // moved module
  const imports = []
  for (let i = 0; i < nf; i++) imports.push(Buffer.concat([name(LINK), name('$f' + i.toString(36)), Buffer.from([0]), uleb(m.allFuncTypes[i])]))
  m.tables.forEach((t, i) => imports.push(Buffer.concat([name(LINK), name('$t' + i), Buffer.from([1, t.type, 0x00]), uleb(0)])))
  imports.push(Buffer.concat([name(LINK), name('$t' + extraTable), Buffer.from([1, 0x70, 0x00]), uleb(0)]))
  imports.push(Buffer.concat([name(LINK), name('$m'), Buffer.from([2, 0x00]), uleb(0)]))
  m.globals.forEach((g, i) => imports.push(Buffer.concat([name(LINK), name('$g' + i), Buffer.from([3]), g])))
  for (let i = 0; i < m.tags; i++) {
    const tagType = tagTypeOf(m, i)
    imports.push(Buffer.concat([name(LINK), name('$e' + i), Buffer.from([4, 0x00]), uleb(tagType)]))
  }
  const typeSec = m.secs.find((s) => s.id === 1)
  const movedFirst = nf // the moved bodies follow the imported functions
  const elem = Buffer.concat([uleb(1), Buffer.from([0x02]), uleb(extraTable), Buffer.from([0x41, 0x00, 0x0b, 0x00]), vec(movedList.map((_, k) => uleb(movedFirst + k)))])
  const movedMod = Buffer.concat([
    HEADER,
    section(1, typeSec.body),
    section(2, vec(imports)),
    section(3, vec(movedList.map((d) => uleb(m.funcTypes[d])))),
    section(9, elem),
    section(10, vec(movedList.map((d) => Buffer.concat([uleb(m.bodies[d].size), m.bodies[d].body]))))
  ])
  return [Buffer.concat(main), movedMod]
}

function tagTypeOf(m, i) {
  let k = 0
  const imp = m.secs.find((s) => s.id === 2)
  if (imp) {
    const r = reader(imp.body)
    const n = r.u()
    for (let j = 0; j < n; j++) {
      r.bytes(r.u())
      r.bytes(r.u())
      const kind = imp.body[r.p++]
      if (kind === 0) r.u()
      else if (kind === 1) {
        r.p++
        r.limits()
      } else if (kind === 2) r.limits()
      else if (kind === 3) r.p += 2
      else {
        r.p++
        const t = r.u()
        if (k++ === i) return t
      }
    }
  }
  const tag = m.secs.find((s) => s.id === 13)
  const r = reader(tag.body)
  const n = r.u()
  for (let j = 0; j < n; j++) {
    r.p++
    const t = r.u()
    if (k++ === i) return t
  }
  throw new Error('tag not found')
}

/**
 * Splits a module into one or two valid WebAssembly modules of at most PART_BYTES each (one if it is small enough already).
 * The largest movable function bodies move first (ties: lower number first), so the result is the same for the same input.
 */
export function splitKernel(bytes) {
  bytes = Buffer.from(bytes)
  const m = parse(bytes)
  let parts
  if (bytes.length <= PART_BYTES) parts = [bytes]
  else {
    const order = m.bodies.map((f, d) => ({ d, size: f.size, ok: !f.keep.size })).filter((x) => x.ok).sort((a, c) => c.size - a.size || a.d - c.d)
    const moved = new Set()
    let i = 0
    let need = bytes.length - PART_BYTES + 1024 * 1024 // first guess: the exports the main module gains, about 10 bytes per function
    for (;;) {
      while (need > 0 && i < order.length) {
        moved.add(order[i].d)
        need -= order[i].size
        i++
      }
      parts = build(m, moved)
      if (parts[0].length <= PART_BYTES) break
      if (i >= order.length) throw new Error('the module cannot be split into parts of at most 15 MiB')
      need = parts[0].length - PART_BYTES
    }
    if (parts[1].length > PART_BYTES) throw new Error('the moved part would be larger than 15 MiB')
  }
  for (const p of parts) if (!WebAssembly.validate(p)) throw new Error('a part is not valid WebAssembly')
  const files = parts.map((b, k) => ({ file: `replicad_single.${k + 1}.wasm`, bytes: b }))
  const manifest = {
    module: 'replicad_single.wasm',
    bytes: bytes.length,
    sha256: sha(bytes),
    link: LINK,
    parts: files.map((p, k) => ({ file: p.file, bytes: p.bytes.length, sha256: sha(p.bytes), role: k === 0 ? 'main' : 'moved' }))
  }
  return { parts: files, manifest }
}

export function writeKernel(dir, bytes) {
  const { parts, manifest } = splitKernel(bytes)
  for (const n of readdirSync(dir)) if (PART_NAME.test(n)) rmSync(join(dir, n))
  for (const p of parts) writeFileSync(join(dir, p.file), p.bytes)
  writeFileSync(join(dir, MANIFEST), JSON.stringify(manifest, null, 2) + '\n')
  return manifest
}

/** Reads the parts below `dir` in the order of the manifest, each checked by length and SHA-256; returns [Buffer, ...]. */
export function readKernel(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8'))
  if (!Array.isArray(manifest.parts) || !manifest.parts.length || manifest.parts.length > 2 || !manifest.parts.every((p, k) => PART_NAME.test(p.file) && p.role === (k === 0 ? 'main' : 'moved'))) throw new Error(`${MANIFEST}: no valid list of parts`)
  return manifest.parts.map((p) => {
    const b = readFileSync(join(dir, p.file))
    if (b.length !== p.bytes || sha(b) !== p.sha256) throw new Error(`${p.file} does not match ${MANIFEST}`)
    return b
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, folder, ...rest] = process.argv.slice(2)
  if (!file || rest.length || file.startsWith('-')) {
    console.error('usage: node tools/split-kernel.mjs <replicad_single.wasm> [folder]')
    process.exit(2)
  }
  const dir = folder || fileURLToPath(new URL('../editor/vendor/occt/', import.meta.url))
  try {
    const m = writeKernel(dir, readFileSync(file))
    console.log(`${m.parts.length} modules (${m.parts.map((p) => p.bytes).join(' + ')} bytes) from ${m.bytes} bytes, SHA-256 ${m.sha256}`)
  } catch (e) {
    console.error(String(e.message || e))
    process.exit(1)
  }
}
