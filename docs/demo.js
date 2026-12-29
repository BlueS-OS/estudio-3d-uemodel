// WuWa Studio · demo pública: núcleo de resonancia procedural con three.js (MIT).
// Sin modelos, texturas ni recursos de terceros: toda la escena es geometría y shaders propios.
import * as THREE from 'three';
import { OrbitControls } from './assets/OrbitControls.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const statusEl = $('#status');
let statusTimer = 0;
function announce(text) {
  statusEl.textContent = text;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { statusEl.textContent = ''; }, 2800);
}

const MODES = {
  equilibrio: { label: 'Órbita serena', spin: 0.22, orbit: 0.65, pulse: 1.05, exposure: 1.05, heart: 1.0, ground: 0.9 },
  pulso: { label: 'Pulso resonante', spin: 0.06, orbit: 0.32, pulse: 2.35, exposure: 1.1, heart: 1.45, ground: 1.25 },
  tormenta: { label: 'Marea estelar', spin: 0.7, orbit: 1.85, pulse: 1.6, exposure: 1.16, heart: 1.15, ground: 1.6 },
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createScene() {
  const container = $('#scene');
  const renderer = new THREE.WebGLRenderer({
    antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  container.replaceChildren(renderer.domElement);

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x070b12, 0.028);

  const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 140);
  const HOME = new THREE.Vector3(0, 1.9, 8.8);
  const TARGET = new THREE.Vector3(0, 0.22, 0);
  camera.position.copy(HOME);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 4.6;
  controls.maxDistance = 15;
  controls.maxPolarAngle = Math.PI * 0.56;
  controls.autoRotate = !reducedMotion;
  controls.autoRotateSpeed = 0.55;
  controls.target.copy(TARGET);
  controls.update();

  const state = {
    mode: 'equilibrio',
    energy: 0.55,
    playing: true,
    elapsed: 0,
    wire: true,
  };

  // --- Fondo: bóveda con degradado tinta → turquesa y un halo dorado ---
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(70, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x04070d) },
        uBottom: { value: new THREE.Color(0x0c2832) },
        uGold: { value: new THREE.Color(0xf0c97a) },
      },
      vertexShader: 'varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec3 vPos; uniform vec3 uTop; uniform vec3 uBottom; uniform vec3 uGold;
        void main() {
          vec3 d = normalize(vPos);
          float h = smoothstep(-0.65, 0.75, d.y);
          vec3 col = mix(uBottom, uTop, h);
          float gold = pow(max(0.0, dot(d, normalize(vec3(0.72, 0.2, -0.35)))), 14.0);
          col += uGold * gold * 0.17;
          float tide = pow(max(0.0, dot(d, normalize(vec3(-0.15, -0.5, 0.85)))), 6.0);
          col += vec3(0.16, 0.52, 0.52) * tide * 0.2;
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  sky.frustumCulled = false;
  scene.add(sky);

  // --- Luces ---
  scene.add(new THREE.AmbientLight(0x334455, 1.15));
  const keyLight = new THREE.DirectionalLight(0xffe8c4, 2.2);
  keyLight.position.set(4, 6, 5);
  scene.add(keyLight);
  const rimLight = new THREE.PointLight(0x5fe3d4, 30, 18, 2);
  rimLight.position.set(-4.5, 1.6, -3);
  scene.add(rimLight);
  const goldLight = new THREE.PointLight(0xf0c97a, 15, 14, 2);
  goldLight.position.set(3.6, -0.8, 2.4);
  scene.add(goldLight);
  const coreLight = new THREE.PointLight(0x5fe3d4, 18, 11, 2);
  scene.add(coreLight);

  // --- Suelo: ondas concéntricas de marea ---
  const groundMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: {
      uTime: { value: 0 }, uEnergy: { value: 0.55 },
      uTeal: { value: new THREE.Color(0x5fe3d4) }, uGold: { value: new THREE.Color(0xf0c97a) },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec2 vUv; uniform float uTime; uniform float uEnergy; uniform vec3 uTeal; uniform vec3 uGold;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float fade = smoothstep(1.0, 0.06, r);
        float wave = sin(r * 34.0 - uTime * (1.1 + uEnergy * 2.0));
        float rings = smoothstep(0.52, 1.0, wave * 0.5 + 0.5);
        float fine = 0.5 + 0.5 * sin(r * 92.0 - uTime * 2.4);
        vec3 col = mix(uTeal, uGold, smoothstep(0.12, 0.72, r));
        float alpha = (rings * 0.5 + fine * 0.07) * fade * (0.42 + uEnergy * 0.58);
        gl_FragColor = vec4(col * (0.72 + rings * 0.7), alpha);
      }`,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1.7;
  scene.add(ground);

  // --- Núcleo central ---
  const core = new THREE.Group();
  core.position.y = 0.22;
  scene.add(core);

  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c2a34, emissive: 0x1fb8b0, emissiveIntensity: 0.55, metalness: 0.35, roughness: 0.16,
    flatShading: true, clearcoat: 0.7, clearcoatRoughness: 0.25, transparent: true, opacity: 0.92,
  });
  const crystal = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25, 0), crystalMat);
  core.add(crystal);

  const wireMat = new THREE.MeshBasicMaterial({ color: 0x7df0e4, wireframe: true, transparent: true, opacity: 0.32 });
  const wire = new THREE.Mesh(new THREE.IcosahedronGeometry(1.28, 1), wireMat);
  wire.rotation.set(0.35, 0.2, 0.12);
  core.add(wire);

  const heartMat = new THREE.MeshStandardMaterial({
    color: 0xffe4a8, emissive: 0xf0c97a, emissiveIntensity: 1.7, roughness: 0.25, metalness: 0.1, flatShading: true,
  });
  const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.52, 0), heartMat);
  core.add(heart);

  // --- Anillos orbitales con satélites ---
  const ringsGroup = new THREE.Group();
  ringsGroup.position.y = 0.22;
  scene.add(ringsGroup);
  const ringDefs = [
    { radius: 2.05, color: 0x5fe3d4, tilt: [1.18, 0.1, 0.25], speed: 0.34, opacity: 0.72, moons: 2 },
    { radius: 2.55, color: 0xf0c97a, tilt: [-0.95, 0.3, 0.55], speed: -0.24, opacity: 0.58, moons: 3 },
    { radius: 3.05, color: 0x5fe3d4, tilt: [1.42, -0.2, -0.35], speed: 0.17, opacity: 0.4, moons: 1 },
  ];
  const rings = [];
  const moonGeo = new THREE.OctahedronGeometry(0.11, 0);
  ringDefs.forEach((def, defIndex) => {
    const plane = new THREE.Group();
    plane.rotation.set(def.tilt[0], def.tilt[1], def.tilt[2]);
    const spinner = new THREE.Group();
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(def.radius, 0.014, 8, 160),
      new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: def.opacity, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    spinner.add(torus);
    const moons = [];
    for (let m = 0; m < def.moons; m++) {
      const moon = new THREE.Mesh(moonGeo, new THREE.MeshStandardMaterial({
        color: def.color, emissive: def.color, emissiveIntensity: 1.1, roughness: 0.3, metalness: 0.2, flatShading: true,
      }));
      const angle = (m / def.moons) * Math.PI * 2 + defIndex * 0.8;
      moon.position.set(Math.cos(angle) * def.radius, Math.sin(angle) * def.radius, 0);
      moon.userData.baseScale = m % 2 === 0 ? 1.05 : 0.78;
      moon.scale.setScalar(moon.userData.baseScale);
      spinner.add(moon);
      moons.push(moon);
    }
    plane.add(spinner);
    ringsGroup.add(plane);
    rings.push({ spinner, moons, speed: def.speed });
  });

  // --- Esquirlas orbitando ---
  const rand = mulberry32(20261228);
  const shardGeos = [
    new THREE.OctahedronGeometry(0.17, 0),
    new THREE.TetrahedronGeometry(0.2, 0),
    new THREE.IcosahedronGeometry(0.13, 0),
  ];
  const shardTeal = new THREE.MeshStandardMaterial({ color: 0x2ab7b0, emissive: 0x1c9a96, emissiveIntensity: 0.95, roughness: 0.3, metalness: 0.3, flatShading: true });
  const shardGold = new THREE.MeshStandardMaterial({ color: 0xf0c97a, emissive: 0xb98a3a, emissiveIntensity: 0.85, roughness: 0.35, metalness: 0.25, flatShading: true });
  const shardGroup = new THREE.Group();
  scene.add(shardGroup);
  const shards = [];
  for (let i = 0; i < 32; i++) {
    const mesh = new THREE.Mesh(shardGeos[i % shardGeos.length], i % 3 === 0 ? shardGold : shardTeal);
    const radius = 2.25 + rand() * 2.7;
    const angle = rand() * Math.PI * 2;
    const y = (rand() - 0.5) * 3.6 + 0.2;
    const scale = 0.5 + rand() * 0.9;
    mesh.scale.setScalar(scale);
    shardGroup.add(mesh);
    shards.push({
      mesh, radius, angle, y, scale,
      speed: (0.08 + rand() * 0.2) * (rand() > 0.42 ? 1 : -1),
      spin: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.6),
      bob: rand() * Math.PI * 2,
      wobble: 0.12 + rand() * 0.3,
    });
  }

  // --- Partículas de fondo ---
  const starCount = 620;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const cTeal = new THREE.Color(0x5fe3d4);
  const cGold = new THREE.Color(0xf0c97a);
  const cWhite = new THREE.Color(0xd8f3f0);
  for (let i = 0; i < starCount; i++) {
    const r = 4.5 + rand() * 16;
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = (rand() - 0.35) * 10;
    starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta) - 3;
    const pick = rand();
    const color = pick < 0.55 ? cTeal : pick < 0.82 ? cWhite : cGold;
    starColors[i * 3] = color.r; starColors[i * 3 + 1] = color.g; starColors[i * 3 + 2] = color.b;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    size: 0.05, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  scene.add(stars);

  // --- Bucle de animación ---
  const timeReadout = $('#time-readout');
  let lastTime = performance.now();
  let statClock = 1;
  let lastReadout = '';

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    const active = state.playing ? 1 : 0;
    state.elapsed += dt * active;

    const elapsed = state.elapsed;
    const energy = state.energy;
    const mode = MODES[state.mode];
    const speed = 0.45 + energy * 1.25;
    const beat = elapsed * mode.pulse * 1.5;

    core.rotation.y += dt * active * mode.spin * speed * 1.5;
    core.rotation.x = Math.sin(elapsed * 0.4) * 0.14;
    const pulse = 1 + Math.sin(beat) * 0.05 * (0.5 + energy);
    core.scale.setScalar(pulse);
    heart.rotation.y -= dt * active * 1.6;
    heart.rotation.x += dt * active * 0.9;
    heart.scale.setScalar(1 + Math.sin(beat * 1.45) * 0.16 * (0.45 + energy));
    wire.rotation.y -= dt * active * 0.35 * mode.orbit;
    wire.rotation.x += dt * active * 0.18 * mode.orbit;

    crystalMat.emissiveIntensity = 0.35 + energy * 0.75 + Math.sin(beat) * 0.12 * (0.4 + energy);
    heartMat.emissiveIntensity = (1.1 + energy * 1.3 + Math.sin(beat * 1.45) * 0.4 * (0.4 + energy)) * mode.heart;
    coreLight.intensity = (8 + energy * 26 + Math.sin(beat) * 5 * (0.4 + energy)) * mode.heart;
    renderer.toneMappingExposure = mode.exposure * (0.82 + energy * 0.3);
    groundMat.uniforms.uTime.value = elapsed;
    groundMat.uniforms.uEnergy.value = energy * mode.ground;

    for (const ring of rings) {
      ring.spinner.rotation.z = elapsed * ring.speed * mode.orbit * speed * 2.2;
      ring.moons.forEach((moon, index) => {
        const scale = 1 + Math.sin(elapsed * 2.4 + index * 1.7) * 0.18 * (0.5 + energy);
        moon.scale.setScalar(moon.userData.baseScale * scale);
      });
    }

    for (const shard of shards) {
      shard.angle += dt * active * shard.speed * mode.orbit * speed * 1.8;
      shard.mesh.position.set(
        Math.cos(shard.angle) * shard.radius,
        shard.y + Math.sin(elapsed * 0.7 + shard.bob) * shard.wobble,
        Math.sin(shard.angle) * shard.radius,
      );
      shard.mesh.rotation.x += dt * active * shard.spin.x;
      shard.mesh.rotation.y += dt * active * shard.spin.y;
      shard.mesh.rotation.z += dt * active * shard.spin.z;
    }

    stars.rotation.y = elapsed * 0.018;
    stars.rotation.x = Math.sin(elapsed * 0.05) * 0.04;
    sky.rotation.y = elapsed * 0.004;

    controls.update();
    renderer.render(scene, camera);

    const readout = `${elapsed.toFixed(1)} s`;
    if (readout !== lastReadout) { timeReadout.textContent = readout; lastReadout = readout; }
    statClock += dt;
    if (statClock > 0.4) {
      statClock = 0;
      $('#stat-tris').textContent = Math.round(renderer.info.render.triangles).toLocaleString('es-ES');
      $('#stat-calls').textContent = String(renderer.info.render.calls);
    }
  }
  requestAnimationFrame(frame);

  // --- API para la interfaz ---
  function setMode(mode) {
    if (!MODES[mode]) return;
    state.mode = mode;
  }
  function setEnergy(value) {
    state.energy = Math.min(1, Math.max(0, value));
  }
  function setPlaying(playing) { state.playing = Boolean(playing); }
  function setAutoOrbit(enabled) { controls.autoRotate = Boolean(enabled); }
  function setWire(visible) {
    state.wire = Boolean(visible);
    wire.visible = state.wire;
  }
  function resetView() {
    camera.position.copy(HOME);
    controls.target.copy(TARGET);
    controls.update();
  }
  function screenshot() {
    return new Promise((resolve) => {
      renderer.render(scene, camera);
      const done = (blob) => {
        if (!blob) { resolve(false); return; }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'wuwa-studio-demo.png';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        resolve(true);
      };
      try { renderer.domElement.toBlob(done, 'image/png'); }
      catch { resolve(false); }
    });
  }

  const onResize = () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
  };
  window.addEventListener('resize', onResize);

  setWire(state.wire);
  return {
    setMode, setEnergy, setPlaying, setAutoOrbit, setWire, resetView, screenshot,
    isReducedMotion: reducedMotion,
    getPlaying: () => state.playing,
  };
}

// --- Interfaz (funciona aunque WebGL no esté disponible) ---
let api = null;
let activePanel = null;
const panelButtons = $$('#tools [data-panel]');

function closePanels() {
  activePanel = null;
  panelButtons.forEach((button) => button.setAttribute('aria-pressed', 'false'));
  $$('.panel').forEach((panel) => { panel.hidden = true; });
}
function openPanel(name) {
  const panel = $(`#${name}-panel`);
  if (!panel) return;
  if (activePanel === name) { closePanels(); return; }
  closePanels();
  activePanel = name;
  panel.hidden = false;
  panelButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.panel === name)));
}

function syncMode(mode) {
  if (!MODES[mode]) return;
  $('#mode-select').value = mode;
  $$('.seg [data-mode]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
  api?.setMode(mode);
}

function syncPlayButton() {
  const playing = api ? api.getPlaying() : true;
  const button = $('#btn-play');
  button.textContent = playing ? '❚❚' : '▶';
  button.title = playing ? 'Pausar (Espacio)' : 'Reanudar (Espacio)';
  button.setAttribute('aria-label', playing ? 'Pausar' : 'Reanudar');
}

function togglePlay() {
  if (!api) return;
  api.setPlaying(!api.getPlaying());
  syncPlayButton();
  announce(api.getPlaying() ? 'Reproduciendo' : 'En pausa');
}

async function capture() {
  if (!api) { announce('La escena aún está cargando'); return; }
  const ok = await api.screenshot();
  announce(ok ? 'Captura PNG guardada' : 'No se pudo generar la captura');
}

function resetView() {
  if (!api) return;
  api.resetView();
  announce('Vista restablecida');
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  }
}

panelButtons.forEach((button) => button.addEventListener('click', () => openPanel(button.dataset.panel)));
$$('[data-close]').forEach((button) => button.addEventListener('click', closePanels));
$('#btn-help').addEventListener('click', () => openPanel('help'));
$('#btn-help-close').addEventListener('click', closePanels);
$('#btn-install-close').addEventListener('click', closePanels);
$('#btn-reset').addEventListener('click', resetView);
$('#btn-shot').addEventListener('click', capture);
$('#btn-shot-dock').addEventListener('click', capture);
$('#btn-play').addEventListener('click', togglePlay);
$('#btn-full').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else announce('Pantalla completa no disponible');
  } catch { announce('Pantalla completa no disponible'); }
});
$('#mode-select').addEventListener('change', (event) => {
  syncMode(event.target.value);
  announce(`Modo: ${MODES[event.target.value].label}`);
});
$$('.seg [data-mode]').forEach((button) => button.addEventListener('click', () => {
  syncMode(button.dataset.mode);
  announce(`Modo: ${MODES[button.dataset.mode].label}`);
}));
$('#auto-orbit').addEventListener('change', (event) => {
  api?.setAutoOrbit(event.target.checked);
  announce(event.target.checked ? 'Giro automático activado' : 'Giro automático desactivado');
});
$('#show-wire').addEventListener('change', (event) => {
  api?.setWire(event.target.checked);
  announce(event.target.checked ? 'Malla visible' : 'Malla oculta');
});
$('#intensity').addEventListener('input', (event) => {
  const value = Number(event.target.value);
  api?.setEnergy(value / 100);
  $('#intensity-readout').textContent = `${value}%`;
});
$$('[data-copy]').forEach((button) => button.addEventListener('click', async () => {
  const original = button.textContent;
  const ok = await copyText(button.dataset.copy);
  button.textContent = ok ? 'Copiado ✓' : 'Error';
  announce(ok ? 'Comando copiado al portapapeles' : 'No se pudo copiar');
  setTimeout(() => { button.textContent = original; }, 1600);
}));
document.addEventListener('keydown', (event) => {
  const target = event.target;
  if (target instanceof HTMLElement && target.closest('input, select, textarea, [contenteditable]')) return;
  if (event.key === 'Escape') { closePanels(); return; }
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.code === 'Space') {
    if (target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement) return;
    event.preventDefault();
    togglePlay();
    return;
  }
  const key = event.key.toLowerCase();
  if (key === 'p') { event.preventDefault(); capture(); }
  if (key === 'f') { event.preventDefault(); resetView(); }
});

// --- Arranque ---
try {
  api = createScene();
  api.setMode($('#mode-select').value);
  api.setEnergy(Number($('#intensity').value) / 100);
  $('#intensity-readout').textContent = `${$('#intensity').value}%`;
  if (api.isReducedMotion) {
    const autoOrbit = $('#auto-orbit');
    autoOrbit.checked = false;
    api.setAutoOrbit(false);
  }
  syncPlayButton();
  requestAnimationFrame(() => {
    document.body.classList.add('is-ready');
    const loading = $('#loading');
    loading.setAttribute('aria-hidden', 'true');
    setTimeout(() => { loading.hidden = true; }, 600);
  });
} catch (error) {
  console.error('[WuWa Studio] No se pudo iniciar WebGL:', error);
  $('#loading').hidden = true;
  document.body.classList.add('is-ready');
  statusEl.textContent = 'No se pudo iniciar WebGL en este navegador. Abre «Instalar» para ejecutar el visor UModel en tu equipo.';
  syncPlayButton();
  openPanel('install');
}
