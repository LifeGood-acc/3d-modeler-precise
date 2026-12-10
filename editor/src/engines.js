// The place that knows which calculation workers exist. The precise edition has the mesh worker (manifold-3d) and the precise worker (OpenCascade).
// The precise worker is the same file the full edition always had (worker-precise.js); it loads its 7 MB WebAssembly the first time a recipe needs it.
export { runSelfcheck, shouldSelfcheck } from './selfcheck.js'

// The engines this edition has, in the order they are tried.
export const ENGINE_NAMES = ['mesh', 'precise']

// A new module worker for `engine` ('mesh' or 'precise').
export function spawnWorker(engine) {
  if (engine === 'precise') return new Worker('./worker-precise.js', { type: 'module' })
  if (engine === 'mesh') return new Worker('./worker.js', { type: 'module' })
  throw new Error('unknown engine: ' + String(engine))
}
