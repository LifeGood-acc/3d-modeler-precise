// Public texts are English only (owner's decision, 10.12.2026, item 1157): README, CHANGELOG, docs, the manifest and the comments of the
// shipped code. German interface terms may be quoted in italics; the interface's translation files are not public prose and stay German.
// Counter-probe: the state before item 1157 (German introduction in the README, German lines in the CHANGELOG) is red.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkRepo, checkText, germanReason, kindOf } from '../dev/english-check.mjs'
import { edition } from '../editor/src/edition.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// The published main of each of the three plugin repositories before item 1157 (STEP Viewer 3D, 3D Model Viewer, 3D Modeler).
const BEFORE = ['a71364b', '52d5f4e', 'cbb7aa4']

test('every public text of this repository is English', () => {
  const found = checkRepo(root)
  assert.deepEqual(found.map(x => `${x.file}:${x.line}: ${x.reason}`), [])
})

// the precise release (dev/make-precise.mjs) starts its own history without these commits; the counter-probe runs in the small edition's repository
const preciseWithoutHistory = edition.precise && !BEFORE.some(c => spawnSync('git', ['cat-file', '-e', `${c}^{commit}`], { cwd: root }).status === 0)
test('counter-probe: the published state before item 1157 is red, the German introduction of the README among the findings', { skip: preciseWithoutHistory && 'precise release without the history of the small edition' }, () => {
  const have = BEFORE.filter(c => spawnSync('git', ['cat-file', '-e', `${c}^{commit}`], { cwd: root }).status === 0)
  assert.equal(have.length, 1, 'exactly one of the pinned commits is in this repository')
  const c = have[0]
  const files = execFileSync('git', ['ls-tree', '-r', '--name-only', c], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => f && kindOf(f))
  const found = files.flatMap(f => checkText(f, execFileSync('git', ['show', `${c}:${f}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 })).map(x => ({ file: f, ...x })))
  assert.ok(found.some(x => x.file === 'README.md'), JSON.stringify(found))
  assert.ok(found.length >= 2, JSON.stringify(found))
})

test('the rule: German sentences are found, English with quoted German interface terms is not', () => {
  // German (the old lines, shortened)
  assert.ok(germanReason('Öffne eine STEP- oder STP-Datei in Orca, um Baugruppen zu untersuchen.'))
  assert.ok(germanReason('- Bauteilbaum (Deutsch): mit offener Liste ist der Baum nie kürzer als seine Symbolspalte'))
  assert.ok(germanReason('Erstelle ein Bauteil aus einer Rezeptdatei oder starte mit einer Vorlage.'))
  assert.ok(germanReason('Das Plugin arbeitet offline und braucht keine Rechte.'), 'German without umlauts')
  assert.ok(germanReason('its German word is „Vergleich“: before'), 'German quote mark')
  assert.ok(germanReason('the button "Schräg" in the menu'), 'a German term in plain quotes, not italics')
  assert.ok(germanReason('*Das Plugin arbeitet offline und braucht keine Rechte.*'), 'a whole German sentence in italics (review 1157)')
  // English
  assert.equal(germanReason('*Save parts list (CSV)* in the *Model* card saves assembly path, part name and quantity.'), '')
  assert.equal(germanReason('- **"Diagonal"** instead of *Schräg* (German interface): the button.'), '')
  assert.equal(germanReason('the slider *Kleine Teile ausblenden* (*Hide small parts*) hides parts in the view only'), '')
  assert.equal(germanReason('A label in a recipe: `{ "en": "Length", "de": "Länge" }`.'), '')
  assert.equal(germanReason('Do not let the die cast part fall; it is fine for a test.'), '')
})

test('which files are looked at: prose and shipped comments, never the translation or vendored files', () => {
  for (const f of ['README.md', 'CHANGELOG.md', 'docs/REPOSITORY.md', 'orca-plugin.json', 'package.json', 'editor/lib.js']) assert.ok(kindOf(f), f)
  for (const f of ['editor/shared/chrome-strings.js', 'editor/src/strings.js', 'editor/src/strings-edition.js',
    'licenses/LGPL-2.1.txt', 'THIRD_PARTY_NOTICES.md', 'node_modules/x/README.md', 'test/lib.test.mjs']) assert.equal(kindOf(f), null, f)
  // every vendored file of this repository (read from Git, so that no path of another repository is named here)
  const vendored = execFileSync('git', ['ls-files', 'editor/vendor'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
  assert.ok(vendored.length > 0)
  for (const f of vendored) assert.equal(kindOf(f), null, f)
  assert.equal(kindOf('tools/x.mjs'), 'comments')
  // in shipped code only comments count: a German string of the language table passes, a German comment does not
  assert.deepEqual(checkText('editor/x.js', "const de = { surface: 'Fläche wird gezeigt und bleibt' }\n"), [])
  assert.equal(checkText('editor/x.js', '// Werte nach der Tabelle, übermittelt am Montag\nconst a = 1\n').length, 1)
  assert.equal(checkText('editor/x.js', '/**\n * Die Fläche wird nicht geändert.\n */\n').length, 1)
  // in Markdown, code blocks are not prose; the "de" entries of a manifest are translations
  assert.deepEqual(checkText('README.md', '```\nÖffne die Datei und prüfe sie\n```\n'), [])
  assert.deepEqual(checkText('orca-plugin.json', '{ "title": { "en": "Plate", "de": "Platte mit Löchern" } }\n'), [])
})

test('the check is part of the privacy check in dev/ and runs there', () => {
  const sh = readFileSync(join(root, 'dev/privacy-check.sh'), 'utf8')
  assert.match(sh, /node dev\/english-check\.mjs/)
  const r = spawnSync('node', ['dev/english-check.mjs'], { cwd: root, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
})
