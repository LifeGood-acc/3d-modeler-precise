// Self-check of the precise kernel against closed formulas. The same table runs in Node (test/selfcheck.test.mjs) and, on request, in the real Orca frame:
// the panel runs it when the browser storage key `3d-modeler.selfcheck` is "1" (see docs/DIAGNOSE.md) and prints one log line per case
// (`orca plugin logs local.3d-modeler`). Nothing here is shown to a user and nothing leaves the page.
const PI = Math.PI
const mk = (features) => ({ format: '3dparam', version: 1, unit: 'mm', name: 'selfcheck', engine: 'precise', features })

/** Each case: a recipe and the volume (mm³) that a formula gives for it. */
export const CASES = [
  { name: 'fillet: 60x40x20 block, vertical edges r=5', recipe: mk([{ type: 'box', size: [60, 40, 20] }, { type: 'fillet', radius: 5, edges: 'parallel-z' }]), volume: (60 * 40 - (4 - PI) * 25) * 20 },
  { name: 'chamfer: 60x40x20 block, vertical edges c=4', recipe: mk([{ type: 'box', size: [60, 40, 20] }, { type: 'chamfer', size: 4, edges: 'parallel-z' }]), volume: (60 * 40 - 4 * 8) * 20 },
  { name: 'shell: 50x30x20 block, wall 2, open at the top', recipe: mk([{ type: 'box', size: [50, 30, 20] }, { type: 'shell', thickness: 2, open: 'top' }]), volume: 50 * 30 * 20 - 46 * 26 * 18 },
  { name: 'exact circle: cylinder r=10, h=20 (no polygon)', recipe: mk([{ type: 'cylinder', d: 20, h: 20 }]), volume: PI * 100 * 20 }
]

/** Whether the panel should run the self-check now: only in the panel, only after a precise build, once per page, and only when the storage key is "1". */
export const shouldSelfcheck = ({ isEditor, engine, done, key }) => !isEditor && engine === 'precise' && !done && key === '1'

/** `client.request({type})` is the worker client (or any object with that call). Returns [{ name, expected, got, relError, ok, ms }] and the STEP summary. */
export async function runSelfcheck(client, log = () => {}) {
  const out = []
  for (const c of CASES) {
    const t0 = performance.now()
    let got = NaN
    let error = ''
    try {
      got = (await client.request({ type: 'build', recipe: c.recipe })).analysis.volume_mm3
    } catch (e) {
      error = String((e && e.message) || e)
    }
    const relError = Math.abs(got - c.volume) / c.volume
    const row = { name: c.name, expected: +c.volume.toFixed(6), got: +got.toFixed(6), relError: relError, ok: relError < 1e-6, ms: Math.round(performance.now() - t0), ...(error ? { error } : {}) }
    out.push(row)
    log('selfcheck', row)
  }
  let step = { ok: false }
  try {
    const bytes = (await client.request({ type: 'step' })).bytes
    const head = new TextDecoder().decode(bytes.subarray(0, 40))
    step = { ok: /^ISO-10303-21/.test(head) && bytes.length > 500, bytes: bytes.length, head: head.split('\n')[0] }
  } catch (e) {
    step = { ok: false, error: String((e && e.message) || e) }
  }
  log('selfcheck-step', step)
  return { cases: out, step }
}
