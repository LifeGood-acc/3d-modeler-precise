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
    diameter: shape.d,
    rimDiameter: Math.max(shape.d, shape.counterbore?.d ?? 0, shape.countersink?.d ?? 0),
    vertical: !rot[0] && !rot[1],
    part: step.part,
    bounds
  }
}

const sameHeight = (a, b) => Math.abs(a[2] - b[2]) < 1e-6
const separation = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1])

/** Match a selected single hole to the nearest single hole on the same part and plane. */
export function pairedHole(references, selected) {
  const first = references[selected]
  if (!first?.vertical || first.centers.length !== 1) return null
  const [a] = first.centers
  let partner = null
  let distance = Infinity
  for (const [key, ref] of Object.entries(references)) {
    const index = Number(key)
    if (index === selected || !ref.vertical || ref.part !== first.part || ref.centers.length !== 1) continue
    const [b] = ref.centers
    if (!sameHeight(a, b)) continue
    const between = separation(a, b)
    if (between > 0 && between < distance) {
      partner = { index, ref }
      distance = between
    }
  }
  return partner
}

// Use the programmed centers and diameter. The mesh can differ from these circular tools.
export function holeGuide({ centers, diameter, rimDiameter, vertical, bounds }, partner) {
  const lines = []
  const line = (a, b) => lines.push(...a, ...b)
  const mark = ([x, y, z], bore, rim) => {
    const cross = bore / 6
    line([x - cross, y, z], [x + cross, y, z])
    line([x, y - cross, z], [x, y + cross, z])
    if (vertical) {
      const radius = rim / 2
      const point = (k) => [x + radius * Math.cos(k * Math.PI / 16), y + radius * Math.sin(k * Math.PI / 16), z]
      for (let k = 0; k < 32; k++) line(point(k), point(k + 1))
    }
  }
  for (const center of centers) mark(center, diameter, rimDiameter)
  const [a, b] = centers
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
  const paired = partner?.centers[0]
  if (paired) mark(paired, partner.diameter, partner.rimDiameter)
  const other = paired || (centers.length === 2 ? b : null)
  if (other && sameHeight(a, other)) {
    const distance = separation(a, other)
    if (distance > 0) {
      result.distance = distance
      line(a, other)
      const rims = (rimDiameter + (partner?.rimDiameter ?? rimDiameter)) / 2
      if (distance >= rims) {
        result.gap = distance - rims
      }
    }
  }
  return result
}
