// The 3D preview: three.js scene (Z up like a printer), orbit controls, grid, edges, dimension labels. Draws on demand, not every frame.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { creasedNormals, boundsOf, niceCell } from './src/normals.js'
import { renderPng, recordTurntable, recorderMime } from './shared/export-three.js'

THREE.Object3D.DEFAULT_UP.set(0, 0, 1)

const DIRS = {
  iso: [-0.55, -0.85, 0.62],
  front: [0, -1, 0.0001],
  back: [0, 1, 0.0001],
  left: [-1, 0, 0.0001],
  right: [1, 0, 0.0001],
  top: [0, -0.0001, 1],
  bottom: [0, -0.0001, -1],
  hero: [0.45, -1, 0.16] // close, from the front right, a little above (the viewers' eighth view, in Z up)
}
const SCALE = { hero: 0.82 } // how much of the fitted distance a view keeps (hero is closer)
export const VIEW_NAMES = ['iso', 'front', 'back', 'left', 'right', 'top', 'bottom', 'hero']

export function createView(canvas, labelsEl, { format = (v) => String(v), onChange = () => {} } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: false })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 5000)
  camera.up.set(0, 0, 1)
  camera.position.set(-60, -90, 60)
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = false
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.5))
  const sun = new THREE.DirectionalLight(0xffffff, 2.0)
  sun.position.set(-60, -90, 120)
  scene.add(sun)
  const fill = new THREE.DirectionalLight(0xffffff, 0.6)
  fill.position.set(80, 60, 30)
  scene.add(fill)

  const group = new THREE.Group()
  scene.add(group)
  const helpers = new THREE.Group()
  scene.add(helpers)

  const look = { mesh: false, edges: true, grid: true, meshOver: false } // Surface or Mesh, edge lines, floor grid, the triangles drawn over the surface
  const state = { bounds: null, showDims: true, stale: false, theme: 'light', framed: false }
  let mesh = null
  let edges = null
  let tris = null // the triangle lines over the surface (made when first asked for)
  let selMesh = null // the temporary cover of the selected part
  let spot = null // the marker of a place in the assembly (where two parts overlap)
  let selected = -1 // index of the selected part (several parts only)
  let ranges = null // [{ start, end }] triangle ranges of the parts in the merged mesh, or null for one part
  const ray = new THREE.Raycaster()
  let overlay = null // the measuring tool: its labels are painted into a picture, and it is hidden in a film
  let grid = null
  let dimLines = null
  let holeLines = null
  let labels = []
  let raf = 0
  let size = [1, 1]

  const palette = () => {
    const dark = document.documentElement.classList.contains('dark') // Orca sets the class (light or dark) on <html>
    state.theme = dark ? 'dark' : 'light'
    return dark ? { mesh: 0x8d97a6, edge: 0x1b1e23, grid: 0x3a3f47, dim: 0x7fa8ff, bg: 0x15171a } : { mesh: 0xb4bcc8, edge: 0x3b414c, grid: 0xc3c7ce, dim: 0x1d4ed8, bg: 0xeceef1 }
  }

  function request() {
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = 0
      draw()
    })
  }
  function draw() {
    renderer.render(scene, camera)
    placeLabels()
  }
  controls.addEventListener('change', () => {
    request()
    onChange()
  })

  function resize() {
    const w = Math.max(1, canvas.clientWidth)
    const h = Math.max(1, canvas.clientHeight)
    if (w === size[0] && h === size[1]) return
    size = [w, h]
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    request()
  }
  let rz = 0
  new ResizeObserver(() => {
    cancelAnimationFrame(rz)
    rz = requestAnimationFrame(resize) // a direct call can start a ResizeObserver loop
  }).observe(canvas)

  function clearSpot() {
    if (!spot) return
    group.remove(spot)
    spot.geometry.dispose()
    spot.material.dispose()
    spot = null
  }
  /** The camera looks at a sphere (centre and radius) from the direction it has. */
  function aim(c, r) {
    const dir = camera.position.clone().sub(controls.target).normalize()
    const vfov = (camera.fov * Math.PI) / 180
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect)
    const dist = (r / Math.sin(Math.min(vfov, hfov) / 2)) * 1.12
    camera.position.copy(c).addScaledVector(dir, dist)
    camera.near = Math.max(0.05, dist / 200)
    camera.far = dist * 20 + r * 10
    camera.updateProjectionMatrix()
    controls.target.copy(c)
    controls.update()
    request()
  }
  function clearPart() {
    clearSpot()
    for (const o of [mesh, edges, tris]) {
      if (!o) continue
      group.remove(o)
      o.geometry.dispose()
      o.material.dispose()
    }
    mesh = edges = tris = null
    if (selMesh) {
      group.remove(selMesh)
      selMesh.geometry.dispose()
      selMesh.material.dispose()
      selMesh = null
    }
  }
  const selectionColor = () => getComputedStyle(canvas).getPropertyValue('--on').trim()

  function applySelection() {
    if (selMesh) {
      group.remove(selMesh)
      selMesh.geometry.dispose()
      selMesh.material.dispose()
      selMesh = null
    }
    if (!mesh || !ranges || selected < 0 || selected >= ranges.length) return
    const r = ranges[selected]
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(mesh.geometry.getAttribute('position').array.slice(r.start * 9, r.end * 9), 3))
    selMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: selectionColor(), transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
    group.add(selMesh)
  }
  /** The part (index) under a client position, or -1. */
  function hitAt(cx, cy) {
    if (!mesh) return null
    const r = canvas.getBoundingClientRect()
    ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -(((cy - r.top) / r.height) * 2 - 1)), camera)
    return ray.intersectObject(mesh, false)[0] || null
  }

  function partOfHit(hit) {
    if (!Number.isInteger(hit?.faceIndex) || hit.object !== mesh) return -1
    return ranges ? ranges.findIndex((r) => hit.faceIndex >= r.start && hit.faceIndex < r.end) : 0
  }
  function clearHelpers() {
    for (const o of [...helpers.children]) {
      helpers.remove(o)
      o.geometry && o.geometry.dispose()
      o.material && o.material.dispose()
    }
    grid = dimLines = holeLines = null
    labels.forEach((l) => l.remove())
    labels = []
  }

  function buildHelpers(b) {
    clearHelpers()
    if (!b) return
    const p = palette()
    const extent = Math.max(b.size[0], b.size[1], 10) * 2.6
    const cell = niceCell(extent)
    const n = Math.ceil(extent / cell)
    grid = new THREE.GridHelper(n * cell, n, p.grid, p.grid)
    grid.rotation.x = Math.PI / 2
    grid.position.set(b.center[0], b.center[1], b.min[2] - 0.01)
    grid.material.transparent = true
    grid.material.opacity = 0.55
    helpers.add(grid)
    grid.visible = look.grid
    const off = Math.max(b.size[0], b.size[1], b.size[2]) * 0.12 + 1
    const [x0, y0, z0] = b.min
    const [x1, y1, z1] = b.max
    const segs = [
      [x0, y0 - off, z0, x1, y0 - off, z0], // X
      [x1 + off, y0, z0, x1 + off, y1, z0], // Y
      [x1 + off * 0.6, y0 - off * 0.6, z0, x1 + off * 0.6, y0 - off * 0.6, z1] // Z
    ]
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(segs.flat(), 3))
    dimLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: p.dim, depthTest: false }))
    dimLines.renderOrder = 5
    dimLines.visible = state.showDims
    helpers.add(dimLines)
    segs.forEach((s, k) => {
      const el = document.createElement('div')
      el.className = 'dimlab'
      el.textContent = format(b.size[k]) + ' mm'
      el.hidden = !state.showDims
      labelsEl.append(el)
      labels.push(el)
      el._at = new THREE.Vector3((s[0] + s[3]) / 2, (s[1] + s[4]) / 2, (s[2] + s[5]) / 2)
    })
  }

  const tmp = new THREE.Vector3()
  function placeLabels() {
    if (!labels.length || !state.showDims) return
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    for (const el of labels) {
      tmp.copy(el._at).project(camera)
      const visible = tmp.z < 1
      el.style.display = visible ? '' : 'none'
      el.style.left = `${((tmp.x + 1) / 2) * w}px`
      el.style.top = `${((1 - tmp.y) / 2) * h}px`
    }
  }

  /** Mesh shows the triangles that are exported (the edge lines are then the same lines, so they go); Surface is the shaded body with its edge lines. */
  function applyLook() {
    if (mesh) {
      mesh.material.wireframe = look.mesh
      mesh.material.polygonOffset = !look.mesh
      mesh.material.needsUpdate = true
    }
    if (edges) edges.visible = look.edges && !look.mesh
    if (look.meshOver && mesh && !tris) {
      tris = new THREE.LineSegments(new THREE.WireframeGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: palette().edge, transparent: true, opacity: 0.4 }))
      group.add(tris)
    }
    if (tris) tris.visible = look.meshOver && !look.mesh // Mesh already shows every triangle
    if (grid) grid.visible = look.grid
  }
  function applyPalette() {
    const p = palette()
    if (mesh) mesh.material.color.setHex(p.mesh)
    if (selMesh) selMesh.material.color.set(selectionColor())
    if (spot) spot.material.color.setHex(p.dim)
    if (edges) edges.material.color.setHex(p.edge)
    if (tris) tris.material.color.setHex(p.edge)
    if (grid) {
      grid.material.color.setHex(p.grid)
    }
    if (dimLines) dimLines.material.color.setHex(p.dim)
    if (holeLines) holeLines.material.color.setHex(p.dim)
  }

  return {
    /** part: { positions, indices } (Z up) or null. `frame` fits the camera (first shape, or when asked). */
    setPart(part, { frame = false, parts = null } = {}) {
      clearPart()
      if (!part || !part.indices.length) {
        state.bounds = null
        buildHelpers(null)
        request()
        return
      }
      const p = palette()
      const { positions, normals } = creasedNormals(part.positions, part.indices, 35)
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      g.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
      mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: p.mesh, roughness: 0.55, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, transparent: state.stale, opacity: state.stale ? 0.45 : 1 }))
      edges = new THREE.LineSegments(new THREE.EdgesGeometry(g, 35), new THREE.LineBasicMaterial({ color: p.edge }))
      group.add(mesh, edges)
      ranges = null
      if (parts && parts.length > 1) {
        let at = 0
        ranges = parts.map((n) => ({ start: at, end: (at += n) }))
      }
      if (selected >= (ranges ? ranges.length : 0)) selected = -1
      applySelection()
      applyLook()
      if (state.overhangMask && state.overhangMask.length * 3 === part.indices.length) this.setOverhangs(state.overhangMask)
      const b = boundsOf(part.positions)
      const changed = !state.bounds || b.size.some((v, k) => Math.abs(v - state.bounds.size[k]) > 1e-6) || b.min.some((v, k) => Math.abs(v - state.bounds.min[k]) > 1e-6)
      state.bounds = b
      if (changed) buildHelpers(b)
      if (frame || !state.framed) this.frame(state.framed ? undefined : 'iso')
      state.framed = true
      request()
    },
    /** Colour the triangles of an overhang mask (1 per triangle, in the order of the part's indices) or, with null, back to the plain colour. */
    setOverhangs(mask) {
      state.overhangMask = mask
      if (!mesh) return
      const g = mesh.geometry
      if (!mask) {
        g.deleteAttribute('color')
        mesh.material.vertexColors = false
      } else {
        const c = new Float32Array(mask.length * 9)
        for (let t = 0; t < mask.length; t++) for (let k = 0; k < 3; k++) c.set(mask[t] ? [1, 0.38, 0.2] : [1, 1, 1], t * 9 + k * 3)
        g.setAttribute('color', new THREE.BufferAttribute(c, 3))
        mesh.material.vertexColors = true
      }
      mesh.material.needsUpdate = true
      request()
    },
    /** The shape shown is not the current recipe's (an error is on): draw it pale. */
    setStale(stale) {
      state.stale = stale
      if (mesh) {
        mesh.material.transparent = stale
        mesh.material.opacity = stale ? 0.45 : 1
        mesh.material.needsUpdate = true
      }
      request()
    },
    /** { mesh?, edges?, grid? } booleans; what is not named stays. */
    setLook(next) {
      Object.assign(look, next)
      applyLook()
      request()
    },
    setDims(on) {
      state.showDims = on
      if (dimLines) dimLines.visible = on
      labels.forEach((l) => (l.hidden = !on))
      request()
    },
    frame(name) {
      const b = state.bounds
      if (!b) return
      const c = new THREE.Vector3(...b.center)
      const r = Math.max(b.radius, 1)
      const dir = new THREE.Vector3(...(DIRS[name] || (name === undefined ? this.currentDir() : DIRS.iso))).normalize()
      const vfov = (camera.fov * Math.PI) / 180
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect)
      const dist = (r / Math.sin(Math.min(vfov, hfov) / 2)) * 1.12 * (state.showDims ? 1.25 : 1) * (SCALE[name] || 1)
      camera.position.copy(c).addScaledVector(dir, dist)
      camera.near = Math.max(0.05, dist / 200)
      camera.far = dist * 20 + r * 10
      camera.updateProjectionMatrix()
      controls.target.copy(c)
      controls.update()
      request()
    },
    /** Select a part (index, or -1 for none); several parts only. */
    setSelection(k) {
      selected = ranges && k >= 0 && k < ranges.length ? k : -1
      applySelection()
      request()
    },
    /** The part index under a client position, or -1 (no hit, or one part only). */
    partAt(cx, cy) {
      return ranges ? partOfHit(hitAt(cx, cy)) : -1
    },
    /** Fit the camera to one part (the view direction stays). */
    framePart(k) {
      if (!mesh || !ranges || !ranges[k]) return false
      const a = mesh.geometry.getAttribute('position').array
      const box = new THREE.Box3()
      const v = new THREE.Vector3()
      for (let i = ranges[k].start * 9; i < ranges[k].end * 9; i += 3) box.expandByPoint(v.set(a[i], a[i + 1], a[i + 2]))
      const c = box.getCenter(new THREE.Vector3())
      const r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1)
      aim(c, r)
      return true
    },
    /** Look at a place: { center, radius, mark }; `mark` draws a dot there that is seen through the parts, until the next shape. */
    showSpot({ center, radius, mark }) {
      if (!mesh) return
      clearSpot()
      if (mark) {
        spot = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.05, 24, 12), new THREE.MeshBasicMaterial({ color: palette().dim, depthTest: false, transparent: true, opacity: 0.85 }))
        spot.position.set(...center)
        spot.renderOrder = 7
        group.add(spot)
      }
      aim(new THREE.Vector3(...center), radius)
    },
    /** What the shared measuring tool needs from the view (it draws into `modelRoot`, so the markers turn with the model). */
    host() {
      return { modelRoot: group, camera, canvas, controls, requestRender: request, pickAt: hitAt, partOfHit, diag: () => (state.bounds ? Math.hypot(...state.bounds.size) : 1) }
    },
    /** A client position of a world point (for tests and for hints). */
    project(x, y, z) {
      const p = new THREE.Vector3(x, y, z).project(camera)
      const r = canvas.getBoundingClientRect()
      return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height]
    },
    setHoleGuide(lines, { depthTest = false } = {}) {
      if (holeLines) {
        helpers.remove(holeLines)
        holeLines.geometry.dispose()
        holeLines.material.dispose()
        holeLines = null
      }
      if (lines?.length) {
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3))
        holeLines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: palette().dim, depthTest, depthWrite: false }))
        holeLines.renderOrder = 6
        helpers.add(holeLines)
      }
      request()
    },
    /** Zoom about the target: factor > 1 comes closer. */
    zoom(factor) {
      if (!state.bounds || !(factor > 0)) return
      const off = camera.position.clone().sub(controls.target)
      const r = Math.max(state.bounds.radius, 1)
      const d = Math.min(Math.max(off.length() / factor, r * 0.25), r * 60) // never through the target, never out of sight
      camera.position.copy(controls.target).addScaledVector(off.normalize(), d)
      controls.update()
      request()
    },
    currentDir() {
      const d = camera.position.clone().sub(controls.target)
      return d.length() > 0 ? d.toArray() : DIRS.iso
    },
    setTheme() {
      applyPalette()
      request()
    },
    /** A PNG of the view: { bytes, width, height }. `size` = long edge in px (0: as drawn). The dimension lines are left out (their labels are not part of the canvas); transparent: no background and no grid. */
    async png({ size = 0, transparent = false } = {}) {
      const prevBg = scene.background
      if (dimLines) dimLines.visible = false
      if (holeLines) holeLines.visible = false
      if (selMesh) selMesh.visible = false // the chosen part is a means of working, not part of the picture
      if (spot) spot.visible = false
      if (!transparent) scene.background = new THREE.Color(palette().bg)
      try {
        return await renderPng({ renderer, scene, camera, canvas, helpers, size, transparent, onRestore: request, overlay })
      } finally {
        scene.background = prevBg
        if (dimLines) dimLines.visible = state.showDims
        if (holeLines) holeLines.visible = true
        if (selMesh) selMesh.visible = true
        if (spot) spot.visible = true
        request()
      }
    },
    /** A turntable film (WebM bytes, or null when cancelled): the model turns once about its vertical axis under fixed light and camera. */
    async film({ seconds = 8, size = 720, onProgress, isCancelled } = {}) {
      const prevBg = scene.background
      const c = state.bounds ? state.bounds.center : [0, 0, 0]
      const spinner = {
        begin: () => ({
          rotateTo(a) {
            group.rotation.set(0, 0, a)
            group.position.set(c[0] - (c[0] * Math.cos(a) - c[1] * Math.sin(a)), c[1] - (c[0] * Math.sin(a) + c[1] * Math.cos(a)), 0)
          },
          reset() {
            group.rotation.set(0, 0, 0)
            group.position.set(0, 0, 0)
          }
        })
      }
      if (dimLines) dimLines.visible = false
      if (holeLines) holeLines.visible = false
      if (selMesh) selMesh.visible = false
      if (spot) spot.visible = false
      if (overlay) overlay.setHidden(true) // markers would turn with the model, their labels would stand still
      scene.background = new THREE.Color(palette().bg) // a video has no transparency
      try {
        return await recordTurntable({ renderer, scene, camera, controls, canvas, seconds, size, spinner, onProgress, isCancelled, onRestore: request })
      } finally {
        scene.background = prevBg
        if (dimLines) dimLines.visible = state.showDims
        if (holeLines) holeLines.visible = true
        if (overlay) overlay.setHidden(false)
        if (selMesh) selMesh.visible = true
        if (spot) spot.visible = true
        request()
      }
    },
    canRecord: () => recorderMime() !== '',
    /** The measuring tool (or null): its labels go into pictures. */
    setOverlay(o) {
      overlay = o
    },
    resize,
    request,
    renderNow: draw,
    info() {
      return { look: { ...look }, wireframe: !!(mesh && mesh.material.wireframe), edgesVisible: !!(edges && edges.visible), trianglesOverVisible: !!(tris && tris.visible), gridVisible: !!(grid && grid.visible), triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, camera: camera.position.toArray(), target: controls.target.toArray(), bounds: state.bounds, theme: state.theme, overhangColoured: !!(mesh && mesh.material.vertexColors), selected, parts: ranges ? ranges.length : 1, selectionVisible: !!selMesh, spot: spot ? spot.position.toArray() : null }
    },
    dispose() {
      cancelAnimationFrame(raf)
      clearPart()
      clearHelpers()
      controls.dispose()
      renderer.dispose()
    }
  }
}
