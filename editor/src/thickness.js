// Wall-thickness HINT from the finished mesh (pure, no WASM): from sample points on the surface, shoot a ray INTO the solid (against the face normal)
// and take the distance to the next surface it meets. A short distance = a thin wall at that point. The samples are spread by AREA (a big flat face gets
// more than a sliver), a fixed number of them, and the rays run through a uniform grid of the triangles (a 3D DDA walk), so the cost grows with the
// number of samples, not with samples x triangles (brute force took 245 ms for 7 000 triangles and 2 000 samples; the grid takes 0.1 to 26 ms on the templates and about 80 ms for 176 000 triangles).
// It sees thickness along the normal only (not in edges or tips) and says "there is something thin here", never "this fails".

const EPS = 1e-6

/**
 * Triangle indices to shoot from: about `count` of them, half spread by AREA (a big flat face gets more than a sliver) and half evenly by INDEX (small
 * triangles, such as the wall of a hole, are not forgotten). Deterministic; with fewer triangles than `count`, all of them.
 */
export function sampleTriangles(positions, indices, count) {
  const nt = Math.floor(indices.length / 3)
  if (nt <= count) return Array.from({ length: nt }, (_, i) => i)
  const cum = new Float64Array(nt)
  let total = 0
  for (let t = 0; t < nt; t++) {
    const a = indices[3 * t] * 3, b = indices[3 * t + 1] * 3, c = indices[3 * t + 2] * 3
    const e1x = positions[b] - positions[a], e1y = positions[b + 1] - positions[a + 1], e1z = positions[b + 2] - positions[a + 2]
    const e2x = positions[c] - positions[a], e2y = positions[c + 1] - positions[a + 1], e2z = positions[c + 2] - positions[a + 2]
    total += Math.hypot(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x) / 2
    cum[t] = total
  }
  const picked = new Set()
  const byArea = Math.ceil(count / 2)
  let t = 0
  for (let s = 0; s < byArea; s++) {
    const target = ((s + 0.5) / byArea) * total
    while (t < nt - 1 && cum[t] < target) t++
    picked.add(t)
  }
  const byIndex = count - byArea
  for (let s = 0; s < byIndex; s++) picked.add(Math.min(nt - 1, Math.floor(((s + 0.5) / byIndex) * nt)))
  return [...picked].sort((x, y) => x - y)
}

// Moller-Trumbore against one triangle: the distance along (dx,dy,dz) from (ox,oy,oz), or Infinity
function hitTriangle(P, I, t, ox, oy, oz, dx, dy, dz) {
  const i0 = I[3 * t] * 3, i1 = I[3 * t + 1] * 3, i2 = I[3 * t + 2] * 3
  const f1x = P[i1] - P[i0], f1y = P[i1 + 1] - P[i0 + 1], f1z = P[i1 + 2] - P[i0 + 2]
  const f2x = P[i2] - P[i0], f2y = P[i2 + 1] - P[i0 + 1], f2z = P[i2 + 2] - P[i0 + 2]
  const px = dy * f2z - dz * f2y, py = dz * f2x - dx * f2z, pz = dx * f2y - dy * f2x
  const det = f1x * px + f1y * py + f1z * pz
  if (det > -1e-14 && det < 1e-14) return Infinity
  const inv = 1 / det
  const tx = ox - P[i0], ty = oy - P[i0 + 1], tz = oz - P[i0 + 2]
  const u = (tx * px + ty * py + tz * pz) * inv
  if (u < 0 || u > 1) return Infinity
  const qx = ty * f1z - tz * f1y, qy = tz * f1x - tx * f1z, qz = tx * f1y - ty * f1x
  const v = (dx * qx + dy * qy + dz * qz) * inv
  if (v < 0 || u + v > 1) return Infinity
  const d = (f2x * qx + f2y * qy + f2z * qz) * inv
  return d > 1e-9 ? d : Infinity
}

function rayOf(P, I, s) {
  const a = I[3 * s] * 3, b = I[3 * s + 1] * 3, c = I[3 * s + 2] * 3
  const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2]
  const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2]
  let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x
  const len = Math.hypot(nx, ny, nz)
  if (len < 1e-12) return null
  nx /= len; ny /= len; nz /= len
  // from the centroid, nudged inward; direction inward (Manifold and OpenCascade meshes are outward-facing)
  return { ox: (P[a] + P[b] + P[c]) / 3 - nx * EPS, oy: (P[a + 1] + P[b + 1] + P[c + 1]) / 3 - ny * EPS, oz: (P[a + 2] + P[b + 2] + P[c + 2]) / 3 - nz * EPS, dx: -nx, dy: -ny, dz: -nz }
}

function summarize(found, minWall) {
  found.sort((x, y) => x - y)
  const below = found.filter((d) => d < minWall - 1e-9).length
  return { sampled: found.length, min: found.length ? found[0] : null, p05: found.length ? found[Math.floor(found.length * 0.05)] : null, belowCount: below, belowFraction: found.length ? below / found.length : 0, hint: found.length > 0 && below / found.length > 0.02 }
}

/** Interpret the thickness estimate without treating an empty scan or isolated thin samples as a pass. */
export function wallScanVerdict(scan) {
  if (!scan) return 'pending'
  if (scan.sampled === 0 || scan.min === null) return 'unknown'
  if (scan.hint) return 'warning'
  if (scan.belowCount > 0) return 'some'
  return 'clear'
}

/** The grid scan. samples: how many surface points to test (default 2000). */
export function thicknessScan(positions, indices, { samples = 2000, minWall = 1.2, onProgress } = {}) {
  const nt = Math.floor(indices.length / 3)
  if (nt === 0) return { sampled: 0, min: null, p05: null, belowCount: 0, belowFraction: 0, hint: false }
  const P = positions
  const I = indices
  // bounds and grid
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 2 < P.length; i += 3) for (let k = 0; k < 3; k++) { if (P[i + k] < lo[k]) lo[k] = P[i + k]; if (P[i + k] > hi[k]) hi[k] = P[i + k] }
  const n = Math.max(1, Math.min(48, Math.round(Math.cbrt(nt / 2))))
  const size = [0, 1, 2].map((k) => Math.max(hi[k] - lo[k], 1e-9) / n)
  const cellOf = (v, k) => Math.max(0, Math.min(n - 1, Math.floor((v - lo[k]) / size[k])))
  const cells = n * n * n
  const start = new Uint32Array(cells + 1)
  let entries = 0
  const entryCap = 24 * nt + 200000 // long thin triangles lie in very many cells; a normal mesh needs about 3 per triangle
  const range = new Int32Array(nt * 6)
  for (let t = 0; t < nt; t++) {
    const idx = [I[3 * t] * 3, I[3 * t + 1] * 3, I[3 * t + 2] * 3]
    for (let k = 0; k < 3; k++) {
      const a = P[idx[0] + k], b = P[idx[1] + k], c = P[idx[2] + k]
      range[t * 6 + k] = cellOf(Math.min(a, b, c), k)
      range[t * 6 + 3 + k] = cellOf(Math.max(a, b, c), k)
    }
    for (let z = range[t * 6 + 2]; z <= range[t * 6 + 5]; z++) for (let y = range[t * 6 + 1]; y <= range[t * 6 + 4]; y++) for (let x = range[t * 6]; x <= range[t * 6 + 3]; x++) { start[(z * n + y) * n + x + 1]++; entries++ }
    if (entries > entryCap) return { sampled: 0, min: null, p05: null, belowCount: 0, belowFraction: 0, hint: false, skipped: true } // too costly: no scan instead of a worker that eats memory
  }
  for (let c = 0; c < cells; c++) start[c + 1] += start[c]
  const fillAt = start.slice(0, cells)
  const list = new Uint32Array(start[cells])
  for (let t = 0; t < nt; t++) for (let z = range[t * 6 + 2]; z <= range[t * 6 + 5]; z++) for (let y = range[t * 6 + 1]; y <= range[t * 6 + 4]; y++) for (let x = range[t * 6]; x <= range[t * 6 + 3]; x++) list[fillAt[(z * n + y) * n + x]++] = t
  const seen = new Int32Array(nt).fill(-1) // mailbox: a triangle in several cells is tested once per ray
  const found = []
  let rayId = 0
  const chosen = sampleTriangles(P, I, samples)
  let done = 0
  for (const s of chosen) {
    if (++done % 128 === 1) onProgress?.(done - 1, chosen.length)
    const r = rayOf(P, I, s)
    if (!r) continue
    rayId++
    const { ox, oy, oz, dx, dy, dz } = r
    // 3D DDA (Amanatides and Woo)
    let ix = cellOf(ox, 0), iy = cellOf(oy, 1), iz = cellOf(oz, 2)
    const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1
    const bound = (i, step, k) => lo[k] + (step > 0 ? i + 1 : i) * size[k]
    let tMaxX = dx !== 0 ? (bound(ix, stepX, 0) - ox) / dx : Infinity
    let tMaxY = dy !== 0 ? (bound(iy, stepY, 1) - oy) / dy : Infinity
    let tMaxZ = dz !== 0 ? (bound(iz, stepZ, 2) - oz) / dz : Infinity
    const tDeltaX = dx !== 0 ? size[0] / Math.abs(dx) : Infinity
    const tDeltaY = dy !== 0 ? size[1] / Math.abs(dy) : Infinity
    const tDeltaZ = dz !== 0 ? size[2] / Math.abs(dz) : Infinity
    let best = Infinity
    for (;;) {
      const c = (iz * n + iy) * n + ix
      for (let j = start[c]; j < start[c + 1]; j++) {
        const t = list[j]
        if (t === s || seen[t] === rayId) continue
        seen[t] = rayId
        const d = hitTriangle(P, I, t, ox, oy, oz, dx, dy, dz)
        if (d < best) best = d
      }
      const tNext = Math.min(tMaxX, tMaxY, tMaxZ)
      if (best <= tNext) break // the nearest hit lies before the next cell
      if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
        ix += stepX
        tMaxX += tDeltaX
        if (ix < 0 || ix >= n) break
      } else if (tMaxY <= tMaxZ) {
        iy += stepY
        tMaxY += tDeltaY
        if (iy < 0 || iy >= n) break
      } else {
        iz += stepZ
        tMaxZ += tDeltaZ
        if (iz < 0 || iz >= n) break
      }
    }
    if (best < Infinity) found.push(best)
  }
  return summarize(found, minWall)
}

/** Brute force over every triangle with the same samples: the reference the grid is tested against (and too slow to use on the page). */
export function thicknessScanBrute(positions, indices, { samples = 2000, minWall = 1.2 } = {}) {
  const nt = Math.floor(indices.length / 3)
  const found = []
  for (const s of sampleTriangles(positions, indices, samples)) {
    const r = rayOf(positions, indices, s)
    if (!r) continue
    let best = Infinity
    for (let t = 0; t < nt; t++) {
      if (t === s) continue
      const d = hitTriangle(positions, indices, t, r.ox, r.oy, r.oz, r.dx, r.dy, r.dz)
      if (d < best) best = d
    }
    if (best < Infinity) found.push(best)
  }
  return summarize(found, minWall)
}
