import test from 'node:test';
import assert from 'node:assert/strict';
import { kindOf, checkText, translationLinkProblems } from '../dev/english-check.mjs';

test('only the exact root German README is exempt', () => {
  assert.equal(kindOf('README.de.md'), null);
  for (const filename of ['docs/README.de.md', 'CHANGELOG.de.md', 'readme.de.md']) assert.equal(kindOf(filename), 'md');
  assert.equal(checkText('README.de.md', 'Dies ist eine Übersetzung.').length, 0);
  assert.notEqual(checkText('docs/README.de.md', 'Dies ist eine Übersetzung.').length, 0);
});
test('existing code and manifest checks remain active', () => {
  assert.notEqual(checkText('editor/example.js', '// Dies ist eine Prüfung.').length, 0);
  assert.notEqual(checkText('package.json', '{"description": "Dies ist eine Prüfung."}').length, 0);
});
test('translation links must point both ways', () => {
  assert.deepEqual(translationLinkProblems('English · [Deutsch](README.de.md)', '[English](README.md) · Deutsch'), []);
  assert.equal(translationLinkProblems('English', '[English](README.md)').length, 1);
  assert.equal(translationLinkProblems('[Deutsch](README.de.md)', 'Deutsch').length, 1);
  assert.equal(translationLinkProblems('[Deutsch](README.de.md)', undefined).length, 1);
});
test('links can have anchors or a relative prefix', () => {
  assert.deepEqual(translationLinkProblems('[Deutsch](./README.de.md#start)', '[English](./README.md#start)'), []);
});
test('code blocks, inline code and image links are not translation links', () => {
  const germany = '[English](README.md)';
  for (const fake of ['~~~md\n[Deutsch](README.de.md)\n~~~', '\x60[Deutsch](README.de.md)\x60', '![Deutsch](README.de.md)', '[Deutsch](elsewhere/README.de.md)']) assert.equal(translationLinkProblems(fake, germany).length, 1);
});

import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkRepo } from '../dev/english-check.mjs';

test('tracked German README stays mandatory, and other tracked files are still checked', () => {
  const root = mkdtempSync(join(tmpdir(), 'language-check-fixture-'));
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
    git('init', '-q');
    writeFileSync(join(root, 'README.md'), 'English · [Deutsch](README.de.md)\n');
    git('add', 'README.md');
    assert.equal(checkRepo(root).length, 1);
    writeFileSync(join(root, 'README.de.md'), '[English](README.md) · Deutsch\nDies ist eine Übersetzung.\n');
    git('add', 'README.de.md');
    assert.deepEqual(checkRepo(root), []);
    writeFileSync(join(root, 'CHANGELOG.md'), 'Dies ist eine Änderung.\n');
    git('add', 'CHANGELOG.md');
    assert.ok(checkRepo(root).some(x => x.file === 'CHANGELOG.md'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('the repository has mutually linked English and German README files', () => {
  const english = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const german = readFileSync(new URL('../README.de.md', import.meta.url), 'utf8');
  assert.notEqual(english, german);
  assert.match(german, /[äöüÄÖÜß]/);
  assert.deepEqual(translationLinkProblems(english, german), []);
  assert.deepEqual(checkText('README.md', english), []);
});
