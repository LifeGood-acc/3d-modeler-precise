// Which key means what, as pure functions (tested in Node, driven by real keys in dev/e2e-keys.mjs). The table is the viewers' one (shared/keymap.js);
// this file adds what the modeler has on top (D = dimensions) and the switch for single-character keys (WCAG 2.1.4: a way to turn them off).
import { keyAction } from '../shared/keymap.js'

/** The view each view_<name> action stands for (key 1..8). */
export const VIEW_OF = { view_iso: 'iso', view_front: 'front', view_back: 'back', view_left: 'left', view_right: 'right', view_top: 'top', view_bottom: 'bottom', view_hero: 'hero' }

/** Commands with ⌘/Ctrl: 'undo', 'redo', 'save', or null. In a text area the field keeps its own undo. These are not single-character keys, so the switch does not touch them. */
export function commandKey(ev) {
  if (!(ev.metaKey || ev.ctrlKey) || ev.altKey || !ev.key || ev.isComposing) return null
  const key = String(ev.key).toLowerCase()
  const inText = ev.target && ev.target.tagName === 'TEXTAREA'
  if (key === 'z') return inText ? null : ev.shiftKey ? 'redo' : 'undo'
  if (key === 'y') return 'redo'
  if (key === 's') return 'save'
  return null
}

/**
 * The action of a plain key press, or null. `singleKeys: false` (the person turned them off) silences every single-character key; Escape and the ⌘ commands are not single-character keys and stay.
 * Actions: view_*, view_all, fit_selected, measure, mesh, grid, panel, export, dims, zoom_in, zoom_out, escape (ACTIONS); the viewers' other actions (studio, texture, ...) are not ours and give null.
 */
export function plainKey(ev, { singleKeys = true } = {}) {
  if (ev.isComposing || !ev.key) return null // autofill and input methods send key events without a key
  const hit = keyAction(ev)
  let action = hit ? hit.action : null
  if (!action && String(ev.key).toLowerCase() === 'd') {
    // D (dimensions) is ours: the same rules as any key (no modifier, not typing, no repeat), asked of the shared function through a key it knows
    if (keyAction(asKey(ev, 'r')) && !ev.repeat) action = 'dims'
  }
  if (!action || !OURS.has(action)) return null
  if (!singleKeys && action !== 'escape') return null // Escape is not a character key: it keeps working
  return action
}
const OURS = new Set([...Object.keys(VIEW_OF), 'view_all', 'fit_selected', 'measure', 'mesh', 'grid', 'panel', 'export', 'dims', 'zoom_in', 'zoom_out', 'escape'])
/** The actions this file can answer with (app.js `runAction` handles each; a test compares the two). */
export const ACTIONS = [...OURS]
/** The same event with another key: the fields are copied one by one (a real KeyboardEvent keeps key, target and modifiers on its prototype, a spread would lose them). */
function asKey(ev, key) {
  return { key, target: ev.target, metaKey: ev.metaKey, ctrlKey: ev.ctrlKey, altKey: ev.altKey, shiftKey: ev.shiftKey, repeat: ev.repeat }
}
