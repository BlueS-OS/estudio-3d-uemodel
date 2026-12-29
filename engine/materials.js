// WuWa Studio · materiales y texturas del visor propio.
// Traduce los JSON de materiales de Unreal (MSM_Toon*) a materiales de three.js
// y carga las texturas con fetch() para que mirror/mirror.js las resuelva en local.
import * as THREE from 'three';
import { RESOURCE_BASE, materialUrl, textureUrl } from './paths.js';

// Claves de textura por canal, en orden de preferencia. Algunas instancias usan
// "D" como difusa principal y "PM_Diffuse" como ruido, por eso "D" va antes.
// Los mapas EM de estos materiales son máscaras de brillo del shader toon (no
// emisión real), así que en la aproximación PBR de la Fase 1 no se aplican.
const SLOTS = {
  diffuse: ['MainTex', 'D', 'PM_Diffuse', 'BaseColor', 'Albedo', 'Diffuse'],
  normal: ['PM_Normals', 'Normal_Roughness_Metallic', 'Normal', 'NormalMap', 'N'],
};

// Porcentaje de píxeles transparentes (alfa < 128) a partir del cual se decide
// si el canal alfa es un recorte real o solo un residuo del export.
const CUTOUT_MIN = 0.015;
const CUTOUT_MAX = 0.85;

function decodeImage(blob) {
  const objectUrl = URL.createObjectURL(blob);
  const image = new Image();
  image.decoding = 'async';
  image.src = objectUrl;
  const ready = typeof image.decode === 'function'
    ? image.decode()
    : new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('No se pudo decodificar la imagen.'));
    });
  return ready.then(() => image).finally(() => URL.revokeObjectURL(objectUrl));
}

// Mide el alfa sobre una copia reducida: suficiente para distinguir recortes
// (flequillo, pestañas) de texturas cuyo alfa viene a cero en todo el archivo.
function analyzeAlpha(image) {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return 0;
  context.clearRect(0, 0, size, size);
  context.drawImage(image, 0, 0, size, size);
  const pixels = context.getImageData(0, 0, size, size).data;
  let transparent = 0;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 128) transparent++;
  return transparent / (pixels.length / 4);
}

function prepareTexture(texture, colorSpace) {
  texture.colorSpace = colorSpace;
  texture.needsUpdate = true;
  return texture;
}

export class MaterialStore {
  constructor({ base = RESOURCE_BASE, anisotropy = 8, onWarning = null } = {}) {
    this.base = base;
    this.anisotropy = anisotropy;
    this.onWarning = onWarning;
    this.warnings = [];
    this.resources = new Set();
    this.jsonCache = new Map();
    this.textureCache = new Map();
    this.materials = [];
    this.textures = [];
  }

  warn(message) {
    if (this.warnings.includes(message)) return;
    this.warnings.push(message);
    this.onWarning?.(message);
  }

  fetchJson(url) {
    if (this.jsonCache.has(url)) return this.jsonCache.get(url);
    const promise = (async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) return null;
        const data = await response.json();
        if (!data || typeof data !== 'object') return null;
        this.resources.add(url);
        return data;
      } catch (error) {
        console.info('[WuWa Studio] Material no disponible:', url, error?.message || error);
        return null;
      }
    })();
    this.jsonCache.set(url, promise);
    return promise;
  }

  loadTexture(url) {
    if (this.textureCache.has(url)) return this.textureCache.get(url);
    const promise = (async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) return null;
        const image = await decodeImage(await response.blob());
        const width = image.naturalWidth || image.width;
        const height = image.naturalHeight || image.height;
        if (!width || !height) return null;
        const texture = new THREE.Texture(image);
        texture.flipY = true; // UV de Unreal: origen arriba a la izquierda
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = this.anisotropy;
        texture.needsUpdate = true;
        this.textures.push(texture);
        this.resources.add(url);
        return { texture, alphaRatio: analyzeAlpha(image), width, height, url };
      } catch (error) {
        console.info('[WuWa Studio] Textura no disponible:', url, error?.message || error);
        return null;
      }
    })();
    this.textureCache.set(url, promise);
    return promise;
  }

  async loadSlot(textures, slot, info) {
    for (const key of SLOTS[slot]) {
      const entry = textures?.[key];
      const objectPath = entry && typeof entry === 'object' ? entry.ObjectPath : null;
      if (!objectPath) continue;
      const url = textureUrl(objectPath, this.base);
      if (!url) continue;
      const result = await this.loadTexture(url);
      if (result) {
        info.maps[slot] = url;
        return result;
      }
      if (!info.missing.includes(url)) info.missing.push(url);
    }
    return null;
  }

  async createMaterial(section) {
    const name = String(section?.name || 'Material');
    const info = {
      name,
      source: null,
      kind: 'fallback',
      shadingModel: '',
      alphaRatio: null,
      alphaMode: 'none',
      maps: { diffuse: null, normal: null },
      missing: [],
    };
    const jsonUrl = section?.path ? materialUrl(section.path, this.base) : null;
    const json = jsonUrl ? await this.fetchJson(jsonUrl) : null;

    if (!json) {
      this.warn(`${name}: sin JSON de material; se muestra en gris.`);
      info.missing.push(jsonUrl || name);
      const material = new THREE.MeshStandardMaterial({ color: 0x8f9aa8, roughness: 0.78, metalness: 0 });
      material.name = name;
      this.materials.push(material);
      return { material, info };
    }

    info.source = jsonUrl;
    const overrides = json.Properties?.BasePropertyOverrides || {};
    const shadingModel = String(overrides.ShadingModel || 'MSM_ToonCommon');
    const blend = overrides.BlendMode ?? json.BlendMode ?? 0;
    const blendName = typeof blend === 'string' ? blend : '';
    const twoSided = overrides.TwoSided === true || json.TwoSided === true;
    const translucent = json.IsTranslucent === true || blend === 2 || /translucent/i.test(blendName);
    const textures = json.Textures && typeof json.Textures === 'object' ? json.Textures : {};
    const colors = json.Colors && typeof json.Colors === 'object' ? json.Colors : {};
    info.shadingModel = shadingModel;

    // Cristales y materiales translúcidos: sin texturas disponibles, se aproximan
    // con su color base y una opacidad baja.
    if (translucent) {
      const baseColor = colors.BaseColor || colors.DiffuseColor;
      const color = baseColor && [baseColor.R, baseColor.G, baseColor.B].every((value) => typeof value === 'number')
        ? new THREE.Color(baseColor.R, baseColor.G, baseColor.B)
        : new THREE.Color(0.72, 0.8, 0.86);
      const material = new THREE.MeshPhysicalMaterial({
        color,
        roughness: 0.08,
        metalness: 0,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
      });
      material.name = name;
      this.materials.push(material);
      info.kind = 'translucent';
      info.alphaMode = 'translucent';
      return { material, info };
    }

    const diffuse = await this.loadSlot(textures, 'diffuse', info);
    const normal = await this.loadSlot(textures, 'normal', info);

    const isHair = /ToonHair/i.test(shadingModel);
    const isFace = /ToonFace/i.test(shadingModel);
    const tint = colors.BaseColorTint;
    const color = tint && [tint.R, tint.G, tint.B].every((value) => typeof value === 'number')
      ? new THREE.Color(tint.R, tint.G, tint.B)
      : new THREE.Color(0xffffff);

    const params = {
      color,
      roughness: isFace ? 0.72 : isHair ? 0.54 : 0.66,
      metalness: 0,
      side: twoSided || isHair ? THREE.DoubleSide : THREE.FrontSide,
    };

    if (diffuse) {
      params.map = prepareTexture(diffuse.texture, THREE.SRGBColorSpace);
      info.alphaRatio = diffuse.alphaRatio;
      if (diffuse.alphaRatio > CUTOUT_MIN && diffuse.alphaRatio < CUTOUT_MAX) {
        params.alphaTest = 0.35;
        params.side = THREE.DoubleSide;
        info.alphaMode = 'cutout';
      } else {
        info.alphaMode = diffuse.alphaRatio >= CUTOUT_MAX ? 'ignored' : 'opaque';
      }
    } else {
      params.color = new THREE.Color(0x929dab);
      params.roughness = 0.75;
      this.warn(`${name}: sin textura difusa; se muestra en gris.`);
    }

    if (normal) {
      params.normalMap = prepareTexture(normal.texture, THREE.NoColorSpace);
      params.normalScale = new THREE.Vector2(1, 1);
    }

    const material = isHair
      ? new THREE.MeshPhysicalMaterial({
        ...params,
        sheen: 0.35,
        sheenRoughness: 0.6,
        sheenColor: new THREE.Color(0xdfe9f7),
      })
      : new THREE.MeshStandardMaterial(params);
    material.name = name;
    this.materials.push(material);
    info.kind = 'toon';
    return { material, info };
  }

  dispose() {
    for (const material of this.materials) material.dispose();
    for (const texture of this.textures) texture.dispose();
    this.materials = [];
    this.textures = [];
  }
}
