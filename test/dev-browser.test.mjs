// The dev scripts start only the headless shell of Playwright through dev/browser.mjs: never Google Chrome, never a program inside an .app bundle.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { browserPath, refuseReason } from '../dev/browser.mjs'

const dev = join(dirname(fileURLToPath(import.meta.url)), '..', 'dev')
const withEnv = (env, fn) => {
  const keep = { CHROME: process.env.CHROME, PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH }
  for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v)
  try { return fn() } finally { for (const [k, v] of Object.entries(keep)) v === undefined ? delete process.env[k] : (process.env[k] = v) }
}
const fakeBin = (p) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, '#!/bin/sh\n'); chmodSync(p, 0o755) }

test('no dev script names Google Chrome or an app folder as the browser; every script that starts one asks dev/browser.mjs', () => {
  for (const f of readdirSync(dev).filter((n) => n.endsWith('.mjs') && n !== 'browser.mjs')) {
    const code = readFileSync(join(dev, f), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')
    assert.ok(!/Google Chrome\.app|\/Applications\/[^'"]*\.app\//.test(code), `${f} starts a program inside an .app bundle`)
    assert.ok(!/channel:\s*['"]chrome/.test(code), `${f} uses the chrome channel of Playwright`)
    if (/process\.env\.CHROME\b/.test(code) && /spawn\(/.test(code)) assert.ok(/browserPath\(\)|findChrome\(\)/.test(code), `${f} reads CHROME without dev/browser.mjs`)
  }
})

test('the browser finder takes the newest Playwright headless shell and refuses an .app bundle, also behind a link', () => {
  const root = mkdtempSync(join(tmpdir(), 'dev-browser-'))
  try {
    fakeBin(join(root, 'cache', 'chromium_headless_shell-1100', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'))
    fakeBin(join(root, 'cache', 'chromium_headless_shell-1248', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'))
    withEnv({ CHROME: undefined, PLAYWRIGHT_BROWSERS_PATH: join(root, 'cache') }, () => assert.match(browserPath(), /chromium_headless_shell-1248\//))
    withEnv({ CHROME: undefined, PLAYWRIGHT_BROWSERS_PATH: join(root, 'empty') }, () => assert.throws(() => browserPath(), /playwright install/))
    const app = join(root, 'Some Browser.app', 'Contents', 'MacOS', 'browser')
    fakeBin(app)
    withEnv({ CHROME: app }, () => assert.throws(() => browserPath(), /\.app bundle/))
    symlinkSync(app, join(root, 'looks-harmless'))
    withEnv({ CHROME: join(root, 'looks-harmless') }, () => assert.throws(() => browserPath(), /\.app bundle/))
    assert.match(refuseReason('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), /\.app bundle/)
    withEnv({ CHROME: join(root, 'missing') }, () => assert.throws(() => browserPath(), /not an executable/))
    const own = join(root, 'bin', 'chrome-headless-shell')
    fakeBin(own)
    withEnv({ CHROME: own }, () => assert.equal(browserPath(), own))
  } finally { rmSync(root, { recursive: true, force: true }) }
})
