#!/usr/bin/env node
// Makes the catalog cover docs/images/cover.png (1600 x 1000, 256-colour palette PNG) in three steps:
//   1. a screenshot of the real interface (1280 x 800 CSS px at device scale 2) through the browser harness (dev/harness_server.py),
//      with the scene described in dev/cover-scene.mjs (file, theme and the clicks that set it up);
//   2. the frame: the screenshot as a window on a dark gradient, with the plugin's icon, name and one line of text (FRAME_HTML below);
//   3. the colours reduced to a palette of 256 (k-means, Floyd-Steinberg dither at 0.6), so that the file stays small.
// Every step is deterministic; the only input from outside the plugin folder is the browser. Docs: docs/COVER.md.
//   node dev/make-cover.mjs [out-dir]        (default docs/images)
// COVER_KEEP=<dir> also keeps the screenshot and the framed picture before the palette (shot.png, framed.png) in <dir>.
// Browser: the headless shell of Playwright (`npx playwright install chromium-headless-shell`), or the binary named in CHROME.
// Google Chrome is never started.
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import zlib from 'node:zlib'
import scene from './cover-scene.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const plugin = resolve(here, '..')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// The browser binary: CHROME, else the newest Playwright headless shell.
export function findChrome() {
  if (process.env.CHROME) {
    if (/\.app(\/|$)/.test(process.env.CHROME)) throw new Error('CHROME must be a headless browser binary, not an app bundle')
    return process.env.CHROME
  }
  const base = join(homedir(), 'Library', 'Caches', 'ms-playwright')
  const dirs = existsSync(base) ? readdirSync(base).filter((n) => n.startsWith('chromium_headless_shell-')).sort((a, b) => +b.split('-')[1] - +a.split('-')[1]) : []
  for (const d of dirs) {
    for (const sub of readdirSync(join(base, d))) {
      const bin = join(base, d, sub, 'chrome-headless-shell')
      if (existsSync(bin)) return bin
    }
  }
  throw new Error('no headless browser: run `npx playwright install chromium-headless-shell` or set CHROME')
}

const freePort = () => new Promise((res, rej) => { const s = createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)) }) })

async function launch(dir) {
  const port = await freePort()
  const cport = await freePort()
  const server = spawn('python3', [join(here, 'harness_server.py'), String(port)], { stdio: 'ignore' })
  const chrome = spawn(findChrome(), [`--remote-debugging-port=${cport}`, '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', '--window-size=1280,800', `--user-data-dir=${join(dir, 'profile')}`, 'about:blank'], { stdio: 'ignore' })
  let targets
  for (let i = 0; i < 100; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${cport}/json`)).json(); if (targets.find((t) => t.type === 'page')) break } catch { /* not up yet */ }
    await sleep(100)
  }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)))
  let id = 0
  const pend = new Map()
  const events = []
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id) } else if (d.method) events.push(d) }
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  await send('Page.enable')
  await send('Runtime.enable')
  const b = {
    send,
    async resize(w, h, scale = 1) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false }) },
    async open(path) { await send('Page.navigate', { url: /^(http|file):/.test(path) ? path : `http://127.0.0.1:${port}${path}` }); await sleep(300) },
    async ev(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text))
      return r.result?.result?.value
    },
    async waitFor(expr, ms = 60000, what = expr) {
      const t0 = Date.now()
      while (Date.now() - t0 < ms) { try { if (await b.ev(expr)) return } catch { /* page still loading */ } await sleep(100) }
      throw new Error('timeout waiting for ' + what)
    },
    // mouse-wheel steps (zoom in) at the middle of the largest canvas
    async zoom(steps, pause = 60) {
      const r = await b.ev(`(() => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0].getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2] })()`)
      for (let i = 0; i < steps; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: r[0], y: r[1], deltaX: 0, deltaY: -120 }); await sleep(pause) }
    },
    async shot(file) { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(file, Buffer.from(r.result.data, 'base64')) },
    errors() { return events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text) },
    async close() { try { ws.close() } catch { /* closed */ } chrome.kill(); server.kill(); await sleep(300) }
  }
  return b
}

// The frame around the screenshot. Parameters come in the query string: icon, shot, name, badge, b (badge colour), tag, a1, a2 (the two glows).
const FRAME_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:1600px;height:1000px;overflow:hidden}
body{font-family:-apple-system,"SF Pro Display","Helvetica Neue",Arial,sans-serif;color:#fff;position:relative;
 background:radial-gradient(1200px 700px at 15% -10%,var(--a1),transparent 60%),radial-gradient(1000px 800px at 110% 120%,var(--a2),transparent 60%),linear-gradient(160deg,#14161c,#0b0c10)}
.head{position:absolute;left:112px;top:34px;right:112px;height:76px;display:flex;align-items:center;gap:20px}
.head img{width:68px;height:68px;border-radius:16px;box-shadow:0 6px 20px rgba(0,0,0,.35)}
.name{font-size:40px;font-weight:700;letter-spacing:-.5px;line-height:1}
.tag{font-size:21px;color:rgba(255,255,255,.72);margin-top:8px;line-height:1}
.badge{margin-left:14px;font-size:18px;font-weight:700;padding:5px 12px;border-radius:999px;background:var(--b);color:#111;vertical-align:6px;letter-spacing:.3px}
.win{position:absolute;left:112px;top:138px;width:1376px;height:860px;border-radius:18px 18px 0 0;overflow:hidden;
 box-shadow:0 0 0 1px rgba(255,255,255,.14),0 30px 80px rgba(0,0,0,.55)}
.win img{width:1376px;height:860px;display:block}
</style></head><body><div class="head"><img id="ic"><div><div class="name"><span id="nm"></span><span id="bd" class="badge" hidden></span></div><div class="tag" id="tg"></div></div></div>
<div class="win"><img id="sh"></div>
<script>
const q=new URLSearchParams(location.search),s=document.documentElement.style
s.setProperty('--a1',q.get('a1'));s.setProperty('--a2',q.get('a2'));s.setProperty('--b',q.get('b')||'#fff')
ic.src=q.get('icon');sh.src=q.get('shot');nm.textContent=q.get('name');tg.textContent=q.get('tag')
if(q.get('badge')){bd.hidden=false;bd.textContent=q.get('badge')}
Promise.all([...document.images].map(i=>i.decode())).then(()=>document.title='ready')
</script></body></html>
`

// ---- PNG: read an 8-bit RGB or RGBA file, write a palette PNG ----
const crcTable = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c })
const crc = (b) => { let c = -1; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0 }
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]) }

// { W, H, px }: px is RGB, 3 bytes per pixel
export function readPng(buf) {
  let p = 8, W, H, ct
  const idat = []
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), t = buf.toString('ascii', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len)
    if (t === 'IHDR') { W = d.readUInt32BE(0); H = d.readUInt32BE(4); if (d[8] !== 8 || d[12] || (d[9] !== 2 && d[9] !== 6)) throw new Error('only 8-bit RGB or RGBA without interlace'); ct = d[9] }
    if (t === 'IDAT') idat.push(d)
    p += 12 + len
  }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), st = W * bpp, px = Buffer.alloc(W * H * 3)
  let prev = Buffer.alloc(st)
  for (let y = 0; y < H; y++) {
    const f = raw[y * (st + 1)], row = Buffer.from(raw.subarray(y * (st + 1) + 1, (y + 1) * (st + 1)))
    for (let i = 0; i < st; i++) {
      const a = i >= bpp ? row[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0
      let v = row[i]
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
      row[i] = v & 255
    }
    for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) px[(y * W + x) * 3 + k] = row[x * bpp + k]
    prev = row
  }
  return { W, H, px }
}

function filtered(data, H, rowLen, b) {
  const out = Buffer.alloc(H * (rowLen + 1))
  let pr = Buffer.alloc(rowLen)
  for (let y = 0; y < H; y++) {
    const r = data.subarray(y * rowLen, (y + 1) * rowLen)
    let best, bs = Infinity
    for (let f = 0; f < 5; f++) {
      const o = Buffer.alloc(rowLen)
      let s = 0
      for (let i = 0; i < rowLen; i++) {
        const a = i >= b ? r[i - b] : 0, u = pr[i], c = i >= b ? pr[i - b] : 0
        let pv = 0
        if (f === 1) pv = a; else if (f === 2) pv = u; else if (f === 3) pv = (a + u) >> 1
        else if (f === 4) { const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); pv = pa <= pb && pa <= pc ? a : pb <= pc ? u : c }
        o[i] = (r[i] - pv) & 255
        s += o[i] < 128 ? o[i] : 256 - o[i]
      }
      if (s < bs) { bs = s; best = [f, o] }
    }
    out[y * (rowLen + 1)] = best[0]
    best[1].copy(out, y * (rowLen + 1) + 1)
    pr = r
  }
  return out
}

// A palette PNG with K colours: k-means on every 7th pixel (start: luminance quantiles, 8 rounds), Floyd-Steinberg dither scaled by 0.6.
export function palettePng({ W, H, px }, K = 256) {
  const N = W * H, samp = []
  for (let i = 0; i < N; i += 7) samp.push(i)
  let C = []
  const sorted = samp.map((i) => [px[i * 3] * 0.3 + px[i * 3 + 1] * 0.59 + px[i * 3 + 2] * 0.11, i]).sort((a, b) => a[0] - b[0])
  for (let k = 0; k < K; k++) { const i = sorted[Math.floor((k + 0.5) / K * sorted.length)][1]; C.push([px[i * 3], px[i * 3 + 1], px[i * 3 + 2]]) }
  const near = (r, g, b) => { let bi = 0, bd = 1e9; for (let k = 0; k < C.length; k++) { const c = C[k], d = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2; if (d < bd) { bd = d; bi = k } } return bi }
  for (let it = 0; it < 8; it++) {
    const acc = C.map(() => [0, 0, 0, 0])
    for (const i of samp) { const a = acc[near(px[i * 3], px[i * 3 + 1], px[i * 3 + 2])]; a[0] += px[i * 3]; a[1] += px[i * 3 + 1]; a[2] += px[i * 3 + 2]; a[3]++ }
    C = C.map((c, k) => (acc[k][3] ? [acc[k][0] / acc[k][3], acc[k][1] / acc[k][3], acc[k][2] / acc[k][3]] : c))
  }
  C = C.map((c) => c.map((v) => Math.round(v)))
  const cache = new Map()
  const nearC = (r, g, b) => { const key = (r << 16) | (g << 8) | b; let v = cache.get(key); if (v === undefined) { v = near(r, g, b); cache.set(key, v) } return v }
  const err = new Float32Array(N * 3), idx = Buffer.alloc(N), D = 0.6
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, v = [0, 1, 2].map((k) => Math.max(0, Math.min(255, Math.round(px[i * 3 + k] + err[i * 3 + k] * D))))
      const k = nearC(v[0], v[1], v[2])
      idx[i] = k
      for (let j = 0; j < 3; j++) {
        const e = v[j] - C[k][j]
        if (x + 1 < W) err[(i + 1) * 3 + j] += e * 7 / 16
        if (y + 1 < H) { if (x) err[(i + W - 1) * 3 + j] += e * 3 / 16; err[(i + W) * 3 + j] += e * 5 / 16; if (x + 1 < W) err[(i + W + 1) * 3 + j] += e / 16 }
      }
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 3
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', Buffer.from(C.flat())), chunk('IDAT', zlib.deflateSync(filtered(idx, H, W, 1), { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0))])
}

export async function makeCover(outDir = join(plugin, 'docs', 'images')) {
  const dir = mkdtempSync(join(tmpdir(), 'cover-'))
  let b
  try {
    b = await launch(dir)
    const file = await scene.file(dir)
    // 1. the screenshot of the interface
    await b.resize(1280, 800, 2)
    await b.open(`/h/index.html?file=${encodeURIComponent(file)}&lang=en&theme=${scene.theme}`)
    await b.waitFor(scene.ready, 120000, 'the file')
    await sleep(800)
    await scene.steps(b, sleep)
    await sleep(600)
    await b.shot(join(dir, 'shot.png'))
    const errors = b.errors()
    if (errors.length) throw new Error('errors in the page: ' + errors.join(' | '))
    // 2. the frame
    writeFileSync(join(dir, 'frame.html'), FRAME_HTML)
    writeFileSync(join(dir, 'icon.png'), readFileSync(join(plugin, scene.frame.icon)))
    const u = pathToFileURL(join(dir, 'frame.html'))
    const params = { ...scene.frame, icon: pathToFileURL(join(dir, 'icon.png')).href, shot: pathToFileURL(join(dir, 'shot.png')).href }
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
    await b.resize(1600, 1000, 1)
    await b.open(u.href)
    await b.waitFor(`document.title === 'ready'`, 20000, 'the images of the frame')
    await sleep(300)
    await b.shot(join(dir, 'framed.png'))
    // 3. the palette
    const png = palettePng(readPng(readFileSync(join(dir, 'framed.png'))), 256)
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, 'cover.png'), png)
    console.log('wrote cover.png', png.length, 'bytes')
    if (process.env.COVER_KEEP) {
      mkdirSync(process.env.COVER_KEEP, { recursive: true })
      for (const n of ['shot.png', 'framed.png']) writeFileSync(join(process.env.COVER_KEEP, n), readFileSync(join(dir, n)))
    }
  } finally {
    if (b) await b.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await makeCover(process.argv[2] ? resolve(process.argv[2]) : undefined)
}
