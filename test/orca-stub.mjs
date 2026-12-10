// A stand-in for Orca's `orca.document.session` and the test kit's `mockEditorHost`, so the bridge to an agent (doc-sync.js, merge.js) is tested under plain
// `node --test` as well. It models what the bridge relies on: the editor's draft is sent at the flush; if the file changed outside in the meantime, the
// session's `merge(base, outside, mine)` decides (its result is written, and the editor hears it); without a draft an outside write goes straight to `onReplace`.
export function stubEditorHost({ text }) {
  let file = text // what is in the file
  let base = text // the file as the editor last saw it
  let draft = null // the editor's unsent text
  let heard = () => {}
  const orca = {
    document: {
      async session({ decode, encode, merge }) {
        const read = () => decode({ kind: 'text', text: file })
        return {
          get value() {
            return draft ?? read()
          },
          change(next) {
            draft = next
          },
          onReplace(fn) {
            heard = fn
          },
          dispose() {
            heard = () => {}
          },
          async _flush() {
            if (draft === null) return
            const mine = draft
            let out = mine
            if (file !== base) out = merge(base, read(), mine)
            file = encode(out).text
            base = file
            draft = null
            if (out !== mine) heard(out) // the merge changed our text: the editor takes it over
          }
        }
      }
    }
  }
  let session = null
  const original = orca.document.session
  orca.document.session = async (opts) => (session = await original(opts))
  const previous = globalThis.orca
  globalThis.orca = orca
  return {
    get text() {
      return file
    },
    replace(next) {
      file = next
      if (draft === null) {
        base = next
        heard(next)
      }
    },
    flush: async () => session && (await session._flush()),
    dispose() {
      if (previous === undefined) delete globalThis.orca
      else globalThis.orca = previous
    }
  }
}
