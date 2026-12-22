// The assembly in the page: the switch between the print layout and the parts put together, the slider that pulls them apart, the fit check in its worker
// and its list in the Check tab. The page (app.js) asks for the shape to draw and is told when it changed; nothing here changes the recipe.
import { h } from './ui.js'
import { createWorkerClient } from './src/worker-client.js'
import { assembledParts, assemblyShape, misfitsOf, numbersOf, pairWords, partsList, partsOf, sizeOf, spotOf } from './src/assembly-view.js'

const MAX_ROWS = 60
/** A name in a table that is pasted into a spreadsheet: on one line, and never read as a formula. */
const cell = (text) => String(text).replace(/[\t\r\n]+/g, ' ').replace(/^(?=[=+\-@])/, "'")
const LIVE_TRIANGLES = 300_000 // above this the parts move when the slider is let go, not while it is dragged (each step builds the mesh again)

/**
 * ctx: { T, fmt, explain(error), log(tag, data), onShape(options) (draw the shape again), onChange() (chips and the Check tab), showSpot(spot), toast(text), copy(text), noView (no WebGL: only the check and its list) }
 */
export function createAssembly(ctx) {
  const { T, fmt } = ctx
  let assembly = null // plan.assembly of the build on show
  let build = null
  let on = false
  let amount = 0
  let phase = '' // '' (waiting for a build) | running | done | cancelled | failed
  let result = null
  let failure = null
  let progress = null
  let worker = null
  let timer = 0
  let frame = 0
  let shown = null // the last shape: boxes and counts belong to it

  const bar = document.getElementById('layout-bar')
  const choice = (value, id) => h('button', { type: 'button', id, title: T(`layout_${value}_tip`), text: T('layout_' + value), onclick: () => setOn(value === 'assembly') })
  const buttons = { print: choice('print', 'b-layout-print'), assembly: choice('assembly', 'b-layout-assembly') }
  const slider = h('input', { type: 'range', id: 'layout-explode', min: '0', max: '100', value: '0', title: T('layout_explode_tip'), 'aria-label': T('layout_explode') })
  const pull = () => setAmount(Number(slider.value) / 100)
  slider.addEventListener('input', () => (shown && shown.part.indices.length / 3 > LIVE_TRIANGLES ? null : pull()))
  slider.addEventListener('change', pull)
  const sliderBox = h('label', { id: 'layout-explode-box' }, h('span', { text: T('layout_explode') }), slider)
  bar.setAttribute('aria-label', T('layout_label'))
  bar.append(buttons.print, buttons.assembly, sliderBox)

  function syncBar() {
    bar.hidden = !assembly || ctx.noView
    for (const [value, b] of Object.entries(buttons)) b.setAttribute('aria-pressed', String(on === (value === 'assembly')))
    sliderBox.hidden = !on || !assembly || assembly.instances.length < 2
    slider.value = String(Math.round(amount * 100))
  }
  const active = () => on && !!assembly && !!build

  function setOn(next, { redraw = true } = {}) {
    if (next && (!assembly || ctx.noView)) return
    if (next === on) return
    on = next
    if (!on) amount = 0
    syncBar()
    if (redraw) ctx.onShape({ frame: true })
    ctx.onChange()
  }
  function setAmount(next) {
    if (next === amount || !active()) return
    amount = next
    slider.value = String(Math.round(amount * 100))
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => active() && ctx.onShape({}))
  }

  function stop() {
    clearTimeout(timer)
    worker?.close()
    worker = null
    progress = null
  }
  async function start() {
    stop()
    if (!assembly || !build) return
    const mine = createWorkerClient({
      spawn: () => new Worker('./worker-assembly.js', { type: 'module' }),
      onProgress: ({ done, total }) => {
        if (worker !== mine) return
        progress = { done, total }
        const el = document.getElementById('c-fit-progress')
        if (el) Object.assign(el, { max: total, value: done })
      }
    })
    worker = mine
    phase = 'running'
    result = failure = null
    ctx.onChange()
    try {
      const parts = partsOf(build).map(({ name, positions, indices }) => ({ name, positions, indices }))
      const answer = await mine.request({ type: 'fit', assembly, parts, precise: build.engine === 'precise' })
      if (worker !== mine) return
      result = answer.result
      phase = 'done'
      ctx.log('fit', { ok: result.ok, pairs: result.pairs.length, misfits: result.pairs.filter((p) => !p.ok).length, not_near: result.not_near })
    } catch (error) {
      if (worker !== mine) return
      failure = error
      phase = 'failed'
      ctx.toast(T('fit_failed', { why: ctx.explain(error) })) // the list is drawn again each time: the toast is what is read out
    }
    stop()
    if (active() && result && !result.ok) ctx.onShape({}) // the parts that do not fit are coloured
    const hadFocus = document.activeElement?.id === 'c-fit-action'
    ctx.onChange()
    if (hadFocus && !document.getElementById('c-fit-action')) document.getElementById('c-fit-status')?.focus() // the Cancel button is gone: the keyboard goes on from the result
  }
  function action() {
    if (phase !== 'running') return void start()
    stop()
    phase = 'cancelled'
    ctx.toast(T('fit_cancelled'))
    ctx.onChange()
  }

  function show(pair) {
    if (!shown) shown = assemblyShape(assembly, partsOf(build))
    amount = 0
    if (on) ctx.onShape({})
    else setOn(true)
    syncBar()
    ctx.showSpot(spotOf(pair, assembly.instances, shown.boxes))
  }

  return {
    get on() {
      return active()
    },
    get exploded() {
      return active() && amount > 0
    },
    /** For the tests: what is known now. */
    info: () => ({ on: active(), amount, phase, result, progress, instances: assembly ? assembly.instances.map((x) => x.id) : [] }),
    setOn,
    setAmount,
    action,
    /** The size of what is put together (not pulled apart), or null while the print layout is on show. */
    size() {
      if (!active() || !shown) return null
      return sizeOf(shown.boxes)
    },
    /** A new build is on show; `next` is its plan.assembly (or null). The check starts a moment later, so that quick changes do not start it each time. */
    onBuild(nextBuild, next) {
      stop()
      build = nextBuild
      assembly = next
      shown = result = failure = null
      phase = assembly ? 'running' : ''
      if (!assembly) {
        on = false
        amount = 0
      }
      syncBar()
      if (assembly) timer = setTimeout(start, 200)
    },
    /** The recipe changed: the running check is of no use. */
    invalidate() {
      stop()
      phase = ''
      result = failure = null
    },
    clear() {
      stop()
      build = assembly = shown = result = failure = null
      on = false
      amount = 0
      phase = ''
      syncBar()
    },
    /** The shape of the assembly { part, counts, mask, boxes, rest }, or null while the print layout is on show. */
    shape() {
      if (!active()) return null
      shown = assemblyShape(assembly, partsOf(build), { amount, misfits: result ? misfitsOf(assembly.instances, result.pairs) : undefined })
      return shown
    },
    /** What the Export dialog needs to save the assembly { parts, part, size }, whatever is on show; null without an assembly. */
    exported: () => (assembly && build ? assembledParts(assembly, partsOf(build)) : null),
    /** The vertices of the parts put together, whatever is on show; null without an assembly. */
    positions: () => (assembly && build ? assemblyShape(assembly, partsOf(build)).part.positions : null),
    /** The part of an instance, the first instance of a part, the name to say; -1 and '' when there is none. */
    partAt: (i) => (assembly && assembly.instances[i] ? assembly.instances[i].part : -1),
    firstOf: (part) => (assembly ? assembly.instances.findIndex((x) => x.part === part) : -1),
    idAt: (i) => (assembly && assembly.instances[i] ? assembly.instances[i].id : ''),
    indexOf: (id) => (assembly ? assembly.instances.findIndex((x) => x.id === id) : -1),
    /** The chip over the view: { text, cls } or null. */
    chip() {
      if (!assembly || !result) return null
      const bad = result.pairs.filter((p) => !p.ok).length
      return bad ? { text: T('chip_fit_bad', { n: bad }), cls: 'bad' } : { text: T('chip_fit_ok'), cls: 'ok' }
    },
    /** The parts list of the Check tab: how often each part has to be printed; `density` in g/cm³. */
    listBlock(density) {
      if (!assembly || !build) return null
      const { rows, pieces, weight_g } = partsList(assembly, numbersOf(build), density)
      const size = (r) => r.size_mm.map((v) => fmt(v, 1)).join(' × ')
      const text = [[T('pl_count'), T('pl_part'), T('pl_size'), T('pl_weight')], ...rows.map((r) => [r.count, cell(r.name), size(r), fmt(r.weight_g, 1)])].map((line) => line.join('\t')).join('\n') + '\n'
      return h('div', { role: 'group', 'aria-label': T('pl_title'), id: 'parts-list' },
        h('b', { text: T('pl_title') }),
        h('table', { class: 'kv' }, h('tbody', {}, rows.map((r) => h('tr', { class: r.count ? '' : 'unused' }, h('td', { text: `${r.count} × ${r.name}` }), h('td', { text: `${size(r)} mm · ${fmt(r.weight_g, 1)} g` }))))),
        h('p', { class: 'lead', text: T('pl_sum', { n: pieces, g: fmt(weight_g, 1) }) }),
        h('button', { type: 'button', id: 'b-pl-copy', text: T('pl_copy'), onclick: () => ctx.copy(text) })
      )
    },
    /** The block of the Check tab, or null for a recipe without an assembly. */
    block() {
      if (!assembly) return null
      const pairs = result ? [...result.pairs].sort((a, b) => Number(a.ok) - Number(b.ok)) : []
      const bad = pairs.filter((p) => !p.ok).length
      const status = phase === 'done' ? (bad ? T('fit_bad', { n: bad }) : T('fit_ok')) : phase === 'failed' ? T('fit_failed', { why: ctx.explain(failure) }) : T({ cancelled: 'fit_cancelled', running: 'fit_running' }[phase] || 'fit_waiting')
      const row = (p, i) => {
        const { found, wanted } = pairWords(p, fmt)
        return h('button', { type: 'button', class: 'part-row fit-row' + (p.ok ? '' : ' misfit'), id: 'fit-row-' + i, dataset: { fit: p.a + '/' + p.b }, title: T('fit_show_tip'), disabled: ctx.noView, onclick: () => show(p) },
          h('span', { text: (p.ok ? '✓ ' : '✗ ') + T(...found) }), h('small', { text: T(...wanted) }))
      }
      return h('div', { role: 'group', 'aria-label': T('fit_title'), id: 'fit-block' },
        h('b', { text: T('fit_title') }),
        h('div', { class: 'row' },
          h('span', { id: 'c-fit-status', tabindex: '-1', class: phase === 'done' ? (bad ? 'badc' : 'good') : '', text: status }),
          phase === 'running' && progress ? h('progress', { id: 'c-fit-progress', 'aria-label': T('fit_running'), max: progress.total, value: progress.done }) : phase === 'running' ? h('progress', { id: 'c-fit-progress', 'aria-label': T('fit_running') }) : null,
          phase === 'running' || phase === 'cancelled' || phase === 'failed' ? h('button', { type: 'button', id: 'c-fit-action', text: T(phase === 'running' ? 'fit_cancel' : 'fit_start'), onclick: action }) : null
        ),
        ...pairs.slice(0, MAX_ROWS).map(row),
        pairs.length > MAX_ROWS ? h('p', { class: 'lead', text: T('fit_more', { n: pairs.length - MAX_ROWS }) }) : null,
        result && result.not_near ? h('p', { class: 'lead', text: T('fit_far', { n: result.not_near }) }) : null,
        result ? h('p', { class: 'lead', text: T('fit_note') }) : null
      )
    }
  }
}
