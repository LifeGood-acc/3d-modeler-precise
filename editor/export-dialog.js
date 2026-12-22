import { h, openDialog } from './ui.js'
import { edition } from './src/edition.js'
import { exportFormat, exportName, estimateExport, exportVerdict, EXPORT_FORMATS, EXPORT_KINDS, IMAGE_FORMAT, FILM_FORMAT, IMAGE_SIZES, FILM_SIZES, FILM_SECONDS, exportChoices, mediaName, estimateImage } from './src/exports.js'

// Prepare a copy, then save it on a separate user click as required by Orca.

/** A row of radio buttons (a segmented control) with the arrow keys: items [{ id, text, title?, disabled?, unavailable? }]; returns { el, sync() }. `unavailable` (a sentence): the choice stays
 * visible and reachable, its name carries the sentence, and the dialog makes no copy for it. */
function radios({ label, id, items, get, set }) {
  const el = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label, id })
  el.addEventListener('keydown', (e) => {
    const k = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!k) return
    e.preventDefault()
    const on = [...el.children].filter((b) => !b.disabled)
    if (!on.length) return
    const to = on[(on.findIndex((b) => b.dataset.v === String(get())) + k + on.length) % on.length]
    to.click()
    to.focus()
  })
  for (const it of items) el.append(h('button', { type: 'button', role: 'radio', class: it.unavailable ? 'unavailable' : undefined, dataset: { v: String(it.id), f: String(it.id) }, title: it.title || it.text, 'aria-label': it.unavailable ? `${it.text}: ${it.unavailable}` : undefined, disabled: it.disabled, text: it.text, onclick: () => set(it.id) }))
  const sync = () => {
    for (const b of el.children) {
      b.setAttribute('aria-checked', String(b.dataset.v === String(get())))
      b.tabIndex = b.dataset.v === String(get()) ? 0 : -1
    }
  }
  return { el, sync }
}

export function openExportDialog(ctx) {
  const { state, T, fmt, log, toast, prefs, savePrefs, view } = ctx
  if (!ctx.canExport()) return toast(T('ex_none'))
  const canImage = !state.noWebgl
  const canFilm = canImage && !!view.canRecord()
  const ch = exportChoices(prefs)
  let { kind, format, imageSize, imageClear, filmSeconds, filmSize } = ch
  if ((kind === 'image' && !canImage) || (kind === 'film' && !canFilm)) kind = 'file'
  if (!edition.precise && format === 'step') format = '3mf' // a remembered choice that this edition cannot make
  const startedRev = ctx.rev()
  const assembly = ctx.assembly() // { parts, part, size } or null: the recipe says how its parts go together
  let layout = 'print' // never remembered: what is saved without a choice is the print layout
  const hasLayout = () => !!assembly && kind === 'file' && (format === 'glb' || (format === 'step' && edition.precise)) // the other formats are for printing
  const revision = `r${startedRev}-${new Date().toISOString().replace(/[-:.]/g, '')}`
  let cancelled = false
  let closed = false
  let stepWorker = null
  const remember = () => {
    Object.assign(prefs, { exportKind: kind, exportFormat: format, imageSize, imageClear, filmSeconds, filmSize })
    savePrefs()
  }
  openDialog({
    title: T('ex_title'),
    fallbackFocus: () => document.getElementById('gl'),
    onClose: () => {
      closed = true
      cancelled = true // a recording in progress stops when the dialog closes
      stepWorker?.close()
      ctx.onInvalidate(null)
      state.exported = null // the finished copy (a film can be tens of MB) is not kept
    },
    build(body, close) {
      const info = h('p', { class: 'lead', role: 'status', id: 'ex-result', tabindex: '-1' }) // announced when it changes; tabindex so the keyboard can rest here while a copy is made
      const progress = h('p', { class: 'lead', id: 'ex-progress', 'aria-hidden': 'true', hidden: true }) // the running seconds: not announced (they change every frame)
      const lead = h('p', { class: 'lead', id: 'ex-lead' })
      const note = h('div', { class: 'note-box', id: 'ex-note' })
      const saveWarning = h('p', { class: 'lead', id: 'ex-save-warning', hidden: true, text: T('ex_snapshot_warning') })
      const makeBtn = h('button', { type: 'button', class: 'primary', id: 'b-ex-make' })
      const stopBtn = h('button', { type: 'button', id: 'b-ex-stop', hidden: true, onclick: () => {
        cancelled = true
        stepWorker?.close()
      } })
      const closeBtn = h('button', { type: 'button', id: 'b-ex-close', text: T('close'), onclick: close })
      const sizeLabel = h('td', { id: 'ex-size-label' })
      const nameCell = h('td', { id: 'ex-name' })
      const sizeCell = h('td', { id: 'ex-size' })
      const unitCell = h('td', { id: 'ex-unit' })
      const axesCell = h('td', { id: 'ex-axes' })
      const dimensionsCell = h('td', { id: 'ex-dimensions' })
      const unitRows = [
        h('tr', {}, h('td', { text: T('ex_dimensions') }), dimensionsCell),
        h('tr', {}, h('td', { text: T('ex_unit') }), unitCell),
        h('tr', {}, h('td', { text: T('ex_axes') }), axesCell)
      ]
      const sections = { file: [], image: [], film: [] }
      const field = (kindName, label, control) => {
        const wrap = h('div', { class: 'field', dataset: { kind: kindName } }, h('span', { class: 'lbl', text: label }), control.el)
        sections[kindName].push(wrap)
        return wrap
      }
      const kindSeg = radios({
        id: 'ex-kind',
        label: T('ex_kind'),
        items: EXPORT_KINDS.map((k) => ({ id: k, text: T('ex_kind_' + k), disabled: (k === 'image' && !canImage) || (k === 'film' && !canFilm), title: (k === 'film' && canImage && !canFilm ? T('ex_film_off') : T('ex_kind_' + k + '_tip')) })),
        get: () => kind,
        set: (v) => ((kind = v), remember(), upd())
      })
      const fmtSeg = radios({
        id: 'ex-format',
        label: T('ex_fmt'),
        items: EXPORT_FORMATS.map((f) => {
          const hint = f.id === '3mf' ? T('ex_fmt_3mf') : f.id === 'stl' ? T('ex_fmt_stl') : f.id === 'glb' ? T('ex_fmt_glb') : f.id === 'step' ? T(edition.precise ? 'ex_fmt_step' : 'ex_fmt_step_lite') : ''
          const lite = f.id === 'step' && !edition.precise // STEP comes from the precise kernel only
          return { id: f.id, text: f.id.toUpperCase(), title: f.id.toUpperCase() + (hint ? ' – ' + hint : ''), unavailable: lite ? T('ex_fmt_step_lite') : '' }
        }),
        get: () => format,
        set: (v) => ((format = v), remember(), upd())
      })
      const sizeSeg = radios({ id: 'ex-img-size', label: T('ex_img_size'), items: IMAGE_SIZES.map((v) => ({ id: v, text: v === 0 ? T('ex_img_asview') : String(v) })), get: () => imageSize, set: (v) => ((imageSize = v), remember(), upd()) })
      const bgSeg = radios({ id: 'ex-img-bg', label: T('ex_img_bg'), items: [{ id: 'false', text: T('ex_img_bg_view') }, { id: 'true', text: T('ex_img_bg_clear') }], get: () => String(imageClear), set: (v) => ((imageClear = v === 'true'), remember(), upd()) })
      const secSeg = radios({ id: 'ex-film-sec', label: T('ex_film_len'), items: FILM_SECONDS.map((v) => ({ id: v, text: T('ex_seconds', { n: v }) })), get: () => filmSeconds, set: (v) => ((filmSeconds = v), remember(), upd()) })
      const fsizeSeg = radios({ id: 'ex-film-size', label: T('ex_film_size'), items: FILM_SIZES.map((v) => ({ id: v, text: String(v) })), get: () => filmSize, set: (v) => ((filmSize = v), remember(), upd()) })
      const laySeg = radios({ id: 'ex-layout', label: T('layout_label'), items: ['print', 'assembly'].map((id) => ({ id, text: T('layout_' + id), title: T(`layout_${id}_tip`) })), get: () => layout, set: (v) => ((layout = v), upd()) })
      const segs = [kindSeg, fmtSeg, laySeg, sizeSeg, bgSeg, secSeg, fsizeSeg]
      const fFmt = field('file', T('ex_fmt'), fmtSeg)
      const fLay = field('file', T('layout_label'), laySeg)
      const fSize = field('image', T('ex_img_size'), sizeSeg)
      const fBg = field('image', T('ex_img_bg'), bgSeg)
      const fSec = field('film', T('ex_film_len'), secSeg)
      const fFs = field('film', T('ex_film_size'), fsizeSeg)
      const canvas = () => document.getElementById('gl')
      const pixels = (long) => {
        const ratio = Math.min(2, window.devicePixelRatio || 1) // the view draws at this ratio, a picture "as shown" has the same pixels
        const w = (canvas().clientWidth || 1) * (long > 0 ? 1 : ratio)
        const hh = (canvas().clientHeight || 1) * (long > 0 ? 1 : ratio)
        const k = long > 0 ? long / Math.max(w, hh) : 1
        return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(hh * k))]
      }
      const current = () => (kind === 'file' ? { name: exportName(state.fileName, state.recipe.name, format, (layout === 'assembly' ? 'assembly-' : '') + revision), mime: EXPORT_FORMATS.find((f) => f.id === format).mime } : kind === 'image' ? { name: mediaName(state.fileName, state.recipe.name, 'image', revision), mime: IMAGE_FORMAT.mime } : { name: mediaName(state.fileName, state.recipe.name, 'film', revision), mime: FILM_FORMAT.mime })
      const fresh = () => !closed && ctx.rev() === startedRev && ctx.canExport()
      let pendingSave = null
      const byteSize = (n) => n < 1000 ? fmt(n, 0) + ' B' : n < 1e6 ? fmt(n / 1000, 1) + ' ' + T('kb') : fmt(n / 1e6, 2) + ' ' + T('mb')
      const choicesLocked = (locked) => {
        for (const sg of segs) for (const b of sg.el.children) b.disabled = locked
        for (const b of kindSeg.el.children) b.disabled ||= (b.dataset.v === 'image' && !canImage) || (b.dataset.v === 'film' && !canFilm)
      }
      ctx.onInvalidate(() => {
        cancelled = true
        stepWorker?.close()
        state.exported = null
        makeBtn.disabled = true
        stopBtn.hidden = true
        progress.hidden = true
        choicesLocked(true)
        nameCell.textContent = sizeCell.textContent = dimensionsCell.textContent = '–'
        makeBtn.textContent = T('ex_make')
        makeBtn.removeAttribute('aria-describedby')
        info.textContent = pendingSave ? T('ex_stale_pending', { name: pendingSave.name }) : T('ex_stale')
        closeBtn.focus()
      })
      function upd() {
        for (const k of Object.keys(sections)) for (const w of sections[k]) w.hidden = k !== kind
        for (const r of unitRows) r.hidden = kind !== 'file'
        fLay.hidden = !hasLayout()
        if (!hasLayout()) layout = 'print'
        for (const sg of segs) sg.sync()
        lead.textContent = T('ex_lead_' + kind)
        note.textContent = T(kind === 'file' && format === 'step' ? (edition.precise ? 'ex_note_step' : 'ex_step_lite') : 'ex_note_' + kind)
        if (layout === 'assembly') note.textContent = T('ex_note_assembly') + (format === 'step' ? ' ' + note.textContent : '')
        if (kind === 'file' && (format === 'stl' || format === 'ply')) note.textContent += ' ' + T('ex_loss_' + format)
        nameCell.textContent = current().name
        sizeLabel.textContent = T('ex_size_est')
        if (kind === 'file') {
          const est = estimateExport(format, layout === 'assembly' ? assembly.part : state.build.part)
          sizeCell.textContent = est === null ? T('ex_size_after') : byteSize(est)
          dimensionsCell.textContent = (layout === 'assembly' ? assembly.size : state.build.analysis.size_mm).map((n) => fmt(n, 2)).join(' × ') + ' mm'
          unitCell.textContent = T(format === 'glb' ? 'ex_unit_glb' : ['step', '3mf'].includes(format) ? 'ex_unit_v' : 'ex_unit_plain')
          axesCell.textContent = T(format === 'glb' ? 'ex_axes_y' : 'ex_axes_z')
        } else if (kind === 'image') {
          const [w, hh] = pixels(imageSize)
          sizeCell.textContent = `${w} × ${hh} px, ≈ ${fmt(estimateImage(w, hh) / 1e6, 1)} ${T('mb')}`
        } else {
          const [w, hh] = pixels(filmSize)
          sizeCell.textContent = `${w} × ${hh} px, ${T('ex_seconds', { n: filmSeconds })}`
        }
        makeBtn.textContent = T(kind === 'file' ? 'ex_make' : kind === 'image' ? 'ex_make_image' : 'ex_make_film')
        makeBtn.disabled = kind === 'file' && format === 'step' && !edition.precise // no precise kernel: nothing to make (the note above says why)
        state.exported = null
        saveWarning.hidden = true
        makeBtn.removeAttribute('aria-describedby')
        info.textContent = ''
      }
      /** The bytes of what the person chose; null when a recording was cancelled. */
      async function makeBytes() {
        if (kind === 'file' && format === 'step' && !edition.precise) throw new Error(T('ex_step_lite'))
        if (kind === 'file' && format === 'step') {
          stopBtn.textContent = T('ex_step_stop')
          stopBtn.hidden = false
          stopBtn.focus()
          const c = ctx.stepClient((d) => {
            if (!fresh() || cancelled) return
            info.textContent = d.phase === 'build' ? T('ex_step_progress', { step: d.index + 1, current: d.done + 1, total: d.total }) :
              d.phase === 'step' ? T('ex_step_writing') : ctx.progressText(d)
          })
          stepWorker = c
          try {
            return (await c.request({ type: 'step', recipe: state.recipe, assembled: layout === 'assembly' })).bytes
          } finally {
            c.close()
            stepWorker = null
          }
        }
        if (kind === 'file') return exportFormat(format, layout === 'assembly' ? assembly.parts : state.build.partList || { ...state.build.part, name: state.recipe.name || 'Model' })
        if (kind === 'image') return (await view.png({ size: imageSize, transparent: imageClear })).bytes
        stopBtn.hidden = false
        stopBtn.textContent = T('ex_stop')
        progress.hidden = false
        stopBtn.focus() // the focused button is about to be switched off: the keyboard goes to "stop"
        info.textContent = T('ex_rec_start')
        let lastShown = 0
        return view.film({ seconds: filmSeconds, size: filmSize, onProgress: (t) => {
          if (fresh() && performance.now() - lastShown > 250) {
            lastShown = performance.now()
            progress.textContent = T('ex_recording', { s: fmt(t, 1), n: filmSeconds })
          }
        }, isCancelled: () => cancelled })
      }
      makeBtn.addEventListener('click', async () => {
        if (!fresh() || makeBtn.disabled) return
        if (state.exported) {
          const copy = state.exported
          pendingSave = copy
          info.focus({ preventScroll: true })
          makeBtn.disabled = true
          choicesLocked(true)
          info.textContent = T('ex_saving')
          try {
            // Orca owns these bytes once its dialog opens. A recipe edit cannot revoke that call.
            const data = copy.bytes.buffer.slice(copy.bytes.byteOffset, copy.bytes.byteOffset + copy.bytes.byteLength)
            const result = await orca.host.call('files.saveAs', { suggestedName: copy.name, mimeType: copy.mime, data })
            log('saveAs', { format: copy.format, bytes: copy.bytes.length, status: result?.status })
            if (ctx.rev() !== startedRev) {
              const status = T(result?.status === 'saved' ? 'ex_stale_saved' : 'ex_stale_cancelled', { name: copy.name })
              if (closed) toast(status)
              else info.textContent = status
            } else if (!closed) {
              info.textContent = result?.status === 'saved' ?
                T(copy.kind === 'file' && copy.format !== 'step' && copy.verdict === 'opens' ? 'ex_saved' : 'ex_saved_media', { size: byteSize(copy.bytes.length) }) :
                T('ex_cancelled')
            }
          } catch (e) {
            const why = String(e?.message || e).slice(0, 120)
            const status = T(ctx.rev() !== startedRev ? 'ex_stale_failed' : 'ex_failed', { name: copy.name, why })
            if (!closed) info.textContent = status
            else if (ctx.rev() !== startedRev) toast(status)
          } finally {
            pendingSave = null
            if (fresh()) {
              makeBtn.disabled = false
              choicesLocked(false)
              if (document.activeElement === info) makeBtn.focus({ preventScroll: true })
            } else if (!closed && [document.body, info].includes(document.activeElement)) {
              closeBtn.focus({ preventScroll: true })
            }
          }
          return
        }
        makeBtn.disabled = true
        choicesLocked(true)
        info.textContent = T('ex_making')
        info.focus({ preventScroll: true }) // the pressed button is switched off: the keyboard (Esc, Tab) stays in the dialog
        cancelled = false
        try {
          const t0 = performance.now()
          const bytes = await makeBytes()
          if (!fresh()) return
          if (!bytes || cancelled) {
            info.textContent = T('ex_rec_cancelled')
            return
          }
          sizeLabel.textContent = T('ex_size')
          sizeCell.textContent = byteSize(bytes.length)
          const verdict = exportVerdict(bytes.length, kind, format)
          if (verdict === 'too-large') {
            info.textContent = T('ex_toobig', { size: byteSize(bytes.length) })
            return
          }
          const cur = current()
          const { name } = cur
          state.exported = { bytes, kind, format: kind === 'file' ? format : kind, mime: cur.mime, name, verdict }
          nameCell.textContent = name
          saveWarning.hidden = false
          makeBtn.setAttribute('aria-describedby', saveWarning.id)
          log('export', { kind, format: state.exported.format, bytes: bytes.length, ms: +(performance.now() - t0).toFixed(1) })
          makeBtn.textContent = T('ex_save')
          info.textContent = T(verdict === 'no-open' ? 'ex_ready_large' : 'ex_ready', { name, size: byteSize(bytes.length) })
        } catch (e) {
          if (!fresh()) return
          info.textContent = cancelled ? T('ex_step_cancelled') :
            T('ex_prepare_failed', { why: ctx.explainError(e) }) + (e?.code === 'preciselimit_step' ? '' : ' ' + T(e?.step >= 0 ? 'ex_step_fix' : 'ex_retry'))
        } finally {
          if (fresh()) {
            const restore = [info, stopBtn].includes(document.activeElement)
            choicesLocked(false)
            stopBtn.hidden = true
            progress.hidden = true
            makeBtn.disabled = false
            if (restore) makeBtn.focus()
          }
        }
      })
      body.append(
        lead,
        kindSeg.el,
        fFmt,
        fLay,
        fSize,
        fBg,
        fSec,
        fFs,
        h('table', { class: 'kv' }, h('tbody', {}, h('tr', {}, h('td', { text: T('ex_name') }), nameCell), h('tr', {}, sizeLabel, sizeCell), unitRows)),
        note,
        saveWarning,
        info,
        progress,
        h('div', { class: 'row end' }, closeBtn, stopBtn, makeBtn)
      )
      upd()
    }
  })
}

