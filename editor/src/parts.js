// Several parts in one recipe: the mesh of each part, one merged mesh for the preview and the wall scan, and the numbers of all parts together.
// A part is a group of features with the same "part" name; each is built on its own (the first feature of a part must add material).

const SIZE = (min, max) => [0, 1, 2].map((k) => max[k] - min[k])

/** Concatenate meshes ({ positions, indices }) into one; the part names are dropped. */
export function mergeMeshes(list) {
  if (list.length === 1) return { positions: list[0].positions, indices: list[0].indices }
  let nv = 0
  let ni = 0
  for (const p of list) {
    nv += p.positions.length
    ni += p.indices.length
  }
  const positions = new Float32Array(nv)
  const indices = new Uint32Array(ni)
  let vo = 0
  let io = 0
  for (const p of list) {
    positions.set(p.positions, vo)
    const base = vo / 3
    for (let i = 0; i < p.indices.length; i++) indices[io + i] = p.indices[i] + base
    vo += p.positions.length
    io += p.indices.length
  }
  return { positions, indices }
}

/** The numbers of all parts together from the numbers of each: sizes over the joint bounding box, sums for volume, area, triangles, parts and holes. */
export function combineAnalyses(list) {
  if (list.length === 1) return { ...list[0], perPart: undefined }
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const a of list)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], a.min_mm[k])
      max[k] = Math.max(max[k], a.min_mm[k] + a.size_mm[k])
    }
  return {
    status: list.every((a) => a.status === 'NoError') ? 'NoError' : list.find((a) => a.status !== 'NoError').status,
    watertight: list.every((a) => a.watertight),
    triangles: list.reduce((s, a) => s + a.triangles, 0),
    volume_mm3: list.reduce((s, a) => s + a.volume_mm3, 0),
    area_mm2: list.reduce((s, a) => s + a.area_mm2, 0),
    size_mm: SIZE(min, max),
    min_mm: min,
    holes_genus: list.reduce((s, a) => s + a.holes_genus, 0),
    parts: list.reduce((s, a) => s + a.parts, 0)
  }
}

/** Make names unique and trimmed: a second "Pin" becomes "Pin (2)" (exported objects with equal names are hard to tell apart). */
export function uniqueNames(names) {
  const seen = new Map()
  return names.map((n) => {
    const base = String(n).trim() || 'Part'
    const k = (seen.get(base) || 0) + 1
    seen.set(base, k)
    return k === 1 ? base : `${base} (${k})`
  })
}

/** The name of part number k for exports and lists: its own name, else the recipe's, else "Model"; several unnamed parts are numbered. */
export function partName(name, recipeName, k, count) {
  if (name) return name
  return (recipeName || 'Model') + (count > 1 ? ` ${k + 1}` : '')
}

/** How far (mm) a mesh of the precise kernel may be from the exact surface, for a body with this diagonal. The fit check needs the same number. */
export const meshTolerance = (diagonal) => Math.min(0.05, Math.max(0.005, diagonal * 2e-4))
