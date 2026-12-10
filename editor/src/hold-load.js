// The panel counts as drawn when its page has loaded. A saved model that needs the precise kernel is only on screen after the build, so the load is held
// until the first build ends: an unfinished child document keeps the load event waiting. Released by release() (first answer, nothing to build) or after `ms` at the latest.
/** `doc` is the page's document. Returns { release() } (safe to call again); a second hold first releases the one before. */
let current = null
export function holdLoad(doc, ms = 20000) {
  if (current) current.release()
  let frame = null
  let timer = 0
  const hold = {
    release() {
      clearTimeout(timer)
      if (frame) {
        try {
          frame.contentDocument.close()
        } catch {
          // already closed
        }
        frame.remove()
        frame = null
      }
      if (current === hold) current = null
    }
  }
  try {
    frame = doc.createElement('iframe')
    frame.hidden = true
    doc.body.append(frame)
    frame.contentDocument.open()
    timer = setTimeout(hold.release, ms)
    current = hold
  } catch {
    if (frame) frame.remove() // never leave an empty frame behind
    frame = null // no frame, no hold: the page just loads as usual
  }
  return hold
}
