// What the page tells a person while a calculation runs long (P2, item 1236): after CALC_SHOW_MS a line with the seconds and, for the precise kernel,
// the feature it is on, next to a Cancel button. Pure: Node tests it. The numbers come from the worker's own progress messages, never from a guess.
export const CALC_SHOW_MS = 2000

/** null while the calculation is quick (or nothing runs); else { key, args } for a translated line. */
export function calcStatus({ busy, startedAt, now, progress }) {
  if (!busy || typeof startedAt !== 'number') return null
  const ms = now - startedAt
  if (!(ms >= CALC_SHOW_MS)) return null
  const s = Math.floor(ms / 1000)
  if (progress && progress.phase === 'build' && progress.total > 0) return { key: 'calc_step', args: { n: progress.done + 1, total: progress.total, name: String(progress.name || ''), s } }
  return { key: 'calc_working', args: { s } }
}
