// Scan the displayed mesh independently of the model and STEP workers.
import { wallScan } from './src/kernel-manifold.js'
import { errorReply } from './src/worker-handler.js'

self.onmessage = ({ data: { id, part, minWall } }) => {
  try {
    const scan = wallScan(part, minWall, (done, total) => self.postMessage({ type: 'progress', done, total }))
    self.postMessage({ id, type: 'thinned', scan })
  } catch (error) {
    self.postMessage(errorReply(id, error))
  }
}
