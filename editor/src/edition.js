// Which edition of the plugin this is. This is the PRECISE edition: the fast mesh kernel (manifold-3d) plus the precise kernel (OpenCascade through replicad),
// which is loaded only when a recipe needs it (fillet, chamfer, shell, "engine": "precise") or a STEP copy is asked for. Made by dev/make-precise.mjs from the
// small edition's code; the small edition has `precise: false` here. Tests may switch the flag in a process (it is a plain property).
export const edition = { precise: true }
