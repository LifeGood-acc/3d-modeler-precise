import { SEG } from './recipe.js'

// Nominal tool marks before later features can change the hole rims.
export function holeReference(step, bounds) {
  const { placements, rot, mirror, shape } = step
  const z = rot.some(Boolean) ? 0 : shape.z ?? bounds.max[2]
  const centers = placements.map(({ t: [x, y, dz] }) => [x, y, z + dz])
  if (mirror) {
    const axis = 'xyz'.indexOf(mirror)
    centers.push(...centers.map((p) => p.map((v, k) => k === axis ? -v : v)))
  }
  return {
    centers,
    part: step.part,
    diameter: shape.d,
    rimDiameter: Math.max(shape.d, shape.counterbore?.d ?? 0, shape.countersink?.d ?? 0),
    vertical: !rot[0] && !rot[1],
    bounds
  }
}

const samePlane = (a, b) => Math.abs(a[2] - b[2]) <= 1e-6
const meshRims = new WeakMap()

/** Closed, clockwise rims where an upward face meets a descending face. */
function innerRims({ positions, indices }, plane) {
  const edges = new Map()
  const vertexCount = positions.length / 3
  const tolerance = Math.max(1, Math.abs(plane)) * 2 ** -22
  function visit(a, b, c) {
    if (Math.abs(positions[3 * a + 2] - plane) > tolerance || Math.abs(positions[3 * b + 2] - plane) > tolerance) return
    const height = positions[3 * c + 2] - plane
    if (height > tolerance) return
    const key = Math.min(a, b) * vertexCount + Math.max(a, b)
    if (!edges.has(key)) edges.set(key, { top: 0, wall: 0 })
    const edge = edges.get(key)
    if (height >= -tolerance) {
      const ax = positions[3 * a]
      const ay = positions[3 * a + 1]
      const dx = positions[3 * b] - ax
      const dy = positions[3 * b + 1] - ay
      if (dx * (positions[3 * c + 1] - ay) - dy * (positions[3 * c] - ax) <= 0) return
      edge.top++
      edge.a = a
      edge.b = b
    } else edge.wall++
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2]
    visit(a, b, c)
    visit(b, c, a)
    visit(c, a, b)
  }

  const successors = new Map()
  const incoming = new Map()
  for (const { a, b, top, wall } of edges.values()) {
    if (top !== 1 || wall !== 1) continue
    if (successors.has(a)) successors.set(a, null)
    else successors.set(a, b)
    incoming.set(b, (incoming.get(b) ?? 0) + 1)
  }
  const seen = new Set()
  const rings = []
  for (const start of successors.keys()) {
    if (seen.has(start)) continue
    const originX = positions[3 * start], originY = positions[3 * start + 1]
    let a = start
    let area = 0
    const segments = []
    while (!seen.has(a) && incoming.get(a) === 1) {
      seen.add(a)
      const b = successors.get(a)
      if (b == null) break
      const ax = positions[3 * a], ay = positions[3 * a + 1]
      const bx = positions[3 * b], by = positions[3 * b + 1]
      area += (ax - originX) * (by - originY) - (ay - originY) * (bx - originX)
      segments.push(ax, ay, positions[3 * a + 2], bx, by, positions[3 * b + 2])
      a = b
    }
    if (a === start && area < 0) rings.push(segments)
  }
  return rings
}

/** Segments of the unique retained hole rim in this one final part, or undefined. */
export function retainedHoleRim(mesh, [x, y, z], radius) {
  if (!mesh) return
  const plane = Math.fround(z)
  if (!meshRims.has(mesh)) meshRims.set(mesh, new Map())
  const byPlane = meshRims.get(mesh)
  if (!byPlane.has(plane)) byPlane.set(plane, innerRims(mesh, plane))
  // Splitting the original polygon can put vertices anywhere on a chord.
  const band = radius * (1 - Math.cos(Math.PI / SEG)) + Math.max(Math.abs(x), Math.abs(y), radius, 1) * 2 ** -22
  let match
  for (const ring of byPlane.get(plane)) {
    let crossings = 0
    let i = 0
    for (; i < ring.length; i += 6) {
      const ax = ring[i], ay = ring[i + 1], bx = ring[i + 3], by = ring[i + 4]
      if (Math.abs(Math.hypot(ax - x, ay - y) - radius) > band) break
      if ((ay > y) !== (by > y) && ax + (bx - ax) * (y - ay) / (by - ay) > x) crossings++
    }
    if (i !== ring.length || crossings % 2 !== 1) continue
    if (match) return
    match = ring
  }
  return match
}

/** Choose the nearest confirmed single-hole partner, or confirm both centers of a two-hole pattern. */
function retainedPair(references, selected, mesh, rims) {
  const reference = references[selected]
  const [firstRim, secondRim] = rims
  if (!firstRim || reference.centers.length > 2) return
  const [a, b] = reference.centers
  const candidates = b ? [[selected, reference, b]] :
    Object.entries(references)
      .filter(([index, other]) => Number(index) !== selected && other.part === reference.part && other.vertical && other.centers.length === 1)
      .map(([index, other]) => [Number(index), other, other.centers[0]])
  const ordered = candidates
    .filter(([, , center]) => samePlane(a, center))
    .map(([index, other, center]) => ({ index, other, center, distance: Math.hypot(center[0] - a[0], center[1] - a[1]) }))
    .filter(({ distance }) => distance > 0)
    .sort((left, right) => left.distance - right.distance)
  for (const candidate of ordered) {
    const rim = candidate.index === selected ? secondRim : retainedHoleRim(mesh, candidate.center, candidate.other.rimDiameter / 2)
    if (!rim || rim === firstRim) continue
    return { ...candidate, rim }
  }
}

/** Draw tool centers as crosses. Draw circles and compare rims only on the finished part. */
export function holeGuide(references, selected, mesh) {
  const reference = references[selected]
  const { centers, rimDiameter, vertical, bounds } = reference
  const lines = []
  const line = (a, b) => lines.push(...a, ...b)
  const cross = ([x, y, z], diameter) => {
    const length = diameter / 6
    line([x - length, y, z], [x + length, y, z])
    line([x, y - length, z], [x, y + length, z])
  }
  for (const center of centers) cross(center, reference.diameter)
  const [a] = centers
  const rims = centers.map((center) => vertical ? retainedHoleRim(mesh, center, rimDiameter / 2) : undefined)
  for (const rim of new Set(rims)) if (rim) for (const value of rim) lines.push(value)
  const result = { lines, hasToolOnly: rims.some((rim) => !rim) }
  if (!rims[0]) return result
  if (a.every((v, k) => v >= bounds.min[k] && v <= bounds.max[k])) {
    result.edge = [0, 1].map((k) => {
      const end = [...a]
      end[k] = a[k] - bounds.min[k] <= bounds.max[k] - a[k] ? bounds.min[k] : bounds.max[k]
      line(a, end)
      return Math.abs(a[k] - end[k])
    })
  }
  const pair = retainedPair(references, selected, mesh, rims)
  if (pair) {
    if (pair.index !== selected) {
      result.partnerIndex = pair.index
      cross(pair.center, pair.other.diameter)
      for (const value of pair.rim) lines.push(value)
    }
    result.distance = pair.distance
    line(a, pair.center)
    const combinedRadii = (rimDiameter + pair.other.rimDiameter) / 2
    if (pair.distance >= combinedRadii) result.gap = pair.distance - combinedRadii
  }
  return result
}
