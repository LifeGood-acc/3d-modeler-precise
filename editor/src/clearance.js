// Metric clearance holes: the one table the Features form and the regression tests read, and the edits that write a table value into the step.
//
// Source of the numbers (ONE table, nowhere else in the code):
// ISO 273 (fine/medium/coarse), values from Albany County Fasteners, Clearance Hole Chart, https://www.albanycountyfasteners.com/media/6b/b8/g0/1764944339/clearance-hole-chart.pdf, passed on by ORCA on 8 December 2026
// NOT checked against the text of the standard: ORCA did not see ISO 273 itself and did not verify the column assignment against the PDF; other tables
// differ at M12. The page therefore makes no claim of the standard (the note reads *Clearance hole for M4, medium*, in the German interface *Durchgangsloch für M4, mittel*). Larger sizes are not in the table (ask first).
import { setAtPath } from './features.js'
import { valueAt } from './form-logic.js'

// The series in the order of the columns of CLEARANCE_MM.
export const CLEARANCE_SERIES = ['fine', 'medium', 'coarse']
export const DEFAULT_SERIES = 'medium'
// Nominal size -> clearance hole diameter in mm, [fine, medium, coarse].
export const CLEARANCE_MM = {
  'M1.6': [1.7, 1.8, 2.0],
  M2: [2.2, 2.4, 2.6],
  M3: [3.2, 3.4, 3.6],
  M4: [4.3, 4.5, 4.8],
  M5: [5.3, 5.5, 5.8],
  M6: [6.4, 6.6, 7.0],
  M8: [8.4, 9.0, 10.0],
  M10: [10.5, 11.0, 12.0],
  M12: [13.0, 13.5, 14.5]
}
export const CLEARANCE_SIZES = Object.keys(CLEARANCE_MM)

// The diameter for a size and series, or undefined when either is not in the table.
export function clearanceFor(size, series = DEFAULT_SERIES) {
  const k = CLEARANCE_SERIES.indexOf(series)
  return k < 0 || !Object.prototype.hasOwnProperty.call(CLEARANCE_MM, size) ? undefined : CLEARANCE_MM[size][k]
}

// The size whose value in this series is exactly the number `d`; '' for anything else (an expression, a parameter name, a number not in the table).
export function matchSize(d, series = DEFAULT_SERIES) {
  if (typeof d !== 'number') return ''
  return CLEARANCE_SIZES.find((size) => clearanceFor(size, series) === d) || ''
}

// Choosing a size: only the number at `path` (the `d` of the hole) is set; everything else of the recipe stays as it is. Choosing nothing changes nothing.
export function presetEdit(r, path, size, series = DEFAULT_SERIES) {
  const d = clearanceFor(size, series)
  if (d === undefined) return { kind: 'none' }
  return { kind: 'commit', recipe: setAtPath(r, path, d), group: 'f:' + path.join('.') }
}

// Choosing another series: a `d` that is a table value of the old series moves to the same size in the new series. A typed number or an expression is never touched.
export function seriesEdit(r, path, oldSeries, newSeries) {
  const size = matchSize(valueAt(r, path), oldSeries)
  return size ? presetEdit(r, path, size, newSeries) : { kind: 'none' }
}
