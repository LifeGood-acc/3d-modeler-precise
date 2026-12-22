// Measuring with the viewers' tool (shared/measure-*.js): distance, angle, circle, edge, chain; the list in its own tab; markers can be dragged.
// This file is the glue: what a click on this model means, the bar with the kinds, the one-line result, the words. The tool itself is the viewers' code.
import { Line3 } from 'three'
import { createMeasure } from './shared/measure-three.js'
import { installMeasureInteraction } from './shared/measure-wire.js'
import { buildMeasureTab } from './shared/measure-ui.js'
import { h } from './ui.js'
import { measureT, MEASURE_MODES } from './src/measure-text.js'
import { confirmedHoleRims, pickHoleRim } from './src/hole-reference.js'

/**
 * ctx: { view, T (the page's text function), lang, stage (element), toast(text), confirm(opts) -> Promise<bool>, fmt(v, digits), currentBuild(), onChange() }
 * Returns { measure, isOn(), setOn(on), mode(), setMode(m), tab: { panel, render() }, escape() -> bool, sync(), dropIfChanged(sig), clearRecipeRim() }
 */
export function createMeasuring(ctx) {
  const { view, T, lang, stage } = ctx
  const host = view.host()
  const t = measureT(lang)
  let on = false
  let mode = 'distance'
  let tab = null
  let lastSig = null
  const kept = new Map() // the measurements of the arrangements that are not on show, by the signature of their shape
  let emptyAction
  let emptyHint
  let rimMode = false
  let hoverRim = null
  let visiblePick = null
  let pressedPick = null
  let circlePicks = []
  let rimProofs = new WeakMap()
  const targetsByPart = new Map()
  const segment = new Line3()
  const rimMarker = h('span', { id: 'measure-rim-target', hidden: true, 'aria-hidden': 'true' })
  stage.append(rimMarker)
  const recipeRim = h('div', { id: 'measure-recipe-rim' })
  const out = h('div', { id: 'measure-out', role: 'status' })
  out.hidden = true
  const barModes = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': T('meas_bar'), id: 'measure-modes' })
  const finishChain = h('button', { type: 'button', id: 'b-ms-finish', hidden: true, text: T('meas_finish_chain'), onclick: () => measure.finishChain(false) })
  const rimButton = h('button', { type: 'button', id: 'b-ms-rim', text: T('meas_pick_rim'), onclick: () => {
    rimMode = !rimMode
    circlePicks = []
    clearRimTarget()
    measure.cancelDraft()
  } })
  const rimHint = h('p', { class: 'lead', text: T('meas_pick_rim_hint') })
  const done = h('button', { type: 'button', id: 'b-ms-done', text: T('meas_done'), onclick: () => setOn(false) })
  const bar = document.getElementById('measure-bar')
  const accuracy = () => h('p', { class: 'lead', text: T('meas_approx') })
  bar.setAttribute('role', 'group')
  bar.setAttribute('aria-label', T('meas_group'))
  bar.append(barModes, finishChain, rimButton, done, out, rimHint, accuracy())
  for (const m of MEASURE_MODES) {
    const b = h('button', { type: 'button', role: 'radio', dataset: { v: m }, text: T('meas_mode_' + m), onclick: () => setMode(m) })
    barModes.append(b)
  }
  barModes.addEventListener('keydown', (e) => {
    const k = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!k) return
    e.preventDefault()
    const to = MEASURE_MODES[(MEASURE_MODES.indexOf(mode) + k + MEASURE_MODES.length) % MEASURE_MODES.length]
    setMode(to)
    barModes.querySelector(`[data-v="${to}"]`).focus()
  })

  function showText(lines, isHint = true) {
    out.hidden = false
    out.className = isHint && lines.length <= 2 ? 'hint' : ''
    out.replaceChildren(...lines.map((text) => h('div', { text })))
    if (!isHint) showRecipeRim()
  }
  function showRecipeRim() {
    recipeRim.remove()
    const picked = measure.store.get(measure.store.selected())
    const proof = rimProofs.get(picked)
    if (!proof || proof.build !== ctx.currentBuild() || picked.pts.some((p, i) => p !== proof.points[i])) return
    recipeRim.textContent = T('meas_recipe_rim', { d: ctx.fmt(proof.diameter, 2) })
    out.append(recipeRim)
  }
  function findRimTarget(hit) {
    const build = ctx.currentBuild()
    const partIndex = host.partOfHit(hit)
    if (!build || partIndex < 0) return null
    if (!targetsByPart.has(partIndex)) {
      const mesh = (build.partList ?? [build.part])[partIndex]
      targetsByPart.set(partIndex, confirmedHoleRims(build.holeReferences, build.partKeys[partIndex], mesh))
    }
    const local = host.modelRoot.worldToLocal(hit.point.clone())
    const pick = pickHoleRim(targetsByPart.get(partIndex), local.toArray())
    if (!pick) return null
    segment.start.fromArray(pick.segment.a)
    segment.end.fromArray(pick.segment.b)
    segment.closestPointToPoint(local, true, local)
    const point = host.modelRoot.localToWorld(local)
    const screen = view.project(...point.toArray())
    const from = view.project(...hit.point.toArray())
    if (Math.hypot(screen[0] - from[0], screen[1] - from[1]) > 6) return null
    const visible = host.pickAt(...screen)
    const depth = host.camera.position.distanceTo(point)
    if (visible && (visible.distance < depth - 1e-5 ||
      (visible.distance <= depth + 1e-5 && host.partOfHit(visible) !== partIndex))) return null
    return { build, point, screen, target: pick.target }
  }
  function showRimTarget(pick) {
    visiblePick = pick
    const rim = pick?.target.rim ?? null
    if (rim !== hoverRim) {
      view.setHoleGuide(rim, { depthTest: true })
      hoverRim = rim
    }
    rimMarker.hidden = !pick
    if (!pick) return
    const box = stage.getBoundingClientRect()
    rimMarker.style.left = `${pick.screen[0] - box.left}px`
    rimMarker.style.top = `${pick.screen[1] - box.top}px`
  }
  function clearRimTarget() {
    pressedPick = null
    showRimTarget(null)
  }
  function addPick(hit) {
    // Both pointer paths consume the same preview captured before the press.
    const preview = pressedPick
    clearRimTarget()
    if (!rimMode || mode !== 'circle' || measure.armed()) return measure.add(hit)
    const count = measure.draft()?.count ?? 0
    const selected = measure.store.selected()
    const current = preview && findRimTarget(hit)
    const pick = current && current.build === preview.build && current.target === preview.target &&
      current.point.distanceToSquared(preview.point) <= 1e-10 ? current : null
    circlePicks = circlePicks.slice(0, count)
    if (circlePicks.length === count) circlePicks.push(pick)
    measure.add(pick ? { ...hit, point: pick.point } : hit)
    const picked = measure.store.get(measure.store.selected())
    if (count !== 2 || picked?.kind !== 'circle' || picked.id === selected) return
    if (!pick || circlePicks.length !== 3 || circlePicks.some((p) => p?.build !== pick.build || p.target !== pick.target) || !measure.compute(picked).ok) return
    // A moved or replaced point loses its original hit provenance.
    rimProofs.set(picked, { build: pick.build, points: picked.pts.slice(), diameter: pick.target.diameter })
    showRecipeRim()
  }
  const measure = createMeasure({
    t,
    locale: lang,
    modelRoot: host.modelRoot,
    camera: host.camera,
    canvas: host.canvas,
    stage,
    onChange: () => {
      if (tab) tab.render()
      sync()
      ctx.onChange && ctx.onChange()
    },
    getDiag: host.diag,
    unitShort: () => 'mm',
    fmtLen: (v) => ctx.fmt(v, 2),
    showText,
    hide: () => (out.hidden = true),
    requestRender: host.requestRender,
    getMode: () => mode,
    isOn: () => on,
    partCentre: () => host.camera.position.clone(), // the "parts" way of measuring is not offered here
    partsDistance: () => Promise.resolve(null)
  })
  measure.store.on(clearRimTarget)
  host.controls.addEventListener('change', clearRimTarget)

  /** A chain with two or more points is kept when measuring ends or the kind changes; anything else unfinished is dropped. */
  function endDraft() {
    const d = measure.draft()
    if (d && d.kind === 'chain' && d.count >= 2) measure.finishChain(false)
    else measure.cancelDraft()
  }
  function sync() {
    bar.hidden = !on
    stage.classList.toggle('measuring', on)
    for (const b of barModes.children) {
      b.setAttribute('aria-checked', String(b.dataset.v === mode))
      b.tabIndex = b.dataset.v === mode ? 0 : -1
    }
    const d = measure.draft()
    finishChain.hidden = !(on && mode === 'chain' && d && d.kind === 'chain' && d.count >= 2)
    rimButton.hidden = mode !== 'circle'
    rimButton.setAttribute('aria-pressed', String(rimMode))
    rimHint.hidden = !rimMode
    const btn = document.getElementById('b-measure')
    if (btn) btn.setAttribute('aria-pressed', String(on))
    if (emptyAction) emptyAction.textContent = on ? T('meas_stop') : t('mp_start')
    if (emptyHint) emptyHint.textContent = on ? T('meas_empty_active') : t('mp_empty')
  }
  function setOn(next, restoreFocus = false) {
    if (next === on) return
    if (!next) endDraft()
    if (!next) resetRimSelection()
    if (!next && (restoreFocus || bar.contains(document.activeElement) || document.activeElement === emptyAction)) {
      document.getElementById('b-measure').focus({ preventScroll: true })
    }
    on = next
    sync()
    measure.cancelDraft()
    if (on) showText([t('ms_hint_' + mode)], true)
    else out.hidden = true
    host.requestRender()
    ctx.onChange && ctx.onChange()
  }
  function setMode(m) {
    if (!MEASURE_MODES.includes(m) || m === mode) return
    if (on) endDraft()
    resetRimSelection()
    mode = m
    if (on) {
      measure.cancelDraft()
      showText([t('ms_hint_' + mode)], true)
    }
    sync()
  }
  function resetRimSelection() {
    rimMode = false
    circlePicks = []
    clearRimTarget()
  }

  // a click (not a drag) on the model: a point of the measurement, or the choice of a part
  let down = null
  host.canvas.addEventListener('pointermove', (e) => {
    if (!on || !rimMode || e.buttons || !e.isPrimary || e.pointerType === 'touch' || measure.armed()) {
      clearRimTarget()
      return
    }
    const pick = findRimTarget(host.pickAt(e.clientX, e.clientY))
    if (pick && document.elementFromPoint(...pick.screen) === host.canvas) {
      showRimTarget({ ...pick, pointerId: e.pointerId, x: e.clientX, y: e.clientY })
    } else clearRimTarget()
  })
  for (const event of ['pointerleave', 'pointercancel', 'lostpointercapture', 'wheel']) {
    host.canvas.addEventListener(event, clearRimTarget)
  }
  const samePointerPosition = (pick, e) => pick && pick.pointerId === e.pointerId && pick.x === e.clientX && pick.y === e.clientY
  // Capture before the shared handler can take over a click on a measurement marker.
  host.canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 0 && !rimMarker.hidden && samePointerPosition(visiblePick, e)) pressedPick = visiblePick
    else clearRimTarget()
  }, true)
  host.canvas.addEventListener('pointerup', (e) => {
    if (!samePointerPosition(pressedPick, e)) clearRimTarget()
  }, true)
  host.canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, t: performance.now() }
  })
  host.canvas.addEventListener('pointerup', (e) => {
    if (!down) return
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y)
    const quick = performance.now() - down.t < 500
    down = null
    if (moved > 4 || !quick || e.button !== 0) return
    if (on) {
      const hit = host.pickAt(e.clientX, e.clientY)
      if (hit) addPick(hit)
    } else if (ctx.onClickPart) ctx.onClickPart(e.clientX, e.clientY)
  })
  installMeasureInteraction({
    canvas: host.canvas,
    camera: host.camera,
    controls: host.controls,
    measure: { ...measure, add: addPick },
    canEdit: () => on || (tab && tab.active()),
    isMeasuring: () => on,
    pickAt: host.pickAt
  })
  // Both click handlers run synchronously before this. A rejected release still ends the press.
  host.canvas.addEventListener('pointerup', clearRimTarget)

  // the tab: the viewers' list, built once and put into the pane when the tab is chosen
  const panel = h('div', { id: 'measure-panel' })
  let activeTab = false
  const copyText = (text) => {
    try {
      navigator.clipboard.writeText(text).catch(() => {})
      return true
    } catch {
      return false
    }
  }
  const built = buildMeasureTab({
    t, panel, measure, locale: lang, copy: copyText, flash: (text) => ctx.toast(text),
    startMeasuring: (forPointEdit) => setOn(forPointEdit === true || !on),
    confirm: ctx.confirm
  })
  emptyAction = panel.querySelector('#b-ms-start')
  emptyHint = panel.querySelector('#measure-empty p')
  tab = {
    panel,
    render: () => built.render(),
    active: () => activeTab,
    show(pane, shown) {
      activeTab = shown
      if (shown) {
        pane.replaceChildren(accuracy(), panel)
        built.render()
      }
    }
  }
  sync()
  return {
    measure,
    isOn: () => on,
    setOn,
    mode: () => mode,
    setMode,
    tab,
    sync,
    clearRecipeRim() {
      recipeRim.remove()
      rimProofs = new WeakMap()
      circlePicks = []
      targetsByPart.clear()
      clearRimTarget()
    },
    /** Esc: leave the unfinished measurement, else leave measuring. True when something was done. */
    escape() {
      clearRimTarget()
      if (measure.armed && measure.armed()) {
        measure.disarm()
        return true
      }
      if (measure.draft()) {
        measure.cancelDraft()
        showText([t('ms_hint_' + mode)], true)
        return true
      }
      if (on) {
        setOn(false, true)
        return true
      }
      return false
    },
    /** The geometry changed (a new build): measurements of the old shape are dropped with a notice; the same shape keeps them. */
    dropIfChanged(sig, other = () => null) {
      if (lastSig !== sig && kept.has(sig)) return this.showLayout(sig) // the assembly has gone from the recipe: back to the print layout and its measurements
      if (kept.size) {
        const stays = other() // the signature of the build's other arrangement: only what belongs to it is still right
        for (const k of [...kept.keys()]) if (k !== stays) kept.delete(k)
      }
      if (measure.draft() && lastSig !== null && lastSig !== sig) measure.cancelDraft()
      if (measure.store.count() && lastSig !== null && lastSig !== sig) {
        measure.clearAll()
        ctx.toast(t('mp_dropped'))
      }
      lastSig = sig
    },
    /** The same build in another arrangement (print layout or assembly): each keeps its own measurements, found again by its shape; an unfinished one is given up. */
    showLayout(sig) {
      if (lastSig === sig) return
      circlePicks = []
      if (measure.draft()) measure.cancelDraft()
      if (lastSig !== null) kept.set(lastSig, measure.store.list())
      measure.store.clear()
      for (const m of kept.get(sig) || []) {
        const again = measure.store.add(m)
        const proof = rimProofs.get(m)
        if (proof && m.pts.every((p, i) => p === proof.points[i])) rimProofs.set(again, { ...proof, points: again.pts.slice() }) // the store copies the points
        measure.store.update(again.id, { id: m.id, no: m.no, visible: m.visible }) // the number it had: the list and a text already copied stay right
      }
      measure.store.select(measure.store.list().at(-1)?.id)
      kept.delete(sig)
      lastSig = sig
    },
    /** The recipe was closed: nothing of it comes back. */
    forget() {
      kept.clear()
      lastSig = null
    }
  }
}
