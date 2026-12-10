// The Features tab: the steps of the recipe as a list, with "+ Feature", move, copy, remove, and a form for the selected step (its numbers, where it
// sits, patterns, mirroring, counterbores and countersinks, the edge rules of a fillet). Every change is a new recipe handed to ctx.commit (one undo step).
// ctx: { state, T, lang, fmt, commit(recipe, group), values (computed parameter values), select(i), openMenu }
import { h, fill, openMenu } from './ui.js'
import { ADDABLE, newFeature, addFeature, removeFeature, moveFeature, duplicateFeature, setAtPath, formOf, summarize, PROFILE_KINDS, DEFAULT_PROFILE, profileKindsFor, isModifier, EDGE_RULES, SHELL_OPEN } from './src/features.js'
import { numberEdit, vectorEdit, edgeRuleEdit, completeLinearPattern, newPattern, newCounter, depthFor, isThrough, listRow, valueAt } from './src/form-logic.js'
import { namesUsedBy } from './src/params.js'
import { evaluate } from './src/expr.js'
import { isNotice } from './src/recipe.js'
import { edition } from './src/edition.js'
import { CLEARANCE_SIZES, CLEARANCE_SERIES, DEFAULT_SERIES, clearanceFor, matchSize, presetEdit, seriesEdit } from './src/clearance.js'

/** What an edit answer of form-logic.js does on the page. */
function applyEdit(ctx, input, res, commit, typing = true) {
  if (res.kind === 'invalid') return void input.setAttribute('aria-invalid', 'true')
  input.removeAttribute('aria-invalid')
  if (res.kind === 'rerender') return ctx.rerender()
  if (res.kind === 'commit') {
    if (typing && res.refocus !== false) ctx.state.typingId = input.id // the field keeps focus after the redraw (not when it was just emptied)
    commit(res.recipe, res.group)
  }
}

const OPTIONAL = new Set(['d2', 'angle', 'z', 'segments'])
const NUMERIC = ['d', 'h', 'd2', 'radius', 'size', 'thickness', 'angle', 'z', 'segments']

export function renderFeatures(pane, ctx) {
  const { state, T } = ctx
  const r = state.recipe
  if (!r) return fill(pane, h('p', { class: 'lead', text: T('check_wait') }))
  const sel = state.selected >= 0 && r.features[state.selected] ? state.selected : -1
  // the group carries the step: two quick changes at different steps are two undo steps
  const commit = (recipe, group) => recipe && ctx.commit(recipe, group ? `${group}@${state.selected}` : group)
  const tagOf = (op) => (op === 'cut' ? ['cut', T('feat_tag_cut')] : op === 'intersect' ? ['', T('feat_tag_intersect')] : ['add', T('feat_tag_add')])

  // ----- the list -----
  const list = h(
    'ul',
    { class: 'feat', role: 'listbox', 'aria-label': T('tab_features') },
    r.features.map((f, i) => {
      const built = state.build && state.build.steps.find((s) => s.index === i)
      const { op, instances, part } = listRow(f, built)
      const [cls, label] = op === 'modify' ? ['', T('feat_tag_modify')] : tagOf(op)
      const title = (f && f.name) || T('type_' + (f && f.type))
      const detail = T('type_' + (f && f.type)) + ' · ' + (f ? summarize(f) : '') + (instances ? ' ' + T('feat_x', { n: instances }) : '') + (part ? ' · ' + part : '')
      const li = h('li', { class: 'fr', role: 'option', tabindex: i === (sel >= 0 ? sel : 0) ? '0' : '-1', 'aria-selected': String(i === sel), dataset: { i } }, h('span', { class: 'n', text: String(i + 1) }), h('span', { class: 't' }, title, h('small', { text: detail })), h('span', { class: `tag ${cls}`, text: label }))
      const pick = () => ctx.select(sel === i ? -1 : i)
      li.addEventListener('click', pick)
      li.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          pick()
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const n = li[e.key === 'ArrowDown' ? 'nextElementSibling' : 'previousElementSibling']
          if (n) {
            li.tabIndex = -1
            n.tabIndex = 0
            n.focus()
          }
        }
      })
      return li
    })
  )

  // ----- the buttons under the list -----
  const readOnly = ctx.readOnly()
  const add = h('button', { type: 'button', id: 'f-add', class: 'caret', text: T('feat_add_btn'), title: T('feat_add_tip'), 'aria-haspopup': 'menu', disabled: readOnly })
  add.addEventListener('click', () =>
    openMenu(
      add,
      ADDABLE.map((type) => ({
        label: T('type_' + type),
        // fillet, chamfer and shell need the precise kernel: in the small edition they stay in the list, marked, and say why when chosen
        hint: isModifier(type) ? T(edition.precise ? 'feat_precise' : 'feat_noprecise') : '',
        unavailable: isModifier(type) && !edition.precise ? T('feat_noprecise') : '',
        onUnavailable: () => ctx.toast(T('feat_noprecise_toast', { type: T('type_' + type) })),
        onSelect: () => {
          const res = addFeature(r, newFeature(type), sel)
          if (!res) return ctx.toast(T('feat_limit'))
          state.selected = res.index
          commit(res.recipe, null)
        }
      }))
    )
  )
  const move = (d) => {
    const next = moveFeature(r, sel, d)
    if (!next) return
    state.selected = sel + d
    commit(next, null)
  }
  const act = (id, text, tip, fn, enabled) => h('button', { type: 'button', id, text, title: tip, 'aria-label': tip, disabled: readOnly || !enabled, onclick: fn })
  const buttons = h(
    'div',
    { class: 'row' },
    add,
    act('f-up', '↑', T('feat_up'), () => move(-1), sel > 0 && !!moveFeature(r, sel, -1)),
    act('f-down', '↓', T('feat_down'), () => move(1), sel >= 0 && !!moveFeature(r, sel, 1)),
    act('f-copy', T('feat_copy'), T('feat_copy_tip'), () => {
      const next = duplicateFeature(r, sel)
      if (!next) return ctx.toast(T('feat_limit'))
      state.selected = sel + 1
      commit(next, null)
    }, sel >= 0),
    act('f-del', T('feat_del'), T('feat_del_tip'), () => ((state.selected = Math.min(sel, r.features.length - 2)), commit(removeFeature(r, sel), null)), sel >= 0 && r.features.length > 1)
  )

  fill(pane, h('p', { class: 'lead', text: T('features_lead') }), list, buttons, sel >= 0 ? form(ctx, r, sel, commit) : h('p', { class: 'lead', text: T('feat_pick') }), state.buildError && state.buildError.step >= 0 ? h('div', { class: isNotice(state.buildError) ? 'note-box' : 'note-box bad', role: 'status', text: ctx.explainError(state.buildError) }) : null)
}

// ----- the form of the selected step -----
function form(ctx, r, i, commit) {
  const { T, state } = ctx
  // a linear pattern may leave out n (one copy each way): the fields show 1 and the first number typed makes a complete pair
  r = completeLinearPattern(r, i)
  const f = r.features[i]
  const info = formOf(f.type)
  const base = ['features', i]
  const disabled = ctx.readOnly()
  const known = Object.keys(r.params || {})
  const used = namesUsedBy(f, known)
  const idOf = (path) => 'ff-' + path.join('-')
  const check = (v) => evaluate(v, ctx.values)
  /** a number-or-expression field at `path`; empty removes it when `optional` */
  const num = (label, path, { optional = false, ph = '' } = {}) => {
    const cur = valueAt(r, path)
    const id = idOf(path)
    const input = h('input', { type: 'text', id, inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', value: cur === undefined ? '' : String(cur), placeholder: ph, 'aria-label': label, disabled })
    const apply = (final) => applyEdit(ctx, input, numberEdit(r, path, input.value, { final, optional, check }), commit)
    input.addEventListener('input', () => apply(false))
    input.addEventListener('change', () => apply(true))
    return input
  }
  const row = (label, ...controls) => h('div', { class: 'ffield' }, h('span', { class: 'fl', text: label }), h('span', { class: 'fc' }, controls))
  // a row of two or three small fields takes the whole width, the label above
  const rowCol = (label, ...controls) => h('div', { class: 'ffield col' }, h('span', { class: 'fl', text: label }), h('span', { class: 'fc full' }, controls))
  const sel = (label, path, options, { none = null, id = idOf(path) } = {}) => {
    const cur = valueAt(r, path)
    const s = h('select', { id, 'aria-label': label, disabled }, [none ? h('option', { value: '', selected: cur === undefined, text: none }) : null, ...options.map(([v, t]) => h('option', { value: v, selected: cur === v, text: t }))])
    return s
  }
  const text = (label, path, ph, max = 120) => {
    const cur = valueAt(r, path)
    const input = h('input', { type: 'text', id: idOf(path), value: cur === undefined ? '' : String(cur), placeholder: ph, 'aria-label': label, maxlength: String(max), disabled })
    input.addEventListener('change', () => commit(setAtPath(r, path, input.value.trim() === '' ? undefined : input.value.trim()), 'f:' + path.join('.')))
    return input
  }
  const triple = (label, path, labels) => rowCol(label, labels.map((l, k) => h('span', { class: 'f3' }, h('small', { text: l }), num(`${label} ${l}`, [...path, k], {}))))
  const vec = (label, key, labels) => {
    const cur = f[key]
    const v = Array.isArray(cur) ? cur : [0, 0, 0]
    return rowCol(
      label,
      labels.map((l, k) => {
        const input = h('input', { type: 'text', id: idOf([...base, key, k]), inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', value: String(v[k]), 'aria-label': `${label} ${l}`, disabled })
        const apply = (final) => applyEdit(ctx, input, vectorEdit(r, base, key, cur, k, input.value, { final, check }), commit)
        input.addEventListener('input', () => apply(false))
        input.addEventListener('change', () => apply(true))
        return h('span', { class: 'f3' }, h('small', { text: l }), input)
      })
    )
  }

  const groups = []
  const common = [row(T('f_name'), text(T('f_name'), [...base, 'name'], T(`type_${f.type}`))), row(T('f_part'), text(T('f_part'), [...base, 'part'], T('f_part_ph'), 60))]
  if (info.op) {
    const s = sel(T('f_op'), [...base, 'op'], [['add', T('feat_add')], ['cut', T('feat_cut')], ['intersect', T('feat_intersect')]], { id: idOf([...base, 'op']) })
    if (f.op === undefined) s.value = 'add'
    s.addEventListener('change', () => commit(setAtPath(r, [...base, 'op'], s.value === 'add' ? undefined : s.value), 'f:op'))
    common.push(row(T('f_op'), s))
  }
  groups.push(h('fieldset', { class: 'fset' }, h('legend', { text: T('f_general') }), common))

  // the numbers of the step
  const fields = []
  for (const key of info.fields) {
    const path = [...base, key]
    if (key === 'size' && f.type === 'box') fields.push(triple(T('f_size'), path, ['x', 'y', 'z']))
    else if (NUMERIC.includes(key)) {
      const lk = T('f_' + (f.type === 'chamfer' && key === 'size' ? 'chamfer' : key))
      fields.push(row(lk, num(lk, path, { optional: OPTIONAL.has(key), ph: OPTIONAL.has(key) ? T('f_auto') : '' })))
      if (f.type === 'hole' && key === 'd') {
        // a metric size writes only its number into d; a typed number or expression stays and shows as "free" (nothing is matched into it)
        const series = CLEARANCE_SERIES.includes(state.holeSeries) ? state.holeSeries : DEFAULT_SERIES
        const cur = matchSize(f.d, series)
        const pick = h('select', { id: idOf([...path, 'clearance']), 'aria-label': T('f_clear'), disabled }, [h('option', { value: '', selected: cur === '', text: T('f_clear_free') }), ...CLEARANCE_SIZES.map((z) => h('option', { value: z, selected: cur === z, text: `${z} · ${clearanceFor(z, series)} mm` }))])
        pick.addEventListener('change', () => {
          const res = presetEdit(r, path, pick.value, series)
          res.kind === 'none' ? ctx.rerender() : applyEdit(ctx, pick, res, commit, false)
        })
        const ser = h('select', { id: idOf([...path, 'clearance-series']), 'aria-label': T('f_series'), disabled }, CLEARANCE_SERIES.map((k) => h('option', { value: k, selected: k === series, text: T('series_' + k) })))
        ser.addEventListener('change', () => {
          state.holeSeries = ser.value
          const res = seriesEdit(r, path, series, ser.value)
          res.kind === 'none' ? ctx.rerender() : applyEdit(ctx, ser, res, commit, false)
        })
        fields.push(row(T('f_clear'), pick, ser))
        if (cur) fields.push(h('p', { class: 'lead', text: T('f_clear_note', { size: cur, series: T('series_' + series), d: clearanceFor(cur, series) }) }))
      }
    }
    else if (key === 'depth') {
      const through = isThrough(f)
      const mode = sel(T('f_depth'), path, [['through', T('f_through')], ['blind', T('f_blind')]], { id: idOf([...path, 'mode']) })
      mode.value = through ? 'through' : 'blind'
      mode.addEventListener('change', () => commit(setAtPath(r, path, depthFor(mode.value)), 'f:depth'))
      fields.push(row(T('f_depth'), mode, through ? null : num(T('f_depth'), path)))
    } else if (key === 'profile') fields.push(...profileForm(ctx, r, [...path], f.profile, commit, num, row, sel))
    else if (key === 'counterbore' || key === 'countersink') {
      const on = f[key] && typeof f[key] === 'object'
      const cb = h('input', { type: 'checkbox', id: idOf([...path, 'on']), checked: !!on, 'aria-label': T('f_' + key), disabled })
      cb.addEventListener('change', () => commit(setAtPath(r, path, newCounter(key, cb.checked)), 'f:' + key))
      fields.push(row(T('f_' + key), cb, on ? (key === 'counterbore' ? [num(T('f_d'), [...path, 'd']), num(T('f_depth'), [...path, 'depth'])] : [num(T('f_d'), [...path, 'd']), num(T('f_angle'), [...path, 'angle'], { optional: true, ph: '90' })]) : null))
    } else if (key === 'edges') fields.push(edgesForm(ctx, r, path, f.edges ?? 'outer', commit))
    else if (key === 'open') {
      const s = sel(T('f_open'), path, SHELL_OPEN.filter((x) => x !== 'none').map((v) => [v, T('f_open_' + v)]), { id: idOf(path) })
      s.value = f.open ?? 'top'
      s.addEventListener('change', () => commit(setAtPath(r, path, s.value), 'f:open'))
      fields.push(row(T('f_open'), s))
    }
  }
  groups.push(h('fieldset', { class: 'fset' }, h('legend', { text: T('f_shape') }), fields))

  if (info.placement) {
    const place = [vec(T('f_at'), 'at', ['x', 'y', 'z']), vec(T('f_rotate'), 'rotate', ['x', 'y', 'z'])]
    if (f.positions) place.push(h('p', { class: 'lead', text: T('f_positions', { n: Array.isArray(f.positions) ? f.positions.length : '?' }) }))
    groups.push(h('fieldset', { class: 'fset' }, h('legend', { text: T('f_place') }), place))
    // pattern and mirror
    const pat = f.pattern && typeof f.pattern === 'object' ? f.pattern : null
    const kind = sel(T('f_pattern'), [...base, 'pattern', 'kind'], [['linear', T('f_linear')], ['circular', T('f_circular')]], { none: T('f_none'), id: idOf([...base, 'pattern-kind']) })
    kind.value = pat ? pat.kind : ''
    kind.addEventListener('change', () => commit(setAtPath(r, [...base, 'pattern'], newPattern(kind.value)), 'f:pattern'))
    const prow = [row(T('f_pattern'), kind)]
    if (pat && pat.kind === 'linear') {
      const p = [...base, 'pattern']
      prow.push(rowCol(T('f_count'), h('span', { class: 'f3' }, h('small', { text: 'x' }), num(T('f_count') + ' x', [...p, 'n', 0])), h('span', { class: 'f3' }, h('small', { text: 'y' }), num(T('f_count') + ' y', [...p, 'n', 1]))), rowCol(T('f_step'), h('span', { class: 'f3' }, h('small', { text: 'x' }), num(T('f_step') + ' x', [...p, 'd', 0])), h('span', { class: 'f3' }, h('small', { text: 'y' }), num(T('f_step') + ' y', [...p, 'd', 1]))))
    } else if (pat && pat.kind === 'circular') {
      const p = [...base, 'pattern']
      prow.push(row(T('f_count'), num(T('f_count'), [...p, 'n'])), row(T('f_total_angle'), num(T('f_total_angle'), [...p, 'angle'], { optional: true, ph: '360' })), rowCol(T('f_center'), h('span', { class: 'f3' }, h('small', { text: 'x' }), num(T('f_center') + ' x', [...p, 'center', 0])), h('span', { class: 'f3' }, h('small', { text: 'y' }), num(T('f_center') + ' y', [...p, 'center', 1]))))
    }
    const mirror = sel(T('f_mirror'), [...base, 'mirror'], [['x', 'x'], ['y', 'y'], ['z', 'z']], { none: T('f_none'), id: idOf([...base, 'mirror']) })
    mirror.value = f.mirror || ''
    mirror.addEventListener('change', () => commit(setAtPath(r, [...base, 'mirror'], mirror.value === '' ? undefined : mirror.value), 'f:mirror'))
    prow.push(row(T('f_mirror'), mirror))
    groups.push(h('fieldset', { class: 'fset' }, h('legend', { text: T('f_repeat') }), prow))
  }
  if (used.length) groups.push(h('p', { class: 'lead', text: T('f_uses', { names: used.join(', ') }) }))
  return h('div', { class: 'fform', id: 'fform' }, groups)
}

function profileForm(ctx, r, path, p, commit, num, row, sel) {
  const { T } = ctx
  const kinds = profileKindsFor(r.features[path[1]].type)
  const s = sel(T('f_profile'), [...path, 'kind'], kinds.map((k) => [k, T('p_' + k)]), { id: 'ff-' + [...path, 'kind'].join('-') })
  s.value = p && p.kind ? p.kind : 'rect'
  s.addEventListener('change', () => commit(setAtPath(r, path, { ...DEFAULT_PROFILE[s.value] }), 'f:profile'))
  const out = [row(T('f_profile'), s)]
  const kind = p && p.kind
  for (const k of PROFILE_KINDS[kind] || []) out.push(row(T('p_' + k), num(T('p_' + k), [...path, k], { optional: k === 'r', ph: k === 'r' ? '0' : '' })))
  if (kind === 'polygon') out.push(h('p', { class: 'lead', text: T('p_points', { n: Array.isArray(p.points) ? p.points.length : '?' }) }))
  out.push(row(T('p_offset'), num(T('p_offset'), [...path, 'offset'], { optional: true, ph: '0' })))
  return out
}

function edgesForm(ctx, r, path, current, commit) {
  const { T } = ctx
  const boxes = EDGE_RULES.map((rule) => {
    const cb = h('input', { type: 'checkbox', id: 'ff-' + path.join('-') + '-' + rule, checked: [].concat(current).includes(rule), disabled: ctx.readOnly(), 'aria-label': T('edge_' + rule) })
    cb.addEventListener('change', () => applyEdit(ctx, cb, edgeRuleEdit(r, path, current, rule, cb.checked), commit, false))
    return h('label', { class: 'echeck', title: T('edge_' + rule + '_tip') }, cb, ' ', T('edge_' + rule))
  })
  return h('div', { class: 'ffield col' }, h('span', { class: 'fl', text: T('f_edges') }), h('span', { class: 'fc wrap' }, boxes))
}
