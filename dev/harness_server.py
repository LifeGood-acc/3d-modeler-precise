"""Test harness: runs the editor in a plain browser, without Orca (Orca asks for approval before it runs a plugin).

  python3 dev/harness_server.py [port]
  python3 dev/harness_server.py [port] --synthetic
  open  http://127.0.0.1:8765/h/index.html?file=/abs/path/recipe.3dparam&lang=de
  for synthetic mode: http://127.0.0.1:8765/h/index.html?lang=de
  for separate holes: http://127.0.0.1:8765/h/index.html?lang=de&fixture=two-holes

`file` is read-only (served by this script) and must end in .3dparam; without it the page runs as the PANEL (no document). `orca.document.session`
is a stand-in with an in-memory text: window.__docText (what Orca would hold), window.__changes (every change the editor sent), window.__outside(text)
(an outside write, like an agent). `files.saveAs` keeps the bytes in window.__saved/__savedData. The page is served with Orca's frame policy
(no eval, WebAssembly yes) unless csp=0 is in the URL. Binds to 127.0.0.1 only; nothing is fetched from the network.
"""
import http.server, json, os, sys, urllib.parse

ROOT = os.path.realpath(os.path.join(os.path.dirname(__file__), '..', 'editor'))
SYNTHETIC = '--synthetic' in sys.argv[1:]
SHIM = """<script>
(() => {
  const q = new URLSearchParams(location.search)
  const fixture = window.__syntheticRecipe
  if (q.get('theme') === 'dark') {
    document.documentElement.classList.add('dark')
    const st = document.documentElement.style
    for (const [k, v] of Object.entries({ background: '#16181c', foreground: '#e8e9ec', card: '#1f2227', 'muted-foreground': '#9aa0aa', border: '#33373f', accent: '#2c3038' })) st.setProperty('--orca-' + k, v)
  }
  if (q.get('theme') === 'light') document.documentElement.classList.add('light')
  window.__m3dHook = (h) => { window.__h = h }
  // what the page policy allows, asked from a script of the page itself (DevTools evaluation is not bound by the policy)
  window.__probeCsp = () => new Promise((res) => setTimeout(() => res(probe()), 0))
  const probe = () => {
    const r = {}
    try { eval('1'); r.eval = 'allowed' } catch (e) { r.eval = 'blocked' }
    try { new Function('return 1'); r.fn = 'allowed' } catch (e) { r.fn = 'blocked' }
    try { setTimeout('1', 0); r.timerString = 'allowed' } catch (e) { r.timerString = 'blocked' }
    try { new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); r.wasm = 'allowed' } catch (e) { r.wasm = 'blocked' }
    return r
  }
  window.__changes = []
  window.__saved = null
  const themeHandlers = []
  window.__theme = (name) => {
    document.documentElement.classList.remove('dark', 'light')
    document.documentElement.classList.add(name)
    const st = document.documentElement.style
    for (const [k, v] of Object.entries(name === 'dark' ? { background: '#16181c', foreground: '#e8e9ec', card: '#1f2227', 'muted-foreground': '#9aa0aa', border: '#33373f', accent: '#2c3038' } : {})) st.setProperty('--orca-' + k, v)
    if (name !== 'dark') for (const k of ['background', 'foreground', 'card', 'muted-foreground', 'border', 'accent']) st.removeProperty('--orca-' + k)
    themeHandlers.forEach((f) => f({ colorScheme: name }))
  }
  function simulateSave(name, size) {
    const de = (q.get('lang') || '').startsWith('de')
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog')
      dialog.id = 'simulated-save'
      dialog.className = 'dialog'
      dialog.setAttribute('aria-labelledby', 'simulated-save-title')
      const title = document.createElement('h3')
      title.id = 'simulated-save-title'
      title.textContent = de ? 'Speichern simulieren' : 'Simulate saving'
      const detail = document.createElement('p')
      detail.textContent = name + ' · ' + new Intl.NumberFormat(de ? 'de-DE' : 'en-US').format(size) + ' B'
      const form = document.createElement('form')
      form.method = 'dialog'
      form.className = 'row end'
      for (const [value, label] of [['cancelled', de ? 'Abbrechen' : 'Cancel'], ['saved', de ? 'Datei speichern …' : 'Save file…']]) {
        const button = document.createElement('button')
        button.value = value
        button.textContent = label
        form.append(button)
      }
      dialog.append(title, detail, form)
      document.body.append(dialog)
      dialog.addEventListener('close', () => {
        dialog.remove()
        resolve(dialog.returnValue === 'saved')
      }, { once: true })
      dialog.showModal()
    })
  }
  const base = { locale: q.get('lang') || 'en', on(ev, f) { if (ev === 'theme') themeHandlers.push(f); return { dispose() {} } },
    host: { async call(m, p) {
      if (m !== 'files.saveAs') throw new Error('not_permitted ' + m)
      if (fixture && !await simulateSave(p.suggestedName, p.data.byteLength)) return { status: 'cancelled' }
      window.__saved = { m, bytes: p.data.byteLength, name: p.suggestedName, mime: p.mimeType }
      window.__savedData = p.data
      return { status: q.get('savecancel') ? 'cancelled' : 'saved' }
    } } }
  if (fixture || q.get('file') || q.get('doctext') !== null) {
    let text = null
    let replaceHandler = null
    const ready = fixture ? Promise.resolve(JSON.stringify(fixture, null, 2)) :
      q.get('file') ? fetch('/file?p=' + encodeURIComponent(q.get('file'))).then((r) => r.text()) : Promise.resolve(q.get('doctext'))
    base.document = {
      async session(opts) {
        text = await ready
        window.__docText = text
        const s = { get value() { return opts.decode({ kind: 'text', text: window.__docText }) }, readOnly: !!q.get('readonly'),
          change(next) { if (q.get('readonly')) return; const c = opts.encode(next); window.__docText = c.text; window.__changes.push(c.text) },
          async flush() { return }, onReplace(h) { replaceHandler = h; return { dispose() {} } }, dispose() {} }
        window.__outside = (t) => { window.__docText = t; replaceHandler && replaceHandler(opts.decode({ kind: 'text', text: t })) }
        return s
      }
    }
  }
  window.orca = base
})()
</script>"""

CSP = "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' data: blob:"

class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, body, ctype, csp=False):
        self.send_response(code); self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(body)))
        if csp: self.send_header('Content-Security-Policy', CSP)
        self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        query = urllib.parse.parse_qs(u.query)
        if u.path == '/file' and not SYNTHETIC:
            p = os.path.realpath(urllib.parse.parse_qs(u.query).get('p', [''])[0])
            if not p.lower().endswith('.3dparam') or not os.path.isfile(p):
                return self.send(404, b'no', 'text/plain')
            return self.send(200, open(p, 'rb').read(), 'text/plain; charset=utf-8')
        if u.path.startswith('/h/'):
            rel = u.path[3:] or 'index.html'
            p = os.path.realpath(os.path.join(ROOT, rel))
            if not p.startswith(ROOT + os.sep) or not os.path.isfile(p):
                return self.send(404, b'no', 'text/plain')
            data = open(p, 'rb').read()
            ctype = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.3dparam': 'application/json', '.gz': 'application/gzip'}.get(os.path.splitext(p)[1], 'application/octet-stream')
            if rel == 'index.html':
                shim = SHIM
                if SYNTHETIC:
                    separate_holes = query.get('fixture') == ['two-holes']
                    fixture_path = os.path.join(ROOT, '..', 'examples', 'hole-spacing-separated.3dparam') if separate_holes else os.path.join(ROOT, 'templates', 'plate.3dparam')
                    with open(fixture_path, encoding='utf-8') as f:
                        fixture = json.load(f)
                    if not separate_holes:
                        fixture['params']['length']['value'] = 100
                    shim = '<script>window.__syntheticRecipe=' + json.dumps(fixture).replace('<', '\\u003c') + '</script>' + shim
                data = data.replace(b'<link rel="stylesheet"', shim.encode() + b'<link rel="stylesheet"', 1)
            return self.send(200, data, ctype, csp=rel == 'index.html' and (SYNTHETIC or query.get('csp', ['1'])[0] != '0'))
        self.send(404, b'no', 'text/plain')

if __name__ == '__main__':
    port = next((int(arg) for arg in sys.argv[1:] if arg != '--synthetic'), 8765)
    http.server.ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
