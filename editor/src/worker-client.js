// The page's side of the calculation worker. One request runs at a time; a newer one replaces a waiting one ("latest wins"). A calculation
// that has run longer than `hardAbortMs` when a newer request arrives is ABORTED by ending the worker (WebAssembly cannot be interrupted)
// and starting a fresh one. `spawn()` returns a Worker (or anything with postMessage/terminate/onmessage/onerror), so Node tests can fake it.

export class Superseded extends Error {
  constructor() {
    super('superseded by a newer request')
    this.superseded = true
  }
}

// The person ended a calculation (the Cancel button). Not a mistake of the recipe: the page keeps the model it has and waits for the next change.
export class Cancelled extends Error {
  constructor() {
    super('the calculation was cancelled')
    this.cancelled = true
    this.code = 'cancelled'
  }
}

export function createWorkerClient({ spawn, hardAbortMs = 250, now = () => performance.now(), onRespawn = () => {}, onProgress = () => {} }) {
  let worker = null
  let seq = 0
  let inflight = null // { id, kind, resolve, reject, startedAt }
  let waiting = null // { msg, transfer, resolve, reject }
  let closed = false

  function start() {
    const active = spawn()
    worker = active
    active.onmessage = (ev) => {
      if (worker !== active) return
      const d = ev.data
      if (d && d.type === 'progress') return onProgress(d) // loading news of the worker, not an answer
      if (!inflight || d.id !== inflight.id) return
      const cur = inflight
      inflight = null
      d.type === 'error' ? cur.reject(Object.assign(new Error(d.message), d)) : cur.resolve(d)
      pump()
    }
    active.onerror = (e) => {
      if (worker !== active) return
      const cur = inflight
      inflight = null
      const err = Object.assign(new Error('worker failed: ' + String((e && (e.message || e.type)) || 'unknown')), { type: 'error', code: 'worker', fatal: true })
      if (cur) cur.reject(err)
      try {
        worker.terminate()
      } catch {
        // gone already
      }
      worker = null
      pump()
    }
  }

  function pump() {
    if (closed || inflight || !waiting) return
    const w = waiting
    waiting = null
    try {
      if (!worker) start()
      const id = ++seq
      inflight = { id, kind: w.msg.type, resolve: w.resolve, reject: w.reject, startedAt: now() }
      worker.postMessage({ ...w.msg, id }, w.transfer || [])
    } catch (e) {
      inflight = null
      w.reject(e)
    }
  }

  return {
    /** Ask the worker; resolves with its answer, rejects with an Error that carries the worker's fields (code, step, path, ...) or Superseded. */
    request(msg, transfer) {
      if (closed) return Promise.reject(new Error('closed'))
      return new Promise((resolve, reject) => {
        if (waiting) waiting.reject(new Superseded())
        waiting = { msg, transfer, resolve, reject }
        if (inflight && inflight.kind === 'build' && now() - inflight.startedAt > hardAbortMs) {
          // a build that runs too long is ended with its worker; a wall scan or a STEP copy is waited for (ending the precise worker would reload 7 MB)
          const cur = inflight
          inflight = null
          try {
            worker.terminate()
          } catch {
            // gone already
          }
          worker = null
          cur.reject(new Superseded())
          onRespawn()
        }
        pump()
      })
    },
    // End the running BUILD on purpose (ending the worker is the only way to stop WebAssembly); false when nothing is building. A wall scan or a STEP copy is not cut short.
    cancel() {
      if (!inflight || inflight.kind !== 'build') return false
      const cur = inflight
      inflight = null
      try {
        worker.terminate()
      } catch {
        // gone already
      }
      worker = null
      cur.reject(new Cancelled())
      onRespawn()
      pump() // a request that waited behind it goes on with a fresh worker
      return true
    },
    /** Drop what waits and end a running calculation (the page closes, or the engine changes). */
    abort() {
      if (waiting) waiting.reject(new Superseded())
      waiting = null
      if (inflight) {
        const cur = inflight
        inflight = null
        try {
          worker.terminate()
        } catch {
          // gone already
        }
        worker = null
        cur.reject(new Superseded())
      }
    },
    close() {
      this.abort()
      closed = true
      try {
        worker && worker.terminate()
      } catch {
        // gone already
      }
      worker = null
    },
    get busy() {
      return inflight !== null
    }
  }
}
