// The "look" of the preview as plain data (Surface or Mesh, edge lines, floor grid, overhang colouring): defaults, reading it back from saved preferences, and
// what the Surface button says. Same words and the same rule as the viewers' toolbar (UX-KONZEPT-VIEWER §4f): the button names the STATE, the tip names the goal.
export const LOOK_DEFAULTS = { mesh: false, edges: true, grid: true, overhang: false, meshOver: false, dims: true }

/** The look from saved preferences: only booleans are taken, anything else falls back to the default. */
export function lookFromPrefs(prefs) {
  const p = prefs && typeof prefs === 'object' ? prefs : {}
  const out = {}
  for (const k of Object.keys(LOOK_DEFAULTS)) out[k] = typeof p[k] === 'boolean' ? p[k] : LOOK_DEFAULTS[k]
  return out
}
/** The preferences keep the look under these names (`overhang` is the name older versions already used). */
export const lookToPrefs = (look) => ({ mesh: look.mesh, edges: look.edges, grid: look.grid, overhang: look.overhang, meshOver: look.meshOver, dims: look.dims })

/** Text keys of the Surface button: the label and the tip (state in the label, goal in the tip), and the spoken name. */
export const surfaceKeys = (mesh) => (mesh ? { label: 'surface_mesh', tip: 'surface_mesh_tip', aria: 'surface_mesh_aria' } : { label: 'surface_solid', tip: 'surface_solid_tip', aria: 'surface_solid_aria' })

/** Is the look different from the default (the "Reset" in the Look menu is only useful then)? */
export const lookChanged = (look) => Object.keys(LOOK_DEFAULTS).some((k) => look[k] !== LOOK_DEFAULTS[k])

/** The look after a change: only the known keys, and only booleans, are taken (the rest of the look stays). */
export function nextLook(look, patch) {
  const out = { ...look }
  for (const k of Object.keys(LOOK_DEFAULTS)) if (patch && typeof patch[k] === 'boolean') out[k] = patch[k]
  return out
}

/** The tick boxes of the Appearance menu, in order: the look key and the text keys. (One place for each function: Surface/Mesh is the button, not a row.) */
export const LOOK_ROWS = [
  { id: 'edges', text: 'look_edges' },
  { id: 'meshOver', text: 'look_meshover' },
  { id: 'grid', text: 'look_grid' },
  { id: 'dims', text: 'look_dims' },
  { id: 'overhang', text: 'look_overhang' }
]

/**
 * The items of the Appearance menu for `openMenu`: one sentence, the tick boxes, then "Default" which is off while nothing differs.
 * `get()` is the current look, `set(patch)` changes it; "Default" reads the look when it is asked, so it follows each tick.
 */
export function lookMenuItems(T, get, set) {
  return [
    { note: T('look_lead') },
    ...LOOK_ROWS.map((r) => ({ label: T(r.text), check: get()[r.id], onSelect: (on) => set({ [r.id]: on }) })),
    { sep: true },
    { label: T('look_default'), disabled: () => !lookChanged(get()), onSelect: () => set({ ...LOOK_DEFAULTS }) }
  ]
}
