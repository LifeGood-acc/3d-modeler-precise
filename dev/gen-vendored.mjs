#!/usr/bin/env node
// Writes docs/VENDORED.md (small edition) from dev/vendor.json and the files themselves (sizes and SHA-256 are measured, not copied).
//
//   node dev/gen-vendored.mjs            rewrites docs/VENDORED.md
//   node dev/gen-vendored.mjs --check    exit 1 when docs/VENDORED.md is not what the files and dev/vendor.json give (a unit test runs this)
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const sha = (b) => createHash('sha256').update(b).digest('hex')
const fmt = (n) => n.toLocaleString('en-US') + ' B'

export function render(r = root) {
  const manifest = JSON.parse(readFileSync(join(r, 'dev', 'vendor.json'), 'utf8'))
  const plugin = JSON.parse(readFileSync(join(r, 'orca-plugin.json'), 'utf8'))
  const out = []
  let total = 0
  out.push(`# Vendored third-party files

Every file below \`editor/vendor/\` is a third-party file that this project does **not** write. Each one is a copy of a file in a pinned npm package, except where a note says otherwise. This page lists, for every such file, where it comes from, its version, its license, its size and its SHA-256, and how to verify and rebuild it. Sizes and SHA-256 values were measured on the files of this folder (version ${plugin.version}) and agree with \`dev/vendor.json\`; \`node dev/gen-vendored.mjs --check\` (run by a unit test) fails when this page and the files drift apart.

## Verify and rebuild

\`\`\`sh
npm ci                         # installs the exact packages locked in package-lock.json (integrity hashes)
npm run build                  # copies the files out of node_modules into editor/vendor
npm run verify-build           # compares what the locked packages give with the files in the folder (exit 1 on any difference)
node dev/vendor.mjs --check    # offline: the SHA-256 of every vendored file against dev/vendor.json
node dev/vendor.mjs --update   # fetches each package with \`npm pack\`, checks its integrity and rewrites the files
\`\`\`

\`dev/vendor.json\` is the machine-readable source of this page (package, version, tarball integrity, file path inside the package, SHA-256). \`THIRD_PARTY_NOTICES.md\` has the license notices and \`LICENSES.md\` the one-page list. Anything that is not listed here is the project's own code (MIT, see \`LICENSE\`), including \`editor/shared/\`. No file listed here is minified, compressed or edited by this project: each one is byte for byte the file of the npm package (the small edition has no patched file and no file that is not from an npm package).

\`npm ci\` also installs the packages that \`manifold-3d\` needs for its own tools (for example \`sharp\` and \`@gltf-transform/*\`); they are only used when somebody runs those tools and **none of their files is part of this plugin** (see \`package-lock.json\`).
`)
  for (const pkg of manifest.packages) {
    out.push(`## ${pkg.name} ${pkg.version} (${pkg.license})\n`)
    out.push(`- npm: https://www.npmjs.com/package/${pkg.name}/v/${pkg.version}`)
    out.push(`- source: ${pkg.source}`)
    out.push(`- tarball integrity: \`${pkg.integrity}\` (equals the entry in \`package-lock.json\`)`)
    if (pkg.note) out.push(`- note: ${pkg.note}`)
    out.push('')
    out.push('| File in this repository | Path in the package | Size | License | SHA-256 |')
    out.push('| --- | --- | ---: | --- | --- |')
    let sub = 0
    for (const f of pkg.files) {
      const p = join(r, f.to)
      const data = existsSync(p) ? readFileSync(p) : null
      if (!data) throw new Error(`${f.to} is missing`)
      sub += data.length
      const isLicense = /(^|\/)(LICENSE[^/]*)$/.test(f.to)
      const lic = isLicense ? 'license text' : `${pkg.license} (${pkg.name} ${pkg.version})`
      const from = `\`${f.from}\``
      const hash = `\`${sha(data)}\``
      out.push(`| \`${f.to}\` | ${from} | ${fmt(data.length)} | ${lic} | ${hash} |`)
    }
    total += sub
    out.push('')
    out.push(`Subtotal of this package: ${fmt(sub)}.\n`)
  }
  out.push(`Total of all files listed on this page: ${fmt(total)}.\n`)
  return out.join('\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const target = join(root, 'docs', 'VENDORED.md')
  const text = render()
  if (process.argv[2] === '--check') {
    const have = existsSync(target) ? readFileSync(target, 'utf8') : ''
    if (have !== text) {
      console.error('docs/VENDORED.md is not up to date: run `node dev/gen-vendored.mjs`')
      process.exit(1)
    }
    console.log('docs/VENDORED.md is up to date')
  } else {
    writeFileSync(target, text)
    console.log('wrote docs/VENDORED.md')
  }
}
