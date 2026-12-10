// A fingerprint of a mesh (every coordinate), to tell "the same shape" from "a changed one" (measurements stay only on the same shape). FNV-1a over the float bits.
export function meshSignature(positions) {
  const f = positions instanceof Float32Array ? positions : Float32Array.from(positions)
  const u = new Uint32Array(f.buffer, f.byteOffset, f.length)
  let h = 2166136261
  for (let i = 0; i < u.length; i++) {
    h ^= u[i]
    h = Math.imul(h, 16777619) >>> 0
  }
  return `${f.length}:${h.toString(16)}`
}
