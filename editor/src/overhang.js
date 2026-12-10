// Overhangs for 3D printing, as a HINT: downward-facing surfaces that lean out further than `angle` from the vertical (default 45°) and do not rest on
// the build plate. Pure normal arithmetic over the finished mesh (Z up). It cannot say where support is needed in practice (bridges, small features,
// material and printer matter); it says where the surface would hang in the air.

/** -> { mask: Uint8Array (1 per triangle), count, area_mm2, total_mm2, fraction } */
export function overhangs(positions, indices, { angle = 45, eps = 1e-3 } = {}) {
  const nt = Math.floor(indices.length / 3)
  const mask = new Uint8Array(nt)
  let minZ = Infinity
  for (let i = 2; i < positions.length; i += 3) if (positions[i] < minZ) minZ = positions[i]
  const limit = -Math.sin((angle * Math.PI) / 180) // overhang when the outward normal's z is below this
  let area = 0
  let total = 0
  let count = 0
  for (let t = 0; t < nt; t++) {
    const a = indices[3 * t] * 3, b = indices[3 * t + 1] * 3, c = indices[3 * t + 2] * 3
    const e1x = positions[b] - positions[a], e1y = positions[b + 1] - positions[a + 1], e1z = positions[b + 2] - positions[a + 2]
    const e2x = positions[c] - positions[a], e2y = positions[c + 1] - positions[a + 1], e2z = positions[c + 2] - positions[a + 2]
    const x = e1y * e2z - e1z * e2y, y = e1z * e2x - e1x * e2z, z = e1x * e2y - e1y * e2x
    const len = Math.hypot(x, y, z)
    if (len < 1e-12) continue
    const triArea = len / 2
    total += triArea
    if (z / len >= limit - 1e-4) continue // 'exactly at the limit' (a 45° chamfer) is not an overhang, whatever float rounding says
    const lowest = Math.min(positions[a + 2], positions[b + 2], positions[c + 2])
    if (Math.max(positions[a + 2], positions[b + 2], positions[c + 2]) <= minZ + eps) continue // lies on the plate
    if (lowest <= minZ + eps && z / len < -0.999) continue // a flat underside at plate height
    mask[t] = 1
    area += triArea
    count++
  }
  return { mask, count, area_mm2: area, total_mm2: total, fraction: total > 0 ? area / total : 0 }
}
