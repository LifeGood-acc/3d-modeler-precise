// Every parameter of every shipped example has an English and a German label,
// so the parameter bar never shows a raw name such as `bolt_circle`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

const dir = new URL('../examples/', import.meta.url)

test('every example parameter has an en and de label', () => {
  const files = readdirSync(dir).filter((f) => f.endsWith('.3dparam'))
  assert.ok(files.length >= 6)
  for (const f of files) {
    const doc = JSON.parse(readFileSync(new URL(f, dir), 'utf8'))
    for (const [k, p] of Object.entries(doc.params)) {
      const l = p && typeof p === 'object' ? p.label : undefined
      assert.ok(l && typeof l === 'object', `${f}: ${k} has no { en, de } label`)
      assert.ok(l.en && l.de, `${f}: ${k} lacks en or de`)
      assert.ok(l.en.length <= 80 && l.de.length <= 80, `${f}: ${k} label too long`)
    }
  }
})
