// The message protocol of both calculation workers as one plain function, so Node can test it (the workers only load their kernel and pass
// messages through). A kernel supplies: { engine, load(): Promise<info>, build(recipe): { part, analysis, plan, buildMs, analyzeMs, meshMs, liveObjects },
// release?(), step?(): Promise<Uint8Array> }.
//   in : { id, type: 'init' } | { id, type: 'build', recipe } | { id, type: 'thin', minWall } | { id, type: 'step' }
//   out: { reply, transfer? } where reply is { id, type: 'ready' | 'built' | 'thinned' | 'stepped' | 'error', ... }
import { RecipeError } from './recipe.js'
import { wallScan } from './kernel-manifold.js'

export function errorReply(id, e) {
  const known = e instanceof RecipeError
  return { id, type: 'error', message: known ? String(e.message).slice(0, 300) : 'internal error', step: known ? e.step : -1, path: known ? e.path : '', code: known ? e.code : 'internal', args: known ? e.args : {} }
}

export function createHandler(kernel) {
  let last = null // the part of the last build (for the wall scan)
  return async function handle(data) {
    const { id, type } = data
    try {
      const load = await kernel.load()
      if (type === 'init') return { reply: { id, type: 'ready', engine: kernel.engine, load } }
      if (type === 'build') {
        kernel.release && kernel.release()
        last = null
        const r = await kernel.build(data.recipe)
        last = r.part
        const steps = r.plan.steps.map((s) => ({ index: s.index, type: s.type, name: s.name, part: s.part, op: s.op, shape: s.shape.kind, instances: s.placements.length }))
        return { reply: { id, type: 'built', engine: kernel.engine, buildMs: r.buildMs, analyzeMs: r.analyzeMs, meshMs: r.meshMs, liveObjects: r.liveObjects, analysis: r.analysis, params: r.plan.params, steps, holeReferences: r.holeReferences, part: r.part, partKeys: r.plan.parts.map((p) => p.name), partList: r.partList.length > 1 ? r.partList : undefined } }
      }
      if (type === 'thin') {
        const t0 = performance.now()
        const scan = last ? wallScan(last, data.minWall ?? 1.2) : null
        return { reply: { id, type: 'thinned', scan, ms: performance.now() - t0 } }
      }
      if (type === 'step' && kernel.step) {
        const bytes = await kernel.step(data.recipe, { assembled: !!data.assembled })
        return { reply: { id, type: 'stepped', bytes }, transfer: [bytes.buffer] }
      }
      throw new Error('unknown message ' + type)
    } catch (e) {
      return { reply: errorReply(id, e) }
    }
  }
}
