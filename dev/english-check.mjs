#!/usr/bin/env node
// English check: public texts are English, except for the linked German root README.
//
//   node dev/english-check.mjs          exit 0 = no German sentence found, exit 1 = findings (listed as file:line: text)
//
// Looked at: every tracked Markdown file (README, CHANGELOG, docs/ and the rest), the text fields of orca-plugin.json and
// package.json, and the comments of the shipped code under editor/ and tools/ (not the strings: the German interface is the translation).
// Not looked at: the interface's translation files (editor/shared/*-strings.js, editor/src/strings*.js), the German entries of the
// language tables, recipe templates, vendored third-party files (editor/vendor/, licenses/, THIRD_PARTY_NOTICES.md) and node_modules.
// A German interface term may be quoted in italics (*Stückliste speichern (CSV)*) or as `code`; such spans are taken out first.
// A line counts as German when, outside those spans, it has an umlaut or ß, a German opening quote („), or two different
// German function words (list below). The same function is used by test/english-text.test.mjs.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const GERMAN_WORDS = [
  'und', 'oder', 'nicht', 'mit', 'für', 'fuer', 'wird', 'werden', 'wurde', 'ist', 'sind', 'eine', 'einen', 'einem', 'einer', 'eines',
  'der', 'dem', 'das', 'dass', 'auf', 'bei', 'auch', 'nur', 'sich', 'kein', 'keine', 'keinen', 'wenn', 'dann', 'aus', 'zum', 'zur',
  'wie', 'noch', 'schon', 'bleibt', 'bleiben', 'du', 'dir', 'dich', 'wir', 'ihr', 'sie', 'ihre', 'diese', 'dieser', 'dieses', 'jetzt',
  'immer', 'nach', 'vor', 'beim', 'vom', 'ohne', 'gegen', 'durch', 'zwischen', 'hier', 'alle', 'weil', 'aber', 'kann', 'können',
  'muss', 'soll', 'neue', 'neuen', 'wählen', 'wähle', 'datei', 'teile', 'ansicht', 'werte', 'werten', 'oben', 'unten', 'links', 'rechts',
];
const WORD_SET = new Set(GERMAN_WORDS);

/** Takes out what may legitimately be German or is not prose: inline code, italic quotes of interface terms, links' targets, HTML tags. */
export function stripAllowed(line) {
  return line
    .replace(/`[^`]*`/g, ' ')
    .replace(/\*\*([^*]+)\*\*/g, ' $1 ')
    .replace(/(^|[^*\w])\*[^*\s][^*]*?\*(?![*\w])/g, '$1 ')
    .replace(/(^|[^_\w])_[^_\s][^_]*?_(?![_\w])/g, '$1 ')
    .replace(/\]\([^)]*\)/g, '] ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/<[^>]*>/g, ' ');
}

/** Why this line reads as German, or '' when it does not. */
export function germanReason(line) {
  const t = stripAllowed(line);
  if (/[äöüÄÖÜß]/.test(t)) return 'umlaut or ß';
  if (t.includes('„')) return 'German quote mark';
  const words = (s) => { const hits = new Set(); for (const w of s.toLowerCase().match(/[a-zäöüß]+/g) || []) if (WORD_SET.has(w)) hits.add(w); return hits; };
  const hits = words(t);
  if (hits.size >= 2) return `German words: ${[...hits].join(', ')}`;
  // an italic quote is for an interface term, never for a whole German sentence
  for (const m of line.matchAll(/(?:^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])|(?:^|[^_\w])_([^_\s][^_]*?)_(?![_\w])/g)) {
    const q = words(m[1] ?? m[2]);
    if (q.size >= 2) return `German sentence in italics: ${[...q].join(', ')}`;
  }
  return '';
}

/** The lines of prose in a Markdown text (fenced code blocks skipped), as [lineNumber, text]. */
export function markdownLines(text) {
  const out = []; let fence = false;
  text.split('\n').forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return; }
    if (!fence) out.push([i + 1, l]);
  });
  return out;
}

/** The comment text of a JS/CSS/HTML source, as [lineNumber, text] (strings are never comments here: only whole-line and trailing comments). */
export function commentLines(text) {
  const out = []; let block = false;
  text.split('\n').forEach((l, i) => {
    const s = l.trim();
    if (block) { out.push([i + 1, s.replace(/\*\/.*$/, '')]); if (s.includes('*/')) block = false; return; }
    if (s.startsWith('/*') || s.startsWith('<!--')) { out.push([i + 1, s]); if (!s.includes('*/') && !s.includes('-->')) block = s.startsWith('/*'); return; }
    if (s.startsWith('//') || s.startsWith('*')) { out.push([i + 1, s]); return; }
    const m = l.match(/\s\/\/\s(.*)$/);
    if (m && !/['"`][^'"`]*\s\/\/\s/.test(l)) out.push([i + 1, m[1]]);
  });
  return out;
}

/** The text fields of a JSON manifest, as [lineNumber, text] (keys named "de" and their values are translations and skipped). */
export function jsonTextLines(text) {
  return text.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => !/"de"\s*:/.test(l));
}

const GERMAN_README = 'README.de.md';
const ENGLISH_README = 'README.md';

const SKIP = /^(node_modules|editor\/vendor|licenses)\/|^THIRD_PARTY_NOTICES\.md$|(^|\/)[a-z-]*-strings\.js$|^editor\/src\/strings[^/]*\.js$/;

/** Which reader a tracked file goes through, or null when it is not a public text of this check. */
export function kindOf(file) {
  if (file === GERMAN_README || SKIP.test(file)) return null;
  if (/\.md$/i.test(file)) return 'md';
  if (file === 'orca-plugin.json' || file === 'package.json') return 'json';
  if (/^(editor|tools)\/.*\.(m?js|css|html)$/.test(file)) return 'comments';
  return null;
}

/** Findings for one file's text: [{ line, reason, text }]. */
export function checkText(file, text) {
  const kind = kindOf(file); if (!kind) return [];
  const lines = kind === 'md' ? markdownLines(text) : kind === 'json' ? jsonTextLines(text) : commentLines(text);
  const out = [];
  for (const [line, l] of lines) { const reason = germanReason(l); if (reason) out.push({ line, reason, text: l.trim().slice(0, 160) }); }
  return out;
}

/** Validate the bidirectional translation links in actual Markdown prose. */
export function translationLinkProblems(english, german) {
  function linksTo(text, target) {
    if (typeof text !== 'string') return false;
    return markdownLines(text).some(([, line]) => {
      const prose = line.replace(/\x60[^\x60]*\x60/g, '');
      const links = prose.matchAll(/(?<!!)\[[^\]\n]+\]\(\s*(?:\.\/)?([^\s)#]+)(?:#[^\s)]*)?\s*\)/g);
      return [...links].some((match) => match[1] === target);
    });
  }
  const out = [];
  if (typeof german !== 'string') {
    out.push({ file: GERMAN_README, line: 1, reason: 'German README is missing', text: '' });
    return out;
  }
  if (!linksTo(english, GERMAN_README)) out.push({ file: ENGLISH_README, line: 1, reason: 'Missing German README link', text: '' });
  if (!linksTo(german, ENGLISH_README)) out.push({ file: GERMAN_README, line: 1, reason: 'Missing English README link', text: '' });
  return out;
}

export function checkRepo(root) {
  const files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  const out = [];
  for (const f of files) { if (!kindOf(f)) continue; for (const x of checkText(f, readFileSync(path.join(root, f), 'utf8'))) out.push({ file: f, ...x }); }
  const readTracked = (f) => files.includes(f) ? readFileSync(path.join(root, f), 'utf8') : undefined;
  out.push(...translationLinkProblems(readTracked(ENGLISH_README), readTracked(GERMAN_README)));
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const found = checkRepo(root);
  for (const x of found) console.log(`${x.file}:${x.line}: ${x.reason}: ${x.text}`);
  if (found.length) { console.log(`ENGLISH CHECK FAILED: ${found.length} German line(s) in public texts`); process.exit(1); }
  console.log('ENGLISH CHECK PASSED: public texts are English except the linked German README');
}
