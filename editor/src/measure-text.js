// The words of the shared measuring tool: the modeler's own texts first, then the viewers' tables (measure, tools, part info), German or English.
// A key that exists nowhere is a bug; test/measure-text.test.mjs scans the shared code for every key it asks for.
import { MEASURE_STRINGS } from '../shared/measure-strings.js'
import { TOOLS_STRINGS } from '../shared/tools-strings.js'
import { PARTINFO_STRINGS } from '../shared/partinfo-strings.js'
import { STRINGS } from './strings.js'

export const MEASURE_MODES = ['distance', 'angle', 'circle', 'edge', 'chain']

/** The lookup tables of one language, in the order they answer. */
export const tablesFor = (lang) => [STRINGS[lang] || STRINGS.en, MEASURE_STRINGS[lang] || MEASURE_STRINGS.en, TOOLS_STRINGS[lang] || TOOLS_STRINGS.en, PARTINFO_STRINGS[lang] || PARTINFO_STRINGS.en]

/** t(key, args): `{name}` placeholders are filled; a missing key gives the key itself (the test catches that). */
export function measureT(lang) {
  const tables = tablesFor(lang)
  return (key, args = {}) => {
    for (const tab of tables) {
      if (Object.prototype.hasOwnProperty.call(tab, key) && typeof tab[key] === 'string') return tab[key].replace(/\{(\w+)\}/g, (m, k) => (k in args ? String(args[k]) : m))
    }
    return key
  }
}
