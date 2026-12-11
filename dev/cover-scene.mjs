// The scene of the catalog cover (dev/make-cover.mjs, docs/COVER.md): the soap-dish example (fillets, shell, chamfer: the precise kernel)
// on the dark theme, zoomed in two wheel steps; the frame carries the amber PRECISE badge.
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export default {
  file: async () => join(plugin, 'examples', 'soap-dish.3dparam'),
  theme: 'dark',
  ready: 'window.__h && window.__h.state.build',
  async steps(b, sleep) {
    await b.zoom(2, 80)
    await sleep(800)
  },
  frame: {
    icon: 'editor/icon.png',
    name: '3D Modeler Precise',
    badge: 'PRECISE',
    b: '#f2b13c',
    tag: 'Fillets, chamfers and shells with the OpenCascade kernel, STEP export',
    a1: 'rgba(242,150,50,.5)',
    a2: 'rgba(200,70,120,.35)'
  }
}
