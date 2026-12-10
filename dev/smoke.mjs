// Quick look: opens a template in the harness and writes a screenshot. node dev/smoke.mjs <template> <out.png> [width] [height] [lang] [theme] [tab]
import { launch } from './cdp.mjs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const [tpl = 'plate', out = '/tmp/smoke.png', w = '1100', h = '720', lang = 'de', theme = 'light', tab = 'params'] = process.argv.slice(2)
const b = await launch({ width: +w, height: +h })
try {
  const file = resolve(here, '..', 'editor', 'templates', tpl + '.3dparam')
  await b.open(`/h/index.html?file=${encodeURIComponent(file)}&lang=${lang}&theme=${theme}`)
  await b.waitFor('window.__h && window.__h.state.build', 20000, 'first build')
  if (tab !== 'params') { await b.click(`#tab-${tab}`) }
  await new Promise((r) => setTimeout(r, 500))
  await b.shot(out)
  console.log(b.logs().join('\n'))
} finally { await b.close() }
