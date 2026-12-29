// WuWa Studio · estudio local sobre el motor propio (engine/).
// Catálogo de modelos locales, escena, partes, guías de referencia y recursos.
import '/mirror/mirror.js';
import viewerData from '/data/viewer-data.js';
import { Viewer, BACKGROUNDS } from '/engine/viewer.js';
import { createZip } from '/engine/zip.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const RESOURCE_ROOT = 'https://cdn.wuwa-studio.invalid/resource/Data/';
const attachKey = 'wuwa-umodel:animation-folders:v1';
const selectionKey = 'wuwa-umodel:selected:v1';
const prefsKey = 'wuwa-studio:prefs:v1';
const PANELS = ['models', 'scene', 'animation', 'pose', 'parts', 'reference', 'resources', 'help'];

function readJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* El estudio sigue funcionando sin almacenamiento. */ }
}

function safeName(name) {
  return String(name || 'modelo').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'modelo';
}

let viewer = null;
let catalog = [];
let selected = null;
let activePanel = null;
let loadGeneration = 0;
let currentModel = null;
let statusTimer = 0;

let attached = readJson(attachKey, {});
if (!attached || typeof attached !== 'object' || Array.isArray(attached)) attached = {};

const DEFAULT_PREFS = { background: 'estudio', floor: true, autoRotate: false, light: 'estudio', exposure: 1.25 };
const prefs = { ...DEFAULT_PREFS, ...readJson(prefsKey, {}) };
if (!BACKGROUNDS[prefs.background]) prefs.background = DEFAULT_PREFS.background;
if (!['estudio', 'calido', 'frio'].includes(prefs.light)) prefs.light = DEFAULT_PREFS.light;
prefs.floor = prefs.floor !== false;
prefs.autoRotate = prefs.autoRotate === true;
prefs.exposure = Number.isFinite(Number(prefs.exposure))
  ? Math.min(2, Math.max(0.5, Number(prefs.exposure)))
  : DEFAULT_PREFS.exposure;

// ---------------------------------------------------------------------------
// Estado y avisos
// ---------------------------------------------------------------------------

function setStatus(text, timeout = 0) {
  clearTimeout(statusTimer);
  const status = $('#status');
  status.textContent = text;
  if (text && timeout) {
    statusTimer = setTimeout(() => {
      if (status.textContent === text) status.textContent = '';
    }, timeout);
  }
}

function showLoading(show, text = 'Cargando modelo…') {
  const loading = $('#loading');
  if (!loading) return;
  if (text) $('#loading-text').textContent = text;
  loading.hidden = !show;
}

// ---------------------------------------------------------------------------
// Paneles
// ---------------------------------------------------------------------------

function closePanel() {
  activePanel = null;
  document.body.dataset.panel = '';
  for (const name of PANELS) $(`#${name}-panel`).hidden = true;
  $$('#tools [data-panel]').forEach((button) => button.setAttribute('aria-pressed', 'false'));
  $('#help-button').setAttribute('aria-pressed', 'false');
}

function openPanel(name) {
  if (activePanel === name) {
    closePanel();
    return;
  }
  closePanel();
  const panel = $(`#${name}-panel`);
  if (!panel) return;
  panel.hidden = false;
  activePanel = name;
  document.body.dataset.panel = name;
  if (name === 'help') $('#help-button').setAttribute('aria-pressed', 'true');
  else $(`#tools [data-panel="${name}"]`)?.setAttribute('aria-pressed', 'true');
}

// ---------------------------------------------------------------------------
// Escena
// ---------------------------------------------------------------------------

function savePrefs() {
  writeJson(prefsKey, prefs);
}

function applyBackground(name) {
  const preset = viewer ? viewer.setBackground(name) : (BACKGROUNDS[name] ? name : 'estudio');
  prefs.background = preset;
  savePrefs();
  $$('#bg-options [data-bg]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.bg === preset)));
  document.body.dataset.background = preset;
}

function applyPrefsToViewer() {
  if (!viewer) return;
  viewer.setBackground(prefs.background);
  viewer.setFloorVisible(prefs.floor);
  viewer.setAutoRotate(prefs.autoRotate);
  viewer.setLightPreset(prefs.light);
  viewer.setExposure(prefs.exposure);
}

function syncSceneControls() {
  $$('#bg-options [data-bg]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.bg === prefs.background)));
  document.body.dataset.background = prefs.background;
  $('#scene-floor').checked = prefs.floor;
  $('#scene-rotate').checked = prefs.autoRotate;
  $('#scene-light').value = prefs.light;
  $('#scene-exposure').value = String(prefs.exposure);
  $('#scene-exposure-value').textContent = prefs.exposure.toFixed(2);
}

function doScreenshot() {
  if (!viewer || !currentModel) {
    setStatus('Espera a que el modelo termine de cargar para capturar.', 3500);
    return;
  }
  try {
    const dataUrl = viewer.captureDataURL();
    const suffix = prefs.background === 'transparente' ? '-transparente' : '';
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${safeName(currentModel.name)}${suffix}.png`;
    document.body.append(link);
    link.click();
    link.remove();
    const label = prefs.background === 'transparente'
      ? 'fondo transparente'
      : `fondo ${BACKGROUNDS[prefs.background].label.toLowerCase()}`;
    setStatus(`Captura PNG guardada (${label}).`, 3500);
  } catch (error) {
    setStatus(`No se pudo capturar la imagen: ${error?.message || error}`);
  }
}

function doReset() {
  viewer?.resetView();
  if (currentModel) setStatus('Vista restablecida.', 2000);
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    setStatus('Este navegador no permite pantalla completa aquí.', 3000);
  }
}

function runAction(action) {
  if (action === 'screenshot') doScreenshot();
  else if (action === 'reset') doReset();
  else if (action === 'fullscreen') toggleFullscreen();
}

// ---------------------------------------------------------------------------
// Partes
// ---------------------------------------------------------------------------

function setPartsMessage(text) {
  const list = $('#parts-list');
  list.replaceChildren();
  const message = document.createElement('p');
  message.className = 'empty';
  message.textContent = text;
  list.append(message);
}

function renderParts(info) {
  const list = $('#parts-list');
  const summary = $('#parts-summary');
  if (!info) {
    setPartsMessage('Cargando modelo…');
    summary.textContent = '';
    return;
  }
  list.replaceChildren();
  for (const section of info.sections) {
    const item = document.createElement('label');
    item.className = 'part-item';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = section.visible;
    input.dataset.section = String(section.index);
    input.addEventListener('change', () => viewer?.setSectionVisible(section.index, input.checked));

    const text = document.createElement('span');
    text.className = 'part-text';
    const title = document.createElement('strong');
    title.textContent = section.label;
    const code = document.createElement('small');
    code.textContent = section.code;
    text.append(title, code);

    item.append(input, text);

    const badge = document.createElement('span');
    badge.className = 'badge';
    if (section.alphaMode === 'cutout') {
      badge.textContent = 'recorte';
      badge.title = 'Canal alfa usado como recorte (alphaTest)';
    } else if (section.kind === 'translucent') {
      badge.textContent = 'translúcido';
      badge.title = 'Material translúcido aproximado con su color base';
    } else if (section.kind === 'fallback') {
      badge.textContent = 'sin material';
      badge.classList.add('warn');
      badge.title = 'No se encontró el JSON del material; se muestra en gris';
    }
    if (badge.textContent) item.append(badge);
    list.append(item);
  }
  summary.textContent = `${info.sections.length} secciones · ${info.stats.vertices.toLocaleString('es-ES')} vértices · ${info.stats.triangles.toLocaleString('es-ES')} triángulos`;
}

function setAllPartsVisible(visible) {
  if (!viewer) return;
  viewer.setAllSectionsVisible(visible);
  $$('#parts-list input[data-section]').forEach((input) => { input.checked = visible; });
}

// ---------------------------------------------------------------------------
// Animación y pose: los archivos locales se descargan solo al seleccionarlos.
// ---------------------------------------------------------------------------

let animationGeneration = 0;

function clock(seconds) {
  const n = Math.max(0, Number(seconds) || 0);
  return `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}.${Math.floor((n % 1) * 10)}`;
}

function syncAnimationUi() {
  const duration = viewer?.animationDuration || 0;
  const time = viewer?.animationTime || 0;
  $('#animation-time').max = String(duration || 1);
  $('#animation-time').value = String(Math.min(time, duration));
  $('#animation-time').disabled = !viewer?.animation;
  $('#animation-time-value').textContent = `${clock(time)} / ${clock(duration)}`;
  $('#animation-play').disabled = !viewer?.animation;
  $('#animation-play').textContent = viewer?.playing ? 'Ⅱ Pausar' : '▶ Reproducir';
  $('#animation-stop').disabled = !viewer?.animation;
}

function renderAnimationList(source) {
  const select = $('#animation-select');
  const currentUrl = viewer?.animation?.url;
  select.replaceChildren(new Option('Elige una animación…', ''));
  for (const url of source?.animationUrls || []) {
    const name = decodeURIComponent(url.split('/').at(-1)).replace(/\.ueanim$/i, '');
    select.add(new Option(name, url));
  }
  if (currentUrl && source?.animationUrls?.includes(currentUrl)) select.value = currentUrl;
  select.disabled = !source?.animationUrls?.length;
  $('#animation-status').textContent = select.disabled
    ? 'No hay animaciones para este modelo. Añade una carpeta local en Modelos.'
    : `${source.animationUrls.length} animaciones locales disponibles.`;
  syncAnimationUi();
}

function renderPoseBones() {
  const select = $('#pose-bone');
  select.replaceChildren(new Option('Selecciona un hueso…', ''));
  for (const [index, bone] of (viewer?.rig?.bones || []).entries()) select.add(new Option(bone.name, String(index)));
  select.disabled = !viewer?.rig;
  $('#pose-axes').hidden = true;
  $('#pose-reset').disabled = !viewer?.rig;
}

function syncPoseAxes() {
  const index = Number($('#pose-bone').value);
  const rotation = viewer?.pose.get(index) || [0, 0, 0];
  $('#pose-axes').hidden = !$('#pose-bone').value;
  for (const [axis, n] of [['x', 0], ['y', 1], ['z', 2]]) {
    const degrees = Math.round(rotation[n] * 180 / Math.PI);
    $(`#pose-${axis}`).value = String(degrees);
    $(`#pose-${axis}-value`).textContent = `${degrees}°`;
  }
}

// ---------------------------------------------------------------------------
// Recursos (ZIP local)
// ---------------------------------------------------------------------------

function updateResources(info) {
  const summary = $('#resources-summary');
  const button = $('#resources-download');
  $('#resources-status').textContent = '';
  if (!info) {
    summary.textContent = 'Cargando modelo…';
    button.disabled = true;
    return;
  }
  const resources = viewer?.getResources();
  if (!resources || !resources.files.length) {
    summary.textContent = 'No hay recursos disponibles para este modelo.';
    button.disabled = true;
    return;
  }
  summary.textContent = `${resources.name}: ${resources.files.length} archivos (modelo, materiales JSON y texturas usadas).`;
  button.disabled = false;
}

async function downloadResources() {
  const resources = viewer?.getResources();
  if (!resources) return;
  const button = $('#resources-download');
  const status = $('#resources-status');
  button.disabled = true;
  status.textContent = 'Reuniendo archivos…';
  try {
    const entries = [];
    for (let i = 0; i < resources.files.length; i++) {
      const file = resources.files[i];
      status.textContent = `Leyendo ${i + 1} de ${resources.files.length}: ${file.name.split('/').pop()}`;
      const response = await fetch(file.url);
      if (!response.ok) throw new Error(`No se pudo leer ${file.name} (HTTP ${response.status}).`);
      entries.push({ name: file.name, data: await response.arrayBuffer() });
    }
    status.textContent = 'Empaquetando ZIP…';
    const blob = createZip(entries);
    const link = document.createElement('a');
    const href = URL.createObjectURL(blob);
    link.href = href;
    link.download = `${safeName(resources.name)}.zip`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
    status.textContent = `ZIP listo: ${entries.length} archivos.`;
    window.dispatchEvent(new CustomEvent('studio:zip-created', { detail: { files: entries.length, size: blob.size } }));
  } catch (error) {
    status.textContent = error?.message || 'No se pudo crear el ZIP.';
  } finally {
    button.disabled = !(viewer?.getResources()?.files.length);
  }
}

// ---------------------------------------------------------------------------
// Modelos locales y selección
// ---------------------------------------------------------------------------

function currentKey() {
  return selected ? `${selected.entry.id}:${selected.model.virtual}` : 'zhezhi';
}

function activeFolders() {
  const ids = attached[currentKey()] || [];
  return Array.isArray(ids) ? catalog.filter((entry) => ids.includes(entry.id) && entry.animationPaths.length) : [];
}

function attachedAnimationCount() {
  return activeFolders().reduce((total, entry) => total + entry.animations, 0);
}

function selectionModel() {
  if (!selected) {
    const variant = viewerData.variants?.[0];
    if (!variant?.Model) throw new Error('El catálogo local no define un modelo inicial.');
    const folders = activeFolders();
    const extra = folders.flatMap((entry) => entry.animationPaths);
    const animations = new Set([...(variant.Animations || []), ...extra.map((path) => RESOURCE_ROOT + path)]);
    return {
      id: viewerData.id || null,
      name: viewerData.name || 'Modelo',
      subtitle: 'Wuthering Waves · UModel',
      modelUrl: variant.Model,
      animations: animations.size,
      animationUrls: [...animations],
      resourceIds: [...new Set(folders.map((entry) => entry.id).filter(Boolean))],
    };
  }
  const { entry, model } = selected;
  const folders = activeFolders();
  const animationPaths = new Set([
    ...entry.animationPaths,
    ...folders.flatMap((folder) => folder.animationPaths),
  ]);
  return {
    id: entry.id,
    name: model.relative.split('/').at(-1).replace(/\.uemodel$/i, ''),
    subtitle: 'Carpeta UModel local',
    modelUrl: RESOURCE_ROOT + model.virtual,
    animations: animationPaths.size,
    animationUrls: [...animationPaths].map((path) => RESOURCE_ROOT + path),
    resourceIds: [...new Set([...folders.map((folder) => folder.id), entry.id].filter(Boolean))],
  };
}

async function loadCurrent() {
  let source;
  try {
    source = selectionModel();
  } catch (error) {
    setStatus(error.message);
    return;
  }
  const generation = ++loadGeneration;
  animationGeneration++;
  currentModel = null;
  renderAnimationList(source);
  window.__STUDIO_IMPORT_ID = source.id || null;
  window.__STUDIO_RESOURCE_IDS = source.resourceIds;
  $('.character strong').textContent = source.name;
  $('.character small').textContent = source.subtitle;
  renderParts(null);
  updateResources(null);
  setStatus('');
  showLoading(true, 'Descargando modelo…');
  if (!viewer) {
    showLoading(false);
    return;
  }
  try {
    const info = await viewer.loadModel(source.modelUrl, {
      name: source.name,
      onProgress: (text) => { if (generation === loadGeneration) showLoading(true, text); },
    });
    if (!info || generation !== loadGeneration) return;
    currentModel = { ...source, info };
    renderPoseBones();
    renderParts(info);
    updateResources(info);
    const summary = `${info.stats.name}: ${info.stats.vertices.toLocaleString('es-ES')} vértices, ${info.stats.triangles.toLocaleString('es-ES')} triángulos, ${info.sections.length} partes.`;
    const notes = info.warnings.length ? ` · ${info.warnings.length} aviso${info.warnings.length === 1 ? '' : 's'} de material` : '';
    setStatus(`${summary}${notes}`, 6000);
    console.info(`[WuWa Studio] Modelo cargado en ${info.loadMs} ms`, info.stats, info.warnings.length ? info.warnings : '');
    window.dispatchEvent(new CustomEvent('studio:model-loaded', { detail: info }));
  } catch (error) {
    if (generation !== loadGeneration) return;
    console.error('[WuWa Studio]', error);
    setStatus(`No se pudo cargar el modelo: ${error?.message || error}`);
    setPartsMessage('No se pudo cargar el modelo.');
    $('#resources-summary').textContent = 'Sin modelo cargado.';
    $('#resources-status').textContent = '';
    window.dispatchEvent(new CustomEvent('studio:model-error', { detail: String(error?.message || error) }));
  } finally {
    if (generation === loadGeneration) showLoading(false);
  }
}

function selectModel(entry, model) {
  if (entry && !entry.models.some((item) => item.virtual === model?.virtual)) throw new Error('Modelo no registrado.');
  selected = entry ? { entry, model } : null;
  writeJson(selectionKey, selected ? { id: entry.id, virtual: model.virtual } : null);
  setStatus('');
  renderModelList();
  loadCurrent();
}

function toggleAttach(entry) {
  if (!entry.animationPaths.length) throw new Error('La carpeta no contiene animaciones .ueanim.');
  const key = currentKey();
  const ids = new Set(attached[key] || []);
  const enabled = !ids.has(entry.id);
  if (enabled) ids.add(entry.id);
  else ids.delete(entry.id);
  attached[key] = [...ids];
  writeJson(attachKey, attached);
  const source = selectionModel();
  window.__STUDIO_RESOURCE_IDS = source.resourceIds;
  if (viewer?.animation && !source.animationUrls.includes(viewer.animation.url)) viewer.stopAnimation();
  renderAnimationList(source);
  return enabled;
}

function forgetFolder(id) {
  for (const key of Object.keys(attached)) {
    attached[key] = (attached[key] || []).filter((entryId) => entryId !== id);
  }
  writeJson(attachKey, attached);
  if (selected?.entry.id === id) {
    selected = null;
    try { localStorage.removeItem(selectionKey); } catch { /* Opcional */ }
  }
}

function renderModelList() {
  const list = $('#model-list');
  list.replaceChildren();

  const defaultButton = document.createElement('button');
  defaultButton.type = 'button';
  const prepared = attachedAnimationCount();
  defaultButton.textContent = `Zhezhi · modelo incluido${prepared ? ` · ${prepared} animaciones preparadas` : ''}`;
  if (!selected) defaultButton.setAttribute('aria-current', 'true');
  defaultButton.addEventListener('click', () => selectModel(null));
  list.append(defaultButton);

  for (const entry of catalog) {
    const group = document.createElement('div');
    group.className = 'model-group';

    const title = document.createElement('p');
    title.textContent = entry.unavailable
      ? `${entry.folder} · No disponible (comprueba la ruta o vuelve a añadirla)`
      : `${entry.folder} · ${entry.animations} animaciones · ${entry.files} archivos`;
    group.append(title);

    for (const model of entry.models) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = model.relative;
      if (selected?.entry.id === entry.id && selected.model.virtual === model.virtual) button.setAttribute('aria-current', 'true');
      button.addEventListener('click', () => {
        selectModel(entry, model);
        closePanel();
      });
      group.append(button);
    }

    if (entry.animations > 0) {
      const isAttached = (attached[currentKey()] || []).includes(entry.id);
      const attach = document.createElement('button');
      attach.type = 'button';
      attach.className = 'attach-animations';
      attach.textContent = isAttached
        ? `Quitar ${entry.animations} animaciones del modelo actual`
        : `Adjuntar ${entry.animations} animaciones al modelo actual`;
      attach.addEventListener('click', () => {
        try {
          const enabled = toggleAttach(entry);
          $('#import-result').textContent = enabled
            ? `${entry.animations} animaciones disponibles en el panel Animar.`
            : 'Animaciones separadas del modelo actual.';
          renderModelList();
        } catch (error) {
          $('#import-result').textContent = error.message;
        }
      });
      group.append(attach);
    }

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-model';
    remove.textContent = 'Quitar carpeta del listado';
    remove.addEventListener('click', async () => {
      if (!confirm('¿Quitar esta carpeta del listado? No se borrarán sus archivos.')) return;
      try {
        const response = await fetch(`/api/models/${entry.id}`, { method: 'DELETE' });
        if (!response.ok) throw new Error((await response.json()).error);
        const wasSelected = selected?.entry.id === entry.id;
        forgetFolder(entry.id);
        await refreshModels();
        $('#import-result').textContent = 'Carpeta retirada del listado. Los archivos originales siguen intactos.';
        if (wasSelected) {
          renderModelList();
          loadCurrent();
        } else {
          renderModelList();
        }
      } catch (error) {
        $('#import-result').textContent = error.message;
      }
    });
    group.append(remove);
    list.append(group);
  }
}

async function refreshModels() {
  try {
    const response = await fetch('/api/models');
    if (!response.ok) throw new Error('No se pudo consultar el catálogo local.');
    const entries = await response.json();
    catalog = Array.isArray(entries) ? entries : [];
    renderModelList();
  } catch (error) {
    $('#import-result').textContent = error.message;
  }
}

function restoreSelection() {
  const previous = readJson(selectionKey, null);
  if (!previous || typeof previous !== 'object') return;
  const entry = catalog.find((item) => item.id === previous.id);
  const model = entry?.models.find((item) => item.virtual === previous.virtual);
  if (model) {
    selected = { entry, model };
    return;
  }
  try { localStorage.removeItem(selectionKey); } catch { /* Opcional */ }
}

// ---------------------------------------------------------------------------
// Eventos de la interfaz
// ---------------------------------------------------------------------------

function bindUi() {
  $$('#tools [data-panel]').forEach((button) => button.addEventListener('click', () => openPanel(button.dataset.panel)));
  $$('[data-close]').forEach((button) => button.addEventListener('click', closePanel));
  $('#help-button').addEventListener('click', () => openPanel('help'));
  $$('[data-action]').forEach((button) => button.addEventListener('click', () => runAction(button.dataset.action)));

  $$('#bg-options [data-bg]').forEach((button) => button.addEventListener('click', () => applyBackground(button.dataset.bg)));
  $('#scene-floor').addEventListener('change', (event) => {
    prefs.floor = event.target.checked;
    savePrefs();
    viewer?.setFloorVisible(prefs.floor);
  });
  $('#scene-rotate').addEventListener('change', (event) => {
    prefs.autoRotate = event.target.checked;
    savePrefs();
    viewer?.setAutoRotate(prefs.autoRotate);
  });
  $('#scene-light').addEventListener('change', (event) => {
    prefs.light = event.target.value;
    savePrefs();
    viewer?.setLightPreset(prefs.light);
  });
  $('#scene-exposure').addEventListener('input', (event) => {
    prefs.exposure = Number(event.target.value);
    $('#scene-exposure-value').textContent = prefs.exposure.toFixed(2);
    savePrefs();
    viewer?.setExposure(prefs.exposure);
  });

  $('#parts-all').addEventListener('click', () => setAllPartsVisible(true));
  $('#parts-none').addEventListener('click', () => setAllPartsVisible(false));

  $('#animation-select').addEventListener('change', async (event) => {
    const url = event.target.value;
    const generation = ++animationGeneration;
    if (!url || !viewer) {
      viewer?.stopAnimation();
      syncAnimationUi();
      return;
    }
    viewer.stopAnimation();
    syncAnimationUi();
    $('#animation-status').textContent = 'Leyendo animación local…';
    try {
      const info = await viewer.loadAnimation(url);
      if (generation !== animationGeneration || !info) return;
      $('#animation-status').textContent = `${info.name} · ${info.frames} fotogramas · ${info.bones} huesos.`;
      viewer.playing = true;
      syncAnimationUi();
    } catch (error) {
      if (generation !== animationGeneration) return;
      $('#animation-status').textContent = error?.message || 'No se pudo leer la animación.';
      syncAnimationUi();
    }
  });
  $('#animation-play').addEventListener('click', () => {
    if (!viewer?.animation) return;
    if (!viewer.playing && viewer.animationTime >= viewer.animationDuration) viewer.seekAnimation(0);
    viewer.playing = !viewer.playing;
    syncAnimationUi();
  });
  $('#animation-stop').addEventListener('click', () => {
    if (!viewer) return;
    animationGeneration++;
    viewer.stopAnimation();
    $('#animation-select').value = '';
    $('#animation-status').textContent = 'Pose de repos restaurada.';
    syncPoseAxes();
    syncAnimationUi();
  });
  $('#animation-time').addEventListener('input', (event) => {
    if (!viewer?.animation) return;
    viewer.playing = false;
    viewer.seekAnimation(Number(event.target.value));
    syncAnimationUi();
  });
  $('#animation-speed').addEventListener('change', (event) => { if (viewer) viewer.playbackSpeed = Number(event.target.value); });
  $('#animation-loop').addEventListener('change', (event) => { if (viewer) viewer.animationLoop = event.target.checked; });
  $('#pose-bone').addEventListener('change', syncPoseAxes);
  for (const axis of ['x', 'y', 'z']) $(`#pose-${axis}`).addEventListener('input', (event) => {
    if (!$('#pose-bone').value) return;
    viewer?.setBoneRotation(Number($('#pose-bone').value), axis, Number(event.target.value));
    $(`#pose-${axis}-value`).textContent = `${event.target.value}°`;
    syncAnimationUi();
  });
  $('#pose-reset').addEventListener('click', () => {
    viewer?.clearPose();
    syncPoseAxes();
  });
  setInterval(() => { if (viewer?.animation) syncAnimationUi(); }, 100);

  $('#resources-download').addEventListener('click', downloadResources);

  $$('[data-guide]').forEach((input) => input.addEventListener('change', () => {
    $('#drawing-guides').classList.toggle(input.dataset.guide, input.checked);
  }));
  const eyeHeight = $('#eye-height');
  eyeHeight.addEventListener('input', () => {
    $('#drawing-guides').style.setProperty('--eye-height', `${eyeHeight.value}%`);
    $('#eye-height-value').textContent = `${eyeHeight.value} %`;
  });

  $('#import-folder-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    const input = $('#folder-path');
    const result = $('#import-result');
    button.disabled = true;
    result.textContent = 'Buscando modelos y recursos en la carpeta…';
    try {
      const response = await fetch('/api/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder: input.value.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo abrir la carpeta.');
      result.textContent = data.models.length
        ? `${data.models.length} modelo${data.models.length === 1 ? '' : 's'} encontrado${data.models.length === 1 ? '' : 's'}. Selecciona uno abajo.`
        : `${data.animations} animaciones encontradas. Pulsa «Adjuntar» para prepararlas con el modelo abierto.`;
      input.value = '';
      await refreshModels();
    } catch (error) {
      result.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  document.addEventListener('fullscreenchange', () => {
    $('[data-action="fullscreen"]')?.setAttribute('aria-pressed', String(Boolean(document.fullscreenElement)));
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closePanel();
      return;
    }
    if (event.target instanceof Element && event.target.closest('input, select, textarea, [contenteditable]')) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (key === 'p') {
      event.preventDefault();
      doScreenshot();
    } else if (key === 'f') {
      event.preventDefault();
      doReset();
    } else if (key === ' ' && viewer?.animation) {
      event.preventDefault();
      viewer.playing = !viewer.playing;
      syncAnimationUi();
    }
  });

  window.addEventListener('pagehide', () => viewer?.dispose(), { once: true });
}

async function start() {
  const viewport = $('#viewport');
  try {
    viewer = new Viewer(viewport);
    window.__studioViewer = viewer;
  } catch (error) {
    console.error('[WuWa Studio]', error);
    viewer = null;
    setStatus(`No se pudo iniciar WebGL: ${error?.message || error}. Prueba con un navegador compatible.`);
  }
  applyPrefsToViewer();
  syncSceneControls();
  bindUi();
  renderAnimationList(null);
  renderPoseBones();
  renderModelList();
  await refreshModels();
  restoreSelection();
  renderModelList();

  const autoload = new URLSearchParams(location.search).get('autoload') !== '0';
  if (autoload) {
    loadCurrent();
  } else {
    setPartsMessage('Sin modelo cargado (autoload=0).');
    $('#resources-summary').textContent = 'Sin modelo cargado.';
  }
}

start();
