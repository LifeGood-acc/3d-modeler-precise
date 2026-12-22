// The precise kernel: executes a plan (recipe.js) with replicad on OpenCascade (B-rep). It does what the mesh kernel cannot: fillets and chamfers
// on chosen edges, hollowing, exact circles, and STEP export. `R` is the replicad module (already given an OpenCascade instance with setOC), so this
// runs in a worker and in Node. It needs the 7 MB OpenCascade module; the page loads it only for a recipe that asks for it (or a STEP copy).
//
// replicad's transforms (translate, rotate, mirror) CONSUME the shape they are called on; booleans, fillet and shell do not. So every shape that is used
// twice is cloned first, and every shape this file creates is collected and freed by dispose() (the library's own temporaries are freed by its
// FinalizationRegistry).
import { RecipeError, SEG, planRecipe } from './recipe.js'
import { holeReference } from './hole-reference.js'
import { analyzeMesh } from '../shared/mesh-tools.js'
import { mergeMeshes, combineAnalyses, meshTolerance, partName, uniqueNames } from './parts.js'

const AXES = { x: 'YZ', y: 'XZ', z: 'XY' } // mirror about the plane whose normal is the axis
const SHARP_DEG = 10 // an edge is a real edge (not a smooth join or a seam) from this dihedral angle on
const tol = (scale) => Math.max(1e-6, scale * 1e-7)

/** Plain text of an OpenCascade failure (WebAssembly.Exception), or of any other error. */
export function describeFailure(oc, e) {
  try {
    if (oc && typeof oc.getExceptionMessage === 'function' && e && typeof e === 'object' && !(e instanceof Error)) {
      const m = oc.getExceptionMessage(e)
      return Array.isArray(m) ? m.filter(Boolean).join(': ') : String(m)
    }
  } catch {
    // fall through
  }
  return String((e && e.message) || e).slice(0, 160)
}

export function buildPlanOcc(R, oc, plan, onStep = null) {
  const live = []
  const all = [] // every object ever kept, so undeleted() can tell whether dispose() gave everything back
  const keep = (o) => {
    if (o && typeof o.delete === 'function') (live.push(o), all.push(o))
    return o
  }
  const alive = (o) => {
    if (typeof o.isDeleted === 'function') return !o.isDeleted() // an Embind object
    return o._wrapped !== undefined && o._wrapped !== null && !o._wrapped.isDeleted() // a replicad shape (its wrapped object is gone after delete())
  }
  const undeleted = () => all.filter(alive).length
  const dispose = () => {
    for (const o of live.splice(0).reverse()) {
      try {
        o.delete()
      } catch {
        // consumed by a transform or already freed
      }
    }
  }
  try {
    return { ...execute(R, oc, plan, keep, onStep), plan, dispose, undeleted }
  } catch (e) {
    dispose()
    if (e instanceof RecipeError) throw e
    throw new RecipeError('internal error: ' + describeFailure(oc, e), { code: 'internal' })
  }
}

function execute(R, oc, plan, keep, onStep = null) {
  // ----- 2D profiles -----
  function drawing(p) {
    let d
    switch (p.kind) {
      case 'rect':
        d = R.drawRoundedRectangle(p.w, p.h, p.r)
        break
      case 'circle':
        d = R.drawCircle(p.d / 2)
        break
      case 'slot':
        d = p.length === p.width ? R.drawCircle(p.width / 2) : R.drawRoundedRectangle(p.length, p.width, p.width / 2)
        break
      case 'ngon': {
        const r = p.d / 2
        d = polyline(Array.from({ length: p.n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / p.n), r * Math.sin((2 * Math.PI * i) / p.n)]))
        break
      }
      default:
        d = polyline(p.points)
    }
    if (p.offset !== null) {
      try {
        d = d.offset(p.offset, { lineJoinType: 'miter' })
      } catch {
        throw new RecipeError(`the offset ${p.offset} leaves nothing of the profile`, { code: 'offsetempty', args: { value: p.offset } })
      }
    }
    return d
  }
  function polyline(pts) {
    let pen = R.draw(pts[0])
    for (let i = 1; i < pts.length; i++) pen = pen.lineTo(pts[i])
    return pen.close()
  }
  const sketch = (d, plane) => keep(d.sketchOnPlane(plane))
  /** a closed polygon revolved around Z (the cone and frustum, and the profile of a revolve) */
  function lathe(points, angle = 360) {
    const clean = points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1])
    return keep(sketch(polyline(clean), 'XZ').revolve([0, 0, 1], { origin: [0, 0, 0], angle }))
  }

  function solid(s) {
    switch (s.kind) {
      case 'box':
        return keep(R.makeBaseBox(s.size[0], s.size[1], s.size[2]))
      case 'cylinder': {
        if (s.d2 === s.d) return keep(R.makeCylinder(s.d / 2, s.h))
        return lathe([[0, 0], [s.d / 2, 0], [s.d2 / 2, s.h], [0, s.h]])
      }
      case 'sphere':
        return keep(R.makeSphere(s.d / 2))
      case 'extrude':
        return keep(sketch(drawing(s.profile), 'XY').extrude(s.h))
      default: {
        const pts = profilePoints(s.profile)
        return lathe(pts, s.angle)
      }
    }
  }
  // a revolve needs the profile as a polygon in the (radius, z) plane; only polygon-like profiles are used with it in practice,
  // but rect / circle / slot / ngon profiles are accepted too (their outline as points)
  function profilePoints(p) {
    switch (p.kind) {
      case 'polygon':
        return p.points
      case 'rect': {
        const x0 = -p.w / 2, x1 = p.w / 2, y0 = -p.h / 2, y1 = p.h / 2
        return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
      }
      case 'ngon': {
        const r = p.d / 2
        return Array.from({ length: p.n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / p.n), r * Math.sin((2 * Math.PI * i) / p.n)])
      }
      case 'circle':
        return Array.from({ length: p.segments }, (_, i) => [(p.d / 2) * Math.cos((2 * Math.PI * i) / p.segments), (p.d / 2) * Math.sin((2 * Math.PI * i) / p.segments)])
      default: {
        const r = p.width / 2
        const d = (p.length - p.width) / 2
        const pts = []
        for (let i = 0; i <= 24; i++) pts.push([d + r * Math.cos(-Math.PI / 2 + (Math.PI * i) / 24), r * Math.sin(-Math.PI / 2 + (Math.PI * i) / 24)])
        for (let i = 0; i <= 24; i++) pts.push([-d + r * Math.cos(Math.PI / 2 + (Math.PI * i) / 24), r * Math.sin(Math.PI / 2 + (Math.PI * i) / 24)])
        return pts
      }
    }
  }

  function holeTool(s, topZ, reach, fixedZ) {
    const z = fixedZ !== undefined ? fixedZ : s.z === null ? topZ : s.z
    const depth = s.through ? reach : s.depth
    const bore = (dia, dep, atZ) => keep(R.makeCylinder(dia / 2, dep, [0, 0, atZ - dep], [0, 0, 1]))
    const parts = [bore(s.d, depth + 1, z + 1)]
    if (s.counterbore) parts.push(bore(s.counterbore.d, s.counterbore.depth + 1, z + 1))
    if (s.countersink) {
      const h = (s.countersink.d - s.d) / 2 / Math.tan(((s.countersink.angle / 2) * Math.PI) / 180)
      parts.push(lathe([[0, z - h], [s.d / 2, z - h], [s.countersink.d / 2, z], [0, z]]), bore(s.countersink.d, 1, z + 1))
    }
    return fuseAll(parts)
  }

  function fuseAll(list) {
    let items = list
    while (items.length > 1) {
      const next = []
      for (let i = 0; i < items.length; i += 2) next.push(i + 1 < items.length ? keep(items[i].fuse(items[i + 1])) : items[i])
      items = next
    }
    return items[0]
  }
  /** a transformed COPY (the transforms consume their input) */
  const moved = (shape, rot, p) => {
    let r = keep(shape.clone())
    for (const [angle, axis] of [[rot[0], [1, 0, 0]], [rot[1], [0, 1, 0]], [rot[2] + p.rz, [0, 0, 1]]]) if (angle) r = keep(r.rotate(angle, [0, 0, 0], axis)) // allowed: r is our own clone (moved())
    return keep(r.translate(p.t)) // allowed: r is our own clone (moved())
  }
  // The bounding box costs 40 to 90 ms on a rounded body, so it is asked for once per solid step; a fillet, chamfer or shell does not move the faces
  // that bound the body, so they reuse it.
  const bounds = (shape) => shape.boundingBox.bounds

  // ----- edge rules -----
  function pick(body, rules, scale) {
    const eps = tol(scale)
    const [lo, hi] = bounds(body)
    const faces = body.faces
    const info = new Map() // hash -> { edge, occ: [{ face, edge }], inner }
    const note = (edge, face, inner) => {
      const h = edge.hashCode
      let e = info.get(h)
      if (!e) info.set(h, (e = { edge, occ: [], inner: false }))
      if (!e.occ.some((o) => o.face === face)) e.occ.push({ face, edge }) // the edge as this face sees it: its orientation is the face's way round
      if (inner) e.inner = true
    }
    for (const face of faces) {
      for (const e of face.edges) note(e, face, false)
      // innerWires() consumes the face it is called on (a quirk of replicad): ask a copy
      const copy = face.clone()
      for (const w of copy.innerWires()) for (const e of w.edges) note(e, face, true) // allowed: copy is a clone
      try {
        copy.delete()
      } catch {
        // consumed
      }
    }
    const dir = (v) => [v.x, v.y, v.z]
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    const norm = (a) => {
      const l = Math.hypot(...a) || 1
      return [a[0] / l, a[1] / l, a[2] / l]
    }
    /** Which way is "into the face" at the edge midpoint: the face's outward normal crossed with the edge direction as the face's boundary runs (the face lies to the left). */
    const into = (face, edge, n, mid) => {
      const t = dir(edge.tangentAt(0.5))
      return norm(cross(n, edge.orientation === 'forward' ? t : t.map((x) => -x)))
    }
    const out = []
    for (const e of info.values()) {
      if (e.occ.length !== 2) continue // a seam of a cylinder, or an edge of an open shell
      const mid = dir(e.edge.pointAt(0.5))
      let n1, n2, d1, d2
      try {
        n1 = norm(dir(e.occ[0].face.normalAt(mid)))
        n2 = norm(dir(e.occ[1].face.normalAt(mid)))
        d1 = into(e.occ[0].face, e.occ[0].edge, n1, mid)
        d2 = into(e.occ[1].face, e.occ[1].edge, n2, mid)
      } catch {
        continue
      }
      if (dot(n1, n2) > Math.cos((SHARP_DEG * Math.PI) / 180)) continue // smooth join
      const convex = dot(d1, n2) + dot(d2, n1) < 0
      const t = dir(e.edge.tangentAt(0.5))
      const a = dir(e.edge.startPoint)
      const b = dir(e.edge.endPoint)
      const flat = (z) => Math.abs(a[2] - z) < eps && Math.abs(b[2] - z) < eps && Math.abs(mid[2] - z) < eps
      const line = e.edge.geomType === 'LINE'
      const axis = (k) => line && Math.abs(Math.abs(t[k]) - 1) < 1e-6
      const hit = rules.some((r) => {
        switch (r) {
          case 'all':
            return true
          case 'outer':
            return convex && !e.inner
          case 'inner':
            return !convex // every concave edge, also the foot of a boss (which lies on an inner outline of the face)
          case 'holes':
            return e.inner && convex // the rim of a hole: a convex edge on an inner outline
          case 'top':
            return !e.inner && flat(hi[2])
          case 'bottom':
            return !e.inner && flat(lo[2])
          case 'parallel-x':
            return !e.inner && axis(0)
          case 'parallel-y':
            return !e.inner && axis(1)
          default:
            return !e.inner && axis(2)
        }
      })
      if (hit) out.push(e.edge.hashCode)
    }
    return new Set(out)
  }

  // ----- shell -----
  // replicad's shell() runs OpenCascade's offset WITHOUT its intersection mode. A chamfer or fillet smaller than the wall then vanishes in the offset and
  // the result is NotDone or the unchanged body (item 1187: box, chamfer 1, shell 2). So the plain way is tried first (every result that worked before stays
  // bit for bit the same), and only when it fails or removes nothing, the same offset again with intersection on, which closes the inner corners sharp.
  const thickSolid = (b, thickness, z, intersection) => {
    const faces = new R.FaceFinder().inPlane('XY', z).find(b)
    const list = new oc.NCollection_List_TopoDS_Shape()
    const builder = new oc.BRepOffsetAPI_MakeThickSolid()
    try {
      for (const f of faces) list.Append(f.wrapped)
      builder.MakeThickSolidByJoin(b.wrapped, list, -thickness, 1e-3, oc.BRepOffset_Mode.BRepOffset_Skin, intersection, false, oc.GeomAbs_JoinType.GeomAbs_Arc, false)
      return R.cast(builder.Shape())
    } finally {
      builder.delete()
      list.delete()
      for (const f of faces) f.delete()
    }
  }
  const shellBody = (b, thickness, z, before) => {
    let first = null
    try {
      first = b.shell(thickness, (f) => f.inPlane('XY', z))
      const v = R.measureShapeVolumeProperties(first).volume
      if (Number.isFinite(v) && v > 0 && v < before - 1e-9) return first
    } catch (e) {
      if (e instanceof RecipeError) throw e
    }
    if (first) keep(first) // freed with the rest
    return thickSolid(b, thickness, z, true)
  }

  // ----- run the steps, part by part -----
  let done = 0
  const holeReferences = {}
  const runSteps = (steps) => {
    let body = null
    let known = null // the bounding box of the body after its last solid step
    for (const st of steps) {
      if (onStep) onStep({ done: done++, total: plan.steps.length, name: st.name || st.type, type: st.type, index: st.index }) // the page shows which feature the kernel is on (WebAssembly cannot be interrupted, so this is the only news it can give)
      try {
        if (st.modifier) {
          const sh = st.shape
          const before = R.measureShapeVolumeProperties(body).volume
          const [lo, hi] = known
          const scale = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
          if (sh.kind === 'shell') {
            const z = sh.open === 'top' ? hi[2] : lo[2]
            if (body.findFaces((f) => f.inPlane('XY', z)).length === 0) throw new RecipeError(`feature ${st.index + 1}: there is no flat face at the ${sh.open} to open (shell needs one; a cone, a sphere or a tilted body has none)`, { code: 'shellface', args: { n: st.index + 1, open: sh.open } })
            body = keep(shellBody(body, sh.thickness, z, before))
          } else {
            const chosen = pick(body, sh.edges, scale)
            if (chosen.size === 0) throw new RecipeError(`feature ${st.index + 1}: no edge matches the rule ${sh.edges.join(', ')} (only sharp edges are taken, never a seam or a smooth join)`, { code: 'noedges', args: { n: st.index + 1, rules: sh.edges.join(', ') } })
            const size = sh.kind === 'fillet' ? sh.radius : sh.size
            const run = (b) => (sh.kind === 'fillet' ? b.fillet((e) => (chosen.has(e.hashCode) ? size : null)) : b.chamfer((e) => (chosen.has(e.hashCode) ? size : null)))
            body = keep(run(body))
          }
          // a modifier that went wrong without an error (a cone shelled, a radius beyond the body) gives a body of nonsense: check it
          const vol = R.measureShapeVolumeProperties(body).volume
          const room = (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2])
          // a shell removes material, a fillet or chamfer changes the volume (it adds some at the foot of a boss): a result that stayed the same means "too large for this body" (OpenCascade does not always say so)
          if (!(Number.isFinite(vol) && vol > 0 && vol <= room * 1.001 && (sh.kind === 'shell' ? vol < before - 1e-9 : Math.abs(vol - before) > 1e-9))) throw new RecipeError(`feature ${st.index + 1}: ${st.type} did not give a valid solid (volume ${vol})`, { code: 'insane', args: { n: st.index + 1, type: st.type } })
        } else {
          const [lo, hi] = body ? known : [[0, 0, 0], [0, 0, 0]]
          const reach = body ? Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) + 2 : 10
          const tilted = st.rot.some(Boolean)
          let items
          if (st.shape.kind === 'hole') {
            holeReferences[st.index] = holeReference(st, { min: lo, max: hi })
            const topZ = body ? hi[2] : 0
            items = st.placements.map((p) => (tilted ? moved(holeTool(st.shape, topZ, reach, 0), st.rot, p) : moved(holeTool(st.shape, topZ, reach), [0, 0, 0], { t: p.t, rz: 0 })))
          } else {
            const base = solid(st.shape)
            items = st.placements.map((p) => moved(base, st.rot, p))
          }
          let tool = fuseAll(items)
          if (st.mirror) tool = keep(tool.fuse(keep(keep(tool.clone()).mirror(AXES[st.mirror])))) // allowed: mirrors a clone
          if (!body) body = tool
          else body = keep(st.op === 'add' ? body.fuse(tool) : st.op === 'cut' ? body.cut(tool) : body.intersect(tool))
          if (!body || body.isNull) throw new RecipeError(`feature ${st.index + 1}: the result is empty (nothing is left of the solid)`, { code: 'empty' })
          known = bounds(body)
          const [l2, h2] = known
          if (!Number.isFinite(l2[0]) || h2[0] - l2[0] + h2[1] - l2[1] + h2[2] - l2[2] <= 0) throw new RecipeError(`feature ${st.index + 1}: the result is empty (nothing is left of the solid)`, { code: 'empty' })
        }
      } catch (e) {
        if (e instanceof RecipeError) {
          e.step = st.index
          e.path ||= `features[${st.index}]`
          e.args = { n: st.index + 1, ...e.args }
          if (!/^feature \d+/.test(e.message)) e.message = `feature ${st.index + 1}: ${e.message}`
          throw e
        }
        const why = describeFailure(oc, e)
        const hint = /NotDone/.test(why) ? ': often the size is too large for these edges, or the wall too thick' : ''
        throw new RecipeError(`feature ${st.index + 1}: the precise kernel could not do ${st.type} (${why}${hint})`, { step: st.index, path: `features[${st.index}]`, code: 'occ', args: { n: st.index + 1, type: st.type, why } })
      }
    }
    return { body, known }
  }
  const bodies = plan.parts.map((p) => {
    const r = runSteps(p.steps)
    return { name: p.name, shape: r.body, bounds: r.known }
  })
  return { shape: bodies[0].shape, bodies, keep, holeReferences }
}

/** Weld vertices that coincide within `eps` (OpenCascade meshes every face on its own; shared edges carry equal points up to rounding). */
export function weldWithin(positions, triangles, eps = 1e-5) {
  const inv = 1 / eps
  const map = new Map()
  const out = []
  const remap = new Uint32Array(positions.length / 3)
  for (let i = 0; i < remap.length; i++) {
    const x = positions[3 * i], y = positions[3 * i + 1], z = positions[3 * i + 2]
    const key = Math.round(x * inv) + ',' + Math.round(y * inv) + ',' + Math.round(z * inv)
    let id = map.get(key)
    if (id === undefined) {
      id = out.length / 3
      map.set(key, id)
      out.push(x, y, z)
    }
    remap[i] = id
  }
  const idx = []
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const a = remap[triangles[t]], b = remap[triangles[t + 1]], c = remap[triangles[t + 2]]
    if (a === b || b === c || a === c) continue // a sliver that collapsed
    idx.push(a, b, c)
  }
  return { positions: Float32Array.from(out), indices: Uint32Array.from(idx) }
}

/** The mesh of the shape as an export "part" (Z up), and the numbers for the Check tab. Exact where OpenCascade can say it (volume, area, size). */
export function meshAndAnalyze(R, shape, name = 'Part', knownBounds = null) {
  const [lo, hi] = knownBounds || shape.boundingBox.bounds // asking OpenCascade for the box of a rounded body takes 40 to 90 ms; the build already knows it
  const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
  const m = shape.mesh({ tolerance: meshTolerance(diag), angularTolerance: 0.15 })
  const w = weldWithin(Float32Array.from(m.vertices), m.triangles)
  const part = { name, kind: 'mesh', positions: w.positions, indices: w.indices, normals: null, colors: null, color: [176, 184, 196] }
  const a = analyzeMesh(part.positions, part.indices)
  const exactVolume = R.measureShapeVolumeProperties(shape).volume
  const area = R.measureShapeSurfaceProperties(shape).area
  let solids = 1
  try {
    solids = Math.max(1, shape.solids.length)
  } catch {
    // keep 1
  }
  const closed = a.watertight && a.boundaryEdges === 0 && a.nonManifoldEdges === 0
  const euler = a.vertices - a.edges + a.triangles
  const analysis = {
    status: closed ? 'NoError' : 'NotWatertight',
    watertight: closed,
    triangles: a.triangles,
    volume_mm3: exactVolume,
    area_mm2: area,
    size_mm: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]],
    min_mm: [lo[0], lo[1], lo[2]],
    holes_genus: closed ? Math.max(0, Math.round((2 * a.components - euler) / 2)) : 0,
    parts: solids
  }
  return { part, analysis }
}

/** Numbers and meshes of every part: { analysis (all together, .perPart for several), part (merged mesh), partList }. */
export function resultOfOcc(R, built, recipeName = '') {
  const count = built.bodies.length
  const names = uniqueNames(built.bodies.map((b, k) => partName(b.name, recipeName, k, count)))
  const each = built.bodies.map((b, k) => meshAndAnalyze(R, b.shape, names[k], b.bounds))
  const analysis = combineAnalyses(each.map((e) => e.analysis))
  const bad = built.bodies.findIndex((b, k) => !each[k].analysis.watertight)
  const modifier = bad >= 0 && built.plan && built.plan.parts[bad].steps.filter((st) => st.modifier).pop()
  if (modifier) throw new RecipeError(`feature ${modifier.index + 1}: ${modifier.type} did not give a closed solid (the size is probably too large for these edges or this wall)`, { step: modifier.index, path: `features[${modifier.index}]`, code: 'insane', args: { n: modifier.index + 1, type: modifier.type } })
  const partList = each.map((e) => e.part)
  if (count > 1) analysis.perPart = each.map((e) => ({ name: e.part.name, size_mm: e.analysis.size_mm, volume_mm3: e.analysis.volume_mm3, triangles: e.analysis.triangles, watertight: e.analysis.watertight }))
  const merged = mergeMeshes(partList)
  return { analysis, partList, part: { ...partList[0], ...merged, name: recipeName || 'Model' } }
}

/** A copy of a shape where an instance of the assembly sits: `from` goes to `at`, turned about x, then y, then z (as src/assembly.js places the meshes). */
function placedShape(built, inst) {
  let r = built.keep(built.bodies[inst.part].shape.clone())
  r = built.keep(r.translate(inst.from.map((v) => -v))) // allowed: r is our own clone
  inst.rotate.forEach((angle, k) => {
    if (angle) r = built.keep(r.rotate(angle, [0, 0, 0], [0, 1, 2].map((a) => (a === k ? 1 : 0)))) // allowed: r is our own clone
  })
  return built.keep(r.translate(inst.at)) // allowed: r is our own clone
}

/** STEP bytes of the built shapes (OpenCascade's STEP writer, millimetres; several parts become one compound). `assembled`: every instance of the assembly where it sits, not the print layout. */
export async function stepBytes(built, R, { assembled = false } = {}) {
  if (assembled) {
    const shapes = built.plan.assembly.instances.map((inst) => placedShape(built, inst))
    return new Uint8Array(await (shapes.length > 1 ? built.keep(R.makeCompound(shapes)) : shapes[0]).blobSTEP().arrayBuffer())
  }
  const shape = built.bodies && built.bodies.length > 1 ? built.keep(R.makeCompound(built.bodies.map((b) => b.shape))) : built.bodies ? built.bodies[0].shape : built
  const blob = shape.blobSTEP()
  return new Uint8Array(await blob.arrayBuffer())
}

export { planRecipe }
