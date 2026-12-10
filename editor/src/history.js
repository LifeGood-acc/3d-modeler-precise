// Undo / redo for an editor that Orca gives no undo to. A history of whole recipe TEXTS (a few KB each): push after every change, step with
// undo()/redo(). Typing in one field bursts into one step (same `group` within `groupMs`). Pure, no DOM.

export function createHistory({ limit = 100, groupMs = 1200, now = () => Date.now() } = {}) {
  let past = [] // earlier states, oldest first
  let future = []
  let present = ''
  let lastGroup = null
  let lastAt = 0
  return {
    reset(text) {
      past = []
      future = []
      present = text
      lastGroup = null
    },
    /** Record `text` as the new present. Returns false when it equals the present (nothing to record). */
    push(text, group = null) {
      if (text === present) return false
      const t = now()
      const merge = group !== null && group === lastGroup && t - lastAt <= groupMs && past.length > 0
      if (!merge) {
        past.push(present)
        if (past.length > limit) past.shift()
      }
      lastGroup = group
      lastAt = t
      future = []
      present = text
      return true
    },
    undo() {
      if (!past.length) return null
      future.push(present)
      present = past.pop()
      lastGroup = null
      return present
    },
    redo() {
      if (!future.length) return null
      past.push(present)
      present = future.pop()
      lastGroup = null
      return present
    },
    get canUndo() {
      return past.length > 0
    },
    get canRedo() {
      return future.length > 0
    },
    get present() {
      return present
    },
    get depth() {
      return past.length
    }
  }
}
