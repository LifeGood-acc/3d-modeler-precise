#!/usr/bin/env node
// Makes the catalog cover docs/images/cover.png (1600 x 1000, 256-colour palette PNG) in three steps:
//   1. a transparent model render from the plugin through the browser harness (dev/harness_server.py);
//   2. the frame: the model on the right, with the title and edition badge on the left (FRAME_HTML below);
//   3. the colours reduced to a palette of 256 (k-means, Floyd-Steinberg dither at 0.6), so that the file stays small.
// Every step is deterministic; the only input from outside the plugin folder is the browser. Docs: docs/COVER.md.
//   node dev/make-cover.mjs [out-dir]        (default docs/images)
// COVER_KEEP=<dir> also keeps model.png and the unquantized framed.png in <dir>.
// Browser: the headless shell of Playwright (`npx playwright install chromium-headless-shell`), or the binary named in CHROME.
// Google Chrome is never started.
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import zlib from 'node:zlib'
import scene, { enclosureCallout } from './cover-scene.mjs'
import { browserPath } from './browser.mjs'
import { parseRecipe, planRecipe } from '../editor/src/recipe.js'

const here = dirname(fileURLToPath(import.meta.url))
const plugin = resolve(here, '..')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const freePort = () => new Promise((res, rej) => { const s = createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)) }) })

async function launch(dir) {
  const port = await freePort()
  const cport = await freePort()
  const server = spawn('python3', [join(here, 'harness_server.py'), String(port)], { stdio: 'ignore' })
  const chrome = spawn(browserPath(), [`--remote-debugging-port=${cport}`, '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', '--window-size=1280,800', `--user-data-dir=${join(dir, 'profile')}`, 'about:blank'], { stdio: 'ignore' })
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
    async shot(file) { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(file, Buffer.from(r.result.data, 'base64')) },
    errors() { return events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text) },
    async close() { try { ws.close() } catch { /* closed */ } chrome.kill(); server.kill(); await sleep(300) }
  }
  return b
}

// Render the real model using the editor's transparent PNG export and trim its empty margins.
const MODEL_PNG = `async ({ point, rimBase }) => {
  const { state, view } = window.__h
  if (state.buildError) throw new Error(state.buildError.message)
  if (state.build.engine !== 'precise' || !state.build.analysis.watertight) {
    throw new Error('The cover needs a watertight Precise solid')
  }
  const { modelRoot, canvas: viewport } = view.host()
  for (const object of modelRoot.children) {
    if (object.isLineSegments) {
      object.material.color.set('#d6ad66')
      object.material.transparent = true
      object.material.opacity = 0.72
    }
    if (object.isMesh) {
      // Tint the rendered chamfer faces. Keep the steel color on the top and walls.
      const { position, normal } = object.geometry.attributes
      const colors = position.clone()
      const steel = object.material.color.clone()
      const gold = steel.clone().set('#d4a759')
      let accents = 0
      for (let i = 0; i < position.count; i++) {
        const slope = normal.getZ(i)
        const rim = position.getZ(i) >= rimBase - 0.001 && slope > 0.45 && slope < 0.9
        if (rim) accents++
        const color = rim ? gold : steel
        colors.setXYZ(i, color.r, color.g, color.b)
      }
      if (!accents) throw new Error('No chamfer faces found for the gold rim')
      object.geometry.setAttribute('color', colors)
      object.material.color.set('white')
      object.material.vertexColors = true
      object.material.needsUpdate = true
    }
  }
  const [x, y] = view.project(...point)
  const rect = viewport.getBoundingClientRect()
  const { bytes } = await view.png({ size: 1600, transparent: true })
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
  const { width, height } = image
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0)
  const { data } = ctx.getImageData(0, 0, width, height)
  let left = width, top = height, right = -1, bottom = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!data[(y * width + x) * 4 + 3]) continue
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  }
  if (right < left) throw new Error('Empty model render')
  if (left === 0 || top === 0 || right === width - 1 || bottom === height - 1) {
    throw new Error('Model touches the render boundary')
  }
  const crop = new OffscreenCanvas(right - left + 1, bottom - top + 1)
  crop.getContext('2d').drawImage(image, -left, -top)
  const png = await crop.convertToBlob({ type: 'image/png' })
  return {
    png: new Uint8Array(await png.arrayBuffer()).toBase64(),
    x: ((x - rect.left) / rect.width * width - left) / crop.width,
    y: ((y - rect.top) / rect.height * height - top) / crop.height
  }
}`

const FRAME_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
html,body{margin:0;width:1600px;height:1000px;overflow:hidden}
body{position:relative;font-family:Arial,sans-serif;color:#fff;
 background:radial-gradient(ellipse at 68% 50%,var(--glow),transparent 59%),linear-gradient(160deg,#14161c,#0b0c10)}
.copy{position:absolute;left:128px;top:363px}
.name{margin:0;font-size:96px;font-weight:700;line-height:1;letter-spacing:-.03em}
.name span{display:block}
.badge{display:inline-block;margin-top:22px;padding:3px 16px;border:2px solid currentColor;border-radius:12px;
 color:var(--badge);font-size:48px;font-weight:700;line-height:1}
.motif{position:absolute;left:690px;top:120px;width:782px;height:760px}
.model{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:contain;
 filter:drop-shadow(0 26px 26px #000a)}
.radius{position:absolute;top:calc(100% - 60px);transform:translateX(-50%);
 color:#ffda8b;font-size:50px;font-weight:700;line-height:1;white-space:nowrap}
.leader{position:absolute;height:4px;background:#e8bc6d;transform-origin:left center}
.leader::before{content:"";position:absolute;left:-6px;top:-4px;width:12px;height:12px;
 border-radius:50%;background:#ffda8b}
</style></head><body>
<div class="copy"><h1 class="name"><span id="first"></span><span id="second"></span></h1><span class="badge" id="edition"></span></div>
<div class="motif" id="motif"><img id="model" class="model" alt=""><div id="leader" class="leader"></div><div id="radius" class="radius"></div></div>
<script>
const q = new URLSearchParams(location.search)
document.documentElement.style.setProperty('--glow', q.get('glow'))
document.documentElement.style.setProperty('--badge', q.get('badgeColor'))
document.getElementById('first').textContent = q.get('firstLine')
document.getElementById('second').textContent = q.get('secondLine')
document.getElementById('edition').textContent = q.get('badge')
const model = document.getElementById('model')
const motif = document.getElementById('motif')
const leader = document.getElementById('leader')
const radius = document.getElementById('radius')
radius.textContent = q.get('radius')
model.src = q.get('model')
Promise.all([model.decode(), document.fonts.ready]).then(() => {
  const scale = Math.min(motif.clientWidth / model.naturalWidth, motif.clientHeight / model.naturalHeight)
  const width = model.naturalWidth * scale, height = model.naturalHeight * scale
  const x = (motif.clientWidth - width) / 2 + Number(q.get('x')) * width
  const y = (motif.clientHeight - height) / 2 + Number(q.get('y')) * height
  const labelX = Math.max(radius.offsetWidth / 2, x - 80)
  const dx = labelX - x, dy = radius.offsetTop - 12 - y
  radius.style.left = labelX + 'px'
  leader.style.left = x + 'px'
  leader.style.top = y + 'px'
  leader.style.width = Math.hypot(dx, dy) + 'px'
  leader.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)'
  document.title = 'ready'
})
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
  const callout = enclosureCallout(planRecipe(parseRecipe(readFileSync(scene.file, 'utf8'))))
  const dir = mkdtempSync(join(tmpdir(), 'cover-'))
  let b
  try {
    b = await launch(dir)
    // 1. the transparent model render
    await b.resize(1280, 800, 2)
    await b.open(`/h/index.html?file=${encodeURIComponent(scene.file)}&lang=en&theme=${scene.theme}`)
    await b.waitFor(scene.ready, 120000, 'the file')
    const model = join(dir, 'model.png')
    const render = await b.ev(`(${MODEL_PNG})(${JSON.stringify(callout)})`)
    writeFileSync(model, Buffer.from(render.png, 'base64'))
    const errors = b.errors()
    if (errors.length) throw new Error('errors in the page: ' + errors.join(' | '))
    // 2. the frame
    writeFileSync(join(dir, 'frame.html'), FRAME_HTML)
    const u = pathToFileURL(join(dir, 'frame.html'))
    const params = { ...scene.frame, model: pathToFileURL(model).href, radius: callout.label, x: render.x, y: render.y }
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
      for (const n of ['model.png', 'framed.png']) writeFileSync(join(process.env.COVER_KEEP, n), readFileSync(join(dir, n)))
    }
  } finally {
    if (b) await b.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await makeCover(process.argv[2] ? resolve(process.argv[2]) : undefined)
}
