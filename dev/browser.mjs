// The one place that names the browser for the dev scripts (browser tests, measurements, pictures): the headless shell of Playwright.
// Never Google Chrome and never any program inside a .app bundle (it would show an icon in the Dock on every run).
// Load it without a system-wide install:  npx playwright install chromium-headless-shell
// CHROME may name another headless browser binary; a program in an .app bundle (also behind a link) or a missing file is an error.
import { accessSync, constants, existsSync, readdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const INSTALL = 'npx playwright install chromium-headless-shell'

const inAppBundle = (p) => p.split('/').some((part) => part.endsWith('.app'))

/** Why this browser is not started, or null. Checks the given path and where it really points. */
export function refuseReason(path) {
  let real = path
  try { real = realpathSync(path) } catch { /* a missing file is reported by browserPath */ }
  for (const p of [path, real]) if (inAppBundle(p)) return `${p} is inside an .app bundle (Dock icon on every run); use the headless shell: ${INSTALL}`
  return null
}

const cacheDirs = () => {
  const env = process.env.PLAYWRIGHT_BROWSERS_PATH
  return env && env !== '0' ? [env] : [join(homedir(), 'Library', 'Caches', 'ms-playwright')]
}

const executable = (p) => { try { accessSync(p, constants.X_OK); return true } catch { return false } }

/** Path of the browser binary: CHROME when it is set and usable, else the newest Playwright headless shell. Throws with the install command. */
export function browserPath() {
  const env = process.env.CHROME
  if (env) {
    const why = refuseReason(env)
    if (why) throw new Error(`CHROME: ${why}`)
    if (!existsSync(env) || !executable(env)) throw new Error(`CHROME: ${env} is not an executable file (${INSTALL}, or unset CHROME)`)
    return env
  }
  for (const base of cacheDirs()) {
    if (!existsSync(base)) continue
    const dirs = readdirSync(base).filter((n) => n.startsWith('chromium_headless_shell-')).sort((a, b) => +b.split('-').at(-1) - +a.split('-').at(-1))
    for (const d of dirs) {
      for (const sub of readdirSync(join(base, d))) {
        const bin = join(base, d, sub, 'chrome-headless-shell')
        if (existsSync(bin) && executable(bin)) return bin
      }
    }
  }
  throw new Error(`no headless browser found: run \`${INSTALL}\` or set CHROME to a headless browser binary`)
}
