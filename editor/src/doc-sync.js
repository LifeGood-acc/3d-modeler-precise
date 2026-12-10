// The only code that talks to Orca about the document: the session (decode/encode the text, merge a draft with an outside write), kept apart so
// a test can run it with Orca's `mockEditorHost` (an agent writes the file while an edit waits). `orca` is the frame's global.
import { mergeRecipeTexts } from './merge.js'

/** -> { doc, text } where doc is the Orca session over the recipe text; `onOutside(text)` hears every change that does not come from us. */
export async function openRecipeDocument(orca, onOutside) {
  const doc = await orca.document.session({
    decode: (content) => (content.kind === 'text' ? content.text : ''),
    encode: (text) => ({ kind: 'text', text }),
    merge: mergeRecipeTexts
  })
  doc.onReplace(onOutside)
  return { doc, text: doc.value || '' }
}
