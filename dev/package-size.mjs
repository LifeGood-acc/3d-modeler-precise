#!/usr/bin/env node
// Package size and the catalog's file rules, measured on a plugin folder (item 1187).
//
//   node dev/package-size.mjs [folder] [--json]     exit 0 = no file the catalog rejects, 1 = findings, 2 = wrong command line
//
// What counts as the package: the files Git tracks when the folder is a Git checkout (a release is a Git tag), otherwise every file
// below the folder except .git/ and node_modules/. Rule checked (from the catalog's rejections of other plugins): no archive or
// packed binary (.gz, .zip, .tar, .tgz, .bz2, .xz, .7z, .whl, .icns, .o, .a, .hwp) and no symbolic link; a raw .wasm is allowed.
// The catalog publishes no size limit; the comparison numbers are the sizes of listed plugins as counted on 2026-11-22 (an analysis of the catalog data; the rules themselves are not published)
// (listed up to 44 MB, median 0.9 MB, 95th percentile 9 MB) and only show where this package stands.
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REJECTED = /\.(gz|zip|tar|tgz|bz2|xz|7z|whl|icns|o|a|hwp)$/i
export const LISTED = { maxMB: 44, medianMB: 0.9, p95MB: 9, counted: '2026-11-22' }

export function packageFiles(dir) {
  if (existsSync(join(dir, '.git'))) return execFileSync('git', ['ls-files', '-z'], { cwd: dir, encoding: 'utf8' }).split('\0').filter(Boolean)
  const out = []
  const walk = (rel) => {
    for (const n of readdirSync(join(dir, rel)).sort()) {
      if (n === '.git' || n === 'node_modules') continue
      const r = rel ? rel + '/' + n : n
      const st = lstatSync(join(dir, r))
      if (st.isDirectory()) walk(r)
      else out.push(r)
    }
  }
  walk('')
  return out
}

export function measure(dir) {
  const files = packageFiles(dir).map((f) => {
    const st = lstatSync(join(dir, f))
    return { file: f, bytes: st.isSymbolicLink() ? 0 : st.size, link: st.isSymbolicLink() }
  })
  const total = files.reduce((n, f) => n + f.bytes, 0)
  const findings = files.filter((f) => f.link || REJECTED.test(f.file)).map((f) => ({ file: f.file, rule: f.link ? 'symbolic link' : 'archive or packed binary' }))
  const largest = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 8)
  const wasm = files.filter((f) => f.file.endsWith('.wasm')).map((f) => ({ file: f.file, bytes: f.bytes }))
  return { files: files.length, bytes: total, mb: Math.round(total / 1e4) / 100, wasm, largest, findings, listed: LISTED }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const json = args.includes('--json')
  const rest = args.filter((a) => a !== '--json')
  if (rest.length > 1 || rest.some((a) => a.startsWith('-'))) {
    console.error('usage: node dev/package-size.mjs [folder] [--json]')
    process.exit(2)
  }
  const r = measure(resolve(rest[0] || '.'))
  if (json) console.log(JSON.stringify(r, null, 2))
  else {
    console.log(`package: ${r.files} files, ${r.bytes.toLocaleString('en-US')} bytes (${r.mb} MB)`)
    for (const w of r.wasm) console.log(`raw wasm: ${w.file} ${w.bytes.toLocaleString('en-US')} bytes`)
    console.log('largest: ' + r.largest.map((f) => `${f.file} ${f.bytes.toLocaleString('en-US')}`).join(', '))
    console.log(`listed plugins (${LISTED.counted}): up to ${LISTED.maxMB} MB, median ${LISTED.medianMB} MB, 95th percentile ${LISTED.p95MB} MB; the catalog publishes no limit`)
    for (const f of r.findings) console.log(`FINDING: ${f.file}: ${f.rule}`)
    console.log(r.findings.length ? `FINDINGS: ${r.findings.length}` : 'ok: no archive, packed binary or link')
  }
  process.exit(r.findings.length ? 1 : 0)
}
