#!/usr/bin/env node
// Third-party files in editor/vendor: where each one comes from, and how to check or rebuild it.
//   node dev/vendor.mjs --check      offline: SHA-256 of every vendored file against dev/vendor.json (a unit test runs this too)
//   node dev/vendor.mjs --update     fetches each package with `npm pack` (network, once), verifies the tarball integrity (sha512) and
//                                    rewrites the files; each must match the recorded checksum, otherwise nothing is written
// Nothing is minified or edited by this project (a .wasm is only gzip-compressed). The glue of replicad's OpenCascade build is the one
// patched file; see dev/patch-occt.mjs (added with the precise engine).
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')
export const loadManifest = (r = root) => JSON.parse(readFileSync(join(r, 'dev', 'vendor.json'), 'utf8'))

/** A list of problems (empty: every vendored file is exactly what the manifest says). */
export function checkVendor(r = root) {
  const problems = []
  for (const pkg of loadManifest(r).packages) {
    for (const f of pkg.files) {
      const p = join(r, f.to)
      if (!existsSync(p)) {
        problems.push(`${f.to}: missing`)
        continue
      }
      const data = readFileSync(p)
      if (sha256(data) !== f.sha256) problems.push(`${f.to}: SHA-256 differs from dev/vendor.json (${pkg.name}@${pkg.version})`)
      else if (f.gzip && sha256(gunzipSync(data)) !== f.sourceSha256) problems.push(`${f.to}: unpacked content differs from the package file (${pkg.name}@${pkg.version})`)
    }
  }
  for (const f of loadManifest(r).other || []) {
    const p = join(r, f.to)
    if (!existsSync(p)) problems.push(`${f.to}: missing`)
    else if (sha256(readFileSync(p)) !== f.sha256) problems.push(`${f.to}: SHA-256 differs from dev/vendor.json ("other" files: license texts and build configuration)`)
  }
  return problems
}

function update() {
  const tmp = mkdtempSync(join(tmpdir(), 'vendor-'))
  try {
    const writes = []
    for (const pkg of loadManifest().packages) {
      const wanted = pkg.files.filter((f) => f.from)
      if (!wanted.length) continue
      const name = execFileSync('npm', ['pack', `${pkg.name}@${pkg.version}`, '--pack-destination', tmp, '--silent'], { encoding: 'utf8' }).trim().split('\n').pop()
      const tgz = readFileSync(join(tmp, name))
      const integrity = 'sha512-' + createHash('sha512').update(tgz).digest('base64')
      if (integrity !== pkg.integrity) throw new Error(`${pkg.name}@${pkg.version}: tarball integrity ${integrity} is not the recorded ${pkg.integrity}`)
      const dir = join(tmp, `${pkg.name}-${pkg.version}`)
      mkdirSync(dir)
      execFileSync('tar', ['-xzf', join(tmp, name), '-C', dir])
      for (const f of wanted) {
        let data = readFileSync(join(dir, 'package', f.from))
        if (sha256(data) !== (f.gzip ? f.sourceSha256 : f.sha256)) throw new Error(`${pkg.name}@${pkg.version}: ${f.from} is not what dev/vendor.json records (${f.to})`)
        if (f.gzip) data = gzipSync(data, { level: 9 })
        writes.push([f.to, data])
      }
    }
    for (const [to, data] of writes) {
      mkdirSync(dirname(join(root, to)), { recursive: true })
      writeFileSync(join(root, to), data)
    }
    console.log(`rebuilt ${writes.length} files from npm; sources match the recorded checksums`)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--update')) update()
  else {
    const problems = checkVendor()
    console.log(problems.length ? problems.join('\n') : 'vendor files match dev/vendor.json')
    process.exit(problems.length ? 1 : 0)
  }
}
