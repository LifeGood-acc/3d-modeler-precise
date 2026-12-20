// One place that turns a solid's part into each file format, with the writers of shared/export.js (a synced copy of the shared code of the viewer plugins; nothing is
// written here a second time). The modeler works Z up (the print convention); GLB wants Y up, so GLB gets a rotated copy.
import { writeSTL, writeGLB, writeOBJ, writePLY, write3MF, exportRotation, rotateInPlace, estimateBytes, sizeVerdict } from '../shared/export.js'

export const EXPORT_FORMATS = [
  { id: '3mf', ext: '3mf', mime: 'model/3mf' },
  { id: 'stl', ext: 'stl', mime: 'model/stl' },
  { id: 'glb', ext: 'glb', mime: 'model/gltf-binary' },
  { id: 'obj', ext: 'obj', mime: 'model/obj' },
  { id: 'ply', ext: 'ply', mime: 'application/octet-stream' },
  { id: 'step', ext: 'step', mime: 'application/step' } // from the precise kernel only (exact curved faces); see app.js
]

const asBytes = (x) => (typeof x === 'string' ? new TextEncoder().encode(x) : x)

/** parts: one part or a list; bytes of the file in `format`. */
export async function exportFormat(format, parts, { unit = 'mm' } = {}) {
  const list = Array.isArray(parts) ? parts : [parts]
  switch (format) {
    case 'stl':
      return writeSTL(list)
    case 'obj':
      return asBytes(writeOBJ(list)) // the shared writer gives bytes; a string is encoded
    case 'ply':
      return writePLY(list)
    case '3mf':
      return write3MF(list, { unit })
    case 'glb': {
      const up = exportRotation('z', 'y')
      return writeGLB(list.map((p) => ({ ...p, positions: rotateInPlace(new Float32Array(p.positions), up) })))
    }
    default:
      throw new Error('unknown format ' + format)
  }
}

/** A guess of the file size before it is made (from the triangle and vertex counts). */
export function estimateExport(format, part) {
  if (format === 'step') return null // depends on the faces, not the triangles
  const tris = Math.floor(part.indices.length / 3)
  const verts = Math.floor(part.positions.length / 3)
  return estimateBytes(format, { tris, verts })
}
export { sizeVerdict }

// The verdict for a made copy: 'opens', 'no-open' or 'too-large'. Pictures and films are judged as their own file type.
export function exportVerdict(bytes, kind, format) {
  return sizeVerdict(bytes, kind === 'file' ? format : kind === 'image' ? 'png' : 'webm')
}

/** Safe file name for the copy: the recipe's file name without its extension, else the recipe name. */
export function exportName(fileName, recipeName, format) {
  const stem = String(fileName || recipeName || 'model')
    .replace(/\.3dparam$/i, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 80)
  return `${stem || 'model'}.${format}`
}

/** Suggested name for the immutable copy handed to Orca's save dialog. */
export function snapshotName(fileName, revision) {
  const dot = fileName.lastIndexOf('.')
  return `${fileName.slice(0, dot).slice(0, 70)}-snapshot-r${revision}${fileName.slice(dot)}`
}

// ----- the three kinds of export: a 3D file, a picture of the view, a turntable film -----
export const EXPORT_KINDS = ['file', 'image', 'film']
export const IMAGE_FORMAT = { id: 'png', ext: 'png', mime: 'image/png' }
export const FILM_FORMAT = { id: 'webm', ext: 'webm', mime: 'video/webm' }
/** Long edge of a picture in pixels; 0 = as the view is drawn. */
export const IMAGE_SIZES = [0, 1024, 2048, 4096]
export const FILM_SIZES = [480, 720, 1080]
export const FILM_SECONDS = [4, 8, 12]

const pick = (v, list, fallback) => (list.includes(v) ? v : fallback)
/** The export choices from saved preferences, every value checked against its list (anything else gives the default). */
export function exportChoices(prefs) {
  const src = prefs && typeof prefs === 'object' ? prefs : {}
  const p = new Proxy({}, { get: (_, k) => (Object.prototype.hasOwnProperty.call(src, k) ? src[k] : undefined) }) // own keys only (nothing inherited)
  return {
    kind: pick(p.exportKind, EXPORT_KINDS, 'file'),
    format: EXPORT_FORMATS.some((f) => f.id === p.exportFormat) ? p.exportFormat : '3mf',
    imageSize: pick(p.imageSize, IMAGE_SIZES, 0),
    imageClear: p.imageClear === true,
    filmSeconds: pick(p.filmSeconds, FILM_SECONDS, 8),
    filmSize: pick(p.filmSize, FILM_SIZES, 720)
  }
}
/** The file name of a picture or a film: the recipe's name, a suffix for the film. */
export const mediaName = (fileName, recipeName, kind) => exportName(fileName, recipeName, kind === 'film' ? FILM_FORMAT.ext : IMAGE_FORMAT.ext)
/** A guess of the size of a picture in bytes before it is made (a plain shaded view compresses to about 10% of the raw pixels). */
export const estimateImage = (width, height) => Math.round(width * height * 0.4)
