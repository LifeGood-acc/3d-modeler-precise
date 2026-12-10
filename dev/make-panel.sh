#!/bin/sh
# editor/panel.html must be a byte copy of editor/index.html. Orca gives a panel entry that is also an editor entry the document API, so the page cannot
# tell it is a panel (measured: boot logged surface "editor" in the panel); the panel therefore needs its own file. This is the one way to make it.
set -eu
cd "$(dirname "$0")/.."
cp editor/index.html editor/panel.html
echo "editor/panel.html = editor/index.html"
