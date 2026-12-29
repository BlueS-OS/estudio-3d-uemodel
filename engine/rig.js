// Utilidades independientes del renderizador para preparar skinning y pistas.
// Solo se usan las cuatro influencias de mayor peso admitidas por three.js.
export function packWeights(weights, vertexCount, boneCount) {
  const indices = new Uint16Array(vertexCount * 4);
  const values = new Float32Array(vertexCount * 4);
  for (const { vertex, bone, weight } of weights) {
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= vertexCount ||
        !Number.isInteger(bone) || bone < 0 || bone >= boneCount ||
        !Number.isFinite(weight) || weight <= 0) continue;
    const base = vertex * 4;
    for (let slot = 0; slot < 4; slot++) {
      if (weight <= values[base + slot]) continue;
      for (let next = 3; next > slot; next--) {
        indices[base + next] = indices[base + next - 1];
        values[base + next] = values[base + next - 1];
      }
      indices[base + slot] = bone;
      values[base + slot] = weight;
      break;
    }
  }
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    const base = vertex * 4;
    const sum = values[base] + values[base + 1] + values[base + 2] + values[base + 3];
    if (!sum) { indices[base] = 0; values[base] = 1; }
    else for (let slot = 0; slot < 4; slot++) values[base + slot] /= sum;
  }
  return { indices, values };
}

// Busca los fotogramas que rodean un tiempo fraccional (pistas ordenadas por frame).
export function keyPair(keys, frame) {
  if (!keys?.length) return null;
  if (frame <= keys[0].frame) return [keys[0], keys[0], 0];
  const last = keys.length - 1;
  if (frame >= keys[last].frame) return [keys[last], keys[last], 0];
  let low = 0; let high = last;
  while (low + 1 < high) {
    const mid = (low + high) >> 1;
    if (keys[mid].frame <= frame) low = mid;
    else high = mid;
  }
  return [keys[low], keys[high], (frame - keys[low].frame) / (keys[high].frame - keys[low].frame)];
}
