// The assembly as the page shows it: the meshes of the parts put where their instances sit (and pulled apart on request), which triangles belong to a misfit,
// and the words for a pair. Pure; runs in Node.
import { placementOf } from './assembly.js'

/** The parts of a build as a list, also when there is only one (then the build has no list). */
export const partsOf = (build) => build.partList || [build.part]

/** How far each instance moves at `amount` (0 to 1): away from the middle of the whole; parts around the same middle (a pin in its bore) move up, one after the other. */
export function explodeOffsets(boxes, amount) {
  const all = { min: [0, 1, 2].map((k) => Math.min(...boxes.map((b) => b.min[k]))), max: [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b.max[k]))) }
  const middle = [0, 1, 2].map((k) => (all.min[k] + all.max[k]) / 2)
  const diagonal = Math.hypot(...[0, 1, 2].map((k) => all.max[k] - all.min[k]))
  let central = 0
  return boxes.map((b) => {
    const away = [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2 - middle[k])
    if (Math.hypot(...away) < 0.02 * diagonal) return [0, 0, amount * 0.8 * diagonal * central++]
    return away.map((v) => v * amount * 1.5)
  })
}

/**
 * plan.assembly + the parts -> { part: { positions, indices } (one mesh), counts (triangles of each instance), boxes (of each instance, not pulled apart), mask, rest() (the positions
 * when nothing is pulled apart) }.
 * `misfits`: a Set of instance indexes to mark; mask is null when there are none.
 */
export function assemblyShape(assembly, parts, { amount = 0, misfits = new Set() } = {}) {
  const placed = assembly.instances.map((inst) => {
    const { positions, indices } = parts[inst.part]
    const { r, t } = placementOf(inst)
    const out = new Float32Array(positions.length)
    const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
    for (let i = 0; i < positions.length; i += 3)
      for (let k = 0; k < 3; k++) {
        const v = r[k][0] * positions[i] + r[k][1] * positions[i + 1] + r[k][2] * positions[i + 2] + t[k]
        out[i + k] = v
        if (v < box.min[k]) box.min[k] = v
        if (v > box.max[k]) box.max[k] = v
      }
    return { positions: out, indices, box }
  })
  const boxes = placed.map((p) => p.box)
  const offsets = amount > 0 ? explodeOffsets(boxes, amount) : null
  const joined = (moves) => {
    const out = new Float32Array(placed.reduce((n, p) => n + p.positions.length, 0))
    let at = 0
    placed.forEach((p, n) => {
      for (let i = 0; i < p.positions.length; i++) out[at + i] = p.positions[i] + (moves ? moves[n][i % 3] : 0)
      at += p.positions.length
    })
    return out
  }
  const positions = joined(offsets)
  const indices = new Uint32Array(placed.reduce((n, p) => n + p.indices.length, 0))
  const mask = misfits.size ? new Uint8Array(indices.length / 3) : null
  let vo = 0
  let io = 0
  placed.forEach((p, n) => {
    for (let i = 0; i < p.indices.length; i++) indices[io + i] = p.indices[i] + vo / 3
    if (misfits.has(n)) mask.fill(1, io / 3, (io + p.indices.length) / 3)
    vo += p.positions.length
    io += p.indices.length
  })
  return { part: { positions, indices }, counts: placed.map((p) => p.indices.length / 3), boxes, mask, rest: () => (offsets ? joined(null) : positions) }
}

/** The assembly as parts to export: one per instance, where it sits, under the id of the instance. */
export const assembledParts = (assembly, parts) => {
  const { part, counts, boxes } = assemblyShape(assembly, parts)
  let vo = 0
  let io = 0
  const list = assembly.instances.map((inst, n) => {
    const vertices = parts[inst.part].positions.length
    const indices = part.indices.slice(io, io + counts[n] * 3).map((i) => i - vo / 3)
    const out = { ...parts[inst.part], name: inst.id, positions: part.positions.slice(vo, vo + vertices), indices, normals: null }
    vo += vertices
    io += counts[n] * 3
    return out
  })
  return { parts: list, part, size: sizeOf(boxes) }
}
/** The size of everything inside a list of boxes. */
export const sizeOf = (boxes) => [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b.max[k])) - Math.min(...boxes.map((b) => b.min[k])))

/**
 * The parts list: how often each part is needed. (The mesh of a build with one part carries the name of the recipe, so that part is named by the plan.) `numbers`: [{ name, size_mm, volume_mm3 }] in the order of the parts, `density` in g/cm³ ->
 * { rows: [{ name, count, size_mm, volume_cm3, weight_g }] (count 0: a part the assembly does not use), pieces, weight_g (of all pieces) }.
 */
export function partsList(assembly, numbers, density) {
  const rows = numbers.map((p, k) => ({ name: (numbers.length === 1 && assembly.parts[0]) || p.name, count: assembly.instances.filter((x) => x.part === k).length, size_mm: p.size_mm, volume_cm3: p.volume_mm3 / 1000, weight_g: (p.volume_mm3 / 1000) * density }))
  return { rows, pieces: rows.reduce((n, r) => n + r.count, 0), weight_g: rows.reduce((n, r) => n + r.count * r.weight_g, 0) }
}
/** The numbers of each part of a build, also when there is only one (then the build gives them for the whole). */
export const numbersOf = (build) => build.analysis.perPart || [{ name: build.part.name, size_mm: build.analysis.size_mm, volume_mm3: build.analysis.volume_mm3 }]

/** The indexes of the instances that are in a pair which does not fit. */
export function misfitsOf(instances, pairs) {
  const index = new Map(instances.map((x, i) => [x.id, i]))
  return new Set(pairs.filter((p) => !p.ok).flatMap((p) => [index.get(p.a), index.get(p.b)]))
}

/** Where to look for a pair: { center, radius, mark }: the overlap itself when there is one (marked), else around both parts. */
export function spotOf(pair, instances, boxes) {
  const [a, b] = [pair.a, pair.b].map((id) => boxes[instances.findIndex((x) => x.id === id)])
  const half = (box) => Math.hypot(...[0, 1, 2].map((k) => box.max[k] - box.min[k])) / 2
  if (pair.at_mm) return { center: pair.at_mm, radius: Math.max(Math.min(half(a), half(b)), 1), mark: true }
  const both = { min: a.min.map((v, k) => Math.min(v, b.min[k])), max: a.max.map((v, k) => Math.max(v, b.max[k])) }
  return { center: both.min.map((v, k) => (v + both.max[k]) / 2), radius: Math.max(half(both), 1), mark: false }
}

/** Text keys for a pair: what was measured and what was wanted, each [key, args]. `num(v, digits)` formats a number. */
export function pairWords(p, num) {
  const names = { a: p.a, b: p.b }
  const found = {
    overlap: () => ['fit_overlap', { ...names, v: num(p.overlap_mm3, 3) }],
    contact: () => (p.gap_mm > 1e-3 ? ['fit_contact_about', { ...names, g: num(p.gap_mm, 3) }] : ['fit_contact', names]),
    gap: () => ['fit_gap', { ...names, g: num(p.gap_mm, 3) }],
    apart: () => ['fit_apart', { ...names, d: num(p.searched_mm, 1) }]
  }[p.state]()
  const min = p.min === null ? '' : num(p.min, 3)
  const max = p.max === null ? '' : num(p.max, 3)
  const wanted = p.expect !== 'gap' ? ['fit_want_' + (p.expect || 'none'), {}] : min && max ? ['fit_want_range', { min, max }] : min ? ['fit_want_min', { min }] : ['fit_want_max', { max }]
  return { found, wanted }
}
