// Which key means what (src/keys.js): the viewers' table, the modeler's D, the switch for single-character keys (WCAG 2.1.4), typing is never a shortcut.
import test from 'node:test'
import assert from 'node:assert/strict'
import { plainKey, commandKey, VIEW_OF, ACTIONS } from '../editor/src/keys.js'
import { KEYMAP } from '../editor/shared/keymap.js'
import { readFileSync } from 'node:fs'
import { t } from '../editor/src/strings.js'

const ev = (key, extra = {}) => ({ key, target: { tagName: 'BODY' }, ...extra })

test('plain keys give the actions the viewers use (same table), D is the modeler\'s own', () => {
  assert.equal(plainKey(ev('r')), 'view_all')
  assert.equal(plainKey(ev('R')), 'view_all', 'capital R (shift or caps lock)')
  for (const [k, a] of Object.entries({ 1: 'view_iso', 2: 'view_front', 3: 'view_back', 4: 'view_left', 5: 'view_right', 6: 'view_top', 7: 'view_bottom', 8: 'view_hero' })) assert.equal(plainKey(ev(k)), a)
  assert.equal(plainKey(ev('w')), 'mesh')
  assert.equal(plainKey(ev('g')), 'grid')
  assert.equal(plainKey(ev('p')), 'panel')
  assert.equal(plainKey(ev('e')), 'export')
  assert.equal(plainKey(ev('m')), 'measure')
  assert.equal(plainKey(ev('d')), 'dims')
  assert.equal(plainKey(ev('+')), 'zoom_in')
  assert.equal(plainKey(ev('-')), 'zoom_out')
  assert.equal(plainKey(ev('f')), 'fit_selected')
  assert.equal(plainKey(ev('Escape')), 'escape')
  for (const a of Object.keys(VIEW_OF)) assert.ok(Object.values(KEYMAP).includes(a), a + ' is in the shared table')
})
test('keys the modeler does not have are not ours (studio, texture, isolate, background)', () => {
  for (const k of ['l', 't', 'b', 'i', 'x', 'Enter', ' ', 'Tab', 'ArrowUp']) assert.equal(plainKey(ev(k)), null, k)
})
test('typing is never a shortcut: text fields, number fields, areas, lists; a tick box is not typing', () => {
  for (const target of [{ tagName: 'INPUT', type: 'text' }, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }, { tagName: 'DIV', isContentEditable: true }]) {
    assert.equal(plainKey({ key: 'r', target }), null, target.tagName)
    assert.equal(plainKey({ key: 'd', target }), null, 'D in ' + target.tagName)
  }
  assert.equal(plainKey({ key: 'r', target: { tagName: 'INPUT', type: 'checkbox' } }), 'view_all')
})
test('a modifier makes it not a plain key; a held switching key does not flip back and forth (also D)', () => {
  for (const m of ['metaKey', 'ctrlKey', 'altKey']) {
    assert.equal(plainKey(ev('r', { [m]: true })), null, m)
    assert.equal(plainKey(ev('d', { [m]: true })), null, 'D with ' + m)
  }
  assert.equal(plainKey(ev('w', { repeat: true })), null)
  assert.equal(plainKey(ev('d', { repeat: true })), null)
  assert.equal(plainKey(ev('r', { repeat: true })), 'view_all', 'framing may repeat')
  assert.equal(plainKey({ key: undefined, target: { tagName: 'BODY' } }), null, 'autofill sends events without a key')
  assert.equal(plainKey(ev('r', { isComposing: true })), null)
})
test('single keys off (WCAG 2.1.4): every character key is silent; Escape and ⌘ commands are not single keys and stay', () => {
  for (const k of ['r', '1', '8', 'w', 'g', 'p', 'e', 'm', 'd', 'f', '+', '-']) assert.equal(plainKey(ev(k), { singleKeys: false }), null, k)
  assert.equal(plainKey(ev('Escape'), { singleKeys: false }), 'escape')
  assert.equal(commandKey(ev('z', { metaKey: true })), 'undo')
})
test('commands: ⌘/Ctrl Z, ⇧Z, Y, S; a text area keeps its own undo; nothing without a modifier', () => {
  assert.equal(commandKey(ev('z', { metaKey: true })), 'undo')
  assert.equal(commandKey(ev('Z', { ctrlKey: true, shiftKey: true })), 'redo')
  assert.equal(commandKey(ev('y', { ctrlKey: true })), 'redo')
  assert.equal(commandKey(ev('s', { metaKey: true })), 'save')
  assert.equal(commandKey({ key: 'z', metaKey: true, target: { tagName: 'TEXTAREA' } }), null)
  assert.equal(commandKey(ev('z')), null)
  assert.equal(commandKey(ev('z', { metaKey: true, altKey: true })), null)
})
test('a REAL KeyboardEvent (key, target, modifiers are getters on the prototype): D in a text field or with a modifier is not a shortcut', () => {
  // review of 0.9.0: copying the event with a spread lost these fields, so D typed in the recipe text switched the dimensions
  class FakeKey {
    constructor(init) {
      this._ = init
    }
    get key() { return this._.key }
    get target() { return this._.target }
    get metaKey() { return !!this._.metaKey }
    get ctrlKey() { return !!this._.ctrlKey }
    get altKey() { return !!this._.altKey }
    get shiftKey() { return !!this._.shiftKey }
    get repeat() { return !!this._.repeat }
    get isComposing() { return false }
  }
  assert.equal(plainKey(new FakeKey({ key: 'd', target: { tagName: 'TEXTAREA' } })), null)
  assert.equal(plainKey(new FakeKey({ key: 'd', target: { tagName: 'INPUT', type: 'text' } })), null)
  assert.equal(plainKey(new FakeKey({ key: 'd', target: { tagName: 'BODY' }, ctrlKey: true })), null)
  assert.equal(plainKey(new FakeKey({ key: 'd', target: { tagName: 'BODY' }, repeat: true })), null)
  assert.equal(plainKey(new FakeKey({ key: 'd', target: { tagName: 'BODY' } })), 'dims')
  assert.equal(plainKey(new FakeKey({ key: 'w', target: { tagName: 'TEXTAREA' } })), null)
})
test('every action keys.js can answer with is carried out by runAction in app.js (and the other way round)', () => {
  const app = readFileSync(new URL('../editor/app.js', import.meta.url), 'utf8')
  const body = app.slice(app.indexOf('function runAction'), app.indexOf("document.addEventListener('keydown'"))
  for (const a of ACTIONS) if (!(a in VIEW_OF)) assert.ok(body.includes(`'${a}'`), `runAction does not handle ${a}`)
  assert.ok(body.includes('VIEW_OF'))
  for (const m of body.matchAll(/action === '(\w+)'/g)) assert.ok(ACTIONS.includes(m[1]), `runAction handles ${m[1]}, which keys.js never gives`)
})
test('the shortcut list names exactly the keys the code answers, the same rows in German and English', () => {
  const rows = (lang) => t(lang, 'keys_list').map(([k]) => k)
  assert.deepEqual(rows('de').filter((k) => /^[A-Z0-9+]/.test(k) && !/⌘|↑/.test(k)), ['R', '1 – 8', '+ / −', 'M', 'D', 'F', 'W', 'G', 'P', 'E', 'Esc'])
  assert.deepEqual(rows('en').filter((k) => /^[A-Z0-9+]/.test(k) && !/⌘|↑/.test(k)), ['R', '1 – 8', '+ / −', 'M', 'D', 'F', 'W', 'G', 'P', 'E', 'Esc'])
  assert.equal(rows('de').length, rows('en').length)
  for (const lang of ['de', 'en']) assert.ok(t(lang, 'keys_single').length > 10 && t(lang, 'keys_single_note').length > 10 && t(lang, 'keys_off_now').length > 10)
})
