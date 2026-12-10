// A minimal headless-Chrome driver for the end-to-end tests (Chrome DevTools protocol over a WebSocket; no packages).
//   const b = await launch(); await b.open('/h/index.html?file=...'); await b.waitFor('...'); const v = await b.ev('...'); await b.shot('x.png'); await b.close()
// Needs Google Chrome (or set CHROME) and python3. The page is served by dev/harness_server.py with Orca's frame policy.
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** A port nobody listens on (asked from the system, so two runs at the same time, or another program, cannot collide). */
const freePort = () =>
  new Promise((resolve, reject) => {
    const s = createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })

export async function launch({ width = 1100, height = 720, dark = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'm3d-e2e-'))
  const port = await freePort()
  const cport = await freePort()
  const server = spawn('python3', [join(here, 'harness_server.py'), String(port)], { stdio: 'ignore' })
  const chrome = spawn(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${cport}`, '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--no-first-run', '--hide-scrollbars', `--window-size=${width},${height}`, `--user-data-dir=${join(dir, 'profile')}`, ...(dark ? ['--force-dark-mode'] : []), 'about:blank'], { stdio: 'ignore' })
  let targets
  for (let i = 0; i < 100; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${cport}/json`)).json()
      if (targets.find((t) => t.type === 'page')) break
    } catch {
      // not up yet
    }
    await sleep(100)
  }
  const page = targets.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)))
  let id = 0
  const pend = new Map()
  const events = []
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pend.has(d.id)) pend.get(d.id)(d)
    else if (d.method) events.push(d)
  }
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  const b = {
    port,
    events,
    send,
    async resize(w, h, scale = 1) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false }) },
    async open(path) { await send('Page.navigate', { url: `http://127.0.0.1:${port}${path}` }); await sleep(300) },
    async ev(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text))
      return r.result?.result?.value
    },
    async waitFor(expr, ms = 20000, what = expr) {
      const t0 = Date.now()
      while (Date.now() - t0 < ms) {
        try { if (await b.ev(expr)) return } catch { /* page still loading */ }
        await sleep(50)
      }
      throw new Error('timeout waiting for ' + what)
    },
    async shot(file) {
      const r = await send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(file, Buffer.from(r.result.data, 'base64'))
    },
    /** A real key press (keyDown, the character, keyUp). mods: 1 Alt, 2 Ctrl, 4 Meta, 8 Shift. Names: a letter or digit, Enter, Tab, Escape, ArrowX, Home, End, ' ' (Space). */
    async key(key, mods = 0) {
      const named = { Enter: ['Enter', 13, '\r'], Tab: ['Tab', 9], Escape: ['Escape', 27], ArrowDown: ['ArrowDown', 40], ArrowUp: ['ArrowUp', 38], ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39], Home: ['Home', 36], End: ['End', 35], ' ': ['Space', 32, ' '] }[key]
      const code = named ? named[0] : /^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : /^\d$/.test(key) ? 'Digit' + key : key === '+' ? 'Equal' : key === '-' ? 'Minus' : key
      const vk = named ? named[1] : /^[a-z]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : key.charCodeAt(0)
      const text = named ? named[2] : key.length === 1 && !(mods & 6) ? key : undefined
      await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, modifiers: mods, text, unmodifiedText: text, windowsVirtualKeyCode: vk })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers: mods, windowsVirtualKeyCode: vk })
    },
    /** What a screen reader gets from Chrome's accessibility tree for the first element matching `selector`: { role, name, props } (checked, disabled, expanded, ...). */
    async ax(selector) {
      const doc = await send('DOM.getDocument', { depth: 0 })
      const q = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector })
      if (!q.result || !q.result.nodeId) return null
      const r = await send('Accessibility.getPartialAXTree', { nodeId: q.result.nodeId, fetchRelatives: false })
      const n = (r.result.nodes || [])[0]
      if (!n) return null
      const props = {}
      for (const p of n.properties || []) props[p.name] = p.value.value
      return { role: n.role && n.role.value, name: n.name && n.name.value, description: n.description && n.description.value, ignored: !!n.ignored, props }
    },
    async click(selector) {
      const r = await b.ev(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
      if (!r) throw new Error('no element ' + selector)
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: r[0], y: r[1], button: 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1 })
    },
    /** A real mouse click at a client position (x, y may have decimals). */
    async clickAt(x, y) {
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1 })
    },
    /** console messages and page errors so far, as plain strings */
    logs() {
      return events.filter((e) => e.method === 'Runtime.consoleAPICalled' || e.method === 'Runtime.exceptionThrown' || e.method === 'Log.entryAdded').map((e) => e.method === 'Runtime.consoleAPICalled' ? `${e.params.type}: ${e.params.args.map((a) => a.value ?? a.description).join(' ')}` : e.method === 'Runtime.exceptionThrown' ? 'EXCEPTION ' + JSON.stringify(e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text) : `log ${e.params.entry.level}: ${e.params.entry.text}`)
    },
    async close() {
      try { ws.close() } catch { /* closed */ }
      chrome.kill()
      server.kill()
      await sleep(200)
      rmSync(dir, { recursive: true, force: true })
    }
  }
  return b
}
