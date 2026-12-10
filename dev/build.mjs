#!/usr/bin/env node
// Reproducible build of editor/vendor: `npm ci && npm run build`.
//
// The plugin ships third-party files in editor/vendor and a few license files in licenses/ (where a package has any). They are copied out of the pinned
// npm packages (package.json + package-lock.json, integrity hashes) and each result must match the SHA-256 recorded in dev/vendor.json. Nothing is
// minified or edited here. A file marked `gzip` in dev/vendor.json is stored gzip-compressed (level 9); the check compares the UNPACKED content, because
// the bytes of a gzip file depend on the zlib version (an existing .gz whose content is right is left as it is). The catalog accepts no .gz file, so a
// file is only marked that way when there is no other way to keep it under the size limit. A file marked `generated` in dev/vendor.json is made from a
// recorded original by its own script, which `npm run build` runs after this one.
//
//   node dev/build.mjs            copies the files from node_modules into editor/vendor and licenses/
//   node dev/build.mjs --check    compares what the locked packages give with the files in the folder (exit 1 on any difference)
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const sha = (b) => createHash('sha256').update(b).digest('hex')
const manifest = JSON.parse(readFileSync(join(root, 'dev', 'vendor.json'), 'utf8'))

// Returns [{ to, data, gzip }]: every recorded file that has a npm source ("from"). For a gzip file, `data` is the UNPACKED package file.
export function buildFiles() {
  const out = []
  for (const pkg of manifest.packages) {
    const base = join(root, 'node_modules', ...pkg.name.split('/'))
    const installed = existsSync(join(base, 'package.json')) ? JSON.parse(readFileSync(join(base, 'package.json'), 'utf8')).version : null
    if (installed !== pkg.version) throw new Error(`${pkg.name}: node_modules has ${installed}, dev/vendor.json wants ${pkg.version} (run npm ci)`)
    for (const f of pkg.files.filter((x) => x.from)) {
      const data = readFileSync(join(base, f.from))
      const want = f.gzip ? f.sourceSha256 : f.sha256
      if (sha(data) !== want) throw new Error(`${pkg.name}@${pkg.version}: ${f.from} differs from the recorded SHA-256 (${f.to})`)
      out.push({ to: f.to, data, gzip: !!f.gzip, fileSha: f.sha256 })
    }
  }
  return out
}

// Is the file in the folder what the package gives? (a .gz: its unpacked content)
const current = (f) => {
  const p = join(root, f.to)
  if (!existsSync(p)) return false
  const have = readFileSync(p)
  if (!f.gzip) return sha(have) === sha(f.data)
  try { return sha(gunzipSync(have)) === sha(f.data) } catch { return false }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const files = buildFiles()
  if (process.argv[2] === '--check') {
    let bad = 0
    for (const f of files) if (!current(f)) { console.error(`differs: ${f.to}`); bad++ }
    if (bad) process.exit(1)
    console.log(`build check: ${files.length} files from the locked npm packages are identical to the ones in the folder (a .gz by its unpacked content)`)
  } else {
    let wrote = 0
    for (const f of files) {
      if (current(f)) continue
      mkdirSync(dirname(join(root, f.to)), { recursive: true })
      writeFileSync(join(root, f.to), f.gzip ? gzipSync(f.data, { level: 9 }) : f.data)
      wrote++
    }
    console.log(`built ${files.length} files (${wrote} written, ${files.length - wrote} already as they should be)`)
  }
}
