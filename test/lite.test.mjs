// The rules of the SMALL edition (no precise kernel), in Node: a recipe that needs the precise kernel is understood but not calculated, with a notice that names
// the step, in German and English; STEP and the modifier steps are named as not included. The flag is a plain property, so this file runs the same way in the full
// tree (it switches the flag off for itself) and in the small edition's package (where it is off anyway).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { edition } from '../editor/src/edition.js'
import { parseRecipe, planRecipe, checkRecipe, RecipeError, isNotice, MODIFIER_TYPES, FEATURE_TYPES } from '../editor/src/recipe.js'
import { explain, STRINGS, t } from '../editor/src/strings.js'
import { createHandler } from '../editor/src/worker-handler.js'
import { buildPlan, resultOf } from '../editor/src/kernel-manifold.js'
import { loadManifold, buildFromText } from '../tools/lib.mjs'
import { tplText, mkRecipe } from './helpers.mjs'

const wasFull = edition.precise
edition.precise = false // the rules below are the small edition's
const root = fileURLToPath(new URL('..', import.meta.url))
const fixture = readFileSync(new URL('./fixtures/needs-precise.3dparam', import.meta.url), 'utf8')
const catching = (fn) => {
  try {
    fn()
  } catch (e) {
    return e
  }
  assert.fail('did not throw')
}

test('a recipe with a fillet or shell step is read and checked, but planning it gives the notice "noprecise" with the step', () => {
  const recipe = parseRecipe(fixture) // reading is fine: the format is the same in every edition
  const e = catching(() => planRecipe(recipe))
  assert.ok(e instanceof RecipeError)
  assert.equal(e.code, 'noprecise')
  assert.equal(e.step, 1)
  assert.deepEqual(e.args, { n: 2, type: 'fillet' })
  assert.ok(isNotice(e))
  assert.match(e.message, /fillet needs the precise kernel \(not included in this edition\)/)
})
test('each modifier step type gives the notice, whatever else is in the recipe; solids alone still plan', () => {
  for (const type of MODIFIER_TYPES) {
    const f = { fillet: { type, radius: 1 }, chamfer: { type, size: 1 }, shell: { type, thickness: 1, open: 'top' } }[type]
    const e = catching(() => planRecipe(checkRecipe(mkRecipe([{ type: 'box', size: [20, 20, 20] }, f]))))
    assert.equal(e.code, 'noprecise', type)
    assert.equal(e.args.type, type)
  }
  assert.equal(planRecipe(checkRecipe(mkRecipe([{ type: 'box', size: [20, 20, 20] }, { type: 'hole', d: 4 }]))).engine, 'mesh')
  assert.equal(planRecipe(checkRecipe(mkRecipe([{ type: 'box', size: [20, 20, 20] }], { engine: 'auto' }))).engine, 'mesh')
})
test('"engine": "precise" without a modifier step is a notice too (the recipe asks for what is not there); "mesh" with a modifier step is the notice as well (the step cannot be made here either way)', () => {
  const e = catching(() => planRecipe(checkRecipe(mkRecipe([{ type: 'box', size: [20, 20, 20] }], { engine: 'precise' }))))
  assert.equal(e.code, 'noprecise_engine')
  assert.ok(isNotice(e))
  assert.match(e.message, /"engine": "precise"/)
  const m = catching(() => planRecipe(checkRecipe(mkRecipe([{ type: 'box', size: [20, 20, 20] }, { type: 'fillet', radius: 1 }], { engine: 'mesh' }))))
  assert.equal(m.code, 'noprecise')
  assert.ok(isNotice(m), 'in this edition the step is what cannot be made, so it is the notice, not the contradiction')
})
test('a real mistake is still an error, not a notice: the first problem wins, and a missing field is reported before the kernel is considered', () => {
  const bad = checkRecipe(mkRecipe([{ type: 'box', size: [20, 20, 20] }, { type: 'hole', d: 'nope' }, { type: 'fillet', radius: 1 }]))
  const e = catching(() => planRecipe(bad))
  assert.ok(!isNotice(e) && e.step === 1, `${e.code} at ${e.step}`)
  assert.ok(!isNotice(null) && !isNotice(new Error('x')))
})
test('the notice is explained in German and English with the name of the step type, and says what to do', () => {
  const e = catching(() => planRecipe(parseRecipe(fixture)))
  const de = explain('de', e)
  assert.match(de, /^Schritt 2: Verrundung braucht den präzisen Kern \(in dieser Fassung nicht enthalten\)/)
  assert.match(de, /nimm den Schritt heraus/)
  assert.match(explain('en', e), /^feature 2: fillet needs the precise kernel \(not included in this edition\)/)
  const eng = catching(() => planRecipe(checkRecipe(mkRecipe([{ type: 'box', size: [1, 1, 1] }], { engine: 'precise' }))))
  assert.match(explain('de', eng), /„engine“.*„auto“/)
})
test('the worker (mesh kernel) answers such a recipe with the notice code, step and path, not with "internal error"', async () => {
  const M = await loadManifold()
  const h = createHandler({
    engine: 'mesh',
    load: async () => ({}),
    build(recipeObject) {
      const recipe = checkRecipe(recipeObject)
      const plan = planRecipe(recipe)
      const b = buildPlan(M, plan)
      try {
        const r = resultOf(M, b, recipe.name)
        return { plan, analysis: r.analysis, part: r.part, partList: r.partList, buildMs: 1, analyzeMs: 1, meshMs: 1, liveObjects: 0 }
      } finally {
        b.dispose()
      }
    }
  })
  const r = (await h({ id: 1, type: 'build', recipe: JSON.parse(fixture) })).reply
  assert.deepEqual([r.type, r.code, r.step, r.path], ['error', 'noprecise', 1, 'features[1]'])
  assert.deepEqual(r.args, { n: 2, type: 'fillet' })
  const ok = (await h({ id: 2, type: 'build', recipe: JSON.parse(tplText('plate')) })).reply
  assert.equal(ok.type, 'built', 'the next recipe builds as usual')
})
test('Node side: buildFromText refuses such a recipe with the notice (nothing is calculated)', async () => {
  await assert.rejects(buildFromText(fixture), (e) => e instanceof RecipeError && e.code === 'noprecise')
})
test('Node side (the small edition only): a STEP request, which asks for the precise kernel, is refused with the notice code', { skip: wasFull && 'the full edition has the kernel' }, async () => {
  await assert.rejects(buildFromText(tplText('plate'), { engine: 'precise' }), (e) => e instanceof RecipeError && e.code === 'noprecise_engine' && /not included in this edition/.test(e.message))
})
test('the texts exist in German and English: the marked menu entry, the toast, the chip, the export note, the licenses dialog line', () => {
  for (const lang of ['de', 'en']) {
    for (const k of ['feat_noprecise', 'feat_noprecise_toast', 'chip_noprecise', 'chip_noprecise_tip', 'ex_fmt_step_lite', 'ex_step_lite', 'about_precise']) assert.ok(STRINGS[lang][k], `${lang}: ${k}`)
    assert.match(t(lang, 'feat_noprecise'), lang === 'de' ? /präzisen Kern.*nicht enthalten/ : /precise kernel.*not included/)
    assert.match(t(lang, 'ex_fmt_step_lite'), lang === 'de' ? /präzisen Kern.*nicht enthalten/ : /precise kernel.*not included/)
    assert.match(t(lang, 'feat_noprecise_toast', { type: 'X' }), /^X /)
    for (const k of FEATURE_TYPES) assert.ok(STRINGS[lang]['type_' + k], `${lang}: type_${k} has a name (the toast and the notice use it)`)
  }
})
test('the pages carry the marks: the menu entry is reachable by keys (aria-disabled, not disabled), has a name with the sentence, and chooses nothing; STEP is marked and "Make copy" goes off', () => {
  const ui = readFileSync(join(root, 'editor/ui.js'), 'utf8')
  assert.match(ui, /'aria-disabled': it\.unavailable \? 'true'/)
  assert.match(ui, /'aria-label': it\.unavailable \? `\$\{it\.label\}: \$\{it\.unavailable\}`/)
  assert.match(ui, /if \(it\.unavailable\) \{[\s\S]*?it\.onUnavailable && it\.onUnavailable\(\)[\s\S]*?return\n/)
  const feat = readFileSync(join(root, 'editor/features-ui.js'), 'utf8')
  assert.match(feat, /unavailable: isModifier\(type\) && !edition\.precise \? T\('feat_noprecise'\) : ''/)
  const ex = readFileSync(join(root, 'editor/export-dialog.js'), 'utf8')
  assert.match(ex, /unavailable: lite \? T\('ex_fmt_step_lite'\) : ''/)
  assert.match(ex, /makeBtn\.disabled = kind === 'file' && format === 'step' && !edition\.precise/)
  assert.match(ex, /if \(kind === 'file' && format === 'step' && !edition\.precise\) throw/)
})
test('command line (the small edition only): a recipe that needs the precise kernel is an error with exit code 1 and names the step; STEP output is refused; solids still build', { skip: wasFull && 'the full edition builds these' }, () => {
  const cli = join(root, 'tools/3dparam.mjs')
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
  const check = run('check', join(root, 'test/fixtures/needs-precise.3dparam'))
  assert.equal(check.status, 1, check.stderr)
  assert.match(check.stderr, /fillet needs the precise kernel \(not included in this edition\)/)
  assert.match(check.stderr, /step 2/)
  const dir = mkdtempSync(join(tmpdir(), 'lite-cli-'))
  try {
    const step = run('build', join(root, 'editor/templates/plate.3dparam'), '--out', join(dir, 'plate.step'))
    assert.notEqual(step.status, 0)
    assert.match(step.stderr, /precise kernel is not included in this edition/)
    assert.ok(!existsSync(join(dir, 'plate.step')), 'nothing is written')
    const ok = run('build', join(root, 'editor/templates/plate.3dparam'), '--out', join(dir, 'plate.3mf'))
    assert.equal(ok.status, 0, ok.stderr)
    assert.ok(existsSync(join(dir, 'plate.3mf')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
