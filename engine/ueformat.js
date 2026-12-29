// WuWa Studio · lector propio del formato UEFormat (.uemodel / .ueanim).
// Implementación independiente pensada para el visor del estudio: sin dependencias
// externas y con errores claros en español cuando un archivo no es válido.

const MAGIC = 'UEFORMAT';
const decoder = new TextDecoder();
const MAX_CHUNKS = 4096;

class Cursor {
  constructor(view, start = 0, end = view.byteLength) {
    this.view = view;
    this.pos = start;
    this.end = end;
  }

  get left() { return this.end - this.pos; }
  eof() { return this.pos >= this.end; }

  need(bytes) {
    if (!Number.isInteger(bytes) || bytes < 0 || this.pos + bytes > this.end) {
      throw new RangeError('Archivo UEFormat incompleto o con un tamaño de bloque inválido.');
    }
  }

  i32() { this.need(4); const value = this.view.getInt32(this.pos, true); this.pos += 4; return value; }
  u32() { this.need(4); const value = this.view.getUint32(this.pos, true); this.pos += 4; return value; }
  u16() { this.need(2); const value = this.view.getUint16(this.pos, true); this.pos += 2; return value; }
  u8() { this.need(1); return this.view.getUint8(this.pos++); }
  f32() { this.need(4); const value = this.view.getFloat32(this.pos, true); this.pos += 4; return value; }

  str() {
    const length = this.i32();
    this.need(length);
    const bytes = new Uint8Array(this.view.buffer, this.view.byteOffset + this.pos, length);
    this.pos += length;
    return decoder.decode(bytes).replace(/\0+$/, '');
  }

  sub(size) {
    this.need(size);
    const child = new Cursor(this.view, this.pos, this.pos + size);
    this.pos += size;
    return child;
  }

  floatArray(count) {
    this.need(count * 4);
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) { out[i] = this.view.getFloat32(this.pos, true); this.pos += 4; }
    return out;
  }

  uint32Array(count) {
    this.need(count * 4);
    const out = new Uint32Array(count);
    for (let i = 0; i < count; i++) { out[i] = this.view.getUint32(this.pos, true); this.pos += 4; }
    return out;
  }

  skip(bytes) {
    this.need(bytes);
    this.pos += bytes;
  }
}

function asArrayBuffer(input) {
  if (input instanceof ArrayBuffer) return input;
  if (ArrayBuffer.isView(input)) return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
  throw new TypeError('Se esperaba un ArrayBuffer con el contenido del archivo UEFormat.');
}

function checkCount(count, label, minBytesPerItem = 0, cursor = null) {
  if (!Number.isInteger(count) || count < 0 || count > 50_000_000) {
    throw new Error(`Contador inválido en ${label}: ${count}.`);
  }
  if (cursor && minBytesPerItem && count * minBytesPerItem > cursor.left) {
    throw new Error(`El bloque ${label} declara más datos de los que contiene el archivo.`);
  }
}

function readHeader(buffer, expectedType) {
  if (buffer.byteLength < 16) throw new Error('El archivo es demasiado pequeño para ser UEFormat.');
  const magic = decoder.decode(new Uint8Array(buffer, 0, 8));
  if (magic !== MAGIC) throw new Error('El archivo no tiene la cabecera UEFORMAT.');
  const cursor = new Cursor(new DataView(buffer), 8);
  const type = cursor.str();
  if (type !== expectedType) throw new Error(`Se esperaba un archivo ${expectedType} y se recibió ${type || 'desconocido'}.`);
  const version = cursor.u8();
  const name = cursor.str();
  if (version >= 10) cursor.str(); // ruta de origen que añaden las versiones recientes
  if (cursor.u8() !== 0) throw new Error(`${name}: los archivos UEFormat comprimidos todavía no están soportados.`);
  return { cursor, version, name };
}

// Versión 10 o superior: lista de bloques con nombre y tamaño, y el contador dentro de cada bloque.
function readChunks(cursor) {
  const count = cursor.i32();
  if (count < 0 || count > MAX_CHUNKS) throw new Error(`Lista de bloques inválida (${count}).`);
  const chunks = [];
  for (let i = 0; i < count; i++) {
    const name = cursor.str();
    const size = cursor.i32();
    chunks.push({ name, cursor: cursor.sub(size) });
  }
  return chunks;
}

// Versiones anteriores: bloques consecutivos con nombre, contador y tamaño.
function* readLegacyChunks(cursor) {
  while (!cursor.eof()) {
    const name = cursor.str();
    const count = cursor.i32();
    const size = cursor.i32();
    yield { name, count, cursor: cursor.sub(size) };
  }
}

function normalizeQuat(q) {
  const length = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!length) return [0, 0, 0, 1];
  return [q[0] / length, q[1] / length, q[2] / length, q[3] / length];
}

// UE es Z-arriba y diestro invertido; el formato lo pasa a un espacio Z-arriba diestro
// negando Y (posiciones, normales, tangentes y morphs) y ajustando los cuaterniones.
function flipYVector(array) {
  for (let i = 1; i < array.length; i += 3) array[i] = -array[i];
}

function flipBone(bone) {
  bone.position = [bone.position[0], -bone.position[1], bone.position[2]];
  bone.rotation = normalizeQuat([bone.rotation[0], -bone.rotation[1], bone.rotation[2], -bone.rotation[3]]);
}

function readBones(cursor, count, hasScale) {
  checkCount(count, 'BONES', hasScale ? 44 : 32, cursor);
  const bones = [];
  for (let i = 0; i < count; i++) {
    const name = cursor.str();
    const parent = cursor.i32();
    const position = [cursor.f32(), cursor.f32(), cursor.f32()];
    const rotation = normalizeQuat([cursor.f32(), cursor.f32(), cursor.f32(), cursor.f32()]);
    const scale = hasScale ? [cursor.f32(), cursor.f32(), cursor.f32()] : [1, 1, 1];
    bones.push({ name, parent, position, rotation, scale });
  }
  return bones;
}

function readSockets(cursor, count) {
  checkCount(count, 'SOCKETS', 24, cursor);
  const sockets = [];
  for (let i = 0; i < count; i++) {
    const name = cursor.str();
    const bone = cursor.str();
    const position = [cursor.f32(), cursor.f32(), cursor.f32()];
    const rotation = normalizeQuat([cursor.f32(), cursor.f32(), cursor.f32(), cursor.f32()]);
    const scale = [cursor.f32(), cursor.f32(), cursor.f32()];
    sockets.push({ name, bone, position, rotation, scale });
  }
  return sockets;
}

function emptyLod(name) {
  return {
    name,
    positions: new Float32Array(0),
    indices: new Uint32Array(0),
    normals: null,
    tangents: null,
    binormalSigns: null,
    uvs: [],
    materials: [],
    weights: [],
    colors: [],
    morphs: [],
  };
}

function readMorphTargets(cursor, count) {
  checkCount(count, 'MORPHTARGETS', 8, cursor);
  const morphs = [];
  for (let i = 0; i < count; i++) {
    const name = cursor.str();
    const points = cursor.i32();
    checkCount(points, 'morph', 28, cursor);
    const deltas = new Float32Array(points * 3);
    const vertices = new Uint32Array(points);
    for (let p = 0; p < points; p++) {
      deltas[p * 3] = cursor.f32();
      deltas[p * 3 + 1] = cursor.f32();
      deltas[p * 3 + 2] = cursor.f32();
      cursor.skip(12); // deltas auxiliares de normal/tangente que el visor no usa
      vertices[p] = cursor.u32();
    }
    if (points > 0) morphs.push({ name, group: '', vertices, deltas });
  }
  return morphs;
}

function readLodStreams(name, streams, modern) {
  const lod = emptyLod(name);
  for (const stream of streams) {
    const { name: type, cursor } = stream;
    const count = modern ? cursor.i32() : stream.count;
    switch (type) {
      case 'VERTICES':
        checkCount(count, type, 12, cursor);
        lod.positions = cursor.floatArray(count * 3);
        break;
      case 'INDICES':
        checkCount(count, type, 4, cursor);
        lod.indices = cursor.uint32Array(count);
        break;
      case 'NORMALS': {
        checkCount(count, type, 16, cursor);
        const raw = cursor.floatArray(count * 4);
        lod.normals = new Float32Array(count * 3);
        lod.binormalSigns = new Float32Array(count);
        for (let i = 0; i < count; i++) {
          lod.binormalSigns[i] = raw[i * 4];
          lod.normals[i * 3] = raw[i * 4 + 1];
          lod.normals[i * 3 + 1] = raw[i * 4 + 2];
          lod.normals[i * 3 + 2] = raw[i * 4 + 3];
        }
        break;
      }
      case 'TANGENTS':
        checkCount(count, type, 12, cursor);
        lod.tangents = cursor.floatArray(count * 3);
        break;
      case 'TEXCOORDS':
        checkCount(count, 'TEXCOORDS', modern ? 8 : 4, cursor);
        for (let set = 0; set < count; set++) {
          const setName = modern ? cursor.str() : `UV${set}`;
          const points = cursor.i32();
          checkCount(points, 'TEXCOORDS', 8, cursor);
          lod.uvs.push({ name: setName, uv: cursor.floatArray(points * 2) });
        }
        break;
      case 'MATERIALS':
        checkCount(count, type, modern ? 16 : 12, cursor);
        for (let m = 0; m < count; m++) {
          lod.materials.push({
            name: cursor.str(),
            path: cursor.str(),
            firstIndex: cursor.i32(),
            faceCount: cursor.i32(),
          });
        }
        break;
      case 'WEIGHTS':
        checkCount(count, type, 10, cursor);
        for (let w = 0; w < count; w++) {
          lod.weights.push({ bone: cursor.u16(), vertex: cursor.i32(), weight: cursor.f32() });
        }
        break;
      case 'VERTEXCOLORS':
        checkCount(count, type, modern ? 8 : 4, cursor);
        for (let c = 0; c < count; c++) {
          const colorName = cursor.str();
          const vertices = cursor.i32();
          checkCount(vertices, 'VERTEXCOLORS', 4, cursor);
          cursor.skip(vertices * 4);
          lod.colors.push({ name: colorName, vertexCount: vertices });
        }
        break;
      case 'MORPHTARGETS':
        lod.morphs = readMorphTargets(cursor, count);
        break;
      default:
        // Bloque desconocido: se ignora para permitir versiones futuras del formato.
        cursor.pos = cursor.end;
        break;
    }
    if (cursor.pos < cursor.end) cursor.pos = cursor.end;
  }
  return lod;
}

// Asigna cada morph al material que contiene la mayoría de sus vértices.
function assignMorphGroups(lod) {
  if (!lod.morphs.length || !lod.materials.length || !lod.indices.length) return;
  const vertexCount = lod.positions.length / 3;
  const primary = new Int32Array(vertexCount).fill(-1);
  lod.materials.forEach((material, materialIndex) => {
    const start = Math.max(0, material.firstIndex);
    const end = Math.min(start + Math.max(0, material.faceCount) * 3, lod.indices.length);
    for (let i = start; i < end; i++) {
      const vertex = lod.indices[i];
      if (vertex < vertexCount) primary[vertex] = materialIndex;
    }
  });
  const tally = new Int32Array(lod.materials.length);
  for (const morph of lod.morphs) {
    tally.fill(0);
    let best = -1;
    for (const vertex of morph.vertices) {
      if (vertex >= vertexCount) continue;
      const material = primary[vertex];
      if (material < 0) continue;
      const votes = ++tally[material];
      if (best < 0 || votes > tally[best]) best = material;
    }
    morph.group = best >= 0 ? lod.materials[best].name : '';
  }
}

/**
 * Lee un archivo .uemodel y devuelve sus LODs, materiales, huesos y morphs.
 * Las coordenadas ya vienen en el espacio diestro Z-arriba que usa el visor.
 */
export function parseModel(input) {
  const buffer = asArrayBuffer(input);
  const { cursor, version, name } = readHeader(buffer, 'UEMODEL');
  if (version < 4) throw new Error(`${name}: la versión ${version} del formato (anterior a LODs) no está soportada.`);

  const model = { name, version, lods: [], bones: [], sockets: [] };
  const modern = version >= 10;

  for (const chunk of modern ? readChunks(cursor) : [...readLegacyChunks(cursor)]) {
    if (chunk.name === 'LODS') {
      const lodCount = modern ? chunk.cursor.i32() : chunk.count;
      checkCount(lodCount, 'LODS', 0);
      for (let i = 0; i < lodCount; i++) {
        const lodName = chunk.cursor.str();
        const streams = modern
          ? readChunks(chunk.cursor).map((entry) => ({ ...entry, count: 0 }))
          : [...readLegacyChunks(chunk.cursor.sub(chunk.cursor.i32()))];
        model.lods.push(readLodStreams(lodName, streams, modern));
      }
    } else if (chunk.name === 'SKELETON') {
      const entries = modern
        ? readChunks(chunk.cursor).map((entry) => ({ ...entry, count: 0 }))
        : [...readLegacyChunks(chunk.cursor)];
      for (const entry of entries) {
        if (entry.name === 'BONES') {
          model.bones = readBones(entry.cursor, modern ? entry.cursor.i32() : entry.count, modern);
        } else if (modern && entry.name === 'SOCKETS') {
          model.sockets = readSockets(entry.cursor, entry.cursor.i32());
        }
      }
    } else {
      chunk.cursor.pos = chunk.cursor.end;
    }
  }

  if (!model.lods.length) throw new Error(`${name}: el modelo no contiene ningún LOD.`);

  if (version >= 8) {
    for (const lod of model.lods) {
      flipYVector(lod.positions);
      if (lod.normals) flipYVector(lod.normals);
      if (lod.tangents) flipYVector(lod.tangents);
      for (const morph of lod.morphs) flipYVector(morph.deltas);
      for (const bone of model.bones) flipBone(bone);
      for (const socket of model.sockets) flipBone(socket);
    }
  }

  for (const lod of model.lods) assignMorphGroups(lod);
  return model;
}

function readKeyList(cursor, dimensions) {
  const count = cursor.i32();
  checkCount(count, 'claves de animación', 4 + dimensions * 4, cursor);
  const keys = [];
  for (let i = 0; i < count; i++) {
    const frame = cursor.i32();
    const value = [cursor.f32(), cursor.f32(), cursor.f32()];
    if (dimensions === 4) value.push(cursor.f32());
    keys.push({ frame, value });
  }
  return keys;
}

function readTracks(cursor, count) {
  checkCount(count, 'TRACKS', 16, cursor);
  const tracks = [];
  for (let i = 0; i < count; i++) {
    const name = cursor.str();
    const positions = readKeyList(cursor, 3);
    const rotations = readKeyList(cursor, 4);
    const scales = readKeyList(cursor, 3);
    for (const key of rotations) key.value = normalizeQuat(key.value);
    tracks.push({ name, positions, rotations, scales });
  }
  return tracks;
}

function readCurves(cursor, count) {
  checkCount(count, 'CURVES', 8, cursor);
  const curves = [];
  for (let i = 0; i < count; i++) {
    const name = cursor.str();
    const keys = [];
    const keyCount = cursor.i32();
    checkCount(keyCount, 'curva', 8, cursor);
    for (let k = 0; k < keyCount; k++) keys.push({ frame: cursor.i32(), value: cursor.f32() });
    curves.push({ name, keys });
  }
  return curves;
}

/**
 * Lee un archivo .ueanim: pistas de posición/rotación/escala por hueso y curvas.
 * Las posiciones y rotaciones ya usan el mismo espacio Z-arriba que parseModel().
 */
export function parseAnimation(input) {
  const buffer = asArrayBuffer(input);
  const { cursor, version, name } = readHeader(buffer, 'UEANIM');
  const anim = { name, version, frameCount: 0, fps: 30, additive: false, tracks: [], curves: [] };
  const modern = version >= 10;

  const readMetadata = (source) => {
    anim.frameCount = source.i32();
    anim.fps = source.f32();
    source.str(); // nombre/ruta original
    anim.additive = source.u8() !== 0;
  };

  if (modern) {
    for (const chunk of readChunks(cursor)) {
      if (chunk.name === 'METADATA') readMetadata(chunk.cursor);
      else if (chunk.name === 'TRACKS') anim.tracks = readTracks(chunk.cursor, chunk.cursor.i32());
      else if (chunk.name === 'CURVES') anim.curves = readCurves(chunk.cursor, chunk.cursor.i32());
    }
  } else {
    if (version < 7) {
      anim.frameCount = cursor.i32();
      anim.fps = cursor.f32();
    }
    for (const chunk of readLegacyChunks(cursor)) {
      if (chunk.name === 'METADATA') readMetadata(chunk.cursor);
      else if (chunk.name === 'TRACKS') anim.tracks = readTracks(chunk.cursor, chunk.count);
      else if (chunk.name === 'CURVES') anim.curves = readCurves(chunk.cursor, chunk.count);
    }
  }

  if (version >= 8) {
    for (const track of anim.tracks) {
      for (const key of track.positions) key.value = [key.value[0], -key.value[1], key.value[2]];
      for (const key of track.rotations) {
        const [x, y, z, w] = key.value;
        key.value = normalizeQuat([x, -y, z, -w]);
      }
    }
  }
  return anim;
}
