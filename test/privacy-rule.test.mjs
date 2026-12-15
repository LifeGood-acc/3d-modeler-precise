// The privacy check lets through exactly the one publishing identity and branch names under the publisher's name, nothing else
// (review 1142 P2-2: the rule wanted only neutral "... contributors" addresses and was red on every history with the publishing identity).
// Each case runs dev/privacy-check.sh on a throw-away repository; names are put together here so that this file does not match the check.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const P = 'Life' + 'Good'
const AT = '@'
const MAIL = '278775939+' + P + '-acc' + AT + 'users.noreply.github.com'
const OTHER = 'Man' + 'uel'
const PROFILE = P + '.acc'
const SERVICE = 'Git' + 'Hub'
const SERVICE_MAIL = 'noreply' + AT + 'github.com'

function check ({ name = P, mail = MAIL, committerName = name, committerMail = mail, message = 'Add a file', text = 'hello\n', branch = P + '/feature', merge = false, mergeMessage = null, words = true }) {
  const dir = mkdtempSync(join(tmpdir(), 'privacy-rule-'))
  try {
    mkdirSync(join(dir, 'dev'))
    copyFileSync(join(root, 'dev/privacy-check.sh'), join(dir, 'dev/privacy-check.sh'))
    writeFileSync(join(dir, '.gitignore'), 'dev/privacy-words.local\n')
    if (words) writeFileSync(join(dir, 'dev/privacy-words.local'), [OTHER, P.toLowerCase()].join('\n') + '\n')
    const env = { ...process.env, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: mail, GIT_COMMITTER_NAME: committerName, GIT_COMMITTER_EMAIL: committerMail, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
    const git = (...a) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...a], { cwd: dir, env, stdio: 'pipe' })
    git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'Start')
    git('switch', '-qc', branch); writeFileSync(join(dir, 'a.txt'), text); git('add', '-A'); git('commit', '-qm', message)
    if (merge) { git('switch', '-q', 'main'); git('merge', '-q', '--no-ff', '-m', mergeMessage ?? `Merge branch '${branch}' into ${P}/release`, branch) }
    const r = spawnSync('sh', ['dev/privacy-check.sh'], { cwd: dir, encoding: 'utf8' })
    return { code: r.status, out: r.stdout }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

test('the publishing identity, a branch under its name and a merge message naming such branches pass', () => {
  const r = check({ merge: true })
  assert.equal(r.code, 0, r.out)
})

test('another person with the publishing address, or the publishing name with another address, is a finding', () => {
  assert.equal(check({ name: OTHER }).code, 1)
  assert.equal(check({ mail: 'someone' + AT + 'users.noreply.github.com' }).code, 1)
  assert.equal(check({ name: 'Someone', mail: 'someone' + AT + 'users.noreply.github.com', branch: 'feature', words: false }).code, 1)
})

test('the exact public profile name and service committer pass only in the approved pair and role', () => {
  assert.equal(check({ name: PROFILE, committerName: SERVICE, committerMail: SERVICE_MAIL }).code, 0)
  assert.equal(check({ name: PROFILE }).code, 0)
  assert.equal(check({ name: PROFILE, mail: 'other' + AT + 'users.noreply.github.com' }).code, 1)
  assert.equal(check({ name: PROFILE + ' extra' }).code, 1)
  assert.equal(check({ name: SERVICE, mail: SERVICE_MAIL }).code, 1, 'the service identity is not an allowed author')
  assert.equal(check({ committerName: SERVICE, committerMail: 'other' + AT + 'github.com' }).code, 1)
  assert.equal(check({ committerName: 'Someone', committerMail: SERVICE_MAIL }).code, 1)
})

test('the publisher identity in a file or commit message is not covered by the metadata exemption', () => {
  for (const name of [P, PROFILE]) {
    const identity = name + ' <' + MAIL + '>'
    assert.equal(check({ text: identity + '\n' }).code, 1)
    assert.equal(check({ message: identity }).code, 1)
  }
})

test('the name stays a private word everywhere else: in a file, a commit message and a branch of another person', () => {
  assert.equal(check({ text: `made by ${P}\n` }).code, 1)
  assert.equal(check({ message: `${P} did this` }).code, 1)
  assert.equal(check({ branch: OTHER + '/feature' }).code, 1)
  assert.equal(check({ branch: 'x' + P + '/feature' }).code, 1)
})

// review 1151 P2-1: the branch rules of the publisher's name hold only for Git metadata (ref names and "Merge …" lines of commit messages).
// Before, " into <name>/" and "branch '<name>/" were let through everywhere: in a file, in a diff and in any line of a commit message.
test('a branch-like use of the name in a file or in a commit message that is not a merge line is a finding', () => {
  assert.equal(check({ text: `copied into ${P}/private-notes\n` }).code, 1)
  assert.equal(check({ text: `Merge branch '${P}/private-notes' into main\n` }).code, 1)
  assert.equal(check({ text: `see refs/heads/${P}/private-notes\n` }).code, 1)
  assert.equal(check({ message: `Notes copied into ${P}/private-notes` }).code, 1)
  assert.equal(check({ message: `Take the branch '${P}/private-notes'` }).code, 1)
})

// review 1153: the ref form passes only in real ref names (never in a commit message), and merge lines only in real merge commits (more than one parent)
test('the ref form in a commit message and a merge line in a commit that is not a merge are findings; real merge lines still pass', () => {
  assert.equal(check({ message: `see refs/heads/${P}/private-notes` }).code, 1)
  assert.equal(check({ message: `Merge notes into ${P}/private-notes` }).code, 1)
  assert.equal(check({ message: `Merge branch '${P}/private-notes' into main` }).code, 1)
  assert.equal(check({ merge: true, mergeMessage: `Merge branch '${P}/feature' into ${P}/release\n\nsee refs/heads/${P}/private-notes` }).code, 1)
  assert.equal(check({ merge: true, mergeMessage: `Merge remote-tracking branch 'origin/${P}/feature' into ${P}/release` }).code, 0)
})

test('a hunk header that Git cuts inside the repository URL is not a finding (item 1221)', () => {
  // Git puts a line of the file before a change into the hunk header and cuts it after 80 characters: the URL of the repository then
  // ends in the bare handle. The full line is in the diff that added it, so the check reads hunk headers without that context.
  const dir = mkdtempSync(join(tmpdir(), 'privacy-rule-'))
  try {
    mkdirSync(join(dir, 'dev'))
    copyFileSync(join(root, 'dev/privacy-check.sh'), join(dir, 'dev/privacy-check.sh'))
    writeFileSync(join(dir, '.gitignore'), 'dev/privacy-words.local\n')
    writeFileSync(join(dir, 'dev/privacy-words.local'), [OTHER, P.toLowerCase()].join('\n') + '\n')
    const env = { ...process.env, GIT_AUTHOR_NAME: P, GIT_AUTHOR_EMAIL: MAIL, GIT_COMMITTER_NAME: P, GIT_COMMITTER_EMAIL: MAIL, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
    const git = (...a) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...a], { cwd: dir, env, stdio: 'pipe' })
    const url = 'Released versions are the Git tags `v<version>` of [https://github.com/' + P + '-acc/example-plugin](https://github.com/' + P + '-acc/example-plugin).' // the first 80 characters end in the handle
    const lines = (last) => [url, '', '1. one', '2. two', '3. three', '4. four', last, ''].join('\n')
    writeFileSync(join(dir, 'README.md'), lines('before')); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'Start')
    writeFileSync(join(dir, 'README.md'), lines('after')); git('add', '-A'); git('commit', '-qm', 'Change a line')
    assert.match(execFileSync('git', ['log', '-p', '-1', '--no-color'], { cwd: dir, env, encoding: 'utf8' }), new RegExp('^@@ .* @@ Released .*' + P + '-$', 'm'), 'Git cuts the hunk header inside the handle')
    const r = spawnSync('sh', ['dev/privacy-check.sh'], { cwd: dir, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stdout)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
