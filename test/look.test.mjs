// The look of the preview as data (src/look.js): defaults, saved preferences, the words of the Surface button.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LOOK_DEFAULTS, lookFromPrefs, lookToPrefs, surfaceKeys, lookChanged, nextLook, lookMenuItems, LOOK_ROWS } from '../editor/src/look.js'
import { prefsFromStore, TABS } from '../editor/src/prefs.js'
import { t } from '../editor/src/strings.js'

test('defaults: Surface, edges on, grid on, no overhang colours', () => {
  assert.deepEqual(lookFromPrefs({}), { mesh: false, edges: true, grid: true, overhang: false, meshOver: false, dims: true })
  assert.deepEqual(lookFromPrefs(null), LOOK_DEFAULTS)
})
test('preferences: only booleans are taken; the old `overhang` name still works; a round trip keeps everything', () => {
  assert.deepEqual(lookFromPrefs({ mesh: true, edges: 'no', grid: 0, overhang: true, tab: 'check' }), { mesh: true, edges: true, grid: true, overhang: true, meshOver: false, dims: true })
  const look = { mesh: true, edges: false, grid: false, overhang: true, meshOver: true, dims: false }
  assert.deepEqual(lookFromPrefs(lookToPrefs(look)), look)
})
test('the Surface button names the STATE, the tip names the goal and the key (both languages)', () => {
  for (const lang of ['de', 'en']) {
    const s = surfaceKeys(false)
    const m = surfaceKeys(true)
    assert.notEqual(t(lang, s.label), t(lang, m.label))
    assert.match(t(lang, s.tip), new RegExp(t(lang, m.label)), 'the Surface tip names Mesh as the goal')
    assert.match(t(lang, m.tip), new RegExp(t(lang, s.label)), 'the Mesh tip names Surface as the goal')
    for (const k of [s, m]) assert.match(t(lang, k.tip), /\(W\)/)
    assert.ok(t(lang, s.aria).includes(t(lang, s.label)) && t(lang, m.aria).includes(t(lang, m.label)))
  }
  assert.equal(t('de', 'surface_solid'), 'Fläche')
  assert.equal(t('de', 'surface_mesh'), 'Mesh')
})
test('lookChanged: only a difference from the default makes "Default" useful', () => {
  assert.equal(lookChanged(LOOK_DEFAULTS), false)
  assert.equal(lookChanged({ ...LOOK_DEFAULTS, grid: false }), true)
})
test('saved preferences: anything but a plain object with known keys falls back (a primitive once made `prefs.tab = ...` throw)', () => {
  for (const bad of ['"x"', '5', 'true', '[1]', 'null', '{broken', '', undefined, '"tab"']) assert.deepEqual(prefsFromStore(bad), {}, String(bad))
  assert.deepEqual(prefsFromStore('{"tab":"zzz","dims":"yes","panel":false,"mesh":1,"edges":false,"evil":{"__proto__":1}}'), { panel: false, edges: false })
  for (const tab of TABS) assert.equal(prefsFromStore(JSON.stringify({ tab })).tab, tab)
  const saved = { tab: 'measure', dims: false, panel: true, singleKeys: false, mesh: true, edges: false, grid: true, overhang: true, meshOver: true }
  assert.deepEqual(prefsFromStore(JSON.stringify(saved)), saved)
  assert.deepEqual(lookFromPrefs(prefsFromStore('{"mesh":true}')), { ...LOOK_DEFAULTS, mesh: true })
})

test('nextLook takes only known keys with booleans and leaves the rest', () => {
  const look = { ...LOOK_DEFAULTS }
  assert.deepEqual(nextLook(look, { grid: false, bogus: true, edges: 'x', mesh: 1 }), { ...LOOK_DEFAULTS, grid: false })
  assert.deepEqual(nextLook(look, null), look)
  assert.notEqual(nextLook(look, {}), look, 'a new object, the old look is not changed')
})
test('the Appearance menu: one sentence, a tick per row, and "Default" goes off exactly when nothing differs (both languages)', () => {
  for (const lang of ['de', 'en']) {
    const T = (k) => t(lang, k)
    let look = { ...LOOK_DEFAULTS }
    const set = (p) => (look = nextLook(look, p))
    const items = lookMenuItems(T, () => look, set)
    assert.equal(items[0].note, T('look_lead'))
    const rows = items.filter((i) => i.check !== undefined)
    assert.deepEqual(rows.map((r) => r.label), LOOK_ROWS.map((r) => T(r.text)))
    const def = items.at(-1)
    assert.equal(def.label, T('look_default'))
    assert.equal(def.disabled(), true, 'nothing differs: Default is off')
    rows[0].onSelect(false) // edges off
    assert.equal(look.edges, false)
    assert.equal(def.disabled(), false, 'something differs: Default is on')
    rows[1].onSelect(true)
    assert.equal(look.meshOver, true)
    def.onSelect()
    assert.deepEqual(look, LOOK_DEFAULTS)
    assert.equal(def.disabled(), true, 'back to the default: off again')
  }
  assert.ok(!LOOK_ROWS.some((r) => r.id === 'mesh'), 'Surface/Mesh is the button, not a row (one place per function)')
})
