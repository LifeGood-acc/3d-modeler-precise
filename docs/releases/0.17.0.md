# 3D Modeler Precise 0.17.0

## What is new

- **Revisioned exports.** The export dialog shows the copy's size, units, up axis and format limitations. STEP preparation shows the recipe step separately from file writing and can be cancelled and retried. The suggested filename identifies the recipe revision. Orca receives the prepared bytes when its Save dialog opens. After that handoff, the plugin cannot replace or withdraw them. If you edit the recipe while the dialog is open, cancel the dialog and prepare a fresh export. Confirming the open dialog saves the earlier revision.
- **Hole spacing and rim measurement.** Hole guides show spacing between confirmed rims on the same finished part. Tool positions without a confirmed rim are called out separately. In the circle tool, **Pick hole rim** shows the recipe diameter when you select three highlighted points on the same confirmed rim. Ordinary three-point measurement still gives an estimate from the mesh.
- **Wall thickness checks.** The Check pane shows progress and lets you cancel or rerun a wall scan. It labels results from earlier revisions and distinguishes no usable samples, isolated thin samples and a thin-wall warning. The result is a sampling estimate.
- **Documentation and checks.** The repository now includes a German README, an updated STEP export screenshot and a workflow diagram. The test runner works across platforms, and GitHub Actions checks Node 20 and 24, the vendored build and the published files and history.

## Permissions and source

The execution profile is `sandboxed-ui`, with no capabilities, no network and no `eval`. The corresponding OpenCascade source is attached as `replicad-opencascadejs-1.2.1-corresponding-source.tar.gz`.
