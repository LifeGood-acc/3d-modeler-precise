// The mesh kernel: executes a plan (recipe.js) with manifold-3d. The module `M` ({ Manifold, CrossSection }) comes from the caller, so this
// runs in a worker and in Node. The result is always a closed mesh. Fillets, chamfers and hollowing need the precise kernel.
import { RecipeError, SEG, planRecipe } from './recipe.js'
import { thicknessScan } from './thickness.js'
import { mergeMeshes, combineAnalyses, partName, uniqueNames } from './parts.js'
import { holeReference } from './hole-reference.js'

const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }

// ----- memory: WASM objects are not garbage-collected; one forgotten .delete() leaked 0.83 MB per rebuild. So nobody calls delete by hand:
// every method of Manifold / CrossSection that returns one is wrapped once, the results are collected while a tracker is active, and
// dispose() frees them all. -----
function instrument(M) {
  if (M.__instrumented) return
  M.__instrumented = true
  const isSolid = (r) => r && typeof r === 'object' && r.$$ && typeof r.delete === 'function'
  const wrap = (fn) =>
    function (...args) {
      const r = fn.apply(this, args)
      if (M.__live) (Array.isArray(r) ? r : [r]).forEach((o) => isSolid(o) && M.__live.push(o))
      return r
    }
  const skip = new Set(['constructor', 'delete', 'isDeleted', 'deleteLater', 'clone', 'isAliasOf', 'prototype', 'length', 'name'])
  for (const C of [M.Manifold, M.CrossSection]) {
    // embind: the instance methods sit one or two levels above C.prototype, below ClassHandle (the level that owns delete())
    const holders = [C]
    for (let p = C.prototype; p && !Object.prototype.hasOwnProperty.call(p, 'delete'); p = Object.getPrototypeOf(p)) holders.push(p)
    for (const holder of holders)
      for (const k of Object.getOwnPropertyNames(holder)) {
        if (skip.has(k) || typeof holder[k] !== 'function') continue
        holder[k] = wrap(holder[k])
      }
  }
}
function track(M) {
  instrument(M)
  M.__live = []
  return M.__live
}
function untrack(M, live) {
  if (M.__live === live) M.__live = null
  live.splice(0).forEach((o) => {
    try {
      o.delete()
    } catch {
      // already freed
    }
  })
}

/** Run `fn` and free every WASM object it made; `fn` must return plain data. A session that was already open (a built recipe not yet disposed) stays open. */
export function tracked(M, fn) {
  const outer = M.__live || null
  const live = track(M)
  try {
    return fn()
  } finally {
    untrack(M, live)
    M.__live = outer
  }
}

/** Build an already made plan: -> { manifold, plan, params, dispose, liveCount, objects }. On ANY failure everything created is freed. */
export function buildPlan(M, plan) {
  const live = track(M)
  try {
    return execute(M, plan, live)
  } catch (e) {
    untrack(M, live)
    if (e instanceof RecipeError) throw e
    throw new RecipeError('internal error: ' + String((e && e.message) || e).slice(0, 120), { code: 'internal' })
  }
}

/** Recipe object -> plan -> solid (tests and the command line use this; the page's worker plans first so that it can report the plan). */
export const buildRecipe = (M, recipe, overrides = {}) => buildPlan(M, planRecipe(recipe, overrides))

function execute(M, plan, live) {
  const { Manifold, CrossSection } = M
  const modifier = plan.steps.find((st) => st.modifier)
  if (modifier) throw new RecipeError(`feature ${modifier.index + 1}: ${modifier.type} needs the precise kernel (OpenCascade)`, { step: modifier.index, path: `features[${modifier.index}]`, code: 'needsprecise', args: { n: modifier.index + 1, type: modifier.type } })

  function profile(p) {
    let base
    switch (p.kind) {
      case 'rect': {
        if (p.r === 0) base = CrossSection.square([p.w, p.h], true)
        else {
          const c = CrossSection.circle(p.r, SEG)
          const dx = p.w / 2 - p.r
          const dy = p.h / 2 - p.r
          base = CrossSection.hull([c.translate([-dx, -dy]), c.translate([dx, -dy]), c.translate([-dx, dy]), c.translate([dx, dy])])
        }
        break
      }
      case 'circle':
        base = CrossSection.circle(p.d / 2, p.segments)
        break
      case 'slot': {
        const c = CrossSection.circle(p.width / 2, SEG)
        const d = (p.length - p.width) / 2
        base = CrossSection.hull([c.translate([-d, 0]), c.translate([d, 0])])
        break
      }
      case 'ngon': {
        const r = p.d / 2
        base = CrossSection.ofPolygons([Array.from({ length: p.n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / p.n), r * Math.sin((2 * Math.PI * i) / p.n)])])
        break
      }
      default:
        base = CrossSection.ofPolygons([p.points])
    }
    if (p.offset === null) return base
    const r = base.offset(p.offset, 'Miter', 2, SEG) // exact 2D offset (wall thickness of an extruded profile); negative = inward
    if (r.isEmpty()) throw new RecipeError(`the offset ${p.offset} leaves nothing of the profile`, { code: 'offsetempty', args: { value: p.offset } })
    return r
  }

  function solid(s) {
    switch (s.kind) {
      case 'box':
        return Manifold.cube(s.size, false).translate([-s.size[0] / 2, -s.size[1] / 2, 0]) // centered in X/Y, standing on Z = 0
      case 'cylinder':
        return Manifold.cylinder(s.h, s.d / 2, s.d2 / 2, s.segments, false)
      case 'sphere':
        return Manifold.sphere(s.d / 2, s.segments)
      case 'extrude':
        return Manifold.extrude(profile(s.profile), s.h)
      default:
        return Manifold.revolve(profile(s.profile), SEG, s.angle)
    }
  }

  // a hole = the tool solid at the origin, face at height z, boring toward -z; `reach` = how far a through hole must bore
  function holeTool(s, topZ, reach, fixedZ) {
    const z = fixedZ !== undefined ? fixedZ : s.z === null ? topZ : s.z
    const depth = s.through ? reach : s.depth
    const bore = (dia, dep, atZ) => Manifold.cylinder(dep, dia / 2, dia / 2, SEG, false).translate([0, 0, atZ - dep])
    const parts = [bore(s.d, depth + 1, z + 1)] // 1 mm of overshoot above the face so the cut never leaves a skin
    if (s.counterbore) parts.push(bore(s.counterbore.d, s.counterbore.depth + 1, z + 1))
    if (s.countersink) {
      const h = (s.countersink.d - s.d) / 2 / Math.tan(((s.countersink.angle / 2) * Math.PI) / 180)
      parts.push(Manifold.cylinder(h, s.d / 2, s.countersink.d / 2, SEG, false).translate([0, 0, z - h]), Manifold.cylinder(1, s.countersink.d / 2, s.countersink.d / 2, SEG, false).translate([0, 0, z]))
    }
    return parts.length === 1 ? parts[0] : Manifold.union(parts)
  }

  const place = (m, rot, p) => {
    let r = m
    if (rot[0] || rot[1] || rot[2] || p.rz) r = r.rotate([rot[0], rot[1], rot[2] + p.rz])
    return r.translate(p.t)
  }

  const holeReferences = {}
  const runSteps = (steps) => {
    let body = null
    for (const st of steps) {
      try {
        const bb = body ? body.boundingBox() : null
        const topZ = bb ? bb.max[2] : 0
        const reach = bb ? Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]) + 2 : 10
        const tilted = st.rot.some(Boolean) // a rotated hole: the tool sits at the origin, is rotated, then moved to its spot
        let items
        if (st.shape.kind === 'hole') {
          holeReferences[st.index] = holeReference(st, bb)
          items = st.placements.map((p) => (tilted ? place(holeTool(st.shape, topZ, reach, 0), st.rot, p) : holeTool(st.shape, topZ, reach).translate(p.t)))
        }
        else {
          const base = solid(st.shape)
          items = st.placements.map((p) => place(base, st.rot, p))
        }
        let tool = items.length === 1 ? items[0] : Manifold.union(items) // one union first: cutting 400 tools one by one took 28x longer
        if (st.mirror) tool = Manifold.union([tool, tool.mirror(AXES[st.mirror])])
        if (!body) body = tool
        else body = st.op === 'add' ? body.add(tool) : st.op === 'cut' ? body.subtract(tool) : body.intersect(tool)
        if (body.isEmpty()) throw new RecipeError(`feature ${st.index + 1}: the result is empty (nothing is left of the solid)`, { code: 'empty' })
        if (body.status() !== 'NoError') throw new RecipeError(`feature ${st.index + 1}: the result is not a valid solid (${body.status()})`, { code: 'invalid', args: { status: body.status() } })
      } catch (e) {
        if (e instanceof RecipeError) {
          e.step = st.index
          e.path ||= `features[${st.index}]`
          e.args = { n: st.index + 1, ...e.args }
          if (!/^feature \d+/.test(e.message)) e.message = `feature ${st.index + 1}: ${e.message}`
          throw e
        }
        throw e
      }
    }
    return body
  }
  const bodies = plan.parts.map((p) => ({ name: p.name, manifold: runSteps(p.steps) }))
  return { manifold: bodies[0].manifold, bodies, plan, holeReferences, params: plan.params, dispose: () => untrack(M, live), liveCount: () => live.length, objects: () => [...live] }
}

/** Numbers for 3D printing and for the readout. Pure reading of a finished manifold; the slow wall scan is separate (see thickness.js). */
export function analyze(M, solid) {
  const bb = solid.boundingBox()
  const size = [0, 1, 2].map((k) => bb.max[k] - bb.min[k])
  const out = {
    status: solid.status(),
    watertight: solid.status() === 'NoError' && !solid.isEmpty(),
    triangles: solid.numTri(),
    volume_mm3: solid.volume(),
    area_mm2: solid.surfaceArea(),
    size_mm: size,
    min_mm: [bb.min[0], bb.min[1], bb.min[2]],
    holes_genus: solid.genus(),
    parts: 0
  }
  const parts = solid.decompose()
  out.parts = parts.filter((p) => p.volume() > 0).length // an enclosed cavity is a separate shell with negative volume, not a part
  parts.forEach((p) => p.delete())
  return out
}

/** Numbers and meshes of every part of a built recipe: { analysis (all parts together, with .perPart when there are several), part (one merged mesh), partList }. */
export function resultOf(M, built, recipeName = '') {
  const count = built.bodies.length
  const analyses = built.bodies.map((b) => analyze(M, b.manifold))
  const names = uniqueNames(built.bodies.map((b, k) => partName(b.name, recipeName, k, count)))
  const partList = built.bodies.map((b, k) => toPart(b.manifold, names[k]))
  const analysis = combineAnalyses(analyses)
  if (count > 1) analysis.perPart = built.bodies.map((b, k) => ({ name: partList[k].name, size_mm: analyses[k].size_mm, volume_mm3: analyses[k].volume_mm3, triangles: analyses[k].triangles, watertight: analyses[k].watertight }))
  const merged = mergeMeshes(partList)
  return { analysis, partList, part: { ...partList[0], ...merged, name: recipeName || 'Model' } }
}

/** The wall hint for a mesh part (separate from analyze: the scan is the slow part and runs after the shape is shown). */
export function wallScan(part, minWall, onProgress) {
  return { minWall, ...thicknessScan(part.positions, part.indices, { minWall, onProgress }) }
}

/** The mesh as an export "part" (see shared/export.js): positions + indices, Z up. */
export function toPart(solid, name = 'Part') {
  const mesh = solid.getMesh()
  const np = mesh.numProp
  const verts = mesh.numVert
  const positions = new Float32Array(verts * 3)
  for (let v = 0; v < verts; v++) {
    positions[3 * v] = mesh.vertProperties[v * np]
    positions[3 * v + 1] = mesh.vertProperties[v * np + 1]
    positions[3 * v + 2] = mesh.vertProperties[v * np + 2]
  }
  const indices = new Uint32Array(mesh.triVerts)
  return { name, kind: 'mesh', positions, indices, normals: null, colors: null, color: [176, 184, 196] }
}
