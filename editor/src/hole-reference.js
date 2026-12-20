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
const levelsByMesh = new WeakMap()

/** Indexed edges between an upward-facing cap and a wall extending below it. */
function capEdges(mesh, z) {
  let levels = levelsByMesh.get(mesh)
  if (!levels) {
    levels = new Map()
    levelsByMesh.set(mesh, levels)
  }
  const plane = Math.fround(z)
  if (levels.has(plane)) return levels.get(plane)
  const { positions, indices } = mesh
  const tolerance = Math.max(1, Math.abs(plane)) * 2 ** -22
  const edges = new Map()
  function visit(a, b, c) {
    if (Math.abs(positions[a + 2] - plane) > tolerance || Math.abs(positions[b + 2] - plane) > tolerance) return
    const height = positions[c + 2] - plane
    if (height > tolerance) return
    const dx = positions[b] - positions[a]
    const dy = positions[b + 1] - positions[a + 1]
    const top = height >= -tolerance
    if (top && dx * (positions[c + 1] - positions[a + 1]) - dy * (positions[c] - positions[a]) <= 0) return
    const key = Math.min(a, b) * positions.length + Math.max(a, b)
    if (!edges.has(key)) edges.set(key, { top: 0, wall: 0 })
    const edge = edges.get(key)
    if (top) {
      Object.assign(edge, { a, b })
      edge.top++
    } else {
      edge.wall++
    }
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2]
    visit(a, b, c)
    visit(b, c, a)
    visit(c, a, b)
  }
  const cap = [...edges.values()].filter(({ top, wall }) => top === 1 && wall === 1)
  levels.set(plane, cap)
  return cap
}

/** Return the actual closed inner-rim segments on the finished part, when it retains this tool's rim. */
export function retainedHoleRim(mesh, [x, y, z], radius) {
  if (!mesh) return
  const { positions } = mesh
  // A vertex created by splitting a circular tool facet can lie between its chord and the nominal arc.
  const band = radius * (1 - Math.cos(Math.PI / SEG)) + Math.max(Math.abs(x), Math.abs(y), radius, 1) * 2 ** -22
  const atRadius = (px, py) => Math.abs(Math.hypot(px - x, py - y) - radius) <= band
  const next = new Map()
  const segments = []
  let crossings = 0
  for (const { a, b } of capEdges(mesh, z)) {
    const ax = positions[a], ay = positions[a + 1], bx = positions[b], by = positions[b + 1]
    if (!atRadius(ax, ay) || !atRadius(bx, by)) continue
    // On the oriented cap edge the material is left and the hole is right.
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0) continue
    if (next.has(a)) return
    next.set(a, b)
    segments.push(ax, ay, positions[a + 2], bx, by, positions[b + 2])
    if ((ay > y) !== (by > y) && ax + (bx - ax) * (y - ay) / (by - ay) > x) crossings++
  }
  if (next.size < 3 || crossings % 2 !== 1) return
  const start = next.keys().next().value
  let node = start
  for (let i = 1; i <= next.size; i++) {
    node = next.get(node)
    if (node === undefined) return
    if (node === start) return i === next.size ? segments : undefined
  }
}

/** Choose the nearest confirmed single-hole partner, or confirm both centers of a two-hole pattern. */
function retainedPair(references, selected, mesh, firstRim) {
  const reference = references[selected]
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
    const rim = retainedHoleRim(mesh, candidate.center, candidate.other.rimDiameter / 2)
    if (!rim) continue
    // Both tool references can match the same retained loop within the coordinate tolerance.
    // Rim segments are emitted in the indexed mesh's edge order.
    if (rim.length === firstRim.length && rim.every((value, i) => value === firstRim[i])) continue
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
  const result = { lines }
  if (!vertical) return result
  if (a.every((v, k) => v >= bounds.min[k] && v <= bounds.max[k])) {
    result.edge = [0, 1].map((k) => {
      const end = [...a]
      end[k] = a[k] - bounds.min[k] <= bounds.max[k] - a[k] ? bounds.min[k] : bounds.max[k]
      line(a, end)
      return Math.abs(a[k] - end[k])
    })
  }
  const firstRim = retainedHoleRim(mesh, a, rimDiameter / 2)
  if (firstRim) for (const value of firstRim) lines.push(value)
  const pair = retainedPair(references, selected, mesh, firstRim)
  if (pair) {
    if (pair.index !== selected) {
      result.partnerIndex = pair.index
      cross(pair.center, pair.other.diameter)
    }
    for (const value of pair.rim) lines.push(value)
    result.distance = pair.distance
    line(a, pair.center)
    const combinedRadii = (rimDiameter + pair.other.rimDiameter) / 2
    if (pair.distance >= combinedRadii) result.gap = pair.distance - combinedRadii
  }
  return result
}
