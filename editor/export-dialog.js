import { h, openDialog } from './ui.js'
import { edition } from './src/edition.js'
import { exportFormat, exportName, estimateExport, sizeVerdict, EXPORT_FORMATS, EXPORT_KINDS, IMAGE_FORMAT, FILM_FORMAT, IMAGE_SIZES, FILM_SIZES, FILM_SECONDS, exportChoices, mediaName, estimateImage } from './src/exports.js'

// The Export dialog: choose what to save (a 3D file, a picture of the view, a turntable film), make the copy, then "Save as…" (two steps, because Orca wants a click
// for the save dialog). `ctx` is what app.js shares: { state, T, fmt, log, toast, prefs, savePrefs, rev(), clientFor, keepPrecise, engineFor, progressText, setProgressHook, view }.

/** A row of radio buttons (a segmented control) with the arrow keys: items [{ id, text, title?, disabled?, unavailable? }]; returns { el, sync() }. `unavailable` (a sentence): the choice stays
 * visible and reachable, its name carries the sentence, and the dialog makes no copy for it. */
function radios({ label, id, items, get, set }) {
  const el = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label, id })
  el.addEventListener('keydown', (e) => {
    const k = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!k) return
    e.preventDefault()
    const on = [...el.children].filter((b) => !b.disabled)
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
  if (!state.build || state.buildError || !state.recipe) return toast(T('ex_none'))
  const canImage = !state.noWebgl
  const canFilm = canImage && !!view.canRecord()
  const ch = exportChoices(prefs)
  let { kind, format, imageSize, imageClear, filmSeconds, filmSize } = ch
  if ((kind === 'image' && !canImage) || (kind === 'film' && !canFilm)) kind = 'file'
  if (!edition.precise && format === 'step') format = '3mf' // a remembered choice that this edition cannot make
  const startedRev = ctx.rev()
  let cancelled = false
  let closed = false
  const remember = () => {
    Object.assign(prefs, { exportKind: kind, exportFormat: format, imageSize, imageClear, filmSeconds, filmSize })
    savePrefs()
  }
  openDialog({
    title: T('ex_title'),
    onClose: () => {
      closed = true
      cancelled = true // a recording in progress stops when the dialog closes
      state.exported = null // the finished copy (a film can be tens of MB) is not kept
    },
    build(body, close) {
      const info = h('p', { class: 'lead', role: 'status', id: 'ex-result', tabindex: '-1' }) // announced when it changes; tabindex so the keyboard can rest here while a copy is made
      const progress = h('p', { class: 'lead', id: 'ex-progress', 'aria-hidden': 'true', hidden: true }) // the running seconds: not announced (they change every frame)
      const lead = h('p', { class: 'lead', id: 'ex-lead' })
      const note = h('div', { class: 'note-box', id: 'ex-note' })
      const makeBtn = h('button', { type: 'button', class: 'primary', id: 'b-ex-make' })
      const stopBtn = h('button', { type: 'button', id: 'b-ex-stop', hidden: true, text: T('ex_stop'), onclick: () => (cancelled = true) })
      const nameCell = h('td', { id: 'ex-name' })
      const sizeCell = h('td', { id: 'ex-size' })
      const unitRows = [h('tr', {}, h('td', { text: T('ex_unit') }), h('td', { text: T('ex_unit_v') })), h('tr', {}, h('td', { text: T('ex_axes') }), h('td', { text: T('ex_axes_v') }))]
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
      const segs = [kindSeg, fmtSeg, sizeSeg, bgSeg, secSeg, fsizeSeg]
      const fFmt = field('file', T('ex_fmt'), fmtSeg)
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
      const current = () => (kind === 'file' ? { name: exportName(state.fileName, state.recipe.name, format), mime: EXPORT_FORMATS.find((f) => f.id === format).mime } : kind === 'image' ? { name: mediaName(state.fileName, state.recipe.name, 'image'), mime: IMAGE_FORMAT.mime } : { name: mediaName(state.fileName, state.recipe.name, 'film'), mime: FILM_FORMAT.mime })
      function upd() {
        for (const k of Object.keys(sections)) for (const w of sections[k]) w.hidden = k !== kind
        for (const r of unitRows) r.hidden = kind !== 'file'
        for (const sg of segs) sg.sync()
        lead.textContent = T('ex_lead_' + kind)
        note.textContent = T('ex_note_' + kind) + (kind === 'file' && !edition.precise ? ' ' + T('ex_step_lite') : '')
        nameCell.textContent = current().name
        if (kind === 'file') {
          const est = estimateExport(format, state.build.part)
          sizeCell.textContent = est === null ? '–' : est < 1000 ? fmt(est / 1, 0) + ' B' : est < 1e6 ? fmt(est / 1000, 1) + ' ' + T('kb') : fmt(est / 1e6, 2) + ' ' + T('mb')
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
        info.textContent = ''
      }
      /** The bytes of what the person chose; null when a recording was cancelled. */
      async function makeBytes() {
        if (kind === 'file' && format === 'step' && !edition.precise) throw new Error(T('ex_step_lite'))
        if (kind === 'file') return format === 'step' ? await makeStep(ctx, info) : await exportFormat(format, state.build.partList || { ...state.build.part, name: state.recipe.name || 'Model' })
        if (kind === 'image') return (await view.png({ size: imageSize, transparent: imageClear })).bytes
        stopBtn.hidden = false
        progress.hidden = false
        stopBtn.focus() // the focused button is about to be switched off: the keyboard goes to "stop"
        info.textContent = T('ex_rec_start')
        let lastShown = 0
        for (const sg of segs) for (const b of sg.el.children) b.disabled = true
        try {
          return await view.film({ seconds: filmSeconds, size: filmSize, onProgress: (t) => {
              if (ctx.rev() !== startedRev) cancelled = true // the recipe changed: this film would show the old shape
              if (performance.now() - lastShown > 250) {
                lastShown = performance.now()
                progress.textContent = T('ex_recording', { s: fmt(t, 1), n: filmSeconds })
              }
            }, isCancelled: () => cancelled })
        } finally {
          stopBtn.hidden = true
          progress.hidden = true
          for (const sg of segs) for (const b of sg.el.children) b.disabled = false
          for (const b of kindSeg.el.children) b.disabled = (b.dataset.v === 'image' && !canImage) || (b.dataset.v === 'film' && !canFilm)
        }
      }
      makeBtn.addEventListener('click', async () => {
        if (state.exported && state.exported.rev === ctx.rev()) return saveCopy(ctx, info, makeBtn)
        if (ctx.rev() !== startedRev || !state.build) return void ((info.textContent = T('ex_stale')), makeBtn.focus())
        makeBtn.disabled = true
        info.textContent = T('ex_making')
        info.focus({ preventScroll: true }) // the pressed button is switched off: the keyboard (Esc, Tab) stays in the dialog
        cancelled = false
        try {
          const t0 = performance.now()
          const bytes = await makeBytes()
          if (closed) return // the dialog was closed meanwhile: the copy is dropped, not kept in memory
          if (!bytes) {
            info.textContent = T('ex_rec_cancelled')
            makeBtn.disabled = false
            makeBtn.focus()
            return
          }
          if (ctx.rev() !== startedRev) {
            // the recipe changed (an agent wrote the file) while the copy was being made: it belongs to the old recipe
            info.textContent = T('ex_stale')
            makeBtn.disabled = false
            makeBtn.focus()
            return
          }
          const verdict = sizeVerdict(bytes.length)
          if (verdict && verdict.save === false) {
            info.textContent = T('ex_toobig', { size: fmt(bytes.length / 1e6, 1) + ' ' + T('mb') })
            makeBtn.disabled = false
            makeBtn.focus()
            return
          }
          const cur = current()
          state.exported = { bytes, kind, format: kind === 'file' ? format : kind, mime: cur.mime, name: cur.name, rev: startedRev }
          log('export', { kind, format: state.exported.format, bytes: bytes.length, ms: +(performance.now() - t0).toFixed(1) })
          makeBtn.textContent = T('ex_save')
          makeBtn.disabled = false
          info.textContent = `${cur.name}: ${bytes.length < 1e6 ? fmt(bytes.length / 1000, 1) + ' ' + T('kb') : fmt(bytes.length / 1e6, 2) + ' ' + T('mb')}`
          makeBtn.focus()
        } catch (e) {
          info.textContent = T('ex_failed', { why: String((e && e.message) || e).slice(0, 120) })
          makeBtn.disabled = false
          makeBtn.focus()
        }
      })
      body.append(
        lead,
        kindSeg.el,
        fFmt,
        fSize,
        fBg,
        fSec,
        fFs,
        h('table', { class: 'kv' }, h('tbody', {}, h('tr', {}, h('td', { text: T('ex_name') }), nameCell), h('tr', {}, h('td', { text: T('ex_size') }), sizeCell), unitRows)),
        note,
        info,
        progress,
        h('div', { class: 'row end' }, h('button', { type: 'button', id: 'b-ex-close', text: T('close'), onclick: close }), stopBtn, makeBtn)
      )
      upd()
    }
  })
}
/** STEP comes from the precise kernel: build with it first when the shape on screen came from the mesh kernel. */
async function makeStep(ctx, info) {
  const { state } = ctx
  const c = ctx.clientFor('precise')
  ctx.setProgressHook((d) => (info.textContent = ctx.progressText(d)))
  try {
    if (state.build.engine !== 'precise') await c.request({ type: 'build', recipe: state.recipe })
    const r = await c.request({ type: 'step' })
    return r.bytes
  } finally {
    ctx.setProgressHook(null)
    state.progress = null
    ctx.keepPrecise(ctx.engineFor(state.recipe) === 'precise')
  }
}
async function saveCopy(ctx, info, btn) {
  const { state, T, fmt, log } = ctx
  const ex = state.exported
  if (!ex) return
  const restoreFocus = document.activeElement === btn
  if (restoreFocus) info.focus({ preventScroll: true })
  btn.disabled = true
  try {
    const data = ex.bytes.buffer.slice(ex.bytes.byteOffset, ex.bytes.byteOffset + ex.bytes.byteLength)
    const r = await orca.host.call('files.saveAs', { suggestedName: ex.name, mimeType: ex.mime, data })
    info.textContent = r && r.status === 'saved' ? T(ex.kind === 'file' ? 'ex_saved' : 'ex_saved_media', { size: fmt(ex.bytes.length / 1000, 1) + ' ' + T('kb') }) : T('ex_cancelled')
    log('saveAs', { format: ex.format, bytes: ex.bytes.length, status: r && r.status })
  } catch (e) {
    info.textContent = T('ex_failed', { why: String((e && e.message) || e).slice(0, 120) })
  } finally {
    btn.disabled = false
    if (restoreFocus && document.activeElement === info) btn.focus({ preventScroll: true })
  }
}

