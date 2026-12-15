#!/bin/sh
# Privacy check: nothing private may be in this repository, neither in a file nor anywhere in the Git history.
#
#   sh dev/privacy-check.sh          exit 0 = no findings, exit 1 = findings (listed)
#
# It looks in (1) every tracked and untracked-but-not-ignored file (a .wasm.gz is looked at unpacked), (2) the full history of ALL branches and tags
# (every diff, every commit message, author and committer), (3) branch and tag names, (4) image metadata of the PNG files (text, EXIF, time chunks).
# Looked for: absolute user paths, e-mail addresses (except noreply ones; vendored third-party files, licenses, PNG and gzip bytes are exempt from this one
# rule: compressed bytes match the pattern by chance, and a PNG can carry text only in the metadata chunks that section 4 looks for), access tokens and private keys, names of private projects and tools, and any extra words listed one per line in
# dev/privacy-words.local (git-ignored, so that private names never get into the repository by being listed here).
# Patterns are written with a bracketed letter so that this file does not match itself.
set -u
LC_ALL=C; export LC_ALL
cd "$(dirname "$0")/.." || exit 2
found=0
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

pat_common='/Use[r]s/|/hom[e]/[a-z]|C:\\Use[r]s|mac[m]ap|3D-[M]ac|[~]/(Movies|Documents|Desktop|Downloads)/|/priva[t]e/(var|tmp)/|/Volume[s]/|plugins/_[s]hared|[~]/orca/'
pat_tokens='gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|sk-[A-Za-z0-9_-]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|BEGIN [A-Z ]*PRIVATE KEY|npm_[A-Za-z0-9]{30,}|GH_TOKEN=[A-Za-z0-9]'
pat_mail='[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}'
mail_ok='noreply|no-reply|@invalid\.example'
words=''
[ -f dev/privacy-words.local ] && words=$(grep -v '^[[:space:]]*\(#\|$\)' dev/privacy-words.local | paste -sd'|' -)
# without the word list (it is never published) only the generic rules apply: say so, and let PRIVACY_REQUIRE_WORDS=1 turn it into a failure
if [ ! -f dev/privacy-words.local ]; then
  echo "note: dev/privacy-words.local is missing, so only the generic rules (paths, e-mail addresses, tokens, identities) apply, not the private word list"
  [ "${PRIVACY_REQUIRE_WORDS:-}" = 1 ] && { echo "PRIVACY CHECK FAILED: the word list is required (PRIVACY_REQUIRE_WORDS=1)"; exit 2; }
fi

# the publisher account name is meant to be public, and Emscripten's virtual home is a fixed string of the OpenCascade glue: take both out before the search
# Author and committer exceptions are applied only to their own metadata in section 3.
strip_public() { sed -e 's#/home/web_user#EMSCRIPTEN_HOME#g' -e 's/L[i]feGood-acc/PUBLISHER/g' -e 's/l[i]fegood-acc/PUBLISHER/g'; }
# Branch names under the publisher's name are public only in Git metadata, never in a file or a diff (review 1151 P2-1): in real ref names
# (refs/heads|tags|remotes/<remote>/<name>/…, only in the list of refs, never in a commit message) and in the merge lines of real merge
# commits (more than one parent; lines "Merge … branch '<name>/…'" or "Merge … into <name>/…"; review 1153). Every other name, address or
# use of the word still counts, also " into <name>/" in a file, in another line of a message or in a commit that is not a merge.
strip_refs() { strip_public | sed -E -e 's#^(refs/(heads|tags|remotes/[A-Za-z0-9._-]+)/)L[i]feGood/#\1PUBLISHER_BRANCH/#'; }
# stdin = messages of merge commits only (git log --merges, so no text in a message can make a commit count as a merge)
strip_merge_messages() { strip_public | sed -E -e "/^Merge /s#(branch '(origin/)?)L[i]feGood/#\\1PUBLISHER_BRANCH/#g" -e '/^Merge /s#( into )L[i]feGood/#\1PUBLISHER_BRANCH/#g'; }

report() { # $1 = label, stdin = findings
  n=$(wc -l < "$tmp/f"); if [ "$n" -gt 0 ]; then echo "FINDINGS ($1): $n"; if [ "${CI:-}" = true ] || [ "${GITHUB_ACTIONS:-}" = true ]; then echo "Finding details withheld in CI."; else head -20 "$tmp/f" | cut -c1-200; fi; found=$((found + n)); else echo "ok: $1"; fi
}

scan_stream() { # stdin = text, $1 = "refs" for the list of ref names, "merge-messages" for messages of merge commits (other messages, file contents and diffs: no argument); prints matching lines with the rule that hit (the text is buffered: every rule must see all of it; the token rule skips lines over 2000 characters, i.e. embedded base64, which matches token shapes by chance)
  cat > "$tmp/scan.in"
  case "${1:-}" in refs) strip_refs;; merge-messages) strip_merge_messages;; *) strip_public;; esac < "$tmp/scan.in" > "$tmp/scan.txt"
  grep -aEn "$pat_common" "$tmp/scan.txt" | sed 's/^/path-or-private-name: /'
  if [ -n "$words" ]; then grep -aEin "$words" "$tmp/scan.txt" | sed 's/^/private-word: /'; fi
  awk 'length($0) < 2000' "$tmp/scan.txt" | grep -aEn "$pat_tokens" | sed 's/^/token: /'
}

# 1) files
files=$(git ls-files -co --exclude-standard)
: > "$tmp/f"
for f in $files; do
  case "$f" in dev/privacy-check.sh) continue;; esac
  { case "$f" in
      # a WebAssembly file shipped as gzip is looked at unpacked (the compressed bytes cannot show a path)
      *.wasm.gz) gunzip -c < "$f" 2>/dev/null | scan_stream;;
      *) scan_stream < "$f";;
    esac; case "$f" in editor/vendor/*|licenses/*|THIRD_PARTY_NOTICES.md|package-lock.json|*.png|*.wasm.gz) ;; *) strip_public < "$f" | grep -aEon "$pat_mail" | grep -aviE "$mail_ok" | sed 's/^/e-mail: /';; esac; } | sed "s|^|$f: |" >> "$tmp/f"
done
report "files ($(echo "$files" | wc -l | tr -d ' ') files)"

# 2) history, all refs: every message (Git metadata) and every diff (file contents), each scanned with its own rules
: > "$tmp/f"
git log --all --no-merges --no-color --format='COMMIT %H%n%B' > "$tmp/history-msg"
git log --all --merges --no-color --format='COMMIT %H%n%B' > "$tmp/history-merge"
# hunk headers without Git's function context: it repeats a line of the file that a diff of its own already shows in full, and Git cuts it
# after 80 characters, which can split the publisher's handle so that strip_public no longer sees it (item 1221: a README line with the repository URL)
git log --all -p --no-color --format='COMMIT %H' | sed -E 's/^(@@ [^@]+ @@).*/\1/' > "$tmp/history"
# e-mail rule: not for vendored third-party files (editor/vendor, licenses, notices, lock file); the diff header tells which file a line belongs to
awk '/^diff --git /{skip = ($0 ~ / b\/(editor\/vendor\/|licenses\/|THIRD_PARTY_NOTICES\.md|package-lock\.json)/)} !skip' "$tmp/history" > "$tmp/history-own"
{ scan_stream < "$tmp/history-msg" | sed 's/^/message: /'; scan_stream merge-messages < "$tmp/history-merge" | sed 's/^/merge message: /'; scan_stream < "$tmp/history" | sed 's/^/diff: /'
  cat "$tmp/history-msg" "$tmp/history-merge" "$tmp/history-own" | grep -aEon "$pat_mail" | grep -aviE "$mail_ok" | sed 's/^/e-mail: /'; } | sed 's/^/history: /' >> "$tmp/f"
report "history ($(git rev-list --all --count) commits, $(git for-each-ref refs/heads refs/tags | wc -l | tr -d ' ') refs)"

# 3) identities and ref names. Exact public identities are exempt only in the metadata role for which they are approved.
# The historical publishing name and its public profile name share one exact GitHub noreply address.
: > "$tmp/f"
publisher_id='L[i]feGood(\.acc)? <278775939\+L[i]feGood-acc@users\.noreply\.github\.com>'
service_committer='G[i]tHub <norepl[y]@github\.com>'
neutral_id='[A-Za-z0-9 .-]+ contributors <[^ ]*(noreply|invalid\.example)[^ ]*>'
check_identities() {
  role=$1; allowed=$2
  grep -vxE "$allowed" "$tmp/$role" > "$tmp/identity-rest"
  { scan_stream < "$tmp/identity-rest" | sed "s/^/$role: /"
    grep -vxE "$neutral_id" "$tmp/identity-rest" | sed "s/^/$role identity not allowed: /"; } >> "$tmp/f"
}
git log --all --format='%an <%ae>' | sort -u > "$tmp/author"
git log --all --format='%cn <%ce>' | sort -u > "$tmp/committer"
check_identities author "$publisher_id"
check_identities committer "$publisher_id|$service_committer"
git for-each-ref --format='%(refname) %(taggername) %(taggeremail)' | scan_stream refs | sed 's/^/ref: /' >> "$tmp/f"
git config --local --get-regexp '^(user|remote)\.' 2>/dev/null | grep -aE 'remote\..*url|user\.email' | grep -aviE "$mail_ok|github\.com[/:]LifeGood-acc/" | sed 's/^/local git config: /' >> "$tmp/f"
report "identities (author: neutral contributors or exact publisher; committer: those or exact GitHub service identity) and ref names"

# 4) image metadata
: > "$tmp/f"
for f in $(echo "$files" | grep -iE '\.(png|jpe?g|webp|gif)$'); do
  python3 - "$f" <<'PY' >> "$tmp/f"
import sys, struct
p = sys.argv[1]; d = open(p, 'rb').read()
if d[:8] == b'\x89PNG\r\n\x1a\n':
    i = 8
    while i < len(d):
        n, t = struct.unpack('>I4s', d[i:i+8]); t = t.decode('latin1')
        if t in ('tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME'):
            print(f'{p}: metadata chunk {t}')
        i += 12 + n
else:
    if b'Exif' in d[:64] or b'http://ns.adobe.com' in d: print(f'{p}: EXIF/XMP present')
PY
  grep -aEq "$pat_common|$pat_tokens${words:+|$words}" "$f" && echo "$f: private string inside the image bytes" >> "$tmp/f"
done
report "image metadata"

# 5) public texts are English, except for the linked root README.de.md: README, CHANGELOG, docs, manifest and shipped code comments,
# outside that exception no German sentence (interface terms may be quoted in italics). Rules are in dev/english-check.mjs; a copy of this script
# without that file (the throw-away repositories of test/privacy-rule.test.mjs) skips this step, test/english-text.test.mjs makes sure it is here.
: > "$tmp/f"
if [ -f dev/english-check.mjs ]; then
  node dev/english-check.mjs 2>&1 | grep -v '^ENGLISH CHECK ' >> "$tmp/f"
  report "public texts in English (dev/english-check.mjs)"
fi

if [ "$found" -gt 0 ]; then echo "PRIVACY CHECK FAILED: $found finding(s)"; exit 1; fi
echo "PRIVACY CHECK PASSED: 0 findings$([ -f dev/privacy-words.local ] || echo ' (generic rules only: no word list)')"
