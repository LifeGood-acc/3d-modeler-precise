// The Check tab: what a 3D printer would see (watertight, size, volume, weight, wall, overhang) and the limits that can be changed.
// ctx: { state, T, fmt, prefs, savePrefs, view, readOnly(), commit(recipe, group) }
import { isNotice } from './src/recipe.js'
import { h, fill } from './ui.js'
import { printLimitEdit } from './src/form-logic.js'
import { wallScanVerdict } from './src/thickness.js'

const MATERIALS = [
  ['PLA', 1.24],
  ['PETG', 1.27],
  ['ABS', 1.04],
  ['Nylon', 1.14],
  ['Resin', 1.1]
]

function density(state) {
  const p = (state.recipe && state.recipe.print) || {}
  const preset = MATERIALS.find(([n]) => n === p.material)
  return { material: p.material || 'PLA', density: p.density ?? (preset ? preset[1] : 1.24) }
}
export function renderCheck(pane, ctx) {
  const { state, T, fmt } = ctx
  const r = state.recipe
  if (!r || !state.build) return fill(pane, h('p', { class: 'lead', text: state.buildError ? T(isNotice(state.buildError) ? 'check_noprecise' : 'check_wait') : T('chip_busy') }))
  const a = state.build.analysis
  const { material, density: rho } = density(state)
  const minWall = (r.print && r.print.minWall) ?? 1.2
  const angleLimit = (r.print && r.print.overhang) || 45
  const oh = state.overhang
  const th = state.thin
  const wallCurrent = ctx.wallCurrent ? ctx.wallCurrent() : true
  const stale = th && (!wallCurrent || state.thinRev !== state.build.rev)
  const phase = wallCurrent ? state.wall?.phase : undefined
  const wallVerdict = wallScanVerdict(th)
  const wallMark = wallVerdict === 'warning' ? ' ⚠' : wallVerdict === 'clear' ? ' ✓' : ''
  const wallCell = th ? (wallVerdict === 'unknown' ? '–' : fmt(th.min, 2) + ' mm' + wallMark) + (stale ? ' · ' + T('wall_previous') : '') : '–'
  const wallNote = { unknown: 'wall_no_sample', warning: 'wall_hint', some: 'wall_some', clear: 'wall_ok' }[wallVerdict]
  const row = (k, v, cls = '') => h('tr', {}, h('td', { text: k }), h('td', { class: cls, text: v }))
  // the weight is the volume times a density the person picks (a material list), not a measurement: the mark says so, like the estimate of the STEP viewer
  const weightRow = (k, v, mark, tip) => h('tr', { id: 'c-weight-row' }, h('td', { text: k }), h('td', { title: tip }, h('span', { class: 'tag est', text: mark, title: tip }), ' ', h('span', { id: 'c-weight', text: v })))
  const matSel = h('select', { id: 'c-material', 'aria-label': T('material'), disabled: ctx.readOnly() }, [...MATERIALS.map(([n]) => h('option', { value: n, selected: n === material, text: n })), MATERIALS.some(([n]) => n === material) ? null : h('option', { value: material, selected: true, text: material })])
  matSel.addEventListener('change', () => {
    const preset = MATERIALS.find(([n]) => n === matSel.value)
    if (!preset || !state.recipe) return
    ctx.commit({ ...state.recipe, print: { ...(state.recipe.print || {}), material: preset[0], density: preset[1] } }, 'print')
  })
  const wallIn = h('input', { id: 'c-minwall', type: 'text', inputmode: 'decimal', value: String(minWall), title: T('wall_limit_tip'), 'aria-label': T('wall_limit'), disabled: ctx.readOnly() })
  wallIn.addEventListener('change', () => {
    const res = printLimitEdit(state.recipe, 'minWall', wallIn.value)
    if (res.kind === 'commit') ctx.commit(res.recipe, res.group)
    else wallIn.value = String(minWall)
  })
  const overhangIn = h('input', { id: 'c-overhang', type: 'text', inputmode: 'decimal', value: String(angleLimit), title: T('overhang_limit_tip'), 'aria-label': T('overhang_limit'), disabled: ctx.readOnly() })
  overhangIn.addEventListener('change', () => {
    const res = printLimitEdit(state.recipe, 'overhang', overhangIn.value)
    if (res.kind === 'commit') ctx.commit(res.recipe, res.group)
    else overhangIn.value = String(angleLimit)
  })
  fill(pane,
    h('p', { class: 'lead', text: T('check_lead') }),
    h(
      'table',
      { class: 'kv' },
      h(
        'tbody',
        {},
        row(T('c_watertight'), a.watertight ? T('c_yes') : T('c_no'), a.watertight ? 'good' : 'badc'),
        row(T('c_size'), a.size_mm.map((v) => fmt(v, 2)).join(' × ') + ' mm'),
        row(T('c_volume'), fmt(a.volume_mm3 / 1000, 2) + ' cm³'),
        weightRow(T('c_weight', { material, density: fmt(rho, 2) }), '≈ ' + fmt((a.volume_mm3 / 1000) * rho, 1) + ' g', T('c_estimate'), T('c_weight_tip')),
        row(T('c_parts'), String(a.parts)),
        row(T('c_holes'), String(a.holes_genus)),
        row(T('c_tris'), String(a.triangles)),
        row(T('c_engine'), T(state.build.engine === 'precise' ? 'c_engine_precise' : 'c_engine_mesh')),
        row(T('c_wall'), wallCell, stale ? '' : wallVerdict === 'warning' ? 'warnc' : wallVerdict === 'clear' ? 'good' : ''),
        row(T('c_overhang', { angle: angleLimit }), oh ? `${fmt(oh.area_mm2 / 100, 2)} cm² (${fmt(oh.fraction * 100, 1)} %)` : '–', oh && oh.fraction > 0.01 ? 'warnc' : 'good')
      )
    ),
    a.perPart ? partsBlock(a.perPart, ctx) : null,
    ctx.fitBlock ? ctx.fitBlock() : null,
    ctx.listBlock ? ctx.listBlock(rho) : null,
    ctx.wallAction ? h('div', { class: 'row' },
      h('button', { type: 'button', id: 'c-wall-action', disabled: !wallCurrent, text: T(phase === 'running' ? 'wall_cancel' : phase === 'done' ? 'wall_repeat' : 'wall_start'), onclick: ctx.wallAction }),
      h('span', { id: 'c-wall-status', role: 'status', text: phase === 'running' ? T('c_wall_wait') : phase ? T('wall_' + phase) : '' }),
      phase === 'running' ? h('progress', { id: 'c-wall-progress', 'aria-label': T('c_wall_wait'), max: state.wall.total, value: state.wall.done }) : null
    ) : null,
    wallNote && !stale ? h('div', { class: 'note-box' + (wallVerdict === 'warning' ? ' warn' : ''), text: T(wallNote, { min: fmt(minWall, 2) }) }) : null,
    h('div', { class: 'field' }, h('label', { for: 'c-minwall', text: T('wall_limit') }), wallIn),
    h('div', { class: 'field' }, h('label', { for: 'c-material', text: T('material') }), matSel),
    oh ? h('div', { class: 'note-box' + (oh.fraction > 0.01 ? ' warn' : ''), text: oh.fraction > 0.01 ? T('overhang_hint', { area: fmt(oh.area_mm2 / 100, 2), pct: fmt(oh.fraction * 100, 1), angle: angleLimit }) : T('overhang_none', { angle: angleLimit }) }) : null,
    h('p', { class: 'lead', text: T('overhang_where') }),
    h('div', { class: 'field' }, h('label', { for: 'c-overhang', text: T('overhang_limit') }), overhangIn),
    h('p', { class: 'lead mono', text: `${fmt(state.build.buildMs, 0)} + ${fmt(state.build.analyzeMs, 0)} ms` })
  )
}

/** Several parts: a list of buttons (choose one: it turns blue in the view) and the card of the chosen part. */
function partsBlock(parts, ctx) {
  const { state, T, fmt } = ctx
  const sel = state.selectedPart
  const rows = parts.map((p, i) =>
    h('button', { type: 'button', class: 'part-row', id: 'part-row-' + i, dataset: { part: String(i) }, 'aria-pressed': String(i === sel), title: T('part_pick', { name: p.name }), onclick: () => ctx.selectPart(i) }, h('span', { text: p.name }), h('small', { text: p.size_mm.map((v) => fmt(v, 1)).join(' × ') + ' mm · ' + fmt(p.volume_mm3 / 1000, 2) + ' cm³' }))
  )
  const p = parts[sel]
  const card = p
    ? h(
        'div',
        { class: 'part-card', id: 'part-card', role: 'group', 'aria-label': T('part_card_title', { name: p.name }) },
        h('b', { text: T('part_card_title', { name: p.name }) }),
        h('table', { class: 'kv' }, h('tbody', {}, h('tr', {}, h('td', { text: T('c_size') }), h('td', { text: p.size_mm.map((v) => fmt(v, 2)).join(' × ') + ' mm' })), h('tr', {}, h('td', { text: T('c_volume') }), h('td', { text: fmt(p.volume_mm3 / 1000, 2) + ' cm³' })), h('tr', {}, h('td', { text: T('part_tris') }), h('td', { text: String(p.triangles) })), h('tr', {}, h('td', { text: T('c_watertight') }), h('td', { text: p.watertight ? T('c_yes') : T('c_no'), class: p.watertight ? 'good' : 'badc' })))),
        h('div', { class: 'row' }, h('button', { type: 'button', id: 'b-part-fit', text: T('part_fit'), onclick: () => ctx.fitPart(sel) }), h('button', { type: 'button', id: 'b-part-clear', text: T('part_clear'), onclick: () => ctx.selectPart(sel) }))
      )
    : h('p', { class: 'lead', id: 'part-hint', text: T('part_card_none') })
  return h('div', { role: 'group', 'aria-label': T('c_parts_list'), id: 'parts-block' }, ...rows, card)
}
