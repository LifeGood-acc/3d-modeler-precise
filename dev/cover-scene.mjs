import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// Use the resolved fillet for both the label and the point on the visible outside corner.
export function enclosureCallout(plan) {
  const [blank, fillet, chamfer, pocket, holes] = plan.steps
  if (plan.engine !== 'precise' || blank?.type !== 'box' ||
      fillet?.type !== 'fillet' || !fillet.shape.edges.includes('parallel-z') ||
      chamfer?.type !== 'chamfer' || !chamfer.shape.edges.includes('top') ||
      pocket?.type !== 'extrude' || pocket.op !== 'cut' || !(pocket.shape.profile.r > 0) ||
      holes?.type !== 'hole' || !holes.shape.counterbore || holes.placements.length !== 4) {
    throw new Error('The Precise cover needs a rounded, chamfered enclosure with a milled pocket and four counterbored screw holes.')
  }
  const [length, width, height] = blank.shape.size
  const radius = fillet.shape.radius
  const inset = radius * (1 - Math.SQRT1_2)
  return {
    label: `R${radius} mm`,
    point: [-length / 2 + inset, -width / 2 + inset, height - 2 * chamfer.shape.size],
    rimBase: height - chamfer.shape.size
  }
}

export default {
  file: join(plugin, 'examples', 'milled-enclosure.3dparam'),
  theme: 'dark',
  ready: 'window.__h?.state?.build || window.__h?.state?.buildError',
  frame: {
    firstLine: '3D',
    secondLine: 'Modeler',
    badge: 'PRECISE',
    badgeColor: '#f2b13c',
    glow: 'rgba(242,150,50,.13)'
  }
}
