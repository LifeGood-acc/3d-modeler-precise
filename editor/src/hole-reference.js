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

// Choose a second single hole in the same part and top plane. Keep step order for ties.
export function nearestHoleReference(references, selected) {
  const first = references[selected]
  if (!first?.vertical || first.centers.length !== 1) return
  const [a] = first.centers
  let partner
  let nearest = Infinity
  for (const [index, reference] of Object.entries(references)) {
    if (Number(index) === selected || reference.part !== first.part || !reference.vertical || reference.centers.length !== 1) continue
    const [b] = reference.centers
    if (!samePlane(a, b)) continue
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (distance > 0 && distance < nearest) {
      partner = Number(index)
      nearest = distance
    }
  }
  return partner
}

// Use the programmed centers and diameter. The mesh can differ from these circular tools.
export function holeGuide(reference, partner) {
  const { centers, rimDiameter, vertical, bounds } = reference
  const lines = []
  const line = (a, b) => lines.push(...a, ...b)
  for (const marks of partner ? [reference, partner] : [reference]) {
    const radius = marks.rimDiameter / 2
    for (const [x, y, z] of marks.centers) {
      const cross = marks.diameter / 6
      line([x - cross, y, z], [x + cross, y, z])
      line([x, y - cross, z], [x, y + cross, z])
      if (marks.vertical) {
        const point = (k) => [x + radius * Math.cos(k * Math.PI / 16), y + radius * Math.sin(k * Math.PI / 16), z]
        for (let k = 0; k < 32; k++) line(point(k), point(k + 1))
      }
    }
  }
  const [a, b = partner?.centers[0]] = centers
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
  if (b && (centers.length === 2 || partner) && samePlane(a, b)) {
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (distance > 0) {
      result.distance = distance
      line(a, b)
      const combinedRadii = (rimDiameter + (partner?.rimDiameter ?? rimDiameter)) / 2
      if (distance >= combinedRadii) result.gap = distance - combinedRadii
    }
  }
  return result
}
