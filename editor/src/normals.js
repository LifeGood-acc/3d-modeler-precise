// Shading normals with a crease angle, so a flat plate looks flat and a cylinder looks round. computeVertexNormals() on a welded mesh smooths
// across every sharp edge (the spike's plate looked "soft"). Here each triangle corner takes the area-weighted average of the neighbouring
// faces that bend away from it by less than `angleDeg`. Pure; returns un-indexed arrays ready for a BufferGeometry.

export function creasedNormals(positions, indices, angleDeg = 35) {
  const nt = Math.floor(indices.length / 3)
  const fn = new Float32Array(nt * 3) // area-weighted face normal (not normalized) 
  const fu = new Float32Array(nt * 3) // unit face normal
  for (let t = 0; t < nt; t++) {
    const a = indices[3 * t] * 3, b = indices[3 * t + 1] * 3, c = indices[3 * t + 2] * 3
    const e1x = positions[b] - positions[a], e1y = positions[b + 1] - positions[a + 1], e1z = positions[b + 2] - positions[a + 2]
    const e2x = positions[c] - positions[a], e2y = positions[c + 1] - positions[a + 1], e2z = positions[c + 2] - positions[a + 2]
    const x = e1y * e2z - e1z * e2y, y = e1z * e2x - e1x * e2z, z = e1x * e2y - e1y * e2x
    fn[3 * t] = x; fn[3 * t + 1] = y; fn[3 * t + 2] = z
    const l = Math.hypot(x, y, z) || 1
    fu[3 * t] = x / l; fu[3 * t + 1] = y / l; fu[3 * t + 2] = z / l
  }
  // faces around each vertex
  const nv = Math.floor(positions.length / 3)
  const start = new Uint32Array(nv + 1)
  for (let i = 0; i < nt * 3; i++) start[indices[i] + 1]++
  for (let v = 0; v < nv; v++) start[v + 1] += start[v]
  const fill = start.slice(0, nv)
  const around = new Uint32Array(nt * 3)
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) around[fill[indices[3 * t + k]]++] = t
  const cos = Math.cos((angleDeg * Math.PI) / 180)
  const outPos = new Float32Array(nt * 9)
  const outNrm = new Float32Array(nt * 9)
  for (let t = 0; t < nt; t++) {
    for (let k = 0; k < 3; k++) {
      const v = indices[3 * t + k]
      let nx = 0, ny = 0, nz = 0
      for (let j = start[v]; j < start[v + 1]; j++) {
        const f = around[j]
        if (fu[3 * f] * fu[3 * t] + fu[3 * f + 1] * fu[3 * t + 1] + fu[3 * f + 2] * fu[3 * t + 2] >= cos) {
          nx += fn[3 * f]; ny += fn[3 * f + 1]; nz += fn[3 * f + 2]
        }
      }
      const l = Math.hypot(nx, ny, nz)
      const o = 9 * t + 3 * k
      if (l > 0) { outNrm[o] = nx / l; outNrm[o + 1] = ny / l; outNrm[o + 2] = nz / l } else { outNrm[o] = fu[3 * t]; outNrm[o + 1] = fu[3 * t + 1]; outNrm[o + 2] = fu[3 * t + 2] }
      outPos[o] = positions[3 * v]; outPos[o + 1] = positions[3 * v + 1]; outPos[o + 2] = positions[3 * v + 2]
    }
  }
  return { positions: outPos, normals: outNrm }
}

/** Bounding box of a position array: { min, max, size, center, radius }. */
export function boundsOf(positions) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 2 < positions.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k]
      if (v < min[k]) min[k] = v
      if (v > max[k]) max[k] = v
    }
  if (!Number.isFinite(min[0])) return { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0], center: [0, 0, 0], radius: 0 }
  const size = [0, 1, 2].map((k) => max[k] - min[k])
  const center = [0, 1, 2].map((k) => (min[k] + max[k]) / 2)
  return { min, max, size, center, radius: Math.hypot(...size) / 2 }
}

/** A grid cell size from 1, 2, 5, 10, ... mm so that the grid has at most `maxCells` cells across `extent`. */
export function niceCell(extent, maxCells = 40) {
  const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000]
  return steps.find((s) => extent / s <= maxCells) || steps[steps.length - 1]
}
