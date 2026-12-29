// WuWa Studio · visor 3D propio sobre three.js.
// Escena, cámara, luces, piso, carga de .uemodel con sus materiales y capturas.
import * as THREE from 'three';
import { OrbitControls } from './lib/OrbitControls.js';
import { parseModel } from './ueformat.js';
import { MaterialStore } from './materials.js';
import { zipPath } from './paths.js';

export const BACKGROUNDS = {
  estudio: { label: 'Estudio', color: '#0d1926' },
  niebla: { label: 'Niebla', color: '#9bafbd' },
  noche: { label: 'Noche', color: '#04070c' },
  papel: { label: 'Papel', color: '#e9e2d4' },
  transparente: { label: 'Transparente', color: null },
};

export const LIGHTS = {
  estudio: {
    sky: 0xe8f3ff, ground: 0x263242, hemi: 1.2,
    keyColor: 0xfff1df, key: 2.3, keyPosition: [140, 210, 230],
    fillColor: 0x9fc9ff, fill: 0.75, fillPosition: [-170, 110, 140],
    rimColor: 0xbfeaff, rim: 1.5, rimPosition: [-40, 170, -230],
  },
  calido: {
    sky: 0xfff0dc, ground: 0x2c2420, hemi: 1.15,
    keyColor: 0xffd9ad, key: 2.5, keyPosition: [170, 190, 210],
    fillColor: 0xffc9a3, fill: 0.6, fillPosition: [-160, 100, 150],
    rimColor: 0xffe2bd, rim: 1.4, rimPosition: [-40, 160, -230],
  },
  frio: {
    sky: 0xdcecff, ground: 0x1f2833, hemi: 1.2,
    keyColor: 0xe6f1ff, key: 2.3, keyPosition: [120, 220, 230],
    fillColor: 0x8fb7ff, fill: 0.85, fillPosition: [-170, 120, 130],
    rimColor: 0x9fe6ff, rim: 1.7, rimPosition: [-40, 170, -230],
  },
};

const SECTION_LABELS = [
  [/Bangs$/i, 'Flequillo'],
  [/Hair$/i, 'Pelo'],
  [/Face$/i, 'Rostro'],
  [/Eye$/i, 'Ojos'],
  [/Glass$/i, 'Cristal'],
  [/Up$/i, 'Ropa superior'],
  [/Down$/i, 'Ropa inferior'],
  [/5XingStar$/i, 'Estrella'],
];

/** Nombre legible y código original de una sección de material. */
export function describeSection(name) {
  const code = String(name || 'Sección').replace(/^MI_/i, '');
  for (const [pattern, label] of SECTION_LABELS) if (pattern.test(code)) return { label, code };
  return { label: code, code };
}

export class Viewer {
  constructor(container) {
    if (!container) throw new Error('El visor necesita un contenedor donde dibujar.');
    this.container = container;
    this.disposed = false;
    this.loadToken = 0;
    this.model = null;
    this.upright = null;
    this.sections = [];
    this.store = null;
    this.loadInfo = null;
    this.bounds = null;
    this.home = null;
    this.background = 'estudio';
    this.floorVisible = true;
    this.lightPreset = 'estudio';

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.domElement.className = 'viewer-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'Modelo 3D interactivo');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 1, 6000);
    this.camera.position.set(0, 95, 330);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.8;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.8;
    this.controls.screenSpacePanning = true;
    this.controls.autoRotateSpeed = 1.4;
    this.controls.autoRotate = false;
    this.controls.minDistance = 20;
    this.controls.maxDistance = 2000;
    this.controls.target.set(0, 77, 0);
    this.controls.update();

    this.buildLights();
    this.buildStage();
    this.modelGroup = new THREE.Group();
    this.modelGroup.name = 'modelo';
    this.scene.add(this.modelGroup);

    this.scene.background = new THREE.Color(BACKGROUNDS[this.background].color);
    this.updateStageVisibility();
    this.setLightPreset(this.lightPreset);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    this.loop = this.loop.bind(this);
    this.frame = requestAnimationFrame(this.loop);
  }

  buildLights() {
    this.lights = {
      hemi: new THREE.HemisphereLight(0xffffff, 0x222222, 1),
      key: new THREE.DirectionalLight(0xffffff, 2),
      fill: new THREE.DirectionalLight(0xffffff, 0.6),
      rim: new THREE.DirectionalLight(0xffffff, 1),
    };
    for (const light of Object.values(this.lights)) this.scene.add(light);
  }

  buildStage() {
    const stage = new THREE.Group();
    stage.name = 'escenario';

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(140, 72),
      new THREE.MeshStandardMaterial({
        color: 0x0a141e, roughness: 1, metalness: 0,
        transparent: true, opacity: 0.55, depthWrite: false,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.35;
    floor.renderOrder = -2;
    stage.add(floor);

    const grid = new THREE.PolarGridHelper(140, 12, 6, 72, 0x5fe3d4, 0x355a66);
    grid.position.y = -0.15;
    grid.material.transparent = true;
    grid.material.opacity = 0.32;
    grid.material.depthWrite = false;
    grid.renderOrder = -1;
    stage.add(grid);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(138.4, 140, 96),
      new THREE.MeshBasicMaterial({
        color: 0x5fe3d4, transparent: true, opacity: 0.35,
        side: THREE.DoubleSide, depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.12;
    stage.add(ring);

    this.stage = stage;
    this.scene.add(stage);
  }

  updateStageVisibility() {
    this.stage.visible = this.floorVisible && this.background !== 'transparente';
  }

  setBackground(name) {
    const preset = BACKGROUNDS[name] ? name : 'estudio';
    this.background = preset;
    const entry = BACKGROUNDS[preset];
    this.scene.background = entry.color ? new THREE.Color(entry.color) : null;
    this.updateStageVisibility();
    return preset;
  }

  setFloorVisible(visible) {
    this.floorVisible = Boolean(visible);
    this.updateStageVisibility();
  }

  setAutoRotate(enabled) {
    this.controls.autoRotate = Boolean(enabled);
  }

  setExposure(value) {
    const exposure = Number(value);
    if (Number.isFinite(exposure)) this.renderer.toneMappingExposure = THREE.MathUtils.clamp(exposure, 0.3, 3);
  }

  setLightPreset(name) {
    const preset = LIGHTS[name] || LIGHTS.estudio;
    this.lightPreset = LIGHTS[name] ? name : 'estudio';
    const { hemi, key, fill, rim } = this.lights;
    hemi.color.setHex(preset.sky);
    hemi.groundColor.setHex(preset.ground);
    hemi.intensity = preset.hemi;
    key.color.setHex(preset.keyColor);
    key.intensity = preset.key;
    key.position.set(...preset.keyPosition);
    fill.color.setHex(preset.fillColor);
    fill.intensity = preset.fill;
    fill.position.set(...preset.fillPosition);
    rim.color.setHex(preset.rimColor);
    rim.intensity = preset.rim;
    rim.position.set(...preset.rimPosition);
  }

  disposeModel() {
    if (this.upright) {
      for (const section of this.sections) {
        this.upright.remove(section.mesh);
        section.geometry.dispose();
      }
      this.modelGroup.remove(this.upright);
    }
    this.store?.dispose();
    this.sections = [];
    this.upright = null;
    this.model = null;
    this.store = null;
    this.loadInfo = null;
    this.bounds = null;
  }

  clear() {
    this.loadToken++;
    this.disposeModel();
  }

  /**
   * Descarga, analiza y monta un .uemodel con sus materiales y texturas.
   * Devuelve la información de carga o null si otra carga la reemplazó.
   */
  async loadModel(url, { name = '', onProgress = null } = {}) {
    const token = ++this.loadToken;
    this.disposeModel();
    const report = (text) => { if (token === this.loadToken) onProgress?.(text); };
    const started = performance.now();

    report('Descargando modelo…');
    let buffer;
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      buffer = await response.arrayBuffer();
    } catch (error) {
      throw new Error(`No se pudo descargar el modelo (${error?.message || 'error de red'}).`);
    }
    if (token !== this.loadToken) return null;

    report('Leyendo geometría…');
    const model = parseModel(buffer);
    const lod = model.lods[0];
    const vertexCount = lod.positions.length / 3;
    if (!vertexCount || !lod.indices.length) {
      throw new Error(`${model.name || name || 'El modelo'}: el LOD principal está vacío.`);
    }

    report('Cargando materiales y texturas…');
    const store = new MaterialStore({ anisotropy: Math.min(8, this.renderer.capabilities.getMaxAnisotropy()) });
    let built;
    try {
      built = await Promise.all(lod.materials.map((section) => store.createMaterial(section)));
    } catch (error) {
      store.dispose();
      throw error;
    }
    if (token !== this.loadToken) {
      store.dispose();
      return null;
    }

    const uv = lod.uvs.find((set) => set.uv.length === vertexCount * 2) || null;
    let tangent = null;
    if (lod.tangents && lod.tangents.length === vertexCount * 3 && lod.binormalSigns?.length === vertexCount) {
      tangent = new Float32Array(vertexCount * 4);
      for (let i = 0; i < vertexCount; i++) {
        tangent[i * 4] = lod.tangents[i * 3];
        tangent[i * 4 + 1] = lod.tangents[i * 3 + 1];
        tangent[i * 4 + 2] = lod.tangents[i * 3 + 2];
        tangent[i * 4 + 3] = lod.binormalSigns[i] < 0 ? -1 : 1;
      }
    }

    const upright = new THREE.Group();
    upright.name = model.name || name || 'modelo';
    upright.rotation.x = -Math.PI / 2; // Z-arriba de UEFormat → Y-arriba de three.js
    const sections = [];

    lod.materials.forEach((entry, index) => {
      const start = Math.max(0, entry.firstIndex);
      const end = Math.min(lod.indices.length, start + Math.max(0, entry.faceCount) * 3);
      if (end <= start) return;

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(lod.positions, 3));
      geometry.setIndex(new THREE.BufferAttribute(lod.indices.subarray(start, end), 1));
      if (lod.normals && lod.normals.length === vertexCount * 3) {
        geometry.setAttribute('normal', new THREE.BufferAttribute(lod.normals, 3));
      } else {
        geometry.computeVertexNormals();
      }
      if (tangent) geometry.setAttribute('tangent', new THREE.BufferAttribute(tangent, 4));
      if (uv) geometry.setAttribute('uv', new THREE.BufferAttribute(uv.uv, 2));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();

      const mesh = new THREE.Mesh(geometry, built[index].material);
      mesh.name = entry.name;
      upright.add(mesh);

      const { label, code } = describeSection(entry.name);
      sections.push({ index: sections.length, name: entry.name, label, code, mesh, geometry, info: built[index].info });
    });

    this.modelGroup.add(upright);
    this.upright = upright;
    this.model = model;
    this.store = store;
    this.sections = sections;

    upright.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(upright);
    if (box.isEmpty()) box.set(new THREE.Vector3(-34, 0, -26), new THREE.Vector3(34, 154, 26));
    this.fitView(box);

    const stats = {
      name: model.name || name || 'Modelo',
      vertices: vertexCount,
      triangles: Math.floor(lod.indices.length / 3),
      sections: sections.length,
      bones: model.bones.length,
      morphs: lod.morphs.length,
    };
    this.loadInfo = {
      name: stats.name,
      url,
      stats,
      sections: sections.map((section) => ({
        index: section.index,
        name: section.name,
        label: section.label,
        code: section.code,
        shadingModel: section.info.shadingModel,
        kind: section.info.kind,
        alphaMode: section.info.alphaMode,
        alphaRatio: section.info.alphaRatio,
        maps: section.info.maps,
        missing: section.info.missing,
        visible: section.mesh.visible,
      })),
      warnings: [...store.warnings],
      missing: [...new Set(sections.flatMap((section) => section.info.missing))],
      loadMs: Math.round(performance.now() - started),
    };
    return this.loadInfo;
  }

  fitView(box) {
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(size.length() / 2, 1);
    this.bounds = { center: center.clone(), radius, size: size.clone() };

    const aspect = Math.max(this.camera.aspect || 1, 0.1);
    const vHalf = THREE.MathUtils.degToRad(this.camera.fov) / 2;
    const hHalf = Math.atan(Math.tan(vHalf) * aspect);
    const distanceV = (size.y * 0.72) / Math.tan(vHalf);
    const distanceH = (Math.max(size.x, size.z) * 0.8) / Math.tan(hHalf);
    const distance = Math.max(distanceV, distanceH, radius * 1.05);

    const position = center.clone().add(new THREE.Vector3(0, distance * 0.06, distance));
    this.home = { target: center.clone(), position };
    this.controls.minDistance = Math.max(radius * 0.3, 1);
    this.controls.maxDistance = Math.max(radius * 14, 100);
    this.camera.near = Math.max(0.1, distance / 300);
    this.camera.far = distance * 40;
    this.camera.updateProjectionMatrix();
    this.applyPose(center, position);
  }

  /**
   * Coloca la cámara en una pose exacta. Desactiva un instante la amortiguación y
   * el giro automático para consumir y poner a cero la inercia residual de
   * OrbitControls; si no, tras «Restablecer» la cámara seguiría derivando unas
   * centésimas durante los fotogramas siguientes.
   */
  applyPose(target, position) {
    const { controls } = this;
    const damping = controls.enableDamping;
    const autoRotate = controls.autoRotate;
    controls.enableDamping = false;
    controls.autoRotate = false;
    controls.update(); // consume los deltas pendientes y los deja a cero
    controls.target.copy(target);
    this.camera.position.copy(position);
    controls.update();
    controls.enableDamping = damping;
    controls.autoRotate = autoRotate;
  }

  resetView() {
    if (!this.home) {
      this.applyPose(new THREE.Vector3(0, 77, 0), new THREE.Vector3(0, 95, 330));
      return;
    }
    this.applyPose(this.home.target, this.home.position);
  }

  setSectionVisible(indexOrName, visible) {
    const section = typeof indexOrName === 'number'
      ? this.sections[indexOrName]
      : this.sections.find((item) => item.name === indexOrName || item.code === indexOrName);
    if (!section) return false;
    section.mesh.visible = Boolean(visible);
    if (this.loadInfo?.sections?.[section.index]) this.loadInfo.sections[section.index].visible = section.mesh.visible;
    return true;
  }

  setAllSectionsVisible(visible) {
    for (const section of this.sections) this.setSectionVisible(section.index, visible);
  }

  /** Lista de recursos del modelo cargado para empaquetar un ZIP local. */
  getResources() {
    if (!this.loadInfo || !this.store) return null;
    const files = [];
    const seen = new Set();
    const add = (url) => {
      if (!url || seen.has(url)) return;
      const name = zipPath(url);
      if (!name) return;
      seen.add(url);
      files.push({ url, name });
    };
    add(this.loadInfo.url);
    for (const url of this.store.resources) add(url);
    return { name: this.loadInfo.name, files };
  }

  captureDataURL() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  resize() {
    const width = Math.max(1, Math.round(this.container.clientWidth || window.innerWidth));
    const height = Math.max(1, Math.round(this.container.clientHeight || window.innerHeight));
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  loop() {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.loadToken++;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.disposeModel();
    for (const child of [...this.stage.children]) {
      child.geometry?.dispose();
      child.material?.dispose();
    }
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
