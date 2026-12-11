# 3D Modeler Precise 0.16.1

A small fix release: the export size verdict.

## What is new

- **Export size verdict corrected:** a copy is judged against one limit for opening in a tab, 50 MiB for every format (binary or text), and against 64 MiB for the Save dialog. This corrects the statement in 0.14.3 / 0.16.0 that binary copies open in a tab up to 64 MiB. Measured in the Orca window (1.4.305): a binary STL of 54.9 MB is refused with "File too large: 54.9MB exceeds 50MB limit", one of 45 MB opens.

## Permissions

Unchanged: `sandboxed-ui`, no capabilities, no network, no `eval`.
