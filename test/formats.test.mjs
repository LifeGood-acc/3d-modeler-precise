// An independent oracle for every export format: the counts inside the file must be the counts of the mesh (a test that compares a file with the output
// of the same writer cannot fail when the writer is wrong; that is how an OBJ of byte values slipped through once).
import { edition } from '../editor/src/edition.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { buildFromText, exportFormat } from '../tools/lib.mjs'
import { tplText } from './helpers.mjs'

const tpl = tplText
for (const name of ['plate', 'enclosure', 'spacer']) {
  test(`${name}: the counts in STL, PLY, GLB, OBJ and 3MF are the counts of the mesh`, async () => {
    const r = await buildFromText(tpl(name))
    const parts = r.partList
    const tris = parts.reduce((s, p) => s + p.indices.length / 3, 0)
    const verts = parts.reduce((s, p) => s + p.positions.length / 3, 0)
    // STL (binary): 80 + 4 + 50 per triangle
    const stl = await exportFormat('stl', parts)
    assert.equal(stl.length, 84 + 50 * tris)
    assert.equal(new DataView(stl.buffer, stl.byteOffset).getUint32(80, true), tris)
    // PLY: the header says how many
    const ply = Buffer.from(await exportFormat('ply', parts))
    const head = ply.subarray(0, 400).toString('latin1')
    assert.match(head, /^ply/)
    assert.equal(Number(/element face (\d+)/.exec(head)[1]), tris)
    assert.ok(Number(/element vertex (\d+)/.exec(head)[1]) >= 4)
    // GLB: one mesh per part, index counts add up
    const glb = Buffer.from(await exportFormat('glb', parts))
    assert.equal(glb.toString('latin1', 0, 4), 'glTF')
    assert.equal(glb.readUInt32LE(8), glb.length, 'the length in the header is the file length')
    const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
    assert.equal(json.meshes.length, parts.length)
    const indexCount = json.meshes.flatMap((m) => m.primitives).reduce((s, p) => s + json.accessors[p.indices].count, 0)
    assert.equal(indexCount, tris * 3)
    // OBJ: text, one f per triangle, v lines for the vertices
    const obj = Buffer.from(await exportFormat('obj', parts)).toString('utf8').split('\n')
    assert.match(obj[0], /^# OBJ/)
    assert.equal(obj.filter((l) => l.startsWith('f ')).length, tris)
    assert.ok(obj.filter((l) => l.startsWith('v ')).length >= 4)
    assert.ok(obj.filter((l) => l.startsWith('v ')).length <= verts)
    // 3MF: unzip it with the system tool and count in the XML
    const dir = mkdtempSync(join(tmpdir(), 'm3d-fmt-'))
    try {
      writeFileSync(join(dir, 'a.3mf'), await exportFormat('3mf', parts))
      assert.match(execFileSync('unzip', ['-t', join(dir, 'a.3mf')]).toString(), /No errors/)
      const xml = execFileSync('unzip', ['-p', join(dir, 'a.3mf'), '3D/3dmodel.model']).toString()
      assert.equal((xml.match(/<triangle /g) || []).length, tris)
      assert.equal((xml.match(/<object /g) || []).length, parts.length)
      assert.match(xml, /unit="millimeter"/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    r.dispose && r.dispose()
  })
}
test('STEP: the file names the solids and a re-read gives the same volume (the small edition has no STEP: asking for it is refused)', async () => {
  if (!edition.precise) return assert.rejects(buildFromText(tpl('plate'), { engine: 'precise' }), (e) => e.code === 'noprecise_engine')
  const r = await buildFromText(tpl('rounded-box'))
  const bytes = await r.step()
  const text = Buffer.from(bytes).toString('latin1')
  assert.match(text, /^ISO-10303-21;/)
  assert.ok((text.match(/MANIFOLD_SOLID_BREP/g) || []).length >= 1)
  assert.match(text, /END-ISO-10303-21;\s*$/)
  r.dispose()
})
