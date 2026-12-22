// 3D Modeler page: the editor for .3dparam recipes (Orca custom editor) and the same page as a panel without a file.
// Flow: recipe text -> check (recipe.js) -> worker (manifold-3d) -> mesh + numbers -> preview, Check tab, export.
// The recipe OBJECT is the state; each edit makes a new recipe (params.js), which becomes one undo step and one change of the file.
import { runSelfcheck, shouldSelfcheck, spawnWorker } from './src/engines.js'
import { edition } from './src/edition.js'
import { holdLoad } from './src/hold-load.js'
import { t as tt, explain, pickLang } from './src/strings.js'
import { parseRecipe, planRecipe, RecipeError, labelOf, isNotice } from './src/recipe.js'
import { resolveParamsSafe, rawValue } from './src/expr.js'
import { setParam, addParam, freeName, namesUsedBy, parseInput, stringifyRecipe } from './src/params.js'
import { createHistory } from './src/history.js'
import { openRecipeDocument } from './src/doc-sync.js'
import { renderFeatures as renderFeaturesTab } from './features-ui.js'
import { locateError } from './src/locate.js'
import { diffRecipes, describeItems } from './src/diff.js'
import { overhangs } from './src/overhang.js'
import { prefsFromStore } from './src/prefs.js'
import { lookFromPrefs, lookToPrefs, surfaceKeys, nextLook, lookMenuItems, LOOK_DEFAULTS } from './src/look.js'
import { plainKey, commandKey, VIEW_OF } from './src/keys.js'
import { TEMPLATES } from './src/templates.js'
import { createWorkerClient } from './src/worker-client.js'
import { calcStatus } from './src/calc-status.js'
import { exportName } from './src/exports.js'
import { openExportDialog as openExport } from './export-dialog.js'
import { holeGuide } from './src/hole-reference.js'
import { renderCheck as renderCheckTab } from './check-ui.js'
import { openKeysDialog as openKeys, openAboutDialog as openAbout } from './info-dialogs.js'
import { askConfirm } from './shared/confirm-dialog.js'
import { createView, VIEW_NAMES } from './view.js'
import { VIEW_METHODS } from './src/view-methods.js'
import { createMeasuring } from './measuring.js'
import { createAssembly } from './assembly-ui.js'
import { meshSignature } from './src/mesh-sig.js'
import { h, fill, openMenu, closeMenu, openDialog, toast as showToast, menuOpen, dialogIsOpen } from './ui.js'
import { icon } from './shared/icons.js'
import { card as makeCard } from './shared/cards.js'
import { layoutFor, cardFor } from './shared/shell.js'
import { PLUGIN_VERSION } from './version.js'

const $ = (id) => document.getElementById(id)
const lang = pickLang(orca.locale || navigator.language)
const T = (k, a) => tt(lang, k, a)
document.documentElement.lang = lang
const nf = (digits) => new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-US', { maximumFractionDigits: digits })
const fmt = (v, d = 2) => (Number.isFinite(v) ? nf(d).format(v) : '–')
const PLUGIN = '3d-modeler'
const log = (tag, obj) => console.warn(`${PLUGIN}-${tag} ${JSON.stringify(obj)}`) // lines `orca plugin logs` can read

const isEditor = typeof orca.document === 'object' && orca.document && typeof orca.document.session === 'function'
const SELF_KEY = `${PLUGIN}.selfcheck` // a diagnosis aid for the author: runs the kernel self-check in the real Orca frame
let selfcheckDone = false
const PANEL_KEY = `${PLUGIN}.panel-recipe`
const PREF_KEY = `${PLUGIN}.prefs`
const store = {
  get(k) {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set(k, v) {
    try {
      v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)
    } catch {
      // storage can be unavailable; the page works without it
    }
  }
}
const prefs = prefsFromStore(store.get(PREF_KEY))
const savePrefs = () => store.set(PREF_KEY, JSON.stringify(prefs))

// ---------- state ----------
const state = {
  recipe: null, // the last valid recipe object
  text: '', // the recipe text as it is now (valid or not)
  parseError: null, // { code, args, message } when `text` is not a valid recipe
  fileName: '',
  baseText: '', // for "Reset"
  tab: prefs.tab || 'params',
  holeSeries: 'medium', // series of the clearance-hole picker in the Features form (not saved in the recipe)
  look: lookFromPrefs(prefs), // { mesh, edges, grid, overhang, meshOver } of the preview, kept in the preferences
  singleKeys: prefs.singleKeys !== false, // single-character shortcuts (WCAG 2.1.4: can be turned off in the shortcuts dialog)
  get showOverhang() {
    return this.look.overhang // the Appearance menu colours the overhangs in the view
  },
  overhang: null, // { mask, count, area_mm2, fraction } of the shape shown
  build: null, // last successful build answer
  buildError: null, // error of the newest build (the shape shown is then the previous one)
  busy: false,
  calcStart: null, // performance.now() when the running calculation was asked for
  calcEngine: 'mesh', // which worker it runs in (the Cancel button ends that one)
  cancelled: false, // the person ended the last calculation; the model on screen is the one before
  kernelReady: { mesh: false, precise: false },
  progress: null, // loading news of the precise kernel: { phase, loaded, total }
  thin: null,
  wall: null,
  selected: -1,
  selectedName: '', // its name (a rebuild looks the part up again by name)
  selectedPart: -1, // the part chosen in the view or in the Check tab (several parts only)
  selectedAt: -1, // what the view marks: the same index in the print layout, an instance in the assembly
  exported: null,
}
let rev = 0 // rises with every change of the recipe
let onExportInvalidated = null
const history = createHistory()
let doc = null // the Orca document session (editor), null in the panel
let flash = '' // a notice shown in the banner (outside change)
let flashTimer = 0

// ---------- strings ----------
function applyStrings() {
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = T(el.dataset.i18n)
  for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = T(el.dataset.i18nTitle)
  for (const el of document.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', T(el.dataset.i18nAria))
  $('calc-cancel').onclick = cancelCalc
  $('b-undo').setAttribute('aria-label', T('undo'))
  $('b-redo').setAttribute('aria-label', T('redo'))
  $('b-export').title = T('export_tip')
}
applyStrings()
// the symbols of the bar (shared/icons.js): in front of the word; a button whose word has gone keeps its name through the aria-label
for (const [id, name] of Object.entries({ 'b-new': 'plus', 'b-undo': 'undo', 'b-redo': 'redo', 'b-view': 'eye', 'b-surface': 'iso', 'b-look': 'look', 'b-measure': 'measure', 'b-export': 'export', 'b-more': 'more', 'b-panel': 'side' })) document.getElementById(id).prepend(icon(name))
document.getElementById('b-surface').append(icon('invert', 'swap'))
syncSurfaceButton()

// ---------- worker and view ----------
const engines = { mesh: null, precise: null }
let preciseTimer = 0
/** The worker of an engine, made on first use (the precise one is 7 MB of WebAssembly and starts only when a recipe or a STEP copy needs it). */
function clientFor(engine) {
  if (!engines[engine]) {
    engines[engine] = createWorkerClient({
      spawn: () => spawnWorker(engine),
      onRespawn: () => (state.kernelReady[engine] = false),
      onProgress: (d) => {
        state.progress = { ...d, engine }
        if (d.phase !== 'download' || d.loaded === d.total) log('kernel-' + engine, { phase: d.phase, loaded: d.loaded, total: d.total, at: Math.round(performance.now()) })
        renderChips()
        renderCalc()
      }
    })
  }
  return engines[engine]
}
const engineFor = (recipe) => {
  try {
    return planRecipe(recipe).engine
  } catch {
    return 'mesh' // a recipe with a mistake is explained by either worker; the quick one answers
  }
}
/** The precise worker holds about 100 MB: end it two minutes after the last time something needed it. */
function keepPrecise(needed) {
  clearTimeout(preciseTimer)
  if (!needed && engines.precise)
    preciseTimer = setTimeout(() => {
      if (state.recipe && engineFor(state.recipe) === 'precise') return // the recipe on screen still needs it
      engines.precise && engines.precise.close()
      engines.precise = null
      state.kernelReady.precise = false
    }, 120000)
}
/** The line with the seconds and the Cancel button: only for a calculation that runs long (the news of the worker, never a guess). */
function renderCalc() {
  const c = calcStatus({ busy: state.busy, startedAt: state.calcStart, now: performance.now(), progress: state.progress })
  $('calc').hidden = !c
  if (c) {
    const text = T(c.key, c.args)
    const el = $('calc-text')
    if (el.textContent !== text) el.textContent = text // only a changed text: a status region that is rewritten twice a second is read out again and again
  }
}
/** End the running calculation. Only the build is ended (a STEP copy or a wall scan is waited for). */
function cancelCalc() {
  const client = engines[state.calcEngine]
  if (client) client.cancel()
}
setInterval(renderCalc, 500)
const progressText = (d) => (d.phase === 'start' ? T('progress_start') : T('progress_load', { loaded: fmt(d.loaded / 1e6, 1), total: d.total ? fmt(d.total / 1e6, 1) : '?' }))
let view
try {
  view = createView($('gl'), $('labels'), { format: (v) => fmt(v, 2) })
  view.setLook({ mesh: state.look.mesh, edges: state.look.edges, grid: state.look.grid, meshOver: state.look.meshOver })
} catch (e) {
  // no WebGL: the numbers, the check and the export still work; say so instead of a blank page
  log('webgl-error', { message: String((e && e.message) || e).slice(0, 160) })
  const none = () => {}
  view = { ...Object.fromEntries(VIEW_METHODS.map((k) => [k, none])), info: () => ({}) } // no WebGL: numbers, check and export still work
  state.noWebgl = true
}
view.setDims(state.look.dims)
// the assembly: the switch between print layout and assembly, the fit check (assembly-ui.js)
const asm = createAssembly({
  T,
  fmt,
  log: (tag, data) => log(tag, data),
  explain: (e) => linePrefix(e) + explain(lang, e),
  onShape: (options) => showShape(options),
  onChange: () => {
    renderChips()
    render('check')
    updateHoleGuide()
  },
  showSpot: (spot) => view.showSpot(spot),
  toast: (text) => toast(text),
  copy: async (text) => {
    try {
      await navigator.clipboard.writeText(text)
      toast(T('pl_copied'))
    } catch {
      toast(T('pl_copy_failed'))
    }
  },
  noView: !!state.noWebgl
})
let measuring = null // the viewers' measuring tool on this view (needs WebGL)
if (!state.noWebgl) {
  measuring = createMeasuring({
    view,
    T,
    lang,
    stage: $('stage'),
    toast: (text) => toast(text),
    confirm: (o) => askConfirm({ ...o, danger: false }),
    fmt,
    currentBuild: () => canExport() && !asm.on ? state.build : null, // the rims of the recipe are places of the print layout
    onChange: () => {
      updateHoleGuide()
      renderChips()
      if (cardMode) renderPane(false, 'measure') // the Measure card comes with the mode and goes when the list is empty
    },
    onClickPart: (x, y) => {
      const at = view.partAt(x, y)
      selectPart(asm.on ? asm.partAt(at) : at, { toggle: true, at })
    }
  })
  view.setOverlay(measuring.measure)
} else $('b-measure').disabled = true

// ---------- the recipe ----------
const readOnly = () => !!(doc && doc.readOnly) // a document Orca will not let us change (a diff view, a locked file)
const unit = (entry) => (entry && typeof entry === 'object' && typeof entry.unit === 'string' ? entry.unit : 'mm')

/** Take new recipe text. Returns true when it was a valid recipe (and became the state). */
function setText(text, { group = null, source = 'edit', record = true } = {}) {
  if (source === 'edit' && readOnly()) return false
  if (source === 'edit' && text === state.text && !state.parseError) return true
  invalidateOperations()
  state.text = text
  let recipe = null
  try {
    recipe = parseRecipe(text)
    state.parseError = null
  } catch (e) {
    state.parseError = e instanceof RecipeError ? { code: e.code, args: e.args, message: e.message } : { code: 'json', args: { why: String(e && e.message) }, message: String(e && e.message) }
  }
  if (!recipe) {
    releaseLoad() // nothing will be built: the panel is as drawn as it gets
    render()
    return false
  }
  state.recipe = recipe
  if (record) history.push(text, group)
  if (source === 'edit' && doc) doc.change(text)
  if (!doc && source !== 'load') store.set(PANEL_KEY, text)
  scheduleBuild()
  render()
  return true
}
let overwriteAsk = false
const commitRecipe = (recipe, group) => {
  if (overwriteAsk) return false // the question is already on screen (input and change both ask)
  if (state.parseError && state.text.trim() !== '') {
    // the text in the Recipe tab is not valid; a change made elsewhere would overwrite it without a trace
    const invalid = state.text
    overwriteAsk = true
    askConfirm({ title: T('overwrite_title'), text: T('overwrite_text'), confirmLabel: T('overwrite_ok'), cancelLabel: T('cancel'), danger: false }).then((ok) => {
      overwriteAsk = false
      if (!ok) return render()
      history.push(invalid) // the invalid text becomes a step ⌘Z can come back to
      setText(stringifyRecipe(recipe), { group })
    })
    return false
  }
  return setText(stringifyRecipe(recipe), { group })
}

// ---------- building ----------
let buildTimer = 0
function scheduleBuild() {
  clearTimeout(buildTimer)
  buildTimer = setTimeout(runBuild, 45)
}
async function runBuild() {
  const my = rev
  const recipe = state.recipe
  if (!recipe) return
  state.busy = true
  state.cancelled = false
  state.calcStart = performance.now()
  const engine = engineFor(recipe)
  state.calcEngine = engine
  if (state.progress && state.progress.phase === 'build') state.progress = null // the news of an older calculation
  renderChips()
  try {
    const t0 = performance.now()
    const r = await clientFor(engine).request({ type: 'build', recipe })
    if (my !== rev) return // a newer input is already waiting; its answer replaces this one
    releaseLoad()
    state.kernelReady[engine] = true
    state.fatal = null
    state.progress = null
    keepPrecise(engine === 'precise')
    measuring?.clearRecipeRim()
    state.build = { ...r, roundTripMs: performance.now() - t0, rev: my }
    state.buildError = null
    state.busy = false
    renderCalc()
    view.setStale(false)
    state.overhang = overhangs(r.part.positions, r.part.indices, { angle: (recipe.print && recipe.print.overhang) || 45 })
    const marked = asm.idAt(state.selectedAt) // the instance, by its id: the build may have others
    asm.onBuild(state.build, planRecipe(recipe).assembly)
    {
      // the chosen part is kept by its NAME: after a rebuild the same index could be another part
      const names = r.analysis.perPart ? r.analysis.perPart.map((p) => p.name) : []
      const k = state.selectedName ? names.indexOf(state.selectedName) : -1
      if (state.selectedPart >= 0 && k < 0) toast(T('part_unselected'))
      state.selectedPart = k
      if (k < 0) state.selectedName = ''
      const again = asm.on && asm.indexOf(marked)
      state.selectedAt = !asm.on ? k : k >= 0 && asm.partAt(again) === k ? again : asm.firstOf(k)
    }
    showShape({ rebuilt: true, frame: shownAssembly !== asm.on }) // an assembly that is gone from the recipe: back to the print layout
    log('build', { engine: r.engine, tri: r.analysis.triangles, volume: +r.analysis.volume_mm3.toFixed(3), ms: +(performance.now() - t0).toFixed(1), buildMs: +r.buildMs.toFixed(1), analyzeMs: +r.analyzeMs.toFixed(1), live: r.liveObjects })
    render()
    scheduleThin(my)
    if (shouldSelfcheck({ isEditor, engine, done: selfcheckDone, key: store.get(SELF_KEY) })) {
      selfcheckDone = true
      // the self-check builds its own shapes in the same worker: afterwards the model on screen is built again, so the wall scan and a STEP copy are of that model
      runSelfcheck(clientFor('precise'), log).then(
        (r) => (r.cases.every((c) => c.ok) && r.step.ok && store.set(SELF_KEY, null), scheduleBuild()), // a red run keeps the key: it is tried again
        (e) => (log('selfcheck-error', { message: String((e && e.message) || e) }), scheduleBuild()) // the key stays: the next load tries again
      )
    }
  } catch (e) {
    if (e && e.superseded) return
    if (my !== rev) return
    releaseLoad()
    state.busy = false
    state.progress = null
    renderCalc()
    if (e && e.cancelled) {
      // ended by the person: no mistake of the recipe; the model on screen stays (marked stale) until the next change
      state.cancelled = true
      state.buildError = null
      view.setStale(true)
      render()
      return
    }
    state.buildError = { code: e.code || 'internal', args: e.args || {}, message: e.message, step: e.step ?? -1, path: e.path || '' }
    if (e.fatal) log('worker-error', { message: e.message })
    view.setStale(true)
    render()
  }
}
let thinTimer = 0
let wallWorker = null
function invalidateOperations() {
  rev++
  asm.invalidate()
  measuring?.clearRecipeRim()
  clearTimeout(buildTimer)
  state.busy = false
  state.progress = null
  clearTimeout(thinTimer)
  wallWorker?.close()
  wallWorker = null
  state.wall = null
  state.exported = null
  onExportInvalidated?.()
}

function scheduleThin(my) {
  if (state.wall?.rev === my) return
  state.wall = { rev: my, phase: 'running' }
  renderWall()
  thinTimer = setTimeout(startWall, 250)
}

async function startWall() {
  if (!state.build || state.build.rev !== rev || wallWorker) return
  clearTimeout(thinTimer)
  const my = rev
  const c = createWorkerClient({
    spawn: () => new Worker('./worker-wall.js', { type: 'module' }),
    onProgress: ({ done, total }) => {
      if (wallWorker !== c || my !== rev) return
      Object.assign(state.wall, { done, total })
      const progress = $('c-wall-progress')
      if (progress) {
        progress.max = total
        progress.value = done
      }
    }
  })
  wallWorker = c
  state.wall = { rev: my, phase: 'running' }
  renderWall()
  try {
    const minWall = state.recipe.print?.minWall ?? 1.2
    const { positions, indices } = state.build.part
    const { scan } = await c.request({ type: 'thin', part: { positions, indices }, minWall })
    if (wallWorker !== c || my !== rev) return
    state.thin = scan
    state.thinRev = my
    state.wall = { rev: my, phase: 'done' }
  } catch {
    if (wallWorker !== c || my !== rev) return
    state.wall = { rev: my, phase: 'failed' }
  } finally {
    c.close()
    if (wallWorker === c) {
      wallWorker = null
      renderWall()
    }
  }
}

function wallAction() {
  if (state.wall?.phase !== 'running') return void startWall()
  clearTimeout(thinTimer)
  wallWorker?.close()
  wallWorker = null
  state.wall = { rev, phase: 'cancelled' }
  renderWall()
}

function renderWall() {
  render('check')
}

// ---------- rendering ----------
function render(only) {
  const r = state.recipe
  $('fname').textContent = state.fileName || ''
  document.body.classList.toggle('has-model', !!r || state.text.trim() !== '') // the columns of the three-column layout come with a recipe (or a draft that has to be repaired)
  $('b-undo').disabled = readOnly() || !history.canUndo
  $('b-redo').disabled = readOnly() || !history.canRedo
  $('b-new').disabled = readOnly()
  $('b-export').disabled = !canExport()
  renderChips()
  renderStatus() // also without a recipe: the version stands in the empty view too
  renderBanner()
  if (only === 'check' && !cardMode && state.tab !== 'check') return
  renderPane(false, only === 'check' ? 'check' : null)
}

// The chip of a build error: a kernel that could not be loaded or started is not an error in the recipe.
function errorChip(e) {
  return e && (e.code === 'kernelbroken' || e.code === 'kernelstart') ? 'chip_kernel' : 'chip_error'
}

function renderChips() {
  const c = $('chips')
  c.textContent = ''
  const add = (text, cls = '', title = '') => c.append(h('span', { class: `chip ${cls}`, text, title }))
  if (!state.recipe) return
  if (state.buildError) isNotice(state.buildError) ? add(T('chip_noprecise'), 'warn', T('chip_noprecise_tip')) : add(T(errorChip(state.buildError)), 'bad')
  else if (state.cancelled) add(T('chip_cancelled'), 'warn')
  else if (state.progress && state.progress.phase !== 'build' && (state.busy || !state.build)) add(progressText(state.progress), 'warn')
  else if (!state.build) add(state.kernelReady.mesh ? T('chip_busy') : T('chip_loading'))
  if (state.build && !state.buildError) {
    const a = state.build.analysis
    add('● ' + (a.watertight ? T('chip_watertight') : T('c_no')), a.watertight ? 'ok' : 'bad', T('chip_watertight_tip'))
    add((asm.size() || a.size_mm).map((v) => fmt(v, 2)).join(' × ') + ' mm')
    add(fmt(a.volume_mm3 / 1000, 2) + ' cm³')
    if (state.build.engine === 'precise') add(T('chip_precise'), '', T('chip_precise_tip'))
    if (state.thinRev === rev && state.thin?.hint) add(T('chip_thin'), 'warn')
    if (state.overhang && state.overhang.fraction > 0.01) add(T('chip_overhang'), 'warn', T('chip_overhang_tip'))
    const fit = asm.chip()
    if (fit) add(fit.text, fit.cls)
    if (state.busy) add(T('chip_busy'))
  }
  renderStatus()
}

/** The status bar: the numbers of the shape on show (measured by the build, never guessed) and the version of the plugin. */
function renderStatus() {
  const slot = $('status-slot')
  const b = state.build && !state.buildError ? state.build : null
  const items = []
  if (b) {
    items.push(`${b.analysis.triangles} ${T('c_tris')}`, `${T('c_engine')}: ${T(b.engine === 'precise' ? 'c_engine_precise' : 'c_engine_mesh')}`, `${fmt(b.buildMs, 0)} + ${fmt(b.analyzeMs, 0)} ms`)
  } else if (state.recipe) items.push(state.buildError ? T(isNotice(state.buildError) ? 'chip_noprecise' : errorChip(state.buildError)) : state.kernelReady.mesh ? T('chip_busy') : T('chip_loading'))
  fill(slot, items.map((text, i) => [i ? h('span', { class: 'st-sep', 'aria-hidden': 'true', text: '·' }) : null, h('span', { class: 'st-item', text })]))
  $('status-version').textContent = 'v' + PLUGIN_VERSION
}

/** "Line 12: " for an error that can be pointed at in the recipe text (the Recipe tab shows that line), else "". */
function linePrefix(err) {
  const at = err && locateError(state.text, err)
  return at ? T('at_line', { line: at.line }) : ''
}
function renderBanner() {
  const b = $('banner')
  let text = ''
  let cls = ''
  if (state.parseError) {
    text = linePrefix(state.parseError) + explain(lang, state.parseError)
    cls = 'bad'
  } else if (state.buildError) {
    const e = state.buildError
    text = linePrefix(e) + explain(lang, e) + (state.build ? ' ' + T(isNotice(e) ? 'notice_kept' : 'error_kept') : '')
    if (e.code === 'worker') text = T('worker_failed')
    cls = isNotice(e) ? 'warn' : 'bad' // no precise kernel in this edition: the recipe is fine, so it is a notice
  } else if (state.cancelled) {
    text = T('calc_cancelled')
    cls = 'warn'
  } else if (flash) {
    text = flash
    cls = 'warn'
  } else if (state.fatal) {
    text = T('fatal', { why: state.fatal })
    cls = 'bad'
  } else if (readOnly()) {
    text = T('ro_note')
    cls = 'warn'
  } else if (state.noWebgl) {
    text = T('no_webgl')
    cls = 'warn'
  }
  b.hidden = !text
  b.textContent = text
  b.className = cls
}

function setTab(tab, focus = false) {
  state.tab = tab
  prefs.tab = tab
  savePrefs()
  for (const b of document.querySelectorAll('#tabs [role=tab]')) {
    b.setAttribute('aria-selected', String(b.dataset.tab === tab))
    b.tabIndex = b.dataset.tab === tab ? 0 : -1
  }
  $('pane').setAttribute('aria-labelledby', 'tab-' + tab)
  if (cardMode) {
    renderPane(true)
    if (focus) cardOf(tab).el.querySelector('.card-h')?.focus?.()
    return
  }
  renderPane(true)
  if (focus) $('tab-' + tab).focus()
}

// The five panes (tabs) are shown in one of two ways: in one pane under a row of tabs (under 1200 px), or each in a card of its own (three columns, from 1200 px: the Parameters card on the
// left, the others on the right). The functions that fill a pane do not know which; `hostOf(tab)` says where a tab's content goes.
const TABS = ['params', 'features', 'check', 'measure', 'recipe']
const TAB_ICON = { params: 'sliders', features: 'steps', check: 'check', measure: 'measure', recipe: 'code' }
let cardMode = false
const cards = {} // tab -> { el (the card), bd (its body) }, built on the first need
function cardOf(tab) {
  if (!cards[tab]) {
    const c = makeCard({ id: 'card-' + tab, title: T('tab_' + tab), icon: icon(TAB_ICON[tab]), honest: false })
    cards[tab] = { el: c, bd: c.querySelector('.bd') }
    c.querySelector('.card-h').tabIndex = -1 // setTab can send the focus to the head of a card
  }
  return cards[tab]
}
const hostOf = (tab) => (cardMode ? cardOf(tab).bd : $('pane'))
/** The Measure card shows only while measuring is on or the list has entries (like the viewers' tool cards); in the tab layout the tab decides. */
function measureShown() {
  return !!measuring && (measuring.isOn() || measuring.measure.store.count() > 0)
}
function setCardMode(on) {
  if (on === cardMode) return
  const colL = $('col-l')
  const side = $('side')
  // the focus goes with the content: note the field (and the tab it belongs to) before the panes are moved, and put it back in the new host
  const f = document.activeElement
  const tabOfFocus = f && f !== document.body ? TABS.find((t) => (cards[t] ? cards[t].bd.contains(f) : false) || (!cardMode && t === state.tab && $('pane').contains(f))) : undefined
  const mark = tabOfFocus ? { tab: tabOfFocus, id: f.id, name: f.dataset.name, i: f.dataset.i, start: f.selectionStart, end: f.selectionEnd } : null
  cardMode = on
  paneSig = ''
  $('pane').replaceChildren()
  if (on) {
    for (const tab of TABS) cardOf(tab).bd.replaceChildren()
    colL.append(cardOf('params').el)
    side.append(...['measure', 'features', 'check', 'recipe'].map((t) => cardOf(t).el)) // the Measure card first: it comes with the mode and must be in sight
  } else {
    for (const tab of TABS) cards[tab]?.el.remove()
    for (const tab of TABS) cards[tab]?.bd.replaceChildren()
  }
  colL.hidden = !on
  renderPane(true)
  if (mark) restoreFocus(mark, hostOf(mark.tab))
}
/** Gives the focus back to the control that had it before a pane was rebuilt (found by id, parameter name or list position); a selection in a text field comes back too. */
function restoreFocus(mark, pane) {
  let el = (mark.id && document.getElementById(mark.id)) || (mark.name && pane.querySelector(`[data-name="${CSS.escape(mark.name)}"]`)) || (mark.i !== undefined && pane.querySelector(`[data-i="${CSS.escape(mark.i)}"]`))
  if (el && el.disabled) el = pane.querySelector('.fr[aria-selected="true"]') || null // the button that was pressed is off now (the end of the list): the keyboard stays in the list
  if (!el) return
  if (mark.value !== null && mark.value !== undefined && state.typingId && state.typingId === mark.id) el.value = mark.value // what the person is typing is kept ("1." stays "1.")
  el.focus({ preventScroll: true })
  state.typingId = null
  if (mark.start !== null && mark.start !== undefined && el.setSelectionRange) {
    try {
      el.setSelectionRange(mark.start, mark.end)
    } catch {
      // not a text field
    }
  }
}

let paneSig = ''
function renderPane(force = false, only = null) {
  const tabs = cardMode ? TABS.filter((t) => (only ? t === only : t === 'measure' ? measureShown() : true)) : [state.tab]
  if (cardMode) {
    const shown = measureShown()
    const el = cardOf('measure').el
    const comes = shown && el.hidden
    el.hidden = !shown
    if (comes) el.scrollIntoView({ block: 'nearest' }) // the column may be scrolled down: the card that came with the mode is brought into sight
  }
  const hosts = tabs.map(hostOf)
  const f = document.activeElement
  const inHost = f && hosts.find((x) => x !== f && x.contains(f))
  const mark = inHost ? { host: inHost, id: f.id, name: f.dataset.name, i: f.dataset.i, start: f.selectionStart, end: f.selectionEnd, value: f.tagName === 'INPUT' && f.type === 'text' ? f.value : null } : null
  if (cardMode && !only && !measureShown()) measuring && measuring.tab.show(hostOf('measure'), false)
  for (const tab of tabs) {
    const pane = hostOf(tab)
    if (measuring && (tab === 'measure' || !cardMode)) measuring.tab.show(pane, tab === 'measure')
    if (tab === 'measure') {
      if (!cardMode) paneSig = ''
      if (!measuring) fill(pane, h('p', { class: 'lead', text: T('meas_none') }))
    } else if (tab === 'params') renderParams(pane, force)
    else {
      if (!cardMode) paneSig = ''
      if (tab === 'features') renderFeatures(pane)
      else if (tab === 'check') renderCheckTab(pane, checkCtx)
      else renderRecipeTab(pane, force)
    }
  }
  // a pane that was rebuilt must not drop the keyboard focus (typing in the wall limit, moving along the feature list)
  if (mark && !mark.host.contains(document.activeElement)) restoreFocus(mark, mark.host)
  state.typingId = null
  updateHoleGuide()
}

let shownHole
function updateHoleGuide() {
  const active = document.activeElement
  const references = state.build?.holeReferences
  let reference
  if (!state.noWebgl && references && canExport() && !asm.on && !measuring?.isOn() && !active?.closest('.dialog')) {
    const param = active?.dataset.name
    const selected = param
      ? state.recipe.features.findIndex((feature, i) => references[i] && namesUsedBy(feature, [param]).length)
      : cardMode || state.tab === 'features' ? state.selected : -1
    reference = references[selected]
    if (reference) {
      if (reference === shownHole) return // partner and primary belong to the same immutable build
      const { partKeys, partList, part } = state.build
      const partIndex = partKeys.indexOf(reference.part)
      const mesh = (partList || [part])[partIndex]
      const { lines, edge, distance, gap, partnerIndex, toolOnly } = holeGuide(references, selected, mesh)
      const partner = references[partnerIndex]
      view.setHoleGuide(lines)
      const mm = (v) => fmt(v, 2)
      const texts = [T('hole_reference', { d: mm(reference.diameter) })]
      if (reference.rimDiameter !== reference.diameter) texts.push(T('hole_rim', { d: mm(reference.rimDiameter) }))
      if (toolOnly.length) texts.push(T('hole_tool_only', { n: toolOnly.join(', ') }))
      if (edge) texts.push(T('hole_bounds', { n: edge.center, x: mm(edge.offsets[0]), y: mm(edge.offsets[1]) }))
      if (partner) {
        const name = state.recipe.features[partnerIndex].name || T('type_hole')
        texts.push(T('hole_partner', { name, n: partnerIndex + 1, d: mm(partner.rimDiameter) }))
      }
      if (distance !== undefined) texts.push(T('hole_distance', { d: mm(distance) }))
      if (gap !== undefined) texts.push(T('hole_gap', { d: mm(gap) }))
      const status = $('hole-reference')
      status.textContent = texts.join(' · ')
      status.hidden = false
      shownHole = reference
      return
    }
  }
  if (!shownHole) return
  shownHole = undefined
  const status = $('hole-reference')
  status.hidden = true
  status.textContent = ''
  view.setHoleGuide(null)
}
document.addEventListener('focusin', () => queueMicrotask(updateHoleGuide))
document.addEventListener('focusout', () => queueMicrotask(updateHoleGuide))

// ----- parameters -----
function paramStatus(name, entry, resolved) {
  const err = resolved.errors[name]
  const value = resolved.values[name]
  const raw = rawValue(entry)
  const isNum = typeof raw === 'number'
  return { err, value, isNum, text: err ? '' : (isNum ? '' : '= ' + fmt(value, 3) + ' ') + T(unit(entry)) }
}
function renderParams(pane, force) {
  const r = state.recipe
  if (!r) {
    paneSig = ''
    fill(pane, h('p', { class: 'lead', text: state.parseError ? explain(lang, state.parseError) : T('check_wait') }))
    return
  }
  const params = r.params || {}
  const keys = Object.keys(params)
  const resolved = resolveParamsSafe(params)
  const sig = keys.join('|') + '#' + (state.selected >= 0 ? state.selected : '')
  if (!force && sig === paneSig) {
    // same rows: update values, units and errors in place, never the field that has the focus
    for (const k of keys) {
      const input = pane.querySelector(`input[data-name="${CSS.escape(k)}"]`)
      if (!input) continue
      const st = paramStatus(k, params[k], resolved)
      if (document.activeElement !== input) input.value = String(rawValue(params[k]))
      input.setAttribute('aria-invalid', String(!!st.err))
      pane.querySelector(`[data-unit="${CSS.escape(k)}"]`).textContent = st.text
      const e = pane.querySelector(`[data-err="${CSS.escape(k)}"]`)
      e.textContent = st.err ? explain(lang, st.err) : ''
      e.parentElement.hidden = !st.err
    }
    return
  }
  paneSig = sig
  const used = state.selected >= 0 && r.features[state.selected] ? namesUsedBy(r.features[state.selected], keys) : []
  const rows = keys.map((k) => {
    const entry = params[k]
    const st = paramStatus(k, entry, resolved)
    const label = labelOf(k, entry, lang)
    const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', value: String(rawValue(entry)), 'data-name': k, 'aria-label': T(unit(entry) === 'count' ? 'param_input_count' : 'param_input', { label, unit: T(unit(entry)) }), 'aria-invalid': String(!!st.err), disabled: readOnly() })
    wireParamInput(input, k)
    return [
      h('tr', { class: used.includes(k) ? 'hl' : '' }, h('td', { class: 'l' }, label, label !== k ? h('small', { text: k }) : null), h('td', {}, input), h('td', { class: 'u', 'data-unit': k, text: st.text })),
      h('tr', { hidden: !st.err }, h('td', { class: 'err', colspan: '3', 'data-err': k, text: st.err ? explain(lang, st.err) : '' }))
    ]
  })
  fill(pane, 
    h('p', { class: 'lead', text: T('params_lead') }),
    keys.length ? h('table', { class: 'p' }, h('tbody', {}, rows)) : h('p', { class: 'lead', text: T('no_params') }),
    state.buildError && state.buildError.step < 0 && !keys.some((k) => resolved.errors[k]) ? h('div', { class: isNotice(state.buildError) ? 'note-box' : 'note-box bad', text: explain(lang, state.buildError) }) : null,
    h('div', { class: 'row' }, h('button', { id: 'p-add', type: 'button', title: T('param_add_tip'), text: T('param_add'), disabled: readOnly(), onclick: onAddParam }), h('button', { id: 'p-reset', type: 'button', title: T('param_reset_tip'), text: T('param_reset'), disabled: readOnly() || state.text === state.baseText, onclick: () => setText(state.baseText) }))
  )
}
function wireParamInput(input, name) {
  const apply = (final) => {
    const v = parseInput(input.value)
    if (v === null) {
      if (final) renderParams(hostOf('params'), true) // an empty field puts the old value back
      return
    }
    const next = setParam(state.recipe, name, v)
    const probe = resolveParamsSafe(next.params)
    if (!final && probe.errors[name]) {
      input.setAttribute('aria-invalid', 'true') // while typing, an unfinished expression is not applied
      return
    }
    commitRecipe(next, 'param:' + name)
  }
  input.addEventListener('input', () => apply(false))
  input.addEventListener('change', () => apply(true))
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    const cur = parseInput(input.value)
    if (typeof cur !== 'number') return
    e.preventDefault()
    const step = e.shiftKey ? 10 : e.altKey ? 0.1 : 1
    const nv = Math.round((cur + (e.key === 'ArrowUp' ? step : -step)) * 1000) / 1000
    input.value = String(nv)
    apply(true)
  })
}
function onAddParam() {
  const name = freeName(state.recipe, 'p')
  commitRecipe(addParam(state.recipe, name, 10, T('param_new_label')), null)
  setTimeout(() => hostOf('params').querySelector(`input[data-name="${CSS.escape(name)}"]`)?.focus(), 0)
}

// ----- features: the tab lives in features-ui.js -----
/** Choose a part (index, or -1 for none); `toggle`: the same part again clears the choice. The view highlights it and the Check tab shows its card. `at`: which instance of it was clicked in the assembly; without it (the list) the first one, and the same part again clears it whatever instance is marked. */
function selectPart(k, { toggle = false, at } = {}) {
  const count = state.build && state.build.partList ? state.build.partList.length : 0
  let next = k >= 0 && k < count ? k : -1
  if (toggle && next === state.selectedPart && (at === undefined || at === state.selectedAt)) next = -1
  const place = next < 0 ? -1 : at ?? (asm.on ? asm.firstOf(next) : next)
  if (next === state.selectedPart && place === state.selectedAt) return
  state.selectedPart = next
  state.selectedAt = place
  state.selectedName = next >= 0 ? state.build.analysis.perPart[next].name : ''
  view.setSelection(place)
  toast(next < 0 ? T('part_unselected') : place < 0 ? T('part_not_placed', { name: state.selectedName }) : T('part_selected', { name: asm.on ? asm.idAt(place) : state.selectedName }))
  render()
}
/** Draw the build: the parts as they are printed, or put together (assembly-ui.js). `rebuilt`: a new build, not only another arrangement of the same one. */
let shownAssembly = false
function showShape({ frame = false, rebuilt = false } = {}) {
  const b = state.build
  if (!b) return
  const placed = asm.shape()
  const part = placed ? placed.part : b.part
  shownAssembly = !!placed
  view.setDims(state.look.dims && !asm.exploded) // the size of parts that are pulled apart is no size
  view.setOverhangs(placed ? placed.mask : state.showOverhang ? state.overhang.mask : null)
  view.setPart(part, { frame, parts: placed ? placed.counts : b.partList ? b.partList.map((p) => p.indices.length / 3) : null })
  if (frame) state.selectedAt = state.selectedPart < 0 ? -1 : asm.on ? asm.firstOf(state.selectedPart) : state.selectedPart // the layout changed
  view.setSelection(state.selectedAt)
  if (!measuring) return
  const signature = meshSignature(placed ? placed.rest() : part.positions)
  if (rebuilt) {
    measuring.dropIfChanged(signature, () => {
      const other = placed ? b.part.positions : asm.positions()
      return other && meshSignature(other)
    })
  }
  else measuring.showLayout(signature)
  measuring.measure.setSuspended(asm.exploded) // hidden, not lost, while the parts are pulled apart
}
const checkCtx = {
  get state() {
    return state
  },
  T,
  fmt,
  prefs,
  savePrefs,
  get view() {
    return view
  },
  readOnly: () => readOnly(),
  selectPart: (k) => selectPart(k, { toggle: true }),
  fitPart: () => view.framePart(state.selectedAt),
  fitBlock: () => asm.block(),
  listBlock: (density) => asm.listBlock(density),
  wallCurrent: () => state.build?.rev === rev,
  wallAction,
  commit: (recipe, group) => commitRecipe(recipe, group)
}
const featureCtx = {
  get state() {
    return state
  },
  T,
  lang,
  fmt,
  toast: (text) => toast(text),
  readOnly: () => readOnly(),
  get values() {
    return state.recipe ? resolveParamsSafe(state.recipe.params || {}).values : {}
  },
  commit: (recipe, group) => commitRecipe(recipe, group),
  select: (i) => {
    state.selected = i
    renderPane()
  },
  rerender: () => renderPane(),
  explainError: (e) => linePrefix(e) + explain(lang, e)
}
const renderFeatures = (pane) => renderFeaturesTab(pane, featureCtx)

// ----- recipe text -----
let codeTyping = false
function renderRecipeTab(pane, force) {
  const existing = pane.querySelector('#code')
  if (existing && !force) {
    if (document.activeElement !== existing && existing.value !== state.text) existing.value = state.text
    existing.setAttribute('aria-invalid', String(!!state.parseError))
    fillRecipeProblem(pane)
    return
  }
  const ta = h('textarea', { id: 'code', spellcheck: 'false', 'aria-label': T('recipe_label'), readonly: !!(doc && doc.readOnly) })
  ta.value = state.text
  ta.addEventListener('input', () => {
    codeTyping = true
    setText(ta.value, { group: 'text' })
    codeTyping = false
  })
  fill(pane, 
    h('p', { class: 'lead', text: T('recipe_lead') }),
    ta,
    h('div', { class: 'err', id: 'code-err', role: 'alert' }),
    h('button', { type: 'button', id: 'go-line', hidden: true, text: T('go_line'), onclick: goToProblem }),
    h(
      'div',
      { class: 'row' },
      h('button', { type: 'button', text: T('recipe_copy'), onclick: copyRecipe }),
      h('button', { type: 'button', text: T('recipe_format'), disabled: !state.recipe, onclick: () => state.recipe && setText(stringifyRecipe(state.recipe)) }),
      !doc ? h('button', { type: 'button', text: T('recipe_saveas'), disabled: !state.recipe, onclick: saveRecipeAs }) : null
    )
  )
  fillRecipeProblem(pane)
}
/** The problem under the text (syntax error or a step error), with its line, and a button that selects that line. */
function problem() {
  return state.parseError || state.buildError
}
function fillRecipeProblem(pane) {
  const err = problem()
  const at = err && locateError(state.text, err)
  const e = pane.querySelector('#code-err')
  e.textContent = err && err.code !== 'worker' ? (at ? T('at_line', { line: at.line }) : '') + explain(lang, err) + (at && at.expected ? ' ' + T('expected', { what: T('jx_' + at.expected) }) : '') : ''
  pane.querySelector('#go-line').hidden = !at
  e.classList.toggle('notice', isNotice(err)) // no precise kernel in this edition: the recipe is not wrong, so no red
  pane.querySelector('#code').setAttribute('aria-invalid', String(!!err && !isNotice(err)))
}
function goToProblem() {
  const at = locateError(state.text, problem())
  const ta = $('code')
  if (!at || !ta) return
  const offset = at.offset ?? 0
  ta.focus()
  ta.setSelectionRange(offset, offset)
  const lineHeight = parseFloat(getComputedStyle(ta).lineHeight) || 15
  ta.scrollTop = Math.max(0, (at.line - 3) * lineHeight)
}
async function copyRecipe() {
  try {
    await navigator.clipboard.writeText(state.text)
    toast(T('recipe_copied'))
  } catch {
    $('code')?.select()
    toast(T('copy_failed'))
  }
}
async function saveRecipeAs() {
  try {
    const data = new TextEncoder().encode(state.text)
    const r = await orca.host.call('files.saveAs', { suggestedName: exportName(state.fileName, state.recipe.name, '3dparam'), mimeType: 'application/json', data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) })
    if (r && r.status === 'saved') toast(T('recipe_saved'))
  } catch (e) {
    toast(T('ex_failed', { why: String((e && e.message) || e).slice(0, 120) }))
  }
}

// ---------- toolbar, menus, dialogs ----------
const toast = (text) => showToast($('toast'), text)
const VIEW_KEYS = { iso: '1', front: '2', back: '3', left: '4', right: '5', top: '6', bottom: '7', hero: '8' }
function openViewMenu() {
  openMenu($('b-view'), [{ label: T('v_all'), hint: 'R', onSelect: () => view.frame() }, { sep: true }, ...VIEW_NAMES.map((n) => ({ label: T('v_' + n), hint: VIEW_KEYS[n], onSelect: () => view.frame(n) }))])
}
/** Surface or Mesh, edges, grid, overhang colours: the view only (the recipe never changes). One place for each, as in the viewers. */
function setLook(next, { save = true } = {}) {
  state.look = nextLook(state.look, next)
  view.setLook({ mesh: state.look.mesh, edges: state.look.edges, grid: state.look.grid, meshOver: state.look.meshOver })
  view.setDims(state.look.dims && !asm.exploded)
  if ('overhang' in next && state.overhang && !asm.on) view.setOverhangs(state.look.overhang ? state.overhang.mask : null)
  syncSurfaceButton()
  if (save) {
    Object.assign(prefs, lookToPrefs(state.look))
    savePrefs()
  }
}
function syncSurfaceButton() {
  const k = surfaceKeys(state.look.mesh)
  const b = $('b-surface')
  $('surface-name').textContent = T(k.label)
  b.title = T(k.tip)
  b.setAttribute('aria-label', T(k.aria))
  b.dataset.mesh = String(state.look.mesh)
}
function openLookMenu() {
  openMenu($('b-look'), lookMenuItems(T, () => state.look, setLook))
}
function resetEverything() {
  setLook({ ...LOOK_DEFAULTS })
  asm.setOn(false)
  view.frame('iso')
  measuring && measuring.setOn(false)
  selectPart(-1)
}
function openMoreMenu() {
  const items = [{ label: T('more_new'), onSelect: openNewDialog }]
  if (!doc) items.push({ label: T('more_open'), onSelect: () => $('file-input').click() })
  // the order of the viewers' More menu: open, close, panel, shortcuts, reset; then what only the modeler has
  if (!doc) items.push({ label: T('close_file'), disabled: !state.recipe, onSelect: closeRecipe })
  items.push({ label: T('more_panel'), hint: 'P', onSelect: togglePanel }, { label: T('more_keys'), onSelect: () => openKeys(T, singleKeysSwitch) }, { label: T('more_reset'), onSelect: resetEverything }, { sep: true }, { label: T('more_copy'), disabled: !state.recipe, onSelect: copyRecipe }, { label: T('more_about'), onSelect: () => openAbout(T) })
  openMenu($('b-more'), items)
}
const singleKeysSwitch = {
  get: () => state.singleKeys,
  set(on) {
    state.singleKeys = on
    prefs.singleKeys = on
    savePrefs()
  }
}
function togglePanel() {
  const f = document.activeElement
  const inSide = !!f && (f.closest('#side') || f.closest('#col-l'))
  const side = $('main').classList.toggle('side-closed')
  if (inSide && side) $('b-panel').focus() // the focused field goes away with the sidebar: the focus goes to its button, not to the page
  $('b-panel').setAttribute('aria-pressed', String(!side))
  prefs.panel = !side
  savePrefs()
  view.resize()
}

async function loadTemplate(id) {
  const r = await fetch(`./templates/${id}.3dparam`)
  if (!r.ok) throw new Error('template missing: ' + id)
  return r.text()
}
function openNewDialog() {
  openDialog({
    title: T('new_dlg_title'),
    build(body, close) {
      const cards = () => {
        fill(
          body,
          h('p', { class: 'lead', text: T(doc ? 'new_dlg_lead' : 'new_dlg_lead_panel') }),
          h('div', { class: 'cards' }, TEMPLATES.map(({ id, key }) => h('button', { type: 'button', class: 'card', dataset: { tpl: id }, onclick: () => params(id, key) }, h('b', { text: T('tpl_' + key) }), h('small', { text: T('tpl_' + key + '_hint') })))),
          h('div', { class: 'row end' }, h('button', { type: 'button', text: T('cancel'), onclick: close }))
        )
      }
      // the second step: the numbers that matter most, before the template is made (the rest can be changed afterwards)
      async function params(id, key) {
        let recipe
        try {
          recipe = JSON.parse(await loadTemplate(id))
        } catch (e) {
          return toast(String((e && e.message) || e))
        }
        const names = Object.keys(recipe.params || {}).filter((k) => typeof rawValue(recipe.params[k]) === 'number').slice(0, 6)
        const inputs = names.map((k) => h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', id: 'np-' + k, dataset: { name: k }, value: String(rawValue(recipe.params[k])), 'aria-label': labelOf(k, recipe.params[k], lang) }))
        const err = h('p', { class: 'err', role: 'alert' })
        const make = h('button', { type: 'button', class: 'primary', id: 'b-np-make', text: T('new_make') })
        make.addEventListener('click', () => {
          const values = {}
          let next = recipe
          for (const inp of inputs) {
            const v = parseInput(inp.value)
            if (v === null) continue
            values[inp.dataset.name] = v
            next = setParam(next, inp.dataset.name, v)
          }
          const probe = resolveParamsSafe(next.params)
          const bad = Object.keys(probe.errors)[0]
          if (bad !== undefined) return void (err.textContent = labelOf(bad, next.params[bad], lang) + ': ' + explain(lang, probe.errors[bad]))
          try {
            planRecipe(parseRecipe(JSON.stringify(next)), {}) // the numbers must make a body that can be built, else the error would show only in the new document
          } catch (e) {
            return void (err.textContent = explain(lang, e))
          }
          close()
          useTemplate(id, key, values)
        })
        fill(
          body,
          h('p', { class: 'lead', text: T('new_params_lead', { name: T('tpl_' + key) }) }),
          h('table', { class: 'p' }, h('tbody', {}, names.map((k, n) => h('tr', {}, h('td', { class: 'l' }, labelOf(k, recipe.params[k], lang), h('small', { text: k })), h('td', {}, inputs[n]), h('td', { class: 'u', text: T(unit(recipe.params[k])) }))))),
          err,
          h('div', { class: 'row end' }, h('button', { type: 'button', text: T('back'), onclick: cards }), h('button', { type: 'button', text: T('cancel'), onclick: close }), make)
        )
        ;(inputs[0] || make).focus()
      }
      cards()
    }
  })
}
async function useTemplate(id, key, values = null) {
  let text
  try {
    text = await loadTemplate(id)
    if (values && Object.keys(values).length) {
      let rr = JSON.parse(text)
      for (const [k, v] of Object.entries(values)) rr = setParam(rr, k, v)
      text = stringifyRecipe(rr)
    }
  } catch (e) {
    return toast(String((e && e.message) || e))
  }
  if (state.recipe) {
    const ok = await askConfirm({ title: T('replace_title', { name: T('tpl_' + key) }), text: T('replace_text'), confirmLabel: T('replace_ok'), cancelLabel: T('cancel'), danger: false })
    if (!ok) return
  }
  $('start').hidden = true
  asm.setOn(false) // a new recipe starts in the print layout
  state.thin = null
  state.baseText = text
  state.selected = -1
  if (!history.present) history.reset('')
  setText(text, { group: null })
  view.frame('iso')
  if (!doc) store.set(PANEL_KEY, text)
}
async function closeRecipe() {
  const ok = await askConfirm({ title: T('close_title'), text: T('close_text'), confirmLabel: T('close_ok'), cancelLabel: T('cancel') })
  if (!ok) return
  invalidateOperations()
  state.recipe = null
  state.text = ''
  state.parseError = null
  state.build = null
  state.buildError = null
  state.selectedPart = state.selectedAt = -1
  asm.clear()
  measuring && (measuring.measure.clearAll(), measuring.forget())
  state.thin = null
  state.baseText = ''
  history.reset('')
  store.set(PANEL_KEY, null)
  view.setPart(null)
  showStart()
  render()
}
function canExport() {
  return state.build?.rev === rev && !!state.recipe && !state.parseError && !state.buildError
}
const openExportDialog = () => {
  if (!canExport()) return toast(T('ex_none'))
  openExport(exportCtx)
}
const exportCtx = {
  assembly: () => asm.exported(),
  get state() {
    return state
  },
  T,
  fmt,
  log,
  toast: (text) => toast(text),
  prefs,
  savePrefs,
  rev: () => rev,
  canExport,
  stepClient: (onProgress) => createWorkerClient({ spawn: () => spawnWorker('precise'), onProgress }),
  progressText,
  onInvalidate: (f) => (onExportInvalidated = f),
  explainError: (e) => linePrefix(e) + explain(lang, e),
  get view() {
    return view
  }
}

// ---------- start page (no recipe) ----------
function showStart() {
  const s = $('start')
  s.hidden = false
  fill(s,
    h('div', { class: 'start-card' },
      h('img', { class: 'brand-mark', src: './icon.png', alt: '' }),
      h('h2', { text: T('start_title') }),
      h('p', { class: 'lead', text: T('start_lead') }),
      h('div', { class: 'cards' }, TEMPLATES.map(({ id, key }) => h('button', { type: 'button', class: 'card', dataset: { tpl: id }, onclick: () => useTemplate(id, key) }, h('b', { text: T('tpl_' + key) }), h('small', { text: T('tpl_' + key + '_hint') })))),
      doc ? null : h('div', { class: 'row' }, h('button', { type: 'button', id: 'b-open', title: T('start_open_tip'), text: T('start_open'), onclick: () => $('file-input').click() }))
    )
  )
}

// ---------- keyboard ----------
function undo() {
  if (readOnly()) return
  const text = history.undo()
  paneSig = '' // the field in focus must show the old value too
  if (text !== null) setText(text, { record: false })
}
function redo() {
  if (readOnly()) return
  const text = history.redo()
  paneSig = ''
  if (text !== null) setText(text, { record: false })
}
/** Carry out the action of a key (names: src/keys.js). True when something was done (then the browser's own reaction to the key is stopped). */
function runAction(action) {
  if (action in VIEW_OF) view.frame(VIEW_OF[action])
  else if (action === 'view_all') view.frame()
  else if (action === 'dims') setLook({ dims: !state.look.dims })
  else if (action === 'measure') {
    if (!measuring) return false
    measuring.setOn(!measuring.isOn())
  } else if (action === 'fit_selected') {
    if (state.selectedPart < 0) return false
    view.framePart(state.selectedAt)
  } else if (action === 'escape') {
    if (measuring && measuring.escape()) return true
    if (state.selectedPart < 0) return false
    selectPart(-1)
  }
  else if (action === 'mesh') setLook({ mesh: !state.look.mesh })
  else if (action === 'grid') setLook({ grid: !state.look.grid })
  else if (action === 'panel') togglePanel()
  else if (action === 'zoom_in') view.zoom(1.25)
  else if (action === 'zoom_out') view.zoom(0.8)
  else if (action === 'export' && !$('b-export').disabled) openExportDialog()
  else return false
  return true
}
document.addEventListener('keydown', (e) => {
  if (dialogIsOpen()) return
  const cmd = commandKey(e)
  if (cmd === 'undo' || cmd === 'redo') {
    e.preventDefault()
    cmd === 'redo' ? redo() : undo()
    return
  }
  if (cmd === 'save') {
    e.preventDefault()
    if (!doc) toast(T('toast_panel_saves'))
    else doc.flush().then(() => toast(T('toast_saved_sent')), (err) => toast(T('save_failed', { why: String((err && (err.code || err.message)) || err).slice(0, 80) })))
    return
  }
  if (menuOpen()) return
  const action = plainKey(e, { singleKeys: state.singleKeys })
  if (action && runAction(action)) e.preventDefault()
})

// ---------- wiring ----------
$('b-new').addEventListener('click', openNewDialog)
$('b-undo').addEventListener('click', undo)
$('b-redo').addEventListener('click', redo)
$('b-view').addEventListener('click', openViewMenu)
$('b-look').addEventListener('click', openLookMenu)
$('b-surface').addEventListener('click', () => setLook({ mesh: !state.look.mesh }))
$('b-more').addEventListener('click', openMoreMenu)
$('b-export').addEventListener('click', openExportDialog)
$('b-panel').addEventListener('click', togglePanel)
$('b-measure').addEventListener('click', () => measuring && measuring.setOn(!measuring.isOn()))
for (const b of document.querySelectorAll('#tabs [role=tab]')) {
  b.addEventListener('click', () => setTab(b.dataset.tab))
  b.addEventListener('keydown', (e) => {
    const tabs = [...document.querySelectorAll('#tabs [role=tab]')]
    const i = tabs.indexOf(b)
    const go = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1
    if (go < 0) return
    e.preventDefault()
    setTab(tabs[(go + tabs.length) % tabs.length].dataset.tab, true)
  })
}
$('file-input').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0]
  e.target.value = ''
  if (!f) return
  if (f.size > 1 << 20) return toast(T('file_big'))
  const text = await f.text()
  state.fileName = f.name
  state.baseText = text
  state.thin = null
  asm.setOn(false)
  history.reset('')
  $('start').hidden = true
  if (setText(text)) view.frame('iso')
  if (!doc) store.set(PANEL_KEY, text)
})
orca.on('theme', () => view.setTheme())
// layout: the toolbar, the panel and the view follow the width of the page (the same limits as the viewers: shared/shell.js)
function applyLayout() {
  const w = $('main').clientWidth
  const mode = layoutFor(w)
  const body = document.body
  body.classList.toggle('stage-card', cardFor(w))
  body.classList.toggle('narrow', mode === 'narrow')
  body.classList.toggle('three', mode === 'three')
  body.classList.toggle('tiny', mode === 'narrow' && w < 380) // 320 px: the bar takes tighter buttons
  body.dataset.layout = mode
  setCardMode(mode === 'three')
  view.resize()
  fitBar()
}
/** The bar gives way by measuring: first the words of the buttons go, the least used first (data-drop 1, 2, ...), the symbol stays (every button keeps its spoken name); the file name goes last. */
function fitBar() {
  const bar = $('bar')
  const words = [...bar.querySelectorAll('[data-drop]')].sort((a, b) => Number(a.dataset.drop) - Number(b.dataset.drop))
  const fits = () => bar.scrollWidth <= bar.clientWidth + 1
  const setIco = (n) => {
    for (const el of words) el.classList.toggle('ico', Number(el.dataset.drop) <= n)
    bar.dataset.lv = String(n)
  }
  $('fname').hidden = false
  setIco(0)
  for (let n = 1; n <= words.length && !fits(); n++) setIco(n)
  if (!fits()) $('fname').hidden = true
}
new ResizeObserver(applyLayout).observe($('main'))
new ResizeObserver(() => fitBar()).observe($('bar'))
document.addEventListener('securitypolicyviolation', (e) => log('csp-violation', { directive: e.violatedDirective, blocked: e.blockedURI }))
// The guard for everything nobody caught (an error in a handler, a promise that was never handled): one line in the log that `orca plugin logs` shows
// (`3d-modeler-state {"state":"error",...}`), and a notice in the page. One message at a time (a loop of errors must not flood the log).
let lastFatal = { message: '', at: 0 }
function guard(kind, err) {
  const message = String((err && err.message) || err || '').slice(0, 300)
  if (!message || /ResizeObserver loop/.test(message) || (err && err.superseded)) return // harmless notices, and a calculation that a newer input replaced
  releaseLoad() // an error before the first build must not keep the panel's load waiting
  const now = Date.now()
  if (message === lastFatal.message && now - lastFatal.at < 2000) return
  lastFatal = { message, at: now }
  log('state', { state: 'error', kind, why: message })
  state.fatal = message
  renderBanner()
}
self.addEventListener('error', (e) => guard('error', e.error || e.message))
self.addEventListener('unhandledrejection', (e) => guard('rejection', e.reason))

// ---------- boot ----------
function externalChange(text) {
  // the file changed outside (an agent wrote it, git switched branches): take it, as one undo step
  const before = state.text
  if (text === before) return
  paneSig = ''
  const was = state.recipe
  if (state.parseError && state.text.trim() !== '') history.push(state.text) // an invalid draft is not lost: it becomes an undo step
  const ok = setText(text, { source: 'external', group: null })
  if (ok) {
    const what = describeItems(diffRecipes(was, state.recipe, lang), T)
    flash = what ? T('ext_changed_what', { what }) : T('ext_changed')
    clearTimeout(flashTimer)
    flashTimer = setTimeout(() => ((flash = ''), renderBanner()), 6000)
    renderBanner()
  } else renderBanner()
}

let loadHold = { release() {} }
const releaseLoad = () => loadHold.release()
async function boot() {
  $('main').classList.toggle('side-closed', prefs.panel === false)
  $('b-panel').setAttribute('aria-pressed', String(prefs.panel !== false))
  console.warn(`${PLUGIN}-boot ${JSON.stringify({ surface: isEditor ? 'editor' : 'panel', lang })}`)
  clientFor('mesh').request({ type: 'init' }).then((r) => {
    state.kernelReady.mesh = true
    log('wasm', { ...r.load })
    renderChips()
  }, () => {})
  if (isEditor) {
    const opened = await openRecipeDocument(orca, (next) => externalChange(next))
    doc = opened.doc
    state.fileName = ''
    const text = opened.text
    state.baseText = text
    history.reset(text)
    if (text.trim() === '') showStart()
    else {
      state.text = text
      if (setText(text, { source: 'load', record: false })) view.frame('iso')
    }
  } else {
    const saved = store.get(PANEL_KEY)
    history.reset(saved || '')
    if (saved) {
      loadHold = holdLoad(document, 20000)
      state.baseText = saved
      if (setText(saved, { record: false })) view.frame('iso')
    } else showStart()
  }
  setTab(state.tab) // after the document is known: the Recipe tab differs between an editor and the panel
  render()
  if (typeof window.__m3dHook === 'function') window.__m3dHook({ state, view, measuring, asm, selectPart, clientFor, engines, history, get rev() { return rev }, setText, undo, redo, openExportDialog })
}
boot().catch((e) => {
  releaseLoad()
  log('boot-error', { message: String((e && e.message) || e).slice(0, 200) })
  $('banner').hidden = false
  $('banner').className = 'bad'
  $('banner').textContent = String((e && e.message) || e)
})
