// Shared by the tests: the templates as text or parsed, a recipe maker, and a relative-tolerance comparison (one copy instead of six).
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { parseRecipe } from '../editor/src/recipe.js'

/** The text of a template file, e.g. tplText('plate'). */
export const tplText = (name) => readFileSync(new URL(`../editor/templates/${name}.3dparam`, import.meta.url), 'utf8')
/** The same, parsed and checked. */
export const tpl = (name) => parseRecipe(tplText(name))
/** A recipe object from steps (and parameters), engine optional. */
export const mkRecipe = (features, { params = {}, engine, ...extra } = {}) => ({ format: '3dparam', version: 1, params, ...(engine ? { engine } : {}), features, ...extra })
/** |a - b| within `rel` of b (plus a hair for zero). */
export const near = (a, b, rel = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= Math.abs(b) * rel + 1e-9, `${what} ${a} vs ${b}`)
