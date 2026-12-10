// The saved preferences, read back defensively: anything that is not what we wrote falls back to nothing (the defaults apply). Storage can hold any JSON.
import { lookFromPrefs } from './look.js'

export const TABS = ['params', 'features', 'check', 'measure', 'recipe']

/** The text from the storage -> a plain object with only known, well-typed keys (tab, dims, panel and the look). */
export function prefsFromStore(text) {
  let raw
  try {
    raw = JSON.parse(text || '{}')
  } catch {
    return {}
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  if (TABS.includes(raw.tab)) out.tab = raw.tab
  for (const k of ['panel', 'singleKeys', 'imageClear']) if (typeof raw[k] === 'boolean') out[k] = raw[k]
  for (const k of ['exportKind', 'exportFormat']) if (typeof raw[k] === 'string' && raw[k].length < 20) out[k] = raw[k]
  for (const k of ['imageSize', 'filmSeconds', 'filmSize']) if (Number.isFinite(raw[k])) out[k] = raw[k]
  for (const k of ['mesh', 'edges', 'grid', 'overhang', 'meshOver', 'dims']) if (typeof raw[k] === 'boolean') out[k] = raw[k]
  return out
}
export { lookFromPrefs }
