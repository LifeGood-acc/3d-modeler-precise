#!/bin/sh
# Fetches the corresponding source of the LGPL-2.1 part (OpenCascade) at the pinned commits into a folder you name (LGPL-2.1 §6).
# usage: sh dev/fetch-source.sh <empty-folder>
# The commits and tree checksums are the ones licenses/source/SOURCES.md lists; the script checks that each checkout is exactly that commit AND has exactly that tree (the git tree hash is a checksum of every file's content and name).
set -eu
dest="${1:?usage: sh dev/fetch-source.sh <folder>}"
mkdir -p "$dest"
get() { # name url commit tree
  d="$dest/$1"
  mkdir -p "$d"
  git -C "$d" init -q
  git -C "$d" fetch -q --depth 1 "$2" "$3"
  git -C "$d" checkout -q FETCH_HEAD
  got=$(git -C "$d" rev-parse HEAD)
  [ "$got" = "$3" ] || { echo "MISMATCH $1: $got" >&2; exit 1; }
  tree=$(git -C "$d" rev-parse 'HEAD^{tree}')
  [ "$tree" = "$4" ] || { echo "TREE MISMATCH $1: $tree" >&2; exit 1; }
  [ -z "$(git -C "$d" status --porcelain)" ] || { echo "FILES CHANGED $1" >&2; exit 1; } # the files on disk are the ones of that commit
  echo "ok $1 commit $got tree $tree"
}
get replicad https://github.com/sgenoud/replicad 5e4ad9bb5a35bb9ae0571e91c25fa1897ba0570c ea6a672bafc68ea6ff7ebb6d4ed8741af766b00a
get opencascade.js https://github.com/taucad/opencascade.js 341fa789f49ce73db76a0209d89ae518cc64a52d 79a82b7b02c4cd5d95affa03e116b052f8039f37
get OCCT https://github.com/Open-Cascade-SAS/OCCT b8f597c677811d1f9f4d8a97f5ae2825c0353a42 76543d44e49c73bfffa2d141089e6c5add106f9a
