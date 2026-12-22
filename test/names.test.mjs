// Item 1221: the four plugins 3D Modeler, 3D Modeler Precise, 3D Model Viewer and STEP Viewer 3D can be installed at the same time.
// Orca shows these titles as they are: an editor's title in the view toggle above a file, a panel's title on its sidebar tab, a new file's title
// in the + menu. SIBLINGS holds the titles of the other three plugins as released together with this version; when one of them changes a title,
// update the list here too.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
const SIBLINGS = {
  "3D Modeler": {
    "newFiles": [
      "3D Modeler (small): Plate with holes",
      "3D Modeler (small): Angle bracket",
      "3D Modeler (small): Enclosure with lid",
      "3D Modeler (small): Enclosure, put together",
      "3D Modeler (small): Spacer",
      "3D Modeler (small): Gear blank",
      "3D Modeler (small): Bolt-circle flange"
    ],
    "editors": [
      "3D Modeler"
    ],
    "panels": [
      "3D Modeler"
    ]
  },
  "3D Model Viewer": {
    "newFiles": [
      "3D Viewer (drop a model)"
    ],
    "editors": [
      "3D Viewer",
      "3D Viewer (text)"
    ],
    "panels": [
      "3D Viewer"
    ]
  },
  "STEP Viewer 3D": {
    "newFiles": [
      "STEP Viewer (drop a model)"
    ],
    "editors": [
      "STEP Viewer"
    ],
    "panels": [
      "STEP Viewer"
    ]
  }
}
const own = {
  newFiles: (manifest.contributes.newFiles ?? []).map((n) => n.title),
  editors: (manifest.contributes.customEditors ?? []).map((e) => e.title),
  panels: (manifest.contributes.panels ?? []).map((p) => p.title)
}

test('titles of new files, editors and panels are unique within this plugin', () => {
  for (const [kind, list] of Object.entries(own)) assert.equal(new Set(list).size, list.length, `${kind}: ${list.join(', ')}`)
})

test('no title repeats one of the sibling plugins, so nothing is listed twice when all four are installed', () => {
  for (const [name, theirs] of Object.entries(SIBLINGS)) {
    for (const kind of Object.keys(own)) {
      for (const title of own[kind]) assert.ok(!theirs[kind].includes(title), `${kind} "${title}" is also in ${name}`)
    }
  }
})

test('no editor or panel is called only "3D" or "STEP"', () => {
  for (const title of [...own.editors, ...own.panels]) assert.ok(!/^(3D|STEP)$/.test(title), title)
})

test('editors that open the same file extension can be told apart in the view toggle', () => {
  const editors = manifest.contributes.customEditors ?? []
  for (const a of editors) {
    for (const b of editors) {
      if (a !== b && a.extensions.some((x) => b.extensions.includes(x))) assert.notEqual(a.title, b.title, `${a.id} and ${b.id}`)
    }
  }
})

test('the templates are named as the Precise edition, so the + menu tells them from the small edition', () => {
  for (const title of own.newFiles) assert.match(title, /^3D Modeler Precise: /, title)
})
